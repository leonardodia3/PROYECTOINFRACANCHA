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
  assert.deepEqual(leerGrupos('["cliente", "dueno"]'), ["cliente", "dueno"]);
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

const { validarFecha, validarHora } = await import("../lib/comun.mjs");
test("rechaza días inexistentes y acepta años bisiestos", () => {
  for (const fecha of ["2026-02-29", "2026-04-31", "2026-13-01", "no-fecha"]) {
    assert.throws(() => validarFecha(fecha), { status: 400 });
  }
  assert.equal(validarFecha("2028-02-29"), "2028-02-29");
});
test("rechaza horas ausentes, booleanas y fuera de rango", () => {
  for (const hora of [null, undefined, "", " ", false, [], 24, -1, 1.5]) {
    assert.throws(() => validarHora(hora), { status: 400 });
  }
  assert.equal(validarHora(0), 0);
  assert.equal(validarHora("23"), 23);
});
test("el cuerpo debe ser un objeto JSON", async () => {
  const h = crearHandler({ "POST /api/x": { fn: async () => ({ ok: true }) } });
  for (const body of ["null", "[]", "42", "\"texto\"", "{"]) {
    assert.equal((await h(evento("POST /api/x", "cliente", { body }))).statusCode, 400);
  }
});
