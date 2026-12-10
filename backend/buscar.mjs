// Lambda "Buscar canchas" [todos]. Rutas públicas: salud, ciudades, búsqueda y detalle.
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLA_CATALOGO, DEPORTES, crearHandler, requerido, slug, validarDeporte } from "./lib/comun.mjs";
import { obtenerCanchaPublica, obtenerComplejo, vistaCancha } from "./lib/catalogo.mjs";

async function buscarPorCiudadYDeporte(ciudadSlug, deporte) {
  const r = await ddb.send(new QueryCommand({
    TableName: TABLA_CATALOGO,
    IndexName: "gsi1",
    KeyConditionExpression: "gsi1pk = :k",
    ExpressionAttributeValues: { ":k": `CIUDAD#${ciudadSlug}#DEPORTE#${deporte}` },
  }));
  return r.Items || [];
}

export const handler = crearHandler({
  // La sonda de us-east-2 llama a esta ruta cada minuto
  "GET /api/health": { publica: true, fn: async () => ({ estado: "ok", hora: new Date().toISOString() }) },

  "GET /api/ciudades": {
    publica: true,
    fn: async () => {
      const r = await ddb.send(new QueryCommand({
        TableName: TABLA_CATALOGO,
        KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: { ":pk": "CIUDAD" },
      }));
      return { ciudades: (r.Items || []).map((i) => ({ slug: i.slug, nombre: i.nombre })), deportes: DEPORTES };
    },
  },

  "GET /api/canchas": {
    publica: true,
    fn: async ({ q }) => {
      const ciudad = slug(requerido(q.ciudad, "la ciudad"));
      const deportes = q.deporte ? [validarDeporte(q.deporte)] : DEPORTES;
      const listas = await Promise.all(deportes.map((d) => buscarPorCiudadYDeporte(ciudad, d)));
      const canchas = listas.flat().filter((c) => c.activa !== false).map(vistaCancha);
      canchas.sort((a, b) => a.precio - b.precio);
      return { canchas };
    },
  },

  "GET /api/canchas/{complejoId}/{canchaId}": {
    publica: true,
    fn: async ({ p }) => {
      const cancha = await obtenerCanchaPublica(p.complejoId, p.canchaId);
      const complejo = await obtenerComplejo(p.complejoId);
      return { cancha: vistaCancha(cancha), complejo: { nombre: complejo.nombre, direccion: complejo.direccion, telefono: complejo.telefono } };
    },
  },
});
