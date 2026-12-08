// categorizar — núcleo puro de categorización (SPEC-finanzas§categorización).
//
// Asigna una categoría de `taxonomy.json` a cada transacción por match de keyword
// (substring case-insensitive; primer match por orden gana). FAIL-CLOSED: si nada
// matchea, la transacción queda `sin-categoria` — NUNCA se adivina una categoría.
// La cobertura% surfacea el hueco (el gate es piso; el titular refina la taxonomía).
//
// LEAK-SAFE: el resultado carga categoría + conteos + cobertura%, NUNCA el monto ni
// (en la salida del CLI) la descripción. La cobertura% es una métrica, no un valor.
//
// UN MATCH PUEDE GANAR Y NO ALCANZAR. Hay reglas cuyo token nombra DOS cosas del mundo (en
// español, `retiro` es el de cajero y el del plan personal de retiro): ahí el match se FRENA
// con motivo en vez de nombrar la categoría — ver `ambiguedad-categoria.mjs`, que declara
// cuáles son y por qué. El resultado sigue siendo fail-closed, pero el motivo viaja NOMBRADO:
// "ninguna regla la reconoció" y "una regla la reconoció y no alcanza" son estados distintos,
// y confundirlos es el error de siempre.
//
// ESTE MÓDULO ES SÓLO LA MITAD DE TEXTO. Las reglas LOCALES del capitán
// (`categorizacion-local.mjs`), el PAR de traspasos y la LIGADURA MSI (`emparejar.mjs`) y los
// overrides por `linea_hash` (`reclasificacion.mjs`) los compone `categorizacion-ledger.mjs`, que
// es lo que corren los CLIs. Acá no entra un monto: sólo la descripción y el LADO.

import { juzgarMatch } from "./ambiguedad-categoria.mjs";

// "mecanica" = dinero que NO entra ni sale del hogar. Nació con el diferimiento MSI de Amex (un
// asiento CONTABLE: sacar la compra del saldo del mes) y desde la v4 incluye los traspasos entre
// cuentas propias y los pagos a deuda: contarlos como gasto infla el gasto, y contar sus
// contrapartes como ingreso infla el ingreso. No es una categoría más; es una clase que los
// agregados deben EXCLUIR (`reconciliar.mjs` la reconoce por el prefijo del id).
const TIPOS = new Set(["ingreso", "gasto", "mecanica"]);

// EL LADO DE UNA FILA no es un monto: es el SIGNO (`monto_centavos < 0` = cargo, `> 0` = abono, en
// las DOS convenciones — `deltaSaldo`). Es lo único del dinero que este módulo ve, y lo ve porque
// el texto solo no sabe si el dinero entra o sale: la regla `spei` de `ingreso.transferencia`
// ganaba sobre TODO SPEI de SALIDA, y 74 cargos del ledger real salían como ingreso (medido
// 2026-10-05, recibo 0236). Una categoría declara qué lado ACEPTA; el lado de una fila que la
// contradice salta la regla.
export const LADOS = new Set(["cargo", "abono", "ambos"]);
// El lado que cada TIPO admite. Un gasto que entra o un ingreso que sale no son categorías raras:
// son la contradicción que este contrato existe para impedir. La mecánica es de los dos lados.
const LADOS_POR_TIPO = { gasto: new Set(["cargo"]), ingreso: new Set(["abono"]), mecanica: LADOS };
// El eje de §4.4 del informe de recomendación (D4, aprobado por el capitán 2026-10-05). `deuda` =
// costo o pago de una deuda (comisiones e intereses, la parcialidad cuya compra el ledger nunca
// vio): no es consumo del periodo y va a su propia cubeta.
export const NECESIDADES = new Set(["necesario", "discrecional", "mixto", "deuda"]);
// Las dos relaciones de ESTRUCTURA que una categoría puede declarar (las aplica `emparejar.mjs`).
const CONTRAPARTES_DE_PAR = new Set(["deuda", "activo"]);

/** ¿Una categoría con este `lado` admite una fila de este lado? `null` en la fila = sin guard. */
export function ladoAdmite(ladoCategoria, ladoFila) {
  if (ladoFila == null) return true;
  if (ladoCategoria === "ambos") return true;
  return ladoCategoria === ladoFila;
}

/** El lado de una fila, derivado del SIGNO. Importe cero ⇒ `null`: no es cargo ni abono. */
export function ladoDeMonto(montoCentavos) {
  if (!Number.isFinite(montoCentavos) || montoCentavos === 0) return null;
  return montoCentavos < 0 ? "cargo" : "abono";
}

function reglasValidas(reglas) {
  return Array.isArray(reglas) && reglas.every((r) => typeof r === "string" && r.trim() !== "");
}

