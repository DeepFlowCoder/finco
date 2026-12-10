// registro-recibos — el número de recibo se acuña en UN MARCADOR POR NÚMERO. Puro (sin `fs`).
//
// POR QUÉ EXISTE. `receipts/NNNN-<slug>.md` es una secuencia monotónica GLOBAL repartida en
// 150+ archivos distintos. Para tomar el siguiente número había que mirar el último de `main`
// y adivinar que nadie más lo estaba mirando al mismo tiempo. `0104-a.md` y `0104-b.md` son
// NOMBRES DISTINTOS: fusionan limpio, sin conflicto, exit 0. Git no tiene nada que comparar.
//
// LA PRIMERA CURA (recibo 0105) fue `receipts/REGISTRO.md`: una línea por recibo, anexada al
// final. Acuñar pasó a ser escribir en la MISMA REGIÓN que la otra rama, así que el motor de
// merge —que corre en toda fusión, local y del botón de GitHub, sin CI— sacaba conflicto. El
// duplicado dejó de ser silencioso. Eso funcionó y no se descarta: se AFINA.
//
// LO QUE ESA CURA COBRABA DE MÁS, MEDIDO EL 2026-09-19 (recibo 0159 §1). Un `append` al final
// de un fichero compartido conflictúa **tomen el número que tomen las dos ramas**:
//
//     dos ramas, MISMO número  (0159 / 0159) ⇒ CONFLICTO   ← el defecto, hay que atraparlo
//     dos ramas, número DISTINTO (0159 / 0160) ⇒ CONFLICTO ← peaje, no hay nada que atrapar
//
// O sea que el guard no distinguía el choque real del mero paralelismo, y cada entrega viva a
// la vez costaba una reconciliación. El 2026-09-19 pasó CUATRO veces en una tarde (PR 58/59,
// 60/61, 62/63, y el 63 otra vez contra el 64).
//
// LA CURA DE HOY: EL MARCADOR SE LLAMA COMO EL NÚMERO Y NADA MÁS. `receipts/registro/0159`,
// con el nombre del recibo adentro. Medido con merges de verdad:
//
//     mismo número    ⇒ las dos ramas crean la MISMA RUTA con contenido distinto
//                       ⇒ `CONFLICT (add/add)`, en toda fusión, sin CI          (guard INTACTO)
//     número distinto ⇒ son dos rutas distintas ⇒ fusiona LIMPIO         (el peaje DESAPARECE)
//
// El guard se conserva y encima MEJORA: git ya no dice "conflicto en el registro", dice
// conflicto en `receipts/registro/0159` — el número exacto, sin leerlo de un diff.
//
// EL CONTENIDO DEL MARCADOR ES LOAD-BEARING, Y ESTÁ MEDIDO. Con el marcador VACÍO, dos ramas
// que acuñan el mismo número crean la misma ruta con el mismo contenido y git **fusiona
// limpio** (exit 0): el duplicado silencioso vuelve entero. Por eso adentro va el nombre del
// recibo, que lleva el slug y por lo tanto DIFIERE entre dos ramas. Hay un test que lo fija.
//
// ESTE MÓDULO ES LA SEGUNDA CAPA: un conflicto se puede resolver mal. `auditarRegistro` mira
// el árbol YA fusionado y NOMBRA la incoherencia. Corre en la suite (`node --test`), en el CI
// de cada PR y en el canary diario (`self-audit`). Las tres capas siguen enteras.
//
// QUÉ SE PERDIÓ AL SOLTAR EL ORDEN, Y POR QUÉ NO SE EXTRAÑA. El registro viejo era append-only
// y `fueraDeOrden` cazaba "un número que no crece". Acá no hay orden que romper, y las dos
// roturas que ese motivo cubría quedan mejor cubiertas: el duplicado en el registro es
// ESTRUCTURALMENTE IMPOSIBLE (un sistema de ficheros no tiene dos `registro/0159`), y la
// edición del pasado la caza la BIYECCIÓN marcador↔recibo más el cuadre nombre↔contenido.
//
// LEAK-SAFE: acá sólo entran nombres de archivo de recibo y números de secuencia.

/**
 * El subdirectorio donde vive un marcador por número. Un solo lugar lo nombra.
 */
export const DIR_MARCADORES = "registro";

