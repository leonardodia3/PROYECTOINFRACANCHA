"""Entrega a Grafana únicamente una sesión STS del rol de lectura.
La clave opcional de origen permanece en el host; no se monta en Grafana.
"""
import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--rol-arn", required=True)
parser.add_argument("--archivo-origen", type=Path, help="JSON privado AccessKeyId/SecretAccessKey del usuario técnico opcional")
args = parser.parse_args()
env = dict(os.environ)
with tempfile.TemporaryDirectory(prefix="cancha-grafana-sts-") as tmp:
    if args.archivo_origen:
        c = json.loads(args.archivo_origen.read_text(encoding="utf-8"))
        for name in ("AccessKeyId", "SecretAccessKey"):
            if not isinstance(c.get(name), str) or not c[name] or any(x in c[name] for x in "\r\n"):
                raise SystemExit("Archivo de origen inválido")
        directory = Path(tmp)
        (directory / "config").write_text("[profile cancha-go]\nregion = us-east-1\n", encoding="utf-8")
        (directory / "credentials").write_text("[cancha-go]\naws_access_key_id = " + c["AccessKeyId"] + "\naws_secret_access_key = " + c["SecretAccessKey"] + "\n", encoding="utf-8")
        env["AWS_CONFIG_FILE"] = str(directory / "config")
        env["AWS_SHARED_CREDENTIALS_FILE"] = str(directory / "credentials")
        for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_SECURITY_TOKEN"):
            env.pop(name, None)
    else:
        identity = subprocess.run(["aws", "sts", "get-caller-identity", "--profile", "cancha-go", "--query", "Arn", "--output", "text"], capture_output=True, text=True, encoding="utf-8", timeout=30, env=env)
        if identity.returncode:
            raise SystemExit(identity.stderr)
        if identity.stdout.strip().endswith(":root"):
            raise SystemExit("AWS no permite que root asuma roles. Autentica cancha-go con IAM/SSO o revisa la propuesta de usuario técnico; no se han entregado credenciales a Grafana.")
    result = subprocess.run(["aws", "sts", "assume-role", "--profile", "cancha-go", "--role-arn", args.rol_arn, "--role-session-name", "cancha-go-grafana", "--duration-seconds", "3600", "--output", "json"], capture_output=True, text=True, encoding="utf-8", timeout=30, env=env)
    if result.returncode:
        raise SystemExit(result.stderr)
    c = json.loads(result.stdout)["Credentials"]
path = Path(__file__).resolve().parents[1] / "monitoreo/secrets/aws-credentials"
path.parent.mkdir(exist_ok=True)
path.write_text("[grafana]\naws_access_key_id = " + c["AccessKeyId"] + "\naws_secret_access_key = " + c["SecretAccessKey"] + "\naws_session_token = " + c["SessionToken"] + "\nregion = us-east-1\n", encoding="utf-8")
print("Sesión de Grafana limitada al rol de lectura; expira:", c["Expiration"])
