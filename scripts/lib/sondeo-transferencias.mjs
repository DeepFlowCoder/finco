// sondeo-transferencias — ¿el estado de `santander-débito` imprime el DESTINO de una transferencia
// en renglones que la ingesta tira? PURO. (recibo 0325; informe del lado contradicho §2.5 y §6.2)
//
// POR QUÉ EXISTE. Las transferencias de salida que hoy quedan «por declarar» traen un texto que dice
// POR DÓNDE salió el dinero (SPEI) y no A DÓNDE. El lector toma UN renglón por movimiento y tira todo
// renglón sin fecha ni importe (`extraerMovimientos`), y el recibo 0214 ya declaró que «la cola de la
// descripción» cae fuera. Si el banco imprime `ENVIADO A <banco>` · `A LA CUENTA <…>` · `AL CLIENTE
// <…>` · `CONCEPTO <…>` debajo del movimiento, la información que resolvería esas filas ESTÁ en el
// documento y la ingesta la tira. Nadie lo midió: esto lo mide, y su salida decide D4 (construir o no
// la lectura de ese detalle).
//
// ESTO MIDE, NO ARREGLA. No toca la captura, el perfil, el cuadre ni una categoría. Las piezas del
// lector se CONSULTAN, no se copian: la calibración de columnas, el límite del detalle, el predicado
// de fila, la reunión de filas partidas (0214), el importe por columna y la descripción salen del
// PERFIL; el encabezado repetido y el pie, de `columnasDeLaFilaSantanderDebito`/`esRenglonDePie`.
// Un instrumento con su propia silueta mediría un lector que no existe.
//
// QUÉ ES «LA COLA» DE UN MOVIMIENTO. Los renglones (bandas de `agruparFilas`) que hay DEBAJO de él y
// antes del siguiente borde: otro movimiento, una pieza que la reunión le dio a otro, una banda que
// abre con fecha, el encabezado de columnas (repetido en cada página), el pie `TOTAL`, el límite del
// detalle o el FIN DE LA PÁGINA. La cola no cruza de página: lo que hay arriba del encabezado de la
// página siguiente es su cabecera. Lo que no se puede separar sin leer contenido —el pie de página
// pegado al último movimiento— NO se adivina: se cuenta aparte (`al_fin_de_pagina`), y el grupo de
// CONTROL (los movimientos que no son transferencias) dice cuánta cola trae un movimiento cualquiera.
//
// ── LEAK-SAFE POR CONSTRUCCIÓN, NO POR DISCIPLINA ───────────────────────────────────────────
// El censo sólo tiene CUATRO clases de cosas, y no hay una quinta:
//   1. CONTEOS (enteros);
//   2. motivos en kebab escritos en ESTE archivo;
//   3. MÁSCARAS de renglón: cada token es una palabra de `VOCABULARIO_DE_DETALLE` (lista CERRADA,
//      genérica, sin nombres de nadie), `#` (llevaba un dígito) o `·` (cualquier otra palabra).
//      `mascaraDeRenglon` niega —devuelve null— si un token se le escapara a esas tres formas;
//   4. booleanos internos que se vuelven conteos.
// NO puede salir un importe, una descripción, un nombre, un banco, una cuenta, una clave de rastreo
// ni una fecha de fila. La descripción del movimiento se usa ADENTRO (para decir si tiene forma de
// transferencia) y se tira; los dígitos de una cuenta se CUENTAN (¿hay 4 o más?) y se tiran.

import {
  agruparFilas, formaToken, parseFechaBBVA, columnasDeLaFilaSantanderDebito, esRenglonDePie,
} from "./pdf-estado.mjs";
import { VOCABULARIO_DE_FORMATO, textoParaAgrupar } from "./descriptor.mjs";

/** El único perfil sondeable: la columna es el signo (§A2) y sólo él tiene RETIRO por columna. */
export const PERFIL_SONDEABLE = "santander-débito";

/** Motivos cerrados de un estado que no se pudo sondear. */
export const MOTIVOS = Object.freeze({
  PERFIL_FUERA_DE_ALCANCE: "perfil-fuera-de-alcance",
  SIN_COLUMNAS: "encabezado-de-columnas-ausente",
});

