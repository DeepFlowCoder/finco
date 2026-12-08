// plan-de-carga — de "47 documentos en disco sin cargar" a líneas que se pueden PEGAR.
//
// EL DEFECTO QUE CIERRA, y es el mismo que ya cerraron `ops/verificar.sh`, `ops/dev/senalar-ocr.sh`
// y `ops/formulario.sh`. La invocación real de la ingesta mide más de 100 caracteres:
//
//     node scripts/ingesta-pdf.mjs --file data/estados_cuenta/bbva/2025-12.pdf \
//          --institucion bbva --periodo 2025-12
//
// La terminal del capitán mide ~56 columnas, así que al pegarla zsh recibe un salto DE VERDAD
// y corre DOS comandos — el primero truncado y el segundo basura. Con `verificar` eso dejó 16
// huecos abiertos meses; acá bloquea 47 documentos, y por eso sus tableros miran poco más de
// una cuarta parte de su vida financiera. Cada documento sale como UNA línea corta
// (`LIMITE_COLUMNAS`) y la línea larga la arma `ops/cargar.sh`.
//
// ESTO PREDICE, NO DECIDE. `ingesta-pdf` sigue siendo la única autoridad sobre si un estado
// entra: perfil, aserción de saldo, cuadre contra totales, dedup y congelado se evalúan ahí,
// sobre los bytes. Acá sólo se decide qué OFRECER, y con los MISMOS predicados que la ingesta
// usa (`resolverPerfil` → `perfil.esMovimiento`, `asertivo`, `politicaDeGenericoResuelto`), en
// el mismo orden — no una copia de la lógica, los mismos tres guards. Si esta predicción se
// equivoca, la ingesta rechaza RUIDOSO y no escribe nada: el plan no puede causar una mala
// escritura, sólo hacer perder un intento. Por eso puede vivir del lado de la lectura.
//
// EL CARRIL DEL OCR (`porOcr`). Un PDF de IMAGEN no se puede leer con el lector de texto, y así
// llegan 43 de los 47 documentos del capitán: quedaban listados como una cifra con un motivo y
// SIN salida. Ahora salen con su línea —`sh ops/cargar.sh ocr <emisor> <mes>`— y eso NO afloja
// la doctrina, porque lo que la sostiene es que el OCR sea un acto ESCRITO:
//   · no hay default, no hay respaldo silencioso cuando la capa de texto falla, y `--tsv`
//     (lo que consume `ops/cargar.sh todo`) sigue emitiendo SÓLO `ingeribles` — una tanda que
//     OCReara sola convertiría archivos ilegibles en datos plausibles, de a decenas;
//   · el juez no cambia: perfil, aserción, CUADRE contra los totales del propio estado, dedup y
//     congelado se evalúan igual sobre lo leído, y el saldo NO nace verificado (`lectura-por-ocr`);
//   · sólo se ofrece la puerta cuando el OCR es LO ÚNICO que falta (`motivoTrasElOcr`).
//
// PURO: no toca disco ni base. Entran metadatos (carpeta, nombre, forma del PDF), salen
// etiquetas y comandos. Se testea con fixtures sintéticas, sin un solo PDF real.
//
// LEAK-SAFE: acá adentro no entra ni una cifra. La RUTA sí viaja —la ingesta la necesita— pero
// sale sólo por `plan-item`, la línea TSV que consume `ops/cargar.sh` en la terminal del
// capitán. El plan IMPRESO nunca muestra un nombre de archivo: cuenta, mes y motivo alcanzan.

import { resolverPerfil, politicaDeGenericoResuelto, bancoDeInstitucion } from "./perfil-de-artefacto.mjs";
// El ancho de la terminal del capitán es UN hecho sobre UNA terminal, y ya está medido y
// justificado en `plan-verificacion.mjs`. Una segunda copia de la constante y del guard
// derivaría: un plan entraría y el otro no, sin que nadie lo note.
import { LIMITE_COLUMNAS } from "./plan-verificacion.mjs";
export { LIMITE_COLUMNAS, lineasQueExceden } from "./plan-verificacion.mjs";

/**
 * El prefijo de toda línea corta. Está acá y no interpolado en cada sitio para que el sabotaje
 * del guard sea UN token: alargá esta cadena y los tests de longitud caen.
 */
