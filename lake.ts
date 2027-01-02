// Layered cut-paper engraving in the unused bottom of the outline
export function lake(){
 let n=198347
 function random(){n=(n*16807)%2147483647;return n/2147483647}
 const f=n=>Math.round(n*10)/10
 function pine(x,y,h,v=1){
   const pts=[0,-1]
   for(let j=1;j<=11;j++){
     let w=f(h*(.023+j*.012)*v*(.65+.35*random())), t=f(-h*(.97-j*.079))
     pts.push([w,t],[f(w*.43),f(t-.016*h)])
   }
   const right=pts.slice(2),pair=([X,Y])=>X+','+Y
   return 'M'+f(x)+' '+f(y)+'l'+f(-.012*h)+' '+f(-.13*h)+' '+f(.012*h)+' '+f(-.87*h)+' '+right.map((p,i)=>{const a=i?right[i-1]:[0,-h];return pair([f(p[0]-a[0]),f(p[1]-a[1])])}).join(' ')+'L'+f(x)+' '+f(y-h*.08)+' '+right.reverse().map(p=>pair([f(x-p[0]*(.87+random()*.2)),f(y+p[1]+h*.012)])).join(' ')+' '+f(x)+' '+f(y-h)+' '+f(x+.012*h)+' '+f(y)+'Z'
 }
 const landscape=(d,varName,o=1)=>'<path fill="var(--'+varName+')" opacity="'+o+'" d="'+d+'"/>'
 function trees(start,end,fn,step,height){
   let p=''
   for(let x=start;x<end;x+=step*(.55+random())){
     const h=height*(.26+random()*.88)
     p+=pine(x,fn(x),h,.75+random()*.42)
   }
   return p
 }
 function hill(fn,base,step,height){
   let s='M-5 '+base
   for(let x=-5;x<=286;x+=2)s+=' L'+x+' '+f(fn(x)+random()*.9)
   return s+' L286 '+base+'Z'+trees(-5,286,fn,step,height)
 }
 let s='<svg viewBox="0 0 280 250" fill="none" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="water" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--lake)" stop-opacity=".36"/><stop offset="1" stop-color="var(--lake)" stop-opacity=".09"/></linearGradient><radialGradient id="glow"><stop stop-color="var(--sun)" stop-opacity=".33"/><stop offset="1" stop-color="var(--sun)" stop-opacity="0"/></radialGradient></defs>'
 s+='<circle cx="185" cy="86" r="80" fill="url(#glow)"/><circle cx="185" cy="86" r="22.5" fill="var(--sun)"/>'
 s+='<g stroke="var(--wood4)" opacity=".72" stroke-width="1.25" stroke-linecap="round"><path d="M92 48q4-1 7 3 2-5 7-6M117 36q3 0 5 2 1-3 5-4M135 54q2-1 5 1 1-2 4-3"/></g>'
 s+=landscape(hill(x=>94+9*Math.sin(x/35+3)+2*Math.cos(x/10)+6*Math.sin(x/76),133,2.1,3),'wood1',.62)
 s+=landscape(hill(x=>109+7*Math.sin(x/28+1.52)+4*Math.cos(x/19)+6*Math.sin(x/54),135,2.2,6),'wood1')
 s+=landscape(hill(x=>126+6*Math.sin(x/32-2)+2*Math.cos(x/11)-Math.max(0,x-171)*.28,141,2.9,13),'wood2',.8)
 s+='<path d="M0 139H280V251H0Z" fill="url(#water)"/>'
 s+=landscape('M-3 97Q36 100 59 125L127 144 129 147H-3Z'+trees(-4,123,x=>111+x*.30,3.8,20),'wood2')
 s+=landscape('M286 120L184 151 176 154H285Z'+trees(183,287,x=>209-x*.31,3.7,23),'wood3')
 s+=landscape('M0 122L70 159L110 161L116 164H0Z'+trees(-5,100,x=>134+x*.29,4.2,27),'wood3')
 for(let j=0;j<90;j++){
    const x=random()*280,y=141+random()*104
    s+=landscape('M'+f(x)+' '+f(y)+'h'+f(2+random()*34)+'l-4 .8Z','wood2',f(random()*.45+.1))
 }
 for(let i=0;i<38;i++){
    s+=landscape('M'+f(160+random()*34)+' '+f(140+random()*88)+'h'+f(3+random()*16)+'v1Z','glint',.65)
 }
 s+=landscape('M285 146L257 157 226 161 204 168 160 171 146 174H285Z'+trees(155,284,x=>173-Math.max(0,x-190)*.17,4.8,27)+pine(240,166,45)+pine(250,165,48)+pine(270,165,68),'wood4',.94)
 s+=landscape('M281 174H148L215 183 261 181 282 193Z','wood4',.12)
 s+=landscape('M95 190q15 3 32-1l-6 5H101Z M109 189v-4h3v4zM112 188l10 9 -2 0 -11-8Z','wood5')
 s+='<circle cx="110.5" cy="183.8" r="1.55" fill="var(--wood5)"/>'
 s+=landscape('M95 196l28 1 -21 1Z','wood4',.36)
 s+=landscape('M-1 176Q39 190 44 209L87 219 112 231H-1Z'+trees(0,89,x=>196+x*.29,7,43)+pine(37,208,75)+pine(13,201,88)+pine(62,218,58),'wood4')
 s+=landscape('M-2 198L38 208 81 233 127 242 147 251H-2Z M285 200L245 211 215 235 167 250H285Z'+pine(2,228,162)+pine(27,217,101)+pine(56,236,80)+pine(83,241,47)+pine(69,233,54)+pine(43,231,102)+pine(96,241,36)+trees(4,115,x=>212+x*.3,5,39)+pine(266,225,96)+pine(240,238,85)+pine(251,241,64)+pine(225,243,58)+pine(197,251,26)+trees(204,292,x=>249-(x-209)*.4,6,45),'wood5')
 return s+'</svg>'
}
