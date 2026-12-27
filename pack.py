from pathlib import Path
import subprocess
subprocess.run(['node','portable.cjs'],check=True,cwd=Path(__file__).parent)
