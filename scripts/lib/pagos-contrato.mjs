// pagos-contrato — el CONTRATO `ModeloPagos` de la vista «Pagos y deuda» (SPEC-tablero§14-C).
//
// QUÉ ES. La frontera entre quien DECIDE (el constructor, `pagos-modelo.mjs`) y quien DIBUJA (la
// terminal hoy, la pantalla en el PR 3). Un objeto JSON puro, sin funciones, versionado, donde:
//   · TODA cifra viaja como `Celda` — `{centavos, estado, fuente, periodo, vigente, motivo, glosa,
//     supuesto}` — y `centavos: null` NO es cero: es «no hay número», con su motivo nombrado;
//   · TODA compuerta viaja como `Compuerta` — la decisión de SPEC-tablero§3 YA TOMADA, como dato.
// La vista no re-evalúa nada (§14-D): lee estos dos tipos y aplica dos reglas.
//
// POR QUÉ UN VALIDADOR Y NO «LO QUE VENGA». La forma implícita del modelo del tablero tolera claves
// ausentes con `?.`, y un campo mal escrito en el constructor se dibuja como hueco sin que nada
// avise. Acá `validarModeloPagos` es FAIL-CLOSED: una celda sin `estado`, una compuerta sin
// `n_evaluados` o un valor fuera de su vocabulario ⇒ rechazo NOMBRADO, jamás un dibujo «con lo que
// haya».
//
// POR QUÉ ES UNA HOJA (no importa nada). La vista importa SÓLO esto y `pagina-local.mjs` (§14-D),
// así que lo que este módulo importe lo importa la vista. Los vocabularios que repiten uno de
// otro módulo (los tres estados de confianza, los niveles de cobertura, los motivos de `cabe`) se
// escriben acá y un TEST los cruza contra su dueño: la igualdad se mide, no se supone.
//
// PRIVACIDAD. `proyectarSinMontos` borra TODA clave `centavos` (y cualquier `*_centavos`) y deja
// `valor_visible:false` — el recurso de `contadorPublicable`: se OMITE la clave, porque una máscara
// es un valor que ya salió. Es lo que imprime la terminal por default, y lo que hace al contrato
// medible con centinelas.

/**
 * Sube cuando un consumidor que hoy funciona dejaría de funcionar. Agregar una clave no la mueve.
 * v2 (PR-2 del plan de salida de deudas): el plan EXIGE `presupuesto`, `escenarios`,
 * `recomendacion` y `saldar_en` — un modelo v1 ya no cumple el contrato, y quien guarde uno lo sabe
 * por el número, no por un rechazo sorpresa.
 * v3 («ya lo pagué», SPEC-finanzas§pago-hecho): el modelo EXIGE `pagos_hechos[]`, el `pagado` y el
 * `queda` del veredicto (y el `pagado` de cada mes y de cada corte), el `pagado` y los `tras_pagos`
 * de cada ficha, y el `pagado_del_mes` de préstamos y necesarios.
 * v4 (D6, M4 de metas): el colchón del plan EXIGE `fuente` (`meta`|`regla`) con su `meta` o su
 * `motivo` glosado, y las celdas `apartado` y `falta_previo`. Las claves de antes no cambian.
 * v5 (T2 de la puesta a punto, «la cuenta, paso a paso», recibo 0390): las tres cifras que el
 * tablero CALCULA de lo que ya tiene —lo que va a deuda al mes de cada escenario, el tope de cada
 * nivel y lo disponible de la ventana de cada nivel— EXIGEN su `traza` (la cuenta con sus
 * operandos, ver `Traza`). Las demás celdas pueden llevarla; ninguna clave de antes cambia.
 */
export const VERSION_MODELO_PAGOS = 5;

// ── Los vocabularios CERRADOS de §14-C ──────────────────────────────────────────────────────

/**
 * De qué clase es una cifra:
 *   · `medido`    — la imprimió un documento, o sale por aritmética EXACTA de cifras impresas (la
 *                   deuda total de un perfil `pngi` es cierre + a meses: la identidad que el
 *                   propio estado imprime);
 *   · `declarado` — la palabra del capitán (una declaración, o un valor del modelo que ningún
 *                   documento confirmó);
 *   · `derivado`  — depende de un SUPUESTO que no es un hecho del documento (una estimación, una
 *                   simulación, un reparto, o una cuenta que mezcla el modelo con lo medido). Lleva
 *                   su `supuesto` en la celda: una estimación sin su derivación a la vista es «una
 *                   opinión con cara de cálculo» (SPEC-finanzas§1, capacidad 4);
 *   · `sin-dato`  — no hay número. Lleva `motivo` y `glosa`.
 */
export const ESTADOS_DE_CELDA = ["medido", "declarado", "derivado", "sin-dato"];
/** De dónde sale el objetivo del colchón del plan (D6): `FUENTES_DEL_COLCHON` de plan-ahorro, cruzado por test. */
export const FUENTES_DEL_COLCHON = ["meta", "regla"];
/** De dónde sale. `modelo` = una columna del ledger del hogar (tarjeta.saldo, prestamo.monto…). */
export const FUENTES_DE_CELDA = ["estado-de-cuenta", "declarado", "modelo", null];
/** El MISMO vocabulario que `ESTADOS_DE_CONFIANZA` (verificacion.mjs) — cruzado por test. */
export const ESTADOS_DE_COMPUERTA = ["confiable", "sin-datos", "no-confiable"];
export const TIPOS_DE_PRECONDICION = ["comando", "declaracion", "conversacion", "ninguna"];
/** Las cuatro razones de `cabe` — las claves de `MOTIVOS_DE_CUPO` (cortes-de-pago.mjs), cruzadas por test. */
export const MOTIVOS_DE_CABE = ["cabe", "no-cabe", "exigido-incompleto", "sin-disponible-declarado"];
// `mensualidades` (D4, migración 0040): la mensualidad de un préstamo con día que vence en el mes.
export const PASOS_DE_CASCADA = ["pagado", "reclamar", "necesario", "mensualidades", "minimos", "avalancha", "en-minimo"];
export const CLASES_DE_EVENTO = ["limite", "corte", "necesario", "evento", "liberacion"];
export const ESTADOS_DE_MSI = ["medido", "sin-lector", "sin-dato"];
export const ESTADOS_DE_REEMBOLSOS = ["sin-entidad", "agregado"];
/** El MISMO vocabulario que `NIVELES` (cobertura-declarada.mjs) — cruzado por test. */
export const NIVELES_DE_COBERTURA = ["ciego", "vacia", "parcial", "completa"];
/** El MODO AHORRO (§14-I). Los dos órdenes que se comparan — los de `ORDENES_DE_PLAN` (plan-ahorro.mjs), cruzado por test. */
export const ORDENES_DEL_PLAN = ["recomendado", "prioritario-primero"];
/** Hacia dónde va una diferencia (alternativa − recomendado), dicha SIN cifra. */
export const DIRECCIONES = ["mas", "menos", "igual"];
/** De dónde sale un parámetro del plan (nivel, % de D-D): la palabra del capitán o el default dicho. */
export const FUENTES_DE_PARAMETRO = ["declarado", "por-defecto"];
/** D-A: el agresivo se propone desde el segundo mes si el primero cerró dentro del tope. */
export const ESTADOS_DE_PROPUESTA = ["propuesto", "no-propuesto", "pendiente", "no-aplica"];

