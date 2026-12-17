// tablero — la HOJA ÚNICA del hogar (SPEC-tablero§9–§13).
//
// Forma aprobada: `firstmate/data/disenos/tablero-una-hoja-v0.1.html` (maqueta v0.1, sólo
// lectura, datos inventados). Reemplaza al cuaderno de siete pantallas de `docs/app-mock.html`,
// hoy archivado en `docs/superado/app-mock.html`. Cuatro zonas, de arriba abajo:
//   A. los tres números que mandan (gasto en RANGO · patrimonio · deuda de tarjetas)
//   B. la cola de lo que vence en 7 días · el marcador de verificación
//   C. la tabla de tarjetas (saldo, uso, tasa, corte, pago) · el ritual
//   D. los cuatro cuadrantes de vida
//
// SÓLO FIXTURES. Este módulo es PURO: `renderTablero(modelo, opts)` recibe el modelo del
// hogar como OBJETO (fixture inventado, nunca la base real) y devuelve el HTML. No importa
// `node:fs` ni `lib/ledger.mjs` — por construcción no puede leer la base. La única frontera
// de I/O es el CLI (`scripts/tablero.mjs`), y su única entrada es el fixture.
//
// REUSA, NO REIMPLEMENTA. Este archivo no tiene aritmética de dominio propia; compone las
// funciones puras que ya existen —
//   - la cola de 7 días  → `calendarioDePagos` (lib/tarjetas.mjs) + `surfacePendientes` (lib/pendientes.mjs)
//   - la tabla           → `cicloDeTarjeta` (vía `calendarioDePagos`) + `tasaNumerica` + `utilizacion`
//   - la deuda agregada  → `totalDeuda` (dueña del signo y de la completitud) + `utilizacion`
//                          (dueña de la regla de %) aplicada al agregado
//   - la verificación    → `indexar` + `estadoDeEntidad` + `resumen` + `confianzaDeSalida` (lib/verificacion.mjs)
//   - el rango, el patrimonio, el interés del mes, vida y el ritual → NO se calculan: se
//     DECLARAN en el fixture (§8: el tablero no es un segundo modelo compitiendo con el primero).
// Si el tablero calculara por su cuenta, sería un segundo modelo compitiendo con el primero.

import { nombreDePersona } from "./nombre-de-persona.mjs";
import { calendarioDePagos, compararOrdenes, diasEntre, tasaNumerica, totalDeuda, utilizacion } from "./tarjetas.mjs";
import { surfacePendientes } from "./pendientes.mjs";
import { abonoParaSaldarTodoEn } from "./abono-deuda.mjs";
import { tarjetasTrasPagos } from "./pago-hecho.mjs";
import { sumarMeses } from "./compromisos.mjs";
import { primaMensualizada } from "./seguros.mjs";
import { ENTIDADES_VERIFICABLES, confianzaDeSalida, estadoDeConfianza, estadoDeEntidad, indexar, resumen } from "./verificacion.mjs";
import { rastroDeFaltantes } from "./huecos-estado.mjs";
import { CSS_COBERTURA, bannerCobertura, declararCobertura, pctTexto } from "./cobertura-declarada.mjs";
import { pesosRedondos } from "./pagina-local.mjs";

// --- Escape: TODO lo que viene del modelo pasa por acá antes de tocar el HTML.
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// On a dashboard sheet centavos are noise: a figure counts by its order of magnitude, not to the
// centavo; the ledger keeps the centavos. The sign stays (a negative net worth or a card's credit
// balance is not a debt), and a missing amount prints the dash of this sheet's other empty cells:
// a gap is not a zero.
const pesosCortos = (c) => (Number.isFinite(c) ? pesosRedondos(c) : "—");
const pct = (p) => `${Math.round(p)}%`;

function diasTexto(d) {
  if (d < 0) return `hace ${Math.abs(d)} día${Math.abs(d) === 1 ? "" : "s"}`;
  if (d === 0) return "HOY";
  if (d === 1) return "mañana";
  return `en ${d} días`;
}

// ── §3 — la compuerta de render (no se debilita en la hoja única) ────────────────────
// `conf` tiene la forma de `confianzaDeSalida`: { confiable, faltan }. Un panel cuyos
// campos no están verificados NO rinde cifras: rinde el hueco y el comando para llenarlo.
//
// §10 — LA FORMA COMPACTA. En el cuaderno de siete pantallas un hueco llenaba una pantalla
// entera; en una sola hoja tiene que ocupar poco y decir mucho, o la hoja se rompe. El
// vocabulario es de dos piezas y siempre el mismo:
//   `.ghost` — una barra punteada donde iba la cifra. Es la que hace que el hueco se lea
//              como "acá va un número que todavía no se puede rendir" y no como un error.
//   `.hueco` — las palabras: qué falta (chips `etiqueta·campo`) y la precondición que lo abre.
// La PROMESA del panel nunca se borra: el `h2`, los encabezados de la tabla y las etiquetas
// de los cuadrantes se quedan; lo único que se reemplaza son los valores. Por eso el hueco
// cabe en la retícula: ocupa el alto del contenido que sustituye, no el de una pantalla.
// `denso: true` colapsa todo a UNA línea (la variante de fila de tabla y de pie de panel).
//
// ⚠ TRES ESTADOS, NO DOS (recibo 0168 → 0169). La compuerta preguntaba `conf.confiable`, que es
// VACUAMENTE cierto del conjunto vacío: un panel cuyas entidades NO EXISTEN salía ABIERTO y
// rendía `$0` — medido sobre un ledger sin una sola tarjeta ni un solo préstamo. Un cero mudo
// ahí se lee «no debés nada» cuando lo que pasa es «no sé de ninguna», y el error va en la
// dirección que tranquiliza. El juez es `estadoDeConfianza` (`verificacion.mjs`), el MISMO que
// consultan la terminal de `verificar listar` y la zona 1 de «Los Huecos»: tres superficies no
// pueden decir tres cosas del mismo hecho.
//
// LA CARA DE `sin-datos` ES SUYA, no la de `no-confiable`: sin campos evaluados no hay chips que
// enumerar, y `verificar listar --plan` sería una PUERTA FALSA (ese plan no tiene ni un hueco de
// esa entidad — no hay filas). Quien conozca la puerta de alta de su entidad la pasa en
// `comandoSinDatos`; el default es NO inventarla.
//
// ⚠ «NO ESTÁN VERIFICADOS» NO ES UNA SOLA COSA (recibo 0189, el hueco que 0187/0188 declararon).
// Los chips decían `etiqueta·campo` y el renglón «sus campos no están verificados», y esa frase
// cubre los TRES estados negativos que `ESTADOS_DE_CAMPO` distingue. MEDIDO el 2026-09-21 sobre
// el MISMO panel, la MISMA cuenta y el MISMO campo, cambiando SÓLO por qué no es confiable
// (marca caducada · sólo declarada · ninguna): las tres clases dibujaban **1 cara de 3**, byte a
// byte iguales. Un saldo que caducó casi seguro sigue valiendo y se re-confirma en un gesto; uno
// que nadie miró JAMÁS hay que ir a buscarlo a un documento. La compuerta pedía el mismo trabajo
// con la misma cara para los dos, y el peor se leía como el mejor.
//
// LA REDACCIÓN NO SE ESCRIBE ACÁ: es `rastroDeFaltantes` (`huecos-estado.mjs`), la MISMA de la
// zona 1 de «Los Huecos» (0187), de la pantalla hermana (0188) y de `verificar listar`. Cuarta
// superficie, UNA redacción — y acá el tablero no calcula nada, como siempre: los conteos salen
// de `por_motivo`, que `confianzaDeSalida` ya arma sobre el mismo `faltan` del que salen los chips.
//
// SE DICE EL AGREGADO, NO LA CLASE DE CADA CHIP, y el motivo está medido: los chips se TRUNCAN en
// `maxChips` (3) y el resto se resume en `+N más`, así que una clase por chip cubriría los tres
// primeros y dejaría el resto sin clasificar — media clasificación es la forma de no clasificar.
// El agregado cubre los N. Dibujar las dos es hueco declarado, no un olvido.
//
// `maxChips: 0` —el hueco cuya precondición NO es una lista de campos— tampoco lleva el desglose:
// esa bandera significa «acá no se enumeran campos», y sus clases son campos contados. Un
// `1 no-acordado` al lado de «el rango no se acordó» es la misma frase dicha dos veces.
export function compuerta(conf, {
  que,
  cuerpo = "no rinde cifras: sus campos no están verificados",
  comando = "node scripts/verificar.mjs listar --plan",
  nota = null,
  ghost = true,
  denso = false,
  maxChips = 3,
  cuerpoSinDatos = "no rinde cifras: no hay ni un dato registrado que medir",
  comandoSinDatos = null,
  notaSinDatos = "Un cero acá no diría «no hay nada»: diría «no sé de nada». Registra la entidad y el panel se abre.",
} = {}) {
  if (!conf) return { gateado: false, html: "" };
  const estadoConf = estadoDeConfianza(conf);
  if (estadoConf === "confiable") return { gateado: false, html: "" };
  // `sin-datos` es fail-closed también ante un `conf` armado a mano sin `n_evaluados`: una
  // compuerta que no sabe cuántos campos se miraron no puede rendir cifras.
  const vacuo = estadoConf === "sin-datos";

  const faltan = vacuo ? [] : (conf.faltan || []);
  const chips = faltan.slice(0, maxChips)
    .map((f) => `<span class="campo">${h(f.etiqueta)}·${h(f.campo)}</span>`).join("");
  const resto = faltan.length > maxChips ? `<span class="campo mas">+${faltan.length - maxChips} más</span>` : "";
  // `maxChips: 0` = el hueco cuya precondición NO es una lista de campos (el acuerdo que no
  // ocurrió): enumerar "rango·acuerdo" ahí es ruido, la frase ya lo dice entero.
  const campos = faltan.length && maxChips > 0 ? `<div class="campos">${chips}${resto}</div>` : "";
  // DE QUÉ CLASE SON LOS N, con el glifo Y la palabra de cada estado — jamás por color, y
  // jamás calculado acá.
  //
  // NO se le pasa `vacuo ? null : conf`: `rastroDeFaltantes` pregunta por `estadoDeConfianza`,
  // el MISMO juez del que sale `vacuo` dos líneas arriba, así que las dos condiciones son
  // EQUIVALENTES y la segunda no se puede falsar — está MEDIDO (sabotearla no pone rojo ni un
  // test). Se escribe con UN solo juez por la misma razón que `se_abre` en el recibo 0170: dos
  // predicados del mismo hecho se separan, y el que se queda atrás clasifica un panel vacuo.
  const desglose = maxChips > 0 ? rastroDeFaltantes(conf) : "";
  const clase = desglose ? `<p class="clases">${h(desglose)}</p>` : "";
  const comandoUsado = vacuo ? comandoSinDatos : comando;
  const notaUsada = vacuo ? (nota ?? notaSinDatos) : nota;
  const cmd = comandoUsado ? `<p class="cmd">Se abre con <code>${h(comandoUsado)}</code></p>` : "";
  const pie = notaUsada ? `<p class="nota-hueco">${h(notaUsada)}</p>` : "";
  // PALABRA, no color: los dos estados cerrados se distinguen DENTRO del renglón, con su glifo
  // de `SIMBOLO_DE_CONFIANZA`. Es la misma regla que ya rige la zona 1 de «Los Huecos».
  const cabeza = `<span class="cerrado">${vacuo ? "⊘ sin datos" : "cerrado"}</span><span class="por"><strong>${h(que)}</strong> — ${h(vacuo ? cuerpoSinDatos : cuerpo)}</span>`;

  if (denso) {
    return { gateado: true, html: `<div class="hueco fila">${cabeza}${campos}${clase}${cmd}${pie}</div>` };
  }
  const barra = ghost ? `<div class="ghost" aria-hidden="true"></div>` : "";
  return { gateado: true, html: `<div class="hueco">${barra}<p>${cabeza}</p>${campos}${clase}${cmd}${pie}</div>` };
}

