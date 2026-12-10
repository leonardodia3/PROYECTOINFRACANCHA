// Panel del dueño: reservas de hoy, canchas (con fotos y cierre por día), calendario con reservas
// presenciales e inasistencias, y reportes del mes.
import { api, publico } from "./api.js";
import { $, el, iniciarPagina, DEPORTES, soles, horaTexto, hoyLima, mesActual, fechaTexto, aviso, confirmar, cargando, errorEn } from "./ui.js";

const contenido = $("#contenido");
const selector = $("#complejo");
let complejos = [];
let pestana = "hoy";

const ESTADOS = { CONFIRMADA: "Confirmada", CANCELADA: "Cancelada", NO_SHOW: "No se presentó" };
const complejo = () => complejos.find((c) => c.complejoId === selector.value);

if (await iniciarPagina({ requiere: "dueno" })) iniciar();

async function iniciar() {
  try {
    ({ complejos } = await api("GET", "/dueno/complejos"));
    if (!complejos.length) return contenido.replaceChildren(el("p", {}, "Todavía no tienes complejos aprobados."));
    selector.replaceChildren(...complejos.map((c) => el("option", { value: c.complejoId }, c.nombre)));
    selector.addEventListener("change", mostrar);
    for (const b of document.querySelectorAll("#pestanas button")) {
      b.addEventListener("click", () => {
        pestana = b.dataset.p;
        document.querySelectorAll("#pestanas button").forEach((x) => x.classList.toggle("activa", x === b));
        mostrar();
      });
    }
    mostrar();
  } catch (e) {
    errorEn(contenido, e);
  }
}

async function recargarComplejos() {
  const actual = selector.value;
  ({ complejos } = await api("GET", "/dueno/complejos"));
  selector.value = actual;
}

function mostrar() {
  ({ hoy: () => vistaReservas(hoyLima(), true), canchas: vistaCanchas, calendario: vistaCalendario, reportes: vistaReportes })[pestana]();
}

// ---------------------------------------------------------------- reservas de un día
async function vistaReservas(fecha, soloLectura = false, destino = contenido) {
  cargando(destino);
  try {
    const { reservas } = await api("GET", `/dueno/reservas?${new URLSearchParams({ complejoId: selector.value, fecha })}`);
    reservas.sort((a, b) => a.hora - b.hora || a.canchaNombre.localeCompare(b.canchaNombre));
    const titulo = el("h2", {}, soloLectura ? "Reservas de hoy" : `Reservas del ${fechaTexto(fecha)}`);
    if (!reservas.length) return destino.replaceChildren(titulo, el("p", { class: "tenue" }, "No hay reservas para este día."));
    destino.replaceChildren(titulo, el("table", { class: "tabla" },
      el("thead", {}, el("tr", {}, ["Hora", "Cancha", "Cliente", "Origen", "Estado", ""].map((t) => el("th", {}, t)))),
      el("tbody", {}, reservas.map((r) => {
        const empezo = new Date(`${r.fecha}T${horaTexto(r.hora)}:00-05:00`) <= new Date();
        return el("tr", {},
          el("td", {}, horaTexto(r.hora)), el("td", {}, r.canchaNombre),
          el("td", {}, r.clienteNombre || "—", r.telefono ? ` (${r.telefono})` : ""),
          el("td", {}, r.origen === "PRESENCIAL" ? "Presencial" : "Web"),
          el("td", {}, el("span", { class: `estado estado-${r.estado.toLowerCase()}` }, ESTADOS[r.estado])),
          el("td", {}, r.estado === "CONFIRMADA" && empezo && el("button", { class: "secundario", onclick: () => marcarInasistencia(r, fecha, soloLectura, destino) }, "No se presentó")));
      }))));
  } catch (e) {
    errorEn(destino, e);
  }
}

async function marcarInasistencia(r, fecha, soloLectura, destino) {
  if (!(await confirmar(`¿Marcar que ${r.clienteNombre || "el cliente"} no se presentó a las ${horaTexto(r.hora)}?`, "Marcar"))) return;
  try {
    const res = await api("POST", `/dueno/reservas/${r.id}/no-show`);
    aviso(res.bloqueadoHasta ? "Inasistencia registrada. El cliente quedó bloqueado 15 días." : "Inasistencia registrada.");
    vistaReservas(fecha, soloLectura, destino);
  } catch (e) {
    aviso(e.message, "error");
  }
}

