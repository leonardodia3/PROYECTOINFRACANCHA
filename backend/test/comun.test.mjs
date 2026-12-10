import { test } from "node:test";
import assert from "node:assert/strict";

process.env.TABLA_CATALOGO = "catalogo";
process.env.TABLA_RESERVAS = "reservas";
process.env.ORIGIN_SECRET = "secreto";

const { leerGrupos, horasHasta, textoLocalLima, inicioDeSlot, fechaHoyLima, crearHandler, slug, indicesReserva } =
  await import("../lib/comun.mjs");

const evento = (routeKey, grupos, extra = {}) => ({
  routeKey,
  headers: { "x-origin-verify": "secreto" },
  requestContext: grupos ? { authorizer: { jwt: { claims: { sub: "u1", username: "u1", "cognito:groups": grupos } } } } : {},
  ...extra,
});

test("lee los grupos de Cognito en sus distintos formatos", () => {
  assert.deepEqual(leerGrupos("[cliente dueno]"), ["cliente", "dueno"]);
  assert.deepEqual(leerGrupos("admin"), ["admin"]);
  assert.deepEqual(leerGrupos(undefined), []);
});

test("las horas se calculan en hora de Perú (UTC-5)", () => {
  assert.equal(inicioDeSlot("2026-12-11", 20).toISOString(), "2026-12-12T01:00:00.000Z");
  assert.equal(textoLocalLima(new Date("2026-12-12T01:00:00Z")), "2026-12-11T20:00:00");
  assert.equal(fechaHoyLima(new Date("2026-12-12T03:00:00Z")), "2026-12-11");
  assert.equal(horasHasta("2026-12-11", 20, new Date("2026-12-11T23:00:00Z")), 2);
});

test("slug quita tildes y espacios", () => assert.equal(slug("Chiclayo Ñaña"), "chiclayo-nana"));

test("índices de una reserva presencial no usan el índice del cliente", () => {
  const i = indicesReserva({ complejoId: "c1", fecha: "2026-12-11", hora: 9 });
  assert.equal(i.gsi1pk, undefined);
  assert.equal(i.gsi2pk, "COMPLEJO#c1");
  assert.equal(i.gsi2sk, "2026-12-11T09");
  assert.equal(i.gsi3pk, "MES#2026-12");
});

test("el handler aplica origen, sesión y grupos", async () => {
  const h = crearHandler({
    "GET /api/x": { grupos: ["dueno"], fn: async () => ({ ok: 1 }) },
    "GET /api/p": { publica: true, fn: async () => ({ pub: 1 }) },
  });
  assert.equal((await h(evento("GET /api/p"))).statusCode, 200);
  assert.equal((await h({ ...evento("GET /api/p"), headers: {} })).statusCode, 403, "sin cabecera de CloudFront");
  assert.equal((await h(evento("GET /api/x"))).statusCode, 401);
  assert.equal((await h(evento("GET /api/x", "[cliente]"))).statusCode, 403);
  assert.equal((await h(evento("GET /api/x", "[cliente dueno]"))).statusCode, 200);
  assert.equal((await h(evento("GET /api/nada", "cliente"))).statusCode, 404);
});
