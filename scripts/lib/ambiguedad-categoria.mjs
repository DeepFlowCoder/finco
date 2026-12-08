// ambiguedad-categoria — las reglas de la taxonomía que NO alcanzan para nombrar la categoría.
//
// POR QUÉ EXISTE. En español la MISMA palabra nombra dos cosas opuestas: un **retiro** de
// cajero (dinero que sale y se consume) y una aportación a un plan personal de **retiro**
// (dinero que sale de la cuenta de diario y sigue siendo patrimonio suyo). `categorizar()` es
// substring-primer-match-gana, así que la regla `retiro` de `gasto.efectivo` se queda con las
// dos, y el ahorro de alguien se contabiliza como si se lo hubiera gastado en efectivo —
// exit 0, cobertura al alza, y ninguna salida diciendo nada. Es el mismo borrado silencioso
// que `gasto_fijo.clase_flujo` (SPEC-FINANZAS§2) impide del lado del MODELO; acá se lo impide
// del lado de la LECTURA de sus movimientos.
//
// LO QUE ESTE MÓDULO NO HACE, Y ES SU DECISIÓN CENTRAL: **no decide cuál de las dos es.**
// Desde la descripción sola no se puede: "es ahorro" es un hecho del DESTINO del dinero, no
// del texto del movimiento. Un módulo que mirara la frase y dijera "ésta sí es ahorro" sería
// exactamente el sistema que empieza a clasificar bien tres veces y mal la cuarta, en
// silencio. Acá se detecta que la evidencia NO alcanza y se FRENA con motivo: el movimiento
// queda pendiente de una declaración del capitán, que la hace UNA vez (`sh ops/gasto.sh fijo`).
//
// PENDIENTE ≠ SIN REGLA. `sin-categoria` significa hoy dos cosas distintas y confundirlas es
// el error de siempre (mismo par que `ciego`/`vacia` en `cobertura-declarada.mjs`): "ninguna
// regla la reconoció" y "una regla la reconoció pero la palabra nombra dos cosas". La segunda
// viaja NOMBRADA en `motivo` (`ambiguo:<categoria>/<regla>`), que es lo que el CLI cuenta
// aparte y lo que queda en la columna `regla` de `categorizacion` — la misma columna donde ya
// vive `manual`, sin migración.
//
// LA DESAMBIGUACIÓN SALE DE LA TAXONOMÍA, NO DE UNA SEGUNDA LISTA. Un movimiento que además
// de `retiro` dice `cajero`, `atm ` o `efectivo` está corroborado por las OTRAS reglas de su
// propia categoría, que son las que el capitán ya escribió. Copiar esos tokens acá crearía dos
// listas del mismo hecho, y la que se quede atrás es la que un día deja pasar lo que no debe.
//
// NO SE TOCA `taxonomy.json`. Ese archivo es del capitán: sus reglas se calibran contra
// documentos reales y moverlas mueve números que él ya está mirando. Acá vive un JUICIO sobre
// sus reglas —la misma forma que `SUGERIDAS`/`FUERA_DEL_RECORDATORIO` en
// `recordatorio-gastos.mjs`— con un cruce que se pone ROJO si el archivo cambia por debajo.
//
// PURO: no toca disco, base ni red. LEAK-SAFE: de acá salen ids de categoría, tokens de regla
// (que ya están trackeados en `taxonomy.json`) y textos fijos. Ni un peso, ni una descripción.

/**
 * LAS REGLAS AMBIGUAS, declaradas una por una y con su motivo.
 *
 * Entrar acá es una afirmación fuerte: "este token, solo, NO alcanza para nombrar la
 * categoría". El costo es real —cada movimiento que sólo lo matchee queda pendiente hasta que
 * el capitán declare— así que la lista es CORTA y cada entrada dice qué OTRA cosa nombra la
 * misma palabra y dónde se declara la diferencia.
 *
 *  - `categoria`/`regla`: el par exacto de `taxonomy.json`. `cruceDeAmbiguedad` los verifica.
 *  - `tambienNombra`: la otra cosa del mundo que la palabra nombra.
 *  - `loQueDecide`: el hecho que SÍ decide, y que no está en el texto del movimiento.
 *  - `declaraEn`: dónde el modelo ya sabe recibir esa declaración.
 *  - `comando`: la línea corta que el capitán corre para declararlo (≤40 columnas, su
 *    terminal mide ~56 y una línea partida corre dos comandos, el segundo basura).
 */
export const REGLAS_AMBIGUAS = [
  {
    categoria: "gasto.efectivo",
    regla: "retiro",
    tambienNombra: "una aportación a un plan personal de RETIRO (PPR, aportación voluntaria)",
    loQueDecide: "el DESTINO del dinero: si se consume o si acumula en una cuenta suya",
    declaraEn: "gasto_fijo.clase_flujo (SPEC-FINANZAS§2)",
    comando: "sh ops/gasto.sh fijo",
    porque:
      "un retiro de cajero SALE Y SE CONSUME; una aportación al retiro sale de la cuenta de " +
      "diario y SIGUE SIENDO SUYA. Contabilizar la segunda como la primera hace desaparecer " +
      "su ahorro del patrimonio sin que ninguna salida lo diga.",
  },
];

/** `ambiguo:<categoria>/<regla>` — el motivo NOMBRADO que viaja en la columna `regla`. */
export function motivoDeAmbiguedad(entrada) {
  return `ambiguo:${entrada.categoria}/${entrada.regla}`;
}

/** La entrada declarada para ese par exacto `(categoria, regla)`, o `null`. */
export function reglaAmbigua(categoria, regla) {
  return REGLAS_AMBIGUAS.find((e) => e.categoria === categoria && e.regla === regla) || null;
}

