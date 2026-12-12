import { test } from "node:test";
import assert from "node:assert/strict";

process.env.TABLA_RESERVAS = "reservas";
const { construirAviso } = await import("../evento-aviso.mjs");
const { mensajePush } = await import("../envio-avisos.mjs");
const { resumen } = await import("../lib/reportes.mjs");

const base = { id: "r1", clienteId: "u1", canchaNombre: "Cancha 1", complejoNombre: "La Bombonera", fecha: "2026-12-11", hora: 20, estado: "CONFIRMADA" };

test("cada cambio de la reserva genera el aviso correcto", () => {
  assert.equal(construirAviso("INSERT", null, base).tipo, "confirmacion");
  assert.equal(construirAviso("MODIFY", base, { ...base, hora: 21 }).tipo, "reprogramada");
  assert.equal(construirAviso("MODIFY", base, { ...base, estado: "CANCELADA", canceladaPor: "cliente" }).tipo, "cancelada");
  assert.equal(construirAviso("MODIFY", base, { ...base, estado: "CANCELADA", canceladaPor: "complejo", motivo: "lluvia" }).tipo, "cancelada_complejo");
  assert.equal(construirAviso("MODIFY", base, { ...base, estado: "NO_SHOW" }).tipo, "inasistencia");
  assert.equal(construirAviso("INSERT", null, { ...base, clienteId: undefined }), null, "presencial sin cuenta");
});

test("el mensaje push tiene el formato FCM v1 que espera SNS", () => {
  const m = JSON.parse(mensajePush("Hola", "Cuerpo", "https://x/mis-reservas.html"));
  const fcm = JSON.parse(m.GCM);
  assert.equal(fcm.fcmV1Message.message.notification.title, "Hola");
  assert.equal(fcm.fcmV1Message.message.webpush.fcm_options.link, "https://x/mis-reservas.html");
});

test("el reporte suma ingresos solo de reservas confirmadas", () => {
  const r = resumen([
    { estado: "CONFIRMADA", precio: 80, origen: "WEB", canchaNombre: "A" },
    { estado: "CANCELADA", precio: 80, origen: "WEB", canchaNombre: "A" },
    { estado: "NO_SHOW", precio: 80, origen: "WEB", canchaNombre: "A" },
    { estado: "CONFIRMADA", precio: 60, origen: "PRESENCIAL", canchaNombre: "B" },
  ]);
  assert.equal(r.ingresosEstimados, 140);
  assert.equal(r.canceladas, 1);
  assert.equal(r.noShow, 1);
  assert.equal(r.presenciales, 1);
});

test("las métricas incluyen reservas presenciales sin simular avisos al cliente", async () => {
  const { metricaDeReserva } = await import("../evento-aviso.mjs");
  const r = { id: "presencial", estado: "CONFIRMADA", fecha: "2099-01-01", hora: 12, origen: "PRESENCIAL" };
  assert.equal(metricaDeReserva("INSERT", null, r), "Reservas");
  assert.equal(metricaDeReserva("MODIFY", r, { ...r, estado: "CANCELADA" }), "Cancelaciones");
  assert.equal(metricaDeReserva("MODIFY", r, { ...r, hora: 13 }), "Reprogramaciones");
  assert.equal(metricaDeReserva("MODIFY", r, { ...r, estado: "NO_SHOW" }), "Inasistencias");
  assert.equal(metricaDeReserva("MODIFY", r, r), null);
  assert.equal(construirAviso("INSERT", null, r), null);
});
