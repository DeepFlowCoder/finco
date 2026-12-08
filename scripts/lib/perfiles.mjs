// perfiles — estado de calibración de los lectores de estado de cuenta.
//
// DOS CAPAS DISTINTAS, no confundirlas:
//   verificar.mjs  → ¿este DATO salió de una fuente real?      (confianza del dato)
//   perfiles.mjs   → ¿este LECTOR sabe leer este banco?        (confianza del lector)
// Podés tener datos verificados con lectores sin calibrar (los cargaste a mano) y
// lectores calibrados sin datos frescos (no bajaste el estado del mes).
//
// QUÉ CUENTA COMO CALIBRADO. El guard de `señalar` re-resuelve la regla contra EL MISMO
// documento del que la aprendió: eso prueba consistencia, no correctitud — es corregir el
// examen con la hoja que usaste para escribirlo. La prueba real es que resuelva sobre
// documentos que NUNCA VIO.
//
// Y hay una prueba más fuerte que sale gratis mirando hacia atrás: `tasa`, `corte` y
// `pago` son CONTRACTUALES, no cambian de un mes a otro. Si la regla extrae el mismo
// valor de N estados distintos, es correcta; si baila, está leyendo otra cosa. Con un
// solo documento futuro esa prueba es imposible. Por eso validar hacia atrás, contra los
// meses que ya existen, es mejor que esperar al mes que viene.
//
// LEAK-SAFE POR CONSTRUCCIÓN: `consolidarValidacion` RECIBE valores para compararlos y
// devuelve SÓLO agregados — conteos y booleanos. Nunca un valor. El CLI no puede
// imprimir lo que la lib no le devuelve; no depende de que alguien se acuerde.
//
// LA MISMA CONSTRUCCIÓN, del lado de APRENDER: `anclasCandidatas` y `elegirPorAncla`
// (abajo) devuelven ANCLAS y CONTEOS, jamás el valor del candidato. Un ancla es
// exactamente lo que ya viaja a `perfiles.json` —archivo trackeado— bajo el guard de
// `anclaEsSegura`; un valor no viaja a ningún lado. Ver SPEC-finanzas§señalar-A2.

import { normalizarAncla, anclaEsSegura, tipoDeToken } from "./pdf-anclas.mjs";

/** Campos que un perfil puede aprender a leer. */
export const CAMPOS_PERFIL = ["tasa", "corte", "pago", "cat", "pago_minimo"];

/**
 * ¿El campo puede cambiar de un mes a otro?
 *
 * MEDIDO 2026-08-09 sobre 8 estados reales de Amex: la tasa dio 5 valores distintos,
 * **monótonamente a la baja** (0 subidas, 4 bajadas), todos en rango típico de tarjeta,
 * con mesetas. Eso no es un ancla que se desliza — un ancla mal puesta da valores
 * erráticos, no una serie ordenada. Es una **tasa variable bajando**, consistente con el
 * ciclo de recortes de Banxico durante 2026.
 *
 * Yo había escrito que `tasa` era contractual e invariable. Era falso, y el criterio de
 * calibración construido encima declaraba ROTA una regla que leía perfecto. Un criterio
 * de validación equivocado es peor que no tener criterio: rechaza lo bueno con autoridad.
 *
 * - `estable`  → el valor DEBE ser idéntico en todos los documentos (corte, pago).
 * - `variable` → puede cambiar; se valida que resuelva siempre y que los valores sean
 *   plausibles y del mismo orden de magnitud.
 */
export const SEMANTICA_CAMPO = {
  tasa: "variable", corte: "estable", pago: "estable",
  // SPEC-finanzas§CAT — VARIABLE, y se deriva de la de `tasa` en vez de elegirse: el CAT
  // compone esa tasa, así que si ella se mueve él se mueve. Declararlo `estable` pondría en
  // ROJO una regla que lee perfecto el mes en que el banco baja la tasa — el error exacto
  // que se midió con `tasa` el 2026-08-09, repetido con el campo de al lado.
  cat: "variable",
  // D3 de SPEC-tablero§14 — VARIABLE por definición: es el mínimo de UN corte y el del siguiente
  // es otro número. Sin `RANGO_PLAUSIBLE` a propósito: un importe no tiene un rango de mercado
  // que atrape un ancla deslizada como lo tiene un porcentaje, e inventarle uno sería la medición
  // de hoy disfrazada de regla. Lo que lo vigila al calibrar es `mismo_orden`.
  pago_minimo: "variable",
};

