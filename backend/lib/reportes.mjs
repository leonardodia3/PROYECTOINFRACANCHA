// Resumen de reservas usado por los reportes del dueño y del administrador.
export function resumen(items) {
  const r = { total: items.length, confirmadas: 0, canceladas: 0, noShow: 0, presenciales: 0, web: 0, ingresosEstimados: 0, porCancha: {} };
  for (const x of items) {
    if (x.estado === "CONFIRMADA") { r.confirmadas++; r.ingresosEstimados += Number(x.precio) || 0; }
    if (x.estado === "CANCELADA") r.canceladas++;
    if (x.estado === "NO_SHOW") r.noShow++;
    if (x.origen === "PRESENCIAL") r.presenciales++; else r.web++;
    const k = x.canchaNombre || x.canchaId;
    r.porCancha[k] = r.porCancha[k] || { reservas: 0, ingresos: 0 };
    if (x.estado === "CONFIRMADA") { r.porCancha[k].reservas++; r.porCancha[k].ingresos += Number(x.precio) || 0; }
  }
  return r;
}
