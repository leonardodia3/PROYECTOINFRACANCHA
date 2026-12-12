// Service worker de Firebase Cloud Messaging: muestra la notificación aunque la pestaña esté cerrada.
// Al hacer clic, Firebase abre el enlace enviado en webpush.fcm_options.link (Mis reservas).
importScripts("/config.js");
importScripts(
  "https://www.gstatic.com/firebasejs/11.0.2/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/11.0.2/firebase-messaging-compat.js",
);

if (self.CANCHA_CONFIG?.firebase) {
  firebase.initializeApp(self.CANCHA_CONFIG.firebase);
  firebase.messaging();
}
