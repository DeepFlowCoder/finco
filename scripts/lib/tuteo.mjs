// tuteo — una sola voz para el capitán: la de México, de tú (D-3 de la auditoría UX, recibo 0316).
// PURO: recibe TEXTO (fuente o salida) y devuelve hallazgos; no toca disco.
//
// POR QUÉ EXISTE. El tablero hablaba de tú («Hoy puedes gastar») y el resto de vos («Marcá las
// que son…», «corrélo solo», «podés elegir otra categoría»). El diseño aprobado pide «Español de
// México, llano y en segunda persona». La prueba (`tuteo.test.mjs`) niega estas formas en lo que
// la app dibuja y en lo que la terminal imprime; los comentarios del código NO se juzgan.
//
// QUÉ ES UNA FORMA DE VOSEO. Tres familias, de lo general a lo nombrado:
//   1. el presente de vos (`tenés`, `podés`, `marcás`, `elegís`): aguda en -ás/-és/-ís; se
//      excluyen lo que no es verbo (`más`, `después`, `país`), el `estás` del tú y el futuro
//      (`podrás`, `verás`), que el tú comparte;
//   2. el imperativo de vos en -á (`marcá`, `mirá`, `usá`): se excluyen el futuro (`será`), el
//      `está` y lo que no es verbo (`acá`, `allá`, `mamá`);
//   3. una lista NOMBRADA para lo que la forma no delata: el imperativo en -é/-í (`corré`,
//      `elegí`, `escribí`), que el pretérito de tú comparte («ya lo pagué»), y los enclíticos sin
//      tilde (`cerrala`, `fijate`). Una forma nueva entra a `IMPERATIVOS_NOMBRADOS`.

/** Agudas en -ás/-és/-ís que NO son voseo (minúsculas, sin puntuación). */
export const AGUDAS_QUE_NO_SON_VOSEO = new Set([
  "más", "además", "jamás", "atrás", "detrás", "demás", "quizás", "compás", "estás", "tomás", "nicolás",
  "después", "través", "interés", "revés", "inglés", "francés", "japonés", "portugués", "cortés",
  "estrés", "marqués", "arnés", "cafés", "bebés", "comités", "andrés", "inés", "pies",
  "país", "maíz", "raíz", "anís", "parís",
]);

/** Agudas en -á que NO son el imperativo de vos. */
export const AGUDAS_EN_A_QUE_NO_SON_VOSEO = new Set([
  "está", "acá", "allá", "ya", "mamá", "papá", "sofá", "panamá", "canadá", "bogotá", "alá",
  "quizá", "dá",
]);

/** Imperativos de vos que la forma sola no delata, y enclíticos sin tilde. */
export const IMPERATIVOS_NOMBRADOS = new Set([
  "vos", "sos",
  "corré", "poné", "hacé", "tené", "volvé", "leé", "traé", "respondé", "escogé", "devolvé", "meté",
  "elegí", "escribí", "abrí", "decí", "salí", "vení", "imprimí", "corregí", "seguí", "pedí", "subí",
  "añadí", "partí", "repetí", "definí", "elegila", "elegilo", "elegilos", "elegilas",
  "corrélo", "corréla", "corrélos", "correlo", "corrélo",
  "cerrala", "cerralo", "cerrá", "fijate", "decime", "mirala", "miralo", "pasalo", "pasala",
  "probalo", "probala", "borralo", "borrala", "abrilo", "abrila", "marcala", "marcalo", "usala", "usalo",
  "anotala", "anotalo", "guardala", "guardalo", "copialo", "copiala", "pegalo", "pegala", "tecleala",
  "teclealo", "revisala", "revisalo", "agregala", "agregalo", "quitala", "quitalo", "dejala", "dejalo",
  "llenala", "llenalo", "apagala", "apagalo", "volvelo", "volvela", "ponela", "ponelo", "hacelo",
  "hacela", "escribilo", "escribila", "pedila", "pedilo", "repetila", "repetilo", "corregila",
  "corregilo", "subila", "subilo", "decilo", "decila", "tenelo", "tenela", "sacala", "sacalo",
  "declaralo", "renombrala", "renombralo", "registralo", "registralos", "descartala", "confirmalo",
  "guardalos", "bendecilo", "movelo", "movelos", "vacialo", "ignoralas", "validalas", "sellalo",
  "marcalos", "retiralas", "miralas", "aplicala", "materializalos", "instalalo", "arreglalo", "pisalo",
  "revisalos", "pausala", "desmarcalo", "quitásela", "andá", "mové", "encendé", "ingerí", "reabrí",
  // el imperativo y el presente en -rá/-rás que el futuro comparte por la forma (verá, negará):
  "mirá", "regenerá", "generá", "compará", "declará", "renombrá", "tirá", "retirá", "calibrá", "esperá",
  "prepará", "separá", "operá", "aclará", "repará", "recuperá", "considerá",
  "mirás", "comparás", "declarás", "considerás", "esperás", "retirás", "tirás", "operás",
]);

