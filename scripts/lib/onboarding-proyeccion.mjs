// onboarding-proyeccion — agrupa el estado vigente (slots keyed) en instancias de entidad
// (SPEC-onboarding§proyeccion-derivada). El modelo sqlite es una MATERIALIZACIÓN reconstruible
// de `estadoVigente`: los ids de fila NO son estables, la clave es la ETIQUETA. Función PURA,
// sin red (pasa la auditoría de §privacy-onboarding§1b).
//
// Gramática (misma `slot = valor`, cero delimitadores nuevos): `entidad[<etiqueta>].<campo>`.
// LEAK-SAFE: agrupa/tipa valores para que el CLL los persista gitignored; no imprime nada.

import { parseAmountToCentavos } from "./ingesta.mjs";
import { entidadesDeGuia } from "./onboarding-guia.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { CAMPOS_INGRESO, CAMPOS_PRESTACION, mapeoDeCampos } from "./perfil-laboral.mjs";
import { CAMPOS_GASTO_FIJO, CAMPOS_EVENTO } from "./gasto-fijo.mjs";
import { CAMPOS_SEGURO } from "./seguros.mjs";
import { CAMPOS_META } from "./meta.mjs";

// Slots escalares del perfil (singular por hogar, sin etiqueta) → columnas de `perfil`.
export const PERFIL_SLOTS = {
  "perfil.dependientes": "dependientes",
  "caja_chica.monto": "caja_chica",
};

// Slots v1 RETIRADOS. Al proyectar se ignoran CON CONTEO (deprecados, esperado) — NO caen en
// no_mapeados (que es ALARMA). Incluye los 7 escalares `tarjeta.*` Y los 12 slots v1 con forma de
// entidad/lista/escalar que la guía v2 reemplazó (FC-030/Parte B): sin ellos, la guarda reportaba
// no_mapeados=12 en CADA proyección de una sesión v1 y exigía --force siempre, entrenando el bypass.
export const SLOTS_DEPRECADOS = new Set([
  // 7 escalares tarjeta.* v1
  "tarjeta.saldo", "tarjeta.limite", "tarjeta.tasa", "tarjeta.corte", "tarjeta.pago", "tarjeta.msi", "tarjeta.titular",
  // 12 slots v1 (lista/entidad/escalar) reemplazados por entidades keyed o retirados en v2
  "participante[]", "participante.laboral", "perfil.bancos[]", "prestamo[]", "estrategia.orden",
  "gasto.fijo[]", "presupuesto[]", "gasto.recuperable[]", "seguro[]", "perfil.prestaciones[]",
  "meta[]", "proyecto[]",
  // SPEC-PL§E1 — los 3 escalares del ingreso del hogar. Los reemplaza la entidad `ingreso`
  // (keyed por participante, tipada, con modalidad declarada). No se migran ni se borra su
  // DDL (`perfil.ingreso_fijo/variable/…` siguen en 0005, append-only): lo que se retira es
  // el SLOT. Dos lugares distintos afirmando "cuánto entra" es doble conteo en espera — la
  // misma trampa que SPEC-PL§C1 nombra para el aguinaldo horneado.
  // La entrevista DEJÓ de preguntarlos en el mismo commit (`onboarding/guia.json`): un slot
  // deprecado que la guía sigue preguntando se traga la respuesta del usuario. El cruce que
  // lo impide vive en onboarding-guarda.test.mjs, y el intake ya RECHAZA un transcript viejo
  // que los traiga (`deprecados` ⇒ ok:false), así que nada se pierde en silencio.
  "ingreso.fijo", "ingreso.variable", "ingreso.variable.cadencia",
]);

