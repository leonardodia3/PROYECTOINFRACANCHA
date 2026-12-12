// Notificaciones push con Firebase Cloud Messaging (SDK de Firebase, no es un framework).
// El token del navegador se registra en SNS a través de PUT /api/perfil/push.
import { api } from "./api.js";
import { aviso } from "./ui.js";

const VERSION = "11.0.2";
let messagingPromesa;

export const pushSoportado = () => self.CANCHA_CONFIG?.entornoLocal ||
  (Boolean(self.CANCHA_CONFIG?.firebase && self.CANCHA_CONFIG?.vapidKey) &&
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window);

async function obtenerMessaging() {
  messagingPromesa ??= (async () => {
    const registro = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
    const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${VERSION}/firebase-app.js`);
    const m = await import(`https://www.gstatic.com/firebasejs/${VERSION}/firebase-messaging.js`);
    const app = initializeApp(self.CANCHA_CONFIG.firebase);
    return { messaging: m.getMessaging(app), m, registro };
  })();
  return messagingPromesa;
}

export async function activarPush() {
  if (self.CANCHA_CONFIG?.entornoLocal) return api("PUT", "/perfil/push", { token: "local" });
  if (!pushSoportado()) throw new Error("Tu navegador no admite notificaciones push");
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") throw new Error("No diste permiso para las notificaciones");
  const { messaging, m, registro } = await obtenerMessaging();
  const token = await m.getToken(messaging, { vapidKey: self.CANCHA_CONFIG.vapidKey, serviceWorkerRegistration: registro });
  await api("PUT", "/perfil/push", { token });
  await escucharEnPrimerPlano();
}

export async function desactivarPush() {
  await api("DELETE", "/perfil/push");
  if (self.CANCHA_CONFIG?.entornoLocal) return;
  try {
    const { messaging, m } = await obtenerMessaging();
    await m.deleteToken(messaging);
  } catch {
    // si Firebase no carga, basta con haber quitado el endpoint de SNS
  }
}

// Con la página abierta, Firebase no muestra la notificación del sistema: se muestra un aviso en pantalla
export async function escucharEnPrimerPlano() {
  const { messaging, m } = await obtenerMessaging();
  m.onMessage(messaging, (p) => aviso(`${p.notification?.title}: ${p.notification?.body}`));
}
