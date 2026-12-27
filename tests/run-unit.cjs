// Сборка TS-модулей в CJS и запуск unit-тестов Node (node:test).
const esbuild = require('esbuild'), path = require('path'), fs = require('fs'), { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'tmp', 'unit');
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) fs.rmSync(path.join(out, f), { force: true });
const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.ts')).sort();
let failed = false;
for (const f of files) {
  const res = esbuild.buildSync({ entryPoints: [path.join(__dirname, f)], outdir: out, bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['node:test', 'node:assert/strict'], logLevel: 'warning' });
  if (res.errors.length) { failed = true; continue; }
  const js = path.join(out, f.replace(/\.ts$/, '.js'));
  if (!fs.existsSync(js)) { console.error('build produced no file for', f); failed = true; continue; }
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', js], { stdio: 'inherit', cwd: root });
  if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
