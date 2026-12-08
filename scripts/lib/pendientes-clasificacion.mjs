// PP1: cobertura de categorías, separada de la puesta a punto. PURO; recibe las filas ya
// categorizadas por el juez existente. Sólo conteos, nunca claves ni detalles de movimientos.
export function pendientesDeClasificacion({ filas = null, sinCategoria = null } = {}) {
  if (filas === null || sinCategoria === null) return null;
  const meses = new Map(), instituciones = new Map();
  const anotar = (mapa, mes, sinCategoria) => {
    const m = mapa.get(mes) ?? { mes, movimientos: 0, sin_categoria: 0 };
    m.movimientos++;
    if (sinCategoria) m.sin_categoria++;
    mapa.set(mes, m);
  };
  for (const f of filas) {
    const mes = f.fecha.slice(0, 7), sin = f.categoria === sinCategoria;
    anotar(meses, mes, sin);
    const porMes = instituciones.get(f.institucion) ?? new Map();
    anotar(porMes, mes, sin);
    instituciones.set(f.institucion, porMes);
  }
  const resumir = (mapa) => [...mapa.values()].sort((a, b) => b.mes.localeCompare(a.mes))
    .map((m) => ({ ...m, pct: m.sin_categoria / m.movimientos * 100 }));
  return { observados: filas.length, meses: resumir(meses),
    por_institucion: [...instituciones].sort(([a], [b]) => a.localeCompare(b))
      .map(([institucion, porMes]) => ({ institucion, meses: resumir(porMes) })) };
}
