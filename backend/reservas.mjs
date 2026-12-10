// Lambda "Reservar / reprogramar / cancelar" [cliente: las suyas].
// La transacción de DynamoDB garantiza que no haya dos reservas para el mismo horario.
import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { SchedulerClient, CreateScheduleCommand, DeleteScheduleCommand } from "@aws-sdk/client-scheduler";
import {
  ddb, TABLA_RESERVAS, crearHandler, ErrorHttp, requerido, validarFecha, validarHora, claves,
  indicesReserva, itemAuditoria, nuevoId, horasHasta, inicioDeSlot, textoLocalLima, HORAS_ANTES_RECORDATORIO,
} from "./lib/comun.mjs";
import { obtenerCanchaPublica, horasDeAtencion } from "./lib/catalogo.mjs";

const scheduler = new SchedulerClient({});
const GRUPO_RECORDATORIOS = process.env.GRUPO_RECORDATORIOS;

async function obtenerPerfil(sub) {
  const r = await ddb.send(new GetCommand({ TableName: TABLA_RESERVAS, Key: claves.perfil(sub) }));
  return r.Item || {};
}

async function obtenerReservaPropia(id, sub) {
  const r = await ddb.send(new GetCommand({ TableName: TABLA_RESERVAS, Key: claves.reserva(id) }));
  if (!r.Item || r.Item.clienteId !== sub) throw new ErrorHttp(404, "Reserva no encontrada");
  return r.Item;
}

function validarHorario(cancha, fecha, hora) {
  if (!horasDeAtencion(cancha).includes(hora)) throw new ErrorHttp(400, "La cancha no atiende a esa hora");
  if (horasHasta(fecha, hora) <= 0) throw new ErrorHttp(400, "Ese horario ya pasó");
}

// ---------------------------------------------------------------- recordatorio en EventBridge Scheduler
async function crearRecordatorio(reserva) {
  const momento = new Date(inicioDeSlot(reserva.fecha, reserva.hora).getTime() - HORAS_ANTES_RECORDATORIO * 3600000);
  if (momento.getTime() < Date.now() + 60000) return; // ya no hay tiempo para recordar
  await scheduler.send(new CreateScheduleCommand({
    Name: `rec-${reserva.id}`,
    GroupName: GRUPO_RECORDATORIOS,
    ScheduleExpression: `at(${textoLocalLima(momento)})`,
    ScheduleExpressionTimezone: "America/Lima",
    FlexibleTimeWindow: { Mode: "OFF" },
    ActionAfterCompletion: "DELETE",
    Target: {
      Arn: process.env.COLA_AVISOS_ARN,
      RoleArn: process.env.ROL_SCHEDULER_ARN,
      Input: JSON.stringify({ tipo: "recordatorio", reservaId: reserva.id }),
    },
  }));
}

async function borrarRecordatorio(id) {
  try {
    await scheduler.send(new DeleteScheduleCommand({ Name: `rec-${id}`, GroupName: GRUPO_RECORDATORIOS }));
  } catch (e) {
    if (e.name !== "ResourceNotFoundException") throw e;
  }
}

