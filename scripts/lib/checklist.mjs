// checklist — "¿qué está considerado y qué no?" en UNA vista.
//
// Pedido del titular (2026-08-10): saber si falta algún estado de cuenta, qué dato
// sigue sin confirmar, qué lector no está calibrado, qué pendiente vence.
//
// NO CALCULA NADA PROPIO: recibe las salidas de las libs que ya saben responder
// (mapaDeCobertura, resumen de verificación, matrizDeCobertura, surfacePendientes,
// conteos de boda) y las CLASIFICA en ✓/⚠/✗. Mismo contrato que el tablero.
//
// EL GUARD QUE IMPORTA: un insumo AUSENTE (null/undefined) produce "sin-datos",
// JAMÁS ✓. Un checklist que marca verde lo que no pudo mirar es peor que no tener
// checklist — es la clase de número falso que no se queja.
//
// Niveles: ok ✓ · atencion ⚠ · falta ✗ · sin-datos ?
// Funciones puras, sin I/O. Todo leak-safe: conteos, meses, etiquetas de campo.

import { comandoIngesta } from "./perfil-de-artefacto.mjs";

const NIVELES = ["ok", "atencion", "falta", "sin-datos"];

// Implements: SPEC-ux-arreglos§A1 — el arreglo deja de ser un string ambiguo.
// { tipo: "cura" | "diagnostico" | "manual", comando?: string, pasos?: string[] }
//   cura        → correr `comando` deja el estado RESUELTO ("¿corro y ya?" = sí)
//   diagnostico → `comando` solo INFORMA (no cambia nada = no)
//   manual      → la cura son manos del titular: `pasos`; `comando` opcional = diagnóstico auxiliar
// Validación fail-closed, mismo estilo que los guards de id/nivel: un string plano o
// una forma inconsistente TIRAN — aceptar dos formas dejaría vivo el string ambiguo.
const TIPOS_ARREGLO = ["cura", "diagnostico", "manual"];

function validarArreglo(a) {
  if (a == null) return null; // ausente sigue válido: hay items sin arreglo (docs.imagen)
  if (typeof a === "string") {
    throw new Error(`checklist: arreglo string plano ya no se acepta ("${a}") — usa { tipo, comando?, pasos? }`);
  }
  if (typeof a !== "object" || Array.isArray(a)) throw new Error("checklist: arreglo debe ser objeto { tipo, ... }");
  if (!TIPOS_ARREGLO.includes(a.tipo)) throw new Error(`checklist: tipo de arreglo desconocido ${a.tipo}`);
  const comandoOk = typeof a.comando === "string" && a.comando.trim() !== "";
  if (a.tipo === "cura" || a.tipo === "diagnostico") {
    if (!comandoOk) throw new Error(`checklist: arreglo ${a.tipo} exige comando string no-vacío`);
    if (a.pasos != null) throw new Error(`checklist: arreglo ${a.tipo} no lleva pasos (los pasos son de manual)`);
  } else {
    // manual: pasos obligatorio, array no-vacío de strings no-vacíos; comando opcional (diagnóstico auxiliar)
    if (!Array.isArray(a.pasos) || a.pasos.length === 0 || !a.pasos.every((p) => typeof p === "string" && p.trim() !== "")) {
      throw new Error("checklist: arreglo manual exige pasos array no-vacío de strings no-vacíos");
    }
    if (a.comando != null && !comandoOk) throw new Error("checklist: arreglo manual con comando debe ser string no-vacío");
  }
  return a;
}

export function item(id, nivel, linea, arreglo = null) {
  // `id` es SEMÁNTICO y estable entre regeneraciones ("boda.vencidos", no "item 3"):
  // el HTML ancla ahí las notas personales del titular para poder confrontarlas después.
  if (!/^[a-z]+\.[a-z-]+$/.test(id)) throw new Error(`checklist: id inválido ${id}`);
  if (!NIVELES.includes(nivel)) throw new Error(`checklist: nivel desconocido ${nivel}`);
  const arr = validarArreglo(arreglo);
  return { id, nivel, linea, ...(arr ? { arreglo: arr } : {}) };
}

