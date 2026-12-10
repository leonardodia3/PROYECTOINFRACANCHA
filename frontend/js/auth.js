// Inicio de sesión con Cognito (página de login de Cognito + código de autorización con PKCE).
// Sin librerías: solo fetch y Web Crypto.
import { cerrarSesionLocal, iniciarSesionLocal, refrescarLocal, sesionLocal } from "./auth-local.js";

const C = () => self.CANCHA_CONFIG;
const LLAVE = "cancha_tokens";
const callback = () => `${location.origin}/callback.html`;

function b64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function generarPkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(hash)) };
}

export async function iniciarSesion({ registro = false } = {}) {
  if (C()?.entornoLocal) return iniciarSesionLocal(registro);
  const { verifier, challenge } = await generarPkce();
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem("pkce", JSON.stringify({ verifier, state, volver: location.pathname + location.search }));
  const p = new URLSearchParams({
    response_type: "code",
    client_id: C().clientId,
    redirect_uri: callback(),
    scope: "openid email profile",
    code_challenge_method: "S256",
    code_challenge: challenge,
    state,
  });
  location.href = `https://${C().cognitoDominio}/${registro ? "signup" : "oauth2/authorize"}?${p}`;
}

async function pedirTokens(params) {
  const r = await fetch(`https://${C().cognitoDominio}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: C().clientId, ...params }),
  });
  if (!r.ok) throw new Error("No se pudo iniciar sesión");
  return r.json();
}

function leer() {
  try {
    return JSON.parse(localStorage.getItem(LLAVE));
  } catch {
    return null;
  }
}

function guardar(t) {
  const anterior = leer();
  localStorage.setItem(LLAVE, JSON.stringify({
    access_token: t.access_token,
    id_token: t.id_token,
    refresh_token: t.refresh_token || anterior?.refresh_token,
    expira: Date.now() + t.expires_in * 1000 - 60000,
  }));
}

export async function completarInicioSesion() {
  const q = new URLSearchParams(location.search);
  const guardado = JSON.parse(sessionStorage.getItem("pkce") || "{}");
  if (q.get("error")) throw new Error(q.get("error_description") || "Inicio de sesión cancelado");
  if (!q.get("code") || q.get("state") !== guardado.state) throw new Error("La respuesta de inicio de sesión no es válida");
  guardar(await pedirTokens({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: callback(), code_verifier: guardado.verifier }));
  sessionStorage.removeItem("pkce");
  return guardado.volver && !guardado.volver.startsWith("/callback") ? guardado.volver : "/index.html";
}

// Pide tokens nuevos con el refresh token (así se ven los grupos actualizados, por ejemplo al pasar a dueño)
export async function refrescarSesion() {
  if (C()?.entornoLocal) return refrescarLocal();
  const t = leer();
  if (!t?.refresh_token) return null;
  try {
    guardar(await pedirTokens({ grant_type: "refresh_token", refresh_token: t.refresh_token }));
    return leer().access_token;
  } catch {
    localStorage.removeItem(LLAVE);
    return null;
  }
}

export async function tokenAcceso() {
  if (C()?.entornoLocal) return sesionLocal()?.token ?? null;
  const t = leer();
  if (!t) return null;
  if (Date.now() < t.expira) return t.access_token;
  return refrescarSesion();
}

function decodificar(jwt) {
  const base64 = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))));
}

export function usuarioActual() {
  if (C()?.entornoLocal) return sesionLocal()?.usuario ?? null;
  const t = leer();
  if (!t?.id_token) return null;
  const c = decodificar(t.id_token);
  return { sub: c.sub, email: c.email, nombre: c.name || c.email, grupos: c["cognito:groups"] || [] };
}

export const tieneGrupo = (g) => usuarioActual()?.grupos.includes(g) || false;

export function cerrarSesion() {
  if (C()?.entornoLocal) return cerrarSesionLocal();
  localStorage.removeItem(LLAVE);
  const p = new URLSearchParams({ client_id: C().clientId, logout_uri: `${location.origin}/index.html` });
  location.href = `https://${C().cognitoDominio}/logout?${p}`;
}