export const INVOCACION = "sh ops/cargar.sh";

/**
 * El prefijo de la línea de SEÑALAR un perfil. Está acá, una vez, por la misma razón que
 * `INVOCACION`: el guard de columnas manda sobre lo que se emite, y un prefijo largo lo tira.
 * `ver` es el primer paso (perfila el emisor en formas y conteos, cero contenido); con esa
 * salida se ESCRIBE el perfil con su bloque de totales, que es lo que destraba a los detenidos
 * por `perfil-sin-asercion`.
 */
export const INVOCACION_SENALAR = "sh ops/dev/senalar-ocr.sh";

/**
 * El token que el capitán TECLEA para pedir el camino del OCR. Está acá, una vez, porque lo
 * comparten el comando que se emite (`comandoDeCarga`) y el resolutor que lo atiende
 * (`itemDelPlan`): dos copias se separan, y la que se queda atrás resuelve el otro documento.
 *
 * ES UNA PALABRA QUE SE ESCRIBE, y ésa es la garantía entera: el OCR no tiene default, no
 * tiene respaldo silencioso cuando la capa de texto falla, y no hay una tanda que lo corra.
 */
export const VIA_OCR = "ocr";

/** Las dos vías por las que un documento puede entrar. Nada fuera de acá resuelve. */
export const VIAS = new Set(["pegar", VIA_OCR]);

/**
 * Por qué un documento en disco NO se ofrece para pegar. Cada motivo es un tipo de trabajo
 * distinto — meterlos en un solo "no se puede" haría que se confundan, y el capitán no sabría
 * cuál de los 47 depende de él y cuál de nosotros.
 */
export const MOTIVOS = {
  "sin-periodo-en-el-nombre":
    "el nombre no dice de qué mes es. No se le inventa un mes: se renombra con YYYY-MM adentro.",
  "de-imagen":
    "es un PDF de IMAGEN (capa de texto vacía). Entra SÓLO por OCR, que se pide a mano y de a uno.",
  "legibilidad-desconocida":
    "no se pudo medir si trae capa de texto (¿falta pdftotext?). Sin medirlo no se ofrece.",
  "perfil-sin-lector-de-movimientos":
    "el perfil declara su convención de saldo pero todavía no una silueta de fila calibrada.",
  "perfil-sin-asercion":
    "el perfil no declara el bloque de totales: entraría SIN aserción de saldo ⇒ la ingesta rechaza.",
  "dos-archivos-mismo-mes":
    "hay más de un archivo sin cargar para ese mes y el plan NO elige cuál: ingerir el equivocado es silencioso.",
  "ya-hay-uno-con-capa-de-texto":
    "ese mes ya tiene un archivo legible por texto, y leer el texto SIEMPRE gana sobre una lectura por OCR.",
  "alias-ambiguo-al-acortar":
    "dos carpetas distintas acortan al MISMO alias y NINGUNA se ofrece: un alias que responde por dos cuentas ingiere en la equivocada, en silencio. Renombra una.",
  "alias-no-cabe-en-la-terminal":
    "ni la primera palabra del nombre de la carpeta entra en la línea pegable. Renómbrala más corta.",
};

/** Un segmento de ruta → un token corto y tecleable. `_cuentas` → `cuentas`, "Amex2" → `amex2`. */
function tokenizar(seg) {
  return String(seg || "").trim().toLowerCase().replace(/^_+/, "").replace(/[\s_]+/g, "-");
}

const segmentos = (institucion) =>
  String(institucion || "").split(/[\\/]+/).map((s) => s.trim()).filter(Boolean);

/**
 * El PRESUPUESTO de un alias, en caracteres. DERIVADO de la línea más ancha que este módulo
 * emite —la del carril de OCR, que lleva la palabra `ocr` de más—, nunca escrito a mano: si
 * `INVOCACION` o `VIA_OCR` cambian de largo, el presupuesto cambia solo. Una constante escrita
 * acá se separaría del comando real, y la que se queda atrás emite una línea impegable.
 *
 * Se usa el carril MÁS ANCHO para todos a propósito: un alias que cabe en la línea de OCR cabe
 * en la de siempre, y así el capitán tiene UN nombre por carpeta y no dos según la vía.
 */
