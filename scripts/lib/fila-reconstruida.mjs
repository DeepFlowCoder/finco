// fila-reconstruida — la ÚLTIMA clase de defecto de lectura que dejaba un mes afuera: la fila
// PERDIDA ENTERA. Y la única forma legítima de recuperarla: UNIR DOS FUENTES QUE YA EXISTEN.
//
// ─── LAS DOS CLASES, Y POR QUÉ ÉSTA ERA LA QUE FALTABA ──────────────────────────────────────
// Una fila CAPTURADA con el importe mal leído es una mentira plausible, y ya tiene carril: la
// cadena la acusa, dos lectores la releen, el capitán la corrige y el cuadre arbitra (§DL).
// Una fila PERDIDA ENTERA es lo contrario: el OCR no pudo parsear su importe, `extraerMovimientos`
// la descartó con motivo (`importe-no-parseable`) y NO ESTÁ. Es una AUSENCIA. Si el mes entrara,
// al ledger le faltaría un movimiento y su aserción de saldo quedaría rota para siempre, que es
// peor que la ausencia del mes entero. Por eso hasta hoy el mes se quedaba fuera, y `correccion-
// fila.mjs` la rechazaba por su nombre (`fila-perdida-fuera-de-alcance`): corregir un número y
// reinstalar un renglón no son el mismo acto.
//
// ─── LA LÍNEA QUE ESTE MÓDULO NO CRUZA ──────────────────────────────────────────────────────
// **NUNCA SE INVENTA UN MOVIMIENTO.** Reconstruir es unir DOS MITADES QUE EXISTEN, cada una de
// una fuente que no depende de la otra:
//
//   · EL IMPORTE lo aporta la CADENA DE SALDO CORRIDO del propio documento. La fila perdida
//     conservó su celda de saldo —la lee otra columna de píxeles, y no depende de haber leído
//     bien el importe— así que entra a la cadena como un NODO y `saldo[perdida] − saldo[anterior]`
//     es el importe que el banco afirma. Es el MISMO testigo del tercer lector (`tercer-lector.mjs`),
//     con el MISMO permiso, sin aflojarlo: los dos saldos del paso tienen que estar sostenidos
//     cada uno por otro paso que SÍ cierra.
//   · EL RESTO DE LA FILA —fecha, descripción, banda, saldo— lo aporta LA FILA DESCARTADA. Se
//     leyó bien; lo único que falló fue el importe. Hasta el 2026-09-09 esos cuatro datos se
//     calculaban y se TIRABAN una línea después del descarte (`pdf-estado.mjs`), y con ellos se
//     iba la única forma de reinstalar el renglón sin inventarlo.
//
// SI FALTA CUALQUIERA DE LAS DOS, NO HAY RECONSTRUCCIÓN: hay una invención con cara de dato, y
// eso es peor que un mes bloqueado. Cada negativa sale NOMBRADA, nunca en silencio.
//
// ─── LO QUE NO CUBRE, DECLARADO ─────────────────────────────────────────────────────────────
//   1. UNA PERDIDA SIN SALDO CORRIDO. Sin su celda de saldo no es un nodo: el paso que la abarca
//      sigue siendo un `hueco` ciego y la cadena no tiene de dónde derivar su importe.
//   2. DOS PERDIDAS SEGUIDAS. El saldo del medio queda apoyado sólo en dos pasos con un
//      desconocido cada uno. Si ESE saldo estuviera mal leído, los dos importes derivados
//      saldrían mal en direcciones que se cancelan y el cuadre cerraría igual. La negativa no
//      necesita una regla nueva: sale del permiso del tercer lector, que un paso INCÓGNITA no
//      sostiene ningún saldo.
//   3. UNA PERDIDA SIN FECHA O SIN DESCRIPCIÓN USABLE. Un movimiento sin fecha no se puede
//      fechar y uno sin descripción no se puede leer; el propio extractor rechaza una fila buena
//      por `descripcion-vacia`. Reinstalarla con un texto puesto por nosotros sería inventar.
//      MEDIDO en el perfil `santander-débito` —el único con cadena hoy—: esas dos ausencias son
//      inalcanzables, porque `esMovimiento` ya exige la fecha explícita al frente y un TXT
//      después, así que toda perdida trae las dos. El guard queda igual, fail-closed, para el
//      próximo perfil: un alcance medido hoy no es una garantía de mañana.
//   4. UNA PERDIDA DE UN PERFIL QUE FIRMA POR CLASE (tabla de composición). El signo de esa fila
//      lo pondría su clase, y una fila descartada nunca pasó por `componer`. Se declara pendiente
//      en vez de firmarla con el signo de nadie.
//   5. LA COLUMNA. Acá no hay importe leído contra el cual contrastar el sentido, así que el
//      guard `implicado-cambia-de-columna` del tercer lector no tiene con qué morder: la columna
//      la decide el SIGNO DEL SALTO, que es lo único que el documento dice sobre esa fila. Es
//      una diferencia real con el otro carril y va escrita, no disimulada.
//   6. EL DOCUMENTO MAL LEÍDO EN SU COLUMNA DE SALDO. Igual que el tercer lector: la cadena es
//      independiente del OCR de la FILA, no del DOCUMENTO. Lo que queda de red es el árbitro.
//
// ─── NINGUNA FILA ENTRA POR UNA PUERTA PROPIA ───────────────────────────────────────────────
// Lo que este módulo produce son REINSTALACIONES, y pasan por el MISMO `arbitrarPorElCuadre` que
// las propuestas del segundo lector, del capitán y de la cadena: tolerancia CERO, TODO O NADA, y
// con los DOS LADOS de la composición cerrando, no sólo el neto. Una fila reconstruida que haga
// cuadrar el neto y deje la composición coja se rechaza igual que cualquier otra propuesta.
//
// PURO: sin disco, sin PDF, sin base, sin binarios. LEAK-SAFE hacia afuera: las líneas llevan
// referencias de fila, motivos y conteos. El importe y la descripción viajan DENTRO de la
// estructura que va al árbitro y al ledger, jamás en una línea que este módulo imprima.

