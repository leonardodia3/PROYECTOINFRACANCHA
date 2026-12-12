"""Jenkins exige CI exitoso sobre el mismo SHA antes de un despliegue."""
import json
import os
import subprocess
import urllib.request

sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
remote = subprocess.check_output(["git", "ls-remote", "origin", "refs/heads/main"], text=True).split()[0]
if remote != sha: raise SystemExit("main cambió desde este checkout; prepara un nuevo plan")
url = f"https://api.github.com/repos/leonardodia3/PROYECTOINFRACANCHA/actions/workflows/pruebas.yml/runs?head_sha={sha}&event=push&per_page=20"
headers = {"User-Agent": "CanchaGo-Jenkins", "Accept": "application/vnd.github+json"}
if os.environ.get("GITHUB_TOKEN"):
    headers["Authorization"] = "Bearer " + os.environ["GITHUB_TOKEN"]
with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as response:
    runs = json.load(response)["workflow_runs"]
runs = sorted((run for run in runs if run["head_sha"] == sha and run["head_branch"] == "main"), key=lambda run: run["id"], reverse=True)
if not runs or runs[0]["conclusion"] != "success":
    raise SystemExit("El último CI de este commit en main no fue exitoso; despliegue bloqueado")
print("CI verificado:", runs[0]["html_url"])