export const PRESUPUESTO_ALIAS = LIMITE_COLUMNAS - comandoDeCarga({ alias: "", periodo: "0000-00", via: VIA_OCR }).length;

/**
 * Un token de alias que NO cabe → el prefijo de PALABRAS más largo que sí cabe. `null` si ni la
 * primera palabra entra.
 *
 * DETERMINISTA Y PURO EN EL TOKEN: el mismo nombre largo da siempre el mismo corto, sin mirar
 * qué más hay en el árbol. Eso es lo que lo separa de una abreviatura inventada — `fiesta` sale
 * de `fiesta-rewards` por corte en el separador que `tokenizar` ya puso, no por una tabla de
 * apodos que alguien tendría que mantener.
 *
 * NO TRUNCA A LA MITAD DE UNA PALABRA. `superlargonombre` no se vuelve `superlargon`: eso no es
 * el nombre de nada, y dos carpetas distintas pueden truncar igual sin que se note. Cuando no
 * hay corte posible devuelve `null` y el llamador lo NIEGA con su motivo.
 */
export function acortarAlias(token, presupuesto = PRESUPUESTO_ALIAS) {
  const t = String(token || "");
  if (t.length <= presupuesto) return t;
  let acc = "";
  for (const palabra of t.split("-").filter(Boolean)) {
    const siguiente = acc ? `${acc}-${palabra}` : palabra;
    if (siguiente.length > presupuesto) break;
    acc = siguiente;
  }
  return acc || null;
}

/**
 * Institución (= su ruta relativa bajo `data/estados_cuenta/`) → el ALIAS que el capitán teclea,
 * CON su motivo cuando no hay alias que darle.
 *
 * POR QUÉ NO SE TECLEA LA RUTA: `sh ops/cargar.sh _cuentas/santander 2026-03` mide 43 columnas
 * y se parte al pegarse — el defecto que este módulo existe para cerrar, reintroducido por el
 * nombre de una carpeta.
 *
 * ⚠ EL INVARIANTE CAMBIÓ, y se dice en voz alta porque el que cambia sin decirlo es una trampa
 * para la próxima sesión (SPEC-F2§B11, recibo 0115):
 *
 *     ANTES:  el alias es el ÚLTIMO SEGMENTO de la ruta (o dos, o la ruta entera, si choca).
 *     AHORA:  el alias es el último segmento, **ACORTADO deterministamente si no cabe**, y ÚNICO.
 *
 * Qué lo forzó: con el lector `santander-crédito` puesto, `santander/Fiesta Rewards` deriva
 * `fiesta-rewards` y su línea de OCR mide 43 columnas contra un límite de 40 — así que el plan
 * ENTERO abortaba, incluidos los documentos de otros emisores que no tenían nada que ver. El
 * límite de 40 NO se tocó y no se toca: existe porque la terminal del capitán mide ~56 columnas
 * y una línea partida corre DOS comandos, el segundo basura. Aflojarlo por comodidad es
 * exactamente lo que este repo no hace.
 *
 * Lo que el invariante nuevo conserva es lo único que era portante: el alias sigue DERIVÁNDOSE
 * de la ruta (no es un apodo que alguien elige), sigue siendo estable entre corridas, y sigue
 * siendo ÚNICO o no existe.
 *
 * FAIL-CLOSED ANTE LA COLISIÓN, en los dos escalones y sin excepción:
 *   · dos instituciones que derivan el mismo token suben a los DOS últimos segmentos
 *     (`_cuentas/santander` → `cuentas-santander`), y si siguen chocando, a su ruta entera;
 *   · si DESPUÉS de acortar dos instituciones comparten alias, **ninguna de las dos lo recibe**
 *     (`alias-ambiguo-al-acortar`). Ninguna, ni siquiera la que ya era corta: el capitán teclea
 *     UN token, y si dos carpetas responden a él, `itemDelPlan` resuelve la primera y el estado
 *     entra en la CUENTA EQUIVOCADA, en silencio. Es el peor fallo posible de este sistema, y
 *     por eso acá se prefiere no ofrecer nada;
 *   · si ni la primera palabra cabe, tampoco hay alias (`alias-no-cabe-en-la-terminal`).
 *
 * El guard de columnas (`lineasQueExceden`, en el CLI) SE QUEDA como último respaldo. Con esto
 * puesto no debería dispararse nunca por un alias derivado; el día que se dispare, abortar
 * sigue siendo lo correcto.
 *
 * @param {string[]} instituciones rutas relativas bajo data/estados_cuenta/
 * @returns {Map<string,{alias:string|null, motivo?:string}>}
 */