// ── §5 — la confianza del rango (acuerdo, no cálculo) ────────────────────────────────
// El rango sale de una CONVERSACIÓN. Su "testigo" es el acuerdo; mientras no ocurra, la
// compuerta cierra. Devuelve la forma de `confianzaDeSalida` para pasar por la MISMA
// compuerta de §3 (una sola compuerta, no dos).
//
// `n_evaluados: 1` NO es relleno: el acuerdo SÍ se miró, y es exactamente un hecho. Sin él la
// compuerta —fail-closed desde que juzga por `estadoDeConfianza`— leería un rango ACORDADO como
// `sin-datos` y lo cerraría. Acá nunca hay vacuidad: la pregunta existe aunque el rango no.
// `por_motivo` viaja por la MISMA razón que `n_evaluados`: un `conf` armado a mano que no dice
// de qué clase son sus faltantes deja a `rastroDeFaltantes` sin nada que declarar. Acá el motivo
// NO es uno de `ESTADOS_DE_CAMPO` —el acuerdo no es un campo del ledger— y eso es correcto: el
// vocabulario de `por_motivo` es ABIERTO y quien lo redacta imprime el kebab que no conoce.
export function confianzaDelRango(rango) {
  if (rango && rango.acordado === true) return { confiable: true, faltan: [], n_evaluados: 1, por_motivo: {} };
  return {
    confiable: false, n_evaluados: 1,
    faltan: [{ etiqueta: "rango", campo: "acuerdo", motivo: "no-acordado" }],
    por_motivo: { "no-acordado": 1 },
  };
}

// ── §4 — el rango: SIEMPRE dos cotas o ninguna; jamás una cifra única ────────────────
export function rangoGasto(modelo, persona) {
  const q = modelo?.quincena;
  const r = modelo?.rango?.[persona];
  const conf = confianzaDelRango(r);
  if (!conf.confiable) return { ok: false, gateado: true, persona, ventana: q, motivo: "rango-no-acordado" };
  const desde = r?.desde_centavos;
  const hasta = r?.hasta_centavos;
  if (!Number.isInteger(desde) || !Number.isInteger(hasta) || desde >= hasta) {
    return { ok: false, gateado: true, persona, ventana: q, motivo: "rango-malformado" };
  }
  return { ok: true, gateado: false, persona, ventana: q, desde_centavos: desde, hasta_centavos: hasta };
}

// ── §11 — el estado de verificación del modelo ───────────────────────────────────────
// Puente entre el fixture y `lib/verificacion.mjs`: mapea las listas del modelo a las
// CINCO entidades verificables y las pasa por `indexar` + `estadoDeEntidad`. Es un mapeo
// de nombres, no un cálculo: quién decide si un campo está verificado (fuente que
// verifica, caducidad, contador) sigue viviendo entero en `verificacion.mjs`.
export function estadosDelModelo(modelo, hoy) {
  const idx = indexar(modelo?.verificaciones || []);
  const filas = {
    tarjeta: modelo?.tarjetas || [],
    prestamo: modelo?.prestamos || [],
    cuenta: modelo?.cuentas || [],
    gasto_fijo: modelo?.gastos_fijos || [],
    // los pendientes del modelo SON los eventos con fecha del registro de verificación
    evento: (modelo?.pendientes || []).map((p) => ({ etiqueta: p.titulo, deadline: p.deadline })),
    // SPEC-PL§E3 — el lado del ingreso cuenta en el marcador de verificación como todo lo
    // demás. Ningún panel de la hoja depende todavía de estos campos (eso es fase C), así que
    // sin ingresos registrados esto es exactamente cero cambio.
    ingreso: modelo?.ingresos || [],
    prestacion: modelo?.prestaciones || [],
    // SPEC-finanzas§documentos-6 (PR 5): las pólizas cuentan en el marcador como toda entidad
    // verificable, y su compuerta (`compromisos:seguros`) gatea la prima del panel «Vida».
    seguro: modelo?.seguros || [],
  };
  const estados = {};
  for (const ent of ENTIDADES_VERIFICABLES) estados[ent] = estadoDeEntidad(ent, filas[ent], idx, hoy);
  return estados;
}

/** La confianza de un panel de la hoja. `salida` es una clave de DEPENDENCIAS. */
export function confianzaDePanel(estados, salida, opts = {}) {
  return confianzaDeSalida(salida, estados, opts);
}