/** Los tres grupos. `otros` es el CONTROL: sin él, una cola no distingue «detalle del SPEI» de «así es la página». */
export const GRUPOS = Object.freeze(["salida", "entrada", "otros"]);

const sinAcentos = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Las palabras que una máscara puede llevar TAL CUAL. Lista CERRADA y genérica: el formato del banco
 * (`VOCABULARIO_DE_FORMATO`, ya trackeado) más el detalle típico de un SPEI (`enviado a`, `a la
 * cuenta`, `al cliente`, `clave de rastreo`, `dato no verificado por esta institucion`) y sus
 * conectores. Ninguna nombra a nadie. Una palabra nueva entra acá, jamás por la puerta de atrás.
 */
export const VOCABULARIO_DE_DETALLE = Object.freeze(new Set([
  ...[...VOCABULARIO_DE_FORMATO].map(sinAcentos),
  "a", "al", "de", "del", "la", "el", "en", "y", "o", "no", "por", "esta", "este",
  "banco", "cliente", "clabe", "dato", "verificado", "institucion", "destino", "destinatario",
  "fecha", "numero", "num", "terminacion", "motivo", "rfc", "curp", "nombre",
]));

/**
 * Las SEÑALES de destino, por palabra clave del vocabulario. Cada una es un booleano por renglón
 * que se cuenta POR MOVIMIENTO (¿alguno de sus renglones la trae?). `exige` dice qué más tiene que
 * llevar el renglón para que la señal sea un DATO y no sólo un rótulo:
 *   · `nombre`: alguna palabra fuera del vocabulario (`·`) — el nombre de un banco, una persona;
 *   · `numero4`: un token con 4 o más dígitos — de ahí sale una TERMINACIÓN (migración 0036);
 *   · `algo`: cualquier token fuera del vocabulario (`·` o `#`).
 */
export const SENALES = Object.freeze({
  banco: { claves: ["banco", "enviado", "envio", "recibido"], exige: "nombre" },
  cuenta: { claves: ["cuenta", "clabe", "tarjeta", "terminacion"], exige: "numero4" },
  beneficiario: { claves: ["cliente", "beneficiario", "destinatario", "ordenante"], exige: "nombre" },
  concepto: { claves: ["concepto", "motivo", "referencia", "ref"], exige: "algo" },
  rastreo: { claves: ["rastreo"], exige: "algo" },
});
/** Las que dicen A DÓNDE fue el dinero (la pregunta de D4). `concepto` y `rastreo` no lo dicen. */
export const SENALES_DE_DESTINO = Object.freeze(["banco", "cuenta", "beneficiario"]);

/** Un token del documento → su forma en la máscara. El texto NO sale de acá: sale `#`, `·` o una palabra del vocabulario. */
function formaDeToken(t) {
  const s = sinAcentos(t).replace(/[^a-z0-9]/g, "");
  if (s === "") return null; // puntuación suelta: no es un token
  if (/\d/.test(s)) return "#";
  return VOCABULARIO_DE_DETALLE.has(s) ? s : "·";
}

/**
 * La máscara de un renglón: sus tokens como vocabulario / `#` / `·`, con las corridas de `#` y de
 * `·` colapsadas. FAIL-CLOSED: si un token de salida no es ninguna de esas tres formas, devuelve
 * null y el renglón se cuenta sin máscara. Por construcción no pasa; el guard está para el día que
 * alguien toque `formaDeToken`.
 */
export function mascaraDeRenglon(tokens) {
  const out = [];
  for (const t of tokens) {
    const f = formaDeToken(t);
    if (f === null) continue;
    if ((f === "#" || f === "·") && out[out.length - 1] === f) continue;
    out.push(f);
  }
  if (!out.every((f) => f === "#" || f === "·" || VOCABULARIO_DE_DETALLE.has(f))) return null;
  return out.join(" ");
}

/** Las señales de UN renglón (booleanos). Los dígitos se cuentan adentro y se tiran. */
export function senalesDeRenglon(tokens) {
  const formas = tokens.map(formaDeToken).filter((f) => f !== null);
  const conNumero4 = tokens.some((t) => (String(t).match(/\d/g) || []).length >= 4);
  const tiene = {
    nombre: formas.includes("·"),
    numero4: conNumero4,
    algo: formas.some((f) => f === "·" || f === "#"),
  };
  const out = {};
  for (const [s, { claves, exige }] of Object.entries(SENALES)) {
    out[s] = claves.some((c) => formas.includes(c)) && tiene[exige];
  }
  return out;
}

