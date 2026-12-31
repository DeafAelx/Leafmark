use reqwest::{blocking::Client, header::RANGE, StatusCode};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering::Relaxed},
        Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Manager};

const URL:&str="https://huggingface.co/ai-sage/GigaChat3.1-10B-A1.8B-GGUF/resolve/97045b260251cfa86f5ad25638fa2dd074153446/GigaChat3.1-10B-A1.8B-q6_K.gguf";
const SHA: &str = "26da505491dae300f6521c669e2de582f576957eff355b534b8dae387d2ac9cc";
const SIZE: u64 = 8_782_243_456;
static BUSY: Mutex<()> = Mutex::new(());
static CANCEL: AtomicBool = AtomicBool::new(false);
static BYTES: AtomicU64 = AtomicU64::new(0);

pub fn path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| "Нет папки приложения")?
        .join("models")
        .join("GigaChat3.1-Q6_K.gguf"))
}
pub fn ready(app: &AppHandle) -> bool {
    path(app)
        .ok()
        .and_then(|p| fs::metadata(p).ok())
        .is_some_and(|m| m.len() == SIZE)
}

#[tauri::command]
pub fn ai_status(app: AppHandle) -> Result<serde_json::Value, String> {
    let busy = BUSY.try_lock().is_err();
    let partial = fs::metadata(path(&app)?.with_extension("part"))
        .map(|m| m.len())
        .unwrap_or_default();
    Ok(
        serde_json::json!({"ready":ready(&app),"busy":busy,"size":SIZE,
        "bytes":if busy{BYTES.load(Relaxed)}else{partial},"key":crate::vault::read().ok().flatten().is_some()}),
    )
}
#[tauri::command]
pub fn ai_pause() {
    CANCEL.store(true, Relaxed)
}

fn running() -> Result<(), String> {
    if CANCEL.load(Relaxed) {
        Err("Загрузка приостановлена".into())
    } else {
        Ok(())
    }
}

fn fetch(target: PathBuf) -> Result<(), String> {
    let tmp = target.with_extension("part");
    let io =
        |_: std::io::Error| "Не удалось записать модель. Проверьте свободное место.".to_string();
    fs::create_dir_all(target.parent().unwrap()).map_err(io)?;
    let mut offset = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
    if offset > SIZE {
        fs::remove_file(&tmp).map_err(io)?;
        offset = 0
    }
    BYTES.store(offset, Relaxed);
    let mut buf = vec![0u8; 256 * 1024];
    if offset < SIZE {
        let client = Client::builder()
            .https_only(true)
            .connect_timeout(Duration::from_secs(30))
            .timeout(Duration::from_secs(4 * 3600))
            .build()
            .map_err(|_| "Ошибка сети")?;
        let mut req = client.get(URL);
        if offset > 0 {
            req = req.header(RANGE, format!("bytes={offset}-"))
        }
        let mut res = req
            .send()
            .map_err(|_| "Нет связи с Hugging Face. Повторите загрузку позже.")?;
        if res.status() == StatusCode::OK {
            offset = 0
        } else if res.status() != StatusCode::PARTIAL_CONTENT
            || !res
                .headers()
                .get("content-range")
                .and_then(|v| v.to_str().ok())
                .is_some_and(|s| s.starts_with(&format!("bytes {offset}-")))
        {
            return Err(format!("Hugging Face вернул HTTP {}", res.status()));
        }
        let mut file = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(offset == 0)
            .append(offset > 0)
            .open(&tmp)
            .map_err(io)?;
        loop {
            running()?;
            let n = res
                .read(&mut buf)
                .map_err(|_| "Связь прервалась. Продолжите загрузку в настройках.")?;
            if n == 0 {
                break;
            }
            offset += n as u64;
            if offset > SIZE {
                return Err("Неожиданный размер модели".into());
            }
            file.write_all(&buf[..n]).map_err(io)?;
            BYTES.store(offset, Relaxed)
        }
        file.sync_all().map_err(io)?;
        if offset != SIZE {
            return Err("Загрузка не завершена. Нажмите «Продолжить».".into());
        }
    }
    let mut digest = Sha256::new();
    let mut f = fs::File::open(&tmp).map_err(io)?;
    loop {
        running()?;
        let n = f.read(&mut buf).map_err(io)?;
        if n == 0 {
            break;
        }
        digest.update(&buf[..n]);
    }
    drop(f);
    if digest
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>()
        != SHA
    {
        fs::remove_file(tmp).map_err(io)?;
        return Err("Файл повреждён. Скачайте модель повторно.".into());
    }
    fs::rename(tmp, target).map_err(io)
}

#[tauri::command]
pub async fn ai_download(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = BUSY.try_lock().map_err(|_| "Загрузка уже запущена")?;
        if ready(&app) {
            return Ok(());
        }
        CANCEL.store(false, Relaxed);
        fetch(path(&app)?)
    })
    .await
    .map_err(|_| "Не удалось загрузить модель")?
}
#[tauri::command]
pub fn ai_remove(app: AppHandle) -> Result<(), String> {
    let _lock = BUSY
        .try_lock()
        .map_err(|_| "Сначала приостановите загрузку")?;
    let path = path(&app)?;
    crate::ai::stop()?;
    for p in [path.with_extension("part"), path] {
        if p.exists() {
            fs::remove_file(p).map_err(|_| "Не удалось удалить файл модели")?
        }
    }
    Ok(())
}