/**
 * El nombre de un marcador ES el número, y nada más. Sin slug y sin extensión: si el nombre
 * llevara el slug, dos ramas con slugs distintos escribirían RUTAS distintas y volveríamos al
 * defecto original (fusionan limpio, nadie se entera).
 */
export const RE_MARCADOR = /^\d{4}$/;

/**
 * El marcador de PARTIDA de una copia que nace sin recibos: `receipts/registro/INICIO` guarda el
 * último número que ya tenía el registro de donde sale. No es un recibo (no hay archivo que
 * auditar), pero cuenta como reclamado: sin él, la copia numeraría desde 0001 y chocaría con las
 * citas «recibo NNNN» que sus propias reglas ya traen.
 */
export const NOMBRE_INICIO = "INICIO";

/** El número que declara un `INICIO`, o `null` si su contenido no es sólo un número de cuatro cifras. */
export function parseInicio(contenido) {
  const t = String(contenido ?? "").trim();
  return RE_MARCADOR.test(t) ? Number(t) : null;
}

/**
 * El CONTENIDO de un marcador es EXACTAMENTE el nombre del archivo del recibo.
 *
 * Acepta mayúsculas porque el corpus YA las tiene (0024/0025/0026 son `noRed-…`) y renombrar
 * un recibo citado está fuera de alcance. Para los recibos NUEVOS el CLI aprieta más
 * (`slugValido`, minúsculas): el registro se lee permisivo y se escribe estricto.
 */
export const RE_ENTRADA = /^(\d{4})-[A-Za-z0-9][A-Za-z0-9-]*\.md$/;

/** El mismo filtro que usan `self-audit` y `sdd-veredicto` para decir "esto es un recibo". */
export const RE_ARCHIVO_RECIBO = /^\d{4}-.*\.md$/;

/**
 * La línea centinela del registro VIEJO (`receipts/REGISTRO.md`). Se conserva para el GUARD DE
 * TRANSICIÓN: una rama abierta antes de este cambio sigue anexando ahí, su línea fusiona
 * limpio (nadie más toca ese fichero) y el recibo se quedaría sin marcador. Ver
 * `registroViejoConEntradas`.
 */
export const CENTINELA = "<!-- Los recibos se anexan debajo de esta línea, en orden. -->";

/** Marcadores que git deja al no poder fusionar. Committearlos es rojo, no una resolución. */
const RE_MARCA_CONFLICTO = /^(<{7}|>{7})(\s|$)/m;

/**
 * Lee los marcadores del directorio. PURO: el `readdir`/`readFile` los hace quien llama.
 *
 * @param {{nombre:string, contenido:string}[]} marcadores
 * @returns {{claims:{numero:number, nombre:string, archivo:string}[],
 *            malformados:{nombre:string, motivo:string}[], marcasDeConflicto:number}}
 */
export function parseMarcadores(marcadores) {
  const claims = [];
  const malformados = [];
  let marcasDeConflicto = 0;

  for (const { nombre, contenido } of marcadores ?? []) {
    if (!RE_MARCADOR.test(nombre)) {
      malformados.push({ nombre, motivo: "el nombre de un marcador es el número y nada más (NNNN)" });
      continue;
    }
    const texto = String(contenido ?? "");
    if (RE_MARCA_CONFLICTO.test(texto)) {
      marcasDeConflicto += 1;
      continue;
    }
    const archivo = texto.trim();
    const m = RE_ENTRADA.exec(archivo);
    if (!m) {
      malformados.push({ nombre, motivo: "el contenido no es el nombre de un recibo" });
      continue;
    }
    // El número del NOMBRE y el del CONTENIDO tienen que ser el mismo, o el marcador estaría
    // reservando un número y apuntando a otro — dos hechos distintos en un solo fichero.
    if (Number(m[1]) !== Number(nombre)) {
      malformados.push({ nombre, motivo: `el contenido reclama ${m[1]} y el marcador se llama ${nombre}` });
      continue;
    }
    claims.push({ numero: Number(nombre), nombre, archivo });
  }
  return { claims, malformados, marcasDeConflicto };
}

/** Agrupa por clave y devuelve sólo las claves que aparecen más de una vez. */
function duplicados(items, claveDe, valorDe) {
  const porClave = new Map();
  for (const it of items) {
    const k = claveDe(it);
    if (!porClave.has(k)) porClave.set(k, []);
    porClave.get(k).push(valorDe(it));
  }
  return [...porClave.entries()]
    .filter(([, valores]) => valores.length > 1)
    .map(([clave, valores]) => ({ clave, valores: [...valores].sort() }))
    .sort((a, b) => String(a.clave).localeCompare(String(b.clave)));
}

