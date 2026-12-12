// Lambda "Panel del dueño" [sus complejos].
// También recibe la solicitud de un cliente para registrar su complejo (POST /api/solicitudes).
// Cada escritura lleva la condición ownerId = usuario del token: un dueño no puede tocar complejos ajenos.
import { GetCommand, PutCommand, QueryCommand, UpdateCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  ddb, TABLA_CATALOGO, TABLA_RESERVAS, crearHandler, ErrorHttp, requerido, validarFecha, validarHora, validarDeporte,
  claves, indicesReserva, itemAuditoria, nuevoId, horasHasta, slug,
  INASISTENCIAS_PARA_BLOQUEO, DIAS_VENTANA_INASISTENCIAS, DIAS_BLOQUEO,
} from "./lib/comun.mjs";
import { obtenerComplejo, obtenerCancha, horasDeAtencion, vistaCancha } from "./lib/catalogo.mjs";
import { resumen } from "./lib/reportes.mjs";

export const crearClienteFotos = (opciones = {}) => new S3Client({ ...opciones, requestChecksumCalculation: "WHEN_REQUIRED" });
const s3 = crearClienteFotos();
export const firmarFoto = (bucket, key, tipo, cliente = s3) => getSignedUrl(cliente,
  new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: tipo }),
  { expiresIn: 300, signableHeaders: new Set(["content-type"]) });
const DUENO = ["dueno"];

async function complejoPropio(complejoId, usuario) {
  const c = await obtenerComplejo(complejoId);
  if (c.ownerId !== usuario.sub) throw new ErrorHttp(403, "Este complejo no es tuyo");
  if (c.estado !== "APROBADO") throw new ErrorHttp(400, "El complejo todavía no está aprobado");
  return c;
}

async function reservaDeMiComplejo(id, usuario) {
  const r = await ddb.send(new GetCommand({ TableName: TABLA_RESERVAS, Key: claves.reserva(id) }));
  if (!r.Item) throw new ErrorHttp(404, "Reserva no encontrada");
  await complejoPropio(r.Item.complejoId, usuario);
  return r.Item;
}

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

function datosCancha(body) {
  const horaApertura = validarHora(body.horaApertura);
  const horaCierre = Number(body.horaCierre);
  if (!Number.isInteger(horaCierre) || horaCierre <= horaApertura || horaCierre > 24) {
    throw new ErrorHttp(400, "La hora de cierre debe ser mayor que la de apertura (máximo 24)");
  }
  const precio = Number(body.precio);
  if (!Number.isFinite(precio) || !(precio > 0)) throw new ErrorHttp(400, "Precio inválido");
  return { nombre: requerido(body.nombre, "el nombre").slice(0, 60), deporte: validarDeporte(body.deporte), precio, horaApertura, horaCierre };
}

