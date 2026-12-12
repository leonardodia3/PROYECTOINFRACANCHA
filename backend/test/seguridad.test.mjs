import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mockClient } from "aws-sdk-client-mock";
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { SchedulerClient, CreateScheduleCommand } from "@aws-sdk/client-scheduler";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
Object.assign(process.env, { TABLA_CATALOGO: "catalogo", TABLA_RESERVAS: "reservas", ORIGIN_SECRET: "s", GRUPO_RECORDATORIOS: "rec", COLA_AVISOS_ARN: "arn:cola", ROL_SCHEDULER_ARN: "arn:rol" });
const db = mockClient(DynamoDBDocumentClient), sch = mockClient(SchedulerClient), ses = mockClient(SESv2Client);
const { handler: dueno } = await import("../dueno.mjs");
const { handler: envio } = await import("../envio-avisos.mjs");
const { sincronizarRecordatorio } = await import("../lib/recordatorios.mjs");
beforeEach(() => { db.reset(); sch.reset(); ses.reset(); });
const event = (grupos = "dueno") => ({ routeKey: "POST /api/dueno/reservas/{id}/no-show", headers: { "x-origin-verify": "s" }, pathParameters: { id: "r1" }, requestContext: { authorizer: { jwt: { claims: { sub: "due1", "cognito:groups": grupos } } } } });
const reserva = { id: "r1", clienteId: "cli1", complejoId: "c1", estado: "CONFIRMADA", fecha: "2020-01-01", hora: 12 };
function prepararNoShow(ownerId = "due1") {
  db.on(GetCommand).resolves({ Item: { inasistencias: [new Date().toISOString()] } });
  db.on(GetCommand, { Key: { pk: "RESERVA#r1", sk: "META" } }).resolves({ Item: reserva });
  db.on(GetCommand, { Key: { pk: "COMPLEJO#c1", sk: "META" } }).resolves({ Item: { ownerId, estado: "APROBADO" } });
}
test("el dueño no puede marcar inasistencia de un complejo ajeno", async () => {
  prepararNoShow("otro");
  assert.equal((await dueno(event())).statusCode, 403);
  assert.equal(db.commandCalls(TransactWriteCommand).length, 0);
});
test("un cliente no puede acceder al panel del dueño", async () => {
  assert.equal((await dueno(event("cliente"))).statusCode, 403);
  assert.equal(db.calls().length, 0);
});
test("la segunda inasistencia y el bloqueo se confirman atómicamente", async () => {
  prepararNoShow(); db.on(TransactWriteCommand).resolves({});
  const result = await dueno(event()); assert.equal(result.statusCode, 200, result.body);
  const tx = db.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems;
  assert.equal(tx.length, 3);
  assert.equal(tx[1].Update.ExpressionAttributeValues[":i"].length, 2);
  assert.match(tx[1].Update.ConditionExpression, /inasistencias = :previas/);
  const dias = (Date.parse(JSON.parse(result.body).bloqueadoHasta) - Date.now()) / 86400000;
  assert.ok(dias > 14.99 && dias <= 15);
});
test("un cambio concurrente de perfil revierte también la inasistencia", async () => {
  prepararNoShow(); const error = new Error("Versión obsoleta"); error.name = "TransactionCanceledException";
  db.on(TransactWriteCommand).rejects(error);
  assert.equal((await dueno(event())).statusCode, 409);
});
test("Streams crea un recordatorio idempotente dos horas antes", async () => {
  const r = { ...reserva, fecha: "2099-01-01", hora: 20 };
  db.on(GetCommand).resolves({ Item: r }); sch.on(CreateScheduleCommand).resolves({});
  await sincronizarRecordatorio(null, r);
  const cmd = sch.commandCalls(CreateScheduleCommand)[0].args[0].input;
  assert.equal(cmd.Name, "rec-r1-20990101-20");
  assert.equal(cmd.ScheduleExpression, "at(2099-01-01T18:00:00)");
  assert.equal(JSON.parse(cmd.Target.Input).hora, 20);
  const conflict = new Error("Ya existe"); conflict.name = "ConflictException";
  sch.on(CreateScheduleCommand).rejects(conflict);
  await assert.doesNotReject(() => sincronizarRecordatorio(null, r));
});
test("un fallo de Scheduler provoca reintento de Streams", async () => {
  const r = { ...reserva, fecha: "2099-01-01", hora: 20 };
  db.on(GetCommand).resolves({ Item: r }); sch.on(CreateScheduleCommand).rejects(new Error("Servicio no disponible"));
  await assert.rejects(() => sincronizarRecordatorio(null, r), /Servicio no disponible/);
});
test("un recordatorio antiguo de una reserva reprogramada no envía correo", async () => {
  db.on(GetCommand).resolves({ Item: { ...reserva, fecha: "2099-01-02", hora: 20 } });
  const result = await envio({ Records: [{ messageId: "m1", body: JSON.stringify({ tipo: "recordatorio", reservaId: "r1", fecha: "2099-01-01", hora: 20 }) }] });
  assert.deepEqual(result.batchItemFailures, []);
  assert.equal(ses.commandCalls(SendEmailCommand).length, 0);
});
