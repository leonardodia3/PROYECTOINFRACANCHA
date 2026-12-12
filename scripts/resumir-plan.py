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
