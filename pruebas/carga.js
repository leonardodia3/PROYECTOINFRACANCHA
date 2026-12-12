// Prueba de carga con k6: 500 usuarios simultáneos (capacidad de diseño), ~85 peticiones por segundo.
// Uso: k6 run -e URL=https://<dominio-o-cloudfront> -e CIUDAD=trujillo pruebas/carga.js
import http from "k6/http";
import { check, sleep } from "k6";

const URL = __ENV.URL;
if (!URL || !/^https?:\/\//.test(URL)) throw new Error("Indica una URL válida en -e URL=...");
if (__ENV.CARGA_AUTORIZADA !== "SI") throw new Error("Este escenario de 300/500 usuarios requiere revisión de costos y autorización. Después usa -e CARGA_AUTORIZADA=SI.");
const CIUDAD = __ENV.CIUDAD || "trujillo";

export const options = {
  stages: [
    { duration: "2m", target: 300 }, // pico esperado
    { duration: "3m", target: 300 },
    { duration: "2m", target: 500 }, // capacidad de diseño
    { duration: "3m", target: 500 },
    { duration: "1m", target: 0 },
  ],
  thresholds: {
    http_req_duration: ["p(95)<1500"], // igual que la alarma de latencia p95
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
  },
};

export function setup() {
  const r = http.get(`${URL}/api/canchas?ciudad=${CIUDAD}`);
  const canchas = r.json("canchas") || [];
  if (!canchas.length) throw new Error("No hay canchas en esa ciudad para probar");
  return { canchas };
}

export default function ({ canchas }) {
  const c = canchas[Math.floor(Math.random() * canchas.length)];
  const fecha = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  check(http.get(`${URL}/api/canchas?ciudad=${CIUDAD}`), { "búsqueda 200": (r) => r.status === 200 });
  sleep(6);
  check(http.get(`${URL}/api/disponibilidad?complejoId=${c.complejoId}&canchaId=${c.canchaId}&fecha=${fecha}`), { "disponibilidad 200": (r) => r.status === 200 });
  sleep(6); // en promedio, una petición cada 6 s por usuario; 500 usuarios ≈ 83 req/s
}