/**
 * Las reglas de esa categoría que SÍ pueden corroborar: todas menos las declaradas ambiguas.
 *
 * Excluir las ambiguas no es celo: dos tokens que nombran lo mismo dos veces no son dos
 * evidencias. Si mañana `cajero` también se declarara ambiguo, `retiro cajero` volvería a ser
 * indecidible — que es la respuesta correcta, no un empate ganado por acumulación.
 */
export function reglasQueCorroboran(categoria, tax) {
  const cat = (tax?.categorias || []).find((c) => c?.id === categoria);
  if (!cat || !Array.isArray(cat.reglas)) return [];
  return cat.reglas.filter((r) => !reglaAmbigua(categoria, r));
}

/**
 * EL JUICIO sobre un match ya ganado: ¿la categoría se sostiene, o la palabra nombra dos cosas?
 *
 * Se llama DESPUÉS de que `categorizar()` eligió `(categoria, regla)` por primer-match-gana, y
 * NO reabre esa elección: sólo decide si esa elección alcanza. Cuando no alcanza, el match se
 * FRENA ahí y no se sigue buscando en categorías posteriores — dejar que una regla de más
 * abajo se lo quede sería cambiar el orden semántico del archivo por la puerta de atrás, y el
 * movimiento seguiría categorizado sin que nadie declarara nada.
 *
 * @param descripcion la descripción cruda del movimiento (se normaliza acá).
 * @param categoria   id de la categoría que ganó.
 * @param regla       token que ganó.
 * @param tax         la taxonomía ya parseada.
 * @returns {{ambiguo:false}|{ambiguo:true, motivo:string, entrada:object}}
 */
export function juzgarMatch(descripcion, categoria, regla, tax) {
  const entrada = reglaAmbigua(categoria, regla);
  if (!entrada) return { ambiguo: false };
  const d = String(descripcion || "").toLowerCase();
  const corrobora = reglasQueCorroboran(categoria, tax)
    .find((r) => d.includes(String(r).toLowerCase()));
  if (corrobora) return { ambiguo: false, corroboradaPor: corrobora };
  return { ambiguo: true, motivo: motivoDeAmbiguedad(entrada), entrada };
}

/**
 * EL CRUCE contra la taxonomía real, que es lo que impide que este archivo envejezca en
 * silencio. Se corre en la suite contra `taxonomy.json`.
 *
 *  - `fantasma`: una entrada de acá cuyo par `(categoria, regla)` ya NO está en la taxonomía.
 *    El capitán reescribió o borró la regla, y este módulo estaría frenando movimientos por un
 *    token que nadie usa — o, peor, dejando de frenar los que sí importan.
 *  - `sinCorroborador`: una categoría cuya ÚNICA regla es la ambigua. Ahí el juicio dejaría de
 *    ser un freno puntual y volvería la categoría entera inalcanzable: cada match caería a
 *    pendiente y la categoría desaparecería de los reportes sin que nadie la borrara.
 *
 * LEAK-SAFE: devuelve pares `categoria/regla`, que ya viven trackeados en `taxonomy.json`.
 */
export function cruceDeAmbiguedad(tax) {
  const cats = Array.isArray(tax?.categorias) ? tax.categorias : [];
  const fantasma = [];
  const sinCorroborador = [];
  for (const e of REGLAS_AMBIGUAS) {
    const cat = cats.find((c) => c?.id === e.categoria);
    const reglas = Array.isArray(cat?.reglas) ? cat.reglas : [];
    if (!cat || !reglas.includes(e.regla)) { fantasma.push(`${e.categoria}/${e.regla}`); continue; }
    if (reglasQueCorroboran(e.categoria, tax).length === 0) sinCorroborador.push(e.categoria);
  }
  return {
    ok: fantasma.length === 0 && sinCorroborador.length === 0,
    fantasma,
    sinCorroborador,
    declaradas: REGLAS_AMBIGUAS.length,
  };
}

/**
 * LO QUE HAY QUE DECIR cuando quedaron movimientos pendientes: qué NO se afirmó, qué decide
 * de verdad, y la línea corta que el capitán corre para declararlo UNA vez.
 *
 * Nombrar un bloqueo sin dar la puerta es media herramienta (misma lección que el carril OCR
 * del recibo 0114). Y la puerta que se da es la del MODELO —declarar el compromiso—, no la de
 * la categoría: darle a la categoría un nombre que su taxonomía no tiene sería inventarle una
 * categoría a un archivo que es suyo.
 *
 * @param motivos lista de motivos `ambiguo:...` (con repeticiones; acá sólo se cuentan).
 * @returns {string[]} líneas listas para imprimir. Vacío si no hay pendientes.
 */
export function lineasDeAmbiguedad(motivos = []) {
  const cuenta = new Map();
  for (const m of motivos) cuenta.set(m, (cuenta.get(m) || 0) + 1);
  if (cuenta.size === 0) return [];
  const out = [];
  for (const [motivo, n] of [...cuenta.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    const e = REGLAS_AMBIGUAS.find((x) => motivoDeAmbiguedad(x) === motivo);
    out.push(`  ⚠ ${n} movimiento(s) NO se categorizaron [${motivo}]`);
    if (!e) continue;
    out.push(`      «${e.regla}» también nombra ${e.tambienNombra}.`);
    out.push(`      Lo que decide es ${e.loQueDecide} — y eso no está en la descripción.`);
    out.push(`      Decláralo UNA vez (queda en ${e.declaraEn}):   ${e.comando}`);
  }
  out.push("      Mientras tanto NO se cuentan como gasto en efectivo: quedan pendientes.");
  return out;
}
