"""Sirve Cancha Go en localhost con una base SQLite persistente."""

import argparse
import json
import socket
from functools import partial
from getpass import getpass
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from local_cuentas import ErrorLocal, pedir, validar_correo
from local_estado import EstadoLocal

RAIZ = Path(__file__).resolve().parents[1]
FRONTEND = RAIZ / "frontend"
BASE_DATOS = RAIZ / ".cancha-go" / "estado.sqlite3"
FOTOS = "/fotos/local/"


class HTTPServidor(ThreadingHTTPServer):
    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.allow_reuse_address = False
            self.allow_reuse_port = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class ServidorLocal(SimpleHTTPRequestHandler):
    def responder(self, codigo, datos, tipo):
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(datos)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(datos)

    def host_local(self):
        return f"127.0.0.1:{self.server.server_port}"

    def verificar_host(self):
        return self.headers.get("Host") == self.host_local()

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.verificar_host():
            return self.error_json(403, "Abre la dirección local indicada en la terminal")
        ruta = urlsplit(self.path).path
        if ruta == "/config.js":
            return self.responder(200, b"self.CANCHA_CONFIG = { entornoLocal: true };", "text/javascript")
        if ruta.startswith(("/api/", FOTOS)):
            return self.atender()
        if self.command == "HEAD":
            return super().do_HEAD()
        return super().do_GET()

    def do_POST(self):
        self.atender()

    def do_PUT(self):
        self.atender()

    def do_DELETE(self):
        self.atender()

    def atender(self):
        url = urlsplit(self.path)
        estado = self.server.estado
        metodo = "GET" if self.command == "HEAD" else self.command
        escribir = metodo in {"POST", "PUT", "DELETE"}
        try:
            pedir(self.verificar_host(), "Host no permitido", 403)
            if escribir:
                origen = self.headers.get("Origin")
                pedir(origen in (None, f"http://{self.host_local()}"), "Origen no permitido", 403)
            largo = int(self.headers.get("Content-Length", 0))
            limite = 5 * 1024 * 1024 if url.path.startswith(FOTOS) else 64 * 1024
            pedir(0 <= largo <= limite, "La solicitud excede el tamaño permitido", 413)
            parametros = parse_qs(url.query)
            if url.path.startswith(FOTOS):
                cuerpo = self.rfile.read(largo)
                firma = parametros.get("firma", [None])[0]
                datos, tipo = estado.operar(
                    lambda d: d.foto(metodo, url.path, self.headers.get_content_type(), cuerpo, firma),
                    escribir=escribir,
                )
                return self.responder(200, datos, tipo)

            pedir(url.path.startswith("/api/"), "Ruta no disponible", 404)
            pedir(not largo or (escribir and self.headers.get_content_type() == "application/json"),
                  "Se esperaba JSON", 415)
            body = json.loads(self.rfile.read(largo)) if largo else {}
            pedir(isinstance(body, dict), "Se esperaba un objeto JSON")
            q = {k: v[0] for k, v in parametros.items()}
            ruta = [unquote(p) for p in url.path[5:].split("/")]
            token = self.headers.get("Authorization", "").removeprefix("Bearer ")
            datos = estado.operar(
                lambda d: self.json_bytes(d.api(metodo, ruta, q, body, token)), escribir=escribir,
            )
            self.responder(200, datos, "application/json; charset=utf-8")
        except ErrorLocal as error:
            self.error_json(error.codigo, str(error))
        except (ValueError, TypeError):
            self.error_json(400, "Datos inválidos")

    @staticmethod
    def json_bytes(valor):
        return json.dumps(valor, ensure_ascii=False).encode("utf-8")

    def error_json(self, codigo, mensaje):
        self.responder(codigo, self.json_bytes({"error": mensaje}), "application/json; charset=utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8001)
    parser.add_argument("--db", type=Path, default=BASE_DATOS, help="Archivo SQLite del entorno local")
    acciones = parser.add_mutually_exclusive_group()
    acciones.add_argument("--crear-admin", metavar="CORREO", help="Crea un administrador local")
    acciones.add_argument("--ver-correos", metavar="CORREO", help="Muestra el último código de verificación local")
    args = parser.parse_args()
    estado = EstadoLocal(args.db)
    try:
        if args.crear_admin:
            email = validar_correo(args.crear_admin)
            clave = getpass("Contraseña de administrador local: ")
            pedir(clave == getpass("Confirma la contraseña: "), "Las contraseñas deben coincidir")
            estado.operar(lambda d: d.registrar("Administrador", email, clave, ["cliente", "admin"]),
                          escribir=True)
            print(f"Administrador local creado: {email}")
            return
        if args.ver_correos:
            email = validar_correo(args.ver_correos)
            correos = estado.operar(lambda d: [c for c in d.correos if c["para"] == email])
            pedir(correos, "Todavía no hay correos de verificación para esa dirección")
            ultimo = correos[-1]
            print(f"{ultimo['asunto']} · {ultimo['fecha']}")
            print(f"Código local: {ultimo['codigo']}")
            return
    except ErrorLocal as error:
        parser.exit(1, f"{error}\n")

    handler = partial(ServidorLocal, directory=FRONTEND)
    with HTTPServidor(("127.0.0.1", args.port), handler) as server:
        server.estado = estado
        print(f"Cancha Go local: http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
