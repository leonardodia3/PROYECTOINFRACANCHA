// Llamadas a la API (/api/* pasa por CloudFront hacia API Gateway) con el JWT de Cognito.
import { tokenAcceso, iniciarSesion } from "./auth.js";

const nunca = () => new Promise(() => {}); // la página se está redirigiendo al login

export async function api(metodo, ruta, cuerpo, { requiereSesion = true } = {}) {
  const headers = {};
  const token = await tokenAcceso();
  if (token) headers.Authorization = `Bearer ${token}`;
  else if (requiereSesion) {
    await iniciarSesion();
    return nunca();
  }
  if (cuerpo !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(`/api${ruta}`, { method: metodo, headers, body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined });
  const datos = await r.json().catch(() => ({}));
  if (r.status === 401 && requiereSesion) {
    await iniciarSesion();
    return nunca();
  }
  if (!r.ok) {
    const e = new Error(datos.error || `Error ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return datos;
}

export const publico = (ruta) => api("GET", ruta, undefined, { requiereSesion: false });
