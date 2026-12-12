// Código compartido por todas las Lambdas de la API.
import { metrica } from "./metricas.mjs";
import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

export const TABLA_CATALOGO = process.env.TABLA_CATALOGO;
export const TABLA_RESERVAS = process.env.TABLA_RESERVAS;

export const DEPORTES = ["futbol-5", "futbol-7", "voley", "basquet", "tenis"];
export const HORAS_ANTES_RECORDATORIO = 2; // recordatorio y límite de cancelación
export const INASISTENCIAS_PARA_BLOQUEO = 2;
export const DIAS_VENTANA_INASISTENCIAS = 30;
export const DIAS_BLOQUEO = 15;

// ---------------------------------------------------------------- errores y respuestas
export class ErrorHttp extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

export function respuesta(status, cuerpo) {
  return {
    statusCode: status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
    body: JSON.stringify(cuerpo),
  };
}

// ---------------------------------------------------------------- usuario y grupos
// El autorizador JWT de API Gateway ya validó la firma del token de Cognito.
// Aquí solo leemos sus claims. "cognito:groups" llega como "[cliente dueno]" o "cliente".
export function leerGrupos(valor) {
  if (!valor) return [];
  if (Array.isArray(valor)) return valor;
  return String(valor).replaceAll('"', "").replace(/[[\]]/g, "").split(/[\s,]+/).filter(Boolean);
}

export function usuarioDelEvento(event) {
  const claims = event?.requestContext?.authorizer?.jwt?.claims;
  if (!claims || !claims.sub) return null;
  return {
    sub: claims.sub,
    username: claims.username || claims["cognito:username"] || claims.sub,
    grupos: leerGrupos(claims["cognito:groups"]),
  };
}

// CloudFront agrega una cabecera secreta. Si no está, la petición se saltó CloudFront y el WAF.
export function verificarOrigen(event) {
  const secreto = process.env.ORIGIN_SECRET;
  if (!secreto) return;
  const recibido = event?.headers?.["x-origin-verify"];
  if (recibido !== secreto) throw new ErrorHttp(403, "Acceso solo a través de CloudFront");
}

function leerCuerpo(event) {
  if (!event?.body) return {};
  const texto = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  try {
    const cuerpo = JSON.parse(texto);
    if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) throw new Error("Objeto requerido");
    return cuerpo;
  } catch {
    throw new ErrorHttp(400, "El cuerpo debe ser JSON");
  }
}

/**
 * Crea el handler de una Lambda con varias rutas.
 * rutas: { "GET /api/x": { fn, grupos?: ["dueno"], publica?: true } }
 */
export function crearHandler(rutas) {
  return async (event) => {
    try {
      verificarOrigen(event);
      const ruta = rutas[event.routeKey];
      if (!ruta) throw new ErrorHttp(404, "Ruta no encontrada");
      const usuario = usuarioDelEvento(event);
      if (!ruta.publica && !usuario) throw new ErrorHttp(401, "Inicia sesión");
      if (ruta.grupos && !ruta.grupos.some((g) => usuario?.grupos.includes(g))) {
        throw new ErrorHttp(403, "Tu cuenta no tiene permiso para esta acción");
      }
      const resultado = await ruta.fn({
        event,
        usuario,
        body: leerCuerpo(event),
        q: event.queryStringParameters || {},
        p: event.pathParameters || {},
      });
      return respuesta(200, resultado ?? { ok: true });
    } catch (e) {
      if (e instanceof ErrorHttp) return respuesta(e.status, { error: e.message });
      if (e?.name === "TransactionCanceledException" || e?.name === "ConditionalCheckFailedException") {
        metrica("Conflictos");
        return respuesta(409, { error: "El horario ya no está disponible o el dato cambió. Actualiza e inténtalo otra vez." });
      }
      console.error(e);
      return respuesta(500, { error: "Error interno" });
    }
  };
}