/**
 * Entidades que MAPEO proyecta y la guía NO pregunta, A PROPÓSITO (SPEC-PL§E1/§E3,
 * SPEC-finanzas§documentos-5): entran SÓLO por el carril auditado (`set-ingreso`/
 * `set-prestacion`/`set-seguro`), nunca por la entrevista.
 *
 * Por qué no se preguntan: sus campos portantes son VOCABULARIOS CERRADOS (`modalidad`,
 * `clase_flujo`, `tipo`, `base_neto`) y el intake no sabe validar vocabularios — su tipo
 * `seleccion` significa "elegí un participante". Preguntarlos ahí crearía un camino de
 * entrada que ESQUIVA los guards de vocabulario, y un guard con una puerta lateral no es un
 * guard. El día que el intake aprenda vocabularios cerrados, esta lista se vacía.
 *
 * SÓLO exime la dirección "MAPEO tiene de más" (orphan). La dirección crítica —un subcampo
 * que la guía DECLARA y MAPEO no proyectaría, que descartaría la respuesta del usuario en
 * silencio— sigue fallando cerrado para todas las entidades, sin excepción.
 */
export const ENTIDADES_FUERA_DE_GUIA = new Set(["ingreso", "prestacion", "seguro"]);

/**
 * CAMPOS sueltos exentos del mismo cruce, por el MISMO motivo y con el mismo alcance: la
 * entidad SÍ se pregunta en la entrevista, pero ESTE campo suyo no puede preguntarse ahí.
 *
 * `gasto_fijo.clase_flujo` es un vocabulario cerrado (`CLASES_GASTO`, gasto-fijo.mjs) y
 * `gasto_fijo.cuenta_destino` es una referencia FAIL-CLOSED contra las cuentas que existen.
 * El intake no sabe validar ninguna de las dos —su tipo `seleccion` significa "elegí un
 * participante"—, así que preguntarlas ahí abriría un camino de entrada que ESQUIVA los
 * guards, y un guard con puerta lateral no es un guard. Entran por `set-gasto-fijo` (o por
 * el formulario de §N1, que emite ese mismo comando).
 *
 * La granularidad es de CAMPO y no de entidad a propósito: `gasto_fijo.monto` SÍ se pregunta
 * en la entrevista, y eximir la entidad entera apagaría el cruce también para él.
 */
export const CAMPOS_FUERA_DE_GUIA = new Set([
  "gasto_fijo.clase_flujo", "gasto_fijo.cuenta_destino",
  // D-R3: el par anual lo juzga set-gasto-fijo sobre la fila resultante.
  "gasto_fijo.periodicidad", "gasto_fijo.mes_de_pago",
  "cuenta.de_gasto", // «piso b»: decisión explícita del capitán por set-cuenta.
  // SPEC-finanzas§CAT — el CAT y su supuesto NO se preguntan en la entrevista, y el motivo es
  // más fuerte que el de arriba: el CAT es la clase de cifra que nadie recuerda bien, y la
  // entrevista es la palabra de una persona (`declarado`). Una respuesta de memoria produciría
  // un porcentaje PLAUSIBLE, indistinguible de uno leído, sobre el único campo que existe para
  // comparar bancos entre sí. Por eso `declarado` tampoco está en sus fuentes
  // (`FUENTES_POR_CAMPO.tarjeta.cat`): entra leyéndolo del estado o del contrato, o no entra.
  // El supuesto lo acompaña por el mismo camino: preguntarlo suelto daría una acotación sin
  // cifra, que es una nota huérfana.
  "tarjeta.cat", "tarjeta.cat_supuesto",
  // D3 de SPEC-tablero§14 — el PAGO MÍNIMO tampoco se pregunta en la entrevista: cambia en cada
  // corte (caduca a los 35 días) y su única fuente es el estado de cuenta, así que una respuesta
  // de memoria sería el número de OTRO mes con cara del de hoy. Entra señalándolo en el estado
  // o tecleándolo con el estado en la mano (`ops/verificar.sh`), nunca por la palabra suelta.
  "tarjeta.pago_minimo",
  // SPEC-finanzas§estrategia-deuda (enmienda de marca concreta) — `prestamo.prioritaria` NO se
  // pregunta en la entrevista: no es un dato financiero sino una DECISIÓN del capitán (qué deuda
  // con personas va primero), y se marca a propósito desde el CLI (`set-prestamo --prioritaria`).
  // Preguntarlo en el intake abriría un camino que esquiva su vocabulario cerrado.
  "prestamo.prioritaria",
  // SPEC-finanzas§horizontes-H2 (migración 0039) — la CADENA de la meta no se pregunta en la
  // entrevista de onboarding: `depende_de` y `cuenta` son referencias FAIL-CLOSED contra lo que el
  // modelo ya tiene, `estado` y `orden` son forma que el intake no sabe validar. Entran por
  // `set-meta` (`sh ops/metas.sh`), la única puerta que las juzga.
  "meta.orden", "meta.depende_de", "meta.estado", "meta.cuenta",
  // D4 de SPEC-tablero§14 (migración 0040) — el DÍA DE PAGO de un préstamo o un gasto fijo no se
  // pregunta en la entrevista de onboarding: entra por `set-prestamo`/`set-gasto-fijo --dia-pago`
  // (la puerta que lo juzga 1..31) y, con `SPEC-finanzas§documentos`, leído del contrato. El
  // asesor sí lo pregunta (`prestamo-dia-pago`), y su respuesta sale por esa MISMA puerta.
  "prestamo.dia_pago", "gasto_fijo.dia_pago",
  // SPEC-finanzas§documentos-6 (migración 0042) — la MENSUALIDAD del contrato no se pregunta en la
  // entrevista: se lee del contrato (`documentos.mjs leer`) o se teclea por `set-prestamo
  // --pago-mensual` (el importe por STDIN con el valor `-`).
  "prestamo.pago_mensual",
]);

