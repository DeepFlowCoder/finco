// El CATÁLOGO de la entrevista del asesor (`SPEC-finanzas§asesor-A8`). PURO y trackeable: no lee
// disco, no conoce el ledger, no conoce el protocolo MCP.
//
// POR QUÉ UN CATÁLOGO Y NO UN TEXTO ARMADO EN EL MOMENTO (D1, §asesor-A8.3). El sobre del asesor
// no admite texto libre (§frontera-R4). Lo que vuelve admisible el texto de una pregunta es que
// pertenece a un conjunto FINITO de cadenas escritas acá, la misma clase que los ids de categoría:
// `CATALOGO_TEXTOS` se arma de esta tabla UNA vez y la compuerta niega toda cadena de `texto` o
// `porque` que no sea miembro EXACTO. Una pregunta que concatene un nombre, una cifra o una
// etiqueta deja de ser miembro y no sale.
//
// LAS DOS CLASES DE PREGUNTA (D2, §asesor-A8.4). La clase la declara el `tipo`:
//   · DECISIÓN — si-no, opción cerrada, día, mes, fecha, porcentaje, entero no monetario: se
//     contestan en Claude Desktop;
//   · CIFRA — todo monto: el chat sólo recibe «la tengo» o «la busco», y el número se teclea en la
//     terminal del capitán al aplicar (`cifra_por_stdin`). Un test cruza cada puerta que escribe
//     dinero contra el tipo `cifra`: un monto declarado como `entero` sería una cifra por el chat.
//   · ACCIÓN — no se contesta hablando (atestiguar exige VER el valor; señalar exige el PDF;
//     clasificar exige ver las filas): la pregunta sólo NOMBRA el hueco y el comando que lo cierra.
//
// CADA PREGUNTA TIENE PUERTA. O una que EXISTE hoy (un subcomando de `onboarding-mantenimiento`
// con sus banderas, una clase de `set-declaracion`, un slot de `slot-set`, un guion de `ops/`), o
// una EXTENSIÓN DECLARADA en `EXTENSIONES` (§asesor-A8.9: la pregunta existe y su respuesta
// espera). Un test verifica cada puerta contra el código real; una pregunta sin puerta no entra.
//
// D4-D10 (§asesor-A8.10). D4 quedó (b) el 2026-10-07 (`§documentos-D`, D-A): los seguros son la
// entidad `seguro` y su bloque pregunta por la PÓLIZA, no por la prima (PR 6 de `§documentos-PR`,
// D-H (a)). Donde el catálogo necesitó otra forma se tomó la recomendación del diseño: un gasto grande a doce meses es una `meta` (D5 (a); E1 ya tiene su
// puerta, `set-meta`, desde el GO del 2026-10-08 a §horizontes-H2); el colchón
// (D6), la cobertura por cuenta (D7), el reparto con la pareja (D8), Afore/PPR (D9) y el riesgo
// (D10) NO se preguntan: no tienen dónde vivir hoy.
//
// SEUDÓNIMOS (§asesor-A1): las deudas (`tarjeta B`, `préstamo 1`) y, desde D-H (a), los seguros
// (`seguro 1`). Un hueco de un
// gasto fijo, una cuenta o un ingreso no se puede preguntar «sobre cuál» sin nombrarlo, así que
// esas clases van como ACCIÓN (se cuentan y se manda a la terminal) y no como pregunta con sujeto.

import { CAMPOS, ENTIDADES_VERIFICABLES } from "../verificacion.mjs";
import { TIPOS_SEGURO } from "../seguros.mjs";

/** Bloques de la entrevista, en el orden en que se desempatan. Vocabulario CERRADO. */
export const BLOQUES = Object.freeze(["ingreso", "verificar", "deuda", "plan", "gastos", "hogar", "seguros"]);

/** Una llamada a `siguiente-pregunta` = un bloque de a lo más este número de preguntas (D3). */
export const MAX_POR_BLOQUE = 12;

