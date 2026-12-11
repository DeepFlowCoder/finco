// pdf-estado/columnas — columnas por encabezado de la tabla.

// SPEC-F2§D1 — el cajón aparte: la fila que el pie NO totaliza, conservada SIN clasificar. El
// juicio vive allá (PURO); acá sólo se le pasan los hechos de la fila con el vocabulario de
// tokens de `tokens.mjs`, que es el único que define qué es un IMPORTE.
import { SECCIONES_CLASIFICABLES } from "../fuera-del-detalle.mjs";
import { agruparFilas } from "./paginas.mjs";
import { normalizarTexto } from "./tokens.mjs";

// ── LAS COLUMNAS DE UNA TABLA CUALQUIERA, LEÍDAS DE SU PROPIO ENCABEZADO (SPEC-F2§D1) ────────
//
// `columnasSantanderDebito` (en `santander-debito.mjs`) resuelve el mismo problema para UNA tabla conocida: busca
// tres etiquetas que sabe de antemano. Esto es el caso general, y hace falta para las tablas que
// el documento imprime DESPUÉS de su pie: ahí no sabemos qué columnas hay — nos las tiene que
// decir el encabezado, que es lo único que las declara.
//
// LO QUE NO SE ESCRIBE ACÁ, Y ES EL PUNTO ENTERO: NI UNA COORDENADA. Los dos números de abajo no
// son posiciones, son HUECOS TIPOGRÁFICOS (cuánto separa una columna de la siguiente, cuánta
// holgura tiene un token contra el borde de la suya). Una `x` escrita sería la medición de hoy
// disfrazada de regla, y el día que el banco mueva la tabla seguiría dando un número — el peor
// fallo posible, porque parece que funciona. Que estos derivados se MUEVEN con el documento es
// lo que fija su test: se corre la página entera y la columna sigue siendo la misma.

/** Hueco máximo entre dos palabras de la MISMA columna del encabezado (pt). No es una posición. */
export const SEPARACION_DE_COLUMNA = 6;

/** Holgura de un token contra el borde de su columna (pt). Tampoco es una posición. */
export const HOLGURA_DE_COLUMNA = 3;

/**
 * Las COLUMNAS que declara un encabezado, derivadas de sus propias palabras. PURA.
 *
 * Se agrupan las palabras cuyos intervalos `[x, x2]` se solapan o distan menos de
 * `SEPARACION_DE_COLUMNA`; el NOMBRE de la columna es lo que queda al leer sus palabras en orden
 * de lectura (arriba-abajo, izquierda-derecha) y normalizar. Un encabezado de tres renglones
 * —`FECHA DE` / `RECEPCIÓN DEL REPORTE` / etc.— da una sola columna por cada bloque vertical,
 * que es lo que el ojo ve y lo que el documento quiso decir.
 *
 * @param {Array<{texto:string, x:number, x2:number, y:number}>} palabras — las del ENCABEZADO
 * @returns {Array<{nombre:string, x:number, x2:number}>} de izquierda a derecha
 */
export function columnasDeEncabezado(palabras, { separacion = SEPARACION_DE_COLUMNA } = {}) {
  const ws = (palabras || [])
    .filter((w) => Number.isFinite(w?.x) && Number.isFinite(w?.x2))
    .slice()
    .sort((a, b) => a.x - b.x);
  const grupos = [];
  for (const w of ws) {
    const u = grupos[grupos.length - 1];
    if (u && w.x <= u.x2 + separacion) {
      u.x2 = Math.max(u.x2, w.x2);
      u.palabras.push(w);
    } else {
      grupos.push({ x: w.x, x2: w.x2, palabras: [w] });
    }
  }
  return grupos.map((g) => ({
    nombre: normalizarTexto(
      g.palabras.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x)).map((w) => w.texto).join(" "),
    ),
    x: g.x,
    x2: g.x2,
  }));
}

