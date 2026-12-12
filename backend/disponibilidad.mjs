// Lambda "Disponibilidad" [todos]. Horarios de la cancha (catálogo) menos slots ocupados (reservas).
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLA_RESERVAS, crearHandler, requerido, validarFecha, fechaHoyLima, horasHasta } from "./lib/comun.mjs";
import { obtenerCanchaPublica, horasDeAtencion } from "./lib/catalogo.mjs";

export async function calcularDisponibilidad(cancha, fecha, ahora = new Date()) {
  const r = await ddb.send(new QueryCommand({
    TableName: TABLA_RESERVAS,
    ConsistentRead: true,
    KeyConditionExpression: "pk = :pk",
    ExpressionAttributeValues: { ":pk": `SLOT#${cancha.canchaId}#${fecha}` },
  }));
  const ocupadas = new Map((r.Items || []).map((s) => [Number(s.sk.slice(5)), s.origen]));
  return horasDeAtencion(cancha).map((hora) => {
    const pasada = horasHasta(fecha, hora, ahora) <= 0;
    const origen = ocupadas.get(hora);
    return { hora, libre: !origen && !pasada, motivo: origen === "CIERRE" ? "cerrada" : origen ? "reservada" : pasada ? "pasada" : null };
  });
}

export const handler = crearHandler({
  "GET /api/disponibilidad": {
    publica: true,
    fn: async ({ q }) => {
      const fecha = validarFecha(q.fecha || fechaHoyLima());
      const cancha = await obtenerCanchaPublica(requerido(q.complejoId, "el complejo"), requerido(q.canchaId, "la cancha"));
      return { fecha, precio: cancha.precio, horas: await calcularDisponibilidad(cancha, fecha) };
    },
  },
});
