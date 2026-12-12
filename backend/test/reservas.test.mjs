import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mockClient } from "aws-sdk-client-mock";
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { SchedulerClient, CreateScheduleCommand, DeleteScheduleCommand } from "@aws-sdk/client-scheduler";

Object.assign(process.env, {
  TABLA_CATALOGO: "catalogo", TABLA_RESERVAS: "reservas", ORIGIN_SECRET: "s",
  GRUPO_RECORDATORIOS: "rec", COLA_AVISOS_ARN: "arn:sqs", ROL_SCHEDULER_ARN: "arn:rol",
});

const ddbMock = mockClient(DynamoDBDocumentClient);
const schedMock = mockClient(SchedulerClient);
const { handler } = await import("../reservas.mjs");
const { calcularDisponibilidad } = await import("../disponibilidad.mjs");

const cancha = { pk: "COMPLEJO#c1", sk: "CANCHA#k1", complejoId: "c1", canchaId: "k1", nombre: "Cancha 1", complejoNombre: "La Bombonera", ciudad: "Trujillo", deporte: "futbol-7", precio: 80, horaApertura: 8, horaCierre: 23, aprobada: true, activa: true };
const manana = new Date(Date.now() + 86400000 - 5 * 3600000).toISOString().slice(0, 10);

const evento = (routeKey, body, pathParameters) => ({
  routeKey, headers: { "x-origin-verify": "s" }, body: body ? JSON.stringify(body) : undefined, pathParameters,
  requestContext: { authorizer: { jwt: { claims: { sub: "u1", username: "u1", "cognito:groups": "[cliente]" } } } },
});

beforeEach(() => { ddbMock.reset(); schedMock.reset(); });

test("reservar confirma una transacción y deja los efectos secundarios a Streams", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: { nombre: "Ana" } });
  ddbMock.on(GetCommand, { TableName: "catalogo" }).resolves({ Item: cancha });
  ddbMock.on(TransactWriteCommand).resolves({});
  schedMock.on(CreateScheduleCommand).resolves({});

  const r = await handler(evento("POST /api/reservas", { complejoId: "c1", canchaId: "k1", fecha: manana, hora: 20 }));
  assert.equal(r.statusCode, 200, r.body);
  const tx = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems;
  assert.equal(tx[0].Put.ConditionExpression, "attribute_not_exists(pk)");
  assert.equal(tx[0].Put.Item.pk, `SLOT#k1#${manana}`);
  assert.equal(tx[1].Put.Item.estado, "CONFIRMADA");
  assert.equal(schedMock.calls().length, 0, "Streams programa el recordatorio tras confirmar la reserva");
});

test("si otro cliente tomó el horario, responde 409", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: {} });
  ddbMock.on(GetCommand, { TableName: "catalogo" }).resolves({ Item: cancha });
  const err = new Error("cancelada"); err.name = "TransactionCanceledException";
  ddbMock.on(TransactWriteCommand).rejects(err);
  const r = await handler(evento("POST /api/reservas", { complejoId: "c1", canchaId: "k1", fecha: manana, hora: 20 }));
  assert.equal(r.statusCode, 409);
});

test("un cliente bloqueado por inasistencias no puede reservar", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: { bloqueadoHasta: new Date(Date.now() + 86400000).toISOString() } });
  const r = await handler(evento("POST /api/reservas", { complejoId: "c1", canchaId: "k1", fecha: manana, hora: 20 }));
  assert.equal(r.statusCode, 403);
});

test("no se puede cancelar a menos de 2 horas", async () => {
  const proxima = new Date(Date.now() + 3600000 - 5 * 3600000);
  const fecha = proxima.toISOString().slice(0, 10);
  const hora = proxima.getUTCHours();
  ddbMock.on(GetCommand).resolves({ Item: { id: "r1", clienteId: "u1", estado: "CONFIRMADA", fecha, hora, canchaId: "k1" } });
  const r = await handler(evento("DELETE /api/reservas/{id}", null, { id: "r1" }));
  assert.equal(r.statusCode, 400);
});

test("disponibilidad marca reservadas y cerradas", async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [{ sk: "HORA#20", origen: "WEB" }, { sk: "HORA#21", origen: "CIERRE" }] });
  const horas = await calcularDisponibilidad(cancha, manana);
  assert.equal(horas.length, 15);
  assert.equal(horas.find((h) => h.hora === 20).motivo, "reservada");
  assert.equal(horas.find((h) => h.hora === 21).motivo, "cerrada");
  assert.equal(horas.find((h) => h.hora === 19).libre, true);
});

const reservaConfirmada = {
  id: "r1", clienteId: "u1", estado: "CONFIRMADA",
  complejoId: "c1", canchaId: "k1", fecha: manana, hora: 20,
};