import { glosaDeAcusacion } from "./filas-sospechosas.mjs";

/**
 * Con qué se firma cada mitad de una fila reconstruida. Son DOS nombres y no uno a propósito:
 * lo que vuelve legítima la reconstrucción es que las dos mitades vengan de fuentes que no
 * dependen la una de la otra, y un solo nombre borraría exactamente esa propiedad.
 */
export const IMPORTE_POR = "cadena-de-saldo";
export const RESTO_POR = "fila-descartada";

/** Cómo se firma el proponente en el árbitro y en la huella: un solo acto, dos mitades. */
export const PROPONENTE = `${IMPORTE_POR}+${RESTO_POR}`;

/**
 * Traduce lo que la cadena implica para las filas perdidas en REINSTALACIONES para el árbitro.
 *
 * NO decide si el mes entra: eso lo decide `arbitrarPorElCuadre`. Acá viven las puertas de la
 * EVIDENCIA (las dos mitades existen y alcanzan); la del CUADRE es de todos.
 *
 * @param {object} acusacion  lo que devolvió `acusarPorCadena` (con `reconstrucciones`)
 * @param {object} opts
 * @param {Array<{ref, pagina, y0, y1, fecha, descripcion, saldo_centavos, clase_pendiente?}>} opts.perdidas
 *        lo que `extraerMovimientos` conservó de cada fila descartada por `importe-no-parseable`.
 * @returns {{puede:boolean, motivo?:string,
 *           reinstalaciones:Array<object>,
 *           sinReconstruir:Array<{ref:string, motivo:string}>}}
 */
export function planDeReconstruccion(acusacion, { perdidas = [] } = {}) {
  const vacio = { reinstalaciones: [], sinReconstruir: [] };
  if (!acusacion) return { puede: false, motivo: "sin-acusacion", ...vacio };
  if (acusacion.puede !== true) return { puede: false, motivo: acusacion.motivo || "sin-acusacion", ...vacio };

  const porRef = new Map((perdidas || []).map((p) => [p.ref, p]));
  const reinstalaciones = [];
  const sinReconstruir = [];
  // Se recorre lo que dijo LA CADENA, no lo que trae el llamador: una perdida sobre la que la
  // cadena no se pronunció no tiene la mitad del importe, y sin ella no hay nada que unir.
  for (const rec of acusacion.reconstrucciones || []) {
    const p = porRef.get(rec.ref);
    if (!p) { sinReconstruir.push({ ref: rec.ref, motivo: "perdida-sin-datos-de-la-fila" }); continue; }
    if (rec.fundamento !== "corroborado" || !Number.isFinite(rec.centavos)) {
      sinReconstruir.push({ ref: rec.ref, motivo: rec.fundamento });
      continue;
    }
    if (p.clase_pendiente) { sinReconstruir.push({ ref: rec.ref, motivo: "perdida-sin-clase" }); continue; }
    if (typeof p.fecha !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.fecha)) {
      sinReconstruir.push({ ref: rec.ref, motivo: "perdida-sin-fecha" });
      continue;
    }
    if (typeof p.descripcion !== "string" || p.descripcion.trim() === "") {
      sinReconstruir.push({ ref: rec.ref, motivo: "perdida-sin-descripcion" });
      continue;
    }
    reinstalaciones.push({
      // La fila queda con la MISMA forma que una leída —el ledger no tiene dos esquemas— más
      // las dos marcas que dicen que NO se leyó, se dedujo, y de dónde salió cada mitad.
      fecha: p.fecha,
      descripcion: p.descripcion,
      ref: p.ref,
      pagina: p.pagina ?? null,
      y0: p.y0 ?? null,
      y1: p.y1 ?? null,
      monto_centavos: rec.centavos,
      moneda: "MXN",
      saldo_centavos: Number.isFinite(p.saldo_centavos) ? p.saldo_centavos : null,
      reconstruida_importe_por: IMPORTE_POR,
      reconstruida_resto_por: RESTO_POR,
    });
  }
  // Y las perdidas de las que la cadena NI SIQUIERA HABLÓ: sin saldo corrido no son nodos, así
  // que no aparecen en `reconstrucciones`. Callarlas dejaría un hueco sin nombre en el reporte.
  for (const p of perdidas || []) {
    if ((acusacion.reconstrucciones || []).some((r) => r.ref === p.ref)) continue;
    sinReconstruir.push({ ref: p.ref, motivo: "perdida-sin-saldo-corrido" });
  }
  return { puede: true, reinstalaciones, sinReconstruir };
}

