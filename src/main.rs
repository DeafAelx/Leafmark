#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod model;
mod settings;
mod session;
mod grammar;
#[cfg(feature="ai")] mod ai;
#[cfg(feature="ai")] mod provider;
#[cfg(feature="ai")] mod download;
#[cfg(feature="ai")] mod vault;
use std::{fs,io::Write,path::{Path,PathBuf},sync::Mutex};
use rfd::FileDialog;
use tauri::{Manager,State};
use settings::Vault;
#[derive(Default)]struct Doc{path:Option<PathBuf>,base:String}
type Db=Mutex<std::collections::HashMap<u32,Doc>>;
#[tauri::command]
fn forget(tab:u32,state:State<Db>){if let Ok(mut docs)=state.lock(){docs.remove(&tab);}}
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn dialog()->FileDialog{FileDialog::new().add_filter("Markdown",&["md"])}
#[tauri::command]
fn load(tab:u32,mode:String,state:State<Db>)->Result<Option<(String,String)>,String>{
 let mut docs=state.lock().map_err(err)?;let d=docs.entry(tab).or_default();
 if mode=="new"{*d=Doc::default();return Ok(Some((String::new(),String::new())))}
 let Some(p)=(match mode.as_str(){
 "reload"=>d.path.clone(),
 "startup"=>std::env::args_os().skip(1).map(PathBuf::from).find(|p|p.extension().is_some_and(|x|x.eq_ignore_ascii_case("md"))&&p.is_file()),
 _=>dialog().pick_file()
 })else{return Ok(None)};
 let text=fs::read_to_string(&p).map_err(err)?;
 let name=p.display().to_string();*d=Doc{path:Some(p),base:text.clone()};Ok(Some((name,text)))
}
fn write_file(p:&Path,text:&str,base:Option<&str>)->Result<(),String>{
 if base==Some(text){return Ok(())}
 let mut tmp=tempfile::NamedTempFile::new_in(p.parent().ok_or("Путь не найден")?).map_err(err)?;
 tmp.write_all(text.as_bytes()).map_err(err)?;tmp.as_file().sync_all().map_err(err)?;
 if let Some(old)=base{if fs::read(p).ok().as_deref()!=Some(old.as_bytes()){return Err("CONFLICT".into())}tmp.persist(p).map_err(err)?;}else{tmp.persist_noclobber(p).map_err(err)?;}Ok(())
}
#[tauri::command]
fn save(tab:u32,text:String,copy:bool,state:State<Db>)->Result<Option<String>,String>{
 let mut docs=state.lock().map_err(err)?;let d=docs.entry(tab).or_default();let fresh=copy||d.path.is_none();
 let Some(mut p)=(if fresh{dialog().set_file_name("Документ.md").save_file()}else{d.path.clone()})else{return Ok(None)};
 if p.extension().is_none(){p.set_extension("md");}if !p.extension().is_some_and(|x|x.eq_ignore_ascii_case("md")){return Err("Выберите файл .md".into())}
 if fresh&&p.exists(){return Err("Для копии укажите новое имя файла".into())}
 write_file(&p,&text,if fresh{None}else{Some(&d.base)})?;let name=p.display().to_string();*d=Doc{path:Some(p),base:text};Ok(Some(name))
}
/// Чтение документа настроек из per-user каталога данных приложения.
#[tauri::command]
fn prefs_read(name:String,vault:State<Vault>)->Result<settings::ReadOut,String>{vault.read_doc(&name)}
#[tauri::command]
fn prefs_write(name:String,expected:Option<u64>,text:String,vault:State<Vault>)->Result<u64,String>{vault.write_doc(&name,expected,&text)}
#[tauri::command]
fn theme_list(vault:State<Vault>)->Result<Vec<(String,String)>,String>{vault.list_themes()}
#[tauri::command]
fn theme_read(id:String,vault:State<Vault>)->Result<settings::ReadOut,String>{vault.read_theme(&id)}
#[tauri::command]
fn theme_write(id:String,expected:Option<u64>,text:String,vault:State<Vault>)->Result<u64,String>{vault.write_theme(&id,expected,&text)}
#[tauri::command]
fn theme_delete(id:String,vault:State<Vault>)->Result<(),String>{vault.delete_theme(&id)}
fn main(){
 let app=tauri::Builder::default().setup(|app|{
  let dir=app.path().app_data_dir().unwrap_or_else(|_|PathBuf::from("."));app.manage(Vault::new(dir));Ok(())
 }).manage(Db::default()).invoke_handler(tauri::generate_handler![load,save,forget,session::save_session,session::restore_session,model::edit,model::view,prefs_read,prefs_write,theme_list,theme_read,theme_write,theme_delete,
    grammar::grammar,
    #[cfg(feature="ai")] ai::ai_models,
    #[cfg(feature="ai")] ai::ai_credential,
    #[cfg(feature="ai")] download::ai_download,
    #[cfg(feature="ai")] download::ai_status,
    #[cfg(feature="ai")] download::ai_pause,
    #[cfg(feature="ai")] download::ai_remove,
    #[cfg(feature="ai")] ai::ai_local,
    #[cfg(feature="ai")] ai::ai_cloud
 ]).build(tauri::generate_context!()).expect("Ошибка запуска Leafmark");
 app.run(|_,_|{});
}
#[cfg(test)]mod tests{use super::*;
#[test]fn conflict(){let d=tempfile::tempdir().unwrap();let p=d.path().join("тест.md");write_file(&p,"а",None).unwrap();fs::write(&p,"б").unwrap();assert_eq!(write_file(&p,"в",Some("а")).unwrap_err(),"CONFLICT");assert_eq!(fs::read_to_string(&p).unwrap(),"б");write_file(&p,"в",Some("б")).unwrap();assert_eq!(fs::read_to_string(p).unwrap(),"в");}}
