// @ts-check
// ingesta-pdf/carril-dl — the §DL lane for a month that does not balance: the balance chain accuses rows,
// the second and third readers and the person propose, a lost row is rebuilt, and one arbiter decides.

import { verificarContraTotales } from "../pdf-estado.mjs";
import { LANG_OCR } from "../extraer-paginas.mjs";
import { subChequeoComposicion } from "../movimientos-composicion.mjs";
import { diagnosticoDelReporte, veredictoIngesta } from "../veredicto-explicable.mjs";
import { acusarPorCadena, lineasDeAcusacion, glosaDeAcusacion, indiciosDeRenglonAusente } from "../filas-sospechosas.mjs";
import { geometriaDelDetalle, glosaDeGeometria } from "../renglon-ausente.mjs";
import { compararLecturas, arbitrarPorElCuadre, lineasDeDobleLectura, lineasDeArbitraje, glosaDeDobleLectura, COMPOSICION_NO_CIERRA, dobleLecturaSalteable } from "../doble-lectura.mjs";
import { segundaLecturaDeSospechosas, glosaDeSegundaLectura } from "../segunda-lectura.mjs";
import { propuestasDeLaCadena, lineasDeTercerLector } from "../tercer-lector.mjs";
import { planDeCorreccion, glosaDeCorreccion } from "../correccion-fila.mjs";
import { planDeReconstruccion, lineasDeReconstruccion } from "../fila-reconstruida.mjs";

// tsc does not narrow a result on `!x.ok` (the project checks without strictNullChecks), so a refusal branch
// reads the refusal's fields through the result cast to its refusal.
/** @typedef {{ ok: false, motivo: string, ref?: string, fuente?: string }} Negativa */

