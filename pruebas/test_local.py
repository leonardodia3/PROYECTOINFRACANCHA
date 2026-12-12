"""Pruebas HTTP del servidor local con una base desechable."""

import json
import unittest
from contextlib import closing
from datetime import timedelta
from functools import partial
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlencode

from local import FRONTEND, HTTPServidor, ServidorLocal
from local_cuentas import ahora
from local_estado import EstadoLocal


class PruebasServidorLocal(unittest.TestCase):
    def setUp(self):
        temporal = TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.estado = EstadoLocal(Path(temporal.name) / "estado.sqlite3")
        servidor = HTTPServidor(("127.0.0.1", 0), partial(ServidorLocal, directory=FRONTEND))
        self.addCleanup(servidor.server_close)
        servidor.estado = self.estado
        self.puerto = servidor.server_port
        hilo = Thread(target=servidor.serve_forever, kwargs={"poll_interval": 0.05})
        hilo.start()
        self.addCleanup(hilo.join)
        self.addCleanup(servidor.shutdown)

    def api(self, metodo, ruta, *, datos=None, token=None, codigo=200):
        cabeceras = {}
        if token:
            cabeceras["Authorization"] = f"Bearer {token}"
        if datos is not None:
            cabeceras["Content-Type"] = "application/json"
        with closing(HTTPConnection("127.0.0.1", self.puerto, timeout=5)) as conexion:
            cuerpo = json.dumps(datos) if datos is not None else None
            conexion.request(metodo, f"/api/{ruta}", body=cuerpo, headers=cabeceras)
            respuesta = conexion.getresponse()
            contenido = json.loads(respuesta.read())
        self.assertEqual(respuesta.status, codigo, contenido)
        return contenido

    def test_registro_confirmacion_y_cierre_de_sesion(self):
        self.assertEqual(self.api("GET", "health"), {"estado": "ok", "modo": "local"})
        correo = "cliente@example.test"
        clave = "clave-de-prueba1"
        credenciales = {"email": correo, "contrasena": clave}
        self.api("GET", "perfil", codigo=401)
        registro = self.api("POST", "local/registro", datos={
            **credenciales, "nombre": "Cliente", "confirmacion": clave,
        })
        self.assertTrue(registro["requiereConfirmacion"])
        pendiente = self.api("POST", "local/sesion", datos=credenciales)
        self.assertTrue(pendiente["requiereConfirmacion"])
        self.assertNotIn("token", pendiente)

        codigo = self.estado.operar(lambda datos: datos.correos[-1]["codigo"])
        self.api("POST", "local/confirmar", datos={"email": correo, "codigo": codigo})
        token = self.api("POST", "local/sesion", datos=credenciales)["token"]
        perfil = self.api("GET", "perfil", token=token)["perfil"]
        self.assertEqual(perfil["email"], correo)
        self.assertTrue(perfil["emailVerificado"])
        self.api("GET", "admin/usuarios", token=token, codigo=403)
        self.api("DELETE", "local/sesion", token=token)
        self.api("GET", "perfil", token=token, codigo=401)

    def test_reserva_conflicto_y_cancelacion(self):
        def preparar(datos):
            usuario = datos.registrar("Cliente", "reservas@example.test", "clave-de-prueba2", ["cliente"])
            complejo = datos.complejo("complejo-test", usuario["sub"], {
                "nombre": "Complejo de prueba", "ciudad": "Lima",
                "direccion": "Av. de prueba 123", "telefono": "5550100",
            }, estado="APROBADO")
            cancha = datos.cancha(complejo, "cancha-test", {
                "nombre": "Cancha de prueba", "deporte": "futbol-5", "precio": 50,
                "horaApertura": 9, "horaCierre": 10,
            })
            return cancha["complejoId"], cancha["canchaId"]

        complejo_id, cancha_id = self.estado.operar(preparar, escribir=True)
        token = self.api("POST", "local/sesion", datos={
            "email": "reservas@example.test", "contrasena": "clave-de-prueba2",
        })["token"]
        horario = {
            "complejoId": complejo_id, "canchaId": cancha_id,
            "fecha": (ahora().date() + timedelta(days=2)).isoformat(),
        }
        ruta = f"disponibilidad?{urlencode(horario)}"
        reserva = self.api("POST", "reservas", token=token, datos={
            **horario, "hora": 9,
        })["reserva"]
        self.assertEqual(reserva["estado"], "CONFIRMADA")
        self.assertEqual(self.api("GET", ruta)["horas"][0]["motivo"], "reservada")
        self.api("POST", "reservas", token=token, datos={**horario, "hora": 9}, codigo=409)
        reservas = self.api("GET", "reservas", token=token)["reservas"]
        self.assertEqual([item["id"] for item in reservas], [reserva["id"]])

        self.api("DELETE", f"reservas/{reserva['id']}", token=token)
        self.assertTrue(self.api("GET", ruta)["horas"][0]["libre"])
