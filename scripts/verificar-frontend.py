"""Verifica sintaxis JS y referencias locales HTML sin instalar un framework."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote
import subprocess

root = Path(__file__).resolve().parents[1] / "frontend"
errors = []
class References(HTMLParser):
    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key not in {"src", "href"} or not value or value.startswith(("#", "mailto:", "tel:", "data:")):
                continue
            url = urlsplit(value)
            if url.scheme or url.netloc:
                continue
            target = root / unquote(url.path).lstrip("/")
            if target.name == "config.js":
                continue  # generado por Terraform o por el servidor local
            if not target.exists():
                errors.append(f"{self.file.name}: referencia inexistente: {value}")
for page in root.glob("*.html"):
    parser = References(); parser.file = page
    parser.feed(page.read_text(encoding="utf-8"))
for script in root.rglob("*.js"):
    result = subprocess.run(["node", "--check", "--input-type=module"], input=script.read_text(encoding="utf-8"), capture_output=True, text=True, encoding="utf-8")
    if result.returncode:
        errors.append(f"{script}: {result.stderr}")
if errors:
    raise SystemExit("\n".join(errors))
print("Frontend: sintaxis JavaScript y referencias HTML correctas")
