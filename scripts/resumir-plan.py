"""Muestra solo cantidades y direcciones; nunca imprime valores del estado."""
import json
import sys
from collections import Counter
plan = json.load(sys.stdin)
counts = Counter()
for resource in plan.get("resource_changes", []):
    actions = resource["change"]["actions"]
    counts.update(actions)
    if "delete" in actions:
        print("REVISAR DESTRUCCIÓN:", resource["address"])
print(json.dumps(dict(counts), sort_keys=True))

if "--verificar-cuotas" in sys.argv:
    import subprocess
    reserved = {"us-east-1": 0, "us-east-2": 0}
    for resource in plan.get("resource_changes", []):
        if resource.get("type") != "aws_lambda_function": continue
        after=resource["change"].get("after") or {}
        region=after.get("region") or ("us-east-2" if resource["address"].endswith(".sonda") else "us-east-1")
        reserved[region] += max(0, after.get("reserved_concurrent_executions") or 0)
    for region, amount in reserved.items():
        result=subprocess.run(["aws","lambda","get-account-settings","--profile","cancha-go","--region",region,"--query","AccountLimit.ConcurrentExecutions","--output","json"],capture_output=True,text=True,timeout=30)
        if result.returncode: raise SystemExit(result.stderr)
        limit=json.loads(result.stdout)
        print(f"Lambda {region}: cuota={limit}, reserva prevista={amount}")
        if amount and amount + 100 > limit: raise SystemExit("La reserva de concurrencia supera la cuota o reduce el mínimo sin reserva; apply bloqueado")