const entero = (v) => Number.isInteger(v) && v >= 0;

function seccionDocumentos(cobertura, enBandeja, docsEnDisco) {
  const items = [];
  if (!cobertura || !cobertura.total) {
    items.push(item("docs.sin-datos", "sin-datos", "cobertura documental: sin datos — no puedo afirmar nada", { tipo: "diagnostico", comando: "node scripts/cargar.mjs --estado" }));
    return items;
  }
  const t = cobertura.total;
  for (const k of ["cargados", "enDisco", "faltan", "ilegibles", "exigibles"]) {
    if (!entero(t[k])) return [item("docs.forma", "sin-datos", `cobertura documental: forma inesperada (${k})`, { tipo: "diagnostico", comando: "node scripts/cargar.mjs --estado" })];
  }
  if (t.exigibles === 0) {
    items.push(item("docs.vacio", "falta", "ni un estado de cuenta en el sistema", { tipo: "manual", pasos: ["bajar los estados del portal del banco", "depositarlos en `data/estados_cuenta/` (dónde está hoy: `sh ops/hogar-unidad.sh consultar data/estados_cuenta`)"] }));
    return items;
  }
  if (t.faltan > 0) items.push(item("docs.faltan", "falta", `${t.faltan} mes(es) de estado NI SIQUIERA bajado(s)`, { tipo: "manual", comando: "sh ops/cargar.sh", pasos: ["ver qué mes/cuenta falta con el comando de detalle", "bajar ese PDF del portal", "depositarlo en su carpeta de `data/estados_cuenta/` (dónde está hoy: `sh ops/hogar-unidad.sh consultar data/estados_cuenta`)"] }));
  const huerfanos = Array.isArray(cobertura.ingeridosSinArchivo) ? cobertura.ingeridosSinArchivo.length : 0;
  if (huerfanos > 0) items.push(item("docs.huerfanos", "atencion", `${huerfanos} estado(s) CARGADOS cuyo archivo ya no está en disco (procedencia rota)`, { tipo: "diagnostico", comando: "node scripts/cargar.mjs --estado" }));
  if (t.enDisco > 0) {
    // LA RUTA PEGABLE va PRIMERO — y es aditiva, no un reemplazo.
    //
    // P4 sigue entero: los comandos por archivo, con `--institucion` y `--perfil` DERIVADOS de
    // la carpeta, siguen emitiéndose abajo, y ninguno puede caer en `generico` por omisión.
    // Lo que faltaba era que se pudieran USAR: esa línea mide más de 100 columnas y la terminal
    // del capitán mide ~56, así que al pegarla zsh corre DOS comandos —el primero truncado, el
    // segundo basura—. `ops/cargar.sh` resuelve institución y perfil por `cargar plan-item` (la
    // misma derivación, del mismo árbol) en una línea que sí entra. Va arriba porque es la que
    // se va a usar; la larga se queda como la forma explícita de lo mismo.
    const files = Array.isArray(docsEnDisco) ? docsEnDisco.filter((d) => d && d.ruta) : [];
    const cuantos = files.length || t.enDisco;
    const pegables = [
      "`sh ops/cargar.sh` — la lista de lo que entra hoy, y el motivo de lo que no",
      "`sh ops/cargar.sh <emisor> <mes>` — carga ESE mes (el emisor es el alias corto del plan)",
      `\`sh ops/cargar.sh todo\` — los ${cuantos} de la lista, uno por uno, cada uno con su veredicto`,
      "un PDF de imagen no entra por ahí: su línea es `sh ops/cargar.sh ocr <emisor> <mes>`",
    ];
    const largas = files.length
      ? ["la forma larga y explícita de lo mismo (NO entra en una terminal de ~56 columnas):",
        ...files.map((d) => comandoIngesta({ ruta: d.ruta, institucion: d.institucion, periodo: d.periodo }))]
      // Sin la lista de archivos (p.ej. el test del guard, que sólo pasa conteos): NO se emite el
      // comando a secas — se manda al detalle, que sí trae el comando por archivo ya armado.
      : ["ver cada archivo y su comando de ingesta ya armado (con --institucion y --perfil) en el detalle"];
    items.push(item("docs.en-disco", "atencion", `${t.enDisco} estado(s) en disco SIN cargar al ledger`, {
      tipo: "manual",
      comando: "sh ops/cargar.sh",
      pasos: [...pegables, ...largas],
    }));
  }
  if (t.ilegibles > 0) items.push(item("docs.imagen", "atencion", `${t.ilegibles} de imagen (OCR pendiente — hoy despriorizado a propósito)`));
  if (entero(enBandeja) && enBandeja > 0) items.push(item("docs.bandeja", "atencion", `${enBandeja} PDF(s) en la bandeja sin clasificar`, { tipo: "cura", comando: "node scripts/ordenar-estados.mjs" }));
  if (items.length === 0) items.push(item("docs.ok", "ok", `los ${t.exigibles} meses exigibles están cargados`));
  // SPEC-F2§C4 — el runbook PINNEADO del estado nuevo. El 19-ago (y todo mes nuevo) aterriza con
  // CERO decisiones: los 5 pasos ya están escritos y pasan por el riel de regresión de §B1, así
  // que si el formato del estado nuevo rompe la extracción, la regresión lo dice ANTES de que el
  // dato malo entre. Nivel `ok`: es una referencia siempre a mano, no una alarma.
  items.push(item("docs.runbook", "ok", "runbook del estado nuevo (p.ej. el 19-ago): 5 pasos, cero decisiones", {
    tipo: "manual",
    comando: "node scripts/cargar.mjs --estado",
    pasos: [
      "bajar el PDF del portal → depositarlo en `data/estados_cuenta/_bandeja/` (dónde está hoy: `sh ops/hogar-unidad.sh consultar data/estados_cuenta/_bandeja`)",
      "`node scripts/ordenar-estados.mjs` — la bandeja reparte cada PDF a su banco",
      "`node scripts/ingesta-pdf.mjs --dry-run …` → mirar el cuadre → correr la ingesta real",
      "`node scripts/regresion-estados.mjs --bendecir` — bendice SOLO lo nuevo (§B1)",
      "`node scripts/verificar.mjs saldos` → el mes nuevo en verde; congelar el anterior si quieres",
    ],
  }));
  return items;
}

