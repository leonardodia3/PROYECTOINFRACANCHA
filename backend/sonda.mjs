// Lambda "sonda" en us-east-2: cada minuto prueba GET /api/health a través de CloudFront
// y publica la métrica CanchaGo/Sonda Disponible (1 = responde, 0 = caída).
import { CloudWatchClient, PutMetricDataCommand } from "@aws-sdk/client-cloudwatch";

const cw = new CloudWatchClient({});

export const handler = async () => {
  let disponible = 0;
  try {
    const r = await fetch(process.env.URL_SALUD, { signal: AbortSignal.timeout(10000) });
    const json = await r.json();
    disponible = r.ok && json.estado === "ok" ? 1 : 0;
  } catch (e) {
    console.error("La web no respondió", e.message);
  }
  await cw.send(new PutMetricDataCommand({
    Namespace: "CanchaGo/Sonda",
    MetricData: [{ MetricName: "Disponible", Value: disponible, Unit: "Count" }],
  }));
  return { disponible };
};