/**
 * Audita los marcadores contra los recibos que hay en disco. PURO.
 *
 * @param {{marcadores:{nombre:string,contenido:string}[], archivos:string[],
 *          hayDirectorio?:boolean, registroViejo?:string|null}} arg
 *   `marcadores` = contenido de `receipts/registro/`; `archivos` = `readdirSync("receipts")`;
 *   `registroViejo` = texto de `receipts/REGISTRO.md` (o `null` si no está).
 * @returns objeto con un motivo por clase de rotura y `ok` sólo si TODOS están vacíos.
 */
export function auditarRegistro({ marcadores, archivos, hayDirectorio = true, registroViejo = null }) {
  const p = parseMarcadores(marcadores);
  const recibos = (archivos ?? []).filter((f) => RE_ARCHIVO_RECIBO.test(f)).sort();

  const registrados = new Set(p.claims.map((c) => c.archivo));
  const enDisco = new Set(recibos);

  const aud = {
    total: p.claims.length,
    sinDirectorio: !hayDirectorio,
    marcasDeConflicto: p.marcasDeConflicto,
    malformados: p.malformados,
    // Dos marcadores con el mismo número no pueden existir (misma ruta), pero dos marcadores
    // DISTINTOS pueden apuntar al mismo recibo. Eso sí hay que cazarlo.
    reciboConDosMarcadores: duplicados(p.claims, (c) => c.archivo, (c) => c.nombre).map((d) => ({
      archivo: d.clave,
      marcadores: d.valores,
    })),
    duplicadosEnDisco: duplicados(recibos, (f) => f.slice(0, 4), (f) => f).map((d) => ({
      numero: Number(d.clave),
      archivos: d.valores,
    })),
    sinRegistrar: recibos.filter((f) => !registrados.has(f)),
    fantasmas: p.claims.map((c) => c.archivo).filter((f) => !enDisco.has(f)),
    registroViejoConEntradas: entradasDelRegistroViejo(registroViejo),
  };
  aud.ok =
    !aud.sinDirectorio &&
    aud.marcasDeConflicto === 0 &&
    aud.malformados.length === 0 &&
    aud.reciboConDosMarcadores.length === 0 &&
    aud.duplicadosEnDisco.length === 0 &&
    aud.sinRegistrar.length === 0 &&
    aud.fantasmas.length === 0 &&
    aud.registroViejoConEntradas.length === 0;
  return aud;
}

/**
 * GUARD DE TRANSICIÓN. Devuelve las líneas que quedaron debajo del centinela de
 * `receipts/REGISTRO.md`, que a partir de hoy tiene que estar VACÍO debajo.
 *
 * Por qué hace falta: una rama abierta antes de este cambio acuña con el CLI viejo, o sea
 * anexa una línea ahí y NO escribe marcador. Como nadie más toca ese fichero, su línea fusiona
 * LIMPIO y el recibo entraría sin número reclamado. Acá se pone rojo, con la línea nombrada.
 */
export function entradasDelRegistroViejo(texto) {
  if (texto == null) return [];
  const lineas = String(texto).split("\n");
  const idx = lineas.findIndex((l) => l.trim() === CENTINELA);
  if (idx === -1) return [];
  return lineas.slice(idx + 1).map((l) => l.trim()).filter((l) => l !== "");
}

/**
 * Los motivos en texto, uno por clase rota. Leak-safe (nombres de recibo y números).
 * Vacío ⇔ `aud.ok`. Un motivo NOMBRA qué recibos, para que la corrección no requiera adivinar.
 */
export function motivosDeAlarma(aud) {
  const m = [];
  if (aud.sinDirectorio) m.push(`sin-directorio: falta receipts/${DIR_MARCADORES}/ (ahí se acuña el número)`);
  if (aud.marcasDeConflicto) m.push(`marca-de-conflicto: ${aud.marcasDeConflicto} marcador(es) de git sin resolver`);
  for (const f of aud.malformados) m.push(`marcador-malformado: ${f.nombre} — ${f.motivo}`);
  for (const d of aud.reciboConDosMarcadores) m.push(`recibo-con-dos-marcadores: ${d.archivo} → ${d.marcadores.join(" + ")}`);
  for (const d of aud.duplicadosEnDisco) m.push(`numero-duplicado-en-disco: ${pad(d.numero)} → ${d.archivos.join(" + ")}`);
  for (const f of aud.sinRegistrar) m.push(`recibo-sin-registrar: ${f} (sin su marcador en receipts/${DIR_MARCADORES}/)`);
  for (const f of aud.fantasmas) m.push(`registro-fantasma: ${f} (marcador sin archivo)`);
  for (const l of aud.registroViejoConEntradas) m.push(`registro-viejo-con-entradas: ${l} (acuñado con el CLI anterior; falta su marcador)`);
  return m;
}

