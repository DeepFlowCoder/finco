// proyeccion — la caja del hogar mes a mes: entradas − comprometido − vida − cuota.
//
// EL PUNTO (pedido del titular 2026-08-10: "quisiera ver cómo quedarían nuestras
// finanzas mes a mes"): una tabla donde la ÚLTIMA columna es la caja acumulada,
// y el primer mes en que se pone negativa es EL DATO — ahí se acaba el aire.
//
// Decisiones ancladas a lo que el titular respondió (4ª sesión):
//   - vida = gasto BRUTO del hogar (NO neteaba el ingreso de la pareja) → las
//     entradas SÍ suman el neto de ella aparte, sin doble conteo.
//   - el equity NO es entrada (contar pollos); sólo acelera el repago vía abonos,
//     y eso ya viaja dentro del calendario de cuotas.
//   - el aguinaldo SÍ es entrada (diciembre), neto y prorrateado el primer año.
//
// Funciones puras, sin I/O, centavos enteros. Espejadas en el HTML (anti-deriva).

/**
 * Entradas por mes del hogar.
 * @param {object} p
 * @param {string[]} p.periodos                meses YYYY-MM de la proyección
 * @param {number}   p.netoTitularCentavos       neto mensual modelo (0 = aún sin dato)
 * @param {string}   p.primerMesTitular          mes del primer depósito (YYYY-MM)
 * @param {number}   p.prorrateoPct            % del primer mes (25-sep cubre ~80% de sep)
 * @param {number}   p.netoParejaCentavos      neto observado de la pareja (activo desde ya)
 * @param {Array<{mes:string, centavos:number, etiqueta:string}>} p.extras  aguinaldos etc.
 */
/** Las etiquetas internas `aguinaldo-titular` y `aguinaldo-pareja` (claves que se comparan) se MUESTRAN con el nombre de quien las cobra. */
const etiquetaVisible = (etiqueta, titular, pareja) => String(etiqueta).replace(/^aguinaldo-titular/, `aguinaldo-${titular}`).replace(/^aguinaldo-pareja$/, `aguinaldo-${pareja}`);

export function armarEntradas({ periodos = [], netoTitularCentavos = 0, primerMesTitular, prorrateoPct = 100, netoParejaCentavos = 0, extras = [], nombreTitular = "titular", nombrePareja = "pareja" }) {
  for (const [k, v] of Object.entries({ netoTitularCentavos, netoParejaCentavos })) {
    if (!Number.isInteger(v) || v < 0) return { ok: false, motivo: `${k}-invalido` };
  }
  if (!Number.isFinite(prorrateoPct) || prorrateoPct < 0 || prorrateoPct > 100) return { ok: false, motivo: "prorrateo-invalido" };
  if (netoTitularCentavos > 0 && !/^\d{4}-\d{2}$/.test(String(primerMesTitular))) return { ok: false, motivo: "primer-mes-invalido" };
  // Implements: SPEC-DP§P8 — además de `centavos`/`notas`, cada mes lleva `desglose`
  // [{etiqueta, centavos}]: el renglón por origen del pivot. INVARIANTE: Σ desglose == centavos.
  // Aditivo — `notas` (que consume la tabla existente) queda intacta.
  const porMes = {};
  for (const p of periodos) porMes[p] = { centavos: 0, notas: [], desglose: [] };
  const suma = (p, etiqueta, c) => { porMes[p].centavos += c; porMes[p].desglose.push({ etiqueta, centavos: c }); };
  for (const p of periodos) {
    if (netoParejaCentavos > 0) { suma(p, `neto ${nombrePareja}`, netoParejaCentavos); porMes[p].notas.push(nombrePareja); }
    if (netoTitularCentavos > 0 && p >= primerMesTitular) {
      const primero = p === primerMesTitular;
      const c = primero ? Math.round(netoTitularCentavos * prorrateoPct / 100) : netoTitularCentavos;
      suma(p, primero ? `neto ${nombreTitular} ×${prorrateoPct}%` : `neto ${nombreTitular}`, c);
      porMes[p].notas.push(primero ? `${nombreTitular} ×${prorrateoPct}%` : nombreTitular);
    }
  }
  for (const e of extras) {
    if (!e || !/^\d{4}-\d{2}$/.test(String(e.mes)) || !Number.isInteger(e.centavos) || e.centavos < 0) return { ok: false, motivo: "extra-invalido" };
    if (porMes[e.mes]) { const ver = etiquetaVisible(e.etiqueta || "extra", nombreTitular, nombrePareja); suma(e.mes, ver, e.centavos); porMes[e.mes].notas.push(ver); }
  }
  return { ok: true, porMes };
}