export function aliasConMotivo(instituciones = []) {
  const unicas = [...new Set(instituciones.map(String))];
  const nivel = (inst, n) => {
    const segs = segmentos(inst);
    const t = segs.slice(Math.max(0, segs.length - n)).map(tokenizar).filter(Boolean).join("-");
    return t || tokenizar(inst) || "(raíz)";
  };
  // Nivel 1 para todas; las que empatan suben a nivel 2. Después una PASADA FINAL sobre el
  // conjunto entero: un alias de nivel 2 puede chocar con uno de nivel 1 ya repartido, y ese
  // choque tardío es justo el que se escapa si sólo se mira dentro de cada nivel.
  const propuesta = new Map();
  const empatanEn = (lista, n) => {
    const c = new Map();
    for (const i of lista) c.set(nivel(i, n), (c.get(nivel(i, n)) || 0) + 1);
    return (i) => c.get(nivel(i, n)) > 1;
  };
  const choca1 = empatanEn(unicas, 1);
  for (const i of unicas) propuesta.set(i, nivel(i, choca1(i) ? 2 : 1));
  const conteo = new Map();
  for (const v of propuesta.values()) conteo.set(v, (conteo.get(v) || 0) + 1);
  // Lo que sigue chocando cae a su ruta entera, sin adivinar.
  const desambiguado = new Map();
  for (const [i, v] of propuesta) desambiguado.set(i, conteo.get(v) === 1 ? v : String(i));

  // ESCALÓN DE ACORTADO. Los dos anteriores ALARGAN para desambiguar; éste ACORTA para que la
  // línea se pueda pegar, y son ejes distintos: por eso corre después y su colisión se cuenta
  // aparte. El acortado en sí NO mira el conjunto (es puro en el token); lo único que lo mira
  // es la negación por choque, que por definición no puede no mirarlo.
  const corto = new Map();
  for (const [i, v] of desambiguado) corto.set(i, acortarAlias(v));
  const conteoCorto = new Map();
  for (const v of corto.values()) if (v != null) conteoCorto.set(v, (conteoCorto.get(v) || 0) + 1);

  const out = new Map();
  for (const [i, v] of corto) {
    if (v == null) out.set(i, { alias: null, motivo: "alias-no-cabe-en-la-terminal" });
    else if (conteoCorto.get(v) > 1) out.set(i, { alias: null, motivo: "alias-ambiguo-al-acortar" });
    else out.set(i, { alias: v });
  }
  return out;
}

/**
 * La proyección de siempre: institución → alias, o `null` si no hay alias que darle. El MOTIVO
 * de ese null vive en `aliasConMotivo`, que es la única que lo deriva — dos derivaciones se
 * separan, y la que se queda atrás ofrece un alias que la otra ya negó.
 *
 * @returns {Map<string,string|null>}
 */
export function aliasDeInstituciones(instituciones = []) {
  const out = new Map();
  for (const [i, v] of aliasConMotivo(instituciones)) out.set(i, v.alias);
  return out;
}

/**
 * ¿Por qué este documento NO se ofrece? `null` = se ofrece.
 *
 * Los tres últimos guards son los MISMOS que corre `ingesta-pdf`, en su orden, vía la única
 * resolución de perfil del sistema. Los dos primeros son de este lado: sin mes no hay
 * `--periodo` que emitir, y un PDF de imagen exige `--ocr`, que por doctrina nunca se activa
 * solo (un batch que OCReara en silencio convertiría archivos ilegibles en datos plausibles).
 */
