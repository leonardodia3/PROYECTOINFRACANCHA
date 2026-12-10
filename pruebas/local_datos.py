"""Implementación local de las rutas del frontend."""

from datetime import date, datetime, time, timedelta
from threading import Lock
from unicodedata import normalize
from uuid import uuid4

from local_cuentas import CuentasLocales, ErrorLocal, LIMA, ahora, pedir, texto
DEPORTES = ("futbol-5", "futbol-7", "voley", "basquet", "tenis")
IMAGENES = ("image/jpeg", "image/png", "image/webp")
OK = {"ok": True}


def inicio(fecha, hora):
    return datetime.combine(date.fromisoformat(fecha), time(hora), LIMA)


def slug(valor):
    letras = normalize("NFKD", valor).encode("ascii", "ignore").decode().lower()
    return "-".join("".join(c if c.isalnum() else " " for c in letras).split())


class DatosLocales(CuentasLocales):
    def __init__(self):
        super().__init__()
        self.lock = Lock()
        self.complejos = {}
        self.canchas = {}
        self.reservas = {}
        self.cierres = set()
        self.favoritos = {}
        self.archivos = {}
        self.auditoria = []
        self.avisos = []

    def complejo(self, clave, cuenta, b, estado="PENDIENTE"):
        campos = {k: texto(b, k) for k in ("nombre", "ciudad", "direccion", "telefono")}
        limites = {"nombre": 80, "ciudad": 60, "direccion": 180, "telefono": 20}
        pedir(all(1 <= len(valor) <= limites[k] for k, valor in campos.items())
              and slug(campos["ciudad"]), "Completa los datos del complejo y revisa su longitud")
        cx = {"complejoId": clave, "ownerUsername": cuenta, "estado": estado,
              "creadoEn": ahora().isoformat(), **campos}
        self.complejos[clave] = cx
        return cx

    def cancha(self, cx, clave, b, anterior=None):
        nombre, deporte = texto(b, "nombre"), texto(b, "deporte")
        precio = float(b.get("precio", 0))
        apertura, cierre = b.get("horaApertura"), b.get("horaCierre")
        pedir(1 <= len(nombre) <= 60 and deporte in DEPORTES and 1 <= precio < float("inf")
              and type(apertura) is int and type(cierre) is int and 0 <= apertura < cierre <= 24,
              "Revisa el nombre, el deporte, el precio y las horas")
        fotos = b.get("fotos", anterior["fotos"] if anterior else [])
        pedir(isinstance(fotos, list) and len(fotos) <= 8
              and all(isinstance(f, str) and f in self.archivos and self.archivos[f][2] is not None
                      for f in fotos), "Fotos inválidas")
        c = {**{k: cx[k] for k in ("complejoId", "ciudad")}, "complejoNombre": cx["nombre"],
             "canchaId": clave, "nombre": nombre, "deporte": deporte, "precio": precio,
             "horaApertura": apertura, "horaCierre": cierre, "fotos": fotos,
             "activa": b.get("activa") is not False}
        self.canchas[cx["complejoId"], clave] = c
        return c

    def aviso(self, evento, r, programado=None):
        if r["cuenta"]:
            u = self.usuarios[r["cuenta"]]
            self.avisos.append({
                "evento": evento, "reservaId": r["id"], "cuenta": r["cuenta"],
                "canal": "push" if u["pushActivo"] else "correo",
                "cancha": r["canchaNombre"], "fechaReserva": r["fecha"], "hora": r["hora"],
                "fecha": ahora().isoformat(), "programado": programado, "simulado": True,
            })

    def avisar_cambio(self, evento, r):
        self.avisos[:] = [a for a in self.avisos if not (
            a["reservaId"] == r["id"] and a["programado"] and
            datetime.fromisoformat(a["programado"]) > ahora()
        )]
        self.aviso(evento, r)
        if r["estado"] == "CONFIRMADA":
            recordatorio = inicio(r["fecha"], r["hora"]) - timedelta(hours=2)
            if recordatorio > ahora():
                self.aviso("Recordatorio", r, recordatorio.isoformat())

    def nueva_reserva(self, c, fecha, hora, u, origen, b):
        r = {
            "id": uuid4().hex, "complejoId": c["complejoId"], "canchaId": c["canchaId"],
            "complejoNombre": c["complejoNombre"], "canchaNombre": c["nombre"],
            "ciudad": c["ciudad"], "precio": c["precio"], "fecha": fecha, "hora": hora,
            "origen": origen, "estado": "CONFIRMADA", "cuenta": u["sub"] if u else None,
            "clienteNombre": u["nombre"] if u else texto(b, "clienteNombre"),
            "telefono": u["telefono"] if u else texto(b, "telefono"),
        }
        self.reservas[r["id"]] = r
        return r

    def estado_hora(self, c, fecha, hora, exceptuar=None):
        clave = c["complejoId"], c["canchaId"], fecha
        if clave in self.cierres:
            return "cerrada"
        if any((r["complejoId"], r["canchaId"], r["fecha"]) == clave and r["hora"] == hora
               and r["estado"] in {"CONFIRMADA", "NO_SHOW"} and r["id"] != exceptuar
               for r in self.reservas.values()):
            return "reservada"
        return "pasada" if inicio(fecha, hora) <= ahora() else None

    def obtener_cancha(self, cx, c, publica=True):
        resultado = self.canchas.get((cx, c))
        pedir(resultado and (not publica or resultado["activa"]), "Cancha no encontrada", 404)
        return resultado

    def horario(self, c, b, exceptuar=None):
        fecha, hora = b.get("fecha"), b.get("hora")
        pedir(type(hora) is int and c["horaApertura"] <= hora < c["horaCierre"],
              "La hora está fuera del horario de atención")
        motivo = self.estado_hora(c, fecha, hora, exceptuar)
        pedir(motivo is None, "El horario ya no está disponible", 409)
        return fecha, hora

    def cambios_permitidos(self, r):
        return r["estado"] == "CONFIRMADA" and inicio(r["fecha"], r["hora"]) - ahora() > timedelta(hours=2)

    def api(self, metodo, ruta, q, b, token):
        u = self.autenticar(token)
        if ruta[0] == "local":
            if metodo == "GET" and ruta[1:] == ["avisos"]:
                pedir(u and u["habilitado"], "Inicia sesión para ver tus avisos", 401)
                return {"avisos": [a for a in reversed(self.avisos) if a["cuenta"] == u["sub"]]}
            return self.cuentas_api(metodo, ruta[1:], b, token, u)
        if metodo == "GET" and ruta[0] in {"health", "ciudades", "canchas", "disponibilidad"}:
            return self.publica(ruta, q)
        pedir(u and u["habilitado"], "Inicia sesión con una cuenta habilitada", 401)
        if ruta[0] in {"dueno", "admin"}:
            pedir(ruta[0] in u["grupos"], "No tienes acceso a esta sección", 403)
            if ruta[0] == "dueno":
                return self.dueno(metodo, ruta[1:], q, b, u)
            return self.admin(metodo, ruta[1:], q, b, u)
        return self.cliente(metodo, ruta, b, u)

    def publica(self, ruta, q):
        match ruta:
            case ["health"]:
                return {"estado": "ok", "modo": "local"}
            case ["ciudades"]:
                ciudades = {slug(c["ciudad"]): c["ciudad"] for c in self.complejos.values()
                            if c["estado"] == "APROBADO"}
                return {"ciudades": [{"slug": s, "nombre": n} for s, n in ciudades.items()],
                        "deportes": DEPORTES}
            case ["canchas"]:
                ciudad, deporte = q.get("ciudad"), q.get("deporte")
                pedir(ciudad and (not deporte or deporte in DEPORTES), "Revisa la ciudad y el deporte")
                cs = [c for c in self.canchas.values() if c["activa"] and slug(c["ciudad"]) == ciudad
                      and (not deporte or c["deporte"] == deporte)]
                return {"canchas": sorted(cs, key=lambda c: c["precio"])}
            case ["canchas", cx, id_cancha]:
                c = self.obtener_cancha(cx, id_cancha)
                return {"cancha": c, "complejo": {k: self.complejos[cx][k]
                        for k in ("nombre", "direccion", "telefono")}}
            case ["disponibilidad"]:
                c = self.obtener_cancha(q.get("complejoId"), q.get("canchaId"))
                fecha = date.fromisoformat(q.get("fecha", ahora().date().isoformat())).isoformat()
                horas = []
                for hora in range(c["horaApertura"], c["horaCierre"]):
                    motivo = self.estado_hora(c, fecha, hora)
                    horas.append({"hora": hora, "libre": motivo is None, "motivo": motivo})
                return {"fecha": fecha, "horas": horas, "precio": c["precio"]}
        raise ErrorLocal("Ruta pública no encontrada", 404)

    def cliente(self, m, ruta, b, u):
        cuenta = u["sub"]
        match (m, ruta):
            case ("GET", ["perfil"]):
                return {"perfil": u}
            case ("PUT", ["perfil"]):
                pedir(1 <= len(texto(b, "nombre")) <= 80 and len(texto(b, "telefono")) <= 20,
                      "Revisa el nombre y el teléfono")
                u.update(nombre=texto(b, "nombre"), telefono=texto(b, "telefono"))
                return OK
            case ("PUT" | "DELETE", ["perfil", "push"]):
                u["pushActivo"] = m == "PUT"
                return {"pushActivo": u["pushActivo"]}
            case ("GET", ["favoritos"]):
                return {"favoritos": list(self.favoritos.get(cuenta, {}).values())}
            case ("PUT" | "DELETE", ["favoritos", cx, c]):
                favoritos = self.favoritos.setdefault(cuenta, {})
                if m == "PUT":
                    favoritos[cx, c] = self.obtener_cancha(cx, c)
                else:
                    favoritos.pop((cx, c), None)
                return OK
            case ("GET", ["solicitudes"]):
                return {"solicitudes": [c for c in self.complejos.values() if c["ownerUsername"] == cuenta]}
            case ("POST", ["solicitudes"]):
                cx = self.complejo(uuid4().hex, cuenta, b)
                return {"complejoId": cx["complejoId"], "estado": cx["estado"]}
            case ("GET", ["reservas"]):
                return {"reservas": [{**r, "sePuedeCambiar": self.cambios_permitidos(r)}
                        for r in self.reservas.values() if r["cuenta"] == cuenta]}
            case ("POST", ["reservas"]):
                pedir("cliente" in u["grupos"], "Se requiere una cuenta de cliente", 403)
                bloqueo = u["bloqueadoHasta"]
                pedir(not bloqueo or datetime.fromisoformat(bloqueo) <= ahora(), "No puedes reservar por inasistencias", 403)
                c = self.obtener_cancha(b.get("complejoId"), b.get("canchaId"))
                fecha, hora = self.horario(c, b)
                r = self.nueva_reserva(c, fecha, hora, u, "WEB", b)
                self.avisar_cambio("Reserva confirmada", r)
                return {"reserva": r}
            case ("PUT" | "DELETE", ["reservas", clave]):
                r = self.reservas.get(clave)
                pedir(r and r["cuenta"] == cuenta, "Reserva no encontrada", 404)
                pedir(self.cambios_permitidos(r), "Solo se permiten cambios hasta 2 horas antes")
                if m == "PUT":
                    c = self.obtener_cancha(r["complejoId"], r["canchaId"])
                    fecha, hora = self.horario(c, b, clave)
                    r.update(fecha=fecha, hora=hora)
                    self.avisar_cambio("Reserva reprogramada", r)
                    return {"reserva": r}
                r["estado"] = "CANCELADA"
                self.avisar_cambio("Reserva cancelada", r)
                return OK
        raise ErrorLocal("Ruta local no encontrada", 404)

    def verificar_dueno(self, clave, u):
        cx = self.complejos.get(clave)
        pedir(cx and cx["estado"] == "APROBADO" and cx["ownerUsername"] == u["sub"],
              "Complejo no disponible para esta cuenta", 403)
        return cx

    def dueno(self, m, ruta, q, b, u):
        match (m, ruta):
            case ("GET", ["complejos"]):
                return {"complejos": [{**cx, "canchas": [c for (id_cx, _), c in self.canchas.items()
                        if id_cx == clave]} for clave, cx in self.complejos.items()
                        if cx["ownerUsername"] == u["sub"] and cx["estado"] == "APROBADO"]}
            case ("PUT", ["complejos", clave]):
                cx = self.verificar_dueno(clave, u)
                direccion, telefono = texto(b, "direccion"), texto(b, "telefono")
                pedir(1 <= len(direccion) <= 180 and 1 <= len(telefono) <= 20, "Revisa la dirección y el teléfono")
                cx.update(direccion=direccion, telefono=telefono)
                return OK
            case ("POST", ["complejos", clave, "canchas"]):
                cx = self.verificar_dueno(clave, u)
                return {"cancha": self.cancha(cx, uuid4().hex, b)}
            case ("PUT", ["complejos", clave, "canchas", c]):
                cx = self.verificar_dueno(clave, u)
                return {"cancha": self.cancha(cx, c, b, self.obtener_cancha(clave, c, False))}
            case ("POST", ["complejos", clave, "canchas", c, "cierre"]):
                self.verificar_dueno(clave, u)
                self.obtener_cancha(clave, c, False)
                fecha = date.fromisoformat(b.get("fecha")).isoformat()
                pedir(fecha >= ahora().date().isoformat(), "La fecha ya pasó")
                self.cierres.add((clave, c, fecha))
                canceladas = 0
                for r in self.reservas.values():
                    if (r["complejoId"], r["canchaId"], r["fecha"], r["estado"]) == (clave, c, fecha, "CONFIRMADA"):
                        r.update(estado="CANCELADA", motivo=texto(b, "motivo"))
                        self.avisar_cambio("Reserva cancelada por cierre", r)
                        canceladas += 1
                return {"canceladas": canceladas}
            case ("GET", ["reservas"]):
                clave = q.get("complejoId")
                self.verificar_dueno(clave, u)
                return {"reservas": [r for r in self.reservas.values()
                        if r["complejoId"] == clave and r["fecha"] == q.get("fecha")]}
            case ("POST", ["reservas"]):
                clave = b.get("complejoId")
                self.verificar_dueno(clave, u)
                c = self.obtener_cancha(clave, b.get("canchaId"))
                pedir(1 <= len(texto(b, "clienteNombre")) <= 80 and len(texto(b, "telefono")) <= 20,
                      "Revisa el nombre y el teléfono del cliente")
                fecha, hora = self.horario(c, b)
                return {"reserva": self.nueva_reserva(c, fecha, hora, None, "PRESENCIAL", b)}
            case ("POST", ["reservas", clave, "no-show"]):
                return self.inasistencia(clave, u)
            case ("GET", ["reportes"]):
                clave = q.get("complejoId")
                self.verificar_dueno(clave, u)
                return self.reporte(q.get("mes", ahora().strftime("%Y-%m")), clave)
            case ("POST", ["fotos"]):
                clave, c, tipo = b.get("complejoId"), b.get("canchaId"), b.get("tipo")
                self.verificar_dueno(clave, u)
                self.obtener_cancha(clave, c, False)
                pedir(tipo in IMAGENES, "Sube una imagen JPEG, PNG o WebP")
                ruta_foto = f"/fotos/local/{uuid4().hex}"
                firma = uuid4().hex
                self.archivos[ruta_foto] = tipo, firma, None
                return {"url": f"{ruta_foto}?firma={firma}", "ruta": ruta_foto}
        raise ErrorLocal("Ruta de dueño no encontrada", 404)

    def inasistencia(self, clave, u):
        r = self.reservas.get(clave)
        pedir(r, "Reserva no encontrada", 404)
        self.verificar_dueno(r["complejoId"], u)
        pedir(r["estado"] == "CONFIRMADA" and inicio(r["fecha"], r["hora"]) <= ahora(),
              "Solo puedes marcar inasistencia después del inicio")
        r["estado"] = "NO_SHOW"
        cuenta = r["cuenta"]
        bloqueo = None
        if cuenta:
            limite = (ahora() - timedelta(days=30)).date().isoformat()
            faltas = sum(x["cuenta"] == cuenta and x["estado"] == "NO_SHOW" and x["fecha"] >= limite
                         for x in self.reservas.values())
            if faltas >= 2:
                bloqueo = (ahora() + timedelta(days=15)).isoformat()
                self.usuarios[cuenta]["bloqueadoHasta"] = bloqueo
        return {**OK, "bloqueadoHasta": bloqueo}

    def foto(self, m, ruta, tipo, cuerpo, firma):
        archivo = self.archivos.get(ruta)
        pedir(archivo, "Foto no encontrada", 404)
        tipo_guardado, firma_guardada, datos = archivo
        if m == "PUT":
            pedir(firma == firma_guardada and datos is None, "Firma inválida o utilizada", 403)
            firmas = {"image/jpeg": b"\xff\xd8\xff", "image/png": b"\x89PNG\r\n\x1a\n", "image/webp": b"RIFF"}
            pedir(tipo == tipo_guardado and cuerpo.startswith(firmas[tipo_guardado])
                  and (tipo_guardado != "image/webp" or cuerpo[8:12] == b"WEBP"), "Archivo de imagen inválido")
            self.archivos[ruta] = tipo, firma, cuerpo
            return b"", "text/plain"
        pedir(m == "GET" and datos is not None, "Foto no encontrada", 404)
        return datos, tipo_guardado

    def admin(self, m, ruta, q, b, u):
        match (m, ruta):
            case ("GET", ["solicitudes"]):
                estado = q.get("estado", "PENDIENTE")
                return {"solicitudes": [c for c in self.complejos.values() if c["estado"] == estado]}
            case ("POST", ["solicitudes", clave, "aprobar" | "rechazar" as accion]):
                cx = self.complejos.get(clave)
                pedir(cx, "Solicitud no encontrada", 404)
                pedir(cx["estado"] == "PENDIENTE", "La solicitud ya fue revisada", 409)
                if accion == "aprobar":
                    cx["estado"] = "APROBADO"
                    grupos = self.usuarios[cx["ownerUsername"]]["grupos"]
                    if "dueno" not in grupos:
                        grupos.append("dueno")
                else:
                    cx.update(estado="RECHAZADO", motivo=texto(b, "motivo") or "Datos incompletos")
                self.auditar(u, f"COMPLEJO_{cx['estado']}", {"complejoId": clave})
                return {"estado": cx["estado"]}
            case ("GET", ["usuarios"]):
                email = q.get("email", "").lower()
                return {"usuarios": [x for x in self.usuarios.values() if x["email"].startswith(email)]}
            case ("POST", ["usuarios", cuenta, "bloquear" | "desbloquear" as accion]):
                objetivo = self.usuarios.get(cuenta)
                pedir(objetivo, "Cuenta no encontrada", 404)
                pedir(cuenta != u["sub"], "Usa otra cuenta para bloquear este usuario")
                objetivo["habilitado"] = accion == "desbloquear"
                if not objetivo["habilitado"]:
                    self.tokens = {k: v for k, v in self.tokens.items() if v[0] != cuenta}
                self.auditar(u, f"USUARIO_{accion.upper()}", {"username": cuenta})
                return OK
            case ("GET", ["reportes"]):
                return self.reporte(q.get("mes", ahora().strftime("%Y-%m")))
            case ("GET", ["auditoria"]):
                mes = q.get("mes", ahora().strftime("%Y-%m"))
                return {"registros": [x for x in reversed(self.auditoria) if x["fecha"].startswith(mes)]}
        raise ErrorLocal("Ruta de administración no encontrada", 404)

    def auditar(self, u, accion, detalle):
        self.auditoria.append({"fecha": ahora().isoformat(), "actor": u["email"],
                               "accion": accion, "detalle": detalle})

    def reporte(self, mes, complejo=None):
        datetime.strptime(mes, "%Y-%m")
        resumen = {"total": 0, "confirmadas": 0, "canceladas": 0, "noShow": 0,
                   "presenciales": 0, "web": 0, "ingresosEstimados": 0,
                   "porCancha": {}, "porCiudad": {},
                   "complejosAprobados": sum(c["estado"] == "APROBADO" for c in self.complejos.values())}
        for r in self.reservas.values():
            if not r["fecha"].startswith(mes) or (complejo and r["complejoId"] != complejo):
                continue
            resumen["total"] += 1
            resumen[{"CONFIRMADA": "confirmadas", "CANCELADA": "canceladas", "NO_SHOW": "noShow"}[r["estado"]]] += 1
            resumen["web" if r["origen"] == "WEB" else "presenciales"] += 1
            ciudad = r["ciudad"]
            resumen["porCiudad"][ciudad] = resumen["porCiudad"].get(ciudad, 0) + 1
            cancha = resumen["porCancha"].setdefault(r["canchaNombre"], {"reservas": 0, "ingresos": 0})
            if r["estado"] == "CONFIRMADA":
                cancha["reservas"] += 1
                cancha["ingresos"] += r["precio"]
                resumen["ingresosEstimados"] += r["precio"]
        return resumen
