// Panel de administración: solicitudes de complejos, usuarios, reportes y auditoría.
import { api } from "./api.js";
import { $, el, iniciarPagina, soles, mesActual, aviso, confirmar, cargando, errorEn } from "./ui.js";

const contenido = $("#contenido");
const vistas = { solicitudes: vistaSolicitudes, usuarios: vistaUsuarios, reportes: vistaReportes, auditoria: vistaAuditoria };

if (await iniciarPagina({ requiere: "admin" })) {
  for (const b of document.querySelectorAll("#pestanas button")) {
    b.addEventListener("click", () => {
      document.querySelectorAll("#pestanas button").forEach((x) => x.classList.toggle("activa", x === b));
      vistas[b.dataset.p]();
    });
  }
  vistaSolicitudes();
}

function vistaSolicitudes() {
  const estado = el("select", {}, ["PENDIENTE", "APROBADO", "RECHAZADO"].map((e) => el("option", { value: e }, e.toLowerCase())));
  const zona = el("div");
  async function cargar() {
    cargando(zona);
    try {
      const { solicitudes } = await api("GET", `/admin/solicitudes?estado=${estado.value}`);
      if (!solicitudes.length) return zona.replaceChildren(el("p", { class: "tenue" }, "No hay solicitudes."));
      zona.replaceChildren(...solicitudes.map((s) => {
        const motivo = el("input", { placeholder: "Motivo del rechazo", maxlength: 200 });
        return el("article", { class: "tarjeta" },
          el("h3", {}, s.nombre, " · ", s.ciudad),
          el("p", {}, s.direccion, " · Tel. ", s.telefono),
          el("p", { class: "tenue" }, "Solicitado por ", s.ownerUsername, " el ", (s.creadoEn || "").slice(0, 10)),
          s.estado === "PENDIENTE" && el("div", { class: "formulario en-linea" },
            el("button", { onclick: () => decidir(s, "aprobar") }, "Aprobar"),
            motivo,
            el("button", { class: "peligro", onclick: () => decidir(s, "rechazar", motivo.value) }, "Rechazar")));
      }));
    } catch (e) {
      errorEn(zona, e);
    }
  }
  async function decidir(s, accion, motivo) {
    if (!(await confirmar(`¿${accion === "aprobar" ? "Aprobar" : "Rechazar"} ${s.nombre}?`, accion === "aprobar" ? "Aprobar" : "Rechazar"))) return;
    try {
      await api("POST", `/admin/solicitudes/${s.complejoId}/${accion}`, { motivo });
      aviso(accion === "aprobar" ? "Complejo aprobado: el solicitante ya es dueño." : "Solicitud rechazada.");
      cargar();
    } catch (e) {
      aviso(e.message, "error");
    }
  }
  estado.addEventListener("change", cargar);
  contenido.replaceChildren(el("label", {}, "Estado ", estado), zona);
  cargar();
}

function vistaUsuarios() {
  const email = el("input", { type: "search", placeholder: "Correo (o el inicio del correo)" });
  const zona = el("div");
  async function buscar(ev) {
    ev?.preventDefault();
    cargando(zona);
    try {
      const { usuarios } = await api("GET", `/admin/usuarios?email=${encodeURIComponent(email.value)}`);
      zona.replaceChildren(el("table", { class: "tabla" },
        el("thead", {}, el("tr", {}, ["Correo", "Nombre", "Estado", ""].map((t) => el("th", {}, t)))),
        el("tbody", {}, usuarios.map((u) => el("tr", {},
          el("td", {}, u.email), el("td", {}, u.nombre), el("td", {}, u.habilitado ? "Activo" : "Bloqueado"),
          el("td", {}, el("button", {
            class: u.habilitado ? "peligro" : "secundario",
            onclick: async () => {
              const accion = u.habilitado ? "bloquear" : "desbloquear";
              if (!(await confirmar(`¿${accion} la cuenta ${u.email}?`, accion))) return;
              try {
                await api("POST", `/admin/usuarios/${encodeURIComponent(u.username)}/${accion}`);
                aviso("Listo.");
                buscar();
              } catch (e) {
                aviso(e.message, "error");
              }
            },
          }, u.habilitado ? "Bloquear" : "Desbloquear")))))));
    } catch (e) {
      errorEn(zona, e);
    }
  }
  contenido.replaceChildren(el("form", { class: "formulario en-linea", onsubmit: buscar }, email, el("button", { type: "submit" }, "Buscar")), zona);
  buscar();
}

function vistaReportes() {
  const mes = el("input", { type: "month", value: mesActual() });
  const zona = el("div");
  async function cargar() {
    cargando(zona);
    try {
      const r = await api("GET", `/admin/reportes?mes=${mes.value}`);
      zona.replaceChildren(
        el("div", { class: "indicadores" },
          indicador("Reservas del mes", r.total), indicador("Confirmadas", r.confirmadas),
          indicador("Canceladas", r.canceladas), indicador("No se presentaron", r.noShow),
          indicador("Ingresos estimados", soles(r.ingresosEstimados)), indicador("Complejos aprobados", r.complejosAprobados)),
        el("h3", {}, "Reservas por ciudad"),
        el("table", { class: "tabla" }, el("tbody", {}, Object.entries(r.porCiudad).map(([c, n]) => el("tr", {}, el("td", {}, c), el("td", {}, n))))));
    } catch (e) {
      errorEn(zona, e);
    }
  }
  mes.addEventListener("change", cargar);
  contenido.replaceChildren(el("label", {}, "Mes ", mes), zona);
  cargar();
}

function vistaAuditoria() {
  const mes = el("input", { type: "month", value: mesActual() });
  const zona = el("div");
  async function cargar() {
    cargando(zona);
    try {
      const { registros } = await api("GET", `/admin/auditoria?mes=${mes.value}`);
      zona.replaceChildren(el("table", { class: "tabla" },
        el("thead", {}, el("tr", {}, ["Fecha", "Quién", "Acción", "Detalle"].map((t) => el("th", {}, t)))),
        el("tbody", {}, registros.map((x) => el("tr", {},
          el("td", {}, x.fecha.replace("T", " ").slice(0, 19)), el("td", {}, x.actor),
          el("td", {}, x.accion), el("td", {}, JSON.stringify(x.detalle)))))));
    } catch (e) {
      errorEn(zona, e);
    }
  }
  mes.addEventListener("change", cargar);
  contenido.replaceChildren(el("p", { class: "tenue" }, "Quién cambió qué y cuándo."), el("label", {}, "Mes ", mes), zona);
  cargar();
}

const indicador = (t, v) => el("div", { class: "indicador" }, el("span", {}, t), el("strong", {}, v));
