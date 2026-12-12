import { metrica } from "./lib/metricas.mjs";
// Lambda "envío de avisos": lee la cola SQS (lotes de hasta 10), envía push por SNS (Firebase)
// y, si el cliente no activó el push, un correo por SES. Los mensajes que fallan se reintentan
// y tras 3 intentos pasan a la DLQ.
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { ddb, TABLA_RESERVAS, claves } from "./lib/comun.mjs";

const sns = new SNSClient({});
const ses = new SESv2Client({});

async function resolverRecordatorio(msg) {
  const r = (await ddb.send(new GetCommand({ TableName: TABLA_RESERVAS, Key: claves.reserva(msg.reservaId), ConsistentRead: true }))).Item;
  if (!r || r.estado !== "CONFIRMADA" || !r.clienteId || r.fecha !== msg.fecha || r.hora !== msg.hora) return null; // se canceló o reprogramó
  return {
    clienteId: r.clienteId,
    titulo: "Tu partido es en 2 horas",
    cuerpo: `${r.canchaNombre} (${r.complejoNombre}) hoy a las ${String(r.hora).padStart(2, "0")}:00.`,
  };
}

export function mensajePush(titulo, cuerpo, enlace) {
  const fcm = { fcmV1Message: { message: { notification: { title: titulo, body: cuerpo }, webpush: { fcm_options: { link: enlace } } } } };
  return JSON.stringify({ default: `${titulo}: ${cuerpo}`, GCM: JSON.stringify(fcm) });
}

async function enviar(aviso) {
  const perfil = (await ddb.send(new GetCommand({ TableName: TABLA_RESERVAS, Key: claves.perfil(aviso.clienteId) }))).Item;
  if (!perfil) return;
  const enlace = `${process.env.URL_APP}/mis-reservas.html`;
  if (perfil.snsEndpointArn) {
    try {
      await sns.send(new PublishCommand({ TargetArn: perfil.snsEndpointArn, MessageStructure: "json", Message: mensajePush(aviso.titulo, aviso.cuerpo, enlace) }));
      return;
    } catch (e) {
      if (e.name !== "EndpointDisabledException") throw e;
      // el navegador revocó el permiso: se quita el endpoint y se usa el correo
      await ddb.send(new UpdateCommand({ TableName: TABLA_RESERVAS, Key: claves.perfil(aviso.clienteId), UpdateExpression: "REMOVE snsEndpointArn" }));
    }
  }
  if (!perfil.email) return;
  await ses.send(new SendEmailCommand({
    FromEmailAddress: process.env.SES_REMITENTE,
    Destination: { ToAddresses: [perfil.email] },
    Content: {
      Simple: {
        Subject: { Data: `Cancha Go: ${aviso.titulo}` },
        Body: { Text: { Data: `Hola ${perfil.nombre || ""},\n\n${aviso.cuerpo}\n\nVer mis reservas: ${enlace}\n\nCancha Go` } },
      },
    },
  }));
}

export const handler = async (event) => {
  const fallidos = [];
  for (const record of event.Records || []) {
    try {
      const msg = JSON.parse(record.body);
      const aviso = msg.tipo === "recordatorio" ? await resolverRecordatorio(msg) : msg;
      if (aviso) { await enviar(aviso); metrica("AvisosProcesados"); }
    } catch (e) {
      console.error("Aviso fallido", record.messageId, e);
      metrica("AvisosFallidos");
      fallidos.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: fallidos };
};