export function motivoQueDetiene({ periodo, legible, institucion } = {}) {
  if (!periodo) return "sin-periodo-en-el-nombre";
  if (legible === "imagen") return "de-imagen";
  if (legible !== "texto") return "legibilidad-desconocida";
  let r;
  try {
    r = resolverPerfil({ institucion });
  } catch {
    return "perfil-sin-asercion"; // sólo alcanzable por un override inexistente; acá no hay override
  }
  if (typeof r.perfil.esMovimiento !== "function") return "perfil-sin-lector-de-movimientos";
  if (!r.asertivo && politicaDeGenericoResuelto() === "rechazo") return "perfil-sin-asercion";
  return null;
}

/**
 * Un PDF de IMAGEN, ¿entra por OCR, o hay algo MÁS que lo para igual?
 *
 * Se contesta corriendo los MISMOS guards con `legible:"texto"` — o sea: "si este archivo
 * trajera capa de texto, ¿se ofrecería?". No es una segunda lista de condiciones: es la misma
 * función, con el único hecho que el OCR cambia cambiado. Un `hsbc` de imagen se para por su
 * perfil sin totales AUNQUE se le pase el OCR, y ofrecerle una línea sería mandarlo a gastar
 * una corrida de tesseract contra un rechazo seguro.
 *
 * @returns {null|string} null = el OCR alcanza · si no, el motivo que lo para igual.
 */
export function motivoTrasElOcr({ periodo, institucion } = {}) {
  return motivoQueDetiene({ periodo, legible: "texto", institucion });
}

/**
 * La línea PEGABLE de un documento. Sobre estas manda `LIMITE_COLUMNAS`.
 *
 * `via:"ocr"` antepone la palabra que hace del OCR un acto explícito. Que el token viaje DENTRO
 * de la línea que el capitán pega es lo que lo vuelve deliberado: no hay forma de correr el OCR
 * sin haberlo escrito, y no hay forma de escribirlo por accidente.
 */
export function comandoDeCarga({ alias, periodo, via = "pegar" } = {}) {
  const prefijo = via === VIA_OCR ? `${INVOCACION} ${VIA_OCR}` : INVOCACION;
  return `${prefijo} ${alias} ${periodo}`;
}

/**
 * La línea PEGABLE para SEÑALAR un perfil. Sobre estas manda `LIMITE_COLUMNAS` también.
 *
 * `ver <banco>` perfila el emisor (formas y conteos, cero contenido) y es lo ÚNICO de
 * `ops/dev/senalar-ocr.sh` que puede volver entero al agente. Es un acto por PERFIL, no por
 * documento: los 29 de `hsbc` se destraban con UNA línea, no con veintinueve.
 */
export function comandoDeSenalamiento({ emisor } = {}) {
  return `${INVOCACION_SENALAR} ver ${emisor}`;
}

/**
 * Los detenidos por `perfil-sin-asercion`, AGRUPADOS por el perfil que les falta y con la línea
 * para señalarlo. Es lo que convierte un muro de N documentos en un puñado de perfiles: señalar
 * es por PERFIL, no por documento, así que el orden por `desbloquea` dice por cuál empezar.
 *
 * El perfil que falta es `resolverPerfil(...).claveDerivada` (la clave que la ruta deriva y que
 * aún no tiene lector con totales); el `emisor` es el BANCO con el que `ops/dev/senalar-ocr.sh`
 * encuentra la carpeta (`bancoDeInstitucion`), no la clave del lector — `ver santander` encuentra
 * `_cuentas/santander` y `santander/*`, mientras que `ver santander-crédito` no encontraría nada.
 *
 * @returns {Array<{perfil:string, emisor:string, desbloquea:number, comando:string}>}
 *   ordenado por cuántos documentos desbloquea, de más a menos.
 */
export function senalamientoPorPerfil(detenidos = []) {
  const porPerfil = new Map();
  for (const d of detenidos) {
    if (d.motivo !== "perfil-sin-asercion" && d.motivoTrasElOcr !== "perfil-sin-asercion") continue;
    const perfil = resolverPerfil({ institucion: d.institucion }).claveDerivada;
    const emisor = bancoDeInstitucion(d.institucion);
    const e = porPerfil.get(perfil) || { perfil, emisor, desbloquea: 0 };
    e.desbloquea += 1;
    porPerfil.set(perfil, e);
  }
  return [...porPerfil.values()]
    .map((e) => ({ ...e, comando: comandoDeSenalamiento({ emisor: e.emisor }) }))
    .sort((a, b) => b.desbloquea - a.desbloquea || a.perfil.localeCompare(b.perfil));
}

