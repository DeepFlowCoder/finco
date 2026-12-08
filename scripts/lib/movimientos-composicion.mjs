// movimientos-composicion — clasificador por ANCLA + composición declarada (SPEC-F2§B3b).
//
// El diagnóstico (recibo 0057 + tmp) probó que la sobre-captura de movimientos amex es
// COMPUESTA y SEMÁNTICA: 520/576 filas tienen silueta limpia DD|TXT|IMPORTE; a `esMovimiento`
// no le falta forma, le falta CONTEXTO. Cada fila capturada se clasifica por su ANCLA (clase
// leak-safe) y el perfil declara una TABLA DE COMPOSICIÓN: por clase → incluir con firma F |
// excluir. Nada de reglas por-archivo; una clase sin regla ⇒ NO-VERIFICABLE honesto.
//
// LEAK-SAFE: clases + firmas + conteos + DIRECCIONES; jamás el texto/monto/fecha de una fila.

/**
 * Clasifica una fila por su ancla: la PRIMERA regla cuyo `ancla` matchea; una regla con
 * `ancla: null` es el default (catch-all declarado). Sin match y sin default ⇒ "sin-clasificar"
 * (⇒ NO-VERIFICABLE: el anti-sobreajuste no deja que una clase nueva se cuele como transacción).
 * @returns {{clase, regla}|{clase:"sin-clasificar", regla:null}}
 */
export function clasificar(anclaTexto, reglas) {
  for (const r of reglas) {
    if (r.ancla == null) return { clase: r.clase, regla: r };
    if (r.ancla.test(anclaTexto)) return { clase: r.clase, regla: r };
  }
  return { clase: "sin-clasificar", regla: null };
}

/**
 * SPEC-F2§B11-SIGNO — la clase de una fila cuya DIRECCIÓN la imprimió el banco en su celda de signo y
 * ninguna ancla la nombra. El nombre dice las dos cosas: qué es (abono o cargo) y por qué se sabe
 * (por el signo, no por el vocabulario). Una clase por dirección: cada clase tiene UNA firma.
 */
export const CLASE_POR_SIGNO = Object.freeze({ 1: "abono-por-signo", [-1]: "cargo-por-signo" });

/** El motivo con que una composición se NIEGA cuando el signo impreso y el ancla dicen lo contrario. */
export const SIGNO_CONTRADICE_ANCLA = "signo-contradice-ancla";

/**
 * Aplica la composición a las filas crudas `{centavos, ancla, ...}`. Cada fila:
 *  - `incluir` con `firma` (+1 crédito · −1 cargo) ⇒ va a `incluidas` con `monto_centavos` firmado;
 *  - `excluir` ⇒ va a `excluidas` (contada CON NOMBRE, no desaparece en silencio);
 *  - `sin-clasificar` ⇒ el estado entero es NO-VERIFICABLE (verificable:false).
 *
 * SPEC-F2§B11-SIGNO — con `firmasDeSigno` (el perfil lo declara: qué firma lleva cada glifo de su
 * celda de signo), una fila que trae `signo` legible lo usa así, y el ORDEN es la decisión:
 *  - EL ANCLA SE CORROBORA, NO SE PISA: una fila que un ancla clasificó y cuyo signo dice la firma
 *    CONTRARIA no se resuelve en silencio para ningún lado — la composición entera se NIEGA con
 *    `signo-contradice-ancla` y las refs de esas filas. Son dos lecturas del mismo documento que se
 *    contradicen, y ninguna de las dos tiene autoridad para callar a la otra. MEDIDO: 0 de 829 filas
 *    (25 estados) traen esa contradicción, y 25 de 25 abonos con ancla traen su `-`.
 *  - EL DEFAULT CEDE AL SIGNO: una fila que cayó al default (`ancla: null`) y cuyo signo dice la firma
 *    contraria toma la del signo, en la clase `CLASE_POR_SIGNO[firma]`. El default es una apuesta
 *    («lo que no se nombra es cargo»); el signo es lo que el banco imprimió.
 *  - SIN SIGNO LEGIBLE (o sin `firmasDeSigno`), la fila se compone exactamente como siempre.
 * Una fila EXCLUIDA no se toca: el signo dice la dirección de un movimiento, no si es uno.
 *
 * @returns {{verificable, motivo?, incluidas, excluidas, porClase, conflictos?}}
 */
