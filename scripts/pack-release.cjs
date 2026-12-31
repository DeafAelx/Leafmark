// Preserve the existing Windows packaging entry point.
const {execFileSync}=require('node:child_process')
execFileSync('cmd.exe',['/d','/c','build.cmd'],{cwd:require('node:path').resolve(__dirname,'..'),stdio:'inherit'})