// Mapeo subcampo → {columna de salida, conversión}. Reconstruible: no toca ids.
const MAPEO = {
  participante: { laboral: ["laboral", "texto"] },
  tarjeta: {
    saldo: ["saldo_centavos", "monto"], limite: ["limite_centavos", "monto"], tasa: ["tasa", "texto"],
    corte: ["corte", "dia"], pago: ["pago", "dia"], msi: ["msi", "texto"], titular: ["titular", "texto"],
    institucion: ["institucion", "texto"],
    // SPEC-finanzas§CAT — el CAT y su SUPUESTO viajan JUNTOS por la proyección. Proyectar
    // uno sin el otro materializaría en el ledger un porcentaje sin su acotación, que es
    // justo lo que `catDeTarjeta` existe para negar.
    cat: ["cat", "texto"], cat_supuesto: ["cat_supuesto", "texto"],
    // D3 de SPEC-tablero§14 — el PAGO MÍNIMO, en centavos como el saldo (migración 0032).
    pago_minimo: ["pago_minimo_centavos", "monto"],
  },
  // `prioritaria` marca UNA deuda concreta para la excepción del orden de payoff
  // (SPEC-finanzas§estrategia-deuda, enmienda de marca concreta): NO se deduce del tipo.
  // Se guarda como 0/1 (booleano) en la columna, desde el vocabulario cerrado `si|no` del CLI.
  // `dia_pago` (D4 de SPEC-tablero§14, migración 0040): el día del mes en que vence la
  // mensualidad, 1..31 como `tarjeta.pago`. NULL = no declarado: el préstamo sigue «sin fecha».
  // `pago_mensual` (migración 0042, SPEC-finanzas§documentos-6): la mensualidad que el CONTRATO
  // imprime, en centavos. Sólo se CRUZA contra la derivada; nunca la reemplaza.
  prestamo: { monto: ["monto_centavos", "monto"], plazo: ["plazo", "texto"], tasa: ["tasa", "texto"], titular: ["titular", "texto"], institucion: ["institucion", "texto"], prioritaria: ["prioritaria", "booleano"], dia_pago: ["dia_pago", "dia"], pago_mensual: ["pago_mensual_centavos", "monto"] },
  // SPEC-finanzas§horizontes-H2 (migración 0039) — la tabla vive en meta.mjs, la MISMA que lee
  // `set-meta`: orden, dependencia, estado y cuenta entran por la proyección como todo lo demás.
  meta: mapeoDeCampos(CAMPOS_META),
  cuenta: { saldo: ["saldo_centavos", "monto"], institucion: ["institucion", "texto"], titular: ["titular", "texto"], de_gasto: ["de_gasto", "booleano"] },
  // SPEC-FINANZAS§2 (enmienda 2026-09-06) — `clase_flujo` decide si el dinero se CONSUME o
  // acumula en una `cuenta`, y `cuenta_destino` dice en cuál. La tabla vive en gasto-fijo.mjs
  // (una sola fuente para el MAPEO y la lista de banderas del CLI), igual que ingreso/prestacion.
  gasto_fijo: mapeoDeCampos(CAMPOS_GASTO_FIJO),
  evento: mapeoDeCampos(CAMPOS_EVENTO),
  // SPEC-PL§E1/§E2 — el lado del ingreso. Las tablas de campos viven en perfil-laboral.mjs
  // (una sola fuente para el MAPEO, la lista del CLI y el plan de `verificar`).
  ingreso: mapeoDeCampos(CAMPOS_INGRESO),
  prestacion: mapeoDeCampos(CAMPOS_PRESTACION),
  seguro: mapeoDeCampos(CAMPOS_SEGURO),
};