/**
 * De dónde salió lo disponible del mes y el abono extra (SPEC-finanzas§calendario-pagos, ENMIENDA
 * 2026-10-07): la palabra del capitán (`declarado`), lo que el plan calcula que sobra para deuda al
 * nivel elegido cuando no hay declaración (`calculado`), o ninguno (`null`: hueco nombrado).
 */
export const ORIGENES_DE_CIFRA = ["declarado", "calculado", null];

/**
 * «Ya lo pagué» (SPEC-finanzas§pago-hecho): los MISMOS vocabularios que `pago-hecho.mjs` (un test los
 * cruza). Se repiten acá porque este módulo es una HOJA: la vista lo importa.
 */
export const ENTIDADES_DE_PAGO_HECHO = ["tarjeta", "prestamo", "gasto_fijo"];
export const TIPOS_DE_PAGO_HECHO = ["minimo", "pngi", "previsto", "otro"];
export const ESTADOS_DE_PAGO_HECHO = ["declarado", "confirmado", "monto-distinto", "no-encontrado", "ambiguo", "sin-carril", "retirado"];
export const CONFIRMADO_POR = ["estado-de-cuenta", "actividad-provisional", null];
/** Qué le hace una marca a la cifra de su deuda (la regla de la resta, §pago-hecho-2). */
export const EFECTOS_DE_PAGO_HECHO = ["resta", "ya-incluido", "no-aplica", "sin-fecha", "sin-carril", "sin-deuda"];

/**
 * El cruce de la mensualidad derivada contra la del CONTRATO (SPEC-finanzas§documentos-6, migración
 * 0042): el MISMO vocabulario que `cruceConContrato` (compromisos.mjs), cruzado por test.
 */
export const ESTADOS_DE_CRUCE = ["sin-contrato", "sin-derivada", "coincide", "distinta"];

/**
 * LA CUENTA, PASO A PASO (`Traza`, v5). Una cifra derivada que se puede rehacer con lápiz lleva sus
 * operandos como DATO: `{pasos: [{op, clave, etiqueta, celda, pct, n, a}]}`.
 *   · `op`: el primero es `base`; los siguientes `mas`/`menos` (cada uno con su `celda`, la MISMA
 *     forma de toda cifra: su clase y su fuente dicen de dónde salió); a lo más UNO de `por` (un
 *     `pct`) o `entre` (un `n` entero) y siempre al FINAL, sin celda.
 *   · `clave`: QUÉ es el operando, de `CLAVES_DE_OPERANDO` (el nombre lo pone `nombres-del-hogar`,
 *     que un test cruza); `etiqueta` es la cosa del registro cuando el operando es una de varias
 *     (una tarjeta, un ingreso), o `null`.
 *   · `a`: a dónde lleva el renglón, como dato y sin rutas (`DESTINOS_DE_PASO`): `gasto` con su
 *     `desde`/`hasta` (AAAA-MM: los movimientos), `ficha` con `entidad`/`etiqueta`/`campo` (tu
 *     dato), `bandeja` (el estado de cuenta), `registro` o `presupuesto`; `null` si no hay a dónde.
 * EL CONTRATO MIDE LA CUENTA: una cadena de sumas y restas con montos tiene que dar la celda AL
 * CENTAVO (`traza-no-cuadra`); el `por`/`entre` final redondea, así que se admite el redondeo de
 * ese único paso (½ centavo en `por`; el ⌊ ⌋ o el ⌈ ⌉ en `entre`, que cubre `repartir`). Sin montos
 * (la cara enmascarada) no hay qué medir y se mide la forma.
 */
export const OPERACIONES_DE_PASO = ["base", "mas", "menos", "por", "entre"];
export const DESTINOS_DE_PASO = ["gasto", "ficha", "bandeja", "registro", "presupuesto"];
/** Los operandos que hoy sabe nombrar una cuenta. Las MISMAS claves que `NOMBRES_DE_OPERANDO` (nombres-del-hogar), cruzado por test. */
export const CLAVES_DE_OPERANDO = [
  "ingreso", "ingreso-de", "necesario", "libre-conservado", "apartados", "gasto-libre-promedio",
  "tope-ventana", "gastado-ventana", "apartado-ventana", "saldo-de-gasto", "deuda-de", "deuda-hoy",
  "deuda-foto", "nivel", "fraccion-de-mes", "veces-que-cobras", "tope-del-nivel", "limites-propios",
  "necesario-medido", "limites-en-lo-necesario",
];

/** Por qué el validador rechaza un modelo. CERRADO: el rechazo se nombra, jamás se describe suelto. */
export const MOTIVOS_DE_RECHAZO = [
  "no-es-objeto", "version-desconocida", "hoy-invalido", "bloque-ausente", "lista-ausente",
  "celda-ausente", "celda-sin-estado", "celda-estado-desconocido", "celda-fuente-desconocida",
  "celda-centavos-invalido", "celda-incoherente", "celda-sin-motivo", "celda-motivo-invalido",
  "celda-sin-glosa", "celda-derivada-sin-supuesto", "celda-periodo-invalido", "celda-vigente-invalido",
  "compuerta-ausente", "compuerta-sin-n-evaluados", "compuerta-estado-desconocido",
  "compuerta-incoherente", "compuerta-faltan-invalido", "precondicion-invalida",
  "valor-fuera-de-vocabulario", "fecha-invalida", "traza-invalida", "traza-no-cuadra", "traza-ausente",
];

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_MES = /^\d{4}-\d{2}$/;
const RE_KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const esObjeto = (x) => x != null && typeof x === "object" && !Array.isArray(x);
const textoNoVacio = (x) => typeof x === "string" && x.trim() !== "";

/**
 * Una `Celda` con TODAS sus claves presentes. El constructor la arma por acá para que la forma no
 * dependa de que cada sitio se acuerde de cada clave. `glosa` y `supuesto` van siempre (null si no
 * aplican): una clave ausente y una nula se leen distinto, y el validador exige cuándo hacen falta.
 * `traza` (v5) es la ÚNICA clave que sólo va cuando hay cuenta armada: una celda sin cuenta no la
 * lleva, así que toda celda de antes sigue byte a byte igual.
 */