export const TIPOS_DE_DECISION = Object.freeze(["si-no", "opcion", "dia", "mes", "fecha", "porcentaje", "entero"]);
export const TIPOS_DE_RESPUESTA = Object.freeze([...TIPOS_DE_DECISION, "cifra", "accion"]);

/** Lo ÚNICO que el chat contesta a una pregunta de cifra (D2). */
export const RESPUESTAS_DE_CIFRA = Object.freeze(["la-tengo", "la-busco"]);

/**
 * «No tenemos»: la respuesta que SÓLO admiten las preguntas de seguros. Desde D-E (a)
 * (`SPEC-finanzas§documentos-6`, PR 6) SÍ escribe: es la AUSENCIA declarada del tipo
 * (`set-seguro --estado no-contratado`, fuente declarado, caduca al año) y la fila nueva es la que
 * calla la pregunta. Reemplaza a la opción A del 2026-10-07 (aplicarla sin puerta), que existía
 * porque «no tenemos» no tenía casa. Ninguna otra pregunta la acepta.
 */
export const NO_TENEMOS = "no-tenemos";
/**
 * «La subo»: la otra opción de un seguro sin póliza. No hay nada que proponer —la póliza la sube
 * el capitán en su terminal (`sh ops/documentos.sh ordenar`)—: se acusa sin propuesta y la pregunta
 * sigue abierta hasta que el seguro exista.
 */
export const LA_SUBO = "la-subo";
const SI_NO = Object.freeze(["si", "no"]);

/**
 * Clases de hueco (las del inventario del diseño, §3.2), para los conteos del sobre y del censo.
 *   campos        A · un campo del modelo sin verificar o sin valor
 *   pagos         C · lo que le falta al plan de pagos (deuda marcada, declaraciones por defecto)
 *   presupuesto   D · ingreso del hogar y clase de los gastos fijos
 *   categorizacion E · movimientos sin categoría
 *   estructura    F · retiros sin motivo cerrado
 *   metas         H · gastos planeados con monto y fecha
 *   hogar         I · escalares del perfil del hogar
 *   documentos    las pólizas: tipo sin seguro declarado, seguro sin póliza, póliza por vencer
 */
export const CLASES_DE_HUECO = Object.freeze([
  "campos", "pagos", "presupuesto", "categorizacion", "estructura", "metas", "hogar", "documentos",
]);

/**
 * Extensiones del modelo que el catálogo sólo DECLARA (§asesor-A8.9): la pregunta existe, la
 * respuesta espera a que su puerta se construya con su propio GO. Los ids son los del diseño.
 */
// E1 (`set-meta`) SALIÓ de esta lista el 2026-10-08: se construyó (§horizontes-H2) y su pregunta ganó
// la puerta real. Una propuesta vieja que esperaba E1 vuelve a caducar como cualquier otra.
// E6 (`dia_pago`, D4 de SPEC-tablero§14, migración 0040) salió igual: `set-prestamo --dia-pago`.
export const EXTENSIONES = Object.freeze({
  E9: Object.freeze({ que: "motivo de retirar como vocabulario cerrado", spec: "SPEC-finanzas§asesor-A8.9" }),
});

// ── Puertas ────────────────────────────────────────────────────────────────────────────────
// Forma CERRADA: el test las resuelve contra el código real (`cuestionario.test.mjs`).
const mantenimiento = (sub, ...banderas) => Object.freeze({ tipo: "mantenimiento", sub, banderas: Object.freeze(banderas) });
// Una puerta de mantenimiento cuyo campo NO tiene bandera y llega por STDIN (el objetivo de una meta,
// D3 de §horizontes-H2): la propuesta lo manda por la tubería, jamás como argumento.
const mantenimientoPorStdin = (sub, campo) => Object.freeze({ tipo: "mantenimiento", sub, banderas: Object.freeze([]), stdin: campo });
const declaracion = (clase) => Object.freeze({ tipo: "declaracion", clase });
const slot = (s) => Object.freeze({ tipo: "slot", slot: s });
const guion = (ruta, sub = null) => Object.freeze({ tipo: "guion", guion: ruta, sub });
const extension = (id) => Object.freeze({ tipo: "extension", id });

