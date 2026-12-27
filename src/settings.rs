//! Пер-пользовательское хранилище настроек Leafmark 0.3.0.
//!
//! Раскладка в каталоге данных приложения (Tauri app_data_dir, обычно
//! %APPDATA%/local.leafmark.editor):
//!   settings.json            — общие настройки (тема, масштаб, орфография)
//!   layout-overrides.json    — переопределения полей/языка на документ
//!   themes/<id>.leaftheme.json — пользовательские темы
//!   dictionaries/personal.json — личный словарь
//!   backups/                 — копии повреждённых файлов
//!
//! Все записи атомарные: временный файл в том же каталоге → flush+sync →
//! rename поверх цели. Каждый документ несёт целочисленное поле `revision`,
//! которое увеличивает хранилище; клиент обязан прислать ревизию, на которой
//! основаны его изменения, иначе запись отклоняется с ошибкой `conflict`.

use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_THEME_BYTES: usize = 64 * 1024;
pub const MAX_DICT_BYTES: usize = 2 * 1024 * 1024;

/// Допустимые имена документов верхнего уровня.
pub fn valid_doc_name(name: &str) -> bool {
    matches!(name, "settings.json" | "layout-overrides.json" | "dictionaries/personal.json")
}

/// Идентификатор темы: непрозрачный slug, не путь.
pub fn valid_theme_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && id.as_bytes()[0] != b'-'
}

fn timestamp() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

pub struct Vault {
    root: PathBuf,
    lock: Mutex<()>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ReadOut {
    /// Текст документа JSON или None, если файла нет либо он повреждён.
    pub text: Option<String>,
    /// Ревизия, прочитанная из файла (0, если файла нет).
    pub revision: u64,
    /// Файл был повреждён и сохранён в backups/.
    pub recovered: bool,
    pub backup: Option<String>,
}

impl Vault {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Vault { root: root.into(), lock: Mutex::new(()) }
    }

    fn doc_path(&self, name: &str) -> Result<PathBuf, String> {
        if !valid_doc_name(name) {
            return Err("invalidInput: неизвестный документ настроек".into());
        }
        Ok(self.root.join(name))
    }

    fn theme_path(&self, id: &str) -> Result<PathBuf, String> {
        if !valid_theme_id(id) {
            return Err("invalidInput: недопустимый идентификатор темы".into());
        }
        Ok(self.root.join("themes").join(format!("{id}.leaftheme.json")))
    }

    /// Перемещает повреждённый файл в backups/ и возвращает имя копии.
    fn backup(&self, path: &Path, label: &str) -> Option<String> {
        let bytes = fs::read(path).ok()?;
        let dir = self.root.join("backups");
        fs::create_dir_all(&dir).ok()?;
        let name = format!("{label}-{}.bak", timestamp());
        let dest = dir.join(&name);
        // Если в течение секунды произошло два повреждения — не перезаписываем.
        if dest.exists() {
            let alt = dir.join(format!("{label}-{}-{}.bak", timestamp(), bytes.len()));
            fs::write(&alt, &bytes).ok()?;
            let _ = fs::remove_file(path);
            return Some(alt.to_string_lossy().into_owned());
        }
        fs::write(&dest, &bytes).ok()?;
        let _ = fs::remove_file(path);
        Some(dest.to_string_lossy().into_owned())
    }

    /// Читает JSON-документ. Повреждённый JSON уходит в backups/, клиент
    /// получает None и флаг recovered.
    pub fn read_json(&self, path: &Path, label: &str) -> ReadOut {
        let Ok(text) = fs::read_to_string(path) else {
            return ReadOut { text: None, revision: 0, recovered: false, backup: None };
        };
        match serde_json::from_str::<serde_json::Value>(&text) {
            Ok(v) if v.is_object() => {
                let revision = v.get("revision").and_then(|r| r.as_u64()).unwrap_or(0);
                ReadOut { text: Some(text), revision, recovered: false, backup: None }
            }
            _ => {
                let backup = self.backup(path, label);
                ReadOut { text: None, revision: 0, recovered: true, backup }
            }
        }
    }

    pub fn read_doc(&self, name: &str) -> Result<ReadOut, String> {
        let _g = self.lock.lock().map_err(|_| "io: блокировка хранилища")?;
        let path = self.doc_path(name)?;
        Ok(self.read_json(&path, &name.replace('/', "-")))
    }

    /// Атомарная запись. expected — ревизия, на которой основаны изменения
    /// (None — создать/перезаписать без проверки). Возвращает новую ревизию.
    pub fn write_doc(&self, name: &str, expected: Option<u64>, text: &str) -> Result<u64, String> {
        let _g = self.lock.lock().map_err(|_| "io: блокировка хранилища")?;
        let path = self.doc_path(name)?;
        let limit = if name.starts_with("dictionaries/") { MAX_DICT_BYTES } else { 4 * 1024 * 1024 };
        if text.len() > limit {
            return Err("invalidInput: документ настроек слишком велик".into());
        }
        let mut value: serde_json::Value =
            serde_json::from_str(text).map_err(|_| "invalidInput: некорректный JSON")?;
        if !value.is_object() {
            return Err("invalidInput: ожидался JSON-объект".into());
        }
        let current = self.read_json(&path, &name.replace('/', "-")).revision;
        if let Some(exp) = expected {
            if exp != current {
                return Err("conflict".into());
            }
        }
        let next_rev = current + 1;
        value["revision"] = serde_json::Value::from(next_rev);
        let bytes = serde_json::to_vec(&value).map_err(|e| format!("io: {e}"))?;
        write_atomic(&path, &bytes)?;
        Ok(next_rev)
    }

