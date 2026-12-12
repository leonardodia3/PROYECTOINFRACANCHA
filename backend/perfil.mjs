// Lambda "Perfil y favoritos" [el propio]. Todo se guarda en la tabla de reservas (pk = USER#sub).
import { GetCommand, PutCommand, UpdateCommand, QueryCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, CreatePlatformEndpointCommand, DeleteEndpointCommand, SetEndpointAttributesCommand } from "@aws-sdk/client-sns";
import { ddb, TABLA_RESERVAS, crearHandler, ErrorHttp, requerido, claves } from "./lib/comun.mjs";

const sns = new SNSClient({});

async function leerPerfil(sub) {
  const r = await ddb.send(new GetCommand({ TableName: TABLA_RESERVAS, Key: claves.perfil(sub) }));
  return r.Item || { ...claves.perfil(sub), sub, nombre: "", inasistencias: [] };
}

function vistaPerfil(p) {
  return {
    nombre: p.nombre || "",
    email: p.email || "",
    telefono: p.telefono || "",
    pushActivo: Boolean(p.snsEndpointArn),
    inasistencias: (p.inasistencias || []).length,
    bloqueadoHasta: p.bloqueadoHasta || null,
  };
}

export const handler = crearHandler({
  "GET /api/perfil": { fn: async ({ usuario }) => ({ perfil: vistaPerfil(await leerPerfil(usuario.sub)) }) },

  "PUT /api/perfil": {
    fn: async ({ usuario, body }) => {
      const nombre = requerido(body.nombre, "el nombre").slice(0, 80);
      const telefono = String(body.telefono || "").slice(0, 20);
      await ddb.send(new UpdateCommand({
        TableName: TABLA_RESERVAS,
        Key: claves.perfil(usuario.sub),
        UpdateExpression: "SET nombre = :n, telefono = :t, #s = :s",
        ExpressionAttributeNames: { "#s": "sub" },
        ExpressionAttributeValues: { ":n": nombre, ":t": telefono, ":s": usuario.sub },
      }));
      return { ok: true };
    },
  },

  // El navegador entrega su token de Firebase Cloud Messaging; SNS lo registra como endpoint.
  "PUT /api/perfil/push": {
    fn: async ({ usuario, body }) => {
      const app = process.env.SNS_PLATAFORMA_ARN;
      if (!app) throw new ErrorHttp(400, "Las notificaciones push no están configuradas");
      const token = requerido(body.token, "el token");
      const perfil = await leerPerfil(usuario.sub);
      let arn = perfil.snsEndpointArn;
      if (arn) {
        await sns.send(new SetEndpointAttributesCommand({ EndpointArn: arn, Attributes: { Token: token, Enabled: "true" } }));
      } else {
        const r = await sns.send(new CreatePlatformEndpointCommand({ PlatformApplicationArn: app, Token: token, CustomUserData: usuario.sub }));
        arn = r.EndpointArn;
      }
      await ddb.send(new UpdateCommand({
        TableName: TABLA_RESERVAS,
        Key: claves.perfil(usuario.sub),
        UpdateExpression: "SET snsEndpointArn = :a",
        ExpressionAttributeValues: { ":a": arn },
      }));
      return { pushActivo: true };
    },
  },

  "DELETE /api/perfil/push": {
    fn: async ({ usuario }) => {
      const perfil = await leerPerfil(usuario.sub);
      if (perfil.snsEndpointArn) await sns.send(new DeleteEndpointCommand({ EndpointArn: perfil.snsEndpointArn }));
      await ddb.send(new UpdateCommand({ TableName: TABLA_RESERVAS, Key: claves.perfil(usuario.sub), UpdateExpression: "REMOVE snsEndpointArn" }));
      return { pushActivo: false };
    },
  },

  "GET /api/favoritos": {
    fn: async ({ usuario }) => {
      const r = await ddb.send(new QueryCommand({
        TableName: TABLA_RESERVAS,
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :f)",
        ExpressionAttributeValues: { ":pk": `USER#${usuario.sub}`, ":f": "FAV#" },
      }));
      return { favoritos: (r.Items || []).map(({ pk, sk, ...f }) => f) };
    },
  },

  // El cliente envía el resumen de la cancha que está viendo; se guarda como favorito propio.
  "PUT /api/favoritos/{complejoId}/{canchaId}": {
    fn: async ({ usuario, p, body }) => {
      await ddb.send(new PutCommand({
        TableName: TABLA_RESERVAS,
        Item: {
          ...claves.favorito(usuario.sub, p.canchaId),
          complejoId: p.complejoId,
          canchaId: p.canchaId,
          nombre: String(body.nombre || "").slice(0, 80),
          complejoNombre: String(body.complejoNombre || "").slice(0, 80),
          ciudad: String(body.ciudad || "").slice(0, 60),
          guardadoEn: new Date().toISOString(),
        },
      }));
      return { ok: true };
    },
  },

  "DELETE /api/favoritos/{complejoId}/{canchaId}": {
    fn: async ({ usuario, p }) => {
      await ddb.send(new DeleteCommand({ TableName: TABLA_RESERVAS, Key: claves.favorito(usuario.sub, p.canchaId) }));
      return { ok: true };
    },
  },
});
