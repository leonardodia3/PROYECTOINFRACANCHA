"""Entrega a Grafana únicamente una sesión STS del rol de lectura."""
import argparse
import json
import os
import subprocess
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument("--rol-arn",required=True)
args=parser.parse_args()
result=subprocess.run(["aws","sts","assume-role","--profile","cancha-go","--role-arn",args.rol_arn,"--role-session-name","cancha-go-grafana","--duration-seconds","3600","--output","json"],capture_output=True,text=True,encoding="utf-8",timeout=30)
if result.returncode:raise SystemExit(result.stderr)
c=json.loads(result.stdout)["Credentials"]
path=Path(__file__).resolve().parents[1]/"monitoreo/secrets/aws-credentials"
path.parent.mkdir(exist_ok=True)
path.write_text("[grafana]\naws_access_key_id = "+c["AccessKeyId"]+"\naws_secret_access_key = "+c["SecretAccessKey"]+"\naws_session_token = "+c["SessionToken"]+"\nregion = us-east-1\n",encoding="utf-8")
print("Sesión de Grafana limitada al rol de lectura; expira:",c["Expiration"])