    pub fn list_themes(&self) -> Result<Vec<(String, String)>, String> {
        let _g = self.lock.lock().map_err(|_| "io: блокировка хранилища")?;
        let dir = self.root.join("themes");
        let mut out = Vec::new();
        let Ok(rd) = fs::read_dir(&dir) else { return Ok(out) };
        for entry in rd.flatten() {
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else { continue };
            let Some(id) = name.strip_suffix(".leaftheme.json") else { continue };
            if !valid_theme_id(id) {
                continue;
            }
            let r = self.read_json(&path, &format!("theme-{id}"));
            if let Some(text) = r.text {
                out.push((id.to_string(), text));
            }
        }
        out.sort();
        Ok(out)
    }

    pub fn read_theme(&self, id: &str) -> Result<ReadOut, String> {
        let _g = self.lock.lock().map_err(|_| "io: блокировка хранилища")?;
        let path = self.theme_path(id)?;
        Ok(self.read_json(&path, &format!("theme-{id}")))
    }

    pub fn write_theme(&self, id: &str, expected: Option<u64>, text: &str) -> Result<u64, String> {
        let _g = self.lock.lock().map_err(|_| "io: блокировка хранилища")?;
        let path = self.theme_path(id)?;
        if text.len() > MAX_THEME_BYTES {
            return Err("invalidInput: файл темы больше 64 КиБ".into());
        }
        let mut value: serde_json::Value =
            serde_json::from_str(text).map_err(|_| "invalidInput: некорректный JSON темы")?;
        if !value.is_object() {
            return Err("invalidInput: ожидался JSON-объект темы".into());
        }
        let current = self.read_json(&path, &format!("theme-{id}")).revision;
        if let Some(exp) = expected {
            if exp != current {
                return Err("conflict".into());
            }
        }
        let next_rev = current + 1;
        value["revision"] = serde_json::Value::from(next_rev);
        let bytes = serde_json::to_vec(&value).map_err(|e| format!("io: {e}"))?;
        write_atomic(&path, &bytes)?;
        Ok(next_rev)
    }

    pub fn delete_theme(&self, id: &str) -> Result<(), String> {
        let _g = self.lock.lock().map_err(|_| "io: блокировка хранилища")?;
        let path = self.theme_path(id)?;
        match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("io: {e}")),
        }
    }
}

/// Временный файл в каталоге назначения, flush + sync, затем rename.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("io: путь без каталога")?;
    fs::create_dir_all(dir).map_err(|e| format!("io: {e}"))?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| format!("io: {e}"))?;
    tmp.write_all(bytes).map_err(|e| format!("io: {e}"))?;
    tmp.as_file().sync_all().map_err(|e| format!("io: {e}"))?;
    tmp.persist(path).map_err(|e| format!("io: {}", e.error))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn doc_roundtrip_and_revision() {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        let r0 = v.read_doc("settings.json").unwrap();
        assert!(r0.text.is_none() && r0.revision == 0);
        let rev = v.write_doc("settings.json", Some(0), r#"{"schemaVersion":1,"a":1}"#).unwrap();
        assert_eq!(rev, 1);
        let r1 = v.read_doc("settings.json").unwrap();
        assert_eq!(r1.revision, 1);
        assert!(r1.text.unwrap().contains("\"revision\":1"));
        // Устаревшая ревизия — конфликт, файл не тронут.
        assert_eq!(v.write_doc("settings.json", Some(0), r#"{"a":2}"#).unwrap_err(), "conflict");
        assert_eq!(v.read_doc("settings.json").unwrap().revision, 1);
        let rev2 = v.write_doc("settings.json", Some(1), r#"{"a":2}"#).unwrap();
        assert_eq!(rev2, 2);
    }

    #[test]
    fn corrupt_doc_is_backed_up() {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        fs::create_dir_all(d.path()).unwrap();
        fs::write(d.path().join("settings.json"), b"{not json").unwrap();
        let r = v.read_doc("settings.json").unwrap();
        assert!(r.text.is_none() && r.recovered);
        let backup = r.backup.unwrap();
        assert_eq!(fs::read(backup).unwrap(), b"{not json");
        assert!(!d.path().join("settings.json").exists());
        // После восстановления запись начинается с ревизии 1.
        assert_eq!(v.write_doc("settings.json", None, r#"{"ok":true}"#).unwrap(), 1);
    }

    #[test]
    fn rejects_unknown_names_and_bad_json() {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        assert!(v.read_doc("../evil.json").is_err());
        assert!(v.write_doc("settings.json", None, "[1,2]").is_err());
        assert!(v.write_doc("settings.json", None, "not json").is_err());
        assert!(v.write_doc("dictionaries/personal.json", None, r#"{"words":[]}"#).is_ok());
    }

    #[test]
    fn theme_files_are_validated_and_removed() {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new(d.path());
        assert!(v.write_theme("Bad/Id", None, "{}").is_err());
        assert!(v.write_theme("-bad", None, "{}").is_err());
        let rev = v.write_theme("my-theme", None, r#"{"schemaVersion":1,"id":"my-theme"}"#).unwrap();
        assert_eq!(rev, 1);
        assert!(v.write_theme("my-theme", Some(0), r#"{"schemaVersion":1}"#).is_err());
        assert!(v.write_theme("my-theme", Some(1), r#"{"schemaVersion":1}"#).is_ok());
        let list = v.list_themes().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].0, "my-theme");
        v.delete_theme("my-theme").unwrap();
        assert!(v.list_themes().unwrap().is_empty());
        v.delete_theme("my-theme").unwrap();
    }
}