// Implements: SPEC-DP§P3 — el aguinaldo de la pareja pasa de sesgo conservador ACCIDENTAL a
// DECLARADO. El monto es NETO, lo lee el dueño del recibo de ella (cero infraestructura, como
// decidió la 6ª). Entra como extra de CADA diciembre del horizonte (mecanismo `extras` ya
// existente), etiqueta `aguinaldo-pareja`. Ausente (0) ⇒ NO devuelve extras y el caller lo DICE
// ("aguinaldo pareja: no contado"): el sesgo queda declarado, no escondido. Negativo ⇒ inválido
// (armarEntradas ya revienta un extra con centavos<0; acá lo cortamos antes para no fabricar
// diciembres con basura). Diciembre = mes que termina en "-12" dentro de los periodos dados.
export const ETIQUETA_AGUINALDO_PAREJA = "aguinaldo-pareja";
export function extrasAguinaldoPareja({ periodos = [], netoCentavos = 0 }) {
  if (!Number.isInteger(netoCentavos) || netoCentavos < 0) return [];
  if (netoCentavos === 0) return [];
  const out = [];
  for (const p of periodos) {
    if (/^\d{4}-12$/.test(String(p))) out.push({ mes: p, centavos: netoCentavos, etiqueta: ETIQUETA_AGUINALDO_PAREJA });
  }
  return out;
}

// Implements: SPEC-DP§P7 — la FUENTE del abono. Un abono `externa` es dinero que HOY no está en
// `--efectivo` ni en ninguna entrada del modelo (deuda por cobrar, reembolso, equity): su ORIGEN
// entra a caja como ENTRADA del mismo mes (etiqueta `abono-fondeo-externo`) — así el abono NO
// castiga doble (sale al préstamo pero su fondeo entró). Neto caja CERO en su mes, saldo baja.
// Un abono `caja` sale de la caja proyectada (comportamiento actual) y NO genera entrada. El
// hallazgo real: abonos recupero+reembolso hundían la proyección en rojo ARTEFACTO porque el
// origen externo no entraba. Sólo `externa` produce extras; `caja` (y cualquier otra) devuelve [].
export const ETIQUETA_FONDEO_EXTERNO = "abono-fondeo-externo";
export function extrasDeAbonosExternos(abonos = []) {
  const out = [];
  for (const a of abonos) {
    if (!a || a.fuente !== "externa") continue;
    if (!/^\d{4}-\d{2}$/.test(String(a.mes)) || !Number.isInteger(a.centavos) || a.centavos <= 0) continue;
    out.push({ mes: a.mes, centavos: a.centavos, etiqueta: ETIQUETA_FONDEO_EXTERNO });
  }
  return out;
}