/**
 * Los detenidos por `dos-archivos-mismo-mes`, NOMBRADOS por emisor y mes. Hoy son un número sin
 * salida; acá salen con QUÉ emisor y QUÉ mes tienen el choque, para que el capitán mire esa
 * carpeta y resuelva. El plan NO elige cuál de los dos archivos — ingerir el equivocado es
 * silencioso, y una heurística de "el más nuevo/más grande" es exactamente el fallo que este
 * guard existe para impedir. Lo que se entrega es VISIBILIDAD: emisor, mes y cuántos archivos
 * empatan. La elección es suya.
 *
 * @param {Array} detenidos los de `planDeCarga` (cada uno con `institucion` y `periodo`).
 * @param {Map<string,string>} alias el mapa institución → alias de `aliasDeInstituciones`.
 * @returns {Array<{emisor:string, mes:string, n:number}>} un renglón por (emisor, mes) empatado.
 */
export function empatesPorMes(detenidos = [], alias = new Map()) {
  const porClave = new Map();
  for (const d of detenidos) {
    if (d.motivo !== "dos-archivos-mismo-mes" && d.motivoTrasElOcr !== "dos-archivos-mismo-mes") continue;
    const k = `${d.institucion}\0${d.periodo}`;
    porClave.set(k, [...(porClave.get(k) || []), d]);
  }
  const out = [];
  for (const grupo of porClave.values()) {
    const d = grupo[0];
    out.push({ emisor: alias.get(d.institucion) ?? d.institucion, mes: d.periodo, n: grupo.length });
  }
  return out.sort((a, b) => String(a.emisor).localeCompare(String(b.emisor)) || String(a.mes).localeCompare(String(b.mes)));
}

/**
 * El plan: qué se puede cargar HOY, y qué no y por qué.
 *
 * @param {object} p
 * @param {Array<{cuenta:string, institucion:string, periodo:string|null, ruta:string,
 *                legible:string, ingerido:boolean}>} p.archivos
 *   `cuenta`      identidad de cobertura (`resolverCuenta`) — para MOSTRAR.
 *   `institucion` ruta relativa de la carpeta — lo que la ingesta necesita. NO son lo mismo:
 *                 dos cuentas de débito comparten carpeta y `resolverCuenta` las separa.
 *   `ingerido`    su sha ya está en `estado_cuenta`. Esos NO entran al plan: ya están hechos.
 * @returns {{ingeribles:Array, porOcr:Array, detenidos:Array, porMotivo:Object,
 *            porMotivoTrasElOcr:Object, alias:Map, senalar:Array, duplicados:Array}}
 *   `senalar`    los de `perfil-sin-asercion` agrupados por el perfil que falta, ordenados por
 *                cuánto desbloquea cada uno (`senalamientoPorPerfil`).
 *   `duplicados` los de `dos-archivos-mismo-mes` nombrados por emisor y mes (`empatesPorMes`).
 *
 * `ingeribles` y `porOcr` son DOS listas, y no una con una etiqueta: pegar una línea tal cual y
 * escribir la palabra `ocr` no son el mismo acto. Un documento de `porOcr` sigue contado en
 * `detenidos` —hoy NO se ingiere solo— con su motivo intacto; lo que gana es una PUERTA. Un
 * bloqueo nombrado sin puerta es media herramienta; una puerta que borrara el bloqueo sería el
 * OCR volviéndose rutina.
 */