export function celda({ centavos = null, estado, fuente = null, periodo = null, vigente = null, motivo = null, glosa = null, supuesto = null, traza = null } = {}) {
  const c = { centavos, estado, fuente, periodo, vigente, motivo, glosa, supuesto };
  if (traza != null) c.traza = traza;
  return c;
}

/** Un paso de una cuenta (`Traza`). `a` es el destino como dato (`destino(...)`), o `null`. */
export function paso(op, clave, { celda: c = null, etiqueta = null, pct = null, n = null, a = null } = {}) {
  return { op, clave, etiqueta, celda: c, pct, n, a };
}

/** A dónde lleva un paso: `{destino, ...}` con sólo las claves que ese destino usa. */
export function destino(nombre, extra = {}) {
  if (nombre === "gasto") return { destino: "gasto", desde: extra.desde ?? null, hasta: extra.hasta ?? extra.desde ?? null };
  if (nombre === "ficha") return { destino: "ficha", entidad: extra.entidad, etiqueta: extra.etiqueta, campo: extra.campo ?? null };
  return { destino: nombre };
}

/** Lo que la cuenta da con sus montos, o `null` si algún operando no trae montos (enmascarado). */
function resultadoDeTraza(t) {
  let v = 0;
  for (const p of t.pasos) {
    if (p.op === "por" || p.op === "entre") return { v, final: p };
    if (!Number.isInteger(p.celda?.centavos)) return null;
    v += p.op === "menos" ? -p.celda.centavos : p.celda.centavos;
  }
  return { v, final: null };
}

// ── El validador ────────────────────────────────────────────────────────────────────────────

function validador() {
  const errores = [];
  const mal = (ruta, motivo) => { errores.push({ ruta, motivo }); return false; };
  const enVocab = (v, vocab, ruta) => (vocab.includes(v) ? true : mal(ruta, "valor-fuera-de-vocabulario"));
  const lista = (x, ruta) => (Array.isArray(x) ? true : mal(ruta, "lista-ausente"));
  const bloque = (x, ruta) => (esObjeto(x) ? true : mal(ruta, "bloque-ausente"));

  function celdaV(c, ruta) {
    if (!esObjeto(c)) return mal(ruta, "celda-ausente");
    if (!("estado" in c) || c.estado == null) return mal(ruta, "celda-sin-estado");
    if (!ESTADOS_DE_CELDA.includes(c.estado)) return mal(ruta, "celda-estado-desconocido");
    if (!FUENTES_DE_CELDA.includes(c.fuente ?? null)) mal(ruta, "celda-fuente-desconocida");
    if (!("centavos" in c) || !(c.centavos === null || Number.isInteger(c.centavos))) return mal(ruta, "celda-centavos-invalido");
    // UN CERO MEDIDO Y UN HUECO JAMÁS COMPARTEN CARA: `sin-dato` ⟺ `centavos: null`.
    if ((c.estado === "sin-dato") !== (c.centavos === null)) mal(ruta, "celda-incoherente");
    if (c.estado === "sin-dato" && c.motivo == null) mal(ruta, "celda-sin-motivo");
    if (c.motivo != null) {
      if (typeof c.motivo !== "string" || !RE_KEBAB.test(c.motivo)) mal(ruta, "celda-motivo-invalido");
      // Un kebab sin glosa enseña a ignorar la línea.
      if (!textoNoVacio(c.glosa)) mal(ruta, "celda-sin-glosa");
    }
    if (c.estado === "derivado" && !textoNoVacio(c.supuesto)) mal(ruta, "celda-derivada-sin-supuesto");
    if (!(c.periodo == null || RE_MES.test(String(c.periodo)))) mal(ruta, "celda-periodo-invalido");
    if (!(c.vigente == null || typeof c.vigente === "boolean")) mal(ruta, "celda-vigente-invalido");
    if ("traza" in c) trazaV(c, `${ruta}.traza`);
    return true;
  }

  /** La cuenta de una celda (v5): forma, vocabularios, operandos y que CUADRE (ver `Traza`). */
  function trazaV(c, ruta) {
    const t = c.traza;
    // Un hueco no tiene cuenta: no hay número que rehacer.
    if (c.estado === "sin-dato" || !esObjeto(t) || !Array.isArray(t.pasos) || !t.pasos.length) return mal(ruta, "traza-invalida");
    let ok = true;
    t.pasos.forEach((p, i) => {
      const r = `${ruta}.pasos[${i}]`;
      const final = p?.op === "por" || p?.op === "entre";
      const forma = esObjeto(p) && OPERACIONES_DE_PASO.includes(p.op) && CLAVES_DE_OPERANDO.includes(p.clave)
        && (i === 0) === (p.op === "base") && (!final || i === t.pasos.length - 1)
        && (p.etiqueta === null || textoNoVacio(p.etiqueta))
        && (p.op !== "por" || (Number.isFinite(p.pct) && p.pct > 0 && p.celda === null))
        && (p.op !== "entre" || (Number.isInteger(p.n) && p.n >= 1 && p.celda === null))
        && (final || (p.pct === null && p.n === null));
      if (!forma) { ok = false; mal(r, "traza-invalida"); return; }
      if (!final && !celdaV(p.celda, `${r}.celda`)) ok = false;
      if (p.a != null && !destinoV(p.a)) { ok = false; mal(`${r}.a`, "traza-invalida"); }
    });
    if (!ok || !Number.isInteger(c.centavos)) return ok;
    const res = resultadoDeTraza(t);
    if (!res) return true;
    const f = res.final;
    const cuadra = !f ? res.v === c.centavos
      : f.op === "por" ? Math.abs(c.centavos - (res.v * f.pct) / 100) <= 0.5
        : Math.abs(c.centavos * f.n - res.v) < f.n;
    return cuadra ? true : mal(ruta, "traza-no-cuadra");
  }

  function destinoV(a) {
    if (!esObjeto(a) || !DESTINOS_DE_PASO.includes(a.destino)) return false;
    if (a.destino === "gasto") return RE_MES.test(String(a.desde)) && RE_MES.test(String(a.hasta)) && a.desde <= a.hasta;
    if (a.destino === "ficha") return textoNoVacio(a.entidad) && textoNoVacio(a.etiqueta) && (a.campo === null || textoNoVacio(a.campo));
    return true;
  }

  /** v5: esta cifra DEBE traer su cuenta (salvo que sea un hueco: un hueco no tiene cuenta). */
  function conTraza(c, ruta) {
    if (!celdaV(c, ruta)) return false;
    return c.estado === "sin-dato" || "traza" in c ? true : mal(`${ruta}.traza`, "traza-ausente");
  }
  const celdaONull = (c, ruta) => (c === null ? true : celdaV(c, ruta));

  function compuertaV(k, ruta) {
    if (!esObjeto(k)) return mal(ruta, "compuerta-ausente");
    if (!Number.isInteger(k.n_evaluados) || k.n_evaluados < 0) return mal(ruta, "compuerta-sin-n-evaluados");
    if (!ESTADOS_DE_COMPUERTA.includes(k.estado)) return mal(ruta, "compuerta-estado-desconocido");
    if (!Array.isArray(k.faltan) || !Number.isInteger(k.n_faltan) || k.n_faltan !== k.faltan.length) {
      return mal(ruta, "compuerta-faltan-invalido");
    }
    for (const f of k.faltan) {
      if (!esObjeto(f) || !textoNoVacio(f.entidad) || typeof f.etiqueta !== "string" || !textoNoVacio(f.campo)) {
        mal(ruta, "compuerta-faltan-invalido");
        break;
      }
    }
    // La decisión que viaja tiene que ser COHERENTE con lo que dice haber medido: un `confiable`
    // con cero campos evaluados es el verde vacuo de 0168, y un `confiable` con faltantes miente.
    const coherente = k.n_evaluados === 0 ? k.estado === "sin-datos"
      : k.estado === "confiable" ? k.n_faltan === 0
        : k.estado === "no-confiable" ? k.n_faltan > 0 : false;
    if (!coherente) mal(ruta, "compuerta-incoherente");
    if (!esObjeto(k.por_motivo) || typeof k.desglose !== "string") mal(ruta, "compuerta-faltan-invalido");
    if (!esObjeto(k.precondicion) || !TIPOS_DE_PRECONDICION.includes(k.precondicion.tipo)
      || !(k.precondicion.texto === null || typeof k.precondicion.texto === "string")) {
      mal(ruta, "precondicion-invalida");
    }
    return true;
  }
  const fechaONull = (f, ruta) => (f == null || RE_FECHA.test(String(f)) ? true : mal(ruta, "fecha-invalida"));

  return { errores, mal, enVocab, lista, bloque, celdaV, celdaONull, compuertaV, fechaONull, conTraza };
}

