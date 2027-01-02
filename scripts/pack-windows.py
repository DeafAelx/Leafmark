"""Reproducible dependency selection for Windows x64 portable packages (Python 3.11+)."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from hashlib import file_digest
from subprocess import run
import argparse, json, os, shutil, tempfile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".tools" / "v4"
VERSION = json.loads((ROOT / "package.json").read_text())["version"]
ASSETS = {
    "jre.zip": (
        "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip",
        "e15ee1e54a5a3b38027a09cedfa87bc3348d7dd3ce50866dd3d9671d7fffc6c1"),
    "lt.zip": (
        "https://languagetool.org/download/LanguageTool-6.6.zip",
        "53600506b399bb5ffe1e4c8dec794fd378212f14aaf38ccef9b6f89314d11631"),
    "ecj.jar": (
        "https://repo.maven.apache.org/maven2/org/eclipse/jdt/ecj/3.40.0/ecj-3.40.0.jar",
        "05cc22a24e7982970f63a405fc6c820bc80b806f27f3c5a6236fc475f8f7152b"),
    "llama.zip": (
        "https://github.com/ggml-org/llama.cpp/releases/download/b13869/llama-b13869-bin-win-cpu-x64.zip",
        "6521524fa90c5dc8f7f0f1b03796c944868c9a2064c66a921b48e58be30ad2fa"),
    "LICENSE-llama": (
        "https://raw.githubusercontent.com/ggml-org/llama.cpp/b13869/LICENSE",
        "94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d"),
}

def asset(name):
    url, digest = ASSETS[name]
    target = CACHE / name
    source = target if target.exists() else target.with_suffix(".part")
    if source != target:
        # LanguageTool may reject urllib downloads with HTTP 403.
        run(["curl.exe" if os.name == "nt" else "curl", "--fail", "--location",
             "--silent", "--show-error", "--retry", "3", "--max-time", "300",
             "--output", source, url], check=True)
    with source.open("rb") as f:
        if file_digest(f,"sha256").hexdigest() != digest:
            raise ValueError(f"SHA-256 mismatch: {source}")
    if source != target:
        source.replace(target)
    return target

def stage(runtime, ai):
    for name, folder in [("jre.zip","java"),("lt.zip","lt")]:
        with ZipFile(asset(name)) as z:
            z.extractall(runtime)
            (runtime / z.namelist()[0].split("/")[0]).rename(runtime / folder)
    (runtime/"bridge").mkdir()
    java = runtime / "java/bin/java.exe" if os.name == "nt" else "java"
    cp = os.pathsep.join(["lt","lt/libs/languagetool-core.jar","lt/libs/gson.jar"])
    run([java,"-jar",asset("ecj.jar"),"-17","-proc:none","-cp",cp,"-d","bridge",
         ROOT / "scripts/LeafmarkGrammar.java"], cwd=runtime, check=True)
    shutil.copy(ROOT / "scripts/LeafmarkGrammar.java",runtime/"bridge")
    if ai:
        dest=runtime/"llama"
        with ZipFile(asset("llama.zip")) as z:
            for name in z.namelist():
                if name in ("llama-server.exe","llama-server-impl.dll","llama-common.dll",
                            "llama.dll","mtmd.dll","libomp.dll","LICENSE-LLVM-OpenMP") or name.startswith("ggml"):
                    if name.endswith(".dll") or name in ("llama-server.exe","LICENSE-LLVM-OpenMP"):
                        z.extract(name,dest)
        shutil.copy(asset("LICENSE-llama"),dest)

def package(args):
    CACHE.mkdir(parents=True,exist_ok=True)
    ai=args.edition=="AI"
    label=f"Leafmark-{VERSION}-{args.edition}"
    args.output.mkdir(parents=True,exist_ok=True)
    archive=args.output/(label+"-Windows-x64.zip")
    exe=args.exe.read_bytes()
    if VERSION.encode("utf-16le") not in exe or (b"ai_cloud" in exe)!=ai:
        raise ValueError("Wrong executable version or edition")
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        app=Path(tmp)/label
        runtime=app/"runtime"
        runtime.mkdir(parents=True)
        stage(runtime,ai)
        shutil.copy(args.exe,app/"Leafmark.exe")
        if b"WebView2Loader.dll" in exe:
            dll=args.loader or args.exe.with_name("WebView2Loader.dll")
            shutil.copy(dll,app/"WebView2Loader.dll")
        for file in ("README.md","Add-OpenWith.cmd","Remove-OpenWith.cmd","openwith.ps1",
                     "Example.md","Tasks.md","icons/LICENSE-Lucide.txt","dictionaries/README.md",
                     *(str(p.relative_to(ROOT)) for p in (ROOT/"dictionaries").glob("LICENSE*"))):
            (app/file).parent.mkdir(exist_ok=True)
            shutil.copy(ROOT/file,app/file)
        help_text=f"""Leafmark {VERSION} · {args.edition} · Windows 11 x64

Распакуйте ZIP полностью, желательно в папку с коротким путём. Запустите Leafmark.exe.
Папка runtime должна остаться рядом с программой. Нужен Microsoft Edge WebView2 Runtime.
Java и LanguageTool включены в архив. Грамматика проверяется локально после паузы.
Щёлкните правой кнопкой по подчёркиванию или нажмите «Грамматика» внизу.
Кнопка Markdown открывает исходник с подсветкой. F8 скрывает или возвращает панели.
Shift+F6 — проверить грамматику. Ctrl+Z в редакторе — отменить замену.
Настройки — Ctrl+,  ·  Команды — Ctrl+Shift+P  ·  Концентрация — F9 или Shift+F9.

"""
        if ai:
            help_text+="""Настройки → Грамматика и ИИ → укажите адрес API и ключ, нажмите «Подключить» и выберите модель.
F6 отправляет выделение или весь документ и указания в выбранный API без подтверждения.
Длинный текст проверяется частями. Провайдер может брать плату за каждый запрос.
Результаты и возобновление проверки доступны по кнопке «ИИ» внизу вкладки.
Для локальной проверки разверните «Локальная проверка» в настройках и скачайте GigaChat Q6 (8,8 ГБ).
Запуск с компьютера — «Проверка текста» → «GigaChat · локально».
Правки применяются вручную. Модель может ошибаться.
"""
        (app/"Запуск.txt").write_text(help_text,encoding="utf-8-sig",newline="\r\n")
        files=[p for p in app.rglob("*") if p.is_file()]
        with ZipFile(archive,"w",ZIP_DEFLATED,compresslevel=3) as z:
            for p in sorted(files):
                z.write(p,p.relative_to(tmp))
        with ZipFile(archive) as z:
            if z.testzip() is not None or len(z.namelist())!=len(files):
                raise ValueError("ZIP verification failed")
        print(archive,len(files),"files",archive.stat().st_size,"bytes")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("edition",choices=["Stable","AI"])
    parser.add_argument("--exe",type=Path,default=ROOT/"target/release/leafmark.exe")
    parser.add_argument("--loader",type=Path)
    parser.add_argument("--output",type=Path,default=ROOT)
    package(parser.parse_args())