/**
 * Rango plausible por campo, para el modo `variable`.
 * Una tasa de tarjeta en México vive entre ~15% y ~99%. Un 0% sería una promoción de
 * meses sin intereses — otro renglón del estado, no la tasa de la tarjeta: si el ancla
 * se desliza hacia ahí, esto lo atrapa.
 */
export const RANGO_PLAUSIBLE = {
  tasa: [10, 120],
  // El CAT es la tasa MÁS comisiones y otros cargos anualizados, así que su piso y su techo
  // están POR ENCIMA de los de la tasa: un CAT que cayera dentro del rango bajo de `tasa`
  // sería sospechoso de estar leyendo la tasa. El techo es generoso a propósito — los CAT de
  // tarjeta en México llegan alto — porque este rango existe para atajar un ancla DESLIZADA
  // (un 0% de una promoción a meses), no para opinar sobre lo que cobra un banco.
  cat: [15, 200],
};

/**
 * Cuántos documentos DISTINTOS del de aprendizaje tienen que resolver para llamarlo
 * calibrado. Dos, no uno: con uno solo no hay con qué comparar, y la consistencia entre
 * meses es la mitad de la prueba.
 */
export const DOCS_PARA_CALIBRAR = 2;

/**
 * Compara lo que la regla extrajo de varios documentos y devuelve SÓLO agregados.
 *
 * `resultados`: [{ documento, ok, motivo?, valor? }] — uno por documento probado.
 * `valor` es el valor YA CONVERTIDO AL MODELO, no el texto crudo: un corte impreso como
 * "19 de julio" y "19 de agosto" da 19 las dos veces. Comparar el texto marcaría un
 * falso desacuerdo todos los meses.
 */
export function consolidarValidacion(resultados = [], campo = null) {
  const total = resultados.length;
  const resueltos = resultados.filter((r) => r.ok);
  const fallidos = resultados.filter((r) => !r.ok);
  const motivos = {};
  for (const f of fallidos) motivos[f.motivo || "desconocido"] = (motivos[f.motivo || "desconocido"] || 0) + 1;

  // Comparación por valor de MODELO, no por texto crudo.
  const distintos = new Set(resueltos.map((r) => String(r.valor)));
  const coinciden = resueltos.length > 0 && distintos.size === 1;

  const semantica = SEMANTICA_CAMPO[campo] || "estable";
  const nums = resueltos.map((r) => Number(r.valor)).filter(Number.isFinite);
  const [min, max] = nums.length ? [Math.min(...nums), Math.max(...nums)] : [null, null];

  // En modo VARIABLE no se exige igualdad —sería rechazar una tasa que legítimamente
  // bajó— pero tampoco vale cualquier cosa: los valores tienen que caer en el rango
  // plausible del campo y ser del mismo orden de magnitud. Un ancla que se desliza a
  // otra celda produce un salto que esto atrapa; un cambio real de tasa, no.
  const rango = RANGO_PLAUSIBLE[campo];
  const en_rango = !rango || (nums.length > 0 && nums.every((v) => v >= rango[0] && v <= rango[1]));
  const mismo_orden = nums.length === 0 ? false : min > 0 && max / min <= 2;
  const plausible = en_rango && mismo_orden;

  const suficientes = resueltos.length >= DOCS_PARA_CALIBRAR && fallidos.length === 0;
  const calibrado = semantica === "estable"
    ? suficientes && coinciden
    : suficientes && plausible;

  return {
    documentos_probados: total,
    resolvieron: resueltos.length,
    fallaron: fallidos.length,
    motivos,                       // {ancla-ambigua: 2, ancla-no-encontrada: 1}
    valores_distintos: distintos.size,   // un CONTEO, nunca los valores
    coinciden,
    semantica,
    en_rango,
    mismo_orden,
    plausible,
    calibrado,
    documentos_que_fallaron: fallidos.map((f) => ({ documento: f.documento, motivo: f.motivo || "desconocido" })),
  };
}

