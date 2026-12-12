"""Escanea todas las fuentes publicables sin copiar dependencias ni secretos locales.
La selección procede de git ls-files, incluidos archivos nuevos no ignorados.
No usa skip-check ni soft-fail. Falla ante controles o errores internos/de parseo.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"reports";OUT.mkdir(exist_ok=True)
run=OUT/("checkov-run-"+datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"));run.mkdir()
files=subprocess.check_output(["git","ls-files","--cached","--others","--exclude-standard","-z"],cwd=ROOT).decode("utf-8").split("\0")
audit=[]
with tempfile.TemporaryDirectory(prefix="cancha-checkov-") as directory:
    snapshot=Path(directory)
    for filename in sorted(set(files)):
        if not filename:continue
        source=ROOT/filename
        if not source.is_file():continue  # archivo eliminado en el working tree
        if not source.resolve().is_relative_to(ROOT):raise SystemExit("Enlace fuera del repositorio: "+filename)
        target=snapshot/filename;target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(source,target)
        audit.append({"archivo":filename,"sha256":hashlib.sha256(source.read_bytes()).hexdigest()})
    command=[sys.executable,"-c","from checkov.main import Checkov; raise SystemExit(Checkov().run())","--config-file",str(snapshot/".checkov.yml"),"-o","json","-o","junitxml","--output-file-path",str(run/"checkov.json")+","+str(run/"checkov.xml")]
    with (run/"stdout.log").open("w",encoding="utf-8") as stdout,(run/"stderr.log").open("w",encoding="utf-8") as stderr:
        result=subprocess.run(command,cwd=snapshot,env={**os.environ,"PYTHONUTF8":"1"},stdout=stdout,stderr=stderr)
shutil.copyfile(run/"stderr.log",OUT/"checkov.stderr.log")
if not (run/"checkov.json").is_file():raise SystemExit("Checkov no generó JSON; revisar "+str(run))
data=json.loads((run/"checkov.json").read_text(encoding="utf-8"))
scans=data if isinstance(data,list) else [data]
failed=0
for scan in scans:
    summary=scan["summary"];print(scan["check_type"],json.dumps(summary,ensure_ascii=False))
    failed += summary.get("failed",0)+summary.get("parsing_errors",0)
shutil.copyfile(run/"checkov.json",OUT/"checkov.json")
if (run/"checkov.xml").is_file():shutil.copyfile(run/"checkov.xml",OUT/"checkov.xml")
(OUT/"checkov-resumen.json").write_text(json.dumps({"fecha_utc":datetime.now(timezone.utc).isoformat(),"codigo":result.returncode,"resumenes":{s["check_type"]:s["summary"] for s in scans},"fuentes":audit},ensure_ascii=False,indent=2),encoding="utf-8")
if result.returncode or failed:raise SystemExit(result.returncode or 1)