// ---------------------------------------------------------------- validaciones
export function requerido(valor, nombre) {
  if (valor === undefined || valor === null || String(valor).trim() === "") {
    throw new ErrorHttp(400, `Falta ${nombre}`);
  }
  if (typeof valor !== "string") throw new ErrorHttp(400, `${nombre} debe ser texto`);
  return valor.trim();
}

export function validarFecha(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || "") || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`)) ||
      new Date(`${fecha}T00:00:00Z`).toISOString().slice(0, 10) !== fecha) {
    throw new ErrorHttp(400, "Fecha inválida (formato AAAA-MM-DD)");
  }
  return fecha;
}

export function validarHora(hora) {
  if ((typeof hora !== "number" && typeof hora !== "string") || String(hora).trim() === "") {
    throw new ErrorHttp(400, "Hora inválida (0 a 23)");
  }
  const h = Number(hora);
  if (!Number.isInteger(h) || h < 0 || h > 23) throw new ErrorHttp(400, "Hora inválida (0 a 23)");
  return h;
}

export function validarDeporte(deporte) {
  if (!DEPORTES.includes(deporte)) throw new ErrorHttp(400, `Deporte inválido. Usa: ${DEPORTES.join(", ")}`);
  return deporte;
}

export function slug(texto) {
  return String(texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

// ---------------------------------------------------------------- hora de Perú (UTC-5, sin horario de verano)
const DESFASE_MS = 5 * 3600 * 1000;

export function inicioDeSlot(fecha, hora) {
  return new Date(`${fecha}T${String(hora).padStart(2, "0")}:00:00-05:00`);
}

export function fechaHoyLima(ahora = new Date()) {
  return new Date(ahora.getTime() - DESFASE_MS).toISOString().slice(0, 10);
}

// "2026-12-10T18:00:00" en hora de Lima, para EventBridge Scheduler
export function textoLocalLima(fechaUtc) {
  return new Date(fechaUtc.getTime() - DESFASE_MS).toISOString().slice(0, 19);
}

export function horasHasta(fecha, hora, ahora = new Date()) {
  return (inicioDeSlot(fecha, hora).getTime() - ahora.getTime()) / 3600000;
}

// ---------------------------------------------------------------- claves de DynamoDB
export const claves = {
  complejo: (id) => ({ pk: `COMPLEJO#${id}`, sk: "META" }),
  cancha: (complejoId, canchaId) => ({ pk: `COMPLEJO#${complejoId}`, sk: `CANCHA#${canchaId}` }),
  slot: (canchaId, fecha, hora) => ({ pk: `SLOT#${canchaId}#${fecha}`, sk: `HORA#${String(hora).padStart(2, "0")}` }),
  reserva: (id) => ({ pk: `RESERVA#${id}`, sk: "META" }),
  perfil: (sub) => ({ pk: `USER#${sub}`, sk: "PERFIL" }),
  favorito: (sub, canchaId) => ({ pk: `USER#${sub}`, sk: `FAV#${canchaId}` }),
};

// Índices secundarios de la tabla de reservas
export function indicesReserva(r) {
  const cuando = `${r.fecha}T${String(r.hora).padStart(2, "0")}`;
  return {
    gsi1pk: r.clienteId ? `USER#${r.clienteId}` : undefined, // mis reservas
    gsi1sk: r.clienteId ? cuando : undefined,
    gsi2pk: `COMPLEJO#${r.complejoId}`, // calendario y reportes del dueño
    gsi2sk: cuando,
    gsi3pk: `MES#${r.fecha.slice(0, 7)}`, // reportes del administrador
    gsi3sk: cuando,
  };
}

// ---------------------------------------------------------------- auditoría
export function itemAuditoria(actor, accion, detalle = {}) {
  const ahora = new Date().toISOString();
  return {
    pk: `AUDIT#${ahora.slice(0, 7)}`,
    sk: `${ahora}#${randomUUID().slice(0, 8)}`,
    actor,
    accion,
    detalle,
  };
}

export const nuevoId = () => randomUUID();