/** ¿La proyección conoce este campo keyed? Comparte la fuente autoritativa con `proyectarEntidades`. */
export function campoMapeado(entidad, campo) {
  return Object.hasOwn(MAPEO[entidad] || {}, campo);
}

// Cruce guia→MAPEO (FC-029/Parte A): todo subcampo que la guía DECLARA debe tener entrada en
// MAPEO, o FALLA CERRADO. Es la dirección crítica para la seguridad de datos: un subcampo
// declarado que MAPEO no proyectara se DESCARTARÍA EN SILENCIO (la respuesta del usuario se
// perdería). Se corre en cada proyección con guía; tolera que MAPEO tenga campos de más (una guía
// parcial es válida). La correspondencia EXACTA (y viceversa) se verifica aparte contra la guía
// real con `correspondenciaGuiaMapeo` (test), sin romper guías parciales.
function validarMapeoContraGuia(guia) {
  const ent = entidadesDeGuia(guia);
  const faltan = [];
  for (const [e, def] of Object.entries(ent)) {
    for (const c of Object.keys(def.subcampos)) {
      if (!MAPEO[e] || !MAPEO[e][c]) faltan.push(`${e}.${c}`);
    }
  }
  if (faltan.length) {
    throw new Error(`divergencia guia→MAPEO (fail-closed): subcampos declarados sin proyección (se descartarían): [${faltan.join(",")}]`);
  }
}

/**
 * Correspondencia BIDIRECCIONAL guía↔MAPEO (no lanza): para verificar contra la guía REAL que el
 * conjunto de `entidad.campo` declarado coincide EXACTAMENTE con MAPEO (dirección "y viceversa"
 * del GO). `soloMapeo` = campos que MAPEO proyecta pero la guía no pregunta (orphan).
 * @returns {{ok:boolean, soloGuia:string[], soloMapeo:string[]}}
 */
export function correspondenciaGuiaMapeo(guia) {
  const ent = entidadesDeGuia(guia);
  const guiaSet = new Set();
  for (const [e, def] of Object.entries(ent)) for (const c of Object.keys(def.subcampos)) guiaSet.add(`${e}.${c}`);
  const mapeoSet = new Set();
  for (const [e, campos] of Object.entries(MAPEO)) for (const c of Object.keys(campos)) mapeoSet.add(`${e}.${c}`);
  const soloGuia = [...guiaSet].filter((x) => !mapeoSet.has(x));
  const soloMapeo = [...mapeoSet].filter(
    (x) => !guiaSet.has(x) && !ENTIDADES_FUERA_DE_GUIA.has(x.split(".")[0]) && !CAMPOS_FUERA_DE_GUIA.has(x),
  );
  return { ok: soloGuia.length === 0 && soloMapeo.length === 0, soloGuia, soloMapeo };
}

