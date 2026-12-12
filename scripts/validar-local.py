"""Ejecuta validaciones reales y guarda sus salidas sin suprimir fallos."""
import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"reports";OUT.mkdir(exist_ok=True)
env={**os.environ,"PYTHONUTF8":"1","PYTHONIOENCODING":"utf-8","PYTHONDONTWRITEBYTECODE":"1","TF_IN_AUTOMATION":"true"}
for tool in [ROOT.parent/".tools/node-v22.24.0-win-x64",ROOT.parent/".tools/terraform"]:
    if tool.is_dir():env["PATH"]=str(tool)+os.pathsep+env["PATH"]
node=shutil.which("node",path=env["PATH"]);tf=shutil.which("terraform",path=env["PATH"])
if not node or not tf:raise SystemExit("Faltan Node y/o Terraform")
steps=[("node",[node,"--test","--test-reporter=spec","--test-reporter-destination=stdout","--test-reporter=junit","--test-reporter-destination=reports/node.xml",*[str(p.relative_to(ROOT)) for p in sorted((ROOT/"backend/test").glob("*.test.mjs"))]]),("python-unitarias",[sys.executable,"-m","unittest","discover","-s","tests","-v"]),("python-http",[sys.executable,"-m","unittest","discover","-s","pruebas","-v"]),("frontend",[sys.executable,"scripts/verificar-frontend.py"]),("terraform-fmt",[tf,"-chdir=infra","fmt","-check","-recursive"])]
for directory,label in [("infra","produccion"),("infra/bootstrap","bootstrap"),("infra/terraform/environments/staging","staging")]:steps.append(("terraform-validate-"+label,[tf,"-chdir="+directory,"validate","-no-color"]))
steps.append(("checkov",[sys.executable,"scripts/verificar-checkov.py"]))
results=[]
for label,command in steps:
    start=time.monotonic()
    with (OUT/(label+".log")).open("w",encoding="utf-8") as log:
        process=subprocess.run(command,cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
    result={"validacion":label,"comando":command,"codigo":process.returncode,"duracion_segundos":round(time.monotonic()-start,3)}
    results.append(result);print(label,process.returncode,flush=True)
(OUT/"validaciones.json").write_text(json.dumps({"fecha_utc":datetime.now(timezone.utc).isoformat(),"resultados":results},ensure_ascii=False,indent=2),encoding="utf-8")
if any(item["codigo"] != 0 for item in results):raise SystemExit(1)
