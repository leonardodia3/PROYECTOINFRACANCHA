import { api } from "./api.js";
import { activarPush, desactivarPush, pushSoportado } from "./push.js";
import { $, el, iniciarPagina, aviso, errorEn } from "./ui.js";

if (await iniciarPagina({ requiere: "sesion" })) cargar();

async function cargar() {
  try {
    const { perfil } = await api("GET", "/perfil");
    $("#nombre").value = perfil.nombre;
    $("#telefono").value = perfil.telefono;
    $("#email").value = perfil.email;
    $("#bloqueo").replaceChildren(perfil.bloqueadoHasta && new Date(perfil.bloqueadoHasta) > new Date()
      ? el("p", { class: "error" }, `Por 2 inasistencias en 30 días no puedes reservar hasta el ${perfil.bloqueadoHasta.slice(0, 10)}.`)
      : "");
    pintarPush(perfil.pushActivo);
    await cargarFavoritos();
    if (self.CANCHA_CONFIG?.entornoLocal) await cargarAvisosLocales();
  } catch (e) {
    errorEn($("main"), e);
  }
}

$("#datos").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    await api("PUT", "/perfil", { nombre: $("#nombre").value, telefono: $("#telefono").value });
    aviso("Datos guardados.");
  } catch (e) {
    aviso(e.message, "error");
  }
});

function pintarPush(activo) {
  if (!pushSoportado()) return $("#push").replaceChildren(el("p", { class: "tenue" }, "Tu navegador no admite notificaciones push; te avisaremos por correo."));
  $("#push").replaceChildren(
    el("p", {}, activo ? (self.CANCHA_CONFIG?.entornoLocal ? "Push simulado activado." : "✅ Activadas en este navegador.") : "Desactivadas."),
    el("button", {
      class: activo ? "secundario" : "",
      onclick: async () => {
        try {
          if (activo) await desactivarPush();
          else await activarPush();
          aviso(activo ? "Notificaciones desactivadas." : "Notificaciones activadas.");
          pintarPush(!activo);
        } catch (e) {
          aviso(e.message, "error");
        }
      },
    }, activo ? "Desactivar" : "Activar notificaciones"));
}

async function cargarAvisosLocales() {
  const { avisos } = await api("GET", "/local/avisos");
  $("main").append(el("section", { class: "tarjeta" },
    el("h2", {}, "Avisos simulados"),
    avisos.length ? el("ul", {}, avisos.map((a) => el("li", {},
      `${a.evento} por ${a.canal} · ${a.cancha} · ${a.fechaReserva} ${String(a.hora).padStart(2, "0")}:00`,
      a.programado && ` · programado para ${new Date(a.programado).toLocaleString("es-PE")}`)))
      : el("p", {}, "Los avisos de tus reservas aparecerán aquí.")));
}

async function cargarFavoritos() {
  const { favoritos } = await api("GET", "/favoritos");
  $("#favoritos").replaceChildren(...(favoritos.length ? favoritos.map((f) =>
    el("div", { class: "fila" },
      el("a", { href: `/cancha.html?${new URLSearchParams({ complejo: f.complejoId, cancha: f.canchaId })}` }, f.nombre, " · ", f.complejoNombre, " (", f.ciudad, ")"),
      el("button", {
        class: "enlace",
        onclick: async () => {
          await api("DELETE", `/favoritos/${f.complejoId}/${f.canchaId}`);
          cargarFavoritos();
        },
      }, "Quitar"))) : [el("p", { class: "tenue" }, "Aún no guardas canchas favoritas.")]));
}