// El nombre del CAMPO admite dígitos (`dia_pago_2`, el segundo día de una quincena); el de la
// ENTIDAD no, porque ninguna tabla los lleva y aflojarlo de más sería aflojar por si acaso. Es
// un cambio estrictamente permisivo: un campo con dígito que MAPEO no conozca sigue cayendo en
// `noMapeados` (ALARMA) por el chequeo de abajo — lo que cambia es que `dia_pago_2`, que SÍ está
// en MAPEO, deja de caer ahí y perderse.
const RE_SLOT_ENTIDAD = /^([a-z_]+)\[([^\]]+)\]\.([a-z0-9_]+)$/;

/** Parsea `entidad[etiqueta].campo` → `{entidad, etiqueta, campo}`, o null si no es keyed. */
export function parseSlotEntidad(slot) {
  const m = RE_SLOT_ENTIDAD.exec(String(slot).trim());
  if (!m) return null;
  return { entidad: m[1], etiqueta: m[2].trim(), campo: m[3] };
}

const intOrNull = (v) => (Number.isInteger(Number(v)) ? Number(v) : null);

// El VOCABULARIO CERRADO de la marca de prioridad, y SU conversión a la columna 0/1. Viven acá
// (junto al MAPEO y a `convertir`) para que el validador del CLI (`onboarding-mantenimiento.mjs`)
// y la proyección compartan UNA definición: dos listas del mismo hecho se separan.
// `si` ⇒ 1 (marcada), `no` ⇒ 0 (desmarcada), cualquier otra cosa ⇒ null (nunca entra, lo ataja el
// validador; null es fail-closed).
export const VOCAB_PRIORITARIA = new Set(["si", "no"]);
export function booleanoPrioritaria(v) {
  const s = String(v).trim();
  if (s === "si") return 1;
  if (s === "no") return 0;
  return null;
}
// `pct` admite decimales (un fondo de ahorro al 6.5% existe); `numero`/`dia` siguen enteros.
// Sin este tipo, `intOrNull("6.5")` devolvía null y el porcentaje entraba como AUSENTE — un
// dato declarado que desaparece callado, que es justo lo que esta capa existe para no hacer.
const numOrNull = (v) => (Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : null);
function convertir(valor, tipo) {
  if (tipo === "monto") return parseAmountToCentavos(valor);
  if (tipo === "dia" || tipo === "numero") return intOrNull(valor);
  if (tipo === "pct") return numOrNull(valor);
  if (tipo === "booleano") return booleanoPrioritaria(valor);
  return String(valor).trim(); // texto/fecha/seleccion
}

/**
 * La columna y el valor que la proyección materializaría para UN campo keyed, con la MISMA
 * conversión (`MAPEO` + `convertir`). Existe para quien SIMULA una escritura en memoria (el acto
 * `registro`): una conversión propia diría otra cosa que la que escribe. `null` si el campo no se
 * proyecta.
 */
export function convertirCampo(entidad, campo, valor) {
  const def = MAPEO[entidad]?.[campo];
  return def ? { columna: def[0], valor: convertir(valor, def[1]) } : null;
}

