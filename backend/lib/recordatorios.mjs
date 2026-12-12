// Streams confirma o reintenta los efectos secundarios después de la transacción.
import { SchedulerClient, CreateScheduleCommand, DeleteScheduleCommand } from "@aws-sdk/client-scheduler";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLA_RESERVAS, claves, inicioDeSlot, textoLocalLima, HORAS_ANTES_RECORDATORIO } from "./comun.mjs";
const scheduler = new SchedulerClient({});
const nombre = (r) => `rec-${r.id}-${r.fecha.replaceAll("-", "")}-${r.hora}`;
const datosHorario = (r) => ({ reservaId: r.id, fecha: r.fecha, hora: r.hora });
export async function sincronizarRecordatorio(antes, despues) {
  if (!despues?.clienteId) return;
  const actual = (await ddb.send(new GetCommand({ TableName: TABLA_RESERVAS, Key: claves.reserva(despues.id), ConsistentRead: true }))).Item;
  if (!actual) return;
  if (antes?.estado === "CONFIRMADA" && (actual.estado !== "CONFIRMADA" || nombre(antes) !== nombre(actual))) {
    try {
      await scheduler.send(new DeleteScheduleCommand({ Name: nombre(antes), GroupName: process.env.GRUPO_RECORDATORIOS }));
    } catch (error) {
      if (error.name !== "ResourceNotFoundException") throw error;
    }
  }
  if (actual.estado !== "CONFIRMADA") return;
  const momento = new Date(inicioDeSlot(actual.fecha, actual.hora).getTime() - HORAS_ANTES_RECORDATORIO * 3600000);
  if (momento.getTime() < Date.now() + 60000) return;
  try {
    await scheduler.send(new CreateScheduleCommand({
      KmsKeyArn: process.env.KMS_SCHEDULER_ARN,
      Name: nombre(actual), GroupName: process.env.GRUPO_RECORDATORIOS,
      ScheduleExpression: `at(${textoLocalLima(momento)})`, ScheduleExpressionTimezone: "America/Lima",
      FlexibleTimeWindow: { Mode: "OFF" }, ActionAfterCompletion: "DELETE",
      Target: {
        Arn: process.env.COLA_AVISOS_ARN, RoleArn: process.env.ROL_SCHEDULER_ARN,
        DeadLetterConfig: { Arn: process.env.SCHEDULER_DLQ_ARN },
        RetryPolicy: { MaximumEventAgeInSeconds: 300, MaximumRetryAttempts: 3 },
        Input: JSON.stringify({ tipo: "recordatorio", ...datosHorario(actual) }),
      },
    }));
  } catch (error) {
    if (error.name !== "ConflictException") throw error; // mismo horario ya programado por un reintento
  }
}