/** Valida la forma de la taxonomía. Leak-safe: errores = categorías, no valores. */
export function validarTaxonomia(tax) {
  const errores = [];
  if (!tax || !Array.isArray(tax.categorias) || tax.categorias.length === 0) {
    return { ok: false, errores: ["categorias-ausentes"] };
  }
  const ids = new Set();
  const porId = new Map();
  for (const c of tax.categorias) {
    if (!c || typeof c.id !== "string" || c.id.trim() === "") errores.push("id-ausente");
    else {
      if (ids.has(c.id)) errores.push("id-duplicado");
      ids.add(c.id);
      porId.set(c.id, c);
    }
    if (!c || !TIPOS.has(c.tipo)) { errores.push("tipo-invalido"); continue; }
    // `reglas: []` sólo vale si la categoría DICE por dónde se llega a ella: una categoría sin
    // reglas y sin otra vía es una categoría inalcanzable que nadie notaría.
    const sinReglasPermitido = c.solo_override === true || c.por_ligadura != null;
    if (!reglasValidas(c.reglas) || (c.reglas.length === 0 && !sinReglasPermitido)) errores.push("reglas-invalidas");
    if (c.solo_override != null && c.solo_override !== true) errores.push("solo-override-invalido");
    // v4: los tres campos se DECLARAN en cada categoría. Un default implícito acá sería el lugar
    // exacto donde un ingreso que sale volvería a entrar callado.
    if (!LADOS.has(c.lado)) errores.push("lado-invalido");
    else if (!LADOS_POR_TIPO[c.tipo].has(c.lado)) errores.push("lado-contradice-tipo");
    if (c.tipo === "gasto") { if (!NECESIDADES.has(c.necesidad)) errores.push("necesidad-invalida"); }
    else if (c.necesidad != null) errores.push("necesidad-fuera-de-gasto");
    if (typeof c.recurrente !== "boolean") errores.push("recurrente-invalido");
    // Las dos marcas por regla (recibo 0296) nombran reglas DE ESTA categoría: una marca sobre un
    // token que la categoría no tiene es una marca que nunca dispara y nadie notaría.
    const propias = new Set(reglasValidas(c.reglas) ? c.reglas : []);
    if (c.preceden != null) {
      const p = c.preceden;
      if (!p || !reglasValidas(p.reglas) || p.reglas.length === 0 || !p.reglas.every((r) => propias.has(r))) errores.push("preceden-invalido");
    }
    if (c.borde_al_final != null && (!reglasValidas(c.borde_al_final) || c.borde_al_final.length === 0 || !c.borde_al_final.every((r) => propias.has(r) && r.endsWith(" ")))) {
      errores.push("borde-al-final-invalido");
    }
    if (c.por_par != null) {
      const p = c.por_par;
      if (!p || !reglasValidas(p.reglas) || p.reglas.length === 0 || !CONTRAPARTES_DE_PAR.has(p.contraparte)) errores.push("por-par-invalido");
    }
  }
  // `preceden.antes_de` apunta a OTRA categoría, y a una que el archivo pone ANTES: adelantar una
  // regla hacia una categoría que ya viene después no adelanta nada.
  tax.categorias.forEach((c, i) => {
    if (!c || c.preceden == null) return;
    const destino = tax.categorias.findIndex((x) => x?.id === c.preceden?.antes_de);
    if (destino < 0 || destino >= i) errores.push("preceden-invalido");
  });
  // La ligadura se juzga DESPUÉS de leer todas: apunta a otras dos categorías por id.
  for (const c of tax.categorias) {
    if (!c || c.por_ligadura == null) continue;
    const l = c.por_ligadura;
    const parc = porId.get(l?.parcialidad);
    const dif = porId.get(l?.diferimiento);
    const plazosOk = Array.isArray(l?.plazos) && l.plazos.length > 0 && l.plazos.every((n) => Number.isInteger(n) && n >= 2);
    if (c.tipo !== "mecanica" || !parc || parc.tipo !== "gasto" || !dif || dif.tipo !== "mecanica" || !plazosOk) {
      errores.push("por-ligadura-invalida");
    }
  }
  // Una pasarela que fuera también una regla dejaría esa regla inalcanzable: se salta antes de mirar.
  if (tax.pasarelas != null) {
    const reglas = new Set(tax.categorias.flatMap((c) => (reglasValidas(c?.reglas) ? c.reglas : [])));
    if (!reglasValidas(tax.pasarelas) || tax.pasarelas.length === 0 || tax.pasarelas.some((p) => reglas.has(p))) errores.push("pasarelas-invalidas");
  }
  if (typeof tax.sin_categoria !== "string" || tax.sin_categoria.trim() === "") errores.push("sin_categoria-ausente");
  return { ok: errores.length === 0, errores: [...new Set(errores)] };
}