/**
 * ¿El objeto cumple el contrato? FAIL-CLOSED: devuelve TODOS los rechazos nombrados por ruta, y
 * `ok:false` con uno solo. Quien dibuja sólo dibuja un `ok:true`.
 *
 * @returns {{ok:boolean, errores:Array<{ruta:string, motivo:string}>}}
 */
export function validarModeloPagos(m) {
  const v = validador();
  if (!esObjeto(m)) { v.mal("$", "no-es-objeto"); return { ok: false, errores: v.errores }; }
  if (m.version !== VERSION_MODELO_PAGOS) v.mal("version", "version-desconocida");
  if (!RE_FECHA.test(String(m.hoy ?? ""))) v.mal("hoy", "hoy-invalido");

  if (v.bloque(m.cobertura, "cobertura")) v.enVocab(m.cobertura.nivel, NIVELES_DE_COBERTURA, "cobertura.nivel");
  if (v.bloque(m.confianza_global, "confianza_global")) {
    const g = m.confianza_global;
    if (!Number.isInteger(g.total) || !Number.isInteger(g.verificados) || !esObjeto(g.por_motivo)) v.mal("confianza_global", "bloque-ausente");
  }

  // capa 1
  const ver = m.veredicto;
  if (v.bloque(ver, "veredicto")) {
    if (!RE_MES.test(String(ver.mes ?? ""))) v.mal("veredicto.mes", "fecha-invalida");
    v.compuertaV(ver.compuerta, "veredicto.compuerta");
    if (![true, false, null].includes(ver.cabe)) v.mal("veredicto.cabe", "valor-fuera-de-vocabulario");
    v.enVocab(ver.motivo, MOTIVOS_DE_CABE, "veredicto.motivo");
    v.enVocab(ver.disponible_origen ?? null, ORIGENES_DE_CIFRA, "veredicto.disponible_origen");
    for (const k of ["exigido", "disponible", "faltante", "holgura", "pagado", "queda"]) v.celdaV(ver[k], `veredicto.${k}`);
    if (v.lista(ver.alertas, "veredicto.alertas")) ver.alertas.forEach((x, i) => v.enVocab(x?.estado, ESTADOS_DE_PAGO_HECHO, `veredicto.alertas[${i}].estado`));
    // La cota «al menos esto»: sólo existe cuando la suma está incompleta y algo se midió.
    v.celdaONull(ver.exigido_parcial ?? null, "veredicto.exigido_parcial");
    if (v.lista(ver.meses, "veredicto.meses")) {
      ver.meses.forEach((x, i) => {
        const r = `veredicto.meses[${i}]`;
        if (![true, false, null].includes(x?.cabe)) v.mal(`${r}.cabe`, "valor-fuera-de-vocabulario");
        v.enVocab(x?.motivo, MOTIVOS_DE_CABE, `${r}.motivo`);
        v.enVocab(x?.disponible_origen ?? null, ORIGENES_DE_CIFRA, `${r}.disponible_origen`);
        v.celdaV(x?.pagado, `${r}.pagado`);
        // Las primas del mes (§documentos-6): aditivas — un modelo sin la clave sigue cumpliendo; con
        // ella, cada una con su fecha, su compuerta cerrada y su celda.
        if (x?.primas != null && v.lista(x.primas, `${r}.primas`)) {
          x.primas.forEach((pr, j) => {
            if (!RE_FECHA.test(String(pr?.fecha ?? ""))) v.mal(`${r}.primas[${j}].fecha`, "fecha-invalida");
            v.enVocab(pr?.compuerta, ESTADOS_DE_COMPUERTA, `${r}.primas[${j}].compuerta`);
            v.celdaV(pr?.monto, `${r}.primas[${j}].monto`);
          });
        }
        if (v.lista(x?.cortes, `${r}.cortes`)) {
          x.cortes.forEach((c, j) => {
            if (!RE_FECHA.test(String(c?.fecha ?? ""))) v.mal(`${r}.cortes[${j}].fecha`, "fecha-invalida");
            v.celdaV(c?.monto, `${r}.cortes[${j}].monto`);
            v.celdaV(c?.pagado, `${r}.cortes[${j}].pagado`);
          });
        }
      });
    }
    if (typeof ver.alcance_completo !== "boolean") v.mal("veredicto.alcance_completo", "valor-fuera-de-vocabulario");
    if (v.lista(ver.sin_fecha, "veredicto.sin_fecha")) ver.sin_fecha.forEach((x, i) => { if (!esObjeto(x) || !textoNoVacio(x.motivo)) v.mal(`veredicto.sin_fecha[${i}]`, "bloque-ausente"); });
    if (v.lista(ver.cascada, "veredicto.cascada")) {
      ver.cascada.forEach((paso, i) => {
        const r = `veredicto.cascada[${i}]`;
        if (!esObjeto(paso)) { v.mal(r, "bloque-ausente"); return; }
        v.enVocab(paso.paso, PASOS_DE_CASCADA, `${r}.paso`);
        if (v.lista(paso.items, `${r}.items`)) {
          paso.items.forEach((it, j) => {
            v.celdaV(it?.monto, `${r}.items[${j}].monto`);
            v.celdaV(it?.queda, `${r}.items[${j}].queda`);
            v.fechaONull(it?.fecha, `${r}.items[${j}].fecha`);
          });
        }
      });
    }
  }

  // capa 2
  const ag = m.agenda;
  if (v.bloque(ag, "agenda")) {
    v.compuertaV(ag.compuerta, "agenda.compuerta");
    if (!Number.isInteger(ag.ventana_dias) || ag.ventana_dias < 1) v.mal("agenda.ventana_dias", "valor-fuera-de-vocabulario");
    if (v.lista(ag.eventos, "agenda.eventos")) {
      ag.eventos.forEach((e, i) => {
        const r = `agenda.eventos[${i}]`;
        v.enVocab(e?.clase, CLASES_DE_EVENTO, `${r}.clase`);
        if (!RE_FECHA.test(String(e?.fecha ?? ""))) v.mal(`${r}.fecha`, "fecha-invalida");
        v.celdaONull(e?.monto ?? null, `${r}.monto`);
      });
    }
    v.lista(ag.encimados, "agenda.encimados");
    v.lista(ag.sin_fecha, "agenda.sin_fecha");
    v.fechaONull(ag.proximo, "agenda.proximo");
  }

  // capa 3
  if (v.lista(m.fichas, "fichas")) {
    m.fichas.forEach((f, i) => {
      const r = `fichas[${i}]`;
      if (!esObjeto(f)) { v.mal(r, "bloque-ausente"); return; }
      v.compuertaV(f.compuerta, `${r}.compuerta`);
      if (v.bloque(f.tres_numeros, `${r}.tres_numeros`)) {
        for (const k of ["minimo", "pngi", "total"]) v.celdaV(f.tres_numeros[k], `${r}.tres_numeros.${k}`);
      }
      v.celdaV(f.diferido, `${r}.diferido`);
      v.celdaV(f.deuda_modelo, `${r}.deuda_modelo`);
      v.celdaV(f.deuda_modelo_tras_pagos, `${r}.deuda_modelo_tras_pagos`);
      v.celdaV(f.pagado, `${r}.pagado`);
      if (v.bloque(f.tras_pagos, `${r}.tras_pagos`)) {
        for (const k of ["minimo", "pngi", "total"]) v.celdaV(f.tras_pagos[k], `${r}.tras_pagos.${k}`);
      }
      if (v.bloque(f.msi, `${r}.msi`)) v.enVocab(f.msi.estado, ESTADOS_DE_MSI, `${r}.msi.estado`);
      if (v.bloque(f.tendencia, `${r}.tendencia`)) {
        if (v.lista(f.tendencia.cierres, `${r}.tendencia.cierres`)) f.tendencia.cierres.forEach((c, j) => v.celdaV(c, `${r}.tendencia.cierres[${j}]`));
        v.celdaV(f.tendencia.delta, `${r}.tendencia.delta`);
      }
      if (v.bloque(f.costo, `${r}.costo`)) {
        for (const k of ["interes", "iva", "quedarse_en_minimo"]) v.celdaV(f.costo[k], `${r}.costo.${k}`);
        const pp = f.costo.por_pago;
        if (v.bloque(pp, `${r}.costo.por_pago`)) {
          v.celdaV(pp.minimo, `${r}.costo.por_pago.minimo`);
          v.celdaV(pp.pngi, `${r}.costo.por_pago.pngi`);
          if (v.bloque(pp.base, `${r}.costo.por_pago.base`)) {
            v.celdaV(pp.base.pngi, `${r}.costo.por_pago.base.pngi`);
            if (!(pp.base.tasa_pct === null || (typeof pp.base.tasa_pct === "number" && pp.base.tasa_pct >= 0))) v.mal(`${r}.costo.por_pago.base.tasa_pct`, "valor-fuera-de-vocabulario");
          }
        }
      }
      if (v.bloque(f.ciclo, `${r}.ciclo`)) {
        for (const k of ["proximoCorte", "proximoPago", "corteQuePaga"]) v.fechaONull(f.ciclo[k], `${r}.ciclo.${k}`);
      }
    });
  }

  if (v.lista(m.prestamos, "prestamos")) {
    m.prestamos.forEach((p, i) => {
      const r = `prestamos[${i}]`;
      v.compuertaV(p?.compuerta, `${r}.compuerta`);
      v.celdaV(p?.total, `${r}.total`);
      v.celdaV(p?.mensualidad, `${r}.mensualidad`);
      v.celdaV(p?.pagado_del_mes, `${r}.pagado_del_mes`);
      v.celdaV(p?.total_tras_pagos, `${r}.total_tras_pagos`);
      // La mensualidad del contrato y su cruce (§documentos-6): aditivos, validados si vienen.
      if (p?.mensualidad_contrato != null) v.celdaV(p.mensualidad_contrato, `${r}.mensualidad_contrato`);
      if (p?.cruce_contrato != null) v.enVocab(p.cruce_contrato, ESTADOS_DE_CRUCE, `${r}.cruce_contrato`);
    });
  }
  if (v.lista(m.necesarios, "necesarios")) {
    m.necesarios.forEach((n, i) => {
      v.celdaV(n?.monto, `necesarios[${i}].monto`);
      v.celdaV(n?.pagado_del_mes, `necesarios[${i}].pagado_del_mes`);
      v.celdaV(n?.pendiente, `necesarios[${i}].pendiente`);
    });
  }
  // «ya lo pagué»: cada marca con su estado derivado, su efecto y su monto (la palabra del capitán).
  if (v.lista(m.pagos_hechos, "pagos_hechos")) {
    m.pagos_hechos.forEach((x, i) => {
      const r = `pagos_hechos[${i}]`;
      if (!esObjeto(x)) { v.mal(r, "bloque-ausente"); return; }
      v.enVocab(x.entidad, ENTIDADES_DE_PAGO_HECHO, `${r}.entidad`);
      v.enVocab(x.tipo, TIPOS_DE_PAGO_HECHO, `${r}.tipo`);
      v.enVocab(x.estado, ESTADOS_DE_PAGO_HECHO, `${r}.estado`);
      v.enVocab(x.por ?? null, CONFIRMADO_POR, `${r}.por`);
      v.enVocab(x.efecto, EFECTOS_DE_PAGO_HECHO, `${r}.efecto`);
      if (!RE_FECHA.test(String(x.fecha ?? ""))) v.mal(`${r}.fecha`, "fecha-invalida");
      if (!RE_MES.test(String(x.mes ?? ""))) v.mal(`${r}.mes`, "fecha-invalida");
      if (typeof x.aplica !== "boolean" || typeof x.alerta !== "boolean") v.mal(r, "valor-fuera-de-vocabulario");
      if (!textoNoVacio(x.glosa)) v.mal(`${r}.glosa`, "celda-sin-glosa");
      v.celdaV(x.monto, `${r}.monto`);
      v.celdaV(x.sale_de_disponible, `${r}.sale_de_disponible`);
      // El traspaso (recibo 0402) es de una tarjeta: null o la etiqueta del préstamo que la liquidó.
      if (x.traspaso_de != null && (!textoNoVacio(x.traspaso_de) || x.entidad !== "tarjeta")) v.mal(`${r}.traspaso_de`, "valor-fuera-de-vocabulario");
    });
  }
  if (v.bloque(m.reembolsos, "reembolsos")) {
    v.enVocab(m.reembolsos.estado, ESTADOS_DE_REEMBOLSOS, "reembolsos.estado");
    v.celdaV(m.reembolsos.recuperable, "reembolsos.recuperable");
    // FC-Entry 153: with the bridge, one line per sibling who owes the administrator, each a cell.
    if (m.reembolsos.por_persona != null && v.lista(m.reembolsos.por_persona, "reembolsos.por_persona")) {
      m.reembolsos.por_persona.forEach((x, i) => (esObjeto(x) && textoNoVacio(x.nombre) ? v.celdaV(x.centavos, `reembolsos.por_persona[${i}].centavos`) : v.mal(`reembolsos.por_persona[${i}]`, "bloque-ausente")));
    }
  }

  // capa 4
  const pl = m.plan;
  if (v.bloque(pl, "plan")) {
    v.compuertaV(pl.compuerta, "plan.compuerta");
    if (v.bloque(pl.orden, "plan.orden") && v.lista(pl.orden.filas, "plan.orden.filas")) {
      pl.orden.filas.forEach((f, i) => v.celdaV(f?.saldo, `plan.orden.filas[${i}].saldo`));
      if (pl.orden.motivo != null && !textoNoVacio(pl.orden.glosa)) v.mal("plan.orden.glosa", "celda-sin-glosa");
    }
    v.bloque(pl.hitos, "plan.hitos");
    const h = pl.horizonte;
    if (v.bloque(h, "plan.horizonte")) {
      v.compuertaV(h.compuerta, "plan.horizonte.compuerta");
      if (v.lista(h.supuestos, "plan.horizonte.supuestos")) h.supuestos.forEach((s, i) => {
        v.celdaV(s?.valor, `plan.horizonte.supuestos[${i}].valor`);
        v.enVocab(s?.origen ?? null, ORIGENES_DE_CIFRA, `plan.horizonte.supuestos[${i}].origen`);
      });
      if (v.lista(h.calendario, "plan.horizonte.calendario")) h.calendario.forEach((c, i) => v.celdaV(c?.saldo_total, `plan.horizonte.calendario[${i}].saldo_total`));
      if (!(h.libre_en == null || RE_MES.test(String(h.libre_en)))) v.mal("plan.horizonte.libre_en", "fecha-invalida");
      if (typeof h.por_lo_que_se_sabe !== "boolean") v.mal("plan.horizonte.por_lo_que_se_sabe", "valor-fuera-de-vocabulario");
      // El motivo es de la máquina; la página dice su glosa. Un motivo nuevo sin glosa no llega mudo.
      if (h.motivo != null && !textoNoVacio(h.glosa)) v.mal("plan.horizonte.glosa", "celda-sin-glosa");
    }
    validarModoAhorro(pl, v);
  }
  return { ok: v.errores.length === 0, errores: v.errores };
}

