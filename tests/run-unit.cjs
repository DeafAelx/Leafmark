// Сборка TS-модулей в CJS и запуск unit-тестов Node.
// Вывод дочерних процессов перехватывается и печатается целиком, чтобы
// результат было видно в любом терминале (в т.ч. с перенаправлением).
const esbuild = require('esbuild'), path = require('path'), fs = require('fs'), { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'tmp', 'unit');
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) fs.rmSync(path.join(out, f), { force: true });
const unitDir = path.join(__dirname, 'unit');
const files = fs.readdirSync(unitDir).filter(f => f.endsWith('.test.ts')).sort();
let failed = false, totalPass = 0, totalFail = 0;
for (const f of files) {
  let res;
  try { res = esbuild.buildSync({ entryPoints: [path.join(unitDir, f)], outdir: out, bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['node:test', 'node:assert/strict', 'nspell'], logLevel: 'silent' }); }
  catch (e) { console.log('BUILD FAIL', f, String(e.message).slice(0, 2000)); failed = true; continue; }
  if (res.errors.length) { console.log('BUILD FAIL', f, res.errors[0].text); failed = true; continue; }
  const js = path.join(out, f.replace(/\.ts$/, '.js'));
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', js], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const outText = (r.stdout || '') + (r.stderr || '');
  const lines = outText.split(/\r?\n/);
  for (const l of lines) {
    if (/^(not ok|# (tests|pass|fail))/.test(l)) console.log(f + ': ' + l);
  }
  const m = outText.match(/^# pass (\d+)/m), mf = outText.match(/^# fail (\d+)/m);
  totalPass += m ? +m[1] : 0; totalFail += mf ? +mf[1] : 0;
  if (r.status !== 0) {
    failed = true;
    // Печатаем первые ошибки с подробностями.
    let shown = 0;
    for (let i = 0; i < lines.length && shown < 6; i++) {
      if (/^not ok/.test(lines[i])) {
        shown++;
        console.log(lines.slice(i, i + 28).filter(x => !/location:|duration_ms|failureType|stack:|- Test\.|node:internal|^\s+at /.test(x)).join('\n'));
      }
    }
  }
}
console.log(`UNIT RESULT: pass=${totalPass} fail=${totalFail}`);
process.exit(failed ? 1 : 0);