// ---------------------------------------------------------------- rutas
export const handler = crearHandler({
  "GET /api/reservas": {
    grupos: ["cliente"],
    fn: async ({ usuario }) => {
      const r = await ddb.send(new QueryCommand({
        TableName: TABLA_RESERVAS,
        IndexName: "gsi1",
        KeyConditionExpression: "gsi1pk = :u",
        ExpressionAttributeValues: { ":u": `USER#${usuario.sub}` },
        ScanIndexForward: false,
        Limit: 100,
      }));
      return {
        reservas: (r.Items || []).map((x) => ({
          ...limpiar(x),
          sePuedeCambiar: x.estado === "CONFIRMADA" && horasHasta(x.fecha, x.hora) > HORAS_ANTES_RECORDATORIO,
        })),
      };
    },
  },

  "POST /api/reservas": {
    grupos: ["cliente"],
    fn: async ({ usuario, body }) => {
      const fecha = validarFecha(body.fecha);
      const hora = validarHora(body.hora);
      const perfil = await obtenerPerfil(usuario.sub);
      if (perfil.bloqueadoHasta && new Date(perfil.bloqueadoHasta) > new Date()) {
        throw new ErrorHttp(403, `Tu cuenta no puede reservar hasta el ${perfil.bloqueadoHasta.slice(0, 10)} por inasistencias.`);
      }
      const cancha = await obtenerCanchaPublica(requerido(body.complejoId, "el complejo"), requerido(body.canchaId, "la cancha"));
      validarHorario(cancha, fecha, hora);

      const reserva = {
        id: nuevoId(),
        clienteId: usuario.sub,
        clienteNombre: perfil.nombre || "",
        complejoId: cancha.complejoId,
        complejoNombre: cancha.complejoNombre,
        canchaId: cancha.canchaId,
        canchaNombre: cancha.nombre,
        ciudad: cancha.ciudad,
        deporte: cancha.deporte,
        fecha,
        hora,
        precio: cancha.precio,
        estado: "CONFIRMADA",
        origen: "WEB",
        creadaEn: new Date().toISOString(),
      };
      await ddb.send(new TransactWriteCommand({
        TransactItems: [
          { // el slot solo se crea si nadie lo tomó antes
            Put: {
              TableName: TABLA_RESERVAS,
              Item: { ...claves.slot(cancha.canchaId, fecha, hora), reservaId: reserva.id, origen: "WEB" },
              ConditionExpression: "attribute_not_exists(pk)",
            },
          },
          { Put: { TableName: TABLA_RESERVAS, Item: { ...claves.reserva(reserva.id), ...reserva, ...indicesReserva(reserva) } } },
          { Put: { TableName: TABLA_RESERVAS, Item: itemAuditoria(usuario.sub, "RESERVA_CREADA", { reservaId: reserva.id }) } },
        ],
      }));
      await crearRecordatorio(reserva);
      return { reserva };
    },
  },

  "PUT /api/reservas/{id}": {
    grupos: ["cliente"],
    fn: async ({ usuario, p, body }) => {
      const actual = await obtenerReservaPropia(p.id, usuario.sub);
      if (actual.estado !== "CONFIRMADA") throw new ErrorHttp(400, "Solo se reprograman reservas confirmadas");
      if (horasHasta(actual.fecha, actual.hora) <= HORAS_ANTES_RECORDATORIO) {
        throw new ErrorHttp(400, `Solo puedes reprogramar hasta ${HORAS_ANTES_RECORDATORIO} horas antes`);
      }
      const fecha = validarFecha(body.fecha);
      const hora = validarHora(body.hora);
      const cancha = await obtenerCanchaPublica(actual.complejoId, actual.canchaId);
      validarHorario(cancha, fecha, hora);

      const nueva = { ...actual, fecha, hora };
      const idx = indicesReserva(nueva);
      await ddb.send(new TransactWriteCommand({
        TransactItems: [
          { // libera el horario anterior
            Delete: {
              TableName: TABLA_RESERVAS,
              Key: claves.slot(actual.canchaId, actual.fecha, actual.hora),
              ConditionExpression: "reservaId = :id",
              ExpressionAttributeValues: { ":id": actual.id },
            },
          },
          { // toma el nuevo horario solo si está libre
            Put: {
              TableName: TABLA_RESERVAS,
              Item: { ...claves.slot(actual.canchaId, fecha, hora), reservaId: actual.id, origen: "WEB" },
              ConditionExpression: "attribute_not_exists(pk)",
            },
          },
          {
            Update: {
              TableName: TABLA_RESERVAS,
              Key: claves.reserva(actual.id),
              UpdateExpression: "SET fecha = :f, hora = :h, gsi1sk = :c, gsi2sk = :c, gsi3pk = :m, gsi3sk = :c, reprogramadaEn = :t",
              ConditionExpression: "estado = :conf",
              ExpressionAttributeValues: {
                ":f": fecha, ":h": hora, ":c": idx.gsi2sk, ":m": idx.gsi3pk, ":t": new Date().toISOString(), ":conf": "CONFIRMADA",
              },
            },
          },
          { Put: { TableName: TABLA_RESERVAS, Item: itemAuditoria(usuario.sub, "RESERVA_REPROGRAMADA", { reservaId: actual.id, fecha, hora }) } },
        ],
      }));
      await borrarRecordatorio(actual.id);
      await crearRecordatorio(nueva);
      return { reserva: limpiar(nueva) };
    },
  },

  "DELETE /api/reservas/{id}": {
    grupos: ["cliente"],
    fn: async ({ usuario, p }) => {
      const actual = await obtenerReservaPropia(p.id, usuario.sub);
      if (actual.estado !== "CONFIRMADA") throw new ErrorHttp(400, "La reserva ya no está confirmada");
      if (horasHasta(actual.fecha, actual.hora) <= HORAS_ANTES_RECORDATORIO) {
        throw new ErrorHttp(400, `Solo puedes cancelar sin penalidad hasta ${HORAS_ANTES_RECORDATORIO} horas antes`);
      }
      await ddb.send(new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: TABLA_RESERVAS,
              Key: claves.slot(actual.canchaId, actual.fecha, actual.hora),
              ConditionExpression: "reservaId = :id",
              ExpressionAttributeValues: { ":id": actual.id },
            },
          },
          {
            Update: {
              TableName: TABLA_RESERVAS,
              Key: claves.reserva(actual.id),
              UpdateExpression: "SET estado = :c, canceladaPor = :q, canceladaEn = :t",
              ConditionExpression: "estado = :conf",
              ExpressionAttributeValues: { ":c": "CANCELADA", ":q": "cliente", ":t": new Date().toISOString(), ":conf": "CONFIRMADA" },
            },
          },
          { Put: { TableName: TABLA_RESERVAS, Item: itemAuditoria(usuario.sub, "RESERVA_CANCELADA", { reservaId: actual.id }) } },
        ],
      }));
      await borrarRecordatorio(actual.id);
      return { ok: true };
    },
  },
});

function limpiar(item) {
  const { pk, sk, gsi1pk, gsi1sk, gsi2pk, gsi2sk, gsi3pk, gsi3sk, ...resto } = item;
  return resto;
}
