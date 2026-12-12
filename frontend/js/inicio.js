import { publico } from "./api.js";
import { $, el, iniciarPagina, DEPORTES, soles, horaTexto, hoyLima, cargando, errorEn } from "./ui.js";

await iniciarPagina();

const q = new URLSearchParams(location.search);
const ciudad = $("#ciudad");
const deporte = $("#deporte");
const fecha = $("#fecha");
const resultados = $("#resultados");

fecha.min = hoyLima();
fecha.value = q.get("fecha") || hoyLima();
for (const [valor, texto] of Object.entries(DEPORTES)) deporte.append(el("option", { value: valor }, texto));
deporte.value = q.get("deporte") || "";

try {
  const { ciudades } = await publico("/ciudades");
  if (!ciudades.length) ciudad.append(el("option", { value: "" }, "Aún no hay complejos aprobados"));
  for (const c of ciudades) ciudad.append(el("option", { value: c.slug }, c.nombre));
  if (q.get("ciudad")) ciudad.value = q.get("ciudad");
  if (q.get("ciudad")) buscar();
} catch (e) {
  errorEn(resultados, e);
}

$("#buscador").addEventListener("submit", (ev) => {
  ev.preventDefault();
  history.replaceState(null, "", `?${new URLSearchParams({ ciudad: ciudad.value, deporte: deporte.value, fecha: fecha.value })}`);
  buscar();
});

async function buscar() {
  if (!ciudad.value) return;
  cargando(resultados, "Buscando canchas…");
  try {
    const params = new URLSearchParams({ ciudad: ciudad.value });
    if (deporte.value) params.set("deporte", deporte.value);
    const { canchas } = await publico(`/canchas?${params}`);
    if (!canchas.length) return resultados.replaceChildren(el("p", { class: "tenue" }, "No hay canchas para esa búsqueda."));
    resultados.replaceChildren(...canchas.map((c) =>
      el("a", { class: "tarjeta cancha", href: `/cancha.html?${new URLSearchParams({ complejo: c.complejoId, cancha: c.canchaId, fecha: fecha.value })}` },
        c.fotos[0] ? el("img", { src: c.fotos[0], alt: c.nombre, loading: "lazy" }) : el("div", { class: "sin-foto" }, "⚽"),
        el("div", { class: "cuerpo" },
          el("h3", {}, c.nombre),
          el("p", {}, c.complejoNombre, " · ", c.ciudad),
          el("p", { class: "tenue" }, DEPORTES[c.deporte], " · ", horaTexto(c.horaApertura), " a ", horaTexto(c.horaCierre)),
          el("p", { class: "precio" }, soles(c.precio), el("span", { class: "tenue" }, " / hora"))))));
  } catch (e) {
    errorEn(resultados, e);
  }
}
