// lenguaje-claro — la lista CERRADA de palabras que no llegan a una persona, y el juez que la corre.
//
// Una pantalla de uso diario habla como el capitán: sin comandos, sin nombres de almacenamiento y sin
// glifos que no dicen qué son. Lo que sólo entiende quien mantiene la app va plegado en un bloque marcado `data-mantenimiento`
// (al final de «Tu registro» y en «Aparatos»), y sólo ahí puede nombrarse un comando.
//
// Vocabulario interno de specs y documentos NO está aquí: este juez lee lo que se RENDERIZA, no lo que
// se escribe en el repositorio. La prueba corre `juzgarPagina` sobre cada estado sintético
// (`tests/herramientas/app-local-sintetica.mjs`).

/** Cada entrada: qué patrón no puede llegar a una persona y qué decir en su lugar; con `enPagina`, sólo se juzga la página cuyo HTML lo cumple. */
export const PALABRAS_QUE_NO_LLEGAN = Object.freeze([
  { id: "comando", patron: /\bsh\s+ops\/|\bnode\s+scripts\//i, decir: "el paso en palabras («abre la app», «pídelo en la Mac»)" },
  { id: "terminal", patron: /\b(?:en|a|desde)\s+la\s+terminal\b|\bterminal\s+de\s+la\s+Mac\b/i, decir: "la acción de la app; el comando va en el bloque de mantenimiento" },
  { id: "ledger", patron: /\bledger\b/i, decir: "«tus movimientos» o «el libro»" },
  { id: "hueco-no-cero", patron: /\bhueco,?\s+no\s+(?:un\s+)?cero\b/i, decir: "«sin dato, no es cero»" },
  { id: "enrolar", patron: /\benrol\w*/i, decir: "«vincular» o «emparejar» el aparato" },
  { id: "modelo-v5", patron: /\bmodelo\s+v\d+\b/i, decir: "nada: la versión del modelo no le sirve a quien mira" },
  { id: "cobertura-ciega", patron: /\bcobertura\s+(?:queda\s+)?cieg[ao]\b|\bcieg[ao]\s+hasta\b/i, decir: "«no sé hasta dónde llegan tus estados»" },
  { id: "fuentes-sin-leer", patron: /\bfuentes\s+(?:de\s+tu\s+registro\s+)?(?:sin|por)\s+leer\b/i, decir: "«datos de tu registro por confirmar»" },
  { id: "codigo-de-decision", patron: /(?<![\p{L}\d-])D(?:-[A-Z]\d?|\d{1,2})(?![\p{L}\d-])/u, decir: "nada: la regla se dice en palabras, sin el código de la decisión que la fijó" },
  { id: "version-futura", patron: /\(v\d+:/i, decir: "lo que falta, sin la versión que lo traerá" },
  { id: "clave-de-maquina", patron: /(?<![\p{L}\d-])[a-z]{2,}(?:-[a-z]{2,}){2,}:/u, decir: "el nombre de la cifra («Abono extra al mes»)" },
  { id: "pull-request", patron: /(?<![\p{L}\d])(?:PRs?|[Pp]ull [Rr]equests?)(?![\p{L}\d])/u, decir: "lo que falta, sin el cambio de código que lo traerá" },
  { id: "fecha-cruda", patron: /(?<![\p{L}\d-])20\d\d-\d\d(?:-\d\d)?(?![\p{L}\d-]|\.\p{L})/u, decir: "la fecha en palabras («3 de octubre», «octubre de 2026»)" },
  { id: "clave-snake", patron: /(?<![\p{L}\d_])[a-z]{2,}(?:_[a-z]+)+(?![\p{L}\d_])/u, decir: "el nombre de la cifra o del paso en palabras («gasto fijo»)" },
  { id: "referencia-interna", patron: /(?<![\p{L}\d])(?:FIC|FINC|FC|SCR|SPEC)-\d+(?![\p{L}\d])|(?<![\p{L}\d])recibo \d{4}(?![\p{L}\d])/u, decir: "nada: la referencia a la decisión o al registro de trabajo no le sirve a quien mira" },
  // Una tabla del libro se llama con la palabra sin tilde; escrita con tilde, «transacción» sí es de la persona.
  { id: "tabla-del-libro", patron: /(?<![\p{L}\d])(?:transaccion|asercion|verificacion|declaracion|categorizacion)(?![\p{L}\d])/u, decir: "«un estado de cuenta» o «tus movimientos»" },
  { id: "motivo-entre-corchetes", patron: /\[[a-z\d]+(?:-[a-z\d]+)+\]/u, decir: "la glosa del motivo en palabras; la clave queda en un atributo `data-`" },
  // FINC-61: palabras de adentro de finco que «Ya lo pagué», «Tu semana» y las páginas de corrección dejaron de decir.
  { id: "jerga-de-juez", patron: /(?<![\p{L}\d])jue(?:z|ces)(?![\p{L}\d])/iu, decir: "la sección que lo dice («tu agenda de pagos», «tu revisión semanal»)" },
  { id: "jerga-de-cifra", patron: /(?<![\p{L}\d])(?:denominador|derivad[oa]s?)(?![\p{L}\d])/iu, decir: "«calculado» o la base de la cifra en palabras" },
  { id: "abrir-la-puerta", patron: /(?<![\p{L}\d])Abrir la (?:puerta|vista)(?![\p{L}\d])/u, decir: "un botón que nombra el lugar al que lleva («Abrir el tablero»)" },
  { id: "del-modelo", patron: /\(del modelo\)/i, decir: "nada: el origen de la cifra se dice en palabras («para no generar intereses»)" },
  // Page-scoped (`enPagina`): the other screens keep «simular» until their own change.
  { id: "simular-en-pagos", patron: /(?<![\p{L}\d])simul\p{L}*/iu, enPagina: /<title>finco · pagos hechos<\/title>/, decir: "«ver qué cambiaría»; las demás pantallas conservan «simular» hasta su propio cambio" },
  { id: "elegir-referencia", patron: /(?<![\p{L}\d])elegir p\d+:\d+/iu, decir: "«Corregir línea 2 de la página 2»" },
]);

/** Donde un comando SÍ puede nombrarse: lo que queda para quien mantiene, plegado y marcado (al final de «Tu registro» y en «Aparatos»). */
export const MARCA_MANTENIMIENTO = "data-mantenimiento";

/** Frases como máximo en un estado vacío o de error: qué pasó y el paso que sigue. */
export const FRASES_MAXIMAS = 2;

const ENTIDADES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#124;": "|" };
const desescapar = (s) => s.replace(/&(?:amp|lt|gt|quot|#39|#124);/g, (m) => ENTIDADES[m]);
const compactar = (s) => s.replace(/\s+/g, " ").trim();

function sinMantenimiento(html) {
  const abre = new RegExp(`<details\\b[^>]*\\b${MARCA_MANTENIMIENTO}\\b[^>]*>`, "g");
  let salida = "", desde = 0;
  for (const m of html.matchAll(abre)) {
    if (m.index < desde) continue;
    const cierre = html.indexOf("</details>", m.index);
    salida += html.slice(desde, m.index) + " ";
    desde = cierre < 0 ? html.length : cierre + "</details>".length;
  }
  return salida + html.slice(desde);
}

/** El texto que ve una persona: sin hojas de estilo, scripts ni comentarios, con lo que lee un lector de pantalla. */
export function textoVisible(html, { conMantenimiento = false } = {}) {
  const base = conMantenimiento ? html : sinMantenimiento(html);
  const atributos = [...base.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]).join(" . ");
  const cuerpo = base.replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script)\b[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ");
  return compactar(desescapar(`${cuerpo} . ${atributos}`));
}

/** ⊘ dice qué es: lleva una palabra pegada, un nombre accesible (aria-label o title) o una leyenda `⊘ = …`. */
export function glifosSinPalabras(html) {
  const base = sinMantenimiento(html).replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script)\b[\s\S]*?<\/\1>/g, " ");
  const malos = [];
  for (const m of base.matchAll(/⊘/g)) {
    const detras = base.slice(m.index + 1, m.index + 200);
    // El glifo suele ir en su propio <span aria-hidden> y las palabras justo después, en el mismo renglón.
    const mismoTexto = detras.replace(/^(?:\s|<\/?(?:span|b|em|strong|i)\b[^>]*>)+/, "").split("<")[0];
    if (/^\s*(?:\([^)]*\)\s*)?=/.test(mismoTexto) || /^\s*\p{L}{2}/u.test(mismoTexto)) continue;
    const antes = base.slice(0, m.index);
    const etiqueta = antes.slice(antes.lastIndexOf("<"));
    if (/(?:aria-label|title)="[^"]*\p{L}{3}[^"]*"/u.test(etiqueta)) continue;
    malos.push(compactar(desescapar(base.slice(Math.max(0, m.index - 50), m.index + 20).replace(/<[^>]+>/g, " "))));
  }
  return malos;
}

