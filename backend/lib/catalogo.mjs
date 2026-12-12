// Lecturas comunes del catálogo (complejos y canchas).
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLA_CATALOGO, claves, ErrorHttp } from "./comun.mjs";

export async function obtenerComplejo(complejoId) {
  const r = await ddb.send(new GetCommand({ TableName: TABLA_CATALOGO, Key: claves.complejo(complejoId), ConsistentRead: true }));
  if (!r.Item) throw new ErrorHttp(404, "Complejo no encontrado");
  return r.Item;
}

export async function obtenerCancha(complejoId, canchaId) {
  const r = await ddb.send(new GetCommand({ TableName: TABLA_CATALOGO, Key: claves.cancha(complejoId, canchaId), ConsistentRead: true }));
  if (!r.Item) throw new ErrorHttp(404, "Cancha no encontrada");
  return r.Item;
}

// Cancha visible para clientes: complejo aprobado y cancha activa
export async function obtenerCanchaPublica(complejoId, canchaId) {
  const cancha = await obtenerCancha(complejoId, canchaId);
  if (!cancha.aprobada || cancha.activa === false) throw new ErrorHttp(404, "Cancha no disponible");
  return cancha;
}

export function horasDeAtencion(cancha) {
  const horas = [];
  for (let h = Number(cancha.horaApertura); h < Number(cancha.horaCierre); h++) horas.push(h);
  return horas;
}

export function vistaCancha(c) {
  return {
    complejoId: c.complejoId,
    canchaId: c.canchaId,
    nombre: c.nombre,
    complejoNombre: c.complejoNombre,
    ciudad: c.ciudad,
    direccion: c.direccion,
    deporte: c.deporte,
    precio: c.precio,
    horaApertura: c.horaApertura,
    horaCierre: c.horaCierre,
    fotos: (c.fotos || []).map((k) => `/${k}`),
    activa: c.activa !== false,
  };
}