/** ¿La descripción tiene forma de transferencia? `spei` (y sus grafías OCR) o `transf…`. Se juzga y se tira. */
export function tieneFormaDeTransferencia(descripcion) {
  const palabras = sinAcentos(textoParaAgrupar(descripcion)).split(/[^a-z0-9]+/).filter(Boolean);
  return palabras.some((p) => p === "spei" || p.startsWith("transf"));
}

const grupoVacio = () => ({
  total: 0,
  con_cola: 0,
  por_largo: { 0: 0, 1: 0, "2-4": 0, "5+": 0 },
  al_fin_de_pagina: 0,
  senales: Object.fromEntries(Object.keys(SENALES).map((s) => [s, 0])),
  con_algun_destino: 0,
});

const tramoDeLargo = (n) => (n === 0 ? 0 : n === 1 ? 1 : n <= 4 ? "2-4" : "5+");

/**
 * LA COLA de cada movimiento de un estado: UNA definición, la que este sondeo midió y la que el
 * lector del detalle (`transferencia-detalle.mjs`, recibo 0327) lee. Si cada uno cortara la cola a
 * su manera, el sondeo habría medido un detalle que el lector no ve (o al revés).
 *
 * Devuelve los movimientos en orden de página y renglón, cada uno con su `ref` (`p2:3`, LA MISMA
 * de `extraerMovimientos`), su renglón (reunido o no), sus renglones de cola (tokens) y si la cola
 * llegó al fin de la página. Sólo PALABRAS del documento: quien la consuma decide qué sale.
 *
 * @param {Array} paginas
 * @param {{perfil: object, cols: object, limite: object|null}} opts  la calibración y el límite del perfil
 */
export function movimientosConCola(paginas, { perfil, cols, limite }) {
  const fuera = (pagina, idx) => limite != null
    && (pagina > limite.pagina || (pagina === limite.pagina && idx >= limite.fila));
  const out = { movimientos: [], reunidas: 0 };
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    // PASE 1 — qué banda es movimiento (con la reunión de 0214, la MISMA llamada del extractor) y
    // qué bandas son piezas que la reunión consumió. Hace falta el pase entero antes de contar
    // colas: una pieza de ARRIBA está antes de su ancla y se contaría como cola del anterior.
    const anclas = new Map(); // idx → palabras del renglón (reunido o no)
    const consumidas = new Set();
    filas.forEach((fv, idx) => {
      if (fuera(pg.numero, idx)) return;
      let fila = fv;
      const r = perfil.reunirPartidas(filas, idx, cols, pg);
      if (r?.ok === true) {
        fila = r.palabras;
        out.reunidas += 1;
        for (let k = 1; k <= r.piezas; k++) consumidas.add(r.hacia === "arriba" ? idx - k : idx + k);
      }
      if (perfil.esMovimiento(fila.map((w) => w.texto))) anclas.set(idx, fila);
    });

    // PASE 2 — la cola de cada movimiento, hasta el primer borde.
    for (const [idx, fila] of anclas) {
      const cola = [];
      let finDePagina = true;
      for (let j = idx + 1; j < filas.length; j++) {
        const banda = filas[j];
        const t = banda.map((w) => w.texto);
        if (anclas.has(j) || consumidas.has(j) || fuera(pg.numero, j) || parseFechaBBVA(t[0])
            || columnasDeLaFilaSantanderDebito(banda) || esRenglonDePie(banda)) { finDePagina = false; break; }
        cola.push(t);
      }
      out.movimientos.push({ ref: `p${pg.numero}:${idx + 1}`, pagina: pg.numero, fila: idx, palabras: fila, cola, finDePagina });
    }
  }
  return out;
}

/**
 * El censo de UN estado. Sólo conteos y máscaras (ver la cabecera).
 *
 * @param {Array} paginas  como las da `extraerPaginas`/`parsePaginas`
 * @param {{perfil: object}} opts  el perfil de `PERFILES`; tiene que ser `santander-débito`
 */