/** Impacto en el plan (§3.1 del diseño): 1 = lo que más compuertas abre. */
const IMPACTO = Object.freeze({
  ingreso: 1, verificados: 3, deudaMarcada: 4, declaraciones: 5, gastosFijos: 6, categorizacion: 7,
  metas: 8, pendientes: 9, perfil: 10,
});

/**
 * Los tipos de seguro que la entrevista PREGUNTA por su ausencia (`SPEC-finanzas§documentos-6`). Son
 * los de `TIPOS_SEGURO` menos `otro`: «no veo póliza de otro» no es una pregunta. El id es el MISMO
 * vocabulario de la entidad (`seguro.tipo`), así la propuesta escribe el tipo tal cual.
 */
export const TIPOS_DE_SEGURO_PREGUNTADOS = Object.freeze(["vida", "gmm", "auto", "hogar"]);
const NOMBRE_DE_TIPO = Object.freeze({
  vida: "de vida", gmm: "de gastos médicos mayores", auto: "de auto", hogar: "de casa",
});
for (const t of TIPOS_DE_SEGURO_PREGUNTADOS) if (!TIPOS_SEGURO.has(t)) throw new Error(`tipo-de-seguro-fuera-de-la-entidad:${t}`);

/** El atajo que REGISTRA una póliza (bandeja → carpeta → registro; da de alta el seguro en el acto). */
const SUBIR_POLIZA = guion("ops/documentos.sh", "ordenar");

/**
 * El bloque `seguros` (`SPEC-finanzas§documentos-6`, D-E (a) y D-H (a); PR 6 de `§documentos-PR`).
 * La cifra la trae el PAPEL: ninguna pregunta pide la prima por el chat. Tres formas:
 *   · por TIPO sin ninguna fila — «¿no la tienen, o falta subirla?»: `no-tenemos` es una propuesta
 *     `set-seguro --estado no-contratado` (declarado, caduca al año) y `la-subo` sólo nombra el atajo;
 *   · por seguro CONTRATADO sin documento registrado — acción: subir la póliza;
 *   · por seguro por vencer o vencido — acción: subir la nueva (el mes viaja aparte, en `vence_mes`).
 */
function seguros() {
  return [
    ...TIPOS_DE_SEGURO_PREGUNTADOS.map((tipo) => ({
      id: `seguro-${tipo}-sin-dato`, bloque: "seguros", clase: "documentos", impacto: IMPACTO.pendientes, tipo: "opcion",
      entidad: "seguro", campo: "estado", etiqueta_sugerida: `seguro-${tipo}`, opciones: Object.freeze([NO_TENEMOS, LA_SUBO]),
      // Lo que `no-tenemos` escribe: la AUSENCIA declarada del tipo (D-E (a)). El tipo lo fija la pregunta.
      no_tenemos: Object.freeze({ estado: "no-contratado" }),
      fijos: Object.freeze({ tipo }),
      texto: `No veo póliza ${NOMBRE_DE_TIPO[tipo]} en tus documentos. ¿No la tienen, o falta subirla? Si falta, súbela en tu terminal con «sh ops/documentos.sh ordenar» y el sistema lee la prima y la vigencia del papel.`,
      porque: "Un siniestro sin seguro vuelve a la tarjeta, y una prima que nadie registró es un gasto necesario que el plan no ve: «no tenemos» también es un dato.",
      puertas: [mantenimiento("set-seguro", "estado", "tipo"), SUBIR_POLIZA],
    })),
    {
      id: "seguro-sin-poliza", bloque: "seguros", clase: "documentos", impacto: IMPACTO.pendientes, tipo: "accion",
      entidad: "seguro", campo: null,
      texto: "La póliza de este seguro no está en tus documentos. Súbela en tu terminal con «sh ops/documentos.sh ordenar» y el sistema lee la prima y la vigencia del papel.",
      porque: "Sin la póliza, la prima y la vigencia son de memoria: el calendario y el plan cuentan con un seguro que nada respalda.",
      puertas: [SUBIR_POLIZA],
    },
    {
      id: "seguro-renovacion", bloque: "seguros", clase: "documentos", impacto: IMPACTO.pendientes, tipo: "accion",
      entidad: "seguro", campo: "vigencia_hasta",
      texto: "La póliza de este seguro vence pronto o ya venció (el mes va aparte). Si la renovaste, sube la nueva en tu terminal con «sh ops/documentos.sh ordenar» y el sistema lee la vigencia nueva.",
      porque: "Una póliza vencida no cubre: si se renovó, la prima y la vigencia nuevas cambian el calendario de pagos.",
      puertas: [SUBIR_POLIZA],
    },
  ];
}