/** `7` → `"0007"`. Un solo lugar que decide el ancho del número. */
export function pad(numero) {
  return String(numero).padStart(4, "0");
}

/**
 * El siguiente número libre, DERIVADO de los números ya RECLAMADOS. Nadie lo teclea.
 *
 * Sale del máximo +1 y no del conteo: si algún día falta un número, contar lo REUSARÍA. Los
 * números que entran acá son la UNIÓN de los del árbol local y los de las ramas hermanas que
 * el repo ya conoce (ver `registro-disco.mjs`) — esa unión es lo que hace que dos entregas
 * vivas a la vez acuñen números DISTINTOS en vez del mismo.
 *
 * LA DIRECCIÓN DEL ERROR NO ES SIMÉTRICA, y por eso ver de más es seguro: una rama hermana
 * que se abandona deja un HUECO (su número no se reusa), y un hueco no cuesta nada —
 * `monotónico` no es `dense`, y el máximo +1 lo salta sin enterarse. No verla, en cambio,
 * produce un DUPLICADO, que cuesta una reconciliación. Por eso se mira de más, jamás de menos.
 *
 * @param {Iterable<number>} numeros
 */
export function siguienteNumero(numeros) {
  let max = 0;
  for (const n of numeros ?? []) {
    const v = typeof n === "number" ? n : Number(n);
    if (Number.isInteger(v) && v > max) max = v;
  }
  return pad(max + 1);
}

/** El nombre del marcador de un número. Un solo lugar arma la ruta que git va a arbitrar. */
export function nombreDeMarcador(numero) {
  const n = pad(numero);
  if (!RE_MARCADOR.test(n)) throw new Error(`registro-recibos: número de recibo inválido: ${numero}`);
  return n;
}

/** El texto exacto del marcador (con su salto). Lleva el slug: es lo que hace chocar al duplicado. */
export function contenidoDeMarcador(archivo) {
  if (!RE_ENTRADA.test(archivo)) throw new Error(`registro-recibos: nombre de recibo inválido: ${archivo}`);
  return `${archivo}\n`;
}

/**
 * El slug se normaliza acá y no en el CLI: el marcador y el nombre del archivo tienen que
 * salir de la MISMA cadena, o el cruce archivo↔marcador falla por una mayúscula.
 */
export function slugValido(slug) {
  return typeof slug === "string" && /^[a-z0-9][a-z0-9-]*$/.test(slug);
}

/**
 * El stub que escribe `recibo nuevo`. Está acá, y no en el CLI, para poder TESTEAR que sale
 * INVALID: un stub sin llenar tiene que ponerse rojo en `self-audit`, no pasar por válido.
 *
 * Por eso `clauses:` y `code_sha:` van SIN valor (ni siquiera `[]` ni un comentario en la
 * misma línea: el parser del harness lee cualquier cosa a la derecha como valor y el recibo
 * pasaría). El comentario va en su propia línea, que el frontmatter ignora.
 *
 * `code_sha` no se adivina desde HEAD: el sha correcto es el del commit de CÓDIGO (el padre),
 * y rellenarlo sería inventar la evidencia que el recibo existe para citar.
 */
export function stubDeRecibo(numero, slug) {
  return [
    "---",
    `receipt: ${numero}`,
    "# clauses: OBLIGATORIO — qué cláusula(s) verifica. Sin valor, el recibo sale INVALID.",
    "clauses:",
    "# code_sha: el commit de CÓDIGO verificado (el PADRE), no el de este commit.",
    "code_sha:",
    "verifier: code",
    "---",
    "",
    `# ${numero} — ${slug.replace(/-/g, " ")}`,
    "",
    "## red",
    "",
    "## green",
    "",
    "## note",
    "",
  ].join("\n");
}
