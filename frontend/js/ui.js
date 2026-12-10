// Utilidades de interfaz: cabecera según el grupo del usuario, avisos, diálogos y formatos.
import { usuarioActual, iniciarSesion, cerrarSesion, refrescarSesion } from "./auth.js";

export const $ = (s, raiz = document) => raiz.querySelector(s);

// Crea elementos sin innerHTML (evita inyectar HTML con datos de usuarios)
export function el(tag, attrs = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (k in n && typeof v !== "string") n[k] = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const h of hijos.flat()) if (h !== null && h !== undefined && h !== false) n.append(h instanceof Node ? h : String(h));
  return n;
}

export const DEPORTES = { "futbol-5": "Fútbol 5", "futbol-7": "Fútbol 7", voley: "Vóley", basquet: "Básquet", tenis: "Tenis" };
export const soles = (n) => `S/ ${Number(n || 0).toFixed(2)}`;
export const horaTexto = (h) => `${String(h).padStart(2, "0")}:00`;
export const hoyLima = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
export const mesActual = () => hoyLima().slice(0, 7);
export function fechaTexto(f) {
  return new Date(`${f}T12:00:00-05:00`).toLocaleDateString("es-PE", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Lima" });
}

export function aviso(mensaje, tipo = "ok") {
  let zona = $("#avisos");
  if (!zona) document.body.append((zona = el("div", { id: "avisos", "aria-live": "polite" })));
  const n = el("div", { class: `aviso aviso-${tipo}` }, mensaje);
  zona.append(n);
  setTimeout(() => n.remove(), 5000);
}

export function confirmar(mensaje, textoSi = "Sí, continuar") {
  return new Promise((resolver) => {
    const d = el("dialog", { class: "dialogo" },
      el("p", {}, mensaje),
      el("div", { class: "acciones" },
        el("button", { class: "secundario", onclick: () => { d.close(); resolver(false); } }, "Volver"),
        el("button", { onclick: () => { d.close(); resolver(true); } }, textoSi)));
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
  });
}

export function cargando(contenedor, texto = "Cargando…") {
  contenedor.replaceChildren(el("p", { class: "tenue" }, texto));
}

export function errorEn(contenedor, e) {
  contenedor.replaceChildren(el("p", { class: "error" }, e.message || String(e)));
}

/** Arma la cabecera con el menú de cada rol. requiere = "sesion" | "dueno" | "admin" */
export async function iniciarPagina({ requiere } = {}) {
  if (self.CANCHA_CONFIG?.entornoLocal) await refrescarSesion();
  const u = usuarioActual();
  const enlaces = [el("a", { href: "/index.html" }, "Buscar canchas")];
  if (u) {
    enlaces.push(el("a", { href: "/mis-reservas.html" }, "Mis reservas"), el("a", { href: "/perfil.html" }, "Mi perfil"));
    if (u.grupos.includes("dueno")) enlaces.push(el("a", { href: "/dueno.html" }, "Mi complejo"));
    else enlaces.push(el("a", { href: "/solicitud.html" }, "Registrar mi complejo"));
    if (u.grupos.includes("admin")) enlaces.push(el("a", { href: "/admin.html" }, "Administración"));
    enlaces.push(el("button", { class: "enlace", onclick: cerrarSesion }, "Salir"));
  } else {
    enlaces.push(
      el("button", { class: "enlace", onclick: () => iniciarSesion() }, "Entrar"),
      el("button", { onclick: () => iniciarSesion({ registro: true }) }, "Crear cuenta"));
  }
  for (const a of enlaces) if (a.getAttribute?.("href") === location.pathname) a.classList.add("activo");
  $("#cabecera").replaceChildren(
    el("a", { href: "/index.html", class: "marca" }, el("span", { class: "logo" }, "⚽"), "Cancha Go"),
    el("nav", {}, enlaces));

  if (requiere && !u) {
    await iniciarSesion();
    return null;
  }
  if ((requiere === "dueno" || requiere === "admin") && !u.grupos.includes(requiere)) {
    // El menú se oculta solo por comodidad: la seguridad real es la API, que responde 403.
    $("main").replaceChildren(el("p", { class: "error" }, "Tu cuenta no tiene acceso a esta sección."));
    return null;
  }
  if (u && !self.CANCHA_CONFIG?.entornoLocal && "Notification" in window && Notification.permission === "granted") {
    import("./push.js").then((m) => m.escucharEnPrimerPlano()).catch(() => {});
  }
  return u;
}