// ── «Vida» con la PRIMA (SPEC-finanzas§documentos-6, PR 5): composición, no aritmética nueva ──
// `primaMensualizada` es la dueña de la mensualización (NIEGA sin periodicidad: nunca supone
// anual); acá sólo se suman las de las pólizas CONTRATADAS. Lo que no se pudo mensualizar se
// CUENTA (`sin_dato`): una suma que calla lo que no sumó se lee como completa. La prima NO se suma
// a los cuadrantes: el gasto ya la trae (pagada con tarjeta o como un fijo, decisión del capitán
// 2026-10-08) — el panel la NOMBRA dentro de lo fijo, no además.
export function primasDelHogar(modelo) {
  const contratados = (modelo?.seguros || []).filter((x) => x?.estado === "contratado");
  let mensual = 0;
  let sinDato = 0;
  for (const x of contratados) {
    const p = primaMensualizada(x);
    if (p.ok) mensual += p.centavos;
    else sinDato++;
  }
  return { n: contratados.length, mensual_centavos: contratados.length - sinDato > 0 ? mensual : null, sin_dato: sinDato };
}

// ── §12 — la deuda de tarjetas: composición, no aritmética nueva ─────────────────────
// `totalDeuda` es la dueña del signo (un saldo a favor no es deuda) y de la completitud
// (un total que se calla lo que no sabe es peor que no tener total). `utilizacion` es la
// dueña de la regla de % (sin límite ⇒ null, saldo ≤ 0 ⇒ 0%). Acá sólo se le pasa a
// `utilizacion` el agregado en vez de una tarjeta: la regla no se reescribe, se aplica.
export function deudaDeTarjetas(modelo) {
  const tarjetas = modelo?.tarjetas || [];
  const t = totalDeuda(tarjetas, []);
  const conLimite = tarjetas.filter((x) => Number.isFinite(x.limite_centavos));
  const limite_centavos = conLimite.reduce((a, x) => a + x.limite_centavos, 0);
  return {
    total_centavos: t.deuda_centavos,
    limite_centavos: limite_centavos || null,
    uso_pct: utilizacion({ saldo_centavos: t.deuda_centavos, limite_centavos }),
    completo: t.completo && conLimite.length === tarjetas.length,
    sin_dato: t.sin_dato,
  };
}

// ── «ya lo pagué» (SPEC-finanzas§pago-hecho-5): la deuda de tarjetas TRAS los pagos marcados ──
// Compone, no calcula: qué se resta de cada tarjeta lo decidió `pago-hecho.mjs` (lo trae el modelo
// en `pagos_hechos.pagado_por_tarjeta`), `tarjetasTrasPagos` aplica la resta y `deudaDeTarjetas`
// suma igual que siempre. Sin marcas (o sin el bloque) no hay segunda cifra: `null`.
export function deudaTrasPagos(modelo) {
  const ph = modelo?.pagos_hechos;
  if (!ph || !ph.vivas) return null;
  const pagado = ph.pagado_por_tarjeta ?? {};
  const total = Object.values(pagado).reduce((a, c) => a + (Number.isInteger(c) ? c : 0), 0);
  const d = deudaDeTarjetas({ ...modelo, tarjetas: tarjetasTrasPagos(modelo?.tarjetas || [], pagado) });
  return { ...d, pagado_centavos: total, vivas: ph.vivas, alertas: ph.alertas ?? [] };
}

// ── gestión de deuda — el orden de payoff + el abono para saldar + la estrategia ──
// La estrategia es ACORDADA (notas fijas, sin cifras: la tasa y el 0% son leak-safe; el
// monto mensual del préstamo familiar NO va a código — la regla de privacidad manda). El
// orden reusa `compararOrdenes` (tarjetas.mjs) y el abono reusa `abonoParaSaldarTodoEn`
// (abono-deuda.mjs, SPEC-DP§P9): NO hay un segundo motor de deuda en el tablero.
const ESTRATEGIA_DEUDA = [
  "Reclamar las medicinas reembolsables ya — eso liquida la tarjeta médica.",
  "La deuda marcada como prioritaria va PRIMERO: deuda con personas, prioridad declarada del capitán.",
  "El resto se paga en avalancha: la de mayor tasa primero, todas por tasa.",
  "Lo necesario y lo más a deuda · separar la deuda total del pago del corte (el MSI no se paga de golpe).",
];

/**
 * El dato del panel de gestión de deuda: la comparación de órdenes (avalancha vs bola de
 * nieve) y el abono mensual que salda TODO en `saldarMes`, reusando la lógica de
 * `compararOrdenes` y de SPEC-DP§P9. Devuelve estructura; el render decide qué mostrar.
 *
 * LEAK-SAFE: posiciones, tasas y meses viajan siempre; los saldos y el abono los imprime
 * el render sólo con `montos` (mismo contrato que estrategia-deuda / abono-deuda).
 *
 * El préstamo NO lleva mensualidad programada acá (el render no deriva el comprometido):
 * se enfrenta entero, igual que una tarjeta. Es una simplificación DECLARADA; el
 * instrumento exacto que SÍ cablea el programado es `scripts/abono-deuda.mjs`.
 */
export function gestionDeDeuda(modelo, { hoy, saldarMes } = {}) {
  const tarjetas = modelo?.tarjetas || [];
  const prestamos = modelo?.prestamos || [];
  const c = compararOrdenes(tarjetas, prestamos);
  // Excepción ambigua: más de una deuda marcada como prioritaria. No se elige ninguna; el
  // render lo dice y no rinde una tabla que estaría ordenando por un criterio inventado.
  if (c.ok === false) {
    return { ...c, filas: [], deudas: [], excluidas: [], sin_dato: [], sin_tasa: 0, comparar: c };
  }
  const inicioMes = /^\d{4}-\d{2}-\d{2}$/.test(String(hoy || "")) ? sumarMeses(String(hoy).slice(0, 7), 1) : null;
  // `c.filas` YA es el orden de avalancha (compararOrdenes devuelve las filas de la
  // avalancha anotadas con las posiciones de los otros dos métodos). Reusarlo evita
  // recomputar el orden: una sola fuente.
  const deudas = c.filas.map((f) => ({
    etiqueta: f.etiqueta, tipo: f.tipo, saldoCentavos: f.saldo_centavos, tasaAnualPct: f.tasa,
    programadoCentavos: 0, programadoRestantes: null,
  }));
  const mesValido = /^\d{4}-\d{2}$/.test(String(saldarMes || ""));
  let abono = null;
  if (inicioMes && mesValido && deudas.length) {
    abono = abonoParaSaldarTodoEn({ deudas, inicioMes, saldarMes: String(saldarMes) });
  }
  return {
    comparar: c,
    filas: c.filas,
    excluidas: c.excluidas,
    sin_dato: c.sin_dato,
    sin_tasa: c.sin_tasa,
    excepcion: c.excepcion,
    deudas,
    inicioMes,
    saldarMes: mesValido ? String(saldarMes) : null,
    abono,
  };
}

// ── §12 — las filas de la tabla de tarjetas ──────────────────────────────────────────
// TODA tarjeta declarada tiene fila, incluso si `cicloDeTarjeta` no pudo derivar su ciclo
// (corte inválido o ausente): una tarjeta que desaparece de la tabla es peor que una
// tarjeta con celdas vacías, porque nadie la echa de menos.
export function filasDeTarjetas(modelo, hoy) {
  const tarjetas = modelo?.tarjetas || [];
  const ciclos = new Map(calendarioDePagos(tarjetas, hoy).filas.map((f) => [f.etiqueta, f]));
  return tarjetas.map((t) => {
    const c = ciclos.get(t.etiqueta) || null;
    return {
      etiqueta: t.etiqueta,
      persona: t.persona ?? null,
      saldo_centavos: Number.isFinite(t.saldo_centavos) ? t.saldo_centavos : null,
      uso_pct: utilizacion(t),
      tasa: tasaNumerica(t.tasa),
      corte: c ? c.corte : (Number.isInteger(t.corte) ? t.corte : null),
      pago: c ? c.pago : (Number.isInteger(t.pago) ? t.pago : null),
      diasAPago: c ? c.diasAPago : null,
    };
  // orden de PRESENTACIÓN: el saldo más grande arriba. No es una política de pago
  // (esa vive en `ordenPayoff`, que el tablero no vuelca) — es sólo el orden de lectura.
  }).sort((a, b) => (b.saldo_centavos ?? -1) - (a.saldo_centavos ?? -1) || a.etiqueta.localeCompare(b.etiqueta));
}

