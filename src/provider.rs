use crate::vault;
use reqwest::{
    blocking::{Client, RequestBuilder, Response},
    redirect::Policy,
    Url,
};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read},
    time::Duration,
};

pub struct Provider {
    pub endpoint: String,
    anthropic: bool,
}

impl Provider {
    pub fn new(input: &str, protocol: &str) -> Result<Self, String> {
        let anthropic = match protocol {
            "anthropic" => true,
            "openai" => false,
            _ => return Err("Неизвестный формат API".into()),
        };
        let mut url =
            Url::parse(input.trim()).map_err(|_| "Укажите полный адрес API с https://")?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if !(url.scheme() == "https" || (local && url.scheme() == "http"))
            || url.host().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("Нужен адрес HTTPS без пароля и параметров. HTTP разрешён только на этом компьютере.".into());
        }
        let path = url.path().trim_end_matches('/');
        let path = path
            .strip_suffix("/models")
            .or_else(|| {
                path.strip_suffix(if anthropic {
                    "/messages"
                } else {
                    "/chat/completions"
                })
            })
            .unwrap_or(path)
            .trim_end_matches('/');
        let base = if path.is_empty() { "/v1" } else { path }.to_owned();
        url.set_path(&base);
        Ok(Self {
            endpoint: url.into(),
            anthropic,
        })
    }
    fn target(&self) -> String {
        format!(
            "{} {}",
            if self.anthropic {
                "anthropic"
            } else {
                "openai"
            },
            self.endpoint
        )
    }
    pub fn save(&self, key: &str) -> Result<(), String> {
        vault::validate(key)?;
        vault::replace(&self.target(), key)
    }
    fn request(&self, req: RequestBuilder, key: Option<&str>) -> Result<RequestBuilder, String> {
        let saved;
        let key = if let Some(value) = key {
            value
        } else {
            saved = vault::read(&self.target())?.unwrap_or_default();
            &saved
        };
        vault::validate(key)?;
        Ok(if self.anthropic {
            let req = req.header("anthropic-version", "2023-06-01");
            if key.is_empty() {
                req
            } else {
                req.header("x-api-key", key)
            }
        } else if key.is_empty() {
            req
        } else {
            req.bearer_auth(key)
        })
    }
    pub fn models(&self, key: Option<&str>) -> Result<Value, String> {
        let req = client()?
            .get(format!("{}/models", self.endpoint))
            .timeout(Duration::from_secs(30));
        let raw: Value = serde_json::from_reader(send(self.request(req, key)?)?.take(8_388_608))
            .map_err(|_| "Сервер не вернул список моделей. Укажите модель вручную.")?;
        let models = model_ids(&raw)?;
        if let Some(key) = key {
            self.save(key)?
        }
        Ok(json!({"endpoint":self.endpoint,"models":models}))
    }
    pub fn review(&self, mut body: Value, notify: &dyn Fn(&str)) -> Result<Value, String> {
        let path = if self.anthropic {
            body["system"] = body["messages"][0]["content"].take();
            body["messages"] = json!([body["messages"][1].take()]);
            body["max_tokens"] = json!(4096);
            "messages"
        } else {
            "chat/completions"
        };
        let req = client()?.post(format!("{}/{path}", self.endpoint));
        complete(self.request(req, None)?, body, notify)
    }
}

fn model_ids(raw: &Value) -> Result<Vec<String>, String> {
    let mut ids: Vec<_> = raw["data"]
        .as_array()
        .or_else(|| raw["models"].as_array())
        .or_else(|| raw.as_array())
        .into_iter()
        .flatten()
        .filter_map(|m| {
            m["id"]
                .as_str()
                .or_else(|| m["name"].as_str())
                .or_else(|| m.as_str())
        })
        .filter(|s| valid_model(s))
        .map(str::to_owned)
        .collect();
    ids.sort();
    ids.dedup();
    if ids.is_empty() {
        return Err(
            "Нет доступных моделей. Проверьте адрес и ключ или введите модель вручную.".into(),
        );
    }
    Ok(ids)
}
pub fn valid_model(id: &str) -> bool {
    !id.trim().is_empty() && id.len() <= 512 && !id.chars().any(char::is_control)
}
pub fn client() -> Result<Client, String> {
    Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|_| "Не удалось подготовить запрос".into())
}
fn send(request: RequestBuilder) -> Result<Response, String> {
    let response = request.send().map_err(|e| {
        if e.is_timeout() {
            "Время ожидания истекло"
        } else {
            "Не удалось подключиться к серверу"
        }
    })?;
    if response.status().is_success() {
        return Ok(response);
    }
    Err(match response.status().as_u16() {
        401 | 403 => "Нет доступа. Проверьте ключ и разрешения.".into(),
        402 => "Проверьте баланс у поставщика API.".into(),
        429 => "Достигнут лимит запросов. Повторите позже.".into(),
        300..=399 => "Сервер перенаправляет запрос. Укажите конечный адрес API.".into(),
        n => format!("Сервер вернул HTTP {n}. Проверьте адрес и параметры API."),
    })
}

