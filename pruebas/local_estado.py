"""Estado SQLite del entorno local. La transacción protege también el cupo de cada horario."""

import json
import sqlite3
from base64 import b64decode, b64encode
from contextlib import closing

from local_datos import DatosLocales


class EstadoLocal:
    def __init__(self, ruta):
        self.ruta = ruta
        ruta.parent.mkdir(parents=True, exist_ok=True)
        self.datos = DatosLocales()
        self.version = None
        with closing(sqlite3.connect(ruta)) as bd, bd:
            bd.execute("CREATE TABLE IF NOT EXISTS estado (id INTEGER PRIMARY KEY, version INTEGER, datos TEXT)")
            bd.execute("INSERT OR IGNORE INTO estado VALUES (1, 0, ?)", (self.serializar(),))

    def serializar(self):
        d = self.datos
        return json.dumps({
            "usuarios": d.usuarios, "credenciales": d.credenciales,
            "confirmaciones": d.confirmaciones, "correos": d.correos,
            "complejos": d.complejos, "reservas": d.reservas,
            "canchas": list(d.canchas.values()), "cierres": sorted(d.cierres),
            "favoritos": {k: list(f.values()) for k, f in d.favoritos.items()},
            "archivos": {r: [t, f, b64encode(blob).decode() if blob is not None else None]
                         for r, (t, f, blob) in d.archivos.items()},
            "auditoria": d.auditoria, "avisos": d.avisos,
        }, ensure_ascii=False, separators=(",", ":"))

    def cargar(self, contenido):
        def por_cancha(registros):
            return {(c["complejoId"], c["canchaId"]): c for c in registros}

        datos = json.loads(contenido)
        datos["canchas"] = por_cancha(datos["canchas"])
        datos["favoritos"] = {k: por_cancha(f) for k, f in datos["favoritos"].items()}
        datos["cierres"] = {tuple(c) for c in datos["cierres"]}
        datos["archivos"] = {r: (t, f, b64decode(blob) if blob is not None else None)
                             for r, (t, f, blob) in datos["archivos"].items()}
        vars(self.datos).update(datos)

    def operar(self, fn, escribir=False):
        with self.datos.lock, closing(sqlite3.connect(self.ruta)) as bd, bd:
            if escribir:
                bd.execute("BEGIN IMMEDIATE")
            version, contenido = bd.execute("SELECT version, datos FROM estado WHERE id = 1").fetchone()
            if version != self.version:
                self.cargar(contenido)
                self.version = version
            try:
                resultado = fn(self.datos)
                if escribir:
                    nuevo = self.serializar()
                    if nuevo != contenido:
                        bd.execute("UPDATE estado SET version = version + 1, datos = ? WHERE id = 1", (nuevo,))
                        bd.commit()
                        self.version += 1
                return resultado
            except Exception:
                if escribir:
                    self.cargar(contenido)
                raise