function seccionVerificacion(resumenV) {
  const items = [];
  if (!resumenV || !entero(resumenV.total)) {
    items.push(item("verif.sin-datos", "sin-datos", "verificación de datos: sin datos — no puedo afirmar nada", { tipo: "diagnostico", comando: "node scripts/verificar.mjs listar" }));
    return items;
  }
  const nunca = (resumenV.faltantes || []).filter((f) => f.motivo === "nunca-verificado").length;
  if (nunca > 0) items.push(item("verif.nunca", "falta", `${nunca} campo(s) NUNCA verificados contra una fuente real — listar te da el comando exacto por campo`, { tipo: "diagnostico", comando: "node scripts/verificar.mjs listar" }));
  if (resumenV.declarados > 0) items.push(item("verif.declarados", "atencion", `${resumenV.declarados} campo(s) solo-declarados (dato tuyo, sin documento que lo respalde)`));
  if (resumenV.vencidos > 0) items.push(item("verif.caducas", "atencion", `${resumenV.vencidos} verificación(es) caducas (el dato era real, pero envejeció)`));
  if (items.length === 0 && resumenV.total > 0) items.push(item("verif.ok", "ok", `${resumenV.verificados}/${resumenV.total} campos verificados`));
  if (items.length === 0 && resumenV.total === 0) items.push(item("verif.vacio", "sin-datos", "no hay entidades con campos verificables"));
  // SPEC-F1§B3: el item `verif.no-cubrible-*` DESAPARECE — cuenta/gasto_fijo/evento ya entran
  // al registro (§B1/§B2), así que sus campos salen por verif.nunca/declarados/caducas/ok con
  // los mismos ids. Un aviso que ya no puede dispararse es ruido fósil: no se deja "por si acaso".
  return items;
}

