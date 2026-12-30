// Сборка релизного архива Leafmark-preview.zip по явному манифесту.
// В архив не попадают target/, .tools/, node_modules/, tmp/, личные настройки.
// PowerShell-скрипты пишутся в UTF-8 с BOM (Windows PowerShell 5.1 иначе читает их как ANSI).
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'Leafmark-preview.zip');
const required = [
  'Leafmark.exe', 'Leafmark.html', 'README.md', 'Example.md', 'Tasks.md',
  'Add-OpenWith.cmd', 'Remove-OpenWith.cmd', 'openwith.ps1',
  'Cargo.toml', 'Cargo.lock', 'package.json', 'package-lock.json', 'tauri.conf.json', 'build.rs', 'build.cmd', 'local.cmd', 'portable.cjs', 'pack.py',
  'index.html', 'style.css', 'editor.ts', 'engine.ts', 'offline.js', 'contrast.ts', 'theme.ts', 'layout.ts', 'settings-store.ts',
  'spell-core.ts', 'spell-dict.ts', 'spell-client.ts', 'spell-worker.ts', 'spell-worker.generated.ts', 'dict-data.generated.ts',
  'workspace.ts', 'recovery.ts', 'ui-layout.ts', 'ui-spell.ts', 'ui-settings.ts',
  'src/main.rs', 'src/session.rs', 'src/model.rs', 'src/settings.rs', 'tests.cjs', 'ui-tests.cjs', 'ui-tests-03.cjs', 'ui-tests-03-extra.cjs', 'ui-tests-032.cjs',
  'tests/run-unit.cjs', 'tests/unit/core.test.ts', 'tests/unit/spell.test.ts', 'tests/unit/spell-real.test.ts',
  'scripts/prepare-dicts.cjs', 'scripts/build-worker.cjs', 'scripts/pack-release.cjs',
  'icons/icon.ico', 'Leafmark-0.3.0-AI-Spec.md',
  'dictionaries/README.md', 'dictionaries/ru_RU.aff', 'dictionaries/ru_RU.dic', 'dictionaries/en_US.aff', 'dictionaries/en_US.dic',
  'dictionaries/LICENSE-dictionary-ru.txt', 'dictionaries/LICENSE-dictionary-en.txt', 'dictionaries/LICENSE-nspell.txt',
];
const missing = required.filter(f => !fs.existsSync(path.join(root, f)));
if (missing.length) { console.error('Нет обязательных файлов:', missing.join(', ')); process.exit(1) }
const distAssets = fs.existsSync(path.join(root, 'dist/assets')) ? fs.readdirSync(path.join(root, 'dist/assets')).map(f => 'dist/assets/' + f) : [];
const list = [...required, ...distAssets];
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const { version } = require('../package.json')
if (!readme.startsWith('# Leafmark ' + version + ' ')) { console.error('README без версии ' + version); process.exit(1) }
if (fs.existsSync(out)) fs.rmSync(out);
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const tmpPs = (name, body) => { const p = path.join(root, 'tmp', name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, '\ufeff' + body, 'utf8'); return p };
const psPack = [
  "$ErrorActionPreference='Stop'",
  'Add-Type -AssemblyName System.IO.Compression.FileSystem',
  `$zip=[IO.Compression.ZipFile]::Open(${q(out)},'Create')`,
  'try {',
  `  $base=${q(root)}`,
  `  foreach($rel in @(${list.map(q).join(',')})) {`,
  "    $full=Join-Path $base ($rel -replace '/','\\')",
  '    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$full,$rel,[IO.Compression.CompressionLevel]::Optimal) | Out-Null',
  '  }',
  '} finally { $zip.Dispose() }',
].join('\n');
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmpPs('_pack.ps1', psPack)], { stdio: 'inherit' });
const psVerify = [
  "$ErrorActionPreference='Stop'",
  'Add-Type -AssemblyName System.IO.Compression.FileSystem',
  `$zip=[IO.Compression.ZipFile]::OpenRead(${q(out)})`,
  'try {',
  '  $bad=0; $n=0',
  '  foreach($e in $zip.Entries){ $n++; $s=$e.Open(); try { $b=New-Object byte[] 1048576; while($s.Read($b,0,$b.Length) -gt 0){} } catch { $bad++ } finally { $s.Dispose() } }',
  '  Write-Output ("entries=" + $n + " crc_ok=" + ($bad -eq 0))',
  '} finally { $zip.Dispose() }',
].join('\n');
const vout = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmpPs('_verify.ps1', psVerify)], { encoding: 'utf8' });
const sha = crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex');
console.log('Leafmark-preview.zip', (fs.statSync(out).size / 1048576).toFixed(2) + ' MB', vout.trim(), 'sha256=' + sha);
