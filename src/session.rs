// The webview supplies tab IDs only. Paths come from the native open/save dialogs.
use super::{err, Db, Doc};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{Manager, State};

type Entry = (PathBuf, usize, bool);
type Restored = (u32, String, String, usize, bool);

fn store(path: &Path, docs: &HashMap<u32, Doc>, tabs: &[(u32, usize, bool)]) -> Result<(), String> {
    let entries: Vec<_> = tabs
        .iter()
        .filter_map(|(id, head, active)| Some((docs.get(id)?.path.as_ref()?, *head, *active)))
        .collect();
    let dir = path.parent().ok_or("Нет папки приложения")?;
    fs::create_dir_all(dir).map_err(err)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(err)?;
    serde_json::to_writer(&mut tmp, &entries).map_err(err)?;
    tmp.flush().map_err(err)?;
    tmp.persist(path).map_err(err)?;
    Ok(())
}

fn restore(
    path: &Path,
    docs: &mut HashMap<u32, Doc>,
    first: u32,
) -> Result<(Vec<Restored>, usize), String> {
    let data = match fs::read(path) {
        Ok(data) => data,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((vec![], 0)),
        Err(e) => return Err(err(e)),
    };
    let entries: Vec<Entry> = serde_json::from_slice(&data).map_err(err)?;
    let mut result = Vec::new();
    let total = entries.len();
    for (p, head, active) in entries {
        if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("md"))
            || !p.is_file()
            || docs.values().any(|d| d.path.as_ref() == Some(&p))
        {
            continue;
        }
        let Ok(text) = fs::read_to_string(&p) else {
            continue;
        };
        let id = first
            .checked_add(result.len() as u32)
            .ok_or("Слишком много вкладок")?;
        if docs.contains_key(&id) {
            return Err("Номер вкладки занят".into());
        }
        result.push((id, p.display().to_string(), text.clone(), head, active));
        docs.insert(
            id,
            Doc {
                path: Some(p),
                base: text,
            },
        );
    }
    let missing = total - result.len();
    Ok((result, missing))
}

fn session_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(err)?.join("session.json"))
}

#[tauri::command]
pub fn save_session(
    app: tauri::AppHandle,
    state: State<Db>,
    tabs: Vec<(u32, usize, bool)>,
) -> Result<(), String> {
    let docs = state.lock().map_err(err)?;
    store(&session_file(&app)?, &docs, &tabs)
}

#[tauri::command]
pub fn restore_session(
    app: tauri::AppHandle,
    state: State<Db>,
    first: u32,
) -> Result<(Vec<Restored>, usize), String> {
    let mut docs = state.lock().map_err(err)?;
    restore(&session_file(&app)?, &mut docs, first)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_remember_open_files_and_reload_current_contents() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("план.md");
        let session = dir.path().join("session.json");
        let mut docs = HashMap::new();
        docs.insert(
            2,
            Doc {
                path: Some(file.clone()),
                base: "old text".into(),
            },
        );
        docs.insert(3, Doc::default());
        store(
            &session,
            &docs,
            &[(2, 9, true), (3, 0, false), (4, 0, false)],
        )
        .unwrap();
        assert!(!fs::read_to_string(&session).unwrap().contains("old text"));
        fs::write(&file, "edited elsewhere").unwrap();
        docs.clear();
        let (tabs, missing) = restore(&session, &mut docs, 8).unwrap();
        assert_eq!(missing, 0);
        assert_eq!(
            tabs,
            vec![(
                8,
                file.display().to_string(),
                "edited elsewhere".into(),
                9,
                true
            )]
        );
        assert_eq!(docs[&8].base, "edited elsewhere");
        store(&session, &docs, &[]).unwrap();
        assert_eq!(fs::read_to_string(session).unwrap(), "[]");
    }
    #[test]
    fn skip_missing_and_non_markdown_files() {
        let dir = tempfile::tempdir().unwrap();
        let session = dir.path().join("session.json");
        let entries = vec![
            (dir.path().join("missing.md"), 1, true),
            (session.clone(), 0, false),
        ];
        fs::write(&session, serde_json::to_vec(&entries).unwrap()).unwrap();
        assert_eq!(
            restore(&session, &mut HashMap::new(), 0).unwrap(),
            (vec![], 2)
        );
    }
}