function seccionLectores(matriz) {
  const items = [];
  if (!matriz || !entero(matriz.relevantes)) {
    items.push(item("lectores.sin-datos", "sin-datos", "lectores por emisor: sin datos — no puedo afirmar nada", { tipo: "diagnostico", comando: "node scripts/perfiles.mjs --estado" }));
    return items;
  }
  if (matriz.relevantes === 0) {
    items.push(item("lectores.vacio", "sin-datos", "ningún emisor con campos relevantes declarados"));
    return items;
  }
  // El orden importa: una regla SIN VALIDAR es más peligrosa que una que no existe —
  // puede estar leyendo el número equivocado sin que nadie se entere.
  if (matriz.sin_validar > 0) items.push(item("lectores.sin-validar", "atencion", `${matriz.sin_validar} regla(s) de lectura aprendidas pero SIN validar contra documentos nuevos`, { tipo: "cura", comando: "node scripts/perfiles.mjs --validar" }));
  if (matriz.sin_regla > 0) items.push(item("lectores.sin-regla", "falta", `${matriz.sin_regla} campo(s) de emisor sin regla de lectura (o calibra con sh ops/dev/senalar-ocr.sh)`, { tipo: "cura", comando: "node scripts/señalar.mjs" }));
  // ⊘ SIN ANCLA ES UN HUECO CON MOTIVO, y por eso NO comparte renglón con `sin-regla`. Los dos
  // son campos sin lector, pero piden cosas opuestas del capitán: `sin-regla` pide que vaya a
  // señalar, y ahí señalar FUNCIONA; `sin-ancla` ya se midió contra documentos reales y
  // señalar se va a rechazar. Mandarlo igual es la herramienta haciéndole perder el viaje, y
  // la segunda vez deja de creerle al checklist. Es `atencion`, no `falta`: no hay una cura
  // que él pueda correr — lo que hay es una decisión sobre el guard de anclabilidad.
  if (matriz.sin_ancla > 0) items.push(item("lectores.sin-ancla", "atencion", `${matriz.sin_ancla} campo(s) MEDIDOS sin ancla posible: el banco los imprime y ninguna ancla lo identifica`, { tipo: "diagnostico", comando: "node scripts/perfiles.mjs --estado" }));
  if (items.length === 0) items.push(item("lectores.ok", "ok", `lectores calibrados: ${matriz.calibradas}/${matriz.relevantes}`));
  return items;
}

function seccionPendientes(surfaced) {
  const items = [];
  if (!Array.isArray(surfaced)) {
    items.push(item("pend.sin-datos", "sin-datos", "pendientes: sin datos — no puedo afirmar nada", { tipo: "diagnostico", comando: "node scripts/pendientes.mjs list" }));
    return items;
  }
  const vencidos = surfaced.filter((p) => Number.isInteger(p.dias) && p.dias < 0).length;
  const proximos = surfaced.filter((p) => Number.isInteger(p.dias) && p.dias >= 0 && p.dias <= 7).length;
  const sinFecha = surfaced.filter((p) => p.dias == null).length;
  if (vencidos > 0) items.push(item("pend.vencidos", "falta", `${vencidos} pendiente(s) VENCIDOS`, { tipo: "diagnostico", comando: "node scripts/pendientes.mjs list" }));
  if (proximos > 0) items.push(item("pend.semana", "atencion", `${proximos} pendiente(s) vencen esta semana`));
  if (sinFecha > 0) items.push(item("pend.sin-fecha", "atencion", `${sinFecha} pendiente(s) sin fecha (no pueden vencer: tampoco pueden avisar)`));
  if (items.length === 0) items.push(item("pend.ok", "ok", surfaced.length === 0 ? "sin pendientes registrados" : `${surfaced.length} pendiente(s), ninguno urgente`));
  return items;
}