/**
 * Agrupa `vigente` (slot→valor) en instancias de entidad tipadas + perfil escalar. El tipado por
 * subcampo vive en `MAPEO` (espeja el schema DDL + los subcampos de la guía). Si se pasa `guia`,
 * cruza MAPEO↔guía y FALLA CERRADO ante divergencia. Separa `deprecados` (retirados, esperado) de
 * `noMapeados` (ALARMA: posible pérdida silenciosa).
 *
 * IDENTIDAD (recibo del 2026-09-21, "Terreno"/"terreno"): la etiqueta se agrupa por su clave
 * NORMALIZADA (`normalizarEtiqueta`), no por el string crudo — mayúsculas, espacios sobrantes y
 * composición Unicode NO crean entidades distintas. Varias etiquetas que normalizan a la MISMA
 * clave son UNA entidad, SALVO que dos de ellas declaren el MISMO campo con valores DISTINTOS:
 * ahí NO se fusiona (no se adivina cuál gana) y la colisión viaja NOMBRADA en `conflictos` para
 * que el capitán la resuelva. Un dato perdido en una fusión es peor que un duplicado.
 * @returns {{participantes,tarjetas,prestamos,metas,cuentas,gastosFijos,eventos,ingresos,prestaciones,seguros,perfil,deprecados,noMapeados,conflictos,deprecadosIgnorados}}
 */
export function proyectarEntidades(vigente, guia = null) {
  if (guia) validarMapeoContraGuia(guia); // cruce fail-closed (si se da la guía)
  // entidad → clave-normalizada → { raws: Map<etiqueta-cruda, {etiqueta, campos}>, porCampo: Map<col, Map<etiqueta-cruda, valor>> }
  const grupos = {};
  const conflictos = []; // {entidad, etiqueta (clave normalizada), campo, etiquetas} — LEAK-SAFE, sin valores
  const perfil = {};
  const deprecados = []; // slots RETIRADOS conocidos (esperado, benigno)
  const noMapeados = []; // slots que la proyección NO sabe mapear (ALARMA — posible pérdida)

  for (const [slot, valor] of Object.entries(vigente || {})) {
    if (SLOTS_DEPRECADOS.has(slot)) { deprecados.push(slot); continue; }
    if (PERFIL_SLOTS[slot] !== undefined) { perfil[PERFIL_SLOTS[slot]] = valor; continue; }
    const parsed = parseSlotEntidad(slot);
    if (!parsed || !MAPEO[parsed.entidad] || !MAPEO[parsed.entidad][parsed.campo]) { noMapeados.push(slot); continue; }
    const [col, tipo] = MAPEO[parsed.entidad][parsed.campo];
    const cv = convertir(valor, tipo);
    grupos[parsed.entidad] = grupos[parsed.entidad] || {};
    const clave = normalizarEtiqueta(parsed.etiqueta);
    const g = (grupos[parsed.entidad][clave] = grupos[parsed.entidad][clave] || { raws: new Map(), porCampo: new Map() });
    if (!g.raws.has(parsed.etiqueta)) g.raws.set(parsed.etiqueta, { etiqueta: parsed.etiqueta, campos: {} });
    g.raws.get(parsed.etiqueta).campos[col] = cv;
    if (!g.porCampo.has(col)) g.porCampo.set(col, new Map());
    g.porCampo.get(col).set(parsed.etiqueta, cv);
  }

  // Emite las instancias. Una sola etiqueta cruda → la entidad de siempre. Varias etiquetas que
  // normalizan a la misma clave: si sus campos son DISJUNTOS o coinciden en valor, se fusionan en
  // UNA (la etiqueta canónica es la primera cruda encontrada, para no renombrar lo que ya existe);
  // si dos etiquetas crudas declaran el MISMO campo con valores DISTINTOS, es una colisión y se
  // dejan SEPARADAS (nada se pierde) mientras la colisión se reporta por nombre.
  const lista = (entidad) => {
    const salida = [];
    for (const clave of Object.keys(grupos[entidad] || {})) {
      const g = grupos[entidad][clave];
      const raws = [...g.raws.values()];
      if (raws.length === 1) { salida.push({ etiqueta: raws[0].etiqueta, ...raws[0].campos }); continue; }
      const colsEnColision = [];
      for (const [col, porCruda] of g.porCampo) {
        const valores = new Set(porCruda.values());
        if (porCruda.size > 1 && valores.size > 1) colsEnColision.push({ campo: col, etiquetas: [...porCruda.keys()] });
      }
      if (colsEnColision.length === 0) {
        const fusionada = { etiqueta: raws[0].etiqueta };
        for (const r of raws) Object.assign(fusionada, r.campos);
        salida.push(fusionada);
      } else {
        for (const r of raws) salida.push({ etiqueta: r.etiqueta, ...r.campos });
        for (const c of colsEnColision) conflictos.push({ entidad, etiqueta: clave, campo: c.campo, etiquetas: c.etiquetas });
      }
    }
    return salida;
  };
  return {
    participantes: lista("participante"),
    tarjetas: lista("tarjeta"),
    prestamos: lista("prestamo"),
    metas: lista("meta"),
    cuentas: lista("cuenta"),
    gastosFijos: lista("gasto_fijo"),
    eventos: lista("evento"),
    ingresos: lista("ingreso"),
    prestaciones: lista("prestacion"),
    seguros: lista("seguro"),
    perfil,
    deprecados,
    noMapeados,
    conflictos,
    deprecadosIgnorados: deprecados.length, // compat: SOLO los deprecados conocidos (ya no mezcla)
  };
}

