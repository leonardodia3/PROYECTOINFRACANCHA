"""Reintenta solo fallos transitorios de descarga; nunca omite checksums."""
import subprocess
import sys
import time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
folder=(ROOT/sys.argv[1]).resolve()
if not folder.is_relative_to(ROOT):raise SystemExit("Ruta de Terraform fuera del proyecto")
command=["terraform","init","-backend=false","-input=false","-lockfile=readonly","-no-color"]
for attempt in range(3):
    result=subprocess.run(command,cwd=folder,capture_output=True,text=True,encoding="utf-8",errors="replace")
    output=result.stdout+result.stderr
    print(output,flush=True)
    if result.returncode==0:break
    if attempt==2 or not any(message in output.lower() for message in ["internal_error","connection reset","connection timed out","temporary failure","tls handshake timeout"]):raise SystemExit(result.returncode)
    print("Descarga interrumpida; se repite init con los mismos proveedores y checksums",flush=True)
    time.sleep((attempt+1)*3)
