"""Registro, verificación de correo y sesiones para el servidor local."""

import hashlib
import re
import secrets
from datetime import datetime, timedelta, timezone
from uuid import uuid4

LIMA = timezone(timedelta(hours=-5))
CORREO = re.compile(r"[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+")


class ErrorLocal(Exception):
    def __init__(self, mensaje, codigo):
        super().__init__(mensaje)
        self.codigo = codigo


def pedir(condicion, mensaje, codigo=400):
    if not condicion:
        raise ErrorLocal(mensaje, codigo)


def ahora():
    return datetime.now(LIMA)


def texto(b, campo):
    valor = b.get(campo)
    return valor.strip() if isinstance(valor, str) else ""


def validar_correo(email):
    pedir(1 <= len(email) <= 254 and CORREO.fullmatch(email), "Ingresa un correo válido")
    local, dominio = email.rsplit("@", 1)
    pedir(len(local) <= 64 and not local.startswith(".") and not local.endswith(".")
          and ".." not in local and all(0 < len(s) <= 63 and not s.startswith("-")
          and not s.endswith("-") for s in dominio.split(".")), "Ingresa un correo válido")
    return email.lower()


def validar_clave(clave):
    # Equivalente a la política del User Pool en infra/cognito.tf.
    pedir(isinstance(clave, str) and 8 <= len(clave) <= 256
          and re.search("[a-z]", clave) and re.search("[0-9]", clave),
          "La contraseña debe tener de 8 a 256 caracteres, una minúscula y un número")


def hash_clave(clave, sal):
    return hashlib.scrypt(clave.encode("utf-8"), salt=sal, n=2**15, r=8, p=2,
                          maxmem=64 * 1024 * 1024).hex()


class CuentasLocales:
    def __init__(self):
        self.usuarios = {}
        self.credenciales = {}
        self.confirmaciones = {}
        self.correos = []
        self.tokens = {}
        self.intentos = {}
        self.sal_inexistente = secrets.token_bytes(16)

    def buscar_usuario(self, email):
        return next((u for u in self.usuarios.values() if u["email"] == email), None)

    def registrar(self, nombre, email, clave, grupos=None):
        pedir(1 <= len(nombre) <= 80, "Ingresa un nombre de hasta 80 caracteres")
        email = validar_correo(email)
        validar_clave(clave)
        pedir(not self.buscar_usuario(email), "Ya existe una cuenta con ese correo", 409)
        sal = secrets.token_bytes(16)
        credencial = {"sal": sal.hex(), "hash": hash_clave(clave, sal)}
        cuenta = uuid4().hex
        u = {"sub": cuenta, "username": cuenta, "nombre": nombre, "email": email,
             "grupos": grupos or ["cliente"], "habilitado": True, "emailVerificado": bool(grupos),
             "telefono": "", "pushActivo": False, "bloqueadoHasta": None}
        self.usuarios[cuenta] = u
        self.credenciales[cuenta] = credencial
        if not u["emailVerificado"]:
            self.enviar_codigo(u)
        return u

    def enviar_codigo(self, u):
        fecha = ahora()
        codigo = f"{secrets.randbelow(1_000_000):06d}"
        cuenta = u["sub"]
        self.confirmaciones[cuenta] = {
            "hash": hashlib.sha256(codigo.encode()).hexdigest(),
            "creado": fecha.isoformat(),
            "expira": (fecha + timedelta(minutes=15)).isoformat(),
        }
        self.intentos.pop(cuenta, None)
        self.correos.append({"para": u["email"], "asunto": "Verifica tu cuenta de Cancha Go",
                             "codigo": codigo, "fecha": fecha.isoformat()})

    def confirmar(self, email, codigo):
        u = self.buscar_usuario(email)
        pendiente = self.confirmaciones.get(u["sub"]) if u else None
        pedir(pendiente and datetime.fromisoformat(pendiente["expira"]) > ahora(),
              "El código no está disponible o venció. Solicita otro")
        cuenta = u["sub"]
        intentos = self.intentos.get(cuenta, 0)
        pedir(intentos < 5, "Demasiados intentos. Solicita otro código", 429)
        candidato = hashlib.sha256(codigo.encode()).hexdigest()
        if not secrets.compare_digest(candidato, pendiente["hash"]):
            self.intentos[cuenta] = intentos + 1
            raise ErrorLocal("Código incorrecto", 400)
        self.intentos.pop(cuenta, None)
        self.confirmaciones.pop(cuenta, None)
        u["emailVerificado"] = True
        return {"ok": True}

    def abrir_sesion(self, b, anterior):
        email, clave = texto(b, "email").lower(), b.get("contrasena")
        pedir(isinstance(clave, str) and 0 < len(clave) <= 256, "Correo o contraseña incorrectos", 401)
        u = self.buscar_usuario(email)
        credencial = self.credenciales.get(u["sub"]) if u else None
        sal = bytes.fromhex(credencial["sal"]) if credencial else self.sal_inexistente
        calculado = hash_clave(clave, sal)
        guardado = credencial["hash"] if credencial else "0" * len(calculado)
        pedir(secrets.compare_digest(calculado, guardado) and u and u["habilitado"],
              "Correo o contraseña incorrectos", 401)
        if not u["emailVerificado"]:
            return {"requiereConfirmacion": True, "email": u["email"]}
        self.tokens.pop(anterior, None)
        self.tokens = {k: v for k, v in self.tokens.items() if v[1] > ahora()}
        token = secrets.token_urlsafe(32)
        self.tokens[token] = u["sub"], ahora() + timedelta(hours=1)
        return {"token": token, "usuario": u}

    def autenticar(self, token):
        sesion = self.tokens.get(token)
        if sesion and sesion[1] > ahora():
            return self.usuarios.get(sesion[0])
        self.tokens.pop(token, None)
        return None

    def cuentas_api(self, m, ruta, b, token, u):
        match m, ruta:
            case "POST", ["registro"]:
                pedir(b.get("contrasena") == b.get("confirmacion"), "Las contraseñas deben coincidir")
                usuario = self.registrar(texto(b, "nombre"), texto(b, "email"), b.get("contrasena"))
                return {"requiereConfirmacion": True, "email": usuario["email"]}
            case "POST", ["confirmar"]:
                return self.confirmar(texto(b, "email").lower(), texto(b, "codigo"))
            case "POST", ["reenviar"]:
                usuario = self.buscar_usuario(texto(b, "email").lower())
                if usuario and not usuario["emailVerificado"]:
                    pendiente = self.confirmaciones.get(usuario["sub"])
                    if pendiente and ahora() - datetime.fromisoformat(pendiente["creado"]) < timedelta(seconds=30):
                        raise ErrorLocal("Espera 30 segundos antes de solicitar otro código", 429)
                    self.enviar_codigo(usuario)
                return {"ok": True}
            case "POST", ["sesion"]:
                return self.abrir_sesion(b, token)
            case "DELETE", ["sesion"]:
                self.tokens.pop(token, None)
                return {"ok": True}
            case "GET", ["sesion"]:
                pedir(u and u["habilitado"], "La sesión local terminó", 401)
                return {"token": token, "usuario": u}
        raise ErrorLocal("Ruta de cuentas no encontrada", 404)
