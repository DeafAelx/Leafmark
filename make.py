import os
from pathlib import Path as P
for item in os.environ["OUTPUTS"].split():
 key,path=item.split(":")
 P(path).write_text(os.environ[key],encoding="utf8")
 print(path,P(path).stat().st_size)
exec(os.environ.get("AFTER",""))