// Implements: SPEC-DP§P3 enmienda 2 — % a destinar por aguinaldo ⇒ abono AUTOMÁTICO al préstamo.
// El aguinaldo entero SIGUE entrando a caja (es entrada de su diciembre); el % destinado genera un
// abono al préstamo ese mismo mes = Σ(pct_titular × aguinaldo-titular-neto + pct_pareja × aguinaldo-
// pareja-neto), sobre el prorrateado cuando aplique (el neto ya viene prorrateado en el extra). Es
// fuente `caja` POR CONSTRUCCIÓN (el aguinaldo ya es entrada; externa sería doble conteo — §P7). Se
// deriva de los EXTRAS ya armados (fuente única de los aguinaldos), leyendo sus etiquetas: titular =
// `aguinaldo-titular*`, pareja = `aguinaldo-pareja`. Guards: pct fuera de 0-100 ⇒ inválido con nombre;
// pct>0 sobre un aguinaldo NO declarado ⇒ `destino-sin-aguinaldo` (jamás un cero silencioso).
// Cada abono lleva su COMPOSICIÓN (para imprimirla, jamás silenciosa) y es COMPONIBLE con manuales.
//
// SPEC-PL§C3 — `pctPorEtiqueta` es la forma que LEE EL REGISTRO: `{<etiqueta de ingreso>: pct}`,
// con el pct saliendo de `ingreso.pct_destinado_aguinaldo`. Cruza contra los extras cuya etiqueta
// es `aguinaldo-<etiqueta>` (o `aguinaldo-<etiqueta> ×NN%`, el prorrateado del primer año), así
// que los dueños dejan de ser DOS STRINGS HORNEADAS y pasan a ser las etiquetas que el modelo
// tiene. El ancla ` ×` es lo que impide que `aguinaldo-pareja` se coma a `aguinaldo-pareja-2`.
// El camino viejo (`pctTitular`/`pctPareja`, el contrato de SPEC-DP§P3 que el HTML teclea a mano)
// queda intacto al centavo: los dos se pueden componer, y `composicion` sigue trayendo su
// desglose para que ningún abono automático se imprima sin decir de qué está hecho.
export function abonosDeAguinaldo({ extras = [], pctTitular = 0, pctPareja = 0, pctPorEtiqueta = {} } = {}) {
  for (const [k, v] of Object.entries({ pctTitular, pctPareja })) {
    if (!Number.isFinite(v) || v < 0 || v > 100) return { ok: false, motivo: `${k}-invalido` };
  }
  for (const [k, v] of Object.entries(pctPorEtiqueta)) {
    if (!Number.isFinite(v) || v < 0 || v > 100) return { ok: false, motivo: `pct-de-${k}-invalido` };
  }
  const titularPorMes = {}, parejaPorMes = {};
  const porEtiqueta = {}; // etiqueta → {mes: centavos}
  let hayTitular = false, hayPareja = false;
  const etiquetas = Object.keys(pctPorEtiqueta);
  // Un extra que `pctPorEtiqueta` RECLAMA no vuelve a entrar por el camino viejo: los dos
  // sumarían el mismo aguinaldo dos veces con etiqueta `titular`/`pareja`. Si además el pct viejo
  // está puesto, `hayTitular`/`hayPareja` quedan en falso y sale `destino-sin-aguinaldo` — dos
  // fuentes del mismo % se RECHAZAN, no se promedian ni se eligen a ojo.
  const reclamada = (et) => etiquetas.some((k) => et === `aguinaldo-${k}` || et.startsWith(`aguinaldo-${k} ×`));
  for (const e of extras) {
    if (!e || !/^\d{4}-\d{2}$/.test(String(e.mes)) || !Number.isInteger(e.centavos)) continue;
    const et = String(e.etiqueta || "");
    if (reclamada(et)) {
      for (const k of etiquetas) {
        const exacto = `aguinaldo-${k}`;
        if (et === exacto || et.startsWith(`${exacto} ×`)) {
          if (!porEtiqueta[k]) porEtiqueta[k] = {};
          porEtiqueta[k][e.mes] = (porEtiqueta[k][e.mes] || 0) + e.centavos;
        }
      }
      continue;
    }
    if (et.startsWith("aguinaldo-titular")) { titularPorMes[e.mes] = (titularPorMes[e.mes] || 0) + e.centavos; hayTitular = true; }
    else if (et === "aguinaldo-pareja") { parejaPorMes[e.mes] = (parejaPorMes[e.mes] || 0) + e.centavos; hayPareja = true; }
  }
  if (pctTitular > 0 && !hayTitular) return { ok: false, motivo: "destino-sin-aguinaldo" };
  if (pctPareja > 0 && !hayPareja) return { ok: false, motivo: "destino-sin-aguinaldo" };
  for (const k of etiquetas) {
    if (pctPorEtiqueta[k] > 0 && !porEtiqueta[k]) return { ok: false, motivo: "destino-sin-aguinaldo", etiqueta: k };
  }
  const meses = [...new Set([
    ...Object.keys(titularPorMes), ...Object.keys(parejaPorMes),
    ...etiquetas.flatMap((k) => Object.keys(porEtiqueta[k] || {})),
  ])].sort();
  const abonos = [];
  for (const mes of meses) {
    const titularCentavos = Math.round((titularPorMes[mes] || 0) * pctTitular / 100);
    const parejaCentavos = Math.round((parejaPorMes[mes] || 0) * pctPareja / 100);
    const porDueno = {};
    let deRegistro = 0;
    for (const k of etiquetas) {
      const c = Math.round(((porEtiqueta[k] || {})[mes] || 0) * pctPorEtiqueta[k] / 100);
      if (c > 0) { porDueno[k] = c; deRegistro += c; }
    }
    const total = titularCentavos + parejaCentavos + deRegistro;
    if (total > 0) {
      // `porDueno` sólo aparece cuando el registro aportó algo: sin él la composición queda
      // BYTE A BYTE como la de SPEC-DP§P3, que es un contrato ya enviado y espejado.
      const composicion = { pctTitular, pctPareja, titularCentavos, parejaCentavos };
      if (Object.keys(porDueno).length) composicion.porDueno = porDueno;
      abonos.push({ mes, centavos: total, fuente: "caja", composicion });
    }
  }
  return { ok: true, abonos };
}

