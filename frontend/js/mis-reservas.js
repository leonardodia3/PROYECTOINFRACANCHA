import { api, publico } from "./api.js";
import { $, el, iniciarPagina, soles, horaTexto, fechaTexto, hoyLima, aviso, confirmar, cargando, errorEn } from "./ui.js";

const ESTADOS = { CONFIRMADA: "Confirmada", CANCELADA: "Cancelada", NO_SHOW: "No se presentó" };

if (await iniciarPagina({ requiere: "sesion" })) cargar();


async function cargar() {
  cargando($("#proximas"));
  try {
    const { reservas } = await api("GET", "/reservas");
    const ahora = Date.now();
    const inicio = (r) => new Date(`${r.fecha}T${horaTexto(r.hora)}:00-05:00`).getTime();
    const proximas = reservas.filter((r) => r.estado === "CONFIRMADA" && inicio(r) > ahora).sort((a, b) => inicio(a) - inicio(b));
    const historial = reservas.filter((r) => !proximas.includes(r));
    $("#proximas").replaceChildren(...(proximas.length ? proximas.map(tarjeta) : [el("p", { class: "tenue" }, "No tienes reservas próximas. ", el("a", { href: "/index.html" }, "Busca una cancha"))]));
    $("#historial").replaceChildren(...(historial.length ? historial.map(tarjeta) : [el("p", { class: "tenue" }, "Sin reservas anteriores.")]));
  } catch (e) {
    errorEn($("#proximas"), e);
  }
}

function tarjeta(r) {
  const zonaCambio = el("div");
  return el("article", { class: "tarjeta reserva" },
    el("div", { class: "fila-titulo" },
      el("h3", {}, r.canchaNombre, " · ", r.complejoNombre),
      el("span", { class: `estado estado-${r.estado.toLowerCase()}` }, ESTADOS[r.estado] || r.estado)),
    el("p", {}, fechaTexto(r.fecha), " a las ", horaTexto(r.hora), " · ", r.ciudad, " · ", soles(r.precio)),
    r.sePuedeCambiar && el("div", { class: "acciones" },
      el("button", { class: "secundario", onclick: () => mostrarReprogramar(r, zonaCambio) }, "Reprogramar"),
      el("button", { class: "peligro", onclick: () => cancelar(r) }, "Cancelar")),
    zonaCambio);
}

async function cancelar(r) {
  if (!(await confirmar(`¿Cancelar la reserva del ${fechaTexto(r.fecha)} a las ${horaTexto(r.hora)}?`, "Sí, cancelar"))) return;
  try {
    await api("DELETE", `/reservas/${r.id}`);
    aviso("Reserva cancelada. El horario quedó libre.");
    cargar();
  } catch (e) {
    aviso(e.message, "error");
  }
}

function mostrarReprogramar(r, zona) {
  const fecha = el("input", { type: "date", min: hoyLima(), value: r.fecha });
  const hora = el("select", {});
  async function llenar() {
    hora.replaceChildren(el("option", {}, "Cargando…"));
    const d = await publico(`/disponibilidad?${new URLSearchParams({ complejoId: r.complejoId, canchaId: r.canchaId, fecha: fecha.value })}`);
    const libres = d.horas.filter((h) => h.libre);
    hora.replaceChildren(...(libres.length ? libres.map((h) => el("option", { value: h.hora }, horaTexto(h.hora))) : [el("option", { value: "" }, "Sin horarios libres")]));
  }
  fecha.addEventListener("change", llenar);
  zona.replaceChildren(el("form", {
    class: "formulario en-linea",
    onsubmit: async (ev) => {
      ev.preventDefault();
      if (!hora.value) return;
      try {
        await api("PUT", `/reservas/${r.id}`, { fecha: fecha.value, hora: Number(hora.value) });
        aviso("Reserva reprogramada.");
        cargar();
      } catch (e) {
        aviso(e.message, "error");
        llenar();
      }
    },
  }, el("label", {}, "Nueva fecha ", fecha), el("label", {}, "Hora ", hora), el("button", { type: "submit" }, "Confirmar cambio")));
  llenar().catch((e) => aviso(e.message, "error"));
}
