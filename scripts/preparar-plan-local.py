"""Plan inicial de solo lectura sin bootstrap ni backend remoto existente.
Usa únicamente el perfil cancha-go. Los planes privados NO deben aplicarse:
Jenkins debe volver a planificar con el backend remoto después del bootstrap aprobado.
"""
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from collections import Counter

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "reports" / "plan-aws"
PROFILE = "cancha-go"

def main():
    tf = shutil.which("terraform")
    local_tf = ROOT.parent / ".tools/terraform/terraform.exe"
    if local_tf.is_file(): tf = str(local_tf)
    if not tf: raise SystemExit("Terraform no instalado")
    node = ROOT.parent / ".tools/node-v22.24.0-win-x64"
    env = {**os.environ, "AWS_PROFILE":PROFILE, "AWS_DEFAULT_PROFILE":PROFILE, "AWS_SDK_LOAD_CONFIG":"1", "TF_IN_AUTOMATION":"true"}
    if node.is_dir():env["PATH"] = str(node)+os.pathsep+env["PATH"]
    result = subprocess.run(["aws","configure","export-credentials","--profile",PROFILE,"--format","process"],capture_output=True,text=True,encoding="utf-8",timeout=30,env=env)
    if result.returncode: raise SystemExit(result.stderr)
    credentials = json.loads(result.stdout)
    for key,value in [("AWS_ACCESS_KEY_ID",credentials["AccessKeyId"]),("AWS_SECRET_ACCESS_KEY",credentials["SecretAccessKey"]),("AWS_SESSION_TOKEN",credentials["SessionToken"])]:env[key]=value
    cache = ROOT.parent / ".tools/provider-cache"
    if cache.is_dir():env["TF_PLUGIN_CACHE_DIR"] = str(cache)
    TARGET.mkdir(parents=True,exist_ok=True)
    for folder in ["infra","backend"]:
        destination = TARGET/folder
        shutil.copytree(ROOT/folder,destination,dirs_exist_ok=True,ignore=shutil.ignore_patterns(".terraform",".build","node_modules","*.tfstate","*.tfstate.*","*.tfplan","test","__pycache__"))
    versions=TARGET/"infra/versiones.tf"
    text,count=re.subn(r'  backend "s3" \{.*?\n  \}\n','',versions.read_text(encoding="utf-8"),flags=re.S)
    if count != 1:raise SystemExit("No se identificó el backend S3 de la copia privada")
    versions.write_text(text,encoding="utf-8")
    results=[]
    def run(name,args,cwd):
        with (TARGET/(name+".log")).open("w",encoding="utf-8") as log:
            result=subprocess.run(args,cwd=cwd,env=env,stdout=log,stderr=subprocess.STDOUT)
        results.append({"paso":name,"codigo":result.returncode})
        print(name, "OK" if result.returncode==0 else "FALLO", flush=True)
        if result.returncode:raise RuntimeError(name+": revisar reporte privado")
    npm=shutil.which("npm.cmd" if os.name=="nt" else "npm",path=env["PATH"])
    try:
        run("dependencias-produccion",[npm,"ci","--omit=dev"],TARGET/"backend")
        for folder,label in [(TARGET/"infra/bootstrap","bootstrap"),(TARGET/"infra","produccion")]:
            run(label+"-init",[tf,"init","-input=false","-lockfile=readonly","-no-color"],folder)
            run(label+"-validate",[tf,"validate","-no-color"],folder)
            run(label+"-plan",[tf,"plan","-input=false","-no-color","-out="+label+".tfplan"],folder)
            p=subprocess.run([tf,"show","-json",label+".tfplan"],cwd=folder,env=env,capture_output=True,text=True,encoding="utf-8");p.check_returncode()
            plan=json.loads(p.stdout)
            (TARGET/(label+"-plan-privado.json")).write_text(json.dumps(plan,ensure_ascii=False),encoding="utf-8")
            counts=Counter();resources=[]
            for change in plan.get("resource_changes",[]):
                actions=change["change"]["actions"];counts.update(actions)
                resources.append({"direccion":change["address"],"tipo":change["type"],"acciones":actions})
            summary={"perfil":PROFILE,"alcance":"Plan inicial con estado local vacío; no es un despliegue ni un plan aplicable por Jenkins.","acciones":dict(counts),"recursos":resources,"aplicado":False}
            (TARGET/(label+"-resumen.json")).write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding="utf-8")
            print(label,dict(counts),flush=True)
    finally:
        (TARGET/"resultados.json").write_text(json.dumps(results,indent=2),encoding="utf-8")
if __name__ == "__main__": main()