export const handler = crearHandler({
  // ---------------------------------------------------------------- solicitud (cualquier cliente)
  "POST /api/solicitudes": {
    grupos: ["cliente"],
    fn: async ({ usuario, body }) => {
      const id = nuevoId();
      const ciudad = requerido(body.ciudad, "la ciudad").slice(0, 60);
      const ahora = new Date().toISOString();
      const item = {
        ...claves.complejo(id),
        complejoId: id,
        nombre: requerido(body.nombre, "el nombre del complejo").slice(0, 80),
        ciudad,
        ciudadSlug: slug(ciudad),
        direccion: requerido(body.direccion, "la dirección").slice(0, 120),
        telefono: requerido(body.telefono, "el teléfono").slice(0, 20),
        ownerId: usuario.sub,
        ownerUsername: usuario.username,
        estado: "PENDIENTE",
        creadoEn: ahora,
        gsi2pk: `OWNER#${usuario.sub}`,
        gsi2sk: `COMPLEJO#${id}`,
        gsi3pk: "ESTADO#PENDIENTE",
        gsi3sk: ahora,
      };
      await ddb.send(new PutCommand({ TableName: TABLA_CATALOGO, Item: item }));
      return { complejoId: id, estado: "PENDIENTE" };
    },
  },

  "GET /api/solicitudes": {
    grupos: ["cliente"],
    fn: async ({ usuario }) => {
      const items = await queryTodo({
        TableName: TABLA_CATALOGO, IndexName: "gsi2",
        KeyConditionExpression: "gsi2pk = :o", ExpressionAttributeValues: { ":o": `OWNER#${usuario.sub}` },
      });
      return { solicitudes: items.map((c) => ({ complejoId: c.complejoId, nombre: c.nombre, ciudad: c.ciudad, estado: c.estado, motivo: c.motivoRechazo || null })) };
    },
  },

  // ---------------------------------------------------------------- complejos y canchas
  "GET /api/dueno/complejos": {
    grupos: DUENO,
    fn: async ({ usuario }) => {
      const complejos = (await queryTodo({
        TableName: TABLA_CATALOGO, IndexName: "gsi2",
        KeyConditionExpression: "gsi2pk = :o", ExpressionAttributeValues: { ":o": `OWNER#${usuario.sub}` },
      })).filter((c) => c.estado === "APROBADO");
      for (const c of complejos) {
        const canchas = await queryTodo({
          TableName: TABLA_CATALOGO,
          KeyConditionExpression: "pk = :pk AND begins_with(sk, :c)",
          ExpressionAttributeValues: { ":pk": `COMPLEJO#${c.complejoId}`, ":c": "CANCHA#" },
        });
        c.canchas = canchas.map(vistaCancha);
      }
      return { complejos: complejos.map(({ complejoId, nombre, ciudad, direccion, telefono, canchas }) => ({ complejoId, nombre, ciudad, direccion, telefono, canchas })) };
    },
  },

  "PUT /api/dueno/complejos/{complejoId}": {
    grupos: DUENO,
    fn: async ({ usuario, p, body }) => {
      await ddb.send(new UpdateCommand({
        TableName: TABLA_CATALOGO,
        Key: claves.complejo(p.complejoId),
        UpdateExpression: "SET direccion = :d, telefono = :t",
        ConditionExpression: "ownerId = :o",
        ExpressionAttributeValues: { ":d": requerido(body.direccion, "la dirección"), ":t": requerido(body.telefono, "el teléfono"), ":o": usuario.sub },
      }));
      return { ok: true };
    },
  },

  "POST /api/dueno/complejos/{complejoId}/canchas": {
    grupos: DUENO,
    fn: async ({ usuario, p, body }) => {
      const complejo = await complejoPropio(p.complejoId, usuario);
      const d = datosCancha(body);
      const canchaId = nuevoId();
      const cancha = {
        ...claves.cancha(complejo.complejoId, canchaId),
        complejoId: complejo.complejoId,
        canchaId,
        ...d,
        complejoNombre: complejo.nombre,
        ciudad: complejo.ciudad,
        direccion: complejo.direccion,
        ownerId: usuario.sub,
        aprobada: true,
        activa: true,
        fotos: [],
        gsi1pk: `CIUDAD#${complejo.ciudadSlug}#DEPORTE#${d.deporte}`,
        gsi1sk: `CANCHA#${canchaId}`,
      };
      await ddb.send(new TransactWriteCommand({
        TransactItems: [
          {
            ConditionCheck: {
              TableName: TABLA_CATALOGO, Key: claves.complejo(complejo.complejoId),
              ConditionExpression: "ownerId = :o AND estado = :a", ExpressionAttributeValues: { ":o": usuario.sub, ":a": "APROBADO" },
            },
          },
          { Put: { TableName: TABLA_CATALOGO, Item: cancha, ConditionExpression: "attribute_not_exists(pk)" } },
        ],
      }));
      return { cancha: vistaCancha(cancha) };
    },
  },

  "PUT /api/dueno/complejos/{complejoId}/canchas/{canchaId}": {
    grupos: DUENO,
    fn: async ({ usuario, p, body }) => {
      const complejo = await complejoPropio(p.complejoId, usuario);
      const d = datosCancha(body);
      const fotos = Array.isArray(body.fotos) ? body.fotos.map((f) => String(f).replace(/^\//, "")) : [];
      if (fotos.some((f) => !f.startsWith(`fotos/${p.canchaId}/`))) throw new ErrorHttp(400, "Foto inválida");
      await ddb.send(new UpdateCommand({
        TableName: TABLA_CATALOGO,
        Key: claves.cancha(p.complejoId, p.canchaId),
        UpdateExpression: "SET nombre = :n, deporte = :d, precio = :p, horaApertura = :a, horaCierre = :c, activa = :act, fotos = :f, gsi1pk = :g",
        ConditionExpression: "ownerId = :o",
        ExpressionAttributeValues: {
          ":n": d.nombre, ":d": d.deporte, ":p": d.precio, ":a": d.horaApertura, ":c": d.horaCierre,
          ":act": body.activa !== false, ":f": fotos.slice(0, 8), ":g": `CIUDAD#${complejo.ciudadSlug}#DEPORTE#${d.deporte}`, ":o": usuario.sub,
        },
      }));
      return { ok: true };
    },
  },

  // URL prefirmada de 5 minutos: el navegador sube la foto directo a S3
  "POST /api/dueno/fotos": {
    grupos: DUENO,
    fn: async ({ usuario, body }) => {
      await complejoPropio(requerido(body.complejoId, "el complejo"), usuario);
      const cancha = await obtenerCancha(body.complejoId, requerido(body.canchaId, "la cancha"));
      const tipos = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
      const ext = tipos[body.tipo];
      if (!ext) throw new ErrorHttp(400, "Solo se aceptan imágenes JPG, PNG o WEBP");
      const key = `fotos/${cancha.canchaId}/${nuevoId()}.${ext}`;
      const url = await firmarFoto(process.env.BUCKET_FOTOS, key, body.tipo);
      return { url, key, ruta: `/${key}` };
    },
  },

  // ---------------------------------------------------------------- reservas del complejo
  "GET /api/dueno/reservas": {
    grupos: DUENO,
    fn: async ({ usuario, q }) => {
      await complejoPropio(requerido(q.complejoId, "el complejo"), usuario);
      const fecha = validarFecha(q.fecha);
      const items = await queryTodo({
        TableName: TABLA_RESERVAS, IndexName: "gsi2",
        KeyConditionExpression: "gsi2pk = :c AND begins_with(gsi2sk, :f)",
        ExpressionAttributeValues: { ":c": `COMPLEJO#${q.complejoId}`, ":f": fecha },
      });
      return {
        reservas: items.map((r) => ({
          id: r.id, canchaId: r.canchaId, canchaNombre: r.canchaNombre, fecha: r.fecha, hora: r.hora, estado: r.estado,
          origen: r.origen, clienteNombre: r.clienteNombre, telefono: r.telefono || null, precio: r.precio,
        })),
      };
    },
  },

  // Reserva hecha por teléfono o en el local: bloquea el horario igual que una reserva web
  "POST /api/dueno/reservas": {
    grupos: DUENO,
    fn: async ({ usuario, body }) => {
      const complejo = await complejoPropio(requerido(body.complejoId, "el complejo"), usuario);
      const cancha = await obtenerCancha(complejo.complejoId, requerido(body.canchaId, "la cancha"));
      const fecha = validarFecha(body.fecha);
      const hora = validarHora(body.hora);
      if (!horasDeAtencion(cancha).includes(hora)) throw new ErrorHttp(400, "La cancha no atiende a esa hora");
      if (horasHasta(fecha, hora) <= 0) throw new ErrorHttp(400, "Ese horario ya pasó");
      const reserva = {
        id: nuevoId(), complejoId: complejo.complejoId, complejoNombre: complejo.nombre, canchaId: cancha.canchaId,
        canchaNombre: cancha.nombre, ciudad: complejo.ciudad, deporte: cancha.deporte, fecha, hora, precio: cancha.precio,
        estado: "CONFIRMADA", origen: "PRESENCIAL", clienteNombre: requerido(body.clienteNombre, "el nombre del cliente").slice(0, 80),
        telefono: String(body.telefono || "").slice(0, 20), creadaEn: new Date().toISOString(),
      };
      await ddb.send(new TransactWriteCommand({
        TransactItems: [
          {
            ConditionCheck: {
              TableName: TABLA_CATALOGO, Key: claves.complejo(complejo.complejoId),
              ConditionExpression: "ownerId = :o", ExpressionAttributeValues: { ":o": usuario.sub },
            },
          },
          {
            Put: {
              TableName: TABLA_RESERVAS,
              Item: { ...claves.slot(cancha.canchaId, fecha, hora), reservaId: reserva.id, origen: "PRESENCIAL" },
              ConditionExpression: "attribute_not_exists(pk)",
            },
          },
          { Put: { TableName: TABLA_RESERVAS, Item: { ...claves.reserva(reserva.id), ...reserva, ...indicesReserva(reserva) } } },
          { Put: { TableName: TABLA_RESERVAS, Item: itemAuditoria(usuario.sub, "RESERVA_PRESENCIAL", { reservaId: reserva.id }) } },
        ],
      }));
      return { reserva };
    },
  },

  "POST /api/dueno/reservas/{id}/no-show": {
    grupos: DUENO,
    fn: async ({ usuario, p }) => {
      const r = await reservaDeMiComplejo(p.id, usuario);
      if (r.estado !== "CONFIRMADA") throw new ErrorHttp(400, "La reserva no está confirmada");
      if (horasHasta(r.fecha, r.hora) > 0) throw new ErrorHttp(400, "Solo se marca la inasistencia después de la hora de inicio");
      const cambios = [{ Update: {
        TableName: TABLA_RESERVAS, Key: claves.reserva(r.id),
        UpdateExpression: "SET estado = :n",
        ConditionExpression: "estado = :c AND fecha = :fecha AND hora = :hora",
        ExpressionAttributeValues: { ":n": "NO_SHOW", ":c": "CONFIRMADA", ":fecha": r.fecha, ":hora": r.hora },
      } }];
      let bloqueadoHasta = null;
      if (r.clienteId) {
        const perfil = (await ddb.send(new GetCommand({ TableName: TABLA_RESERVAS, Key: claves.perfil(r.clienteId), ConsistentRead: true }))).Item || {};
        const limite = Date.now() - DIAS_VENTANA_INASISTENCIAS * 86400000;
        const inasistencias = [...(perfil.inasistencias || []).filter((t) => Date.parse(t) >= limite), new Date().toISOString()];
        if (inasistencias.length >= INASISTENCIAS_PARA_BLOQUEO) {
          bloqueadoHasta = new Date(Date.now() + DIAS_BLOQUEO * 86400000).toISOString();
        }
        cambios.push({ Update: {
          TableName: TABLA_RESERVAS, Key: claves.perfil(r.clienteId),
          UpdateExpression: bloqueadoHasta ? "SET inasistencias = :i, bloqueadoHasta = :b" : "SET inasistencias = :i",
          ConditionExpression: perfil.inasistencias === undefined ? "attribute_not_exists(inasistencias)" : "inasistencias = :previas",
          ExpressionAttributeValues: {
            ":i": inasistencias,
            ...(bloqueadoHasta ? { ":b": bloqueadoHasta } : {}),
            ...(perfil.inasistencias === undefined ? {} : { ":previas": perfil.inasistencias }),
          },
        } });
      }
      cambios.push({ Put: { TableName: TABLA_RESERVAS, Item: itemAuditoria(usuario.sub, "NO_SHOW", { reservaId: r.id, bloqueadoHasta }) } });
      await ddb.send(new TransactWriteCommand({ TransactItems: cambios }));
      return { ok: true, bloqueadoHasta };
    },
  },

  // Cierre de una cancha por un día: cancela las reservas (el cliente recibe aviso) y bloquea los horarios libres
  "POST /api/dueno/complejos/{complejoId}/canchas/{canchaId}/cierre": {
    grupos: DUENO,
    fn: async ({ usuario, p, body }) => {
      await complejoPropio(p.complejoId, usuario);
      const cancha = await obtenerCancha(p.complejoId, p.canchaId);
      const fecha = validarFecha(body.fecha);
      const motivo = String(body.motivo || "Cierre del complejo").slice(0, 120);
      const slots = await queryTodo({
        TableName: TABLA_RESERVAS, KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: { ":pk": `SLOT#${cancha.canchaId}#${fecha}` },
      });
      const porHora = new Map(slots.map((s) => [Number(s.sk.slice(5)), s]));
      let canceladas = 0;
      for (const hora of horasDeAtencion(cancha)) {
        if (horasHasta(fecha, hora) <= 0) continue;
        const slot = porHora.get(hora);
        const nuevoSlot = { ...claves.slot(cancha.canchaId, fecha, hora), origen: "CIERRE", motivo };
        if (slot?.origen === "CIERRE") continue;
        if (slot?.reservaId) {
          await ddb.send(new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: TABLA_RESERVAS, Key: claves.reserva(slot.reservaId),
                  UpdateExpression: "SET estado = :x, canceladaPor = :q, motivo = :m, canceladaEn = :t",
                  ConditionExpression: "estado = :c",
                  ExpressionAttributeValues: { ":x": "CANCELADA", ":q": "complejo", ":m": motivo, ":t": new Date().toISOString(), ":c": "CONFIRMADA" },
                },
              },
              {
                Put: {
                  TableName: TABLA_RESERVAS, Item: nuevoSlot,
                  ConditionExpression: "reservaId = :id", ExpressionAttributeValues: { ":id": slot.reservaId },
                },
              },
            ],
          }));
          canceladas++;
        } else {
          await ddb.send(new PutCommand({ TableName: TABLA_RESERVAS, Item: nuevoSlot, ConditionExpression: "attribute_not_exists(pk)" }));
        }
      }
      await ddb.send(new PutCommand({ TableName: TABLA_RESERVAS, Item: itemAuditoria(usuario.sub, "CIERRE_CANCHA", { canchaId: cancha.canchaId, fecha, canceladas }) }));
      return { canceladas };
    },
  },

  "GET /api/dueno/reportes": {
    grupos: DUENO,
    fn: async ({ usuario, q }) => {
      await complejoPropio(requerido(q.complejoId, "el complejo"), usuario);
      const mes = requerido(q.mes, "el mes");
      if (!/^\d{4}-\d{2}$/.test(mes)) throw new ErrorHttp(400, "Mes inválido (AAAA-MM)");
      const items = await queryTodo({
        TableName: TABLA_RESERVAS, IndexName: "gsi2",
        KeyConditionExpression: "gsi2pk = :c AND begins_with(gsi2sk, :m)",
        ExpressionAttributeValues: { ":c": `COMPLEJO#${q.complejoId}`, ":m": mes },
      });
      return { mes, ...resumen(items) };
    },
  },
});