function seccionBoda(boda) {
  const items = [];
  if (!boda || !entero(boda.pendientes)) {
    items.push(item("boda.sin-datos", "sin-datos", "boda: sin datos — no puedo afirmar nada", { tipo: "diagnostico", comando: "node scripts/boda.mjs --estado" }));
    return items;
  }
  if (boda.pendientes === 0) { items.push(item("boda.ok", "ok", "boda: sin pagos pendientes")); return items; }
  if (entero(boda.vencidos) && boda.vencidos > 0) items.push(item("boda.vencidos", "atencion", `boda: ${boda.vencidos} pago(s) con fecha pasada (confirmados atrasados reales)`, { tipo: "manual", comando: "ops/actualizar-boda.sh", pasos: ["pagar / confirmar el pago", "marcarlo en el Sheet", "Archivo → Descargar → CSV", "correr `ops/actualizar-boda.sh`"] }));
  if (entero(boda.sinParsear) && boda.sinParsear > 0) items.push(item("boda.sin-parsear", "atencion", `boda: ${boda.sinParsear} pago(s) con fecha por DEFAULT, no por dato`, { tipo: "manual", pasos: ["escribir el plazo en OBSERVACIONES del Sheet (\"2 semanas antes\", \"el día\")", "re-exportar CSV", "correr `ops/actualizar-boda.sh`"] }));
  if (items.length === 0) items.push(item("boda.al-dia", "ok", `boda: ${boda.pendientes} pago(s) pendientes, todos con fecha por dato`));
  return items;
}

// Implements: SPEC-F1§A5 — la aserción de saldo rota no puede pasar un día callada.
// Insumo: null/malformado ⇒ sin-datos (guard ciego≠verde, extendido a esta sección SIN
// tocar el test del guard central). La bifurcación derivables/no-derivables existe PARA que
// el tipo `cura` sea honesto: prometer backfill a un no-derivable re-introduciría el bug de
// UX que SPEC-ux-arreglos mató (los no-derivables se curan re-ingiriendo en F2, no con backfill).
function seccionAserciones(aserc) {
  const items = [];
  if (!aserc || !entero(aserc.aserciones)) {
    items.push(item("aserciones.sin-datos", "sin-datos", "aserciones de saldo: sin datos — no puedo afirmar nada", { tipo: "diagnostico", comando: "node scripts/verificar.mjs saldos" }));
    return items;
  }
  if (entero(aserc.rotas) && aserc.rotas > 0) {
    items.push(item("aserciones.rotas", "falta", `${aserc.rotas} aserción(es) de saldo ROTAS — una edición, reingesta o bug rompió el pasado`, { tipo: "diagnostico", comando: "node scripts/verificar.mjs saldos" }));
  }
  if (entero(aserc.derivables) && aserc.derivables > 0) {
    // La convención NO se pre-elige acá. `derivables` sólo puede dispararse sobre estados
    // cuya última transacción trae `saldo_centavos`, y hoy el ÚNICO riel que lo puebla es
    // el de CSV/XLSX (`lib/ingesta.mjs`) — o sea, cuentas de cheques/débito, que son
    // justo las que necesitan `activo`. Sugerir `--convencion deuda` como cura ponía un
    // argumento cableado sobre el único subconjunto donde puede estar invertido, y una
    // aserción escrita con el signo al revés no tiene comando de deshacer (`migrate()` es
    // forward-only). Por eso es `manual` y no `cura`: una afordancia que invita a lo
    // prohibido es un bug, y el mecanismo ya sabe defenderse — `verificar saldos
    // --backfill` sin `--convencion` sale RECHAZADO [convencion-obligatoria].
    items.push(item("aserciones.derivables", "atencion", `${aserc.derivables} estado(s) sin aserción pero DERIVABLE(s) del saldo ya guardado`, {
      tipo: "manual",
      comando: "node scripts/verificar.mjs saldos",
      pasos: [
        "decidir la convención de esas cuentas: `deuda` (tarjeta — saldo positivo = lo que debes) o `activo` (débito — saldo positivo = tu dinero)",
        "correr `node scripts/verificar.mjs saldos --backfill --convencion <deuda|activo>` con la que corresponda",
        "si hay cuentas de las dos clases, una corrida por clase acotando con `--institucion`",
      ],
    }));
  }
  if (entero(aserc.noDerivables) && aserc.noDerivables > 0) {
    items.push(item("aserciones.no-derivables", "atencion", `${aserc.noDerivables} estado(s) sin aserción y NO derivable(s) — su última transacción no trae saldo`, { tipo: "manual", comando: "node scripts/verificar.mjs saldos", pasos: ["identificar el mes con el comando de detalle", "re-ingerir ese estado con un perfil que declare totales (F2)"] }));
  }
  if (items.length === 0) {
    items.push(item("aserciones.ok", "ok", aserc.aserciones > 0 ? `${aserc.aserciones} mes(es) con aserción, todas cuadran` : "sin aserciones de saldo aún (no hay estados que vigilar)"));
  }
  return items;
}