test("reprogramar libera el horario anterior en la transacción", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: reservaConfirmada });
  ddbMock.on(GetCommand, { TableName: "catalogo" }).resolves({ Item: cancha });
  ddbMock.on(TransactWriteCommand).resolves({});
  schedMock.on(DeleteScheduleCommand).resolves({});
  schedMock.on(CreateScheduleCommand).resolves({});

  const r = await handler(evento("PUT /api/reservas/{id}", { fecha: manana, hora: 21 }, { id: "r1" }));
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(JSON.parse(r.body).reserva.hora, 21);

  const [anterior, nuevo, reserva] = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems;
  assert.equal(anterior.Delete.Key.sk, "HORA#20");
  assert.equal(nuevo.Put.Item.sk, "HORA#21");
  assert.equal(nuevo.Put.ConditionExpression, "attribute_not_exists(pk)");
  assert.equal(reserva.Update.ExpressionAttributeValues[":h"], 21);
  assert.equal(schedMock.calls().length, 0);

});

test("reprogramar a un horario ocupado conserva el recordatorio anterior", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: reservaConfirmada });
  ddbMock.on(GetCommand, { TableName: "catalogo" }).resolves({ Item: cancha });
  const conflicto = new Error("El horario ya está ocupado");
  conflicto.name = "TransactionCanceledException";
  ddbMock.on(TransactWriteCommand).rejects(conflicto);

  const r = await handler(evento("PUT /api/reservas/{id}", { fecha: manana, hora: 21 }, { id: "r1" }));
  assert.equal(r.statusCode, 409);
  assert.equal(schedMock.calls().length, 0);
});

test("cancelar libera el horario aunque el recordatorio ya no exista", async () => {
  ddbMock.on(GetCommand).resolves({ Item: reservaConfirmada });
  ddbMock.on(TransactWriteCommand).resolves({});
  const ausente = new Error("El recordatorio ya no existe");
  ausente.name = "ResourceNotFoundException";
  schedMock.on(DeleteScheduleCommand).rejects(ausente);

  const r = await handler(evento("DELETE /api/reservas/{id}", null, { id: "r1" }));
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(JSON.parse(r.body), { ok: true });

  const [horario, reserva] = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems;
  assert.equal(horario.Delete.Key.sk, "HORA#20");
  assert.equal(horario.Delete.ExpressionAttributeValues[":id"], "r1");
  assert.equal(reserva.Update.ExpressionAttributeValues[":c"], "CANCELADA");
  assert.equal(schedMock.calls().length, 0);
});

test("reprogramar al mismo horario no crea una transacción inválida ni cambia el recordatorio", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: reservaConfirmada });
  ddbMock.on(GetCommand, { TableName: "catalogo" }).resolves({ Item: cancha });
  const r = await handler(evento("PUT /api/reservas/{id}", { fecha: manana, hora: 20 }, { id: "r1" }));
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(ddbMock.commandCalls(TransactWriteCommand).length, 0);
  assert.equal(schedMock.calls().length, 0);
});
test("reprogramar verifica que el horario leído no haya cambiado simultáneamente", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: reservaConfirmada });
  ddbMock.on(GetCommand, { TableName: "catalogo" }).resolves({ Item: cancha });
  const conflicto = new Error("Cambio concurrente"); conflicto.name = "TransactionCanceledException";
  ddbMock.on(TransactWriteCommand).rejects(conflicto);
  const r = await handler(evento("PUT /api/reservas/{id}", { fecha: manana, hora: 21 }, { id: "r1" }));
  assert.equal(r.statusCode, 409);
  const update = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems[2].Update;
  assert.match(update.ConditionExpression, /fecha = :anteriorFecha AND hora = :anteriorHora/);
  assert.equal(update.ExpressionAttributeValues[":anteriorHora"], 20);
  assert.equal(schedMock.calls().length, 0);
});

test("reservar comprueba el bloqueo dentro de la misma transacción", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: {} });
  ddbMock.on(GetCommand, { TableName: "catalogo" }).resolves({ Item: cancha });
  ddbMock.on(TransactWriteCommand).resolves({});
  const r = await handler(evento("POST /api/reservas", { complejoId: "c1", canchaId: "k1", fecha: manana, hora: 20 }));
  assert.equal(r.statusCode, 200, r.body);
  const check=ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems.find((item) => item.ConditionCheck).ConditionCheck;
  assert.match(check.ConditionExpression, /bloqueadoHasta <= :ahora/);
  assert.equal(check.Key.pk, "USER#u1");
});

test("la transacción impide reservar si la cancha cambia de estado, precio u horario", async () => {
  ddbMock.on(GetCommand, { TableName: "reservas" }).resolves({ Item: {} });
  ddbMock.on(GetCommand, { TableName: "catalogo" }).resolves({ Item: cancha });
  const conflicto = new Error("La cancha cambió"); conflicto.name="TransactionCanceledException";
  ddbMock.on(TransactWriteCommand).rejects(conflicto);
  const r=await handler(evento("POST /api/reservas",{complejoId:"c1",canchaId:"k1",fecha:manana,hora:20}));
  assert.equal(r.statusCode,409);
  const tx=ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems;
  const check=tx.find((item)=>item.ConditionCheck?.TableName==="catalogo").ConditionCheck;
  assert.match(check.ConditionExpression,/activa = :si/);
  assert.match(check.ConditionExpression,/horaCierre > :hora/);
  assert.equal(check.ExpressionAttributeValues[":precio"],80);
});