export function planDeCarga({ archivos = [] } = {}) {
  const pendientes = archivos.filter((a) => !a.ingerido);
  const conMotivo = aliasConMotivo(pendientes.map((a) => a.institucion));
  const alias = new Map([...conMotivo].map(([i, v]) => [i, v.alias]));

  const candidatos = [];
  const candidatosOcr = [];
  const detenidos = [];
  for (const a of pendientes) {
    // SIN ALIAS NO HAY LÍNEA, y no se inventa una. Este guard va ANTES que los demás porque no
    // es una propiedad del documento sino de su carpeta: por bien que esté el PDF, no hay token
    // que el capitán pueda teclear para pedirlo sin arriesgar que le llegue el de otra cuenta.
    const deAlias = conMotivo.get(a.institucion);
    if (!deAlias || deAlias.alias == null) {
      // `institucion` viaja acá igual que en los demás detenidos (ver abajo): es la carpeta, y
      // es lo que deja AGRUPAR por perfil/emisor. Un detenido con otra forma es el que se cae
      // del agrupado sin que nadie lo note.
      detenidos.push({ cuenta: a.cuenta, institucion: a.institucion, periodo: a.periodo, motivo: deAlias?.motivo || "alias-ambiguo-al-acortar" });
      continue;
    }
    const motivo = motivoQueDetiene(a);
    if (!motivo) { candidatos.push({ ...a, alias: alias.get(a.institucion) }); continue; }
    // `institucion` viaja en el detenido para poder AGRUPAR por perfil/emisor: es la carpeta
    // (metadato, igual que `cuenta`), nunca un nombre de archivo ni un valor.
    const d = { cuenta: a.cuenta, institucion: a.institucion, periodo: a.periodo, motivo };
    // El ÚNICO motivo que el OCR levanta es la falta de capa de texto. Cualquier otro sigue
    // parando el documento, y para ésos no se emite línea: mandarlo a rasterizar contra un
    // rechazo seguro enseña que "el OCR no funciona", cuando lo que falla es otra cosa.
    if (motivo === "de-imagen") {
      const tras = motivoTrasElOcr(a);
      if (tras) d.motivoTrasElOcr = tras;
      else candidatosOcr.push({ ...a, alias: alias.get(a.institucion) });
    }
    detenidos.push(d);
  }

  // Dos archivos sin cargar para el MISMO (institución, mes): `plan-item` no podría resolver
  // cuál, y elegir uno ingiere el documento equivocado sin decirlo. Se detienen los dos.
  const porClave = new Map();
  for (const c of candidatos) {
    const k = `${c.institucion} ${c.periodo}`;
    porClave.set(k, [...(porClave.get(k) || []), c]);
  }
  const ingeribles = [];
  for (const grupo of porClave.values()) {
    if (grupo.length > 1) {
      for (const c of grupo) detenidos.push({ cuenta: c.cuenta, institucion: c.institucion, periodo: c.periodo, motivo: "dos-archivos-mismo-mes" });
      continue;
    }
    const c = grupo[0];
    ingeribles.push({
      alias: c.alias,
      periodo: c.periodo,
      cuenta: c.cuenta,
      institucion: c.institucion,
      ruta: c.ruta,
      perfilId: resolverPerfil({ institucion: c.institucion }).perfilId,
      comando: comandoDeCarga({ alias: c.alias, periodo: c.periodo }),
    });
  }

  // El mismo guard de ambigüedad para el carril del OCR, pero contando TAMBIÉN los de texto: un
  // mes que ya tiene un archivo legible NO se ofrece por OCR. Leer el texto siempre gana sobre
  // una lectura, así que abrir las dos puertas para el mismo mes sería invitar a elegir la peor.
  const ocupacion = new Map();
  for (const c of [...candidatos, ...candidatosOcr]) {
    const k = `${c.institucion} ${c.periodo}`;
    ocupacion.set(k, [...(ocupacion.get(k) || []), c]);
  }
  const porOcr = [];
  for (const c of candidatosOcr) {
    const grupo = ocupacion.get(`${c.institucion} ${c.periodo}`);
    if (grupo.length > 1) {
      // Ya está en `detenidos` por `de-imagen`; acá se le nombra por qué su puerta tampoco
      // abre. Se marca el primero de ese (cuenta, mes) que todavía no tenga motivo: dos
      // archivos del mismo mes comparten cuenta y periodo, así que hay uno por cada uno.
      const d = detenidos.find((x) => x.cuenta === c.cuenta && x.periodo === c.periodo && x.motivo === "de-imagen" && !x.motivoTrasElOcr);
      if (d) {
        d.motivoTrasElOcr = grupo.some((g) => g.legible === "texto")
          ? "ya-hay-uno-con-capa-de-texto" : "dos-archivos-mismo-mes";
      }
      continue;
    }
    porOcr.push({
      alias: c.alias,
      periodo: c.periodo,
      cuenta: c.cuenta,
      institucion: c.institucion,
      ruta: c.ruta,
      perfilId: resolverPerfil({ institucion: c.institucion }).perfilId,
      comando: comandoDeCarga({ alias: c.alias, periodo: c.periodo, via: VIA_OCR }),
    });
  }

  // Orden estable y humano: por cuenta, después por mes. Un plan que cambia de orden entre
  // corridas obliga a re-leerlo entero cada vez.
  const porCuentaMes = (x, y) => x.cuenta.localeCompare(y.cuenta) || String(x.periodo).localeCompare(String(y.periodo));
  ingeribles.sort(porCuentaMes);
  porOcr.sort(porCuentaMes);
  detenidos.sort(porCuentaMes);

  const porMotivo = {};
  const porMotivoTrasElOcr = {};
  for (const d of detenidos) {
    porMotivo[d.motivo] = (porMotivo[d.motivo] || 0) + 1;
    if (d.motivoTrasElOcr) porMotivoTrasElOcr[d.motivoTrasElOcr] = (porMotivoTrasElOcr[d.motivoTrasElOcr] || 0) + 1;
  }

  // El último tramo que faltaba: a los detenidos no les alcanzaba un motivo, les faltaba el
  // CAMINO. Los de `perfil-sin-asercion` se agrupan por el perfil que les falta (señalar es por
  // perfil, no por documento) y los de `dos-archivos-mismo-mes` se nombran por emisor y mes para
  // que el capitán pueda mirar la carpeta y desempatar. Ninguno de los dos relaja un guard: son
  // visibilidad y camino, nunca una elección hecha por la herramienta.
  const senalar = senalamientoPorPerfil(detenidos);
  const duplicados = empatesPorMes(detenidos, alias);

  return { ingeribles, porOcr, detenidos, porMotivo, porMotivoTrasElOcr, alias, senalar, duplicados };
}

