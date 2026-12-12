export function metrica(nombre) {
  console.log(JSON.stringify({
    _aws: {
      Timestamp: Date.now(),
      CloudWatchMetrics: [{ Namespace: "CanchaGo/Negocio", Dimensions: [["Proyecto"]], Metrics: [{ Name: nombre, Unit: "Count" }] }],
    },
    Proyecto: process.env.PROYECTO || "cancha-go",
    [nombre]: 1,
  }));
}
