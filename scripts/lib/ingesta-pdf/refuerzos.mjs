// @ts-check
// ingesta-pdf/refuerzos — the first extraction of the detail and the extra readings its profile declares
// (the full-page reinforcement, the amounts column, the dates strip), each adopted only if the month
// balances exactly on both sides.

import { extraerMovimientos, extraerTotales, verificarContraTotales } from "../pdf-estado.mjs";
import { extraerPaginas, leerRecortes, LANG_OCR } from "../extraer-paginas.mjs";
import { subChequeoComposicion } from "../movimientos-composicion.mjs";
import { relecturaColumnaDeArtefacto, relecturaFranjaDeArtefacto } from "../perfil-de-artefacto.mjs";
import { disparoDeRefuerzoDetalle, reforzarLecturaPorCuadre } from "../reforzar-lectura.mjs";
import { columnaDeImportes, releerColumna, NEGATIVAS_DE_COLUMNA } from "../relectura-columna.mjs";
import { extenderConFranja, NEGATIVAS_DE_FRANJA } from "../relectura-franja.mjs";

// tsc does not narrow a result on `!x.ok` (the project checks without strictNullChecks), so a refusal branch
// reads the refusal's fields through the result cast to its refusal.
/** @typedef {{ ok: false, motivo: string }} Negativa */

