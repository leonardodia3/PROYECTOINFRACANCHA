// El servidor local valida las credenciales y emite su propia sesión.
const CLAVE = "cancha_sesion_local";
const PATRON = "(?=.*[a-z])(?=.*[0-9]).{8,256}";

export function sesionLocal() {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE));
  } catch {
    return null;
  }
}

async function cuentaLocal(ruta, method, cuerpo) {
  const token = sesionLocal()?.token;
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cuerpo) headers["Content-Type"] = "application/json";
  const r = await fetch(`/api/local/${ruta}`, {
    method, headers, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const datos = await r.json();
  if (!r.ok) throw new Error(datos.error);
  return datos;
}

export async function refrescarLocal() {
  if (!sesionLocal()) return null;
  try {
    const sesion = await cuentaLocal("sesion", "GET");
    sessionStorage.setItem(CLAVE, JSON.stringify(sesion));
    return sesion.token;
  } catch {
    sessionStorage.removeItem(CLAVE);
    return null;
  }
}

export async function cerrarSesionLocal() {
  try {
    await cuentaLocal("sesion", "DELETE");
  } finally {
    sessionStorage.removeItem(CLAVE);
    location.href = "/index.html";
  }
}

function formularioCuenta(registro) {
  return registro ? `
    <h2>Crear cuenta</h2>
    <label>Nombre <input name="nombre" required maxlength="80" autocomplete="name"></label>
    <label>Correo <input name="email" type="email" required maxlength="254" autocomplete="email"></label>
    <label>Contraseña <input name="contrasena" type="password" required minlength="8"
      maxlength="256" pattern="${PATRON}" autocomplete="new-password" aria-describedby="reglas-clave"></label>
    <p id="reglas-clave" class="tenue">Usa al menos 8 caracteres, una letra minúscula y un número.</p>
    <label>Repite la contraseña <input name="confirmacion" type="password" required
      maxlength="256" autocomplete="new-password"></label>
  ` : `
    <h2>Iniciar sesión</h2>
    <label>Correo <input name="email" type="email" required maxlength="254" autocomplete="username"></label>
    <label>Contraseña <input name="contrasena" type="password" required
      maxlength="256" autocomplete="current-password"></label>
  `;
}

export function iniciarSesionLocal(registro) {
  if (document.querySelector("#sesion-local")) return;
  const dialogo = document.createElement("dialog");
  dialogo.id = "sesion-local";
  dialogo.className = "dialogo";
  const form = document.createElement("form");
  form.className = "formulario";
  dialogo.append(form);
  dialogo.addEventListener("close", () => dialogo.remove());

  function mostrar(campos, etiqueta, enviar, reenviar) {
    form.innerHTML = `${campos}<p role="status"></p>
      <div class="acciones">
        <button type="button" class="secundario" data-cerrar>Volver</button>
        ${reenviar ? '<button type="button" class="secundario" data-reenviar>Reenviar código</button>' : ""}
        <button type="submit">${etiqueta}</button>
      </div>`;
    const estado = form.querySelector("[role=status]");
    form.querySelector("[data-cerrar]").onclick = () => dialogo.close();
    const ejecutar = async (boton, accion) => {
      boton.disabled = true;
      estado.textContent = "";
      try {
        await accion();
      } catch (error) {
        estado.className = "error";
        estado.textContent = error.message;
      } finally {
        boton.disabled = false;
      }
    };
    form.onsubmit = (evento) => {
      evento.preventDefault();
      const datos = Object.fromEntries(new FormData(form));
      ejecutar(form.querySelector('[type="submit"]'), () => enviar(datos));
    };
    if (reenviar) {
      const boton = form.querySelector("[data-reenviar]");
      boton.onclick = () => ejecutar(boton, async () => {
        await reenviar();
        estado.className = "tenue";
        estado.textContent = "Código nuevo en la bandeja local.";
      });
    }
    return estado;
  }

  function pedirCodigo(email) {
    mostrar(`<h2>Verifica tu correo</h2>
      <p>El código de 6 dígitos está en la bandeja del servidor local.</p>
      <label>Código <input name="codigo" required inputmode="numeric"
        pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label>`,
    "Verificar", async ({ codigo }) => {
      await cuentaLocal("confirmar", "POST", { email, codigo });
      pedirCuenta(false, email, "Correo verificado. Ya puedes iniciar sesión.");
    }, () => cuentaLocal("reenviar", "POST", { email }));
    form.elements.codigo.focus();
  }

  function pedirCuenta(esRegistro, email = "", mensaje = "") {
    const estado = mostrar(formularioCuenta(esRegistro), esRegistro ? "Crear cuenta" : "Entrar", async (datos) => {
      if (esRegistro && datos.contrasena !== datos.confirmacion) {
        throw new Error("Las contraseñas deben coincidir");
      }
      const resultado = await cuentaLocal(esRegistro ? "registro" : "sesion", "POST", datos);
      if (resultado.requiereConfirmacion) return pedirCodigo(resultado.email);
      sessionStorage.setItem(CLAVE, JSON.stringify(resultado));
      if (resultado.usuario.grupos.includes("admin")) location.href = "/admin.html";
      else if (resultado.usuario.grupos.includes("dueno") && ["/", "/index.html"].includes(location.pathname)) {
        location.href = "/dueno.html";
      } else location.reload();
    });
    form.elements.email.value = email;
    estado.textContent = mensaje;
  }

  pedirCuenta(registro);
  document.body.append(dialogo);
  dialogo.showModal();
}