export function componer(crudas, reglas, { firmasDeSigno = null } = {}) {
  const incluidas = [];
  const excluidas = [];
  const conflictos = [];
  const porClase = {}; // clase -> { n, accion, firma? }
  for (const c of crudas) {
    const { clase: claseAncla, regla } = clasificar(c.ancla, reglas);
    if (regla == null) {
      return { verificable: false, motivo: "clase-sin-regla", incluidas: [], excluidas: [], porClase, claseSinRegla: claseAncla };
    }
    let clase = claseAncla;
    let firma = regla.firma ?? null;
    const firmaDelSigno = firmasDeSigno && c.signo != null ? firmasDeSigno[c.signo] : undefined;
    if (regla.accion !== "excluir" && (firmaDelSigno === 1 || firmaDelSigno === -1) && firmaDelSigno !== regla.firma) {
      if (regla.ancla != null) { conflictos.push(c.ref ?? null); continue; }
      clase = CLASE_POR_SIGNO[firmaDelSigno];
      firma = firmaDelSigno;
    }
    porClase[clase] = porClase[clase] || { n: 0, accion: regla.accion, firma };
    porClase[clase].n += 1;
    if (regla.accion === "excluir") { excluidas.push({ ...c, clase }); continue; }
    // `por_ancla`: la clase la dio un ANCLA (true) o el default del perfil (`ancla: null`, false).
    // Leak-safe (un booleano); lo consume el carril manual para aprender la FORMA de una dirección
    // mal leída — ¿falta un ancla, o el ancla se equivocó? (SPEC-F2§MANUAL). Una fila cuya dirección
    // la dio el SIGNO no la dio un ancla: sigue en `false`, y `por_signo` dice quién fue.
    incluidas.push({ ...c, clase, por_ancla: regla.ancla != null,
      ...(clase !== claseAncla ? { por_signo: true } : {}), monto_centavos: c.centavos * firma });
  }
  if (conflictos.length) {
    return { verificable: false, motivo: SIGNO_CONTRADICE_ANCLA, incluidas: [], excluidas: [], porClase, conflictos };
  }
  return { verificable: true, incluidas, excluidas, porClase };
}

/**
 * Σ del detalle POR LADO, en magnitud: los cargos (montos negativos) y los pagos/abonos
 * (positivos), con cuántas filas trae cada uno. Es la ÚNICA suma por lado del repo: la usan el
 * sub-chequeo de abajo y el instrumento de medición (`fill-rate.mjs`). Dos sumas del mismo hecho
 * se separan, y la que se queda atrás es la que un día dice «cuadra» sobre un lado que falta.
 * Devuelve centavos: quien la llama NO los publica (el sub-chequeo rinde direcciones; el
 * instrumento, porcentajes).
 * @returns {{cargos:number, pagos:number, nCargos:number, nPagos:number}}
 */
export function sumasPorLado(incluidas = []) {
  let cargos = 0, pagos = 0, nCargos = 0, nPagos = 0;
  for (const f of incluidas) {
    if (f.monto_centavos < 0) { cargos -= f.monto_centavos; nCargos += 1; }
    else if (f.monto_centavos > 0) { pagos += f.monto_centavos; nPagos += 1; }
  }
  return { cargos, pagos, nCargos, nPagos };
}

/**
 * Sub-chequeo de composición (va al recibo). Σ de cargos-detalle vs `nuevos_cargos` y Σ de
 * pagos-detalle vs `pagos` del resumen — sólo DIRECCIÓN (cuadra/sobra/falta), leak-safe. La
 * identidad interna (recibo 0057) probó que `nuevos_cargos` es el total COMPLETO de cargos; este
 * sub-chequeo es el que DECIDE si una clase (p. ej. cargo-financiero) está dentro o fuera.
 */
export function subChequeoComposicion(incluidas, totales) {
  const dir = (d) => (d === 0 ? "cuadra" : d > 0 ? "sobra" : "falta");
  const { cargos, pagos } = sumasPorLado(incluidas);
  return {
    cargosDetalle_vs_nuevosCargos: totales && totales.cargos != null ? dir(cargos - totales.cargos) : "sin-total",
    pagosDetalle_vs_pagosResumen: totales && totales.pagos != null ? dir(pagos - totales.pagos) : "sin-total",
  };
}

