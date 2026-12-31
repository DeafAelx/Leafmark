// One offline JVM per editor process. Its input pipe closes when Leafmark exits.
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::time::Duration;

pub fn root() -> Result<PathBuf, String> {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.join("runtime")))
        .ok_or_else(|| "Папка компонентов не найдена".into())
}
pub fn hidden(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.stderr(Stdio::null());
}

struct Worker {
    child: Child,
    input: ChildStdin,
    output: mpsc::Receiver<String>,
}
impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Worker {
    fn start() -> Result<Self, String> {
        let dir = root()?;
        let mut cmd = Command::new(dir.join("java/bin/java.exe"));
        hidden(&mut cmd);
        let mut child = cmd
            .current_dir(&dir)
            .args([
                "-Xms32m",
                "-Xmx512m",
                "-Djava.awt.headless=true",
                "-Dfile.encoding=UTF-8",
                "-cp",
                "bridge;lt;lt/libs/*",
                "LeafmarkGrammar",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| {
                "Не удалось запустить Java. Распакуйте папку runtime рядом с Leafmark.exe."
            })?;
        let input = child.stdin.take().unwrap();
        let reader = BufReader::new(child.stdout.take().unwrap());
        let (tx, output) = mpsc::channel();
        std::thread::spawn(move || {
            for line in reader.lines().map_while(Result::ok) {
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
        Ok(Self {
            child,
            input,
            output,
        })
    }
    fn check(&mut self, text: String) -> Result<serde_json::Value, String> {
        writeln!(self.input, "{}", serde_json::Value::String(text)).map_err(|_| "Сбой Java")?;
        let line = self
            .output
            .recv_timeout(Duration::from_secs(60))
            .map_err(|_| "LanguageTool не ответил. Проверьте папку runtime.")?;
        serde_json::from_str::<serde_json::Value>(&line)
            .ok()
            .filter(|v| v.is_array())
            .ok_or_else(|| "LanguageTool не смог обработать текст".into())
    }
}
static JVM: Mutex<Option<Worker>> = Mutex::new(None);

#[tauri::command]
pub async fn grammar(text: String) -> Result<serde_json::Value, String> {
    if text.encode_utf16().count() > 12000 {
        return Err("Слишком длинный фрагмент".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = JVM.lock().map_err(|_| "Ошибка проверки грамматики")?;
        if guard.is_none() {
            *guard = Some(Worker::start()?)
        }
        let result = guard.as_mut().unwrap().check(text);
        if result.is_err() {
            *guard = None
        }
        result
    })
    .await
    .map_err(|_| "Сбой проверки")?
}
