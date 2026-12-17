// proponer — mira el residuo (lo que quedó en `sin-categoria`) y propone reglas nuevas.
//
// POR QUÉ EXISTE: hay 360 reglas escritas a mano y todavía queda ~14% del dinero sin
// clasificar. Escribir la 361 mirando transacciones de a una no escala. Lo que sí escala
// es dar vuelta la pregunta: **¿qué token, si fuera regla, se comería la mayor parte de
// lo que falta?**
//
// TRES DECISIONES QUE NO SON OBVIAS
//
// 1. SE RANKEA POR DINERO, NO POR CONTEO. Medido en este mismo ledger: `transporte`
//    tenía 111 movimientos y 1.4% del dinero. Una lista ordenada por conteo te hace
//    escribir reglas para lo que más aparece en vez de para lo que más pesa.
//
// 2. UNA REGLA NUEVA PUEDE ROBAR. `categorizar()` es primer-match-gana en orden de
//    categoría: un token corto metido en una categoría temprana se lleva transacciones
//    que hoy caen bien en otra, y la cobertura global ni se mueve — sólo se movieron de
//    lugar, en silencio. Por eso cada candidato se prueba contra TODO lo ya clasificado
//    y se reporta a quién le robaría. Un candidato que roba no se oculta: se marca.
//
// 3. ESTA LIB NUNCA VE PESOS. Recibe un `peso` abstracto y devuelve PORCENTAJES del
//    residuo. El que decide no necesita el monto —necesita saber si esta regla se come
//    el 22% de lo que falta o el 0.3%— y así el comando de arriba puede ser leak-safe
//    para cifras por construcción y no por disciplina.
//
// PURO: no toca disco ni base. Fixtures sintéticas en los tests.
//
// P2 (sesión de grupos, 2026-10-06) — TRES ARREGLOS, medidos sobre una copia del ledger:
//  · se agrupa sobre `textoParaAgrupar` (`descriptor.mjs`): `SPEl`/`SPE|` vuelven a ser `spei` y el
//    `de <mes>` con que arranca TODO movimiento de amex se quita — con él delante ningún comercio de
//    amex encabezaba su descriptor y `de mayo` salía propuesto como regla;
//  · un token hecho SÓLO del formato del banco (`pago transferencia spei`, `spei hora`) no es una
//    regla: es la cáscara de una transferencia que no nombra a nadie, y proponerla metería todas
//    las transferencias de la cuenta en una categoría de gasto;
//  · la cobertura prometida se cuenta SIN DOBLE CONTEO: dos tokens que capturan las mismas filas se
//    sumaban dos veces (medido: prometía 16.5% donde la unión real era 13.8%).

import { textoParaAgrupar, esPalabraDeFormato } from "./descriptor.mjs";

/**
 * Ruido ESTRUCTURAL: formas legales y palabras de dirección. No identifican un comercio,
 * identifican una persona moral o un lugar. Deliberadamente corto y genérico — la lista
 * larga de calles y ciudades de México sería infinita y desactualizada, y para eso está
 * la señal de POSICIÓN, que sale de los datos y no de un catálogo.
 */
export const RUIDO_ESTRUCTURAL = new Set([
  "sa", "cv", "sa de", "de cv", "sa de cv", "srl", "de rl", "s de rl", "sapi", "sofom",
  "av", "ave", "avenida", "calle", "blvd", "boulevard", "col", "colonia", "cont",
  "num", "int", "ext", "piso", "local", "esq", "carr", "carretera", "prol",
]);

/**
 * ¿EN QUÉ FRACCIÓN DE SUS APARICIONES EL TOKEN ENCABEZA el descriptor?
 *
 * Es la señal que separa comercio de ubicación sin ninguna lista de lugares: los
 * descriptores de tarjeta arrancan con el comercio y terminan con avenida, ciudad y
 * estado. Con descriptores inventados de la misma forma: `zorpet7`, `vercel`, `smart` y `reversion` encabezan el
 * 100% de las veces; `brisa`, `nova`, `vega` y `nuevo` NUNCA.
 *
 * Se prefirió esto a un umbral sobre la posición media, y la razón importa: la posición
 * media obliga a elegir un número ("¿0.25 o 0.5?") que no sale de ningún lado y que uno
 * termina moviendo hasta que la lista se ve bien — que es ajustar la medición al
 * resultado deseado. "Encabeza el descriptor" es una afirmación verificable, no un
 * parámetro. La posición media se sigue reportando, como contexto para el que mira.
 */