/**
 * Resolver de `ops/cargar.sh`: (alias, mes) → el documento. La numeración/resolución vive en UN
 * solo lugar; si el guion la re-derivara, dos listas se desalinearían y una desalineada ingiere
 * el archivo equivocado.
 *
 * El alias se compara EXACTO y en minúsculas. Nada de coincidencia parcial: `santander` tocando
 * dos cuentas distintas es exactamente el error que `aliasDeInstituciones` acaba de evitar.
 *
 * LA VÍA ES PARTE DE LA CLAVE, y las dos listas son DISJUNTAS. Un documento de imagen NO es
 * resoluble por `pegar` (la ingesta lo rechazaría por falta de capa de texto) y uno con capa de
 * texto NO es resoluble por `ocr` — pedirle OCR a un PDF legible cambiaría una lectura exacta
 * por una aproximada, y ninguna herramienta debería ofrecer eso. Fail-closed en las dos
 * direcciones: una vía que no existe se RECHAZA nombrada, nunca cae a la otra.
 *
 * @returns {{ok:true, item:object} | {ok:false, motivo:string, aliasConocidos?:string[], mesesDeEseAlias?:string[]}}
 */
export function itemDelPlan(plan, { alias, periodo, via = "pegar" } = {}) {
  const a = String(alias ?? "").trim().toLowerCase();
  const p = String(periodo ?? "").trim();
  const v = String(via ?? "").trim().toLowerCase();
  if (!VIAS.has(v)) return { ok: false, motivo: "via-invalida" };
  if (!a) return { ok: false, motivo: "alias-ausente" };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) return { ok: false, motivo: "periodo-invalido" };
  const lista = v === VIA_OCR ? plan.porOcr || [] : plan.ingeribles;
  const conocidos = [...new Set(lista.map((i) => i.alias))].sort();
  const delAlias = lista.filter((i) => i.alias.toLowerCase() === a);
  if (!delAlias.length) return { ok: false, motivo: "alias-sin-nada-que-cargar", aliasConocidos: conocidos };
  const item = delAlias.find((i) => i.periodo === p);
  if (!item) {
    return {
      ok: false, motivo: "mes-sin-nada-que-cargar", aliasConocidos: conocidos,
      mesesDeEseAlias: delAlias.map((i) => i.periodo).sort(),
    };
  }
  return { ok: true, item };
}
