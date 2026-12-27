// @ts-check
// ingesta-pdf/inspeccion — `--inspeccionar`: row shapes and counts for profiling a new issuer.

import { agruparFilas, firmaFila, formaToken, parseImporteACentavos, extraerMovimientos, perfilesDisponibles } from "../pdf-estado.mjs";
import { contarCadena, interpretar } from "../cadena-saldo.mjs";
import { leerCorteDelDocumento, compararCorte } from "../corte-de-artefacto.mjs";

// --- Modo perfilado: SÓLO formas y conteos. Cero contenido, por construcción. ---
export function inspeccionar(args, paginas) {
  const firmas = new Map();
  let filasTotales = 0;
  console.log(`ingesta-pdf --inspeccionar: ${paginas.length} página(s)`);
  console.log(`${"pág".padStart(4)} ${"palabras".padStart(9)} ${"filas".padStart(6)}`);
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    filasTotales += filas.length;
    console.log(`${String(pg.numero).padStart(4)} ${String(pg.palabras.length).padStart(9)} ${String(filas.length).padStart(6)}`);
    for (const f of filas) {
      const toks = f.map((w) => w.texto);
      if (!toks.some((t) => /^\$?\s?-?\d{1,3}(?:,\d{3})*\.\d{2}-?$/.test(t) || /^\$?\s?-?\d+\.\d{2}-?$/.test(t))) continue;
      const k = firmaFila(toks);
      firmas.set(k, (firmas.get(k) || 0) + 1);
    }
  }
  console.log(`\nFIRMAS de fila que contienen un importe (forma pura, cero contenido):`);
  [...firmas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)
    .forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`));
  const r = extraerMovimientos(paginas, { periodo: args.periodo || "2000-01" });
  console.log(`\n  filas visuales totales : ${filasTotales}`);
  console.log(`  candidatas con el perfil 'generico' (DD…IMPORTE): ${r.meta.candidatas}`);
  console.log(`  perfiles disponibles   : ${perfilesDisponibles().join(", ")}`);
  console.log("  (sólo formas y conteos — este modo no puede imprimir un monto ni una descripción)");
  if (args["leer-corte"]) {
    // --leer-corte — el día de corte del DOCUMENTO por la puerta sancionada. Lee la fecha de corte
    // internamente (mismo tokenizador) y emite SÓLO bits: legible sí/no · coincide con --declarado
    // sí/no. Cero fechas, cero días en stdout. NO cablea consecuencia: sólo mide.
    const r = leerCorteDelDocumento(paginas);
    const declarado = Number.isFinite(Number(args.declarado)) ? Number(args.declarado) : null;
    console.log("\nCORTE DEL DOCUMENTO (leak-safe: bits, cero fechas)");
    // tsc does not narrow on `r.encontrado` (the project checks without strictNullChecks): the cast names the refusal.
    console.log(`  trae corte legible : ${r.encontrado ? "sí" : `no [${/** @type {{ encontrado: false, motivo: string }} */ (r).motivo}]`}`);
    if (declarado != null) {
      const cmp = compararCorte({ documento: r.encontrado ? r.dia : null, declarado });
      console.log(`  coincide con declarado : ${cmp.coincide ? "sí" : "no"} [${cmp.motivo}]`);
    }
  }
  if (args.cadena) {
    // --cadena — DESAMBIGUA cuál importe es el saldo corrido por la ARITMÉTICA de la cadena, y
    // BARRE el selector en 3 escalones para cazar el corte por OMISIÓN (un movimiento real con
    // otra firma que el selector estrecho salta). MISMO instrumento: mismo agruparFilas, mismo
    // parseImporteACentavos, misma firmaFila. Lee importes internamente y emite SÓLO conteos e
    // índices de transición. Cero montos, cero descripciones, cero fechas.
    const tol = Number.isFinite(Number(args.tol)) ? Math.abs(Number(args.tol)) : 0;
    const fmt = (f, n) => (f.length === 0 ? "—" : f.length === n ? "todas" : f.join(", "));
    // El par a encadenar = el ÚLTIMO par consecutivo IMPORTE|IMPORTE de la fila (movimiento·saldo).
    const parDe = (toks) => {
      let par = null;
      for (let i = 0; i + 1 < toks.length; i++) {
        if (formaToken(toks[i]) === "IMPORTE" && formaToken(toks[i + 1]) === "IMPORTE") {
          const a = parseImporteACentavos(toks[i]), b = parseImporteACentavos(toks[i + 1]);
          if (a !== null && b !== null) par = [a, b];
        }
      }
      return par;
    };
    // Selección en ORDEN DE DOCUMENTO bajo un predicado sobre la FIRMA. Cada escalón ensancha el
    // predicado: los movimientos antes omitidos se insertan en su posición y la cadena se remide.
    const medir = (pred) => {
      const sel = []; let ord = 0;
      for (const pg of paginas) {
        for (const fila of agruparFilas(pg.palabras)) {
          ord += 1;
          const toks = fila.map((w) => w.texto);
          if (!pred(firmaFila(toks))) continue;
          const par = parDe(toks);
          if (par) sel.push({ par, pagina: pg.numero, ord });
        }
      }
      return { sel, c: contarCadena(sel.map((s) => s.par), tol) };
    };
    const anotarCon = (sel) => (i) => {
      const a = sel[i - 1], b = sel[i];
      const hueco = b.ord - a.ord - 1;
      const borde = a.pagina !== b.pagina ? `p${a.pagina}→p${b.pagina}` : `p${a.pagina}`;
      return `${i}[${borde}${hueco ? `,hueco=${hueco}` : ""}]`;
    };
    // Predicados CUMULATIVOS. 3 ⊇ 2 ⊇ 1. Si al ensanchar los fallos caen a ~0 ⇒ el corte era por
    // omisión y la cadena SÍ cierra sobre el conjunto correcto. Si 3 EMPEORA vs 2, el ensanche
    // metió filas no-movimiento: el óptimo está en el medio, y eso es información (por eso índices).
    const dosImportesAlFinal = (f) => /IMPORTE\|IMPORTE$/.test(f) && !/IMPORTE\|IMPORTE\|IMPORTE$/.test(f);
    const escalones = [
      ["1 · exacto   firma == TXT|NUM|TXT|IMPORTE|IMPORTE", (f) => f === "TXT|NUM|TXT|IMPORTE|IMPORTE"],
      ["2 · familia  head TXT|NUM|TXT  &  contiene IMPORTE|IMPORTE", (f) => f.startsWith("TXT|NUM|TXT") && f.includes("IMPORTE|IMPORTE")],
      ["3 · cola-2   escalón 2  +  toda fila que TERMINE en exactamente dos IMPORTE",
        (f) => (f.startsWith("TXT|NUM|TXT") && f.includes("IMPORTE|IMPORTE")) || dosImportesAlFinal(f)],
    ];
    console.log("\nCADENA DE SALDO CORRIDO — barrido de selector (leak-safe: conteos e índices, cero montos)");
    console.log(`  tolerancia: ${tol}¢`);
    for (const [etq, pred] of escalones) {
      const { sel, c } = medir(pred);
      const an = anotarCon(sel);
      const cortes = c.fallos_a.length && c.fallos_a.length < c.n_transiciones
        ? c.fallos_a.map(an).join("  ")
        : fmt(c.fallos_a, c.n_transiciones);
      console.log(`\n  escalón ${etq}`);
      console.log(`    filas ${sel.length} · transiciones ${c.n_transiciones}   H_A ${c.h_a}/${c.n_transiciones}   H_B ${c.h_b}/${c.n_transiciones}   veredicto ${interpretar(c).veredicto}`);
      console.log(`    H_A falla en: ${cortes}`);
    }
  }
  process.exit(0);
}