// ---------------------------------------------------------------- canchas
function formularioCancha(c = {}, alGuardar) {
  const campos = {
    nombre: el("input", { required: true, maxlength: 60, value: c.nombre || "" }),
    deporte: el("select", {}, Object.entries(DEPORTES).map(([v, t]) => el("option", { value: v, selected: v === c.deporte }, t))),
    precio: el("input", { type: "number", min: 1, step: "0.5", required: true, value: c.precio ?? "" }),
    horaApertura: el("input", { type: "number", min: 0, max: 23, required: true, value: c.horaApertura ?? 8 }),
    horaCierre: el("input", { type: "number", min: 1, max: 24, required: true, value: c.horaCierre ?? 23 }),
  };
  const activa = el("input", { type: "checkbox", checked: c.activa !== false });
  return el("form", {
    class: "formulario cuadricula",
    onsubmit: async (ev) => {
      ev.preventDefault();
      const datos = Object.fromEntries(Object.entries(campos).map(([k, i]) => [k, i.type === "number" ? Number(i.value) : i.value]));
      try {
        await alGuardar({ ...datos, activa: activa.checked });
      } catch (e) {
        aviso(e.message, "error");
      }
    },
  },
  el("label", {}, "Nombre ", campos.nombre), el("label", {}, "Deporte ", campos.deporte),
  el("label", {}, "Precio por hora (S/) ", campos.precio), el("label", {}, "Abre (hora) ", campos.horaApertura),
  el("label", {}, "Cierra (hora) ", campos.horaCierre),
  c.canchaId && el("label", { class: "check" }, activa, " Cancha activa (visible en el buscador)"),
  el("button", { type: "submit" }, c.canchaId ? "Guardar cambios" : "Agregar cancha"));
}

async function subirFoto(c, archivo) {
  const firma = await api("POST", "/dueno/fotos", { complejoId: c.complejoId, canchaId: c.canchaId, tipo: archivo.type });
  const r = await fetch(firma.url, { method: "PUT", headers: { "Content-Type": archivo.type }, body: archivo });
  if (!r.ok) throw new Error("No se pudo subir la foto");
  return firma.ruta;
}

async function guardarCancha(c, cambios) {
  await api("PUT", `/dueno/complejos/${c.complejoId}/canchas/${c.canchaId}`, { ...c, ...cambios, fotos: cambios.fotos ?? c.fotos });
}

function vistaCanchas() {
  const cx = complejo();
  const datosComplejo = el("form", {
    class: "formulario en-linea",
    onsubmit: async (ev) => {
      ev.preventDefault();
      try {
        await api("PUT", `/dueno/complejos/${cx.complejoId}`, { direccion: ev.target.direccion.value, telefono: ev.target.telefono.value });
        aviso("Datos del complejo guardados.");
        await recargarComplejos();
      } catch (e) {
        aviso(e.message, "error");
      }
    },
  }, el("label", {}, "Dirección ", el("input", { name: "direccion", value: cx.direccion, required: true })),
  el("label", {}, "Teléfono ", el("input", { name: "telefono", value: cx.telefono, required: true })),
  el("button", { type: "submit", class: "secundario" }, "Guardar"));

  const lista = cx.canchas.map((c) => {
    const fotos = el("div", { class: "fotos" }, c.fotos.map((f) => el("figure", {},
      el("img", { src: f, alt: "" }),
      el("button", {
        class: "enlace", type: "button",
        onclick: async () => {
          await guardarCancha(c, { fotos: c.fotos.filter((x) => x !== f) });
          await recargarComplejos();
          vistaCanchas();
        },
      }, "Quitar"))));
    const entrada = el("input", {
      type: "file", accept: "image/jpeg,image/png,image/webp",
      onchange: async (ev) => {
        const archivo = ev.target.files[0];
        if (!archivo) return;
        try {
          const ruta = await subirFoto(c, archivo);
          await guardarCancha(c, { fotos: [...c.fotos, ruta] });
          aviso("Foto subida.");
          await recargarComplejos();
          vistaCanchas();
        } catch (e) {
          aviso(e.message, "error");
        }
      },
    });
    const fechaCierre = el("input", { type: "date", min: hoyLima(), value: hoyLima() });
    const motivo = el("input", { placeholder: "Motivo (ej. mantenimiento)", maxlength: 120 });
    return el("details", { class: "tarjeta" },
      el("summary", {}, el("strong", {}, c.nombre), " · ", DEPORTES[c.deporte], " · ", soles(c.precio), c.activa ? "" : " · (inactiva)"),
      formularioCancha(c, async (d) => {
        await guardarCancha(c, d);
        aviso("Cancha actualizada.");
        await recargarComplejos();
      }),
      el("h4", {}, "Fotos"), fotos, el("label", {}, "Subir foto ", entrada),
      el("h4", {}, "Cerrar la cancha un día"),
      el("p", { class: "tenue" }, "Se cancelan las reservas de ese día y cada cliente recibe un aviso."),
      el("div", { class: "formulario en-linea" }, fechaCierre, motivo, el("button", {
        class: "peligro",
        onclick: async () => {
          if (!(await confirmar(`¿Cerrar ${c.nombre} el ${fechaTexto(fechaCierre.value)}? Se cancelarán sus reservas.`, "Cerrar"))) return;
          try {
            const r = await api("POST", `/dueno/complejos/${c.complejoId}/canchas/${c.canchaId}/cierre`, { fecha: fechaCierre.value, motivo: motivo.value });
            aviso(`Cancha cerrada. Reservas canceladas: ${r.canceladas}.`);
          } catch (e) {
            aviso(e.message, "error");
          }
        },
      }, "Cerrar ese día")));
  });

  contenido.replaceChildren(
    el("h2", {}, "Datos del complejo"), datosComplejo,
    el("h2", {}, "Canchas"), ...(lista.length ? lista : [el("p", { class: "tenue" }, "Agrega tu primera cancha.")]),
    el("h2", {}, "Nueva cancha"),
    el("div", { class: "tarjeta" }, formularioCancha({}, async (d) => {
      await api("POST", `/dueno/complejos/${cx.complejoId}/canchas`, d);
      aviso("Cancha agregada.");
      await recargarComplejos();
      vistaCanchas();
    })));
}