const ABRE_BLOQUE = /<([a-z0-9]+)\b[^>]*(?:role="alert"|class="[^"]*\b(?:vacio|marca-hueco|sus-vacio|gas-vacio)\b[^"]*")[^>]*>/g;

/** Los bloques de estado vacío o de error de una página: su HTML interior, con el cierre de la misma etiqueta. */
function bloquesDeEstado(html) {
  const base = sinMantenimiento(html);
  const bloques = [];
  for (const m of base.matchAll(ABRE_BLOQUE)) {
    const etiqueta = m[1];
    const abre = new RegExp(`<${etiqueta}\\b`, "g");
    const cierra = new RegExp(`</${etiqueta}>`, "g");
    let nivel = 1, pos = m.index + m[0].length;
    for (;;) {
      abre.lastIndex = cierra.lastIndex = pos;
      const a = abre.exec(base), c = cierra.exec(base);
      if (!c) { pos = base.length; break; }
      if (a && a.index < c.index) { nivel++; pos = a.index + 2; continue; }
      if (--nivel === 0) { pos = c.index; break; }
      pos = c.index + 2;
    }
    bloques.push(base.slice(m.index, pos));
  }
  return bloques;
}

/** Frases de un texto: se corta en punto, cierre de pregunta o exclamación seguidos de mayúscula o signo de apertura. */
export function frasesDe(texto) {
  const t = compactar(texto.replace(/^[✗⚠↻⊘✓●\s]+/u, ""));
  if (!t) return [];
  return t.split(/(?<=[.!?…])\s+(?=[A-ZÁÉÍÓÚÑ¿¡«(])/u).filter(Boolean);
}

/** Un identificador de máquina (`libro-mas-nuevo-que-el-codigo`) no es una frase: no llega a la persona. */
const CODIGO_DE_MAQUINA = /(?<![\p{L}\d])[a-z]{2,}(?:-[a-z]{2,}){2,}(?![\p{L}\d])/u;

/** Qué le falta a una página para hablar claro. Cada hallazgo: { id, fragmento }. */
export function juzgarPagina(html) {
  const hallazgos = [];
  const texto = textoVisible(html);
  for (const { id, patron, enPagina } of PALABRAS_QUE_NO_LLEGAN) {
    if (enPagina && !enPagina.test(html)) continue;
    const m = patron.exec(texto);
    if (m) hallazgos.push({ id, fragmento: texto.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40) });
  }
  for (const f of glifosSinPalabras(html)) hallazgos.push({ id: "glifo-sin-palabras", fragmento: f });
  for (const b of bloquesDeEstado(html)) {
    const t = textoVisible(b);
    const frases = frasesDe(t);
    if (frases.length > FRASES_MAXIMAS) hallazgos.push({ id: "mas-de-dos-frases", fragmento: t.slice(0, 160) });
    const codigo = CODIGO_DE_MAQUINA.exec(t.replace(/\bhttps?:\S+/g, ""));
    if (codigo) hallazgos.push({ id: "codigo-de-maquina", fragmento: t.slice(0, 160) });
  }
  return hallazgos;
}