pub fn complete(req: RequestBuilder, body: Value, notify: &dyn Fn(&str)) -> Result<Value, String> {
    notify("waiting");
    let response = send(req.json(&body))?;
    let stream = response
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .starts_with("text/event-stream");
    let mut reader = BufReader::new(response.take(8_388_608));
    let raw = if stream {
        events(&mut reader, notify)?
    } else {
        notify("receiving");
        serde_json::from_reader(reader).map_err(|_| "Не удалось получить полный ответ модели")?
    };
    notify("validating");
    decode(&raw)
}
fn finish(reason: &Value) -> Result<(), String> {
    match reason.as_str() {
        Some("length" | "max_tokens" | "model_context_window_exceeded") => {
            Err("Ответ обрезан. Попробуйте разбить фрагмент на части.".into())
        }
        Some("content_filter" | "refusal") => {
            Err("Модель отказалась обработать этот фрагмент.".into())
        }
        _ => Ok(()),
    }
}
// Keep the answer only. Reasoning tokens signal progress and are never forwarded or stored.
fn events(reader: impl BufRead, notify: &dyn Fn(&str)) -> Result<Value, String> {
    let mut text = String::new();
    let mut phase = "";
    let mut done = false;
    for line in reader.lines() {
        let line = line.map_err(|_| "Соединение прервано")?;
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        if data.trim() == "[DONE]" {
            done = true;
            break;
        }
        if data.trim().is_empty() {
            continue;
        }
        let v: Value = serde_json::from_str(data).map_err(|_| "Не удалось прочитать ответ API")?;
        if !v["error"].is_null() || v["type"] == "error" {
            return Err("Сервер прервал генерацию ответа.".into());
        }
        let choice = &v["choices"][0];
        let delta = if v["delta"].is_object() {
            &v["delta"]
        } else {
            &choice["delta"]
        };
        let part = delta["content"]
            .as_str()
            .or_else(|| delta["text"].as_str())
            .unwrap_or_default();
        let next = if !part.is_empty() {
            text.push_str(part);
            "writing"
        } else if ["reasoning", "reasoning_content", "thinking"]
            .iter()
            .any(|k| delta[*k].as_str().is_some_and(|s| !s.is_empty()))
        {
            "thinking"
        } else {
            phase
        };
        if next != phase {
            phase = next;
            notify(phase)
        }
        finish(&choice["finish_reason"])?;
        finish(&delta["stop_reason"])?;
        if choice["finish_reason"]
            .as_str()
            .is_some_and(|s| !s.is_empty())
            || v["type"] == "message_stop"
        {
            done = true;
            break;
        }
    }
    if !done {
        return Err("Поток ответа прерван. Можно продолжить с этой части.".into());
    }
    Ok(json!({"choices":[{"message":{"content":text}}]}))
}
fn decode(raw: &Value) -> Result<Value, String> {
    let choice = &raw["choices"][0];
    finish(&choice["finish_reason"])?;
    finish(&raw["stop_reason"])?;
    let s = choice["message"]["content"]
        .as_str()
        .or_else(|| {
            raw["content"]
                .as_array()?
                .iter()
                .find_map(|block| block["text"].as_str())
        })
        .unwrap_or_default()
        .trim();
    let s = s
        .strip_prefix("```json")
        .or_else(|| s.strip_prefix("```"))
        .unwrap_or(s)
        .trim_end_matches("```")
        .trim();
    serde_json::from_str::<Value>(s)
        .ok()
        .filter(|v| {
            v["edits"].as_array().is_some_and(|a| {
                a.len() <= 16
                    && a.iter()
                        .all(|e| ["before", "after", "why"].iter().all(|k| e[*k].is_string()))
            })
        })
        .map(|mut v| {
            let entries = v["edits"].as_array_mut().unwrap();
            entries.retain(|e| {
                e["before"] != e["after"] && !e["before"].as_str().unwrap_or("").trim().is_empty()
            });
            v["edits"].take()
        })
        .ok_or_else(|| "Модель вернула неожиданный формат. Попробуйте меньший фрагмент.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    // The local test server must never receive a credential from a Windows user profile.
    #[cfg(not(windows))]
    #[test]
    fn loopback_api() {
        use std::{io::Write, net::TcpListener};
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/v1", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            for route in [
                "GET /v1/models",
                "POST /v1/chat/completions",
                "POST /v1/messages",
            ] {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut reader = BufReader::new(&socket);
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                assert!(line.starts_with(route));
                let mut length = 0;
                loop {
                    line.clear();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    if let Some(size) = line.to_lowercase().strip_prefix("content-length:") {
                        length = size.trim().parse::<usize>().unwrap()
                    }
                }
                let mut bytes = vec![0; length];
                reader.read_exact(&mut bytes).unwrap();
                let (format, data) = if route.starts_with("GET") {
                    assert_eq!(length, 0);
                    (
                        "application/json",
                        r#"{"data":[{"id":"test"}]}"#.to_string(),
                    )
                } else {
                    let sent: Value = serde_json::from_slice(&bytes).unwrap();
                    assert_eq!(sent["model"], "test");
                    if route.ends_with("messages") {
                        assert_eq!(sent["messages"][0]["content"], "проверка");
                        assert_eq!(sent["system"], "system");
                        (
                            "application/json",
                            json!({"content":[{"type":"text","text":"{\"edits\":[]}"}]})
                                .to_string(),
                        )
                    } else {
                        assert_eq!(sent["messages"][1]["content"], "проверка");
                        let delta = json!({"choices":[{"delta":{"content":"{\"edits\":[]}"}}]});
                        (
                            "text/event-stream",
                            format!("data: {delta}\n\ndata: [DONE]\n\n"),
                        )
                    }
                };
                write!(socket,"HTTP/1.1 200 OK\r\nContent-Type: {format}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}",data.len()).unwrap();
            }
        });
        let api = Provider::new(&base, "openai").unwrap();
        assert_eq!(api.models(None).unwrap()["models"], json!(["test"]));
        for provider in [api, Provider::new(&base, "anthropic").unwrap()] {
            let body = json!({"model":"test","messages":[{"role":"system","content":"system"},{"role":"user","content":"проверка"}]});
            assert_eq!(provider.review(body, &|_| {}).unwrap(), json!([]));
        }
        server.join().unwrap()
    }
    #[test]
    fn address_and_credential_scope() {
        let parse = |s| Provider::new(s, "openai");
        assert_eq!(
            parse("https://SERVER.test/").unwrap().endpoint,
            "https://server.test/v1"
        );
        assert_eq!(
            parse("https://a.test/prefix/v2/chat/completions/")
                .unwrap()
                .endpoint,
            "https://a.test/prefix/v2"
        );
        assert_eq!(
            parse("http://127.0.0.1:8080/v1/models").unwrap().endpoint,
            "http://127.0.0.1:8080/v1"
        );
        for bad in [
            "file:///tmp/x",
            "http://example.com",
            "http://localhost.example.com",
            "https://secret@a.test",
            "https://a.test?key=x",
            "https://a.test/#x",
        ] {
            assert!(parse(bad).is_err());
        }
        let a = parse("https://a.test").unwrap().target();
        assert_ne!(
            a,
            Provider::new("https://a.test", "anthropic")
                .unwrap()
                .target()
        );
        assert_ne!(a, parse("https://a.test/other").unwrap().target());
    }
    #[test]
    fn reads_available_models() {
        assert_eq!(
            model_ids(&json!({"data":[{"id":"z:free"},{"id":"a"},{"id":"z:free"},{}]})).unwrap(),
            vec!["a", "z:free"]
        );
        assert!(model_ids(&json!({"data":[]})).is_err());
    }
    #[test]
    fn stream_signals_and_truncation() {
        let status = RefCell::new(Vec::new());
        let stream = concat!(
            ": ping\n\n",
            "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"private\"}}]}\n",
            "data: {\"choices\":[{\"delta\":{\"content\":\"{\\\"edits\\\":\"}}]}\n",
            "data: {\"choices\":[{\"delta\":{\"content\":\"[]}\"}}]}\n"
        );
        assert!(events(stream.as_bytes(), &|_| {}).is_err());
        let output = events(format!("{stream}data: [DONE]\n").as_bytes(), &|phase| {
            status.borrow_mut().push(phase.to_owned())
        })
        .unwrap();
        assert_eq!(status.into_inner(), vec!["thinking", "writing"]);
        assert_eq!(decode(&output).unwrap(), json!([]));
        assert!(events(
            format!("{stream}data: {{\"choices\":[{{\"finish_reason\":\"length\"}}]}}\n")
                .as_bytes(),
            &|_| {}
        )
        .is_err());
        let anthro=b"data: {\"delta\":{\"type\":\"text_delta\",\"text\":\"{\\\"edits\\\":[]}\"}}\n\ndata: {\"type\":\"message_stop\"}\n";
        assert_eq!(
            decode(&events(&anthro[..], &|_| {}).unwrap()).unwrap(),
            json!([])
        );
        assert_eq!(
            decode(&json!({"content":[{"type":"text","text":"{\"edits\":[]}"}]})).unwrap(),
            json!([])
        );
    }
    #[test]
    fn reject_bad_output() {
        let response = |s: &str| json!({"choices":[{"message":{"content":s}}]});
        assert_eq!(decode(&response(r#"{"edits":[]}"#)).unwrap(), json!([]));
        assert!(decode(&response(r#"{"edits":[{}]}"#)).is_err());
        assert!(decode(&response("Текст изменён")).is_err());
        assert_eq!(
            decode(&response(
                r#"{"edits":[{"before":"парк","after":"парк","why":"Опечатка"}]}"#
            ))
            .unwrap(),
            json!([])
        );
    }
}
