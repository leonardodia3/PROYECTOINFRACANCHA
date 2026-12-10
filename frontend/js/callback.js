import { completarInicioSesion } from "./auth.js";

try {
  location.replace(await completarInicioSesion());
} catch (e) {
  const p = document.getElementById("estado");
  p.className = "error";
  p.textContent = `${e.message}. `;
  const a = document.createElement("a");
  a.href = "/index.html";
  a.textContent = "Volver al inicio";
  p.append(a);
}