export const GLOSAS_DE_RECONSTRUCCION = {
  "sin-acusacion": "no hay acusación de la cadena sobre la que apoyarse",
  "perdida-sin-saldo-corrido": "esa fila perdió también su celda de saldo: no es un nodo de la cadena, así que no hay de dónde derivar su importe",
  "perdida-sin-datos-de-la-fila": "la cadena implica un importe para esa fila, pero el extractor no conservó nada de ella: falta la otra mitad",
  "perdida-sin-fecha": "esa fila no conservó una fecha usable. Sólo el camino de fecha EXPLÍCITA la conserva: una fecha DERIVADA saldría de un orden en el que esta fila no participó",
  "perdida-sin-descripcion": "esa fila no conservó descripción, y el extractor ya rechaza una fila buena por `descripcion-vacia`. Ponerle un texto nuestro sería inventarlo",
  "perdida-sin-clase": "este perfil firma el signo de cada fila por su CLASE (tabla de composición) y una fila descartada nunca pasó por ella",
};

export function glosaDeReconstruccion(motivo) {
  return GLOSAS_DE_RECONSTRUCCION[motivo] || glosaDeAcusacion(motivo) || null;
}

/**
 * El reporte de la reconstrucción, en texto. PURA y LEAK-SAFE: referencias, motivos y conteos.
 *
 * Lo que se imprime NO es el movimiento reconstruido: es ESTA FILA · SE PUDO O NO · POR QUÉ. El
 * importe y la descripción siguen siendo del ledger.
 */
export function lineasDeReconstruccion(r) {
  const cabeza = "  reconstrucción de fila PERDIDA — importe de la CADENA DE SALDO · resto de la FILA DESCARTADA (dos fuentes independientes)";
  if (!r || r.puede !== true) {
    const g = glosaDeReconstruccion(r?.motivo);
    return [`${cabeza}: NO PUEDE OPINAR [${r?.motivo || "?"}]${g ? ` — ${g}` : ""}`];
  }
  const out = [cabeza];
  for (const x of r.reinstalaciones) {
    out.push(`    ${x.ref}  RECONSTRUYE  — las DOS mitades existen: el importe que el salto del saldo implica y el resto de la fila que sí se leyó`);
  }
  for (const s of r.sinReconstruir) {
    out.push(`    ${s.ref}  NO SE PUEDE  [${s.motivo}] — ${glosaDeReconstruccion(s.motivo) || "falta una de las dos mitades"}`);
  }
  out.push(`    total: ${r.reinstalaciones.length} reconstruida(s) · ${r.sinReconstruir.length} sin reconstruir`);
  if (!r.reinstalaciones.length && r.sinReconstruir.length) {
    out.push("    NADA se reinstala: una fila con una sola mitad no es un movimiento, es una invención con cara de dato.");
  }
  return out;
}

/**
 * La HUELLA append-only de una fila RECONSTRUIDA. Mismo rail de archivo y misma forma (JSONL)
 * que `entradaDeCorreccion` (`correccion-fila.mjs`), y por la misma razón: lo que hace auditable
 * después un número que nadie tecleó es que quede escrito de dónde salió.
 *
 * El `acto` va NOMBRADO y es distinto: corregir el monto de una fila que está y reinstalar una
 * fila que no estaba son dos cosas, y un log que las llamara igual haría creer que el mes tenía
 * todos sus renglones. Las DOS MITADES van por separado, que es la propiedad que vuelve legítima
 * la reconstrucción.
 *
 * LEAK-SAFE: ni el importe ni la descripción van acá. Viven donde viven todos los montos —el
 * ledger— y con `origen_sha256` + `fila` se los encuentra.
 */
export function entradaDeReconstruccion({ fecha, institucion, periodo, sha, perfil, ref, motivo }) {
  return `${JSON.stringify({
    fecha, institucion, periodo, origen_sha256: sha ?? null, perfil,
    acto: "reconstruccion-de-fila-perdida",
    fila: ref, acusacion: "importe-no-parseable",
    importe_por: IMPORTE_POR, resto_por: RESTO_POR,
    decidido_por: PROPONENTE, fuente: "estado-de-cuenta",
    motivo: motivo ?? null, cuadre: "exacto",
  })}\n`;
}
