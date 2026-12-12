import json
import subprocess
version=subprocess.check_output(["node","--version"],text=True).strip()
if not version.startswith("v22."):raise SystemExit("Se requiere Node.js 22, encontrado "+version)
terraform=json.loads(subprocess.check_output(["terraform","version","-json"],text=True))
if tuple(int(n) for n in terraform["terraform_version"].split(".")[:2]) < (1,10):raise SystemExit("Se requiere Terraform >= 1.10")
print("Node.js y Terraform cumplen las versiones requeridas")
