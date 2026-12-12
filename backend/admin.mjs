// Lambda "Administración" [solo admin]: aprueba complejos, gestiona usuarios, reportes y auditoría.
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import {
  CognitoIdentityProviderClient, AdminAddUserToGroupCommand, ListUsersCommand,
  AdminDisableUserCommand, AdminEnableUserCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { ddb, TABLA_CATALOGO, TABLA_RESERVAS, crearHandler, ErrorHttp, requerido, claves, itemAuditoria } from "./lib/comun.mjs";
import { obtenerComplejo } from "./lib/catalogo.mjs";
import { resumen } from "./lib/reportes.mjs";

const cognito = new CognitoIdentityProviderClient({});
const POOL = process.env.USER_POOL_ID;
const ADMIN = ["admin"];

async function queryTodo(params) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const r = await ddb.send(new QueryCommand({ ...params, ExclusiveStartKey }));
    items.push(...(r.Items || []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

const auditar = (usuario, accion, detalle) =>
  ddb.send(new PutCommand({ TableName: TABLA_RESERVAS, Item: itemAuditoria(usuario.sub, accion, detalle) }));

export const handler = crearHandler({
  "GET /api/admin/solicitudes": {
    grupos: ADMIN,
    fn: async ({ q }) => {
      const estado = ["PENDIENTE", "APROBADO", "RECHAZADO"].includes(q.estado) ? q.estado : "PENDIENTE";
      const items = await queryTodo({
        TableName: TABLA_CATALOGO, IndexName: "gsi3",
        KeyConditionExpression: "gsi3pk = :e", ExpressionAttributeValues: { ":e": `ESTADO#${estado}` },
      });
      return {
        solicitudes: items.map((c) => ({
          complejoId: c.complejoId, nombre: c.nombre, ciudad: c.ciudad, direccion: c.direccion,
          telefono: c.telefono, estado: c.estado, creadoEn: c.creadoEn, ownerUsername: c.ownerUsername,
        })),
      };
    },
  },

  // accion = aprobar | rechazar
  "POST /api/admin/solicitudes/{complejoId}/{accion}": {
    grupos: ADMIN,
    fn: async ({ usuario, p, body }) => {
      const c = await obtenerComplejo(p.complejoId);
      if (c.estado !== "PENDIENTE" && !(p.accion === "aprobar" && c.estado === "APROBADO")) throw new ErrorHttp(400, "La solicitud ya fue revisada");
      if (p.accion === "aprobar") {
        if (c.estado === "PENDIENTE") await ddb.send(new UpdateCommand({
          TableName: TABLA_CATALOGO, Key: claves.complejo(c.complejoId),
          UpdateExpression: "SET estado = :a, gsi3pk = :g, aprobadoEn = :t",
          ConditionExpression: "estado = :p",
          ExpressionAttributeValues: { ":a": "APROBADO", ":g": "ESTADO#APROBADO", ":t": new Date().toISOString(), ":p": "PENDIENTE" },
        }));
        // La ciudad aparece en el buscador
        await ddb.send(new PutCommand({ TableName: TABLA_CATALOGO, Item: { pk: "CIUDAD", sk: c.ciudadSlug, slug: c.ciudadSlug, nombre: c.ciudad } }));
        // El solicitante pasa al grupo "dueno" (lo verá al volver a iniciar sesión)
        await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: POOL, Username: c.ownerUsername, GroupName: "dueno" }));
        await auditar(usuario, c.estado === "PENDIENTE" ? "COMPLEJO_APROBADO" : "COMPLEJO_APROBACION_RECONCILIADA", { complejoId: c.complejoId });
        return { estado: "APROBADO" };
      }
      if (p.accion === "rechazar") {
        const motivo = String(body.motivo || "Datos incompletos").slice(0, 200);
        await ddb.send(new UpdateCommand({
          TableName: TABLA_CATALOGO, Key: claves.complejo(c.complejoId),
          UpdateExpression: "SET estado = :r, gsi3pk = :g, motivoRechazo = :m",
          ConditionExpression: "estado = :p",
          ExpressionAttributeValues: { ":r": "RECHAZADO", ":g": "ESTADO#RECHAZADO", ":m": motivo, ":p": "PENDIENTE" },
        }));
        await auditar(usuario, "COMPLEJO_RECHAZADO", { complejoId: c.complejoId, motivo });
        return { estado: "RECHAZADO" };
      }
      throw new ErrorHttp(400, "Acción inválida");
    },
  },

  "GET /api/admin/usuarios": {
    grupos: ADMIN,
    fn: async ({ q }) => {
      const email = String(q.email || "").replace(/"/g, "").trim();
      const r = await cognito.send(new ListUsersCommand({
        UserPoolId: POOL, Limit: 30, ...(email ? { Filter: `email ^= "${email}"` } : {}),
      }));
      return {
        usuarios: (r.Users || []).map((u) => ({
          username: u.Username,
          email: u.Attributes?.find((a) => a.Name === "email")?.Value,
          nombre: u.Attributes?.find((a) => a.Name === "name")?.Value || "",
          habilitado: u.Enabled,
          estado: u.UserStatus,
        })),
      };
    },
  },

  // accion = bloquear | desbloquear
  "POST /api/admin/usuarios/{username}/{accion}": {
    grupos: ADMIN,
    fn: async ({ usuario, p }) => {
      if (p.username === usuario.username) throw new ErrorHttp(400, "No puedes bloquear tu propia cuenta");
      if (p.accion === "bloquear") await cognito.send(new AdminDisableUserCommand({ UserPoolId: POOL, Username: p.username }));
      else if (p.accion === "desbloquear") await cognito.send(new AdminEnableUserCommand({ UserPoolId: POOL, Username: p.username }));
      else throw new ErrorHttp(400, "Acción inválida");
      await auditar(usuario, p.accion === "bloquear" ? "USUARIO_BLOQUEADO" : "USUARIO_DESBLOQUEADO", { username: p.username });
      return { ok: true };
    },
  },

  "GET /api/admin/reportes": {
    grupos: ADMIN,
    fn: async ({ q }) => {
      const mes = requerido(q.mes, "el mes");
      if (!/^\d{4}-\d{2}$/.test(mes)) throw new ErrorHttp(400, "Mes inválido (AAAA-MM)");
      const reservas = await queryTodo({
        TableName: TABLA_RESERVAS, IndexName: "gsi3",
        KeyConditionExpression: "gsi3pk = :m", ExpressionAttributeValues: { ":m": `MES#${mes}` },
      });
      const porCiudad = {};
      for (const r of reservas) porCiudad[r.ciudad] = (porCiudad[r.ciudad] || 0) + 1;
      const aprobados = await queryTodo({
        TableName: TABLA_CATALOGO, IndexName: "gsi3",
        KeyConditionExpression: "gsi3pk = :e", ExpressionAttributeValues: { ":e": "ESTADO#APROBADO" },
      });
      const { porCancha, ...totales } = resumen(reservas);
      return { mes, ...totales, porCiudad, complejosAprobados: aprobados.length };
    },
  },

  "GET /api/admin/auditoria": {
    grupos: ADMIN,
    fn: async ({ q }) => {
      const mes = requerido(q.mes, "el mes");
      const r = await ddb.send(new QueryCommand({
        TableName: TABLA_RESERVAS,
        KeyConditionExpression: "pk = :p",
        ExpressionAttributeValues: { ":p": `AUDIT#${mes}` },
        ScanIndexForward: false,
        Limit: 200,
      }));
      return { registros: (r.Items || []).map(({ pk, sk, ...x }) => ({ fecha: sk.split("#")[0], ...x })) };
    },
  },
});