/** Suma de instancias de entidad (para la guarda de materialización). No cuenta `perfil`. */
export function totalEntidades(proy) {
  const p = proy || {};
  return (p.participantes || []).length + (p.tarjetas || []).length + (p.prestamos || []).length +
    (p.metas || []).length + (p.cuentas || []).length + (p.gastosFijos || []).length + (p.eventos || []).length +
    (p.ingresos || []).length + (p.prestaciones || []).length + (p.seguros || []).length;
}

// Umbral de caída drástica: una re-proyección que colapsa la mitad o más del modelo casi nunca es
// una edición (editar cambia campos, rara vez halva el conteo) — señala un store no-mapeable o
// equivocado. Por debajo del umbral se exige --force (confirmación explícita de un borrado masivo).
const UMBRAL_CAIDA = 0.5;

/**
 * GUARDA de materialización (FC-029/A, refinada FC-030/C). Fail-closed y PURA.
 *
 * `no_mapeados > 0` es ALARMA SIEMPRE (`alarma:true`, se reporta), pero solo BLOQUEA si además la
 * proyección ENCOGE (`nuevo < actual`). Criterio (FC-030/C): la guarda protege contra PERDER filas,
 * no contra "hay slots sin mapear" per se — una operación estrictamente ADITIVA (0→16) no puede
 * perder nada aunque haya slots sin mapear, así que procede (con alarma). Bloquear igual entrenaba
 * a bypassear con --force, que es cómo se anula una guarda. BLOQUEO solo cuando hay algo que perder:
 *   (a) modelo poblado + proyección vacía (borraría todo);
 *   (b) caída ≥ UMBRAL;
 *   (c) slots no-mapeados Y la proyección encoge (posible pérdida silenciosa).
 * `force` saltea el bloqueo (confirmación explícita de un borrado intencional).
 * @returns {{ok:boolean, motivo:(string|null), alarma:boolean}}
 */
export function evaluarMaterializacion({ actual, nuevo, noMapeados = 0, force = false, umbral = UMBRAL_CAIDA }) {
  const alarma = noMapeados > 0;
  if (force) return { ok: true, motivo: null, alarma };
  if (actual > 0 && nuevo === 0) return { ok: false, motivo: "proyeccion-vacia-borraria-modelo", alarma };
  if (actual > 0 && nuevo < actual && (actual - nuevo) / actual >= umbral) return { ok: false, motivo: "caida-drastica", alarma };
  if (noMapeados > 0 && nuevo < actual) return { ok: false, motivo: "slots-no-mapeados-con-perdida", alarma };
  return { ok: true, motivo: null, alarma };
}