/**
 * ¿La descripción (ya en minúsculas) lleva la regla? Substring, salvo UNA marca por regla:
 * `borde_al_final` dice que el espacio final de esa regla (su borde de palabra, como `mercado `) lo
 * cumple también el FIN del texto. Es por regla y no general porque extenderlo a todas cambiaría
 * filas que hoy casan bien (`ado ` al final de `prado`, `bar ` al final de cualquier nombre).
 */
function casaRegla(d, regla, cat) {
  const r = String(regla).toLowerCase();
  if (d.includes(r)) return true;
  return (cat.borde_al_final ?? []).includes(regla) && d.endsWith(r.trimEnd());
}

/**
 * LAS PASARELAS (recibo 0323). `tax.pasarelas` nombra FORMAS DE PAGAR, no comercios (`mercado pago`,
 * decisión del capitán 2026-10-09): su nombre en la descripción no dice qué se compró, y sus palabras
 * caían en reglas genéricas (`mercado ` de despensa, `ado ` de viajes). Antes de mirar las reglas se
 * SALTA cada pasarela que empieza en borde de palabra, cambiándola por un espacio (no une lo de los
 * lados): sola, la fila queda sin categoría; con el comercio detrás, lo juzgan las reglas de siempre.
 * Sólo la mitad de texto de la taxonomía: las reglas locales del capitán siguen leyendo el texto crudo.
 */