// ---------------------------------------------------------------- calendario y reservas presenciales
function vistaCalendario() {
  const cx = complejo();
  const fecha = el("input", { type: "date", value: hoyLima() });
  const zonaReservas = el("div");
  const cancha = el("select", {}, cx.canchas.map((c) => el("option", { value: c.canchaId }, c.nombre)));
  const hora = el("select", {});
  async function llenarHoras() {
    if (!cancha.value) return;
    try {
      const d = await publico(`/disponibilidad?${new URLSearchParams({ complejoId: cx.complejoId, canchaId: cancha.value, fecha: fecha.value })}`);
      const libres = d.horas.filter((h) => h.libre);
      hora.replaceChildren(...(libres.length ? libres.map((h) => el("option", { value: h.hora }, horaTexto(h.hora))) : [el("option", { value: "" }, "Sin horarios libres")]));
    } catch (e) {
      hora.replaceChildren(el("option", { value: "" }, e.message));
    }
  }
  const refrescar = () => { vistaReservas(fecha.value, false, zonaReservas); llenarHoras(); };
  fecha.addEventListener("change", refrescar);
  cancha.addEventListener("change", llenarHoras);

  const presencial = el("form", {
    class: "formulario cuadricula",
    onsubmit: async (ev) => {
      ev.preventDefault();
      if (!hora.value) return;
      try {
        await api("POST", "/dueno/reservas", {
          complejoId: cx.complejoId, canchaId: cancha.value, fecha: fecha.value, hora: Number(hora.value),
          clienteNombre: ev.target.cliente.value, telefono: ev.target.telefono.value,
        });
        aviso("Reserva presencial registrada. El horario ya aparece ocupado en la web.");
        ev.target.reset();
        refrescar();
      } catch (e) {
        aviso(e.message, "error");
        refrescar();
      }
    },
  }, el("label", {}, "Cancha ", cancha), el("label", {}, "Hora ", hora),
  el("label", {}, "Nombre del cliente ", el("input", { name: "cliente", required: true, maxlength: 80 })),
  el("label", {}, "Teléfono ", el("input", { name: "telefono", maxlength: 20 })),
  el("button", { type: "submit" }, "Registrar reserva presencial"));

  contenido.replaceChildren(
    el("label", {}, "Fecha ", fecha),
    el("section", { class: "tarjeta" }, el("h2", {}, "Reserva por teléfono o en el local"), cx.canchas.length ? presencial : el("p", { class: "tenue" }, "Primero agrega una cancha.")),
    zonaReservas);
  refrescar();
}

// ---------------------------------------------------------------- reportes
function vistaReportes() {
  const mes = el("input", { type: "month", value: mesActual() });
  const zona = el("div");
  async function cargar() {
    cargando(zona);
    try {
      const r = await api("GET", `/dueno/reportes?${new URLSearchParams({ complejoId: selector.value, mes: mes.value })}`);
      zona.replaceChildren(
        el("div", { class: "indicadores" },
          indicador("Reservas confirmadas", r.confirmadas), indicador("Ingresos estimados", soles(r.ingresosEstimados)),
          indicador("Canceladas", r.canceladas), indicador("No se presentaron", r.noShow),
          indicador("Web / presenciales", `${r.web} / ${r.presenciales}`)),
        el("table", { class: "tabla" },
          el("thead", {}, el("tr", {}, el("th", {}, "Cancha"), el("th", {}, "Reservas"), el("th", {}, "Ingresos estimados"))),
          el("tbody", {}, Object.entries(r.porCancha).map(([n, v]) => el("tr", {}, el("td", {}, n), el("td", {}, v.reservas), el("td", {}, soles(v.ingresos)))))),
        el("p", { class: "tenue" }, "Los ingresos son estimados con el precio de cada cancha: el pago se hace en el complejo."));
    } catch (e) {
      errorEn(zona, e);
    }
  }
  mes.addEventListener("change", cargar);
  contenido.replaceChildren(el("label", {}, "Mes ", mes), zona);
  cargar();
}

const indicador = (t, v) => el("div", { class: "indicador" }, el("span", {}, t), el("strong", {}, v));