export function sondearEstado(paginas, { perfil } = {}) {
  if (perfil?.id !== PERFIL_SONDEABLE) return { ok: false, motivo: MOTIVOS.PERFIL_FUERA_DE_ALCANCE };
  const cols = perfil.calibrar(paginas);
  if (!cols?.ok) return { ok: false, motivo: cols?.motivo || MOTIVOS.SIN_COLUMNAS };
  const limite = perfil.limiteDeDetalle(paginas);

  const censo = {
    ok: true,
    movimientos: 0,
    grupos: Object.fromEntries(GRUPOS.map((g) => [g, grupoVacio()])),
    // Las formas de los renglones de cola de las transferencias de SALIDA: máscara → en cuántas
    // transferencias aparece (una vez por transferencia, aunque se repita).
    formas_salida: {},
    renglones_sin_mascara: 0,
    reunidas: 0,
  };

  const { movimientos, reunidas } = movimientosConCola(paginas, { perfil, cols, limite });
  censo.reunidas = reunidas;
  for (const { palabras: fila, cola, finDePagina } of movimientos) {
    const tokens = fila.map((w) => w.texto);
    const centavos = perfil.leerCentavos(tokens, fila, cols);
    const transferencia = tieneFormaDeTransferencia(perfil.leerDescripcion(tokens));
    const grupo = transferencia && centavos != null && centavos < 0 ? "salida"
      : transferencia && centavos != null && centavos > 0 ? "entrada" : "otros";
    censo.movimientos += 1;

    const G = censo.grupos[grupo];
    G.total += 1;
    G.por_largo[tramoDeLargo(cola.length)] += 1;
    if (!cola.length) continue;
    G.con_cola += 1;
    if (finDePagina) G.al_fin_de_pagina += 1;
    const vistas = new Set();
    const mascaras = new Set();
    for (const t of cola) {
      const s = senalesDeRenglon(t);
      for (const k of Object.keys(SENALES)) if (s[k]) vistas.add(k);
      const m = mascaraDeRenglon(t);
      if (m === null) censo.renglones_sin_mascara += 1;
      else if (m !== "") mascaras.add(m);
    }
    for (const k of vistas) G.senales[k] += 1;
    if (SENALES_DE_DESTINO.some((k) => vistas.has(k))) G.con_algun_destino += 1;
    if (grupo === "salida") for (const m of mascaras) censo.formas_salida[m] = (censo.formas_salida[m] || 0) + 1;
  }
  return censo;
}

/** El cruce contra el LECTOR: el sondeo vio los mismos movimientos que el extractor, o no habla del mismo documento. */
export function cruceConExtractor(censo, extraccion) {
  if (!censo?.ok) return null;
  const fueraDelDetalle = (extraccion?.omitidas || []).filter((o) => o.motivo === "fuera-del-detalle-cuadrable").length;
  const candidatas = (extraccion?.meta?.candidatas ?? 0) - fueraDelDetalle;
  return { sondeo: censo.movimientos, extractor: candidatas, coincide: censo.movimientos === candidatas };
}

/** Suma los censos de varios estados. Las máscaras que aparecen en UNA sola transferencia se pliegan en «otras». */
export function agregarSondeos(censos) {
  const ag = {
    estados: 0, no_sondeables: {}, sin_cruce: 0, movimientos: 0, renglones_sin_mascara: 0, reunidas: 0,
    grupos: Object.fromEntries(GRUPOS.map((g) => [g, grupoVacio()])),
    formas_salida: {}, formas_otras: 0,
  };
  const formas = {};
  for (const c of censos) {
    if (!c?.ok) { const m = c?.motivo || "desconocido"; ag.no_sondeables[m] = (ag.no_sondeables[m] || 0) + 1; continue; }
    ag.estados += 1;
    if (c.cruce && !c.cruce.coincide) ag.sin_cruce += 1;
    ag.movimientos += c.movimientos;
    ag.renglones_sin_mascara += c.renglones_sin_mascara;
    ag.reunidas += c.reunidas;
    for (const g of GRUPOS) {
      const A = ag.grupos[g], B = c.grupos[g];
      for (const k of ["total", "con_cola", "al_fin_de_pagina", "con_algun_destino"]) A[k] += B[k];
      for (const k of Object.keys(A.por_largo)) A.por_largo[k] += B.por_largo[k];
      for (const k of Object.keys(A.senales)) A.senales[k] += B.senales[k];
    }
    for (const [m, n] of Object.entries(c.formas_salida)) formas[m] = (formas[m] || 0) + n;
  }
  for (const [m, n] of Object.entries(formas)) {
    if (n > 1) ag.formas_salida[m] = n; else ag.formas_otras += 1;
  }
  return ag;
}