/**
 * El MODO AHORRO (§14-I): presupuesto, escenarios, recomendación y el abono que salda en una fecha.
 * Fail-closed como el resto: cada cifra es una Celda, cada vocabulario cerrado se mira, y un mes es
 * AAAA-MM o nada.
 */
function validarModoAhorro(pl, v) {
  const mesONull = (m, ruta) => (m == null || RE_MES.test(String(m)) ? true : v.mal(ruta, "fecha-invalida"));
  const entero = (n, ruta) => (n == null || Number.isInteger(n) ? true : v.mal(ruta, "valor-fuera-de-vocabulario"));

  const p = pl.presupuesto;
  if (v.bloque(p, "plan.presupuesto")) {
    const par = p.parametros;
    if (v.bloque(par, "plan.presupuesto.parametros")) {
      for (const k of ["nivel", "pct_mixto_necesario", "pct_sincat_necesario"]) {
        const x = par[k];
        if (!esObjeto(x)) { v.mal(`plan.presupuesto.parametros.${k}`, "bloque-ausente"); continue; }
        if (!Number.isInteger(x.pct) || x.pct < 0 || x.pct > 100) v.mal(`plan.presupuesto.parametros.${k}.pct`, "valor-fuera-de-vocabulario");
        v.enVocab(x.fuente, FUENTES_DE_PARAMETRO, `plan.presupuesto.parametros.${k}.fuente`);
        mesONull(x.desde, `plan.presupuesto.parametros.${k}.desde`);
      }
    }
    v.celdaV(p.necesario, "plan.presupuesto.necesario");
    // Lo que sobra para deuda al mes, al nivel elegido, como el plan lo calcula (ENMIENDA 2026-10-07).
    if (v.bloque(p.capacidad, "plan.presupuesto.capacidad")) {
      v.celdaV(p.capacidad.a_deuda, "plan.presupuesto.capacidad.a_deuda");
      // «ya lo pagué» (v3): lo ya pagado este mes y lo que queda para deuda.
      v.celdaV(p.capacidad.pagado, "plan.presupuesto.capacidad.pagado");
      v.celdaV(p.capacidad.queda, "plan.presupuesto.capacidad.queda");
    }
    v.celdaV(p.gasto_libre, "plan.presupuesto.gasto_libre");
    if (p.piso_caja != null && v.bloque(p.piso_caja, "plan.presupuesto.piso_caja")) {
      v.celdaV(p.piso_caja.saldo, "plan.presupuesto.piso_caja.saldo");
      v.compuertaV(p.piso_caja.compuerta, "plan.presupuesto.piso_caja.compuerta");
    }
    if (p.apartados != null && v.bloque(p.apartados, "plan.presupuesto.apartados")) {
      const a = p.apartados, r = "plan.presupuesto.apartados";
      v.celdaV(a.total, `${r}.total`);
      if (v.lista(a.lista, `${r}.lista`)) a.lista.forEach((x, i) => {
        if (!["meta", "gasto_fijo"].includes(x?.entidad) || !textoNoVacio(x?.etiqueta)) v.mal(`${r}.lista[${i}]`, "valor-fuera-de-vocabulario");
        v.celdaV(x?.aportacion, `${r}.lista[${i}].aportacion`);
      });
      v.lista(a.no_exigibles, `${r}.no_exigibles`);
    }
    if (v.lista(p.niveles, "plan.presupuesto.niveles")) {
      p.niveles.forEach((n, i) => {
        const r = `plan.presupuesto.niveles[${i}]`;
        v.conTraza(n?.tope, `${r}.tope`);
        v.celdaV(n?.tope_quincena, `${r}.tope_quincena`);
        // El diario es SIEMPRE un rango (D-F): dos celdas, jamás una cifra exacta.
        if (v.bloque(n?.diario, `${r}.diario`)) { v.celdaV(n.diario.minimo, `${r}.diario.minimo`); v.celdaV(n.diario.maximo, `${r}.diario.maximo`); }
        if (typeof n?.elegido !== "boolean") v.mal(`${r}.elegido`, "valor-fuera-de-vocabulario");
      });
    }
    if (p.ultimo_mes != null) {
      mesONull(p.ultimo_mes.mes, "plan.presupuesto.ultimo_mes.mes");
      v.celdaV(p.ultimo_mes.libre, "plan.presupuesto.ultimo_mes.libre");
    }
    if (p.seguimiento != null) {
      const s = p.seguimiento;
      if (v.bloque(s, "plan.presupuesto.seguimiento")) {
        mesONull(s.mes, "plan.presupuesto.seguimiento.mes");
        for (const k of ["dia", "quincena", "desde", "hasta", "dias_restantes", "n_provisional", "n_filas"]) {
          if (!Number.isInteger(s[k]) || s[k] < 0) v.mal(`plan.presupuesto.seguimiento.${k}`, "valor-fuera-de-vocabulario");
        }
        if (typeof s.provisional !== "boolean") v.mal("plan.presupuesto.seguimiento.provisional", "valor-fuera-de-vocabulario");
        // D-R2: aditivo para modelos anteriores; las fechas completas soportan cruzar el mes.
        if (s.ventana != null && v.bloque(s.ventana, "plan.presupuesto.seguimiento.ventana")) {
          const w = s.ventana, r = "plan.presupuesto.seguimiento.ventana";
          if (!["pagos", "calendario"].includes(w.origen) || ![1, 2].includes(w.pagos_por_mes)) v.mal(r, "valor-fuera-de-vocabulario");
          for (const k of ["desde", "hasta"]) if (!RE_FECHA.test(String(w[k] ?? ""))) v.mal(`${r}.${k}`, "fecha-invalida");
          v.fechaONull(w.proximo_pago, `${r}.proximo_pago`);
          if (w.origen === "pagos" && (w.motivo !== null || !RE_FECHA.test(String(w.proximo_pago ?? "")))) v.mal(r, "valor-fuera-de-vocabulario");
          if (w.origen === "calendario" && !["ingreso-sin-calendario", "ingresos-con-calendarios-distintos"].includes(w.motivo)) v.mal(r, "valor-fuera-de-vocabulario");
        }
        v.celdaV(s.gastado_mes, "plan.presupuesto.seguimiento.gastado_mes");
        v.celdaV(s.gastado_quincena, "plan.presupuesto.seguimiento.gastado_quincena");
        if (v.lista(s.por_dia, "plan.presupuesto.seguimiento.por_dia")) s.por_dia.forEach((d, i) => {
          if (!Number.isInteger(d?.dia) || d.dia < 1 || d.dia > 31) v.mal(`plan.presupuesto.seguimiento.por_dia[${i}].dia`, "valor-fuera-de-vocabulario");
          v.celdaV(d?.gasto, `plan.presupuesto.seguimiento.por_dia[${i}].gasto`);
        });
        if (v.lista(s.niveles, "plan.presupuesto.seguimiento.niveles")) s.niveles.forEach((n, i) => {
          const r = `plan.presupuesto.seguimiento.niveles[${i}]`;
          if (typeof n?.nombre !== "string" || !Number.isInteger(n?.pct)) v.mal(r, "valor-fuera-de-vocabulario");
          if (typeof n?.elegido !== "boolean") v.mal(`${r}.elegido`, "valor-fuera-de-vocabulario");
          if (n && "tope_quincena" in n) v.celdaV(n.tope_quincena, `${r}.tope_quincena`);
          v.conTraza(n?.disponible, `${r}.disponible`);
          v.celdaV(n?.minimo, `${r}.minimo`);
          v.celdaV(n?.maximo, `${r}.maximo`);
        });
      }
    }
    if (p.propuesta != null) v.enVocab(p.propuesta.estado, ESTADOS_DE_PROPUESTA, "plan.presupuesto.propuesta.estado");
    if (p.colchon != null) {
      const c = p.colchon;
      v.celdaV(c.previo, "plan.presupuesto.colchon.previo");
      v.celdaV(c.objetivo, "plan.presupuesto.colchon.objetivo");
      // D6: quién manda en el objetivo se DICE. Con meta, la meta tiene nombre; con la regla, un motivo glosado.
      if (v.enVocab(c.fuente, FUENTES_DEL_COLCHON, "plan.presupuesto.colchon.fuente")) {
        if (c.fuente === "meta" && (!textoNoVacio(c.meta) || c.motivo != null)) v.mal("plan.presupuesto.colchon.meta", "valor-fuera-de-vocabulario");
        if (c.fuente === "regla" && (c.meta != null || !RE_KEBAB.test(String(c.motivo ?? "")) || !textoNoVacio(c.glosa))) v.mal("plan.presupuesto.colchon.motivo", "celda-sin-glosa");
      }
      v.celdaV(c.apartado, "plan.presupuesto.colchon.apartado");
      v.celdaV(c.falta_previo, "plan.presupuesto.colchon.falta_previo");
      // D-G (§documentos): el deducible del GMM, aditivo.
      if (c.deducible_gmm != null) v.celdaV(c.deducible_gmm, "plan.presupuesto.colchon.deducible_gmm");
    }
  }

  if (v.lista(pl.escenarios, "plan.escenarios")) {
    pl.escenarios.forEach((e, i) => {
      const r = `plan.escenarios[${i}]`;
      if (!esObjeto(e)) { v.mal(r, "bloque-ausente"); return; }
      v.celdaV(e.tope, `${r}.tope`);
      v.conTraza(e.a_deuda, `${r}.a_deuda`);
      if (typeof e.elegido !== "boolean" || typeof e.por_lo_que_se_sabe !== "boolean") v.mal(r, "valor-fuera-de-vocabulario");
      if (v.lista(e.ordenes, `${r}.ordenes`)) {
        e.ordenes.forEach((o, j) => {
          const ro = `${r}.ordenes[${j}]`;
          v.enVocab(o?.clave, ORDENES_DEL_PLAN, `${ro}.clave`);
          v.celdaV(o?.abono, `${ro}.abono`);
          v.celdaV(o?.interes, `${ro}.interes`);
          mesONull(o?.libre_en, `${ro}.libre_en`);
          entero(o?.meses, `${ro}.meses`);
          if (v.lista(o?.hitos, `${ro}.hitos`)) o.hitos.forEach((h, k) => mesONull(h?.mes, `${ro}.hitos[${k}].mes`));
          if (v.lista(o?.calendario, `${ro}.calendario`)) o.calendario.forEach((c, k) => v.celdaV(c?.saldo_total, `${ro}.calendario[${k}].saldo_total`));
        });
      }
    });
  }

  const rec = pl.recomendacion;
  if (v.bloque(rec, "plan.recomendacion")) {
    v.enVocab(rec.orden, ORDENES_DEL_PLAN, "plan.recomendacion.orden");
    v.enVocab(rec.alternativa, ORDENES_DEL_PLAN, "plan.recomendacion.alternativa");
    if (rec.compromiso != null) v.celdaV(rec.compromiso.monto, "plan.recomendacion.compromiso.monto");
    const ca = rec.costo_alternativa;
    if (v.bloque(ca, "plan.recomendacion.costo_alternativa")) {
      v.celdaV(ca.interes, "plan.recomendacion.costo_alternativa.interes");
      if (!(ca.interes_direccion == null || DIRECCIONES.includes(ca.interes_direccion))) v.mal("plan.recomendacion.costo_alternativa.interes_direccion", "valor-fuera-de-vocabulario");
      if (!(ca.meses_direccion == null || DIRECCIONES.includes(ca.meses_direccion))) v.mal("plan.recomendacion.costo_alternativa.meses_direccion", "valor-fuera-de-vocabulario");
      entero(ca.meses, "plan.recomendacion.costo_alternativa.meses");
    }
    if (v.lista(rec.dial, "plan.recomendacion.dial")) rec.dial.forEach((d, i) => v.celdaV(d?.interes, `plan.recomendacion.dial[${i}].interes`));
  }

  if (v.lista(pl.saldar_en, "plan.saldar_en")) {
    pl.saldar_en.forEach((x, i) => {
      v.celdaV(x?.abono, `plan.saldar_en[${i}].abono`);
      v.celdaV(x?.interes, `plan.saldar_en[${i}].interes`);
      mesONull(x?.mes, `plan.saldar_en[${i}].mes`);
      mesONull(x?.mes_real, `plan.saldar_en[${i}].mes_real`);
    });
  }
}