// ── §6 — la cola de lo que vence (reusa calendarioDePagos + surfacePendientes) ────────
// NO imprime montos. El saldo de una tarjeta no es lo que hay que pagar esta semana
// (MSI), y el modelo no declara un "pago requerido": rendir uno sería inventarlo.
export function hoyAccionable(modelo, hoy, alertaDias = 7) {
  const tarjetas = modelo?.tarjetas || [];
  const persona = new Map(tarjetas.map((t) => [t.etiqueta, t.persona ?? null]));
  const cal = calendarioDePagos(tarjetas, hoy, { alertaDias });
  const pend = surfacePendientes(modelo?.pendientes || [], hoy);
  const eventos = [
    ...cal.filas
      .filter((f) => f.diasAPago != null)
      .map((f) => ({ clase: "pago", que: `${f.etiqueta} — pago`, cuando: f.proximoPago, dias: f.diasAPago, quien: persona.get(f.etiqueta) ?? null })),
    ...pend
      .filter((x) => x.dias != null)
      .map((x) => ({ clase: "pendiente", que: x.p.titulo, cuando: x.p.deadline, dias: x.dias, quien: x.p.persona ?? null })),
  ].sort((a, b) => a.dias - b.dias);
  const dentro = eventos.filter((e) => e.dias <= alertaDias);
  return {
    eventos: dentro,
    vacio: dentro.length === 0,
    proximo: eventos.find((e) => e.dias > alertaDias) ?? null,
    n_sin_fecha: pend.filter((x) => x.dias == null).length,
  };
}