export function extraerConRefuerzos({ args, paginas, perfil, baseRefuerzo, conRayas, refuerzoDelPerfil }) {
  const opcionesMovimiento = {
    mesInicio: args["mes-inicio"],
    corte: args.corte != null ? Number(args.corte) : undefined,
  };
  let r = extraerMovimientos(paginas, { periodo: args.periodo, perfil, ...opcionesMovimiento });
  let totales = r.ok ? extraerTotales(paginas, perfil) : null;
  let ver = r.ok ? verificarContraTotales(r.filas, totales, perfil.tolerancia_centavos ?? 0) : null;
  let sub = r.ok ? subChequeoComposicion(r.filas, totales) : null;

  // ─── SPEC-F2§B11-refuerzo — relectura COMPLETA del detalle con Vision 600 ───────────────────
  // Sólo la primera lectura decide si se paga: descuadre, totales no verificables o cero
  // movimientos. La segunda no mezcla bandas y sólo sustituye si CUADRA EXACTO Y cierra los dos
  // lados de composición. Toda negativa conserva `paginas`, `r`, `totales`, `ver` y `sub` de la
  // primera para que el rechazo original siga siendo el que sale. El anuncio es leak-safe.
  let refuerzoMotivo = null;
  let refuerzoConteos = null;
  // La lectura del refuerzo y su estado, cuando se leyó y NO se adoptó: son la BASE del tercer
  // intento (la relectura de la columna, §B11-COLUMNA, abajo).
  let refuerzoLeido = null;
  // La franja (§B11-FRANJA) es el CUARTO intento: sólo si la columna tampoco se adoptó.
  let columnaAdoptada = false;
  // Los recortes de la franja se leen con el MISMO motor y dpi del refuerzo, en UNA invocación del
  // motor (`leerRecortes`). ⚠ `?? undefined`, por la misma razón que el refuerzo: `dpi: null` aborta.
  const leerFranja = (cfg) => (tramos) => leerRecortes(args.file, {
    recortes: tramos, motor: cfg.motor, lang: args.lang || LANG_OCR, dpi: cfg.dpi ?? undefined,
  });
  const disparoRefuerzo = disparoDeRefuerzoDetalle({ extraccion: r, verificacion: ver });
  if (refuerzoDelPerfil && disparoRefuerzo && baseRefuerzo) {
    // La base YA ES la lectura del refuerzo: correrla otra vez daría la misma lectura con el doble
    // de memoria. Se dice, para que nadie lea en el log que el refuerzo «no se intentó».
    console.error(`  refuerzo del detalle: no se corre — la lectura de base YA es la del refuerzo (motor ${refuerzoDelPerfil.motor} · dpi ${refuerzoDelPerfil.dpi ?? "default"})`);
    // SPEC-F2§B11-FRANJA — y la base del carril manual es la LECTURA EXTENDIDA: la del refuerzo con
    // las celdas vacías de la franja fechas + descripción rellenadas por su relectura. Sin compuerta: acá
    // el juez de salida es el del carril (cuadre exacto, los dos lados, todo o nada) sobre lo que el
    // capitán declare. MEDIDO (likeu 2026-08): de 36 renglones a 51, y de 60 valores tecleados contra
    // el papel a UNA corrección. Es SÓLO relleno —ninguna palabra del refuerzo se quita ni se mueve, y
    // ningún renglón que el refuerzo ya captura se toca—, así que la base no puede perder lo que hoy
    // tiene; la columna de importes (§B11-COLUMNA) NO entra acá, porque como partición puede quitar
    // (medido: le deja el pie ilegible a likeu 2026-07, que entró por este carril).
    const franjaManual = relecturaFranjaDeArtefacto({ institucion: args.institucion, override: args.perfil });
    if (franjaManual) {
      const cab = `  base del carril manual: la del refuerzo + la franja de fechas y descripción releída (motor ${franjaManual.motor} · dpi ${franjaManual.dpi ?? "default"} · tramos de ≤${franjaManual.renglones} renglones · sólo celdas vacías)`;
      const filasBase = r.ok ? r.filas : [];
      try {
        const ext = extenderConFranja(paginas, { renglones: franjaManual.renglones, celdas: franjaManual.celdas, filas: filasBase }, leerFranja(franjaManual));
        if (!ext.ok) {
          const negativa = /** @type {Negativa} */ (ext);
          console.error(`${cab} · no se usa [${negativa.motivo}] — ${NEGATIVAS_DE_FRANJA[negativa.motivo] ?? "sin glosa"}; la base es la del refuerzo`);
        } else {
          const rExt = extraerMovimientos(ext.paginas, { periodo: args.periodo, perfil, ...opcionesMovimiento });
          const forma = `${ext.franja.tramos.length} tramo(s) en ${ext.franja.tablas} tabla(s) del detalle · ${ext.celdas} celda(s) rellenada(s) en ${ext.renglones} renglón(es)`;
          if (!rExt.ok) {
            console.error(`${cab} · ${forma} · no se usa [franja-extraccion-inconsistente] — la base es la del refuerzo`);
          } else {
            console.error(`${cab} · ${forma} · filas refuerzo=${filasBase.length} · con la franja=${rExt.filas.length}`);
            paginas = ext.paginas;
            r = rExt;
            totales = extraerTotales(paginas, perfil);
            ver = verificarContraTotales(r.filas, totales, perfil.tolerancia_centavos ?? 0);
            sub = subChequeoComposicion(r.filas, totales);
          }
        }
      } catch (e) {
        console.error(`${cab} · no corrió [${e.codigo || "extraccion"}] — la base es la del refuerzo`);
      }
    }
  }
  if (refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo) {
    refuerzoConteos = { primera: r.filas?.length ?? 0, segunda: null };
    try {
      const paginasRefuerzo = extraerPaginas(args.file, {
        // ⚠ `?? undefined` Y NO `dpi` A SECAS: un refuerzo sin dpi declarado significa "el default
        // del rasterizador", y `dpi: null` hace ABORTAR a pdftoppm (`ocr-fallo`). Medido: le pasó a
        // la sonda del recibo 0215 antes de cablear esto. Nunca se vio porque el único miembro de la
        // lista declaraba 600.
        ocr: true, lang: args.lang || LANG_OCR, dpi: refuerzoDelPerfil.dpi ?? undefined, motor: refuerzoDelPerfil.motor,
        rayas: conRayas,
      });
      const sel = reforzarLecturaPorCuadre({
        paginas, refuerzo: paginasRefuerzo, perfil, periodo: args.periodo, opcionesMovimiento,
      });
      refuerzoConteos.segunda = sel.estado.extraccion.filas?.length ?? 0;
      if (sel.aplicado) {
        paginas = sel.paginas;
        r = sel.estado.extraccion;
        totales = sel.estado.totales;
        ver = sel.estado.verificacion;
        sub = sel.estado.composicion;
        refuerzoMotivo = "aplicado";
      } else {
        refuerzoMotivo = sel.motivo;
        refuerzoLeido = { paginas: paginasRefuerzo, estado: sel.estado };
      }
    } catch (e) {
      // Un refuerzo que no pudo correr no reemplaza el rechazo que ya produjo la primera lectura.
      // Sólo se publica el código del fallo, nunca contenido del documento.
      refuerzoMotivo = `no-corrio [${e.codigo || "extraccion"}]`;
    }
    const conteos = `filas primera=${refuerzoConteos.primera} · refuerzo=${refuerzoConteos.segunda ?? "no-leído"}`;
    if (refuerzoMotivo === "aplicado") {
      console.error(`  refuerzo del detalle: motor ${refuerzoDelPerfil.motor} · dpi ${refuerzoDelPerfil.dpi ?? "default"} · aplicado SÍ [${disparoRefuerzo}] · ${conteos}`);
    } else {
      console.error(`  refuerzo del detalle: motor ${refuerzoDelPerfil.motor} · dpi ${refuerzoDelPerfil.dpi ?? "default"} · aplicado NO [${refuerzoMotivo}] · ${conteos} — se conserva el rechazo original`);
    }
  }

  // ─── SPEC-F2§B11-COLUMNA — releer SÓLO la columna de importes, con el MISMO motor y dpi ───────
  // El TERCER intento, y sólo cuando los otros dos ya fallaron: la producción descuadró (el disparo
  // del refuerzo) Y el refuerzo de página completa se leyó y NO se adoptó. Base = la lectura del
  // refuerzo; se releen, con su motor y su dpi, los rectángulos de la columna de importes de las
  // tablas del DETALLE (la tabla dibujada los da, en tramos de ≤ N renglones) y se combinan como una
  // PARTICIÓN. Se ADOPTA con la MISMA compuerta del refuerzo —cuadre exacto, los dos lados— contra la
  // primera lectura; toda negativa conserva la primera y su rechazo. Medido: Vision 600 a página
  // completa no devuelve los importes de 19 renglones de unique 2026-06 y el recorte sí
  // (`relectura-columna.mjs`). El anuncio es leak-safe (tramos, tablas, conteos de filas, kebabs) y
  // SALE SIEMPRE que el perfil lo declara y el refuerzo falló: «no corrió» se dice con su motivo.
  const columnaDelPerfil = refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo && refuerzoMotivo !== "aplicado"
    ? relecturaColumnaDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
  if (columnaDelPerfil) {
    const cab = `  relectura de la columna de importes: motor ${columnaDelPerfil.motor} · dpi ${columnaDelPerfil.dpi ?? "default"} · tramos de ≤${columnaDelPerfil.renglones} renglones`;
    let linea;
    if (!refuerzoLeido) {
      linea = `${cab} · no se corre [refuerzo-no-leido] — sin la lectura del refuerzo no hay base que completar`;
    } else {
      const col = columnaDeImportes(refuerzoLeido.paginas, {
        renglones: columnaDelPerfil.renglones, celdas: columnaDelPerfil.celdas,
        filas: refuerzoLeido.estado?.extraccion?.ok ? refuerzoLeido.estado.extraccion.filas : [],
      });
      if (!col.ok) {
        const negativa = /** @type {Negativa} */ (col);
        linea = `${cab} · no se corre [${negativa.motivo}] — ${NEGATIVAS_DE_COLUMNA[negativa.motivo] ?? "sin glosa"}`;
      } else {
        const filasRefuerzo = refuerzoLeido.estado?.extraccion?.filas?.length ?? 0;
        const forma = `${col.tramos.length} tramo(s) en ${col.tablas} tabla(s) del detalle`;
        try {
          const lecturas = leerRecortes(args.file, {
            recortes: col.tramos, motor: columnaDelPerfil.motor, lang: args.lang || LANG_OCR,
            // ⚠ `?? undefined`, por la misma razón que el refuerzo: `dpi: null` hace abortar a pdftoppm.
            dpi: columnaDelPerfil.dpi ?? undefined,
          });
          const paginasColumna = releerColumna(refuerzoLeido.paginas, col, lecturas);
          const sel = reforzarLecturaPorCuadre({
            paginas, refuerzo: paginasColumna, perfil, periodo: args.periodo, opcionesMovimiento,
          });
          const filasColumna = sel.estado?.extraccion?.filas?.length ?? 0;
          const conteos = `filas refuerzo=${filasRefuerzo} · columna=${filasColumna}`;
          if (sel.aplicado) {
            paginas = sel.paginas;
            r = sel.estado.extraccion;
            totales = sel.estado.totales;
            ver = sel.estado.verificacion;
            sub = sel.estado.composicion;
            columnaAdoptada = true;
            linea = `${cab} · ${forma} · aplicado SÍ [${disparoRefuerzo}] · ${conteos} — CUADRA EXACTO por los dos lados`;
          } else {
            // Los motivos de la compuerta nombran «el refuerzo» porque la compuerta es la misma; acá la
            // segunda lectura es la COLUMNA, y se dice así para que nadie lea que el refuerzo se corrió dos veces.
            const motivo = String(sel.motivo).replace(/^refuerzo-/, "columna-");
            linea = `${cab} · ${forma} · aplicado NO [${motivo}] · ${conteos} — se conserva el rechazo original`;
          }
        } catch (e) {
          linea = `${cab} · ${forma} · no corrió [${e.codigo || "extraccion"}] — se conserva el rechazo original`;
        }
      }
    }
    console.error(linea);
  }

  // ─── SPEC-F2§B11-FRANJA — rellenar las celdas VACÍAS de la franja fechas + descripción ─────────
  // El CUARTO intento, la misma clase de cura en el otro extremo de la tabla: sólo si la producción
  // descuadró, el refuerzo de página completa se leyó y NO se adoptó, y la columna tampoco. Base = la
  // lectura del refuerzo (no la de la columna: cada relectura es un intento sobre la MISMA base, y la
  // extendida es una sola —la del carril manual—); se relee, con su motor y su dpi, la franja de las
  // celdas iniciales del detalle y se RELLENAN SÓLO las celdas que la base dejó vacías, ancladas a su
  // renglón dibujado y sin tocar ningún renglón que la base ya captura. Se ADOPTA con la MISMA compuerta
  // —cuadre exacto, los dos lados— contra la primera lectura; toda negativa conserva la primera y su
  // rechazo. Medido: Vision 600 a página completa no devuelve las fechas de 15 renglones de likeu
  // 2026-08 y el recorte sí (`relectura-franja.mjs`). El anuncio es leak-safe y SALE SIEMPRE que el
  // perfil lo declara y los intentos anteriores fallaron.
  const franjaDelPerfil = refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo && refuerzoMotivo !== "aplicado" && !columnaAdoptada
    ? relecturaFranjaDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
  if (franjaDelPerfil) {
    const cab = `  relectura de la franja de fechas y descripción: motor ${franjaDelPerfil.motor} · dpi ${franjaDelPerfil.dpi ?? "default"} · tramos de ≤${franjaDelPerfil.renglones} renglones · sólo celdas vacías`;
    let linea;
    if (!refuerzoLeido) {
      linea = `${cab} · no se corre [refuerzo-no-leido] — sin la lectura del refuerzo no hay base que completar`;
    } else {
      const filasRefuerzo = refuerzoLeido.estado?.extraccion?.ok ? refuerzoLeido.estado.extraccion.filas : [];
      try {
        const ext = extenderConFranja(refuerzoLeido.paginas,
          { renglones: franjaDelPerfil.renglones, celdas: franjaDelPerfil.celdas, filas: filasRefuerzo }, leerFranja(franjaDelPerfil));
        if (!ext.ok) {
          const negativa = /** @type {Negativa} */ (ext);
          linea = `${cab} · no se corre [${negativa.motivo}] — ${NEGATIVAS_DE_FRANJA[negativa.motivo] ?? "sin glosa"}`;
        } else {
          const forma = `${ext.franja.tramos.length} tramo(s) en ${ext.franja.tablas} tabla(s) del detalle · ${ext.celdas} celda(s) rellenada(s) en ${ext.renglones} renglón(es)`;
          const sel = reforzarLecturaPorCuadre({
            paginas, refuerzo: ext.paginas, perfil, periodo: args.periodo, opcionesMovimiento,
          });
          const conteos = `filas refuerzo=${filasRefuerzo.length} · franja=${sel.estado?.extraccion?.filas?.length ?? 0}`;
          if (sel.aplicado) {
            paginas = sel.paginas;
            r = sel.estado.extraccion;
            totales = sel.estado.totales;
            ver = sel.estado.verificacion;
            sub = sel.estado.composicion;
            linea = `${cab} · ${forma} · aplicado SÍ [${disparoRefuerzo}] · ${conteos} — CUADRA EXACTO por los dos lados`;
          } else {
            // La compuerta es la del refuerzo y sus motivos lo nombran; acá la segunda lectura es la FRANJA.
            const motivo = String(sel.motivo).replace(/^refuerzo-/, "franja-");
            linea = `${cab} · ${forma} · aplicado NO [${motivo}] · ${conteos} — se conserva el rechazo original`;
          }
        }
      } catch (e) {
        linea = `${cab} · no corrió [${e.codigo || "extraccion"}] — se conserva el rechazo original`;
      }
    }
    console.error(linea);
  }
  return { paginas, r, totales, ver, sub, refuerzoMotivo, columnaAdoptada, disparoRefuerzo };
}