// Implements: SPEC-DP§P5 — canario de frescura de la calculadora HTML. Insumo: la salida de
// `evaluarFrescura` (lib/frescura-html.mjs), que el CLI computa leyendo SÓLO el meta.json y
// hasheando las libs del disco. null/estado ciego ⇒ ? (mismo guard central: insumo ausente
// JAMÁS ✓). `desactualizado` ⇒ ⚠ con cura de regeneración. `fresco` ⇒ ✓. El bug del
// 2026-08-11 (HTML viejo contra el motor) no puede volver a pasar callado.
function seccionFrescura(frescura) {
  const items = [];
  const regenerar = { tipo: "cura", comando: "node scripts/escenarios-prestamo.mjs --html" };
  if (!frescura || typeof frescura.estado !== "string") {
    items.push(item("frescura.sin-datos", "sin-datos", "frescura de la calculadora HTML: sin datos — no puedo afirmar nada", { tipo: "diagnostico", comando: "node scripts/escenarios-prestamo.mjs --html" }));
    return items;
  }
  switch (frescura.estado) {
    case "fresco":
      items.push(item("frescura.ok", "ok", "la calculadora HTML está al día con el modelo en disco"));
      break;
    case "desactualizado":
      items.push(item("frescura.desactualizada", "atencion", "calculadora HTML DESACTUALIZADA: una lib horneada cambió desde que se generó — regenera", regenerar));
      break;
    case "sin-meta":
      items.push(item("frescura.sin-meta", "sin-datos", "no hay meta de la calculadora HTML: nunca se generó (o se borró) — no puedo afirmar frescura", { tipo: "cura", comando: "node scripts/escenarios-prestamo.mjs --html" }));
      break;
    default: // meta-malformado | sin-libs | cualquier estado ciego
      items.push(item("frescura.sin-lectura", "sin-datos", `frescura de la calculadora HTML: no legible (${frescura.estado}) — ciego ≠ verde`, { tipo: "diagnostico", comando: "node scripts/escenarios-prestamo.mjs --html" }));
  }
  return items;
}