/**
 * La columna que el encabezado llamó así. FAIL-CLOSED: si DOS columnas responden al mismo
 * nombre, no se elige ninguna — una etiqueta que responde por dos columnas lee el número de la
 * equivocada, en silencio, que es la misma clase de fallo que `alias-ambiguo-al-acortar`.
 */
export function columnaLlamada(columnas, re) {
  const hits = (columnas || []).filter((c) => re.test(c.nombre));
  return hits.length === 1 ? hits[0] : null;
}

/** ¿Este token cae bajo esta columna? Solape de intervalos con su holgura, nada más. */
export function caeEnLaColumna(col, w, holgura = HOLGURA_DE_COLUMNA) {
  return w.x2 > col.x - holgura && w.x < col.x2 + holgura;
}

/**
 * ¿Este renglón FUNDE dos columnas que ya estaban separadas? PURA.
 *
 * Agregar palabras a un encabezado sólo puede ENGORDAR sus columnas o estrenar otras: las
 * palabras viejas siguen ahí, así que cada columna vieja queda contenida en exactamente una
 * nueva. Que una nueva contenga DOS viejas es entonces la firma EXACTA de una fusión — y hay que
 * mirar la contención, no el conteo: un renglón que funde dos columnas y estrena una tercera
 * deja el total igual y habría pasado inadvertido.
 */
function fundeColumnas(antes, despues) {
  return despues.some((d) => antes.filter((a) => a.x >= d.x && a.x2 <= d.x2).length > 1);
}

/**
 * EL ENCABEZADO DE LA TABLA: los renglones de arriba de la fila de datos que declaran SUS
 * columnas, y ni uno más. PURA.
 *
 * Se sube renglón a renglón desde la fila de datos y se para ante el primero que FUNDA dos
 * columnas ya declaradas. No es un recorte ni una medida: es lo que un encabezado ES. Un
 * encabezado SEPARA columnas —ése es todo su trabajo—, mientras que el mobiliario del papel (la
 * cabecera con el número de cuenta y el folio de página, el pie con las notas) las CRUZA, porque
 * es texto que no pertenece a ninguna. La distinción la entrega el documento en su propia
 * tipografía, así que acá no se escribe ni un punto: una banda de N pt sería la medición de hoy
 * disfrazada de regla, el mismo canje que `fuera-del-detalle.mjs` se prohíbe para la columna
 * MONTO y que `columnasDeEncabezado` se prohíbe para las `x`.
 *
 * PARAR ES LA DIRECCIÓN SEGURA: lo ya acumulado son las columnas FINAS, y pararse de más cuesta
 * un renglón de encabezado. No pararse cuesta un mapa que lee el número de la columna
 * equivocada sin que nadie se entere, que es el fallo que este módulo entero existe para evitar.
 *
 * EXPORTADA para que el SONDEO (`lib/sondeo-credito.mjs`) lea el encabezado del detalle con la
 * MISMA definición que usa el cajón de §D1. Un instrumento que derivara sus columnas por su
 * cuenta mediría un encabezado que el lector no ve, y su respuesta no diría nada sobre por qué
 * el lector captura de menos. Exportarla no cambia ni una lectura: es la misma función.
 */
export function encabezadoDeLaTabla(filas, tope, idx) {
  const palabras = [];
  let columnas = [];
  for (let j = idx - 1; j >= tope; j--) {
    const candidatas = columnasDeEncabezado(palabras.concat(filas[j]));
    if (fundeColumnas(columnas, candidatas)) break;
    palabras.push(...filas[j]);
    columnas = candidatas;
  }
  return palabras;
}