/**
 * La tabla de caja. `meses` es el comprometido del modelo (horneado);
 * `cuotasPorMes` viene del calendario del escenario elegido (cuota + abonos).
 *
 * Implements: SPEC-PL§C5 — la vida deja de ser un escalar para todo el horizonte:
 * `vida_efectiva(mes) = vidaMensualCentavos − reduccionVidaPorMes[mes]`. La reducción la
 * DERIVAN las prestaciones `reduce-vida` registradas (vales, despensa), y por eso viaja
 * como reducción y no como una vida-por-mes ya resuelta: así la fila conserva la
 * derivación entera (`vidaBaseCentavos` − `vidaReduccionCentavos`) y la salida puede
 * IMPRIMIRLA. Una vida-por-mes opaca invitaría a lo que §C5 prohíbe: restar los vales a
 * mano ADEMÁS de declararlos, o sea el doble descuento.
 *
 * ADITIVO: sin `reduccionVidaPorMes` la salida es idéntica al centavo a la de antes.
 *
 * GUARD: una reducción que se come la vida entera se RECHAZA (`reduccion-vida-excede-vida`)
 * en vez de acotarse en cero. Una vida negativa sería un hogar que GANA por existir —
 * mentira en la dirección optimista—; y una vida que los vales cubren por completo
 * significa que la vida declarada está mal, no que el mes salga gratis.
 */
export function proyectar({ meses = [], cajaInicialCentavos, entradasPorMes = {}, vidaMensualCentavos, cuotasPorMes = {}, reduccionVidaPorMes = {} }) {
  if (!Array.isArray(meses) || meses.length === 0) return { ok: false, motivo: "meses-vacios" };
  if (!Number.isInteger(cajaInicialCentavos)) return { ok: false, motivo: "caja-inicial-invalida" };
  if (!Number.isInteger(vidaMensualCentavos) || vidaMensualCentavos < 0) return { ok: false, motivo: "vida-invalida" };
  const filas = [];
  let caja = cajaInicialCentavos;
  let primerMesNegativo = null;
  for (const m of meses) {
    if (!/^\d{4}-\d{2}$/.test(String(m.periodo)) || !Number.isInteger(m.centavos)) return { ok: false, motivo: "mes-malformado" };
    const ent = entradasPorMes[m.periodo];
    const entradas = ent ? ent.centavos : 0;
    const cuota = cuotasPorMes[m.periodo] || 0;
    const reduccion = reduccionVidaPorMes[m.periodo] || 0;
    if (!Number.isInteger(entradas) || !Number.isInteger(cuota) || cuota < 0) return { ok: false, motivo: "mes-malformado" };
    if (!Number.isInteger(reduccion) || reduccion < 0) return { ok: false, motivo: "reduccion-vida-invalida" };
    if (reduccion > vidaMensualCentavos) return { ok: false, motivo: "reduccion-vida-excede-vida" };
    const vida = vidaMensualCentavos - reduccion;
    const flujo = entradas - m.centavos - vida - cuota;
    caja += flujo;
    if (caja < 0 && primerMesNegativo === null) primerMesNegativo = m.periodo;
    filas.push({
      periodo: m.periodo,
      entradasCentavos: entradas,
      notas: ent ? ent.notas : [],
      comprometidoCentavos: m.centavos,
      vidaCentavos: vida,
      vidaBaseCentavos: vidaMensualCentavos,
      vidaReduccionCentavos: reduccion,
      cuotaCentavos: cuota,
      flujoCentavos: flujo,
      cajaCentavos: caja,
    });
  }
  return { ok: true, filas, primerMesNegativo, cajaFinalCentavos: caja };
}