const DEFINICION = [
  // ── ingreso · lo que gobierna la capacidad de abono ──────────────────────────────────────
  {
    id: "ingreso-por-registrar", bloque: "ingreso", clase: "presupuesto", impacto: IMPACTO.ingreso, tipo: "accion",
    entidad: "ingreso", campo: null,
    texto: "Falta registrar el ingreso de alguien del hogar. Se registra en tu terminal con «sh ops/perfil.sh ingreso»; los montos se teclean ahí, no acá.",
    porque: "Sin el ingreso completo del hogar la capacidad de abono sale vacía, y todo el plan de salida de deudas queda sin número.",
    puertas: [guion("ops/perfil.sh", "ingreso")],
  },
  // ── verificar · lo que se confirma mirando el valor o el estado de cuenta ────────────────
  {
    id: "confirmar-en-terminal", bloque: "verificar", clase: "campos", impacto: IMPACTO.verificados, tipo: "accion",
    entidad: null, campo: null,
    texto: "Este dato se confirma en tu terminal, mirándolo o leyéndolo del estado de cuenta: «node scripts/verificar.mjs listar --plan» da su número y «sh ops/verificar.sh <n>» lo cierra.",
    porque: "Confirmar un valor exige verlo, y el valor no viaja por el chat: un dato sin confirmar deja al tablero y al orden de pago sin respaldo.",
    puertas: [guion("ops/verificar.sh")],
  },
  // ── deuda · los huecos de deuda que se contestan hablando ────────────────────────────────
  {
    id: "prestamo-monto", bloque: "deuda", clase: "campos", impacto: IMPACTO.verificados, tipo: "cifra",
    entidad: "prestamo", campo: "monto",
    texto: "Este préstamo no tiene registrado cuánto se debe hoy. ¿Lo tienes a mano? La cifra no se escribe acá: se teclea en tu terminal al aplicar.",
    porque: "El saldo del préstamo decide su lugar en el orden de pago y cuándo queda saldado.",
    puertas: [mantenimiento("set-prestamo", "monto")],
  },
  {
    id: "tarjeta-limite", bloque: "deuda", clase: "campos", impacto: IMPACTO.verificados, tipo: "cifra",
    entidad: "tarjeta", campo: "limite",
    texto: "Esta tarjeta no tiene registrada su línea de crédito. ¿La tienes a mano? La cifra no se escribe acá: se teclea en tu terminal al aplicar.",
    porque: "Sin la línea no se calcula qué tan usada está la tarjeta, y la utilización es uno de los órdenes de pago.",
    puertas: [mantenimiento("set-tarjeta", "limite")],
  },
  {
    id: "prestamo-plazo", bloque: "deuda", clase: "campos", impacto: IMPACTO.deudaMarcada, tipo: "entero",
    entidad: "prestamo", campo: "plazo",
    texto: "¿Cuántos meses le quedan a este préstamo?",
    porque: "El plazo restante da la mensualidad y la fecha en que se salda; si se consumió, el calendario deja de contar con ese préstamo.",
    puertas: [mantenimiento("set-prestamo", "plazo")],
  },
  {
    id: "prestamo-tasa", bloque: "deuda", clase: "campos", impacto: IMPACTO.deudaMarcada, tipo: "porcentaje",
    entidad: "prestamo", campo: "tasa",
    // La puerta (`VALIDADORES_POR_ENTIDAD.prestamo.tasa`) acepta el CERO explícito desde la decisión
    // del capitán 2026-10-08: un préstamo sin intereses se contesta con cero, y no es «sin tasa».
    texto: "¿Qué tasa de interés anual tiene este préstamo?",
    porque: "La tasa decide el orden de pago por avalancha: una deuda sin tasa no se puede comparar contra las demás.",
    puertas: [mantenimiento("set-prestamo", "tasa")],
  },
  {
    id: "prestamo-prioritaria", bloque: "deuda", clase: "pagos", impacto: IMPACTO.deudaMarcada, tipo: "si-no",
    entidad: "prestamo", campo: "prioritaria", opciones: SI_NO,
    texto: "Hay más de una deuda marcada como prioritaria y el orden de pago no elige entre ellas. ¿Ésta es la prioritaria de verdad?",
    porque: "La deuda prioritaria va primero en el orden de pago; con dos marcadas el orden se niega en vez de adivinar.",
    puertas: [mantenimiento("set-prestamo", "prioritaria")],
  },
  {
    id: "prestamo-dia-pago", bloque: "deuda", clase: "pagos", impacto: IMPACTO.gastosFijos, tipo: "dia",
    entidad: "prestamo", campo: "dia_pago",
    texto: "¿Qué día del mes pagas este préstamo?",
    porque: "Sin el día de pago el préstamo no aparece en el calendario de cortes, y ningún veredicto de ese mes sale completo.",
    // E6 → `set-prestamo --dia-pago` (D4, migración 0040): la MISMA puerta que la terminal.
    puertas: [mantenimiento("set-prestamo", "dia-pago")],
  },
  // ── plan · las declaraciones del modo ahorro que hoy rigen por defecto ───────────────────
  {
    id: "nivel-de-ajuste", bloque: "plan", clase: "pagos", impacto: IMPACTO.declaraciones, tipo: "opcion",
    entidad: null, campo: null, opciones: Object.freeze(["conservador", "moderado", "agresivo"]),
    texto: "¿Qué tan fuerte quieres el ajuste del gasto libre: conservar todo lo que gastas hoy (conservador), una parte (moderado) o lo mínimo (agresivo)?",
    porque: "El nivel de ajuste mueve cuánto queda para abonar cada mes y, con eso, la fecha en que sales de deudas. Hoy rige el moderado por defecto.",
    puertas: [declaracion("nivel-de-ajuste")],
  },
  {
    id: "pct-mixto-necesario", bloque: "plan", clase: "pagos", impacto: IMPACTO.declaraciones, tipo: "porcentaje",
    entidad: null, campo: null,
    texto: "De lo que es mixto (hogar, compras, transporte), ¿qué porcentaje consideras necesario? Hoy el plan usa la mitad por defecto.",
    porque: "Lo necesario no se recorta: este porcentaje decide cuánto de lo mixto entra al tope del gasto libre.",
    puertas: [declaracion("pct-mixto-necesario")],
  },
  {
    id: "pct-sincat-necesario", bloque: "plan", clase: "pagos", impacto: IMPACTO.declaraciones, tipo: "porcentaje",
    entidad: null, campo: null,
    texto: "De lo que todavía no tiene categoría, ¿qué porcentaje consideras necesario? Hoy el plan usa la mitad por defecto.",
    porque: "Mientras haya movimientos sin categoría, este porcentaje decide cuánto de ellos se trata como gasto libre.",
    puertas: [declaracion("pct-sincat-necesario")],
  },
  // ── gastos · lo que se declara o clasifica en la terminal ────────────────────────────────
  {
    id: "gasto-fijo-clase", bloque: "gastos", clase: "presupuesto", impacto: IMPACTO.gastosFijos, tipo: "accion",
    entidad: "gasto_fijo", campo: "clase_flujo",
    texto: "Hay un gasto fijo que no dice si el dinero se consume o sale a una cuenta tuya (ahorro, retiro). Se declara en tu terminal con «sh ops/gasto.sh fijo».",
    porque: "Un ahorro registrado como gasto se evapora del plan: sale de la caja del mes y no llega a ninguna cuenta.",
    puertas: [guion("ops/gasto.sh", "fijo")],
  },
  {
    id: "categorias-residuo", bloque: "gastos", clase: "categorizacion", impacto: IMPACTO.categorizacion, tipo: "accion",
    entidad: null, campo: null,
    texto: "Hay movimientos sin categoría. Se clasifican en tu terminal con «sh ops/categorias.sh grupos»: ahí se ven las filas, acá no.",
    porque: "Lo que no tiene categoría no se sabe si es necesario o libre, y eso mueve el tope del gasto y la capacidad de abono.",
    puertas: [guion("ops/categorias.sh", "grupos")],
  },
  // E1 → `set-meta` (§horizontes-H2, GO 2026-10-08). Dos preguntas sobre UNA meta, como el par de
  // cada seguro: el monto es CIFRA (el chat dice «la tengo»/«la busco» y se teclea al aplicar, por
  // STDIN) y el mes es DECISIÓN. La meta nace sin descripción —es texto libre y no cruza el sobre—:
  // su nombre es la etiqueta sugerida. El id de la primera es el de la pregunta de antes, a
  // propósito: la propuesta vieja que esperaba E1 se reconoce y vuelve a caducar (§asesor-A8.5).
  {
    id: "gasto-grande-12-meses", bloque: "gastos", clase: "metas", impacto: IMPACTO.metas, tipo: "cifra",
    entidad: "meta", campo: "target", etiqueta_sugerida: "gasto-grande",
    texto: "¿Viene algún gasto grande en los próximos doce meses (un viaje, una mudanza, un auto, un hijo)? Si viene, su monto se guarda como el objetivo de la meta «gasto-grande». La cifra no se escribe acá: se teclea en tu terminal al aplicar.",
    porque: "Un gasto grande con fecha compite con el abono a deuda: sin nombrarlo, el plan lo descubre cuando ya llegó.",
    puertas: [mantenimientoPorStdin("set-meta", "target")],
  },
  {
    id: "gasto-grande-mes", bloque: "gastos", clase: "metas", impacto: IMPACTO.metas, tipo: "mes",
    entidad: "meta", campo: "deadline", etiqueta_sugerida: "gasto-grande",
    texto: "¿En qué mes llega ese gasto grande? Se guarda como el plazo de la meta «gasto-grande».",
    porque: "Sin el mes no se sabe cuánto hay que apartar cada mes, ni si choca con el abono a deuda.",
    puertas: [mantenimiento("set-meta", "deadline")],
  },
  // ── hogar · escalares del perfil y estructura ────────────────────────────────────────────
  {
    id: "dependientes", bloque: "hogar", clase: "hogar", impacto: IMPACTO.perfil, tipo: "entero",
    entidad: null, campo: null,
    texto: "¿Cuántas personas dependen económicamente del hogar?",
    porque: "Los dependientes son parte de lo necesario del mes, y el perfil del hogar todavía no lo dice.",
    puertas: [slot("perfil.dependientes")],
  },
  {
    id: "caja-chica", bloque: "hogar", clase: "hogar", impacto: IMPACTO.perfil, tipo: "cifra",
    entidad: null, campo: null,
    texto: "¿Cuánto efectivo al mes quieres dejar fuera del control, como caja chica? La cifra no se escribe acá: se teclea en tu terminal al aplicar.",
    porque: "La caja chica es una exención declarada: sin ella, ese efectivo se lee como un hueco del gasto.",
    puertas: [slot("caja_chica.monto")],
  },
  {
    id: "retiro-motivo", bloque: "hogar", clase: "estructura", impacto: IMPACTO.pendientes, tipo: "opcion",
    entidad: null, campo: "motivo", opciones: Object.freeze(["cancelada", "prueba", "otra"]),
    texto: "Hay una deuda dada de baja sin motivo declarado. ¿Por qué se retiró: se canceló, era una prueba, u otra razón? El motivo cerrado todavía no tiene dónde guardarse: la respuesta espera esa extensión.",
    porque: "Retirar una deuda la saca de lo que se exige verificar: sin el motivo, un tablero en verde no dice si llegó ahí verificando o retirando.",
    puertas: [extension("E9")],
  },
  // ── seguros · la póliza, no la prima (D-E (a), D-H (a)) ──────────────────────────────────
  ...seguros(),
];