/**
 * Estado de una celda de la matriz.
 *
 * SON CINCO ESTADOS, NO CUATRO, y el que se agregó es el que faltaba para no mentir.
 * `sin-regla` («nunca lo señalaste») y `n/a` («este emisor no imprime ese campo») no cubren
 * el caso REAL de amex.corte: el emisor SÍ lo imprime, se intentó, y no hay ancla que lo
 * IDENTIFIQUE (ver `marcarSinAncla`: son DOS formas de no poder anclar, y las dos se miden).
 *   · dejarlo en `sin-regla` lo cuenta como trabajo pendiente que nadie hizo — falso, y
 *     manda al capitán a señalar algo que se va a rechazar;
 *   · marcarlo `n/a` afirma que el banco no imprime la fecha de corte — falso también, y
 *     peor, porque cierra el hueco declarando algo que el documento contradice.
 * `sin-ancla` dice la verdad: se midió, no se pudo, y el motivo viaja con el conteo. Es la
 * misma distinción `ciego`/`vacia` que `cobertura-declarada.mjs` insiste en no colapsar.
 *
 * El ORDEN importa: una regla GANA sobre una marca de `sin_ancla`. Si alguien consiguió
 * aprenderla después (p.ej. porque el guard cambió), la marca vieja es historia, no un
 * veredicto vigente.
 */
export function estadoDeCelda(emisorCfg = {}, campo) {
  if ((emisorCfg.no_aplica || []).includes(campo)) return "n/a";
  const regla = (emisorCfg.reglas || []).find((r) => r.campo === campo);
  if (regla) return regla.validado?.calibrado ? "calibrado" : "sin-validar";
  if ((emisorCfg.sin_ancla || {})[campo]) return "sin-ancla";
  return "sin-regla";
}

export const SIMBOLO = {
  "sin-regla": "·",
  "sin-ancla": "⊘",
  "sin-validar": "~",
  "calibrado": "✓",
  "n/a": "n/a",
};

/**
 * Matriz emisor × campo con el estado de cada celda, más el avance global.
 *
 * `completo` exige que NINGUNA celda quede en `~`. Una regla aprendida pero no validada
 * es justo la que puede estar leyendo el número equivocado sin que nadie se entere:
 * contarla como avance sería el mismo error que tratar un dato poblado como real.
 */
export function matrizDeCobertura(perfiles = {}, campos = CAMPOS_PERFIL) {
  const emisores = perfiles.emisores || {};
  const filas = Object.keys(emisores).sort().map((emisor) => ({
    emisor,
    celdas: campos.map((campo) => ({ campo, estado: estadoDeCelda(emisores[emisor], campo) })),
  }));
  const todas = filas.flatMap((f) => f.celdas);
  const cuenta = (e) => todas.filter((c) => c.estado === e).length;
  const relevantes = todas.length - cuenta("n/a");   // `n/a` no es un hueco: no existe
  return {
    campos,
    filas,
    n_emisores: filas.length,
    total_celdas: todas.length,
    calibradas: cuenta("calibrado"),
    sin_validar: cuenta("sin-validar"),
    sin_regla: cuenta("sin-regla"),
    // `sin_ancla` SÍ cuenta como relevante y NO cuenta como calibrado: el campo existe, el
    // banco lo imprime, y sigue sin poder leerse. Sacarlo de `relevantes` —como se hace con
    // `n/a`— pondría la matriz en COMPLETO mientras dos campos siguen sin lector, que es
    // justo el verde vacío que este archivo existe para no dar. Lo que cambia respecto de
    // `sin-regla` es la PALABRA y el motivo, no el veredicto.
    sin_ancla: cuenta("sin-ancla"),
    no_aplica: cuenta("n/a"),
    relevantes,
    pct: relevantes === 0 ? 0 : Math.round((cuenta("calibrado") / relevantes) * 100),
    completo: relevantes > 0 && cuenta("calibrado") === relevantes,
  };
}

