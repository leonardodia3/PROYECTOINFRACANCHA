// Lambda "evento → aviso": lee DynamoDB Streams de la tabla de reservas y deja un mensaje en SQS.
// El filtro del event source mapping solo deja pasar ítems RESERVA#.
import { unmarshall } from "@aws-sdk/util-dynamodb";
import { SQSClient, SendMessageBatchCommand } from "@aws-sdk/client-sqs";

const sqs = new SQSClient({});

const fechaTexto = (r) => `${r.fecha} a las ${String(r.hora).padStart(2, "0")}:00`;

export function construirAviso(tipoEvento, antes, despues) {
  const r = despues || antes;
  if (!r || !r.clienteId) return null; // reservas presenciales no tienen cuenta que avisar
  const lugar = `${r.canchaNombre} (${r.complejoNombre})`;
  if (tipoEvento === "INSERT" && r.estado === "CONFIRMADA") {
    return { tipo: "confirmacion", titulo: "Reserva confirmada", cuerpo: `${lugar} el ${fechaTexto(r)}. Paga en el complejo.` };
  }
  if (tipoEvento !== "MODIFY" || !antes || !despues) return null;
  if (antes.estado === "CONFIRMADA" && despues.estado === "CANCELADA") {
    return despues.canceladaPor === "complejo"
      ? { tipo: "cancelada_complejo", titulo: "El complejo canceló tu reserva", cuerpo: `${lugar} el ${fechaTexto(despues)}. Motivo: ${despues.motivo || "cierre"}.` }
      : { tipo: "cancelada", titulo: "Reserva cancelada", cuerpo: `Cancelaste ${lugar} el ${fechaTexto(despues)}.` };
  }
  if (antes.estado === "CONFIRMADA" && despues.estado === "NO_SHOW") {
    return { tipo: "inasistencia", titulo: "Registramos una inasistencia", cuerpo: `No llegaste a ${lugar} el ${fechaTexto(despues)}. Con 2 inasistencias en 30 días no podrás reservar por 15 días.` };
  }
  if (antes.fecha !== despues.fecha || antes.hora !== despues.hora) {
    return { tipo: "reprogramada", titulo: "Reserva reprogramada", cuerpo: `${lugar}: nueva fecha ${fechaTexto(despues)}.` };
  }
  return null;
}

export const handler = async (event) => {
  const mensajes = [];
  for (const rec of event.Records || []) {
    const antes = rec.dynamodb?.OldImage ? unmarshall(rec.dynamodb.OldImage) : null;
    const despues = rec.dynamodb?.NewImage ? unmarshall(rec.dynamodb.NewImage) : null;
    const aviso = construirAviso(rec.eventName, antes, despues);
    if (aviso) mensajes.push({ ...aviso, reservaId: (despues || antes).id, clienteId: (despues || antes).clienteId });
  }
  for (let i = 0; i < mensajes.length; i += 10) {
    const lote = mensajes.slice(i, i + 10);
    const r = await sqs.send(new SendMessageBatchCommand({
      QueueUrl: process.env.COLA_AVISOS_URL,
      Entries: lote.map((m, j) => ({ Id: String(j), MessageBody: JSON.stringify(m) })),
    }));
    if (r.Failed?.length) throw new Error(`No se pudieron encolar ${r.Failed.length} avisos`); // Streams reintenta
  }
  return { encolados: mensajes.length };
};