// SPEC-finanzas§documentos-2 (PR 3) — el REGISTRO de pólizas y contratos. Insumo: `{ledger,
// resumen}` de `leerDocumentosDeDisco` (los MISMOS conteos de `sh ops/documentos.sh`). Sin libro ⇒
// sin-datos (ciego ≠ verde). Lo que cuenta: bandeja sin ordenar, archivos en su carpeta sin
// registrar, documentos SIN LEER, y las pólizas vencidas, por vencer o sin vigencia leída. Una
// póliza sin vigencia leída NO es vigente: se dice que no se sabe.
const ORDENAR = { tipo: "cura", comando: "sh ops/documentos.sh ordenar" };
function seccionRegistroDocumentos(d) {
  const items = [];
  const r = d?.resumen;
  const claves = ["bandeja", "sinRegistrar", "registrados", "sinLeer", "sinArchivo", "polizasVencidas", "polizasPorVencer", "polizasSinVigencia"];
  if (!d || d.ledger !== true || !r || !claves.every((k) => entero(r[k]))) {
    items.push(item("documentos.sin-datos", "sin-datos", "registro de documentos: sin datos — no puedo afirmar nada", { tipo: "diagnostico", comando: "sh ops/documentos.sh" }));
    return items;
  }
  if (r.polizasVencidas > 0) items.push(item("documentos.polizas-vencidas", "falta", `${r.polizasVencidas} póliza(s) VENCIDA(S) sin un documento más nuevo`, {
    tipo: "manual",
    comando: "sh ops/documentos.sh vencidos",
    pasos: ["renovarla, o declarar que se canceló (`sh ops/seguro.sh alta`)", "tirar la póliza nueva en `data/documentos/_bandeja/` (dónde está hoy: `sh ops/hogar-unidad.sh consultar data/documentos/_bandeja`) y correr `sh ops/documentos.sh ordenar`"],
  }));
  if (r.polizasPorVencer > 0) items.push(item("documentos.polizas-por-vencer", "atencion", `${r.polizasPorVencer} póliza(s) vencen en los próximos 30 días`, { tipo: "diagnostico", comando: "sh ops/documentos.sh vencidos" }));
  if (r.polizasSinVigencia > 0) items.push(item("documentos.sin-vigencia", "atencion", `${r.polizasSinVigencia} póliza(s) sin vigencia leída: no sé si vencieron`, { tipo: "diagnostico", comando: "sh ops/documentos.sh vencidos" }));
  if (r.sinLeer > 0) items.push(item("documentos.sin-leer", "atencion", `${r.sinLeer} documento(s) registrado(s) SIN LEER: sus campos todavía no tienen la fuente del papel`, {
    tipo: "manual",
    comando: "sh ops/documentos.sh",
    pasos: ["el plan da el `#` de cada uno; leelo con `sh ops/documentos.sh leer <#>` (con `ocr` si es un escaneo)", "lo que el papel no traiga se cierra con `sh ops/verificar.sh` y fuente `poliza` o `contrato`"],
  }));
  if (r.bandeja > 0) items.push(item("documentos.bandeja", "atencion", `${r.bandeja} documento(s) en la bandeja sin ordenar`, ORDENAR));
  if (r.sinRegistrar > 0) items.push(item("documentos.sin-registrar", "atencion", `${r.sinRegistrar} documento(s) en su carpeta SIN registrar`, { tipo: "cura", comando: "sh ops/documentos.sh registrar" }));
  if (r.sinArchivo > 0) items.push(item("documentos.sin-archivo", "atencion", `${r.sinArchivo} documento(s) registrado(s) cuyo archivo ya no está en disco`, { tipo: "diagnostico", comando: "sh ops/documentos.sh" }));
  if (items.length === 0) items.push(item("documentos.ok", "ok", r.registrados > 0 ? `${r.registrados} documento(s) registrado(s), leídos y vigentes` : "sin documentos registrados (la bandeja es `data/documentos/_bandeja/`)"));
  return items;
}