/**
 * Marca un campo como «se midió y no hay ancla que IDENTIFIQUE el dato», con su censo.
 *
 * SE MIDE, NO SE DECLARA: `censo` es lo que se midió sobre documentos reales, y esta función
 * RECHAZA si ese censo encontró con qué anclar. Una marca de imposibilidad que se puede
 * escribir sin haber medido es una forma cómoda de cerrar un hueco: exactamente lo que `n/a`
 * ya permite, y por eso `n/a` significa otra cosa (el banco no lo imprime) y no sirve acá.
 *
 * HAY DOS FORMAS DE NO PODER ANCLAR, Y LAS DOS SE MIDEN (enmienda 2026-09-16, §señalar-A4).
 * Hasta hoy sólo existía la primera, porque el defecto del año tapaba la segunda:
 *   · `anclables === 0` — ninguna fila con ese dato es un lugar seguro donde anclar;
 *   · `anclas_identificadoras === 0` — hay filas seguras, pero NINGUNA de sus anclas cae en
 *     una sola fila por documento, así que ninguna puede volverse regla (`resolverRegla` las
 *     rechaza a todas por `ancla-ambigua`). Es el caso REAL de `amex.corte`: el banco imprime
 *     tres fechas y la única etiqueta que repite todos los meses cae en DOS de ellas.
 * **Esto no afloja el guard: le AGREGA una segunda medición.** No hay forma nueva de escribir
 * la marca sin haber mirado, `⊘` sigue sin contar como calibrado y sigue dentro de
 * `relevantes` — ensanchar lo que puede quedar en `⊘` no puede producir un verde.
 *
 * Y rechaza si el campo YA tiene regla: no se puede afirmar que no hay ancla mientras una
 * regla está leyendo el dato.
 */
export function marcarSinAncla(perfiles = {}, emisor, campo, censo = {}, fecha = null) {
  if (!CAMPOS_PERFIL.includes(campo)) return { ok: false, motivo: "campo-desconocido" };
  const emisores = { ...(perfiles.emisores || {}) };
  const cfg = emisores[emisor];
  if (!cfg) return { ok: false, motivo: "emisor-desconocido" };
  if ((cfg.reglas || []).some((r) => r.campo === campo)) return { ok: false, motivo: "el-campo-ya-tiene-regla" };
  if (!Number.isInteger(censo.tokens) || !Number.isInteger(censo.anclables)) return { ok: false, motivo: "censo-ausente" };
  // La segunda medición es OBLIGATORIA en cuanto hay filas anclables: sin ella no se sabe si
  // el campo es imposible o si nadie probó. Ausente ⇒ censo incompleto, no ⇒ vía libre.
  if (censo.anclables > 0 && !Number.isInteger(censo.anclas_identificadoras)) {
    return { ok: false, motivo: "censo-sin-anclas-identificadoras" };
  }
  if (censo.anclables > 0 && censo.anclas_identificadoras > 0) return { ok: false, motivo: "hay-anclas-que-identifican" };
  if (!Number.isInteger(censo.documentos_probados) || censo.documentos_probados < 1) return { ok: false, motivo: "sin-documentos-probados" };
  emisores[emisor] = {
    ...cfg,
    sin_ancla: { ...(cfg.sin_ancla || {}), [campo]: { ...censo, fecha: fecha ?? null } },
  };
  return { ok: true, perfiles: { ...perfiles, version: perfiles.version ?? 1, emisores } };
}

/** Marca un campo como "este emisor no lo imprime". Puro. */
export function marcarNoAplica(perfiles = {}, emisor, campo) {
  if (!CAMPOS_PERFIL.includes(campo)) return { ok: false, motivo: "campo-desconocido" };
  const emisores = { ...(perfiles.emisores || {}) };
  if (!emisores[emisor]) return { ok: false, motivo: "emisor-desconocido" };
  const prev = emisores[emisor].no_aplica || [];
  emisores[emisor] = {
    ...emisores[emisor],
    no_aplica: prev.includes(campo) ? prev : [...prev, campo],
    // si el campo no se imprime, una regla para él no puede ser correcta: se retira
    reglas: (emisores[emisor].reglas || []).filter((r) => r.campo !== campo),
  };
  return { ok: true, perfiles: { ...perfiles, emisores } };
}

