import json
import sys
from pathlib import Path
result=json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
if result.get("estado") != "ok":raise SystemExit("La prueba de salud no devolvió estado ok")
print("Endpoint de salud: OK")
