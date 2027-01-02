import {markdownLanguage} from '@codemirror/lang-markdown'
import {syntaxTree} from '@codemirror/language'
import {Decoration,EditorView,ViewPlugin,type ViewUpdate} from '@codemirror/view'
import type {Range} from '@codemirror/state'

// Use the incremental Markdown tree. Delimiters stay visible and editable.
// Quote/list markers are styled separately from the text they introduce.
const tokens:Record<string,string>={
 StrongEmphasis:'strong',Emphasis:'em',Strikethrough:'strike',QuoteMark:'quote',
 ListMark:'list',HorizontalRule:'list',Link:'link',Image:'link',URL:'url',
 LinkMark:'bracket',InlineCode:'code',CodeText:'code',CodeMark:'code',CodeInfo:'info',
 Comment:'comment',CommentBlock:'comment',Escape:'escape'
}
function highlights(view:EditorView){
 const tree=syntaxTree(view.state)
 const marks:Range<Decoration>[]=[]
 for(const {from,to} of view.visibleRanges){
  tree.iterate({from,to,enter(node){
   const kind=/^(ATX|Setext)Heading[1-6]$/.test(node.name)?'heading':tokens[node.name]
   if(!kind)return
   const start=Math.max(node.from,from),end=Math.min(node.to,to)
   if(start<end)marks.push(Decoration.mark({class:'md-'+kind}).range(start,end))
  }})
 }
 return Decoration.set(marks,true)
}
export const sourceExtensions=[markdownLanguage,ViewPlugin.fromClass(class{
 decorations:ReturnType<typeof highlights>
 constructor(view:EditorView){this.decorations=highlights(view)}
 update(u:ViewUpdate){
  if(u.viewportChanged||u.docChanged||syntaxTree(u.startState)!==syntaxTree(u.state))
   this.decorations=highlights(u.view)
 }
},{decorations:p=>p.decorations})]