function congelar(p) {
  const tipo = p.tipo;
  const opciones = tipo === "cifra" ? RESPUESTAS_DE_CIFRA : (p.opciones ?? null);
  return Object.freeze({
    id: p.id, bloque: p.bloque, clase: p.clase, impacto: p.impacto, tipo,
    opciones, entidad: p.entidad ?? null, campo: p.campo ?? null,
    etiqueta_sugerida: p.etiqueta_sugerida ?? null,
    admite_no_tenemos: (opciones ?? []).includes(NO_TENEMOS),
    no_tenemos: p.no_tenemos ?? null,
    fijos: p.fijos ?? null,
    cifra_por_stdin: tipo === "cifra",
    texto: p.texto, porque: p.porque,
    puertas: Object.freeze([...(p.puertas ?? [])]),
  });
}

/** El catálogo, en orden de impacto declarado dentro de cada bloque. */
export const CUESTIONARIO = Object.freeze(DEFINICION.map(congelar));

/** Los ids que una respuesta puede nombrar (las de ACCIÓN no se contestan hablando). */
export const PREGUNTAS_DEL_CATALOGO = Object.freeze(CUESTIONARIO.filter((p) => p.tipo !== "accion").map((p) => p.id));

/** Pregunta por id, o null. */
export function preguntaPorId(id) {
  return CUESTIONARIO.find((p) => p.id === id) ?? null;
}