/**
 * SPEC-F2§D1 — LA SECCIÓN A LA QUE PERTENECE UNA FILA, tal como el documento la declaró.
 *
 * SON DOS PREGUNTAS CON DOS ALCANCES DISTINTOS, y contestarlas con uno solo fue el defecto:
 *
 *   · ¿DE QUÉ TABLA ES ESTA FILA? → la contesta el TÍTULO, y se busca hacia atrás CRUZANDO
 *     PÁGINAS hasta el piso. Una sección no siempre cabe en una página: el banco imprime el
 *     título al pie de una y el renglón de datos al principio de la siguiente, y eso pasa en 2
 *     de los 3 meses reales que tienen sección (informe `finanzas-cajon-no-clasifica-en-real`).
 *     Buscándolo sólo dentro de la página del dato se devolvía `null`, o sea el instrumento
 *     diciendo "no se puede saber" sobre algo que el documento SÍ declara — una afirmación sobre
 *     el lector disfrazada de afirmación sobre el papel, la misma clase de motivo falso del
 *     recibo 0121.
 *
 *   · ¿CON QUÉ COLUMNAS SE LEE? → la contesta el ENCABEZADO, y ahí el alcance se ESTRECHA en vez
 *     de ensancharse. Es la mitad que carga el peso: cruzando el salto, "todo lo que hay entre el
 *     título y la fila" incluye el PIE de la página anterior y la CABECERA de la siguiente, y
 *     `columnasDeEncabezado` los funde con las columnas de verdad (medido sobre el documento
 *     real: las SEIS colapsan en TRES, y `MONTO` pasa de 25 pt a 58 pt porque el folio de página
 *     cae a menos de un hueco de columna a su derecha). Sobre el documento QUIETO ese mapa sucio
 *     devuelve el mismo número correcto — por eso no se nota, y por eso el falsador corre el
 *     documento en vez de mirarle la salida.
 *
 * El encabezado se lee SIEMPRE en la página de la fila de datos, y desde ahí hacia arriba: una
 * tabla encabeza donde imprime sus datos. Si el banco partiera el encabezado del lado de allá del
 * salto, acá no se encuentra y el renglón queda `no-establecida` NOMBRADA — la salida
 * fail-closed de siempre. No se busca del otro lado por la misma razón que no se inventa la
 * banda: no está medido que ocurra, y el arreglo especulativo es el que después nadie puede
 * falsar.
 *
 * `limite` es el pie que cerró el detalle: el PISO de la búsqueda del título, ahora en sus DOS
 * coordenadas. Sin él una fila de la sección de aclaraciones podría "encontrar" un título que
 * vive antes del pie, o sea de otra tabla. `null` ⇒ no se cruza ninguna página: sin pie declarado
 * no hay suelo, y buscar hacia atrás sin suelo es exactamente lo que el piso evita.
 *
 * @param {Array<{numero:number, palabras:Array<object>}>} paginas — el documento entero
 * @param {number} pagina — `numero` de la página donde está la fila de datos
 * @param {number} idx — índice de la fila de datos dentro de su página
 * @param {{pagina:number, fila:number}|null} limite — el pie del detalle
 * @returns {{titulo:string, columnas:Array<{nombre,x,x2}>}|null}
 */
export function seccionDeLaFila(paginas, pagina, idx, limite = null) {
  const filasDe = (n) => {
    const pg = (paginas || []).find((p) => p.numero === n);
    return pg ? agruparFilas(pg.palabras) : [];
  };
  const enLaPagina = filasDe(pagina);
  const hasta = limite ? limite.pagina : pagina;
  for (let p = pagina; p >= hasta; p--) {
    const filas = p === pagina ? enLaPagina : filasDe(p);
    const piso = limite && p === limite.pagina ? limite.fila : 0;
    for (let j = (p === pagina ? idx : filas.length) - 1; j >= piso; j--) {
      const titulo = normalizarTexto(filas[j].map((w) => w.texto).join(" "));
      if (!SECCIONES_CLASIFICABLES.some((s) => s.titulo.test(titulo))) continue;
      // El TECHO del encabezado: el título cuando comparte página con el dato, y el borde de la
      // página cuando el título quedó del otro lado del salto.
      const tope = p === pagina ? j + 1 : 0;
      return { titulo, columnas: columnasDeEncabezado(encabezadoDeLaTabla(enLaPagina, tope, idx)) };
    }
  }
  return null;
}