export function correrCarrilDL({ args, paginas, perfil, dpiEfectivo, r, totales, ver, sub, diagnostico, veredicto }) {
  // ─── §DL — LAS FILAS SOSPECHOSAS, LA DOBLE LECTURA Y EL CARRIL DE CORRECCIÓN ─────────────────
  // Un mes que no cuadra puede no cuadrar por UNA fila del detalle mal leída, y ésa es la clase
  // PELIGROSA de defecto: la fila está, con su fecha y su descripción, y sólo su monto es falso
  // — no deja hueco, así que no se ve. Lo que sigue hace tres cosas, en este orden:
  //   1. la cadena de saldo corrido ACUSA al renglón (`filas-sospechosas`, PURO);
  //   2. un SEGUNDO lector opina sobre esas filas y sólo sobre esas (`doble-lectura`);
  //   3. el capitán corrige lo que los dos lectores no acordaron (`correccion-fila`);
  //   4. la CADENA propone donde nadie más pudo (`tercer-lector`). Va última a propósito: necesita
  //      saber qué filas ya tienen propuesta para apartarse de ellas en vez de desempatar.
  //   5. §DL-R — y la OTRA clase de defecto, la fila PERDIDA ENTERA, se RECONSTRUYE uniendo el
  //      importe que la cadena implica con el resto de la fila que el extractor sí leyó
  //      (`fila-reconstruida`). No compite con los cuatro de arriba: ellos cambian un monto de una
  //      fila que está, esto agrega un renglón que faltaba.
  // Los cinco desembocan en UN solo árbitro: el CUADRE contra los totales del propio documento,
  // con tolerancia CERO. Nada de esto afloja `perfil.tolerancia_centavos` ni ensancha §B10: lo
  // que puede entrar por acá es un subconjunto ESTRICTO de lo que ya entraba.
  // Corre ANTES del `--dry-run`, así que todo esto se puede ver sin escribir un byte.
  const correcciones = args.corregir || [];
  let acusacion = null;
  let arbitraje = null;
  let sustituciones = [];
  let reconstruidas = [];
  const carrilDL = args["doble-lectura"] || args["tercer-lector"] || args.reconstruir || correcciones.length > 0;
  if (carrilDL && !(ver.verificable && ver.delta_centavos !== 0)) {
    // Pedir una segunda opinión sobre un mes que YA cuadra (o que no tiene contra qué cuadrar)
    // es cambiar números sin un descuadre que lo justifique. Se niega, y no es una formalidad:
    // es la puerta por la que entraría "corregí esta fila porque sí".
    // Exact, not `ver.ok`: a difference inside `tolerancia_centavos` is still one the ingest rejects
    // unless §B10 types it, so this lane has to be able to arbitrate it.
    console.error(`ingesta-pdf: RECHAZADO — [nada-que-arbitrar] el cuadre de '${args.institucion}' ${args.periodo} ${ver.verificable ? "ya cuadra" : `no es verificable [${ver.motivo}]`}: no hay descuadre que una corrección pueda explicar. Cero cambios.`);
    process.exit(1);
  }
  if (carrilDL) {
    acusacion = acusarPorCadena(r.filas, {
      convencion: perfil.convencionSaldo, omitidas: r.omitidas, totales,
      // §DL-R — las filas perdidas que conservaron su saldo entran a la cadena como NODOS. Se
      // pasan SIEMPRE, no sólo con `--reconstruir`: una perdida con saldo parte en dos un paso
      // que antes era un hueco ciego, y eso mejora la ACUSACIÓN de sus vecinos aunque nadie vaya
      // a reinstalar nada. Lo que la bandera decide es si se REINSTALA, no qué ve la cadena.
      perdidas: r.perdidas || [],
      // §DL, recibo 0216 — la PÁGINA, para que la cadena sepa si entre las dos filas de un paso roto
      // cabe OTRO renglón. Las mismas `paginas` de las que salieron `r.filas`: la banda de una fila y
      // la de la página tienen que ser del mismo mapa.
      geometria: geometriaDelDetalle(paginas, { perfil, filas: r.filas, perdidas: r.perdidas || [] }),
    });
    for (const l of lineasDeAcusacion(acusacion)) console.log(l);
    if (!acusacion.puede) {
      console.error(`ingesta-pdf: RECHAZADO — [sin-cadena-que-acuse] ${glosaDeAcusacion(acusacion.motivo) || acusacion.motivo}. Sin filas acusadas no hay nada que releer ni que corregir, y este carril NO edita filas sin evidencia. Cero cambios.`);
      process.exit(1);
    }
    // §DL, recibo 0216 — UN RENGLÓN AUSENTE NO SE ARREGLA EDITANDO UN MONTO. Si la página tiene
    // lugar para un movimiento que el lector no capturó, el salto del saldo puede ser la suma de dos,
    // y cualquier propuesta automática sobre ese mes sería fundirlos en una fila. El carril de la
    // MÁQUINA no propone ni adopta nada: se rechaza ANTES del segundo lector y del árbitro. La
    // salida es el papel. `--corregir` sin ninguna bandera automática no pasa por acá: es la palabra
    // del capitán, y esta guarda es del carril automático.
    const indicios = indiciosDeRenglonAusente(acusacion);
    const automatico = args["doble-lectura"] || args["tercer-lector"] || args.reconstruir;
    if (indicios.length && automatico) {
      const donde = indicios.map((x) => `entre ${x.entre[0]} y ${x.entre[1]} [${x.evidencia}]`).join(", ");
      console.error(`ingesta-pdf: RECHAZADO — [renglon-ausente-sospechado] la página tiene lugar para un movimiento que el lector NO capturó: ${donde}.`);
      for (const ev of new Set(indicios.map((x) => x.evidencia))) console.error(`  ${ev}: ${glosaDeGeometria(ev)}.`);
      console.error("  La cadena de saldo no distingue eso de un importe mal leído: su propuesta sumaría DOS movimientos en una fila.");
      console.error("  El carril automático NO propone ni adopta nada sobre este mes. Cero cambios.");
      console.error(`  Salida: contra el papel — sh ops/dev/corregir.sh manual <emisor> ${args.periodo}  (causa fila-ausente).`);
      process.exit(1);
    }
    const refsAcusadas = acusacion.acusadas.map((a) => a.ref);
    // Las refs que el EXTRACTOR reportó como perdidas. Es la evidencia de que ahí faltaba un
    // renglón, y el único conjunto sobre el que el árbitro admite una reinstalación — el análogo
    // exacto de `acusadas` para las propuestas. Sale de `omitidas` (lo que el extractor dijo), no
    // de lo que el reconstructor quiera reinstalar: el proponente no se da su propio permiso.
    const refsPerdidas = r.omitidas.filter((o) => o.motivo === "importe-no-parseable").map((o) => o.fila);
    const propuestas = [];
    const reinstalaciones = [];

    // 1 · LA MÁQUINA. Segundo lector sobre las filas acusadas, y sólo sobre ellas.
    if (args["doble-lectura"]) {
      const localizadores = r.filas.filter((f) => refsAcusadas.includes(f.ref) && Number.isFinite(f.y0))
        .map((f) => ({ ref: f.ref, pagina: f.pagina, y0: f.y0, y1: f.y1 }));
      const sl = segundaLecturaDeSospechosas(args.file, {
        perfil, localizadores, ocr: !!args.ocr, lang: args.lang || LANG_OCR, dpi: dpiEfectivo,
      });
      if (!sl.ok) {
        const negativa = /** @type {Negativa} */ (sl);
        // §DL-orden — sin filas acusadas que releer NO es un error del carril: la doble lectura
        // es UNA etapa, y sin trabajo se SALTEA para que el tercer lector y la reconstrucción
        // corran igual. Abortar acá mataba el `--reconstruir` de un mes con fila perdida y sin
        // montos sospechosos (medido: cuadra con `--reconstruir` solo).
        if (dobleLecturaSalteable(sl)) {
          console.log(`ingesta-pdf: doble lectura SALTADA — [${negativa.motivo}] ${glosaDeSegundaLectura(negativa.motivo) || ""} — el carril sigue (tercer lector, reconstrucción).`);
        } else {
          const g = glosaDeSegundaLectura(negativa.motivo) || glosaDeDobleLectura(negativa.motivo);
          console.error(`ingesta-pdf: RECHAZADO — [segunda-lectura-imposible] ${negativa.motivo}${g ? ` — ${g}` : ""}. Cero cambios.`);
          process.exit(1);
        }
      } else {
        const comparacion = compararLecturas(r.filas, sl.lecturas, refsAcusadas);
        for (const l of lineasDeDobleLectura({ comparacion, lector1: sl.lector1, lector2: sl.lector2 })) console.log(l);
        for (const d of comparacion.discrepancias) propuestas.push({ ref: d.ref, centavos: d.c2, por: "doble-lectura" });
      }
    }

    // 2 · EL CAPITÁN. Sólo para lo que la máquina no resolvió; con motivo, fuente y evidencia.
    if (correcciones.length) {
      const plan = planDeCorreccion({
        correcciones, motivo: args.motivo, fuente: args.fuente,
        filas: r.filas, acusadas: acusacion.acusadas, omitidas: r.omitidas,
      });
      if (!plan.ok) {
        const negativa = /** @type {Negativa} */ (plan);
        const g = glosaDeCorreccion(negativa.motivo);
        console.error(`ingesta-pdf: RECHAZADO — [${negativa.motivo}]${negativa.ref ? ` en '${negativa.ref}'` : ""}${negativa.fuente ? ` ('${negativa.fuente}')` : ""}${g ? ` — ${g}` : ""}. Cero cambios.`);
        process.exit(negativa.motivo === "motivo-obligatorio" || negativa.motivo === "fuente-obligatoria" ? 2 : 1);
      }
      propuestas.push(...plan.propuestas);
    }

    // 3 · LA CADENA DE SALDO, COMO TERCER LECTOR. Va DESPUÉS de los otros dos porque su regla de
    // convivencia depende de ellos: donde alguien ya propuso, no desempata — informa si lo respalda
    // y se aparta. Es la única señal del documento independiente del OCR de la fila, y es
    // exactamente la que falta cuando los dos lectores del ráster coinciden en el error.
    if (args["tercer-lector"]) {
      const tl = propuestasDeLaCadena(acusacion, { yaPropuestas: propuestas });
      for (const l of lineasDeTercerLector(tl)) console.log(l);
      propuestas.push(...tl.propuestas);
    }

    // 4 · LA FILA PERDIDA ENTERA (§DL-R). Otro acto: no cambia un monto, agrega el renglón que
    // faltaba. Va después de los proponentes de monto porque ya no hay con quién convivir —una
    // fila que no está no puede tener dos lecturas enfrentadas— y antes del árbitro, que juzga
    // todo junto. La cadena ya trajo el importe; acá se le une la otra mitad.
    if (args.reconstruir) {
      const pr = planDeReconstruccion(acusacion, { perdidas: r.perdidas || [] });
      for (const l of lineasDeReconstruccion(pr)) console.log(l);
      reinstalaciones.push(...(pr.reinstalaciones || []));
    }

    // 5 · EL ÁRBITRO, UNA sola vez sobre el conjunto entero. Todo o nada.
    arbitraje = arbitrarPorElCuadre({
      filas: r.filas, propuestas, reinstalaciones,
      acusadas: refsAcusadas, huecos: refsPerdidas, totales,
    });
    for (const l of lineasDeArbitraje(arbitraje)) console.log(l);
    if (arbitraje.resuelto) {
      sustituciones = arbitraje.aplicadas.map((a) => ({
        ...a, acusacion: acusacion.acusadas.find((x) => x.ref === a.ref)?.motivo || null,
      }));
      reconstruidas = arbitraje.reinstaladas || [];
      r.filas = arbitraje.filas;
      ver = verificarContraTotales(r.filas, totales, perfil.tolerancia_centavos ?? 0);
      sub = subChequeoComposicion(r.filas, totales);
      diagnostico = diagnosticoDelReporte(ver, sub);
      veredicto = veredictoIngesta({ totales, verif: ver, diagnostico, convencion: perfil.convencionSaldo, perfil: perfil.id });
    } else if (reinstalaciones.length && !correcciones.length) {
      // La reconstrucción se pidió, las dos mitades existían, y AUN ASÍ el mes no cierra. Se dice
      // con SU motivo: la fila reinstalada no es el problema —su importe lo afirma el propio
      // documento— y hay daño ADEMÁS de ella, en algo que la cadena no ve. Mandarlo al mensaje
      // genérico del descuadre lo haría empezar de cero sobre un mes que ya está medio explicado.
      if (COMPOSICION_NO_CIERRA.has(arbitraje.motivo)) {
        console.error(`ingesta-pdf: RECHAZADO — [${arbitraje.motivo}] ${glosaDeDobleLectura(arbitraje.motivo)}.`);
        console.error(`  el NETO cuadraba: Σcargos-detalle=${arbitraje.composicion?.cargos ?? "?"} · Σpagos-detalle=${arbitraje.composicion?.pagos ?? "?"} contra los totales que el estado imprime por separado.`);
      } else {
        console.error(`ingesta-pdf: RECHAZADO — [reconstruccion-no-cuadra] con la(s) fila(s) perdida(s) reinstalada(s) el mes TAMPOCO cuadra contra los totales del propio estado${arbitraje.motivo ? ` [${arbitraje.motivo}]` : ""}.`);
      }
      console.error("  NADA se reinstaló, NADA se ingirió: hay daño ADEMÁS del hueco, y una fila reinstalada sobre un mes que sigue sin cerrar es otra mentira plausible.");
      process.exit(1);
    } else if (correcciones.length) {
      // El capitán pidió algo concreto y no cerró. Se le dice con SU motivo, no con el genérico
      // del descuadre: "tu corrección no cuadra" manda a mirar el papel otra vez; "el mes no
      // cuadra" manda a empezar de cero.
      //
      // Y el fracaso POR COMPOSICIÓN no es el mismo fracaso, así que no lleva el mismo nombre: ahí
      // sus correcciones SÍ hicieron cuadrar el neto, y decirle "tampoco cuadra" lo manda a
      // reteclear tres importes que probablemente estén bien. Lo que falta es OTRO daño, en otra
      // fila — la que la cadena no puede ver.
      if (COMPOSICION_NO_CIERRA.has(arbitraje.motivo)) {
        console.error(`ingesta-pdf: RECHAZADO — [${arbitraje.motivo}] ${glosaDeDobleLectura(arbitraje.motivo)}.`);
        console.error(`  el NETO cuadraba: Σcargos-detalle=${arbitraje.composicion?.cargos ?? "?"} · Σpagos-detalle=${arbitraje.composicion?.pagos ?? "?"} contra los totales que el estado imprime por separado.`);
        console.error("  Tus correcciones NO son el problema: hay daño ADEMÁS de ellas, y no está en las filas que la cadena acusó. NADA se sustituyó, NADA se ingirió.");
        process.exit(1);
      }
      console.error("ingesta-pdf: RECHAZADO — [correccion-no-cuadra] con esa(s) corrección(es) el mes TAMPOCO cuadra contra los totales del propio estado. NADA se sustituyó, NADA se ingirió.");
      process.exit(1);
    }
  }
  return { ver, sub, diagnostico, veredicto, sustituciones, reconstruidas };
}