// ── La proyección leak-safe y el censo ─────────────────────────────────────────────────────

/** ¿Esta clave es un monto? `centavos` (la de toda Celda) y, por defensa, cualquier `*_centavos`. */
const esClaveDeMonto = (k) => k === "centavos" || /_centavos$/.test(k);

/**
 * El modelo SIN un solo monto: borra toda clave de monto y marca `valor_visible:false` en el objeto
 * que la tenía. NO enmascara (una máscara es un valor que ya salió): OMITE. Todo lo demás —estados,
 * motivos, glosas, fechas, conteos, etiquetas— sobrevive, porque es lo que dice si creerle al número
 * sin ponerlo en pantalla. Puro: no muta la entrada.
 */
export function proyectarSinMontos(m) {
  const visitar = (x) => {
    if (Array.isArray(x)) return x.map(visitar);
    if (!esObjeto(x)) return x;
    const out = {};
    let habiaMonto = false;
    for (const [k, val] of Object.entries(x)) {
      if (esClaveDeMonto(k)) { habiaMonto = true; continue; }
      out[k] = visitar(val);
    }
    if (habiaMonto) out.valor_visible = false;
    return out;
  };
  return visitar(m);
}

/** ¿Es una Celda? (tiene `estado` del vocabulario y `motivo` como clave propia). */
const esCelda = (x) => esObjeto(x) && ESTADOS_DE_CELDA.includes(x.estado) && "motivo" in x && "fuente" in x;