/**
 * ─── APRENDER SIN MIRAR ───────────────────────────────────────────────────────
 *
 * `señalar` elige un candidato POR SU NÚMERO EN UNA LISTA, y esa lista imprime el VALOR de
 * cada candidato. Es lo correcto para el capitán —confirmar un número exige verlo, la misma
 * frontera que `/dev/tty`— y es exactamente lo que un agente no puede hacer: para elegir
 * tendría que leer las cifras del documento.
 *
 * Por eso el mismo candidato se puede elegir por su ANCLA. No es una segunda puerta ni un
 * juez más flojo: el elegido pasa por `planDeSenalamiento`, los MISMOS cuatro guards, y la
 * regla resultante es idéntica. Lo único que cambia es CÓMO se nombra el candidato — por un
 * texto que el banco imprime, en vez de por un número de renglón que depende de haber visto
 * la lista.
 *
 * Y el texto de un ancla es seguro por la misma razón por la que `perfiles.json` se puede
 * commitear: pasa por `anclaEsSegura` (que corre los recognizers del gate) y por
 * `normalizarAncla` (que BORRA los dígitos). Un valor no sobrevive a eso; una etiqueta
 * impresa por el banco, sí.
 */

/**
 * Las anclas disponibles para un campo, agregadas por DOCUMENTO.
 *
 * `porDocumento`: [{ nombre, candidatos }] — `candidatos` ya filtrados por anclabilidad
 * (mismo filtro que imprime `señalar`).
 *
 * Lo que devuelve son anclas y CONTEOS. Nunca un valor, nunca una confianza, nunca el
 * contexto crudo de la fila.
 *
 * `documentos` (en cuántos aparece) es la señal, no `filas`. La doctrina es la de
 * `msi --inspeccionar`: lo que el banco imprime todos los meses es boilerplate; lo que
 * aparece en un mes solo es ruido, y anclar ahí es aprender una regla que no resuelve el
 * mes que viene. `unica` dice si en CADA documento donde aparece cae en UNA sola fila:
 * un ancla que aparece dos veces en la misma hoja la rechaza `resolverRegla` después.
 */
export function anclasCandidatas(porDocumento = []) {
  const mapa = new Map();
  for (const doc of porDocumento) {
    const porAncla = new Map();
    for (const c of doc.candidatos || []) {
      if (!c || !c.ancla) continue;
      porAncla.set(c.ancla, (porAncla.get(c.ancla) || 0) + 1);
    }
    for (const [ancla, n] of porAncla) {
      const prev = mapa.get(ancla) || { ancla, documentos: 0, filas: 0, unica: true };
      prev.documentos += 1;
      prev.filas += n;
      if (n > 1) prev.unica = false;
      mapa.set(ancla, prev);
    }
  }
  return [...mapa.values()].sort((a, b) =>
    b.documentos - a.documentos || a.filas - b.filas || a.ancla.localeCompare(b.ancla));
}

/**
 * POR QUÉ SE DESCARTA CADA FILA — el censo que convierte un cero en un diagnóstico.
 *
 * «0 candidatos anclables» tiene al menos tres causas distintas y pedirle al capitán que
 * adivine cuál es lo mismo que no decirle nada. Devuelve CATEGORÍAS y CONTEOS: los motivos
 * son los que ya nombra `anclaEsSegura`, ninguno lleva un fragmento de la fila.
 *
 * `solo_por_el_anio` MIDIÓ EL DEFECTO QUE YA SE CERRÓ, y sigue vivo porque sigue midiendo.
 * Hasta el 2026-09-16 `anclaEsSegura` rechazaba TODA corrida de 4+ dígitos —la defensa contra
 * folios y números de cuenta— y el AÑO de una fecha es una corrida de 4 dígitos: una fila
 * impecable como «fecha de corte … fecha límite de pago …» se descartaba por la SEGUNDA fecha
 * que trae al lado, y el motivo (`corrida-de-digitos`) se leía como «esa fila lleva un folio»,
 * que era falso. `anioDeFecha` (pdf-anclas) distingue las dos cosas y esas filas ya entran.
 *
 * QUÉ MIDE AHORA, que no es lo mismo: las filas que pasarían si se ignorara un token con
 * FORMA de fecha que `anioDeFecha` NO acepta como fecha (mes 14, día 32, año fuera del
 * calendario). Sobre documentos sanos vale CERO. Si deja de valer cero, el emisor imprime
 * fechas de una forma que el lector no reconoce — y ése es un hecho del documento, no del
 * filtro. No se retira el contador: es el instrumento con el que se midió el defecto, y es
 * con el que se vuelve a medir.
 */