const LETRA = "a-záéíóúüñ";
const RE_PALABRA = new RegExp(`[${LETRA}]+`, "giu");

/** ¿Es `palabra` (una sola, cualquier caja) una forma de voseo? */
export function esVoseo(palabra) {
  const p = String(palabra ?? "").toLowerCase();
  if (p.length < 2) return false;
  if (IMPERATIVOS_NOMBRADOS.has(p)) return true;
  // 0. el imperativo de vos con su enclítico, tilde y todo: «mirálo», «corrélo» (el tú: «míralo»).
  if (/^[a-zñü]{2,}[áéí](los?|las?|les?|me|te|nos)$/u.test(p) && p !== "cuáles") return true;
  // 1. presente de vos: aguda en -ás/-és/-ís, con raíz (≥ 2 letras antes).
  if (/^[a-záéíóúüñ]{2,}(ás|és|ís)$/u.test(p)) {
    if (AGUDAS_QUE_NO_SON_VOSEO.has(p)) return false;
    if (/[aeidb]rás$|querrás$/u.test(p)) return false; // el futuro de tú: podrás, verás, sabrás
    if (/[áéíóú].*(ás|és|ís)$/u.test(p)) return false; // dos tildes: no es un verbo conjugado
    return true;
  }
  // 2. imperativo de vos en -á.
  if (/^[a-zñü]{2,}á$/u.test(p)) {
    if (AGUDAS_EN_A_QUE_NO_SON_VOSEO.has(p)) return false;
    if (/[aeidb]rá$|querrá$/u.test(p)) return false; // el futuro: será, podrá, tendrá
    return true;
  }
  return false;
}

/**
 * El texto con sus escapes `\uXXXX` resueltos (también los doblados, `\\u00e1`, de un guion
 * que vive DENTRO de una cadena): «declar\u00e1» se juzga como lo que dibuja, «declará».
 */