/**
 * CUÁNTAS cifras salen con dato y cuántas como hueco, y de qué motivo — sobre el modelo entero.
 * Es la medición que pide la primera corrida real (PR 5) y la que imprime la terminal: conteos y
 * motivos, ni un monto ni una etiqueta. Funciona igual sobre el modelo proyectado (cuenta por
 * `estado`, no por `centavos`).
 */
export function censoDeCeldas(m) {
  const out = { total: 0, con_dato: 0, sin_dato: 0, por_estado: {}, por_motivo: {} };
  const visitar = (x) => {
    if (Array.isArray(x)) { x.forEach(visitar); return; }
    if (!esObjeto(x)) return;
    if (esCelda(x)) {
      out.total++;
      out.por_estado[x.estado] = (out.por_estado[x.estado] ?? 0) + 1;
      if (x.estado === "sin-dato") {
        out.sin_dato++;
        out.por_motivo[x.motivo] = (out.por_motivo[x.motivo] ?? 0) + 1;
      } else out.con_dato++;
      return;
    }
    Object.values(x).forEach(visitar);
  };
  visitar(m);
  return out;
}

const REPARTO = "cada diferencia se reparte entre lo libre y lo necesario de su categoría en la proporción de su propuesta";
const SUPUESTO_DE_PARTE = {
  "limites-propios": `la parte libre de Σ(tu límite − la propuesta de finco): ${REPARTO}`,
  "limites-en-lo-necesario": `la parte necesaria de Σ(tu límite − la propuesta de finco): ${REPARTO}`,
};
export const SUPUESTO_TOPE_CON_LIMITES = "el tope del nivel (gasto libre promedio × tu %) más la parte libre de lo que tus límites propios mueven frente a la propuesta de finco";

/**
 * La traza de una cifra del plan CON límites propios (SPEC-tablero§4, FC-Entry 057): `base` (la
 * celda sin límites, bajo `clave`) más su `parte` de Σ(límite − propuesta); dos renglones que cuadran
 * al centavo.
 */
export function trazaConLimites({ derivado, base, clave, parte, ajuste, a = destino("presupuesto") }) {
  return {
    pasos: [
      paso("base", clave, { celda: base, a }),
      paso(ajuste > 0 ? "mas" : "menos", parte, { celda: derivado(Math.abs(ajuste), SUPUESTO_DE_PARTE[parte]), a: destino("presupuesto") }),
    ],
  };
}

/** Los pasos de RESTAR una cuenta dentro de otra: su base y cada parte cambian de signo (a − (b − c) = a − b + c). */
export function pasosRestados(traza) {
  return traza.pasos.map((p) => ({ ...p, op: p.op === "menos" ? "mas" : "menos" }));
}