/** EL vocabulario cerrado del texto (D1): las únicas cadenas que pueden ir bajo `texto`/`porque`. */
export const CATALOGO_TEXTOS = Object.freeze(new Set(CUESTIONARIO.flatMap((p) => [p.texto, p.porque])));

/**
 * El vocabulario CERRADO de valores cortos del catálogo (ids, bloques, tipos, opciones, clases, y
 * los nombres de entidad y de campo que una instancia puede nombrar): la compuerta los admite como
 * admite los veredictos. No incluye el texto de las preguntas: ése va SÓLO bajo `texto`/`porque`.
 */
export const VOCABULARIO_DEL_CATALOGO = Object.freeze(new Set([
  ...CUESTIONARIO.map((p) => p.id),
  ...BLOQUES, ...TIPOS_DE_RESPUESTA, ...CLASES_DE_HUECO, ...RESPUESTAS_DE_CIFRA, NO_TENEMOS, LA_SUBO, ...SI_NO,
  ...CUESTIONARIO.flatMap((p) => p.opciones ?? []),
  ...ENTIDADES_VERIFICABLES, ...Object.values(CAMPOS).flatMap((c) => Object.keys(c)),
  ...CUESTIONARIO.flatMap((p) => [p.entidad, p.campo]).filter(Boolean),
]));