const SIN_PASARELAS = new WeakMap();
function patronDePasarelas(tax) {
  if (SIN_PASARELAS.has(tax)) return SIN_PASARELAS.get(tax);
  const lista = (tax.pasarelas ?? []).map((p) => String(p).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const patron = lista.length === 0 ? null : new RegExp(`(^|[^\\p{L}\\p{N}])(?:${lista.join("|")})`, "gu");
  SIN_PASARELAS.set(tax, patron);
  return patron;
}

/** La descripción (ya en minúsculas) sin las pasarelas que la taxonomía declara. */
export function sinPasarelas(d, tax) {
  const patron = patronDePasarelas(tax);
  return patron ? d.replace(patron, "$1 ") : d;
}

/**
 * PRECEDENCIA (recibo 0296). El orden del archivo decide entre categorías, pero una regla de
 * categoría tardía puede NOMBRAR algo que tokens genéricos de categorías tempranas también casan:
 * `mercado libre` (compras) lleva `mercado ` (despensa) y `ado ` (viajes). Mover la categoría
 * entera movería todas sus reglas; `preceden: {antes_de, reglas}` adelanta SÓLO esas reglas y SÓLO
 * hasta justo antes de `antes_de` — lo que el archivo pone antes de esa categoría (MSI, traspasos…)
 * sigue ganando como hoy. Adelanta el turno, no afloja nada: el lado y la ambigüedad juzgan igual.
 * Un turno es `{c, reglas}`; la categoría adelantada vuelve a tener su turno normal más abajo, y
 * volver a mirar una regla que ya no casó no cambia nada.
 */
const ORDENES = new WeakMap();
function ordenDeEvaluacion(tax) {
  if (ORDENES.has(tax)) return ORDENES.get(tax);
  const adelantadas = new Map();
  for (const c of tax.categorias) {
    if (c.preceden == null) continue;
    const id = c.preceden.antes_de;
    adelantadas.set(id, [...(adelantadas.get(id) || []), { c, reglas: c.preceden.reglas }]);
  }
  const orden = tax.categorias.flatMap((c) => [...(adelantadas.get(c.id) || []), { c, reglas: c.reglas }]);
  ORDENES.set(tax, orden);
  return orden;
}

/**
 * Categoriza UNA descripción. Devuelve la categoría + regla, o `sin-categoria`.
 *
 * `ambiguo` es el motivo NOMBRADO del freno (`ambiguo:<categoria>/<regla>`) y es `null` en
 * todos los demás casos. Cuando hay motivo, la categoría cae a `sin_categoria` A PROPÓSITO —
 * no se estrena una categoría que la taxonomía del capitán no tiene — pero el motivo viaja
 * para que el conteo y la columna `regla` puedan distinguirlo del residuo de siempre.
 *
 * EL CONTRATO DE LADO (v4). `ctx.lado` es `cargo|abono|null`. Una regla cuya categoría no admite
 * ese lado se SALTA y la búsqueda SIGUE (al revés que la ambigüedad, que frena): acá la regla de
 * más abajo SÍ puede ser la correcta — un abono «intereses» no es una comisión y sí un
 * rendimiento. Si nada más casa, la fila queda `sin_categoria` con `ladoContradicho` = la primera
 * categoría que la reclamó: POR DECLARAR, no «ninguna regla la vio». Sin `ctx.lado` no hay guard
 * (es la pregunta de texto puro); el camino del ledger (`categorizarLista`) lo exige siempre.
 */
export function categorizar(descripcion, tax, ctx = {}) {
  const d = sinPasarelas(String(descripcion || "").toLowerCase(), tax);
  const lado = ctx?.lado ?? null;
  let contradicho = null;
  for (const { c, reglas } of ordenDeEvaluacion(tax)) {
    for (const r of reglas) {
      if (casaRegla(d, r, c)) {
        if (!ladoAdmite(c.lado ?? "ambos", lado)) { contradicho ??= c.id; break; }
        const j = juzgarMatch(d, c.id, r, tax);
        // El match ganó y NO alcanza: se frena acá, sin seguir buscando más abajo. Dejar que
        // una categoría posterior se lo quede categorizaría el movimiento igual, por una
        // regla que nunca ganó — el orden del archivo cambiado por la puerta de atrás.
        if (j.ambiguo) return { categoria: tax.sin_categoria, tipo: null, meta: null, regla: j.motivo, ambiguo: j.motivo, ladoContradicho: null };
        return { categoria: c.id, tipo: c.tipo, meta: c.meta ?? null, regla: r, ambiguo: null, ladoContradicho: null };
      }
    }
  }
  if (contradicho) {
    return { categoria: tax.sin_categoria, tipo: null, meta: null, regla: motivoDeLado(contradicho), ambiguo: null, ladoContradicho: contradicho };
  }
  return { categoria: tax.sin_categoria, tipo: null, meta: null, regla: null, ambiguo: null, ladoContradicho: null };
}

/** `lado-contradicho:<categoria>` — el motivo NOMBRADO que viaja en la columna `regla`. */
export function motivoDeLado(categoria) {
  return `lado-contradicho:${categoria}`;
}

/**
 * Categoriza una lista de filas `{id, descripcion, lado}`. Devuelve conteos + cobertura%
 * + asignaciones. NUNCA montos.
 *
 * `lado` es OBLIGATORIO en cada fila (puede valer `null` para un importe cero): éste es el
 * camino del ledger, y sin lado el contrato de §4.4 no existe. Una fila sin la clave se RECHAZA
 * (throw) en vez de categorizarse sin guard — fail-closed.
 *
 * `ambiguos` NO es un tercer estado de la cobertura: los pendientes están DENTRO de
 * `sinCategoria` (no se categorizaron, y la cobertura tiene que decirlo). Lo que se agrega es
 * la partición de ese residuo por MOTIVO — sin ella, un movimiento frenado se lee igual que
 * uno que ninguna regla reconoció, y el capitán no tendría cómo saber que hay una declaración
 * suya esperando. `porDeclarar` es la otra partición: filas cuyo único match contradice su lado.
 *
 * @returns {{total,categorizadas,sinCategoria,cobertura,porCategoria,ambiguos,porAmbiguedad,porDeclarar,porLadoContradicho,asignaciones}}
 */
export function categorizarLista(rows, tax) {
  const porCategoria = {};
  const porAmbiguedad = {};
  const porLadoContradicho = {};
  const asignaciones = [];
  let categorizadas = 0;
  let ambiguos = 0;
  let porDeclarar = 0;
  for (const row of rows) {
    if (!row || !Object.prototype.hasOwnProperty.call(row, "lado")) {
      throw new Error("categorizarLista: fila-sin-lado — el camino del ledger exige el lado de cada fila (contrato de lado, recibo 0236)");
    }
    const cat = categorizar(row.descripcion, tax, { lado: row.lado });
    asignaciones.push({ id: row.id, categoria: cat.categoria, meta: cat.meta, regla: cat.regla, ambiguo: cat.ambiguo ?? null, ladoContradicho: cat.ladoContradicho ?? null });
    porCategoria[cat.categoria] = (porCategoria[cat.categoria] || 0) + 1;
    if (cat.categoria !== tax.sin_categoria) categorizadas++;
    if (cat.ambiguo) { ambiguos++; porAmbiguedad[cat.ambiguo] = (porAmbiguedad[cat.ambiguo] || 0) + 1; }
    if (cat.ladoContradicho) { porDeclarar++; porLadoContradicho[cat.ladoContradicho] = (porLadoContradicho[cat.ladoContradicho] || 0) + 1; }
  }
  const total = rows.length;
  const cobertura = total === 0 ? 0 : Math.round((categorizadas / total) * 10000) / 100;
  return { total, categorizadas, sinCategoria: total - categorizadas, cobertura, porCategoria, ambiguos, porAmbiguedad, porDeclarar, porLadoContradicho, asignaciones };
}
