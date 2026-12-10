import { api } from "./api.js";
import { refrescarSesion, tieneGrupo } from "./auth.js";
import { $, el, iniciarPagina, aviso, errorEn } from "./ui.js";

const ESTADOS = { PENDIENTE: "En revisión", APROBADO: "Aprobado", RECHAZADO: "Rechazado" };

if (await iniciarPagina({ requiere: "sesion" })) cargar();


$("#formulario").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    await api("POST", "/solicitudes", {
      nombre: $("#nombre").value, ciudad: $("#ciudad").value, direccion: $("#direccion").value, telefono: $("#telefono").value,
    });
    ev.target.reset();
    aviso("Solicitud enviada. Te avisaremos cuando la revisen.");
    cargar();
  } catch (e) {
    aviso(e.message, "error");
  }
});

async function cargar() {
  try {
    const { solicitudes } = await api("GET", "/solicitudes");
    const aprobada = solicitudes.some((s) => s.estado === "APROBADO");
    $("#solicitudes").replaceChildren(
      ...(solicitudes.length ? solicitudes.map((s) => el("div", { class: "tarjeta fila" },
        el("span", {}, el("strong", {}, s.nombre), " · ", s.ciudad),
        el("span", { class: `estado estado-${s.estado.toLowerCase()}` }, ESTADOS[s.estado]),
        s.motivo && el("p", { class: "tenue" }, "Motivo: ", s.motivo))) : [el("p", { class: "tenue" }, "No has enviado solicitudes.")]),
      aprobada && !tieneGrupo("dueno") && el("button", {
        onclick: async () => {
          await refrescarSesion(); // trae el nuevo grupo "dueno" en el token
          location.href = "/dueno.html";
        },
      }, "Ir a mi panel de dueño"));
  } catch (e) {
    errorEn($("#solicitudes"), e);
  }
}
