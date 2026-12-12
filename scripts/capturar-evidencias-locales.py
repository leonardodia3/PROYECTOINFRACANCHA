"""Capturas reales del frontend local con SQLite temporal y cuentas de prueba.
No acredita despliegue ni servicios AWS. Requiere Playwright y Microsoft Edge.
"""
import json
import secrets
import sys
from datetime import timedelta, datetime, timezone
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from contextlib import closing
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pruebas"))
from local import FRONTEND, HTTPServidor, ServidorLocal
from local_cuentas import ahora
from local_estado import EstadoLocal

OUT = ROOT / "evidencias"
NETWORK, ERRORS, SHOTS = [], [], []
for section in ["01_planteamiento_problema", "04_funcionamiento_tecnico"]:
    (OUT / section).mkdir(parents=True, exist_ok=True)

def main():
    with TemporaryDirectory(prefix="cancha-evidencias-") as tmp:
        state = EstadoLocal(Path(tmp) / "estado.sqlite3")
        password = secrets.token_urlsafe(18) + "a1"
        def seed(data):
            owner = data.registrar("Dueño de prueba", "dueno@example.test", password, ["cliente", "dueno"])
            data.registrar("Administrador de prueba", "admin@example.test", password, ["cliente", "admin"])
            complex = data.complejo("complejo-evidencia", owner["sub"], {
                "nombre": "Complejo de prueba Cancha Go", "ciudad": "Trujillo",
                "direccion": "Dirección de prueba", "telefono": "5550100",
            }, estado="APROBADO")
            data.cancha(complex, "cancha-evidencia", {
                "nombre": "Cancha de fútbol de prueba", "deporte": "futbol-5", "precio": 60,
                "horaApertura": 8, "horaCierre": 23,
            })
        state.operar(seed, escribir=True)
        server = HTTPServidor(("127.0.0.1", 0), partial(ServidorLocal, directory=FRONTEND))
        server.estado = state
        thread = Thread(target=server.serve_forever, daemon=True); thread.start()
        base = f"http://127.0.0.1:{server.server_port}"
        day = (ahora().date() + timedelta(days=2)).isoformat()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel="msedge", headless=True)
                context = browser.new_context(viewport={"width":1920,"height":1080}, device_scale_factor=1)
                page = context.new_page()
                page.on("pageerror", lambda error: ERRORS.append(str(error)))
                page.on("response", lambda response: NETWORK.append({"metodo":response.request.method,"url":response.url,"estado":response.status}) if "/api/" in response.url else None)
                def shot(section, name):
                    page.screenshot(path=str(OUT / section / name), full_page=True)
                    SHOTS.append({"archivo":section+"/"+name,"url":page.url,"entorno":"local SQLite temporal","fecha_utc":datetime.now(timezone.utc).isoformat()})
                def login(email):
                    page.goto(base + "/index.html"); page.get_by_role("button", name="Entrar", exact=True).click()
                    page.locator('[name="email"]').fill(email)
                    page.locator('[name="contrasena"]').fill(password)
                    with page.expect_navigation(wait_until="networkidle"):
                        page.locator('dialog button[type="submit"]').click()
                page.goto(base); page.locator("#ciudad option").first.wait_for(state="attached")
                page.locator("#fecha").fill(day); page.get_by_role("button", name="Buscar", exact=True).click()
                page.wait_for_load_state("networkidle")
                shot("01_planteamiento_problema", "local_busqueda_canchas.png")
                page.get_by_role("button", name="Crear cuenta", exact=True).click()
                shot("04_funcionamiento_tecnico", "local_registro_formulario.png")
                page.locator('[name="nombre"]').fill("Cliente de prueba")
                page.locator('[name="email"]').fill("cliente@example.test")
                page.locator('[name="contrasena"]').fill(password)
                page.locator('[name="confirmacion"]').fill(password)
                page.locator('dialog button[type="submit"]').click()
                page.locator('[name="codigo"]').wait_for()
                code=state.operar(lambda data: data.correos[-1]["codigo"])
                page.locator('[name="codigo"]').fill(code)
                page.locator('dialog button[type="submit"]').click()
                page.locator('dialog h2').filter(has_text="Iniciar sesión").wait_for()
                page.locator('[name="contrasena"]').fill(password)
                with page.expect_navigation(wait_until="networkidle"):
                    page.locator('dialog button[type="submit"]').click()
                page.goto(base+f"/cancha.html?complejo=complejo-evidencia&cancha=cancha-evidencia&fecha={day}")
                page.locator("#horas button.libre").first.wait_for()
                shot("04_funcionamiento_tecnico", "local_cliente_disponibilidad.png")
                page.get_by_role("button", name="20:00 libre", exact=True).click()
                page.locator("dialog").get_by_role("button", name="Reservar", exact=True).click()
                page.wait_for_url("**/mis-reservas.html")
                page.locator(".estado-confirmada").wait_for()
                shot("04_funcionamiento_tecnico", "local_reserva_confirmada.png")
                page.get_by_role("button", name="Reprogramar", exact=True).click()
                page.locator("form select option").first.wait_for(state="attached")
                page.locator("form select").select_option("21")
                page.get_by_role("button", name="Confirmar cambio", exact=True).click()
                page.get_by_text("21:00", exact=False).first.wait_for()
                shot("04_funcionamiento_tecnico", "local_reserva_reprogramada.png")
                page.get_by_role("button", name="Cancelar", exact=True).click()
                page.locator("dialog").get_by_role("button", name="Sí, cancelar", exact=True).click()
                page.locator(".estado-cancelada").wait_for()
                shot("04_funcionamiento_tecnico", "local_reserva_cancelada.png")
                page.get_by_role("button", name="Salir", exact=True).click();page.wait_for_url("**/index.html")
                login("dueno@example.test")
                page.wait_for_url("**/dueno.html")
                page.get_by_role("button",name="Canchas",exact=True).click();page.wait_for_load_state("networkidle")
                shot("04_funcionamiento_tecnico", "local_panel_dueno.png")
                page.get_by_role("button", name="Salir", exact=True).click();page.wait_for_url("**/index.html")
                login("admin@example.test");page.wait_for_url("**/admin.html")
                page.get_by_role("button",name="Usuarios",exact=True).click();page.wait_for_load_state("networkidle")
                shot("04_funcionamiento_tecnico", "local_panel_administrador.png")
                page.goto(base+"/api/health")
                shot("04_funcionamiento_tecnico", "local_endpoint_health.png")
                browser.close()
        finally:
            server.shutdown();server.server_close();thread.join()
        report={"alcance":"Solo frontend y emulador local; no valida Cognito, DynamoDB ni notificaciones de AWS.","capturas":SHOTS,"peticiones":NETWORK,"errores_javascript":ERRORS}
        (OUT/"manifest-local.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
        if ERRORS:raise SystemExit("Errores JavaScript: "+str(ERRORS))
        print(f"Capturas locales reales: {len(SHOTS)}; errores JavaScript: {len(ERRORS)}")
if __name__ == "__main__": main()
