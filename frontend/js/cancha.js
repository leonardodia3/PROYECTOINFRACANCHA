import { api, publico } from "./api.js";
import { usuarioActual, iniciarSesion } from "./auth.js";
import { $, el, iniciarPagina, DEPORTES, soles, horaTexto, hoyLima, fechaTexto, aviso, confirmar, errorEn } from "./ui.js";

await iniciarPagina();

const q = new URLSearchParams(location.search);
const complejoId = q.get("complejo");
const canchaId = q.get("cancha");
const fecha = $("#fecha");
const horas = $("#horas");
fecha.min = hoyLima();
fecha.value = q.get("fecha") || hoyLima();

let cancha;
try {
  const datos = await publico(`/canchas/${complejoId}/${canchaId}`);
  cancha = datos.cancha;
  await pintarDetalle(datos);
  await cargarHoras();
} catch (e) {
  errorEn($("#detalle"), e);
}

fecha.addEventListener("change", () => {
  history.replaceState(null, "", `?${new URLSearchParams({ complejo: complejoId, cancha: canchaId, fecha: fecha.value })}`);
  cargarHoras();
});

// Disponibilidad "en tiempo real": se vuelve a pedir cada 15 s mientras la pestaña está visible
setInterval(() => { if (document.visibilityState === "visible" && cancha) cargarHoras(); }, 15000);

async function pintarDetalle({ cancha: c, complejo }) {
  document.title = `${c.nombre} · Cancha Go`;
  const usuario = usuarioActual();
  let esFavorito = false;
  if (usuario) {
    const { favoritos } = await api("GET", "/favoritos");
    esFavorito = favoritos.some((f) => f.canchaId === c.canchaId);
  }
  const botonFavorito = usuario && el("button", { class: "secundario", onclick: alternarFavorito }, esFavorito ? "★ En favoritos" : "☆ Guardar en favoritos");
  async function alternarFavorito() {
    try {
      if (esFavorito) await api("DELETE", `/favoritos/${c.complejoId}/${c.canchaId}`);
      else await api("PUT", `/favoritos/${c.complejoId}/${c.canchaId}`, { nombre: c.nombre, complejoNombre: c.complejoNombre, ciudad: c.ciudad });
      esFavorito = !esFavorito;
      botonFavorito.textContent = esFavorito ? "★ En favoritos" : "☆ Guardar en favoritos";
    } catch (e) {
      aviso(e.message, "error");
    }
  }
  $("#detalle").replaceChildren(el("div", { class: "tarjeta" },
    c.fotos.length ? el("div", { class: "galeria" }, c.fotos.map((f) => el("img", { src: f, alt: c.nombre }))) : null,
    el("div", { class: "fila-titulo" }, el("h1", {}, c.nombre), botonFavorito),
    el("p", {}, el("strong", {}, complejo.nombre), " · ", complejo.direccion, " · ", c.ciudad),
    el("p", { class: "tenue" }, DEPORTES[c.deporte], " · Atiende de ", horaTexto(c.horaApertura), " a ", horaTexto(c.horaCierre), " · Tel. ", complejo.telefono),
    el("p", { class: "precio" }, soles(c.precio), el("span", { class: "tenue" }, " por hora, se paga en el complejo"))));
}

async function cargarHoras() {
  try {
    const params = new URLSearchParams({ complejoId, canchaId, fecha: fecha.value });
    const datos = await publico(`/disponibilidad?${params}`);
    horas.replaceChildren(...datos.horas.map((h) =>
      el("button", {
        class: `hora ${h.libre ? "libre" : "ocupada"}`,
        disabled: !h.libre,
        title: h.libre ? "Reservar" : h.motivo,
        onclick: () => reservar(h.hora),
      }, horaTexto(h.hora), el("small", {}, h.libre ? "libre" : h.motivo))));
  } catch (e) {
    errorEn(horas, e);
  }
}

async function reservar(hora) {
  if (!usuarioActual()) return iniciarSesion();
  const ok = await confirmar(`¿Reservar ${cancha.nombre} el ${fechaTexto(fecha.value)} a las ${horaTexto(hora)} por ${soles(cancha.precio)}? Pagas en el complejo.`, "Reservar");
  if (!ok) return;
  try {
    await api("POST", "/reservas", { complejoId, canchaId, fecha: fecha.value, hora });
    aviso("¡Reserva confirmada! Te enviamos la confirmación.");
    setTimeout(() => (location.href = "/mis-reservas.html"), 1200);
  } catch (e) {
    aviso(e.status === 409 ? "Otra persona tomó ese horario hace un instante. Elige otro." : e.message, "error");
    cargarHoras();
  }
}