/**
 * Arma el checklist completo. Cada insumo es la salida de la lib que ya sabe
 * responder; null/undefined = esa fuente no pudo derivarse (y se DICE).
 *
 * Las secciones `aserciones` (SPEC-F1§A5), `frescuraHtml` (SPEC-DP§P5) y `documentos`
 * (SPEC-finanzas§documentos-2) se incluyen SOLO si
 * el caller pasa su clave (aunque sea null): así el CLI las muestra siempre, pero el test del
 * guard central —que no las pasa— sigue viendo exactamente sus 5 secciones. Extiende, no toca.
 *
 * `docsEnDisco` (P4, opcional): lista {institucion, periodo, ruta} de los estados en disco sin
 * cargar. Si viene, el item docs.en-disco emite —después de la línea pegable de `ops/cargar.sh`—
 * un comando de ingesta EJECUTABLE por archivo, con --institucion/--perfil derivados de la
 * carpeta. Si no viene (sólo conteos), cae a un puntero al detalle — nunca al comando a secas
 * que caía en `generico`.
 */
export function armarChecklist(opts = {}) {
  const { hoy, cobertura, enBandeja, verificacion, lectores, pendientes, boda, docsEnDisco } = opts;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy))) return { ok: false, motivo: "hoy-invalido" };
  const secciones = [
    { nombre: "documentos", items: seccionDocumentos(cobertura, enBandeja, docsEnDisco) },
    { nombre: "datos verificados", items: seccionVerificacion(verificacion) },
    { nombre: "lectores", items: seccionLectores(lectores) },
    { nombre: "pendientes", items: seccionPendientes(pendientes) },
    { nombre: "boda", items: seccionBoda(boda) },
  ];
  if ("aserciones" in opts) secciones.push({ nombre: "aserciones", items: seccionAserciones(opts.aserciones) });
  if ("frescuraHtml" in opts) secciones.push({ nombre: "frescura calculadora", items: seccionFrescura(opts.frescuraHtml) });
  if ("documentos" in opts) secciones.push({ nombre: "documentos registrados", items: seccionRegistroDocumentos(opts.documentos) });
  const todos = secciones.flatMap((s) => s.items);
  const ids = todos.map((i) => i.id);
  if (new Set(ids).size !== ids.length) throw new Error("checklist: ids de item repetidos — las notas del HTML se cruzarían");
  const conteos = Object.fromEntries(NIVELES.map((n) => [n, todos.filter((i) => i.nivel === n).length]));
  return { ok: true, hoy, secciones, conteos, todoVerde: conteos.falta === 0 && conteos["sin-datos"] === 0 && conteos.atencion === 0 };
}

export const SIMBOLO_NIVEL = { ok: "✓", atencion: "⚠", falta: "✗", "sin-datos": "?" };

/**
 * Implements: SPEC-ux-arreglos§A3 — la línea `→` de la terminal, bifurcada por tipo.
 * El render vivía sin test dentro del CLI; se extrae a función PURA para poder testear
 * las tres formas exactas. El bug de UX que motiva la spec: prometer CURA donde solo hay
 * DIAGNÓSTICO — por eso los prefijos son distintos y el diagnóstico dice "correrlo no arregla nada".
 * Leak-safe: solo comandos y pasos redactados en la spec; ni un peso.
 * @param {{tipo:string, comando?:string, pasos?:string[]}|null} arreglo
 * @returns {string[]} líneas EXACTAS a imprimir (vacío si no hay arreglo)
 */
export function lineasDeArreglo(arreglo) {
  if (!arreglo) return [];
  if (arreglo.tipo === "cura") return [`      → corre: ${arreglo.comando}`];
  if (arreglo.tipo === "diagnostico") return [`      → para ver el detalle: ${arreglo.comando}  (correrlo no arregla nada)`];
  if (arreglo.tipo === "manual") {
    const lineas = ["      → a mano:"];
    arreglo.pasos.forEach((p, i) => lineas.push(`        ${i + 1}. ${p}`));
    if (arreglo.comando) lineas.push(`        detalle: ${arreglo.comando}`);
    return lineas;
  }
  return [];
}