// ── el documento ─────────────────────────────────────────────────────────────────────
export function renderTablero(modelo, { hoy = modelo?.hoy, alertaDias = 7, montos = false, saldarMes, personasConNombre = [] } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy || ""))) throw new Error("renderTablero: hoy debe ser YYYY-MM-DD");
  const m = modelo || {};
  // El mes M del abono puede venir por bandera del CLI o declarado en el fixture; si no,
  // el panel rinde el instrumento con su comando y no inventa un mes.
  saldarMes = saldarMes ?? m.deuda?.saldar_en ?? null;
  const q = m.quincena || { etiqueta: "quincena", desde: null, hasta: null };
  const quedan = q.hasta && hoy ? diasEntre(hoy, q.hasta) : null;
  const personas = Array.isArray(m.personas) && m.personas.length ? m.personas : ["titular", "pareja"];
  const nombre = (p) => nombreDePersona(p, personasConNombre) ?? p[0].toUpperCase() + p.slice(1);

  const estados = estadosDelModelo(m, hoy);
  const rv = resumen(Object.values(estados).flat());
  const hA = hoyAccionable(m, hoy, alertaDias);

  // ── La COBERTURA, arriba de todo y sin compuerta ──
  // No lleva compuerta por la misma razón que el marcador de verificación: es la que dice qué
  // vale lo demás. Y se declara SIEMPRE — `m.cobertura` ausente NO produce silencio, produce
  // la declaración de ceguera. Ése era el defecto: el constructor real (`tablero-modelo.mjs`)
  // omite esta clave a propósito, así que en el camino `--db` la hoja rendía saldos y deuda sin
  // decir sobre cuántos documentos hablaba, y una hoja que se calla su denominador se lee como
  // si los tuviera todos.
  const cobertura = declararCobertura({
    cobertura: m.cobertura || null,
    hasta: m.cobertura_hasta || null,
    legibilidadMedida: m.cobertura_legibilidad_medida === true,
  });

  // ── A1 · Cuánto puedo gastar — el RANGO, propio por persona ──
  function cardGasto(p) {
    const r = rangoGasto(m, p);
    const decl = m.rango?.[p] || {};
    const otras = personas.filter((x) => x !== p).filter((x) => !confianzaDelRango(m.rango?.[x]).confiable);
    // El hueco del OTRO: no audita su gasto (eso es lo que §1 prohíbe), declara que la
    // conversación no ocurrió. Es estado compartido, y esconderlo la vuelve invisible.
    const ajeno = otras.map((x) => compuerta(confianzaDelRango(m.rango?.[x]), {
      que: `${nombre(x)}: sin acordar`,
      cuerpo: "su rango sale de una conversación que todavía no ocurre, así que no se rinde cifra",
      comando: null,
      denso: true,
      maxChips: 0,
    }).html).join("");

    let cuerpo;
    if (r.gateado) {
      cuerpo = compuerta(confianzaDelRango(decl), {
        que: "Cuánto puedes gastar",
        cuerpo: "el rango todavía no está acordado — esta pantalla es una propuesta, no un hecho",
        comando: null,
        // `maxChips: 0` como su gemelo de arriba (el rango AJENO): las DOS compuertas juzgan el
        // MISMO `confianzaDelRango`, y su precondición no es una lista de campos — enumerar
        // `rango·acuerdo` dice lo que la frase ya dice entera. Acá faltaba, y hasta el recibo
        // 0189 la asimetría era invisible porque el chip solo se leía como decoración; con el
        // desglose de clases al lado pasaba a ser el MISMO hecho escrito tres veces.
        maxChips: 0,
        nota: "El rango sale de una conversación que todavía no ocurrió. «No sé» es respuesta legítima y permanente.",
      }).html;
    } else {
      const tope = Number.isInteger(decl.tope_centavos) && decl.tope_centavos > 0 ? decl.tope_centavos : null;
      const gastado = Number.isInteger(decl.gastado_centavos) ? decl.gastado_centavos : null;
      const posicion = (v) => `${Math.max(0, Math.min(100, (v / tope) * 100)).toFixed(1)}%`;
      const barra = tope
        ? `<div class="bar">
             <i class="rango" style="left:${posicion(r.desde_centavos)};width:${Math.max(0, Math.min(100, ((r.hasta_centavos - r.desde_centavos) / tope) * 100)).toFixed(1)}%"></i>
             ${gastado != null ? `<b style="left:${posicion(gastado)}"></b>` : ""}
           </div>
           <div class="escala"><span>$0</span><span>rango acordado</span><span>${h(pesosCortos(tope))}</span></div>`
        : "";
      // Un rango de gasto es un TECHO acordado, no una cuota que haya que alcanzar: ir por
      // debajo de la cota baja no es una desviación. La única frase que cambia es cuando se
      // pasa de la cota alta — y ni ahí se rinde "te quedan $N" (§4).
      const llevas = gastado != null
        ? `<div class="heroline">Llevas <b>${h(pesosCortos(gastado))}</b> · ${gastado <= r.hasta_centavos ? "vas dentro del rango" : "te pasaste del rango"}</div>`
        : `<div class="heroline">${quedan != null && quedan >= 0 ? `Quedan ${quedan} día${quedan === 1 ? "" : "s"} de quincena.` : "Tu gasto propio de la quincena."}</div>`;
      cuerpo = `<div class="hero">${h(pesosCortos(r.desde_centavos))} <span class="small">a</span> ${h(pesosCortos(r.hasta_centavos))}</div>${llevas}${barra}`;
    }
    return `<section class="card c4 gasto p-${h(p)}" id="gasto-${h(p)}">
      <h2>Cuánto puedo gastar</h2>
      ${cuerpo}
      ${ajeno}
    </section>`;
  }

  // ── A2 · Patrimonio — la línea de 12 meses (declarada, no calculada) ──
  function cardPatrimonio() {
    const g = compuerta(confianzaDePanel(estados, "tablero:patrimonio"), {
      que: "Patrimonio",
      cuerpo: "no rinde la línea: los saldos de las cuentas no están verificados",
    });
    if (g.gateado) return `<section class="card c4" id="patrimonio"><h2>Patrimonio</h2>${g.html}</section>`;

    const pt = m.patrimonio || {};
    const serie = Array.isArray(pt.serie_centavos) ? pt.serie_centavos.filter(Number.isFinite) : [];
    let grafica = "";
    if (serie.length >= 2) {
      const min = Math.min(...serie), max = Math.max(...serie), span = max - min || 1;
      const px = (i) => (4 + (i * 292) / (serie.length - 1)).toFixed(1);
      const py = (v) => (60 - ((v - min) / span) * 46).toFixed(1);
      const pts = serie.map((v, i) => `${px(i)},${py(v)}`).join(" ");
      const hito = Number.isInteger(pt.hito?.i) && pt.hito.i >= 0 && pt.hito.i < serie.length ? pt.hito : null;
      grafica = `<svg viewBox="0 0 300 68" width="100%" height="68" role="img" aria-label="Patrimonio de los últimos ${serie.length} meses.">
        <polyline fill="none" stroke="var(--acc)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/>
        <circle cx="${px(serie.length - 1)}" cy="${py(serie[serie.length - 1])}" r="3.5" fill="var(--acc)"/>
        ${hito ? `<circle cx="${px(hito.i)}" cy="${py(serie[hito.i])}" r="3" fill="none" stroke="var(--bad)" stroke-width="1.5"/>` : ""}
      </svg>
      <div class="escala"><span>${h(pt.serie_desde || "")}</span>${pt.hito?.texto ? `<span class="malo">${h(pt.hito.texto)}</span>` : "<span></span>"}<span>hoy</span></div>`;
    }
    const linea = [
      pt.meses_colchon != null ? `<b>${h(pt.meses_colchon)} meses</b> de colchón` : null,
      Number.isFinite(pt.delta_12m_centavos) ? `${pt.delta_12m_centavos >= 0 ? "+" : ""}${h(pesosCortos(pt.delta_12m_centavos))} en 12 meses` : null,
    ].filter(Boolean).join(" · ");
    return `<section class="card c4" id="patrimonio">
      <h2>Patrimonio</h2>
      <div class="hero">${h(pesosCortos(pt.total_centavos))}</div>
      ${linea ? `<div class="heroline">${linea}</div>` : ""}
      ${grafica}
    </section>`;
  }

  // ── A3 · Deuda de tarjetas — total, uso del límite, interés estimado del mes ──
  function cardDeuda() {
    const g = compuerta(confianzaDePanel(estados, "tablero:deuda-tarjetas"), {
      que: "Deuda de tarjetas",
      cuerpo: "no rinde el total ni el uso: saldo, límite o tasa sin verificar",
    });
    if (g.gateado) return `<section class="card c4" id="deuda"><h2>Deuda de tarjetas</h2>${g.html}</section>`;

    const d = deudaDeTarjetas(m);
    const trasPagos = deudaTrasPagos(m);
    const interes = m.deuda?.interes_mensual_estimado_centavos;
    return `<section class="card c4" id="deuda">
      <h2>Deuda de tarjetas</h2>
      <div class="hero">${h(pesosCortos(d.total_centavos))}</div>
      ${d.limite_centavos ? `<div class="heroline">Sobre un límite de <b>${h(pesosCortos(d.limite_centavos))}</b> · uso del <b>${h(pct(d.uso_pct))}</b></div>
      <div class="bar"><i class="uso${d.uso_pct >= 30 ? " alto" : ""}" style="width:${Math.min(100, d.uso_pct).toFixed(1)}%"></i></div>
      <div class="escala"><span>0%</span><span>zona sana &lt; 30%</span><span>100%</span></div>` : ""}
      ${trasPagos ? `<div class="heroline mt">Tras ${trasPagos.vivas} pago(s) marcado(s) (declarado): <b>${h(pesosCortos(trasPagos.total_centavos))}</b>${trasPagos.alertas.length ? ` · ⚠ ${trasPagos.alertas.length} no casa(n) con el estado de cuenta` : ""}</div>` : ""}
      ${Number.isFinite(interes) ? `<div class="heroline mt">Interés estimado del mes si no bajas nada: <b>${h(pesosCortos(interes))}</b></div>` : ""}
      ${d.completo ? "" : `<div class="sub">Incompleto: ${d.sin_dato.length} deuda(s) sin saldo declarado.</div>`}
    </section>`;
  }

  // ── B1 · La cola de lo que vence dentro de 7 días ──
  function cardVence() {
    const clase = (e) => (e.dias < 0 ? "venc" : e.dias === 0 ? "hoy" : "prox");
    const linea = (e) => `<li class="${clase(e)}">
        <span class="cuando">${h(diasTexto(e.dias))}</span>
        <span>${h(e.que)}</span>
        <span class="quien">${h(e.quien ? nombre(e.quien) : e.clase === "pago" ? "pago de tarjeta" : "pendiente")}</span>
      </li>`;
    const pie = [
      hA.proximo ? `Después de esto: ${h(hA.proximo.que)} ${h(diasTexto(hA.proximo.dias))}.` : null,
      hA.n_sin_fecha ? `Y ${hA.n_sin_fecha} pendiente${hA.n_sin_fecha === 1 ? "" : "s"} sin fecha.` : null,
    ].filter(Boolean).join(" ");
    const cuerpo = hA.vacio
      ? `<p class="vacio-dicho">Nada vence en los próximos ${alertaDias} días. No hay ni un pago ni un pendiente con deadline cargado: eso no quiere decir que no debas nada, quiere decir que este tablero no sabe de ninguna fecha.</p>`
      : `<ul class="vence">${hA.eventos.map(linea).join("")}</ul>`;
    return `<section class="card c8" id="vence">
      <h2>Esto vence dentro de ${alertaDias} días</h2>
      ${cuerpo}
      ${pie ? `<div class="sub">${pie}</div>` : ""}
    </section>`;
  }

  // ── B2 · Verificación — el marcador. NO lleva compuerta: es la compuerta. ──
  // Gatear el marcador de verificación con el marcador de verificación es circular, y
  // además no rinde cifras de dinero: rinde el conteo de lo que se sabe y lo que no.
  function cardVerificacion() {
    const tope = 60;
    const cel = Math.min(rv.total, tope);
    const si = rv.total ? Math.round((rv.verificados / rv.total) * cel) : 0;
    const celdas = Array.from({ length: cel }, (_, i) => `<span class="${i < si ? "si" : "no"}"></span>`).join("");
    const tag = { vencido: ["venc", "vencido"], "solo-declarado": ["sin", "sólo declarado"], "nunca-verificado": ["sin", "sin testigo"] };
    const sup = rv.faltantes.slice(0, 3).map((f) => {
      const [cls, txt] = tag[f.motivo] || ["sin", f.motivo];
      return `<div class="sup"><span class="tag ${cls}">${h(txt)}</span><span>${h(f.campo)} de ${h(f.etiqueta)}</span></div>`;
    }).join("");
    const ok = rv.verificados > 0
      ? `<div class="sup"><span class="tag ok">confirmado</span><span>${rv.verificados} campo${rv.verificados === 1 ? "" : "s"} con testigo vigente</span></div>` : "";
    // La línea de documentos sale de la MISMA declaración que la tira de arriba, nunca de una
    // segunda clave del modelo: dos fuentes del mismo hecho se separan, y la que se queda atrás
    // es la que un día dice un denominador viejo. Ciego se DICE; antes simplemente no aparecía.
    const docs = cobertura.conocida
      ? `<div class="sub mb">Documentos: ${cobertura.cargados} de ${cobertura.exigibles} estados cargados (${pctTexto(cobertura)}). Estos ${rv.total} campos se verifican contra ésos.</div>`
      : `<div class="sub mb">Documentos: no se pudo medir la cobertura — no sé contra cuántos estados se verifican estos ${rv.total} campos.</div>`;
    return `<section class="card c4" id="verificacion">
      <h2>Verificación</h2>
      <div class="hero">${rv.verificados} <span class="small">de ${rv.total} campos</span></div>
      <div class="meter" aria-label="${rv.verificados} de ${rv.total} campos verificados">${celdas}</div>
      ${docs}${sup}${ok}
    </section>`;
  }

  // ── C1 · La tabla de tarjetas — saldo, uso, tasa, corte, pago ──
  // La compuerta se aplica FILA POR FILA (`soloEtiquetas`, que `confianzaDeSalida` ya
  // ofrece): una tarjeta sin verificar cierra su fila, no la tabla entera. El encabezado
  // —la promesa de qué va a haber— nunca se borra.
  function cardTarjetas() {
    const filas = filasDeTarjetas(m, hoy);
    const cuerpo = filas.map((f) => {
      const g = compuerta(confianzaDePanel(estados, "tablero:tabla-tarjetas", { soloEtiquetas: [f.etiqueta] }), {
        que: "Esta tarjeta",
        cuerpo: "no rinde cifras hasta verificar sus campos",
        denso: true,
        maxChips: 3,
      });
      if (g.gateado) {
        return `<tr class="gateada"><td>${h(f.etiqueta)}</td><td>${h(f.persona ? nombre(f.persona) : "—")}</td><td colspan="5">${g.html}</td></tr>`;
      }
      const uso = f.uso_pct == null ? "—" : `<span class="mini"><i class="${f.uso_pct >= 40 ? "alto" : f.uso_pct < 30 ? "bajo" : ""}" style="width:${Math.min(100, f.uso_pct).toFixed(1)}%"></i></span>${h(pct(f.uso_pct))}`;
      return `<tr>
        <td>${h(f.etiqueta)}</td><td>${h(f.persona ? nombre(f.persona) : "—")}</td>
        <td class="num">${f.saldo_centavos == null ? "—" : h(pesosCortos(f.saldo_centavos))}</td>
        <td>${uso}</td>
        <td class="num">${f.tasa == null ? "—" : `${h(f.tasa)}%`}</td>
        <td class="num">${f.corte ?? "—"}</td><td class="num">${f.pago ?? "—"}</td>
      </tr>`;
    }).join("");

    let pie = "";
    const prestamos = m.prestamos || [];
    if (prestamos.length) {
      const gp = compuerta(confianzaDePanel(estados, "tablero:prestamos"), {
        que: "Préstamos aparte", cuerpo: "no rinden cifras", denso: true,
      });
      pie = gp.gateado ? gp.html : `<div class="sub">Préstamos aparte: ${prestamos.map((p) =>
        `${h(p.etiqueta)} ${h(pesosCortos(p.monto_centavos))}${tasaNumerica(p.tasa) ? ` al ${h(tasaNumerica(p.tasa))}%` : " sin interés"}`).join(" · ")}.</div>`;
    }

    return `<section class="card c8" id="tarjetas">
      <h2>Tarjetas</h2>
      <div class="tabla-wrap"><table>
        <thead><tr><th>Tarjeta</th><th>De</th><th class="num">Saldo</th><th>Uso del límite</th><th class="num">Tasa</th><th class="num">Corte</th><th class="num">Pago</th></tr></thead>
        <tbody>${cuerpo || `<tr><td colspan="7" class="sub">Ninguna tarjeta declarada en el fixture.</td></tr>`}</tbody>
      </table></div>
      ${pie}
    </section>`;
  }

  // ── C2 · El ritual — cinco pasos, cero decisiones ──
  // Los pasos se DECLARAN en el fixture; su versión viva es `docs.runbook` de
  // `scripts/lib/checklist.mjs`, que necesita el estado real del disco y por eso no entra acá.
  function cardRitual() {
    const r = m.ritual || {};
    const pasos = Array.isArray(r.pasos) ? r.pasos : [];
    return `<section class="card c4" id="ritual">
      <h2>El ritual${r.dia ? ` — el próximo es el día ${h(r.dia)}` : ""}</h2>
      <div class="heroline">${h(r.lema || "Cinco pasos, cero decisiones.")}</div>
      ${pasos.length ? `<ol class="pasos">${pasos.map((p) => `<li>${h(p)}</li>`).join("")}</ol>`
        : `<p class="sub">El fixture no declara los pasos del ritual.</p>`}
    </section>`;
  }

  // ── C3 · Gestión de deuda — el orden, el abono para saldar y la estrategia ──
  // La ESTRATEGIA (notas fijas) NO lleva compuerta: no rinde cifras y no depende de ningún
  // campo verificado — es lo acordado. El ORDEN y el ABONO sí: salen de saldos y tasas, así
  // que una tarjeta sin verificar los cerraría. LEAK-SAFE: posiciones, tasas y meses siempre;
  // saldos y el abono mensual SÓLO con `montos` (mismo contrato que los CLI de deuda).
  function cardGestionDeuda() {
    const estrategia = `<div class="sub mt">Estrategia acordada</div><ul class="estrategia">${ESTRATEGIA_DEUDA.map((n) => `<li>${h(n)}</li>`).join("")}</ul>`;
    const g = compuerta(confianzaDePanel(estados, "tablero:gestion-deuda"), {
      que: "El orden y el abono",
      cuerpo: "no rinden posiciones ni cifras: saldo o tasa sin verificar",
    });
    if (g.gateado) {
      return `<section class="card c12" id="gestion-deuda"><h2>Gestión de deuda</h2>${estrategia}${g.html}</section>`;
    }

    const d = gestionDeDeuda(m, { hoy, saldarMes });
    if (d.ok === false) {
      return `<section class="card c12" id="gestion-deuda"><h2>Gestión de deuda</h2>${estrategia}<p class="sub">⚠ Excepción prioritaria en conflicto: ${d.etiquetas.length} deuda(s) marcadas (${d.etiquetas.map(h).join(" · ")}). Marca UNA sola con <code>set-prestamo --prioritaria si</code> y desmarca las demás con <code>--prioritaria no</code>.</p></section>`;
    }
    if (!d.filas.length) {
      return `<section class="card c12" id="gestion-deuda"><h2>Gestión de deuda</h2>${estrategia}<p class="sub">Ninguna deuda viva declarada en el modelo.</p></section>`;
    }

    const th = `<tr><th class="num">#av</th><th class="num">#bn</th><th>Deuda</th><th>Tipo</th><th class="num">Tasa</th><th class="num">Uso</th>${montos ? `<th class="num">Saldo</th>` : ""}</tr>`;
    const cuerpo = d.filas.map((f) => {
      const cls = f.difiere_real ? ' class="difiere"' : f.difiere ? ' class="empate"' : "";
      return `<tr${cls}>
        <td class="num">${f.pos_avalancha}</td>
        <td class="num">${f.pos_bola_de_nieve ?? "—"}</td>
        <td>${f.prioritaria ? "★ " : ""}${h(f.etiqueta)}</td>
        <td>${h(f.tipo)}</td>
        <td class="num">${f.tasa == null ? "—" : `${h(f.tasa)}%`}</td>
        <td class="num">${f.utilizacion_pct == null ? "—" : `${h(Math.round(f.utilizacion_pct))}%`}</td>
        ${montos ? `<td class="num">${h(pesosCortos(f.saldo_centavos))}</td>` : ""}
      </tr>`;
    }).join("");
    const leyenda = d.comparar.n_difieren_real === 0
      ? `<div class="sub">Avalancha y bola de nieve coinciden en el orden de pago.</div>`
      : `<div class="sub">Avalancha y bola de nieve difieren en ${d.comparar.n_difieren_real} deuda(s) — marcadas abajo.</div>`;
    const excepcion = d.excepcion?.aplicada
      ? `<div class="sub">★ deuda prioritaria (${h(d.excepcion.etiqueta)}): va PRIMERA por excepción declarada — deuda con personas, no un número.</div>`
      : `<div class="sub">Excepción prioritaria: NINGUNA deuda marcada — el orden es el método puro.</div>`;
    const rotulo = (x) => (x.motivo === "saldo-a-favor" ? "saldo a favor" : "sin saldo");
    const excluidas = d.excluidas.length
      ? `<div class="sub">Fuera del orden (no es deuda viva): ${d.excluidas.map((x) => `${h(x.etiqueta)} [${rotulo(x)}]`).join(" · ")}.</div>`
      : "";
    // Saldo NO numérico: no es "no es deuda viva" — no se sabe (SPEC-finanzas§signo-del-saldo).
    const sinDato = (d.sin_dato || []).length
      ? `<div class="sub">Sin secuenciar (saldo no numérico — NO se asume cero): ${d.sin_dato.map((x) => h(x.etiqueta)).join(" · ")}.</div>`
      : "";
    const tabla = `<div class="tabla-wrap"><table class="payoff"><thead>${th}</thead><tbody>${cuerpo}</tbody></table></div>${leyenda}${excepcion}${excluidas}${sinDato}`;

    // El abono reusa `abonoParaSaldarTodoEn` (SPEC-DP§P9) sobre el orden de avalancha. El
    // préstamo se enfrenta ENTERO acá (sin mensualidad programada, ver `gestionDeDeuda`);
    // el instrumento exacto con el programado del comprometido es abono-deuda.mjs.
    let abonoHtml;
    if (!d.saldarMes) {
      abonoHtml = `<div class="sub mt">Abono para saldar TODA la deuda en el mes M: corre <code>node scripts/abono-deuda.mjs --saldar-en AAAA-MM</code> (o regenera la hoja con <code>--saldar-en AAAA-MM</code> para ver el abono acá).</div>`;
    } else if (!d.abono || d.abono.ok !== true) {
      abonoHtml = `<div class="sub mt">Abono para saldar en ${h(d.saldarMes)}: no computable${d.abono?.motivo ? ` [${h(d.abono.motivo)}]` : ""}.</div>`;
    } else if (d.abono.yaCubierto) {
      abonoHtml = `<div class="sub mt">Abono para saldar en ${h(d.saldarMes)}: no hace falta — los pagos ya programados saldan todo en ${h(d.abono.mesRealSaldado)}.</div>`;
    } else {
      abonoHtml = `<div class="sub mt">Abono para saldar TODA la deuda en <b>${h(d.saldarMes)}</b>:${montos ? ` abono mensual de <b>${h(pesosCortos(d.abono.abonoCentavos))}</b>` : " existe un abono mensual constante"} · mes real de saldado ${h(d.abono.mesRealSaldado)}${d.abono.sinTasa?.length ? ` · ${d.abono.sinTasa.length} deuda(s) sin tasa simuladas a 0%` : ""}.</div>`;
    }
    const sinTasa = d.sin_tasa ? `<div class="sub">${d.sin_tasa} deuda(s) sin tasa declarada: la avalancha las manda al final (jamás les inventa una posición).</div>` : "";

    return `<section class="card c12" id="gestion-deuda">
      <h2>Gestión de deuda</h2>
      ${estrategia}
      ${tabla}
      ${abonoHtml}
      ${sinTasa}
    </section>`;
  }

  // ── D · Vida — los cuatro cuadrantes, derivados de las categorías ──
  // Gateada, la promesa sobrevive: las cuatro etiquetas se quedan y sólo los valores se
  // vuelven `.ghost`. Es la misma idea que el encabezado de la tabla.
  function cardVida() {
    const v = m.vida || {};
    const CUAD = [
      ["Fijo · no comprimible", "fijo_no_comprimible"],
      ["Fijo · comprimible", "fijo_comprimible"],
      ["Variable · no comprimible", "variable_no_comprimible"],
      ["Variable · comprimible", "variable_comprimible"],
    ];
    const g = compuerta(confianzaDePanel(estados, "tablero:vida"), {
      que: "Vida", cuerpo: "no rinde los cuadrantes: los gastos fijos no están verificados", denso: true,
    });
    const celda = ([lab, k]) => `<div><div class="q">${h(lab)}</div>${
      g.gateado ? `<div class="ghost chico" aria-hidden="true"></div>`
                : `<div class="v">${h(pesosCortos(v.cuadrantes?.[k]))}</div>`}</div>`;
    const pie = g.gateado ? g.html
      : (v.compresion_meses != null
        ? `<div class="sub mt">Comprimir lo comprimible te compra <b>${h(v.compresion_meses)} meses</b> de colchón adicionales.</div>` : "");
    // La PRIMA de los seguros (§documentos-6), gateada por su propia compuerta: sin pólizas, nada.
    const ps = primasDelHogar(m);
    let primas = "";
    if (ps.n > 0) {
      const gs = compuerta(confianzaDePanel(estados, "compromisos:seguros"), {
        que: "La prima de los seguros", cuerpo: "no rinde su monto: la prima o la periodicidad no están verificadas contra la póliza", denso: true,
      });
      const resto = ps.sin_dato ? ` · ${h(ps.sin_dato)} sin prima o sin periodicidad (no sumadas)` : "";
      primas = gs.gateado
        ? `<div class="sub mt">Seguros: ${h(ps.n)} póliza(s)${resto}.</div>${gs.html}`
        : `<div class="sub mt" id="vida-primas">Seguros: prima al mes <b>${h(ps.mensual_centavos == null ? "—" : montos ? pesosCortos(ps.mensual_centavos) : "·····")}</b> · ${h(ps.n)} póliza(s)${resto} — ya va dentro de lo fijo: se nombra, no se suma otra vez.</div>`;
    }
    return `<section class="card c12" id="vida">
      <h2>Vida — derivada de las categorías, no tecleada</h2>
      <div class="quad">${CUAD.map(celda).join("")}</div>
      ${pie}
      ${primas}
    </section>`;
  }

  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>finco — tablero de una hoja</title>