/** La terminal del capitán mide ~56 columnas (la misma razón de `ops/dev/sondeo.sh`). */
export const ANCHO_DE_LINEA = 56;

const NOMBRE_DE_GRUPO = { salida: "transferencias de SALIDA", entrada: "transferencias de entrada", otros: "otros movimientos (CONTROL)" };

/** Una línea por estado: la etiqueta la pone el llamador (el PERIODO), y es lo único que entra de afuera. */
export function lineasDeSondeo(censo, etiqueta) {
  if (!censo?.ok) return [`${etiqueta}  NO SONDEADO [${censo?.motivo || "desconocido"}]`];
  const g = (k) => `${censo.grupos[k].con_cola}/${censo.grupos[k].total}`;
  const cruce = !censo.cruce ? "  ⚠ sin cruce"
    : censo.cruce.coincide ? "" : `  ⚠ cruce ${censo.cruce.sondeo}≠${censo.cruce.extractor}`;
  return [`${etiqueta}  sal ${g("salida")} · ent ${g("entrada")} · otros ${g("otros")}${cruce}`];
}

/** La leyenda de las líneas por estado. */
export const LEYENDA_POR_ESTADO = "con cola / total: sal(ida) · ent(rada) · otros";

/** El bloque del agregado: lo que el capitán lee para decidir D4. */
export function lineasDeAgregado(ag) {
  const L = [];
  const s = ag.grupos.salida;
  L.push("AGREGADO (sólo conteos)");
  L.push(`  ${ag.estados} estado(s) · ${ag.movimientos} movimientos`);
  for (const [m, n] of Object.entries(ag.no_sondeables)) L.push(`  ⚠ no sondeados: ${n} [${m}]`);
  if (ag.sin_cruce) {
    L.push(`  ⚠ en ${ag.sin_cruce} estado(s) el sondeo NO vio los`);
    L.push("    mismos movimientos que el lector");
  }
  for (const g of GRUPOS) {
    const G = ag.grupos[g];
    L.push("");
    L.push(`  ${NOMBRE_DE_GRUPO[g]}: ${G.total}`);
    L.push(`    con renglones debajo: ${G.con_cola}`);
    L.push(`      1: ${G.por_largo[1]} · 2–4: ${G.por_largo["2-4"]} · 5 o más: ${G.por_largo["5+"]}`);
    L.push(`      hasta el fin de la página: ${G.al_fin_de_pagina}`);
    if (g === "otros") continue;
    L.push("    traen debajo:");
    L.push(`      banco ${G.senales.banco} · cuenta 4+ díg. ${G.senales.cuenta}`);
    L.push(`      beneficiario ${G.senales.beneficiario} · concepto ${G.senales.concepto}`);
    L.push(`      clave de rastreo ${G.senales.rastreo}`);
    L.push(`    con algún dato de DESTINO: ${G.con_algun_destino}`);
  }
  L.push("");
  L.push("  renglones bajo la SALIDA (# número, · otra):");
  const formas = Object.entries(ag.formas_salida).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (!formas.length && !ag.formas_otras) L.push("    (ninguno)");
  for (const [m, n] of formas) L.push(`    ${String(n).padStart(4)}  ${m}`);
  if (ag.formas_otras) L.push(`    ${String(ag.formas_otras).padStart(4)}  otras (una vez cada una)`);
  if (ag.renglones_sin_mascara) L.push(`  ⚠ ${ag.renglones_sin_mascara} renglón(es) con máscara NEGADA`);
  L.push("");
  L.push("  LO QUE DECIDE D4:");
  L.push(`    salidas con dato de destino: ${s.con_algun_destino} de ${s.total}`);
  L.push("    Si el CONTROL trae la misma cola, es la página,");
  L.push("    no el SPEI.");
  return L;
}