/**
 * ¿La composición cierra POR LOS DOS LADOS? La lectura del sub-chequeo vive acá, junto a quien
 * lo computa: es su vocabulario (`cuadra`/`sobra`/`falta`/`sin-total`) el que se está juzgando, y
 * una segunda lectura en el consumidor se separaría de esta.
 *
 * POR QUÉ HACE FALTA, y por qué el NETO no alcanza. `verificarContraTotales` compara Σ de los
 * montos contra `−cargos + pagos`: un NETO. Llamando A = (Σcargos-detalle − cargos-bloque) y
 * B = (Σpagos-detalle − pagos-bloque), ese neto es exactamente `B − A`. Así que **un mes en el
 * que los dos lados están mal por la MISMA cantidad tiene neto CERO** y pasa como si cuadrara.
 * Medido el 2026-09-08 sobre un mes real: neto exacto, los dos lados `falta`, veredicto `ok`.
 *
 * Corolario que hace innecesaria toda regla más fina: con el neto ya en cero, A = B, así que los
 * dos lados divergen SIEMPRE en la misma dirección y por la misma magnitud. "Bloquear sólo
 * cuando los dos divergen en el mismo sentido" y "exigir que los dos cierren" son, ahí, la misma
 * regla. No hay un tercer caso que acotar.
 *
 * `sin-total` NO es un pase: es que no se pudo mirar ese lado (la distinción `ciego`/`vacía` de
 * siempre). Y no es simétrico con el neto — `verificarContraTotales` lee un total ausente como
 * `?? 0`, o sea AFIRMA que ese lado suma cero. Quien no pudo medir un lado no puede decir que
 * cierra.
 *
 * @param {{cargosDetalle_vs_nuevosCargos:string, pagosDetalle_vs_pagosResumen:string}} sub
 * @returns {{ok:boolean, motivo?:string, cargos:string|null, pagos:string|null}}
 */
export function ladosDelSubChequeo(sub) {
  const cargos = sub?.cargosDetalle_vs_nuevosCargos ?? null;
  const pagos = sub?.pagosDetalle_vs_pagosResumen ?? null;
  if (cargos == null || pagos == null || cargos === "sin-total" || pagos === "sin-total") {
    return { ok: false, motivo: "composicion-sin-total-por-lado", cargos, pagos };
  }
  if (cargos !== "cuadra" || pagos !== "cuadra") {
    return { ok: false, motivo: "composicion-no-cuadra-por-lados", cargos, pagos };
  }
  return { ok: true, cargos, pagos };
}

/**
 * SPEC-F2§B3d — canario CR: el documento marca sus créditos con "CR". Si hay marcadores CR pero
 * MENOS filas clasificadas como crédito (pago/crédito + credito-diferimiento), un ancla dejó de
 * matchear — se avisa en el dry-run en vez de morir en silencio. `divergencia` = los conteos no
 * coinciden. LEAK-SAFE: dos conteos.
 * @param nCR marcadores "CR" del documento (sin la leyenda) · nCreditos filas clasificadas crédito
 */
export function canarioCR(nCR, nCreditos) {
  return { nCR, nCreditos, divergencia: nCR !== nCreditos };
}

/**
 * Implements: SPEC-F2§B5 — el canario CR REFINADO. Recibe los marcadores YA clasificados por
 * `clasificarMarcadoresCR` (pdf-estado) y decide la ALARMA con precisión: sólo un
 * `credito_no_capturado` (fila CR con importe que esMovimiento rechazó) es ⚠. Los `huerfano`
 * (marcadores desnudos que agruparFilas separó) y `en_movimiento` (CR dentro de una fila ya
 * capturada) se INFORMAN, no alarman. Mata el `nCR≠nCred` que gritaba +N cada mes (número que
 * se queja de más) sin dejar de cazar el crédito real perdido. LEAK-SAFE: conteos + booleano.
 * @param {{huerfano, credito_no_capturado, en_movimiento, total}} marcadores
 * @param {number} nCreditos  filas clasificadas crédito (contexto)
 */
export function canarioMarcadoresCR(marcadores, nCreditos) {
  const m = marcadores || {};
  return {
    huerfano: m.huerfano ?? 0,
    credito_no_capturado: m.credito_no_capturado ?? 0,
    en_movimiento: m.en_movimiento ?? 0,
    nCreditos,
    alarma: (m.credito_no_capturado ?? 0) > 0,
  };
}
