use base64::{engine::general_purpose::STANDARD as B,Engine};
use regex::Regex;
use serde::Serialize;
use std::sync::LazyLock;
use pulldown_cmark::{Parser,Options,html};
static PREFIX:LazyLock<Regex>=LazyLock::new(||Regex::new(r"^([ \t]*)(#{1,6}|[-+*]|[0-9]+[.)]|>)(?:[ \t]+|$)(?:\[[ xX]\](?:[ \t]+|$))?").unwrap());
#[derive(Serialize,Clone,Default,Debug)]
pub struct Row {pub raw:String,eol:String,pub body:String,pub prefix:String,pub kind:String,pub level:usize,pub parent:Option<usize>,pub done:bool,pub task:bool,pub html:String,indent:usize}
fn render(s:&str)->String{let mut h=String::new();html::push_html(&mut h,Parser::new_ext(s,Options::ENABLE_TABLES|Options::ENABLE_STRIKETHROUGH));h}
fn decode(s:&str)->Option<String>{
 let x=s.strip_prefix("<!--")?.strip_suffix(" done -->")?;
 let x=x.strip_prefix(' ').unwrap_or(x);
 let t=if let Some(y)=x.strip_prefix("leaf64:"){String::from_utf8(B.decode(y).ok()?).ok()?}else{x.to_string()};
 if t.contains(['\r','\n'])||!PREFIX.is_match(&t)||t.trim_start().starts_with('>'){None}else{Some(t)}
}
fn mark(s:&str)->String{if s.contains("--"){format!("<!-- leaf64:{} done -->",B.encode(s))}else{format!("<!-- {s} done -->")}}
fn line(raw:&str,eol:&str,literal:bool)->Row{
 let decoded=if literal{None}else{decode(raw)};let s=decoded.as_deref().unwrap_or(raw);
 let mut r=Row{raw:raw.into(),eol:eol.into(),body:s.into(),done:decoded.is_some(),kind:if literal{"raw"}else{"p"}.into(),..Default::default()};
 if !literal {if let Some(c)=PREFIX.captures(s){let m=&c[2];let n=c.get(0).unwrap().end();r.indent=c[1].len();r.prefix=s[..n].into();r.body=s[n..].into();r.done|=r.prefix.contains("[x]")||r.prefix.contains("[X]");r.task=r.done||r.prefix.contains("[ ]");r.kind=if m.starts_with('#'){r.level=m.len();"h"}else if m==">"{"q"}else if m.len()>1{"ol"}else{"ul"}.into();}}
 r.html=if literal{String::new()}else{render(&r.body)};r
}
fn list(r:&Row)->bool{matches!(r.kind.as_str(),"ul"|"ol")}
pub fn parse(s:&str)->Vec<Row>{
 let mut rows:Vec<Row>=vec![];let mut heads:Vec<usize>=vec![];let mut items:Vec<usize>=vec![];let mut fence:Option<(char,usize)>=None;let mut comment=false;
 for part in s.split_inclusive('\n'){
 let a=part.strip_suffix('\n').unwrap_or(part);let raw=a.strip_suffix('\r').unwrap_or(a);let t=raw.trim_start();let mut lit=true;
 if let Some((ch,n))=fence{if t.trim_end().len()>=n&&t.trim_end().chars().all(|v|v==ch){fence=None}}
 else if comment{comment=!t.contains("-->")}
 else if t.starts_with("```")||t.starts_with("~~~"){let ch=t.chars().next().unwrap();fence=Some((ch,t.chars().take_while(|&x|x==ch).count()))}
 else if t.starts_with("<!--")&&decode(raw).is_none(){comment=!t.contains("-->")}
 else{lit=(raw.len()-t.len()>=4&&items.is_empty())||t.starts_with('|')||t.contains("<!--")&&decode(raw).is_none();}
 let mut r=line(raw,&part[raw.len()..],lit);let i=rows.len();
 if r.kind=="h"{items.clear();while heads.last().is_some_and(|&j|rows[j].level>=r.level){heads.pop();}r.parent=heads.last().copied();heads.push(i)}else{
 if list(&r){while items.last().is_some_and(|&j|rows[j].indent>=r.indent){items.pop();}}else if !t.is_empty()&&!raw.starts_with([' ','\t']){items.clear()}
 r.parent=items.last().or(heads.last()).copied();if list(&r){items.push(i)} }
 rows.push(r)
 }
 if rows.is_empty(){rows.push(line("","",false))}rows
}
fn join(v:&[Row])->String{v.iter().map(|r|format!("{}{}",r.raw,r.eol)).collect()}
fn end(v:&[Row],i:usize)->usize{(i+1..v.len()).find(|&j|v[j].parent.is_none_or(|p|p<i)).unwrap_or(v.len())}
fn unchecked(prefix:&str)->String{prefix.replace("[x]","[ ]").replace("[X]","[ ]")}
fn set(r:&mut Row,b:bool){if r.task&&r.done!=b{let prefix=unchecked(&r.prefix);let mut s=format!("{}{}",prefix,r.body);if !prefix.contains("[ ]"){s=format!("{}[ ] {}",r.prefix,r.body)}r.raw=if b{mark(&s)}else{s};r.done=b;}}
fn reconcile(v:&mut [Row],mut p:Option<usize>){while let Some(i)=p{let sub=&v[i+1..end(v,i)];if sub.iter().any(|r|r.task){let b=sub.iter().all(|r|!r.task||r.done);set(&mut v[i],b)}p=v[i].parent}}
#[tauri::command]
pub fn edit(text:String,i:usize,op:String,value:String)->Result<(String,usize),String>{
 let bom=if text.starts_with('\u{feff}'){"\u{feff}"}else{""};let mut v=parse(&text[bom.len()..]);let r=v.get(i).ok_or("Строка не найдена")?.clone();let e=end(&v,i);let mut focus=i;let nl=v.iter().find(|x|!x.eol.is_empty()).map_or("\r\n".to_string(),|x|x.eol.clone());
 match op.as_str(){
 "toggle" if r.task=>{for x in &mut v[i..e]{set(x,!r.done)}reconcile(&mut v,r.parent)},
 "delete_forward"=>{if i+1<v.len(){let next=v.remove(i+1);v[i].raw.push_str(&next.raw);v[i].eol=next.eol;}},
 "delete"|"backspace" if r.body.trim().is_empty()=>{v.remove(i);if i==v.len()&&i>0{focus-=1;if r.eol.is_empty(){v[focus].eol.clear()}}},
 "enter"=>{focus=if list(&r)||r.level>0{e}else{i+1};let mut prefix=unchecked(&r.prefix);if r.kind=="ol"{let num=prefix.trim_start().chars().take_while(char::is_ascii_digit).collect::<String>();prefix=prefix.replacen(&num,&(num.parse::<u64>().unwrap_or(0).saturating_add(1)).to_string(),1)}if matches!(r.kind.as_str(),"p"|"raw"){prefix.clear()}let last=focus==v.len()&&v[focus-1].eol.is_empty();if last{v[focus-1].eol=nl.clone()}v.insert(focus,line(&prefix,if last&& !prefix.is_empty(){""}else{&nl},false));let mut w=parse(&join(&v));if focus<w.len(){let p=w[focus].parent;reconcile(&mut w,p);v=w}},
 "indent"|"outdent" if list(&r)||r.level>0=>{let plus=op=="indent";let prev=(0..i).rev().find(|&j|v[j].parent==r.parent&&!v[j].raw.trim().is_empty());let delta=if plus{let j=prev.ok_or("Нет предыдущего пункта")?;if list(&r)!=list(&v[j])||r.level!=v[j].level{return Err("Нужен предыдущий пункт того же уровня".into())}if v[j].kind=="ol"{v[j].prefix.trim_start().split(['.',')']).next().unwrap().len()+2}else{2}}else if list(&r){if r.indent==0{return Err("Верхний уровень".into())}r.indent.saturating_sub(r.parent.map_or(0,|j|v[j].indent))}else{if r.level==1{return Err("Верхний уровень".into())}1};
 for x in &mut v[i..e]{let s=format!("{}{}",x.prefix,x.body);let t:String=if x.level>0{if plus&&x.level==6{format!("- {}",s[6..].trim_start())}else if plus{format!("#{s}")}else{s[1..].into()}}else if list(&r){if plus{format!("{}{s}"," ".repeat(delta))}else{s.strip_prefix(&" ".repeat(delta)).unwrap_or(&s).into()}}else{continue};x.raw=if x.done&&x.raw.starts_with("<!--"){mark(&t)}else{t};}
 },
 "type"=>{let p=match value.as_str(){"p"=>"","ul"=>"- ","ol"=>"1. ","task"=>"- [ ] ","q"=>"> ","h1"=>"# ","h"=>"## ","h3"=>"### ","h4"=>"#### ","h5"=>"##### ","h6"=>"###### ","section"=>"## [ ] ","code"=>"",_=>return Err("Тип блока неизвестен".into())};let s=if value=="code"{format!("```{nl}{}{nl}```",r.body)}else{format!("{}{p}{}",if matches!(value.as_str(),"ul"|"ol"|"task"){&r.prefix[..r.indent]}else{""},r.body)};v[i].raw=if r.done&&p.contains("[ ]"){mark(&s)}else{s}},
 _=>return Err("Операция недоступна".into())}
 Ok((format!("{bom}{}",join(&v)),focus))
}
#[tauri::command]
pub fn view(text:String)->(Vec<Row>,String,Vec<(String,usize)>){let rows=parse(text.strip_prefix('\u{feff}').unwrap_or(&text));let mut md=String::new();for (i,x) in rows.iter().enumerate(){if x.task{let p=unchecked(&x.prefix).replace("[ ] ","").replace("[ ]","");md+=&format!("{p}<span data-leaf=\"{i}\"></span>{}{}",x.body,x.eol)}else{md+=&x.raw;md+=&x.eol}}
 // Pair rendered blocks with their original Markdown line, including repeated titles.
 use pulldown_cmark::{Event,Tag};
 let mut starts=vec![0];starts.extend(md.match_indices('\n').map(|(i,_)|i+1));
 let mut marks=Vec::new();
 for (event,range) in Parser::new_ext(&md,Options::ENABLE_TABLES|Options::ENABLE_STRIKETHROUGH).into_offset_iter(){
  let name=match event{
   Event::Start(Tag::Heading{level,..})=>level.to_string(),
   Event::Start(Tag::Paragraph)=>"p".into(),Event::Start(Tag::Item)=>"li".into(),
   Event::Start(Tag::CodeBlock(_))=>"pre".into(),Event::Start(Tag::Table(_))=>"table".into(),
   Event::Rule=>"hr".into(),_=>continue};
  marks.push((name,starts.partition_point(|&v|v<=range.start)-1));
 }
 (rows,render(&md),marks)}