// Implements: SPEC-DP§P8 — el pivot rubros×meses: PIVOTEA los desgloses ya existentes (entradas por
// etiqueta de armarEntradas · comprometido por etiqueta de desgloseDelMes) a filas=rubro,
// columnas=mes, y expone flujo/caja/saldo. NO recalcula ninguna suma: reorganiza lo que la tabla ya
// afirma. Los rubros se DERIVAN de las etiquetas (jamás hardcodeados — regla §P4). Identidades que
// el test afirma (número que no se queja): Σrubros-entradas[mes] == entradas de la tabla · Σrubros-
// comprometido[mes] == totalDelMes · flujo == entradas − comprometido − vida − cuota (== proyectar).
// `cajaPorMes`/`saldoPorMes` (de §P6) entran ya calculados. ADITIVO: no toca proyectar ni la tabla.
// SPEC-PL§C5 — `reduccionVidaPorMes` entra también acá para que la identidad que el test afirma
// (flujo == entradas − comprometido − vida − cuota, IGUAL que `proyectar`) siga en pie con vida
// efectiva por mes. `vidaPorMes` sale ya resuelta para que el renglón "vida" del pivot no vuelva
// a restar por su cuenta: un segundo lugar restando lo mismo es el doble descuento de §C5.
export function armarPivot({ meses = [], entradasPorMes = {}, vidaMensualCentavos = 0, cuotasPorMes = {}, cajaPorMes = {}, saldoPorMes = {}, reduccionVidaPorMes = {} }) {
  if (!Array.isArray(meses) || meses.length === 0) return { ok: false, motivo: "meses-vacios" };
  const periodos = meses.map((m) => m.periodo);
  const pivotar = (paresPorClave) => {
    const orden = [], mapa = {};
    for (const { clave, mes, centavos } of paresPorClave) {
      if (!(clave in mapa)) { mapa[clave] = {}; orden.push(clave); }
      mapa[clave][mes] = (mapa[clave][mes] || 0) + centavos;
    }
    return orden.map((clave) => ({ etiqueta: clave, porMes: mapa[clave] }));
  };
  const paresEntradas = [], paresComprometido = [];
  for (const p of periodos) {
    for (const d of (entradasPorMes[p] && entradasPorMes[p].desglose) || []) paresEntradas.push({ clave: d.etiqueta, mes: p, centavos: d.centavos });
  }
  for (const m of meses) {
    for (const d of m.desglose || []) paresComprometido.push({ clave: d.etiqueta, mes: m.periodo, centavos: d.centavos });
  }
  const rubrosEntradas = pivotar(paresEntradas);
  const rubrosComprometido = pivotar(paresComprometido);
  const entradasTotal = {}, comprometidoTotal = {}, flujoPorMes = {}, vidaPorMes = {};
  for (const m of meses) {
    const p = m.periodo;
    const ent = entradasPorMes[p] ? entradasPorMes[p].centavos : 0;
    const cuota = cuotasPorMes[p] || 0;
    const vida = vidaMensualCentavos - (reduccionVidaPorMes[p] || 0);
    entradasTotal[p] = ent;
    comprometidoTotal[p] = m.centavos;
    vidaPorMes[p] = vida;
    flujoPorMes[p] = ent - m.centavos - vida - cuota;
  }
  return {
    ok: true, periodos, rubrosEntradas, rubrosComprometido,
    entradasTotal, comprometidoTotal, vidaMensualCentavos, vidaPorMes, cuotasPorMes,
    flujoPorMes, cajaPorMes, saldoPorMes,
  };
}
