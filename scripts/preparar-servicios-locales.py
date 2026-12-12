"""Prepara archivos privados para Jenkins/Grafana; nunca imprime credenciales."""
import json
import os
import secrets
import subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
for folder in [ROOT/"jenkins/secrets",ROOT/"monitoreo/secrets"]:
    folder.mkdir(parents=True,exist_ok=True)
    password=folder/"admin_password"
    if not password.exists():password.write_text(secrets.token_urlsafe(32),encoding="utf-8")
p=subprocess.run(["aws","configure","export-credentials","--profile","cancha-go","--format","process"],capture_output=True,text=True,encoding="utf-8",timeout=30)
if p.returncode:raise SystemExit(p.stderr)
c=json.loads(p.stdout)
import configparser
import hashlib
import shutil
config=configparser.ConfigParser();config.read(Path.home()/".aws/config",encoding="utf-8")
login=config["profile cancha-go"].get("login_session")
if not login:raise SystemExit("El perfil cancha-go debe usar aws login para renovación automática")
filename=hashlib.sha256(login.encode()).hexdigest()+".json"
source=Path.home()/".aws/login/cache"/filename
cache=ROOT/"jenkins/secrets/login-cache";cache.mkdir(exist_ok=True)
shutil.copy2(source,cache/filename)
profile="[profile cancha-go]\nregion = us-east-1\ncredential_process = aws configure export-credentials --profile cancha-go-login --format process\n\n[profile cancha-go-login]\nregion = us-east-1\nlogin_session = "+login+"\n"
(ROOT/"jenkins/secrets/aws-credentials").write_text(profile,encoding="utf-8")
(ROOT/"jenkins/secrets/terraform.tfvars").write_bytes((ROOT/"infra/terraform.tfvars").read_bytes())
grafana=ROOT/"monitoreo/secrets/aws-credentials"
if not grafana.exists():grafana.write_text("[grafana]\n",encoding="utf-8")
print("Archivos privados listos; AWS de Jenkins expira:",c.get("Expiration"))
print("Grafana aún requiere credenciales de su rol de solo lectura después del despliegue")