#[cfg(test)]mod tests{use super::*;
#[test]
fn github_checkboxes(){
 let text="- [x] Билеты\r\n- [X] Домик\r\n- [ ] Карта";
 let (rows,html,_)=view(text.to_string());
 assert_eq!(rows.iter().filter(|r|r.task&&r.done).count(),2);
 assert_eq!(join(&rows),text);
 assert!(!html.contains("[X]"));
 assert_eq!(edit(text.into(),1,"toggle".into(),String::new()).unwrap().0,text.replace("[X]","[ ]"));
}
fn toggle(t:&str,i:usize)->String{edit(t.into(),i,"toggle".into(),String::new()).unwrap().0}
#[test]fn branches(){let s="# [ ] План\r\n## Подраздел\n- [ ] A\n  - [ ] B\n  - [ ] C\n# Конец\n";let t=toggle(s,0);assert_eq!(t.matches(" done -->").count(),4);assert_eq!(toggle(&t,0),s);assert_eq!(toggle(&t,3).matches(" done -->").count(),1)}
#[test]fn encoded(){let s="- [ ] a --> b";assert_eq!(toggle(&toggle(s,0),0),s)}
#[test]fn literal(){let s="```md\n<!-- - x done -->\n```\n<!-- текст -->\n- список\n";assert!(!parse(s).iter().any(|x|x.task));assert_eq!(join(&parse(s)),s)}
#[test]fn delete(){assert_eq!(edit("a\r\n- [ ] \r\nb".into(),1,"delete".into(),String::new()).unwrap().0,"a\r\nb")}
#[test]fn old(){assert_eq!(toggle("<!--   - пример done -->",0),"  - [ ] пример")}
}

#[test]fn remove_next_only(){
 let del=|s:&str|edit(s.into(),0,"delete_forward".into(),String::new()).unwrap().0;
 assert_eq!(del("A\r\nB\r\nC"),"AB\r\nC");
 assert_eq!(del("A\r\n- B"),"A- B");assert_eq!(del("A"),"A");
}