export function posicionRelativa(descripcion, token) {
  const palabras = normalizarDescripcion(descripcion).split(" ").filter(Boolean);
  if (palabras.length <= 1) return 0;
  const t = token.split(" ")[0];
  const i = palabras.indexOf(t);
  return i < 0 ? null : i / (palabras.length - 1);
}

/**
 * Normaliza una descripción para generar tokens: SPEI unificado y sin el `de <mes>` del arranque
 * (`textoParaAgrupar`), minúsculas, sin puntuación, colapsada.
 */
export function normalizarDescripcion(d) {
  return textoParaAgrupar(d)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")   // puntuación fuera; acentos SE CONSERVAN
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tokens candidatos de una descripción: n-gramas de 1 a `maxPalabras` palabras.
 *
 * Se descartan los que son puro número (una referencia de 8 dígitos matchea una sola
 * transacción y nunca sirve como regla) y los más cortos que `minLen` (un token de 3
 * letras dentro de otra palabra es una máquina de falsos positivos).
 */
export function tokensCandidatos(descripcion, { minLen = 4, maxPalabras = 3 } = {}) {
  const palabras = normalizarDescripcion(descripcion).split(" ").filter(Boolean);
  const out = new Set();
  for (let n = 1; n <= maxPalabras; n++) {
    for (let i = 0; i + n <= palabras.length; i++) {
      const t = palabras.slice(i, i + n).join(" ");
      if (t.length < minLen) continue;
      if (/^\d+$/.test(t.replace(/\s/g, ""))) continue;
      out.add(t);
    }
  }
  return [...out];
}

/**
 * @param {object} p
 * @param {Array<{descripcion:string, peso:number}>} p.residuo      lo que quedó sin categoría
 * @param {Array<{descripcion:string, categoria:string}>} p.clasificadas  lo que YA tiene categoría
 * @param {number} [p.minN=2]   un token que sólo aparece una vez no es una regla, es un caso
 * @param {number} [p.top=25]
 * @returns {{propuestas:Array, pesoResiduo:number, cubiertoPct:number}}
 */
export function proponer({ residuo = [], clasificadas = [], minN = 2, top = 25, minLen = 4, maxPalabras = 3, minFraccionInicio = 0.5 } = {}) {
  const pesoResiduo = residuo.reduce((s, r) => s + Math.abs(r.peso || 0), 0);

  // token -> {n, peso, posiciones}
  const acc = new Map();
  for (const r of residuo) {
    for (const t of tokensCandidatos(r.descripcion, { minLen, maxPalabras })) {
      const e = acc.get(t) || { n: 0, peso: 0, pos: [], inicio: 0 };
      e.n += 1;
      e.peso += Math.abs(r.peso || 0);
      const p = posicionRelativa(r.descripcion, t);
      if (p != null) e.pos.push(p);
      if (normalizarDescripcion(r.descripcion).startsWith(t)) e.inicio += 1;
      acc.set(t, e);
    }
  }

  // Índice de lo ya clasificado, normalizado una sola vez: sin esto, probar 10.000
  // candidatos contra 500 transacciones es un producto cartesiano por token.
  const yaClasificadas = clasificadas.map((c) => ({
    d: normalizarDescripcion(c.descripcion),
    categoria: c.categoria,
  }));

  const propuestas = [];
  for (const [token, e] of acc) {
    if (e.n < minN) continue;
    if (esCascara(token)) continue;
    const roba = new Map();
    for (const c of yaClasificadas) {
      if (c.d.includes(token)) roba.set(c.categoria, (roba.get(c.categoria) || 0) + 1);
    }
    const posMedia = e.pos.length ? e.pos.reduce((s, x) => s + x, 0) / e.pos.length : 0;
    const fracInicio = e.n ? e.inicio / e.n : 0;
    const esRuido = RUIDO_ESTRUCTURAL.has(token) || token.split(" ").every((w) => RUIDO_ESTRUCTURAL.has(w));
    propuestas.push({
      token,
      n: e.n,
      pct: pesoResiduo > 0 ? (e.peso / pesoResiduo) * 100 : 0,
      posMedia,
      fracInicio,
      roba: [...roba.entries()].map(([categoria, n]) => ({ categoria, n }))
        .sort((a, b) => b.n - a.n),
      // SEGURO y ESPECÍFICO son cosas distintas, y confundirlas fue un defecto de la
      // primera versión: ofrecía "de cv" y "coah" marcados como seguros. Seguro = no le
      // roba a nadie HOY. Específico = identifica un comercio, no una forma legal ni un
      // lugar. Una regla sirve sólo si es las dos.
      get seguro() { return this.roba.length === 0; },
      get especifico() { return !esRuido && this.fracInicio >= minFraccionInicio; },
      get bueno() { return this.seguro && this.especifico; },
    });
  }

  // Orden: primero los BUENOS (seguros y específicos: se aplican sin pensar), después los
  // seguros pero sospechosos de ser ubicación, y al final los que roban. Dentro de cada
  // grupo, por peso. Mezclarlos hace que un candidato goloso pero malo encabece la lista
  // y se aplique sin leer la letra chica — que es exactamente lo que pasó la primera vez.
  const rango = (p) => (p.bueno ? 0 : p.seguro ? 1 : 2);
  propuestas.sort((a, b) => rango(a) - rango(b) || b.pct - a.pct);

  // Un token contenido en otro que captura lo mismo es ruido: "farmacia" y
  // "farmacia lunaria" con el mismo n y el mismo peso son la misma regla escrita
  // dos veces. Se queda el MÁS CORTO —captura igual o más— y se descarta el largo.
  const vistos = [];
  const podadas = [];
  for (const p of propuestas) {
    const redundante = vistos.some((v) => p.token.includes(v.token) && v.n >= p.n && Math.abs(v.pct - p.pct) < 0.01);
    if (redundante) continue;
    vistos.push(p);
    podadas.push(p);
  }

  const elegidas = podadas.slice(0, top);
  // La cobertura se cuenta sólo sobre las BUENAS. Contar las que probablemente sean una
  // ciudad prometería una cobertura que no vas a querer aplicar. Y se cuenta la UNIÓN de lo
  // que capturan: dos buenas que comparten filas no cubren dos veces el mismo dinero.
  const buenas = elegidas.filter((p) => p.bueno).map((p) => p.token);
  let cubierto = 0;
  if (buenas.length) {
    for (const r of residuo) {
      const d = normalizarDescripcion(r.descripcion);
      if (buenas.some((t) => d.includes(t))) cubierto += Math.abs(r.peso || 0);
    }
  }
  return { propuestas: elegidas, pesoResiduo, cubiertoPct: pesoResiduo > 0 ? (cubierto / pesoResiduo) * 100 : 0 };
}

/** ¿El token está hecho SÓLO del formato del banco o de ruido legal? Entonces no nombra a nadie. */
export function esCascara(token) {
  return String(token).split(" ").every((w) => w.length < 3 || esPalabraDeFormato(w) || RUIDO_ESTRUCTURAL.has(w));
}

/**
 * Simula agregar una regla: cuánto del residuo captura y a quién le roba. Es la misma
 * cuenta que hace `proponer`, pero para un token que se le ocurrió al titular y no salió
 * de la lista. El sistema señala; él también.
 */
export function simular(token, { residuo = [], clasificadas = [] } = {}) {
  const t = normalizarDescripcion(token);
  const pesoResiduo = residuo.reduce((s, r) => s + Math.abs(r.peso || 0), 0);
  let n = 0, peso = 0;
  for (const r of residuo) {
    if (normalizarDescripcion(r.descripcion).includes(t)) { n += 1; peso += Math.abs(r.peso || 0); }
  }
  const roba = new Map();
  for (const c of clasificadas) {
    if (normalizarDescripcion(c.descripcion).includes(t)) roba.set(c.categoria, (roba.get(c.categoria) || 0) + 1);
  }
  return {
    token: t,
    n,
    pct: pesoResiduo > 0 ? (peso / pesoResiduo) * 100 : 0,
    roba: [...roba.entries()].map(([categoria, k]) => ({ categoria, n: k })).sort((a, b) => b.n - a.n),
  };
}