<style>
:root{--bg:#0f1115;--panel:#161a21;--panel2:#1c2129;--line:#2a3039;--line2:#363d48;--fg:#e6e9ef;--dim:#98a2b0;--faint:#6b7684;--ok:#7bc47f;--bad:#f07178;--sin:#e0af68;--venc:#c586d6;--acc:#7aa2f7;--mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace}
@media (prefers-color-scheme: light){:root{--bg:#f7f9fb;--panel:#fff;--panel2:#f1f4f8;--line:#dde3ea;--line2:#c8d2dd;--fg:#161b22;--dim:#57626f;--faint:#8b95a1;--ok:#2e7d4f;--bad:#c03a44;--sin:#a4680f;--venc:#8b46a8;--acc:#2f5fd0}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 ui-sans-serif,-apple-system,"Segoe UI",Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.app{max-width:1180px;margin:0 auto;padding:0 20px 64px}
.mockbar{background:repeating-linear-gradient(45deg,transparent,transparent 9px,rgba(122,162,247,.09) 9px,rgba(122,162,247,.09) 18px);border:1px dashed var(--acc);border-radius:8px;padding:9px 13px;margin:18px 0 0;font-size:12.5px;color:var(--dim)}
.top{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding:18px 0 14px;flex-wrap:wrap;border-bottom:1px solid var(--line);margin-bottom:18px}
.brand{font-size:16px;font-weight:700;letter-spacing:-.01em}
.brand span{color:var(--faint);font-weight:400;font-size:13px;margin-left:8px}
.whoami{display:flex;background:var(--panel2);border:1px solid var(--line);border-radius:9px;padding:3px;gap:2px}
.whoami button{border:0;background:none;color:var(--dim);font:inherit;font-size:13px;padding:5px 13px;border-radius:6px;cursor:pointer}
.whoami button.on{background:var(--panel);color:var(--fg);font-weight:600}
.grid{display:grid;gap:12px;grid-template-columns:repeat(12,minmax(0,1fr))}
.card{background:var(--panel);border:1px solid var(--line);border-radius:11px;padding:15px 17px;min-width:0}
.c4{grid-column:span 12}.c8{grid-column:span 12}.c12{grid-column:1/-1}
@media(min-width:680px){.c4{grid-column:span 4}.c8{grid-column:span 8}}
h2{font-size:11px;margin:0 0 10px;color:var(--dim);text-transform:uppercase;letter-spacing:.09em;font-weight:600}
.sub{color:var(--faint);font-size:12px;margin-top:2px}.sub.mt{margin-top:9px}.sub.mb{margin-bottom:8px}
.hero{font:600 clamp(21px,2.6vw,30px)/1.15 var(--mono);letter-spacing:-.03em;margin:2px 0 4px}
.hero .small{font-size:.62em;color:var(--dim);font-weight:400}
.heroline{color:var(--dim);font-size:13px}.heroline.mt{margin-top:11px}
.bar{height:8px;border-radius:99px;background:var(--panel2);border:1px solid var(--line);position:relative;overflow:hidden;margin:11px 0 6px}
.bar i{position:absolute;top:0;bottom:0;left:0;display:block;border-radius:99px}
.bar i.rango{background:var(--ok);opacity:.55}
.bar i.uso{background:var(--sin)}.bar i.uso.alto{background:var(--bad)}
.bar b{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--fg);border-radius:2px}
.escala{display:flex;justify-content:space-between;gap:8px;color:var(--faint);font-size:11px}
.escala .malo{color:var(--bad)}
ul.vence{list-style:none;margin:0;padding:0}
ul.vence li{display:grid;grid-template-columns:96px minmax(0,1fr) auto;gap:12px;align-items:baseline;padding:9px 0 9px 11px;border-left:3px solid var(--line2);border-bottom:1px solid var(--line)}
ul.vence li:last-child{border-bottom:0}
ul.vence li.venc{border-left-color:var(--bad)}ul.vence li.hoy{border-left-color:var(--sin)}ul.vence li.prox{border-left-color:var(--acc)}
.cuando{font:600 12px/1.5 var(--mono);color:var(--fg);text-transform:uppercase;letter-spacing:.04em}
li.venc .cuando{color:var(--bad)}li.hoy .cuando{color:var(--sin)}
.quien{color:var(--faint);font-size:12px;white-space:nowrap}
.vacio-dicho{margin:0;font-size:14px;color:var(--dim)}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th{text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;color:var(--faint);font-weight:600;padding:0 0 8px;border-bottom:1px solid var(--line)}
td{padding:9px 0;border-bottom:1px solid var(--line);vertical-align:middle}
th:not(:first-child),td:not(:first-child){padding-left:14px}
tr:last-child td{border-bottom:0}
td.num{text-align:right;font-family:var(--mono);font-size:13px;white-space:nowrap}
.tabla-wrap{overflow-x:auto}
.mini{display:inline-block;width:52px;height:6px;border-radius:99px;background:var(--panel2);border:1px solid var(--line);position:relative;vertical-align:middle;margin-right:8px}
.mini i{position:absolute;left:0;top:0;bottom:0;border-radius:99px;background:var(--sin)}
.mini i.alto{background:var(--bad)}.mini i.bajo{background:var(--ok)}
.meter{display:flex;gap:3px;flex-wrap:wrap;margin:4px 0 10px}
.meter span{width:10px;height:14px;border-radius:2px;background:var(--panel2);border:1px solid var(--line)}
.meter span.si{background:var(--ok);border-color:transparent}
.meter span.no{background:transparent;border-style:dashed;border-color:var(--line2)}
.sup{display:flex;gap:9px;align-items:baseline;padding:7px 0;border-top:1px solid var(--line);font-size:13px}
.tag{font:600 10px/1.6 var(--mono);text-transform:uppercase;letter-spacing:.06em;padding:1px 7px;border-radius:99px;border:1px solid var(--line2);color:var(--dim);white-space:nowrap}
.tag.sin{color:var(--sin);border-color:var(--sin)}.tag.venc{color:var(--venc);border-color:var(--venc)}.tag.ok{color:var(--ok);border-color:var(--ok)}
ol.pasos{margin:6px 0 0;padding-left:19px;color:var(--dim);font-size:13.5px}
ol.pasos li{margin:5px 0}
.quad{display:grid;grid-template-columns:1fr 1fr;gap:9px}
@media(min-width:680px){.quad{grid-template-columns:repeat(4,minmax(0,1fr))}}
.quad>div{background:var(--panel2);border:1px solid var(--line);border-radius:9px;padding:11px 13px;min-width:0}
.quad .q{font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--faint)}
.quad .v{font:600 17px/1.3 var(--mono);margin-top:3px}
/* gestión de deuda: la estrategia acordada y la tabla del orden de payoff */
ul.estrategia{list-style:none;margin:5px 0 0;padding:0}
ul.estrategia li{font-size:13px;color:var(--dim);padding:3px 0 3px 12px;border-left:2px solid var(--line2);margin:3px 0}
table.payoff th{font-size:10.5px}
tr.difiere td{background:rgba(240,113,120,.07)}
tr.empate td{color:var(--faint)}
/* ── el hueco compacto (SPEC-tablero§10) ──
   .ghost = la barra punteada donde iba la cifra: dice "acá va un número que todavía no se
   puede rendir" sin gritar error. .hueco = las palabras. La variante .fila lo colapsa todo
   a una línea, para la fila de tabla y el pie de panel. */
.ghost{height:26px;border-radius:7px;border:1px dashed var(--line2);margin:2px 0 9px;background:repeating-linear-gradient(45deg,transparent,transparent 5px,rgba(150,160,175,.10) 5px,rgba(150,160,175,.10) 10px)}
.ghost.chico{height:19px;margin:4px 0 0}
.hueco{background:var(--panel2);border:1px dashed var(--line2);border-radius:9px;padding:11px 13px;color:var(--dim);font-size:12.5px;line-height:1.5}
.hueco>.ghost{margin-top:0;background:repeating-linear-gradient(45deg,transparent,transparent 5px,rgba(224,175,104,.13) 5px,rgba(224,175,104,.13) 10px)}
.hueco p{margin:0}
.hueco strong{color:var(--fg)}
.hueco .cerrado{font:600 10px/1.6 var(--mono);text-transform:uppercase;letter-spacing:.06em;color:var(--sin);border:1px solid var(--sin);border-radius:99px;padding:1px 7px;margin-right:7px;white-space:nowrap}
.hueco .campos{display:flex;gap:4px;flex-wrap:wrap;margin:7px 0 0}
.hueco .campo{font:11px/1.6 var(--mono);border:1px dashed var(--line2);border-radius:99px;padding:0 7px;color:var(--faint)}
.hueco .cmd{margin:7px 0 0;font-size:11.5px}
.hueco .nota-hueco{margin:7px 0 0;color:var(--faint)}
/* De qué CLASE son los faltantes. No lleva color propio a propósito: el glifo y la palabra
   van dentro del texto, así que la distinción sobrevive al gris y al sol. Un white-space
   nowrap sería la trampa del recibo 0188 (la frase pasa de 11 a 40+ caracteres): acá envuelve. */
.hueco .clases{margin:5px 0 0;font:11.5px/1.5 var(--mono);color:var(--faint)}
.hueco.fila{background:none;border:0;border-top:1px dashed var(--line2);border-radius:0;padding:8px 0 0;margin-top:9px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.hueco.fila .campos,.hueco.fila .cmd,.hueco.fila .nota-hueco,.hueco.fila .clases{margin:0}
tr.gateada .hueco.fila{border-top:0;margin:0;padding:0}
tr.gateada td{color:var(--faint)}
/* sin ligaduras: la mono de macOS junta "--" en un guión largo y "listar --plan" se lee
   "listar —plan" — un comando que no se puede copiar a ojo es un comando que no se da. */
code{font-family:var(--mono);font-size:11.5px;color:var(--dim);font-variant-ligatures:none}
.app.p-pareja .gasto.p-titular{display:none}
.app.p-titular .gasto.p-pareja{display:none}
footer{color:var(--faint);font-size:12px;margin-top:22px;padding-top:14px;border-top:1px solid var(--line)}
/* ── la tira de cobertura (lib/cobertura-declarada.mjs) ──
   El CSS de la tira es de ESE módulo y se pega tal cual: acá sólo se le dan los colores del
   tablero por variables. Copiar sus reglas sería la segunda hoja de estilo que se queda atrás. */
:root{--cob-line:#3d4350;--cob-bg:#1a1f27;--cob-fg:#d3d9e3;--cob-dim:#98a2b0;--cob-code:#232935;--cob-ok:#2e7d4f;--cob-warn:#e0af68;--cob-hatch:rgba(180,190,205,.12)}
@media (prefers-color-scheme: light){:root{--cob-line:#c9ac57;--cob-bg:#fffaf0;--cob-fg:#3a3320;--cob-dim:#6b6047;--cob-code:#f0e6cf;--cob-ok:#1a7a2e;--cob-warn:#8a6d00;--cob-hatch:rgba(0,0,0,.10)}}
${CSS_COBERTURA}
</style></head>
<body>
<div class="app p-${h(personas[0])}">
<div class="mockbar"><b>Fixture sintético</b> — todas las cifras son inventadas para juzgar la forma; ninguna sale de tu ledger.</div>

<div class="top">
  <div class="brand">finco <span>${h(q.etiqueta)}${quedan != null && quedan >= 0 ? ` · faltan ${quedan} día${quedan === 1 ? "" : "s"}` : ""}</span></div>
  <div class="whoami">
    ${personas.map((p, i) => `<button class="${i === 0 ? "on" : ""}" onclick="quien('${h(p)}',this)">${h(nombre(p))}</button>`).join("")}
  </div>
</div>

${bannerCobertura(cobertura)}

<div class="grid">
${personas.map(cardGasto).join("")}
${cardPatrimonio()}
${cardDeuda()}
${cardVence()}
${cardVerificacion()}
${cardTarjetas()}
${cardRitual()}
${cardGestionDeuda()}
${cardVida()}
</div>

<footer>Fixture sintético · cero datos reales · sin red (ninguna referencia externa).<br>
Se regenera con <code>node scripts/tablero.mjs --fixture tests/fixtures/tablero/modelo-sintetico.json</code>.</footer>
</div>
<script>
function quien(q, btn){
  document.querySelectorAll('.whoami button').forEach(function(b){ b.classList.remove('on'); });
  if (btn) btn.classList.add('on');
  var app = document.querySelector('.app');
  app.className = 'app p-' + q;
}
</script>
</body></html>
`;

  return html;
}