export function censoDeAnclabilidad(todos = []) {
  const motivos = {};
  let anclables = 0;
  let soloPorElAnio = 0;
  for (const c of todos) {
    const m = [...new Set([...anclaEsSegura(c.contexto).motivos, ...anclaEsSegura(c.ancla).motivos])];
    if (m.length === 0) { anclables += 1; continue; }
    for (const k of m) motivos[k] = (motivos[k] || 0) + 1;
    // ¿Quedaría anclable si las OTRAS FECHAS de la fila no contaran como identificadores?
    // Se prueba quitando los tokens que son fechas completas y volviendo a preguntar: si el
    // único motivo era el año, la fila pasa. Cualquier otro motivo la sigue rechazando.
    const sinFechas = String(c.contexto || "").split(/\s+/).filter((t) => tipoDeToken(t) !== "FECHA").join(" ");
    if (anclaEsSegura(sinFechas).ok && anclaEsSegura(normalizarAncla(sinFechas)).ok) soloPorElAnio += 1;
  }
  return {
    tokens: todos.length,
    anclables,
    descartadas: todos.length - anclables,
    motivos,
    solo_por_el_anio: soloPorElAnio,
  };
}

/**
 * Elige EL candidato cuya ancla contiene el texto dado. Fail-closed en los dos extremos.
 *
 * La comparación es EN UNA SOLA DIRECCIÓN —la fila tiene que CONTENER el texto— igual que
 * `resolverRegla`. Bidireccional emparejaría un ancla larga con la corta de la fila vecina.
 *
 * NADA de lo que devuelve en el camino de error lleva un valor: motivo y CONTEO. El
 * candidato completo sólo sale por `ok`, y su único consumidor es `planDeSenalamiento`.
 */
export function elegirPorAncla(candidatos = [], texto) {
  const t = normalizarAncla(texto ?? "");
  // El mismo piso que `anclaEsSegura`: por debajo de 4 caracteres el texto empareja
  // media hoja, y "empareja con todo" se lee como "encontré el dato".
  if (t.length < 4) return { ok: false, motivo: "ancla-pedida-demasiado-corta" };
  const hits = (candidatos || []).filter((c) => String(c?.ancla || "").includes(t));
  if (hits.length === 0) return { ok: false, motivo: "ancla-sin-candidato" };
  if (hits.length > 1) return { ok: false, motivo: "ancla-ambigua-en-el-documento", n: hits.length };
  return { ok: true, elegido: hits[0] };
}

/** Guarda el resultado de una validación dentro de la regla. Puro. */
export function anotarValidacion(perfiles = {}, emisor, campo, consolidado, fecha) {
  const emisores = { ...(perfiles.emisores || {}) };
  const cfg = emisores[emisor];
  if (!cfg) return { ok: false, motivo: "emisor-desconocido" };
  const regla = (cfg.reglas || []).find((r) => r.campo === campo);
  if (!regla) return { ok: false, motivo: "regla-ausente" };
  emisores[emisor] = {
    ...cfg,
    reglas: cfg.reglas.map((r) => (r.campo === campo
      ? { ...r, validado: { ...consolidado, fecha: fecha ?? null } }
      : r)),
  };
  return { ok: true, perfiles: { ...perfiles, emisores } };
}