export function sinEscapes(texto) {
  return String(texto ?? "").replace(/\\+u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** Las formas de voseo de un texto, en orden de aparición. */
export function formasDeVoseo(texto) {
  const out = [];
  for (const m of sinEscapes(texto).matchAll(RE_PALABRA)) if (esVoseo(m[0])) out.push(m[0]);
  return out;
}

const ANTES_DE_REGEX = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);
const PALABRAS_ANTES_DE_REGEX = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await"]);

/**
 * El TEXTO que un archivo .mjs/.js puede mostrar: el contenido de sus literales de cadena y de
 * plantilla (sin las expresiones `${…}`, que se leen como código). Los comentarios y las regex
 * se saltan. Devuelve `[{texto, linea}]` (línea 1-indexada del inicio del literal).
 */
export function literalesDeJs(src) {
  const s = String(src ?? "");
  const out = [];
  let i = 0;
  let linea = 1;
  let previo = ""; // último carácter significativo fuera de cadenas y comentarios
  let palabraPrevia = "";
  const pila = []; // profundidad de llaves dentro de cada `${` abierto
  const avanza = (c) => { if (c === "\n") linea++; };

  const leerPlantilla = () => {
    // i apunta justo después de la ` (o de la } que cierra un `${`).
    let buf = "";
    let desde = linea;
    while (i < s.length) {
      const c = s[i];
      if (c === "\\") { buf += s.slice(i, i + 2); avanza(s[i + 1]); i += 2; continue; }
      if (c === "`") { out.push({ texto: buf, linea: desde }); i++; previo = "`"; return; }
      if (c === "$" && s[i + 1] === "{") {
        out.push({ texto: buf, linea: desde });
        i += 2; pila.push(0); previo = "{"; return;
      }
      buf += c; avanza(c); i++;
    }
    out.push({ texto: buf, linea: desde });
  };

  while (i < s.length) {
    const c = s[i];
    if (c === "\n" || c === " " || c === "\t" || c === "\r") { avanza(c); i++; continue; }
    if (c === "/" && s[i + 1] === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
    if (c === "/" && s[i + 1] === "*") {
      i += 2;
      while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) { avanza(s[i]); i++; }
      i += 2; continue;
    }
    if (c === "'" || c === '"') {
      const desde = linea;
      let buf = "";
      i++;
      while (i < s.length && s[i] !== c && s[i] !== "\n") {
        if (s[i] === "\\") { buf += s.slice(i, i + 2); i += 2; continue; }
        buf += s[i]; i++;
      }
      i++;
      out.push({ texto: buf, linea: desde });
      previo = c; palabraPrevia = ""; continue;
    }
    if (c === "`") { i++; leerPlantilla(); palabraPrevia = ""; continue; }
    if (c === "/" && (ANTES_DE_REGEX.has(previo) || PALABRAS_ANTES_DE_REGEX.has(palabraPrevia))) {
      i++;
      let clase = false;
      while (i < s.length && s[i] !== "\n") {
        if (s[i] === "\\") { i += 2; continue; }
        if (s[i] === "[") clase = true;
        else if (s[i] === "]") clase = false;
        else if (s[i] === "/" && !clase) break;
        i++;
      }
      i++;
      while (i < s.length && /[a-z]/i.test(s[i])) i++;
      previo = "/r"; palabraPrevia = ""; continue;
    }
    if (pila.length) {
      if (c === "{") pila[pila.length - 1]++;
      else if (c === "}") {
        if (pila[pila.length - 1] === 0) { pila.pop(); i++; leerPlantilla(); palabraPrevia = ""; continue; }
        pila[pila.length - 1]--;
      }
    }
    if (/[A-Za-z0-9_$]/.test(c)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_$]/.test(s[j])) j++;
      palabraPrevia = s.slice(i, j);
      previo = "a";
      i = j; continue;
    }
    previo = c; palabraPrevia = ""; i++;
  }
  return out;
}

/**
 * El TEXTO que un guion .sh puede imprimir: cada renglón sin su comentario (`#` al inicio o tras
 * un espacio, fuera de comillas). Devuelve `[{texto, linea}]`.
 */
export function textoDeSh(src) {
  const out = [];
  String(src ?? "").split("\n").forEach((l, k) => {
    if (k === 0 && l.startsWith("#!")) return;
    let comilla = null;
    let fin = l.length;
    for (let j = 0; j < l.length; j++) {
      const c = l[j];
      if (c === "\\" && comilla !== "'") { j++; continue; }
      if (comilla) { if (c === comilla) comilla = null; continue; }
      if (c === "'" || c === '"') { comilla = c; continue; }
      if (c === "#" && (j === 0 || /\s/.test(l[j - 1]))) { fin = j; break; }
    }
    const texto = l.slice(0, fin);
    if (texto.trim()) out.push({ texto, linea: k + 1 });
  });
  return out;
}

/** Los hallazgos de voseo de un archivo, juzgando sólo lo que puede mostrarse. */
export function voseoEnFuente(src, tipo) {
  const piezas = tipo === "sh" ? textoDeSh(src) : literalesDeJs(src);
  const out = [];
  for (const { texto, linea } of piezas) {
    for (const m of sinEscapes(texto).matchAll(RE_PALABRA)) {
      if (esVoseo(m[0])) out.push({ linea: linea + (texto.slice(0, m.index).match(/\n/g)?.length ?? 0), forma: m[0] });
    }
  }
  return out;
}
