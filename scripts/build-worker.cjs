// Собирает spell-worker.ts в IIFE-строку (spell-worker.generated.ts), которую
// основной бандл запускает как Blob-Worker (работает и в Tauri, и в file:// HTML).
const fs = require('fs'), path = require('path'), esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const r = esbuild.buildSync({ entryPoints: [path.join(root, 'spell-worker.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2020', minify: true, legalComments: 'none', logLevel: 'warning' });
const code = r.outputFiles[0].text;
// Защита от преждевременного </script> при инлайне в Leafmark.html.
const safe = code.replace(/<\/script/gi, '<\\/script');
fs.writeFileSync(path.join(root, 'spell-worker.generated.ts'), '// СГЕНЕРИРОВАНО scripts/build-worker.cjs — не редактировать вручную.\nexport const SPELL_WORKER_CODE: string = ' + JSON.stringify(safe) + '\n');
console.log('spell-worker.generated.ts', (safe.length / 1024).toFixed(0) + ' KiB');
