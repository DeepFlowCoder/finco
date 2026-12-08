// clasificar-estado — de qué EMISOR y PRODUCTO es un PDF, sin sacar sus datos.
//
// POR QUÉ AHORA TAMBIÉN PRODUCTO: dos tarjetas Amex comparten emisor y nombre comercial,
// pero viven en carpetas distintas porque su corte y su vínculo con el modelo son distintos.
// El documento trae una identidad estable: se cruza en memoria contra el archivo ya ordenado.
// En los demás emisores se conserva la clasificación por emisor/nombre que ya existía.
//
// LEAK-SAFE: `detectarEmisor` recibe texto y devuelve un identificador de banco. Nunca
// un monto, un número de cuenta ni un fragmento del documento. Lo que entra no sale.
//
// FAIL-CLOSED: si no reconoce el emisor, o si reconoce DOS, devuelve null con motivo y
// el archivo se queda en la bandeja. Clasificar mal es peor que no clasificar: un estado
// de Santander archivado como BBVA envenena la validación de los dos perfiles.

/**
 * Marcadores por emisor. Son cadenas que el banco imprime en CADA estado (razón social,
 * marca), no datos del cliente.
 *
 * `excluye` existe porque las marcas se mencionan cruzado: un estado de Santander puede
 * decir "Mastercard" o nombrar a otro banco en la letra chica de promociones. Sin
 * desempate, dos marcadores presentes darían ambigüedad permanente.
 */
export const MARCADORES = {
  santander: { incluye: ["banco santander", "santander mexico", "santander méxico"] },
  bbva:      { incluye: ["bbva mexico", "bbva méxico", "bbva bancomer"] },
  hsbc:      { incluye: ["hsbc mexico", "hsbc méxico", "grupo financiero hsbc"] },
  amex:      { incluye: ["american express", "amex bank of mexico", "banco american express"] },
  banorte:   { incluye: ["banco mercantil del norte", "banorte"] },
  citibanamex: { incluye: ["citibanamex", "banco nacional de mexico", "banco nacional de méxico"] },
};

/** Normaliza para comparar: minúsculas, sin acentos, espacios colapsados. */
export function normalizar(texto) {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * ¿De qué emisor es este documento?
 *
 * Devuelve `{ ok: true, emisor, marcadores_hallados }` o `{ ok: false, motivo }`.
 * Motivos: `sin-marcador` (ninguno reconocido) · `ambiguo` (dos o más emisores).
 *
 * El conteo de coincidencias NO decide entre emisores: que Santander aparezca 5 veces y
 * BBVA 1 no prueba que sea de Santander — puede ser un estado de BBVA con una promoción
 * de Santander en el pie. Ante dos emisores, se rinde y lo deja para que decida el titular.
 */
export function detectarEmisor(texto) {
  const t = normalizar(texto);
  if (!t) return { ok: false, motivo: "sin-texto" };
  const hallados = [];
  for (const [emisor, cfg] of Object.entries(MARCADORES)) {
    const hits = cfg.incluye.filter((m) => t.includes(normalizar(m)));
    if (hits.length) hallados.push({ emisor, n: hits.length });
  }
  if (hallados.length === 0) return { ok: false, motivo: "sin-marcador" };
  if (hallados.length > 1) {
    return { ok: false, motivo: "ambiguo", candidatos: hallados.map((h) => h.emisor).sort() };
  }
  return { ok: true, emisor: hallados[0].emisor, marcadores_hallados: hallados[0].n };
}

// American Express imprime una identidad estable en la capa de texto. El valor es dato
// privado: sólo vive en memoria para cruzarlo contra los documentos que el capitán YA
// archivó, nunca se devuelve en un resultado ni se imprime. El nombre comercial no sirve
// para separar las dos tarjetas (es el mismo en el corpus medido) y el día de corte es una
// corroboración más débil; la identidad del propio plástico es la evidencia más fuerte.
const RE_IDENTIDAD_AMEX = /numero de (?:la )?(?:tarjeta|cuenta)\s*:?\s*(\d{4}-\d{6}-\d{5})/g;

// La clave de EMISOR que MARCADORES le da a American Express. Es un nombre de banco, no una
// resolución de perfil (eso vive UNA vez en resolverPerfil, perfil-de-artefacto.mjs): acá
// sólo decide cuándo la identidad del plástico elige la SUBcarpeta.
const EMISOR_AMEX = "amex";

/** Identidades que el documento declara. Sólo para el cruce efímero dentro del proceso. */
export function identidadesAmex(texto) {
  const t = normalizar(texto);
  return [...new Set([...t.matchAll(RE_IDENTIDAD_AMEX)].map((m) => m[1]))];
}

/**
 * Construye el índice efímero identidad → carpeta a partir del archivo ya ordenado.
 * Un Set conserva una contradicción entre carpetas para que el consumidor la rechace;
 * quedarse con la última convertiría un archivo mal puesto en autoridad silenciosa.
 */
export function indiceDeReferenciasAmex(documentos = []) {
  const indice = new Map();
  for (const doc of documentos) {
    const ids = identidadesAmex(doc?.texto);
    if (ids.length !== 1) continue;
    if (!indice.has(ids[0])) indice.set(ids[0], new Set());
    indice.get(ids[0]).add(doc?.tarjeta ?? null);
  }
  return indice;
}

/**
 * Resuelve una tarjeta Amex contra el archivo que ya distingue sus carpetas.
 * La salida nunca contiene la identidad. Ausencia, novedad y contradicción se nombran:
 * un Amex indeterminado se queda en la bandeja en vez de caer a la tarjeta principal.
 */
export function detectarTarjetaAmex(texto, indice) {
  const ids = identidadesAmex(texto);
  if (ids.length === 0) return { ok: false, motivo: "amex-sin-identidad-tarjeta" };
  if (ids.length > 1) return { ok: false, motivo: "amex-identidad-ambigua" };
  if (!(indice instanceof Map) || !indice.has(ids[0])) {
    return { ok: false, motivo: "amex-identidad-desconocida" };
  }
  const destinos = indice.get(ids[0]);
  if (!(destinos instanceof Set) || destinos.size !== 1) {
    return { ok: false, motivo: "amex-identidad-en-dos-carpetas" };
  }
  return { ok: true, tarjeta: [...destinos][0] };
}

/**
 * Patrones de NOMBRE DE ARCHIVO — segunda fuente de evidencia.
 *
 * POR QUÉ EXISTE (medido 2026-08-09): los estados de Santander son **PDFs de imagen**
 * — 4.8 MB, ~270 imágenes por documento, ~30 operadores de texto. `pdftotext` no
 * devuelve nada y el detector por razón social se queda ciego. Los de Amex sí traen
 * capa de texto (913 operadores). O sea: no hay una sola respuesta para "¿los estados
 * tienen texto?" — depende del banco.
 *
 * El nombre de archivo es evidencia MÁS DÉBIL que el contenido: lo pone el portal y
 * puede cambiar. Por eso el texto manda cuando existe, y esto es el respaldo.
 *
 * `tipo` separa TARJETA de CUENTA: una cuenta corriente o de captación no es una
 * tarjeta de crédito, y meterla en la carpeta de tarjetas haría que
 * `perfiles --validar` corra reglas de tarjeta contra un documento que nunca las tuvo.
 *
 * `cuenta` NO es prosa: es UN TOKEN que viaja hasta la terminal del capitán. Es a la vez
 * la etiqueta de identidad (`resolverCuenta`), el SEGMENTO DE CARPETA donde se archiva
 * (`rutaDeArchivo`) y —por ser el último segmento— el ALIAS que él teclea
 * (`aliasDeInstituciones`). Un solo nombre para el mismo hecho: dos se separan, y el que
 * se queda atrás archiva en una carpeta que el plan no sabe nombrar.
 *
 * POR ESO ES CORTO, y está MEDIDO: `sh ops/cargar.sh ocr cuenta-corriente 2026-01` mide 45
 * columnas y `LIMITE_COLUMNAS` es 40 — el plan abortaría, con razón, por el nombre de una
 * carpeta. `corriente` y `captacion` miden 38. El token discrimina (captación vs corriente);
 * repetir la palabra "cuenta" adentro de `_cuentas/` no discriminaba nada y no cabía.
 */
export const PATRONES_ARCHIVO = [
  { re: /fiesta\s*rewards/i,   emisor: "santander", tarjeta: "Fiesta Rewards",  cuenta: null,        tipo: "tarjeta" },
  { re: /\blikeu\b/i,        emisor: "santander", tarjeta: "likeu",           cuenta: null,        tipo: "tarjeta" },
  { re: /unique\s*rewards/i,   emisor: "santander", tarjeta: "Unique Rewards",  cuenta: null,        tipo: "tarjeta" },
  { re: /cuenta\s*corriente/i, emisor: "santander", tarjeta: null,              cuenta: "corriente", tipo: "cuenta" },
  { re: /captacion|captación/i, emisor: "santander", tarjeta: null,             cuenta: "captacion", tipo: "cuenta" },
];

/**
 * ¿Qué dice el NOMBRE del archivo? Misma forma de respuesta que `detectarEmisor`.
 *
 * FAIL-CLOSED EN DOS EJES, no en uno. El emisor era el único que se chequeaba, y alcanzaba
 * mientras el PRODUCTO no decidiera nada: todas las cuentas de un banco caían en la misma
 * carpeta, así que elegir el primer patrón no cambiaba el destino. Desde que la ruta
 * conserva el discriminador (`rutaDeArchivo`), el producto SÍ decide carpeta — y quedarse
 * con `hits[0]` archivaría un nombre que nombra dos cuentas en una de las dos, en silencio.
 * Dos productos del mismo emisor ⇒ `ambiguo-producto`, y el archivo se queda quieto.
 */
export function detectarPorNombre(nombre) {
  const n = normalizar(nombre);
  if (!n) return { ok: false, motivo: "sin-nombre" };
  const hits = PATRONES_ARCHIVO.filter((p) => p.re.test(nombre) || p.re.test(n));
  if (hits.length === 0) return { ok: false, motivo: "sin-patron" };
  const emisores = [...new Set(hits.map((h) => h.emisor))];
  if (emisores.length > 1) return { ok: false, motivo: "ambiguo", candidatos: emisores.sort() };
  const productos = [...new Set(hits.map((h) => h.cuenta ?? h.tarjeta).filter(Boolean))].sort();
  if (productos.length > 1) return { ok: false, motivo: "ambiguo-producto", candidatos: productos };
  const h = hits[0];
  return { ok: true, emisor: h.emisor, tarjeta: h.tarjeta, cuenta: h.cuenta ?? null, tipo: h.tipo, fuente: "nombre" };
}

/**
 * Clasificación final: el CONTENIDO manda; el nombre es el respaldo.
 *
 * Si los dos hablan y se CONTRADICEN, se rinde. Un nombre que dice una cosa y un
 * documento que dice otra es exactamente el caso donde adivinar archiva mal — y un
 * estado archivado en el banco equivocado envenena la validación de dos perfiles.
 */
export function clasificar({ nombre, texto, referenciasAmex } = {}) {
  const porTexto = detectarEmisor(texto);
  const porNombre = detectarPorNombre(nombre);
  const producto = detectarPorNombre(texto);
  // El producto impreso vale igual para la capa de texto y las palabras del OCR.
  if (porTexto.motivo === "ambiguo") return porTexto;
  if (producto.motivo === "ambiguo-producto") return producto;
  if (producto.ok && porTexto.ok && producto.emisor !== porTexto.emisor) {
    return { ok: false, motivo: "contradiccion", candidatos: [producto.emisor, porTexto.emisor].sort() };
  }
  if (producto.ok && porNombre.ok && rutaDeArchivo(producto) !== rutaDeArchivo(porNombre)) {
    return { ok: false, motivo: "contradiccion", candidatos: [rutaDeArchivo(producto), rutaDeArchivo(porNombre)].sort() };
  }

  // Un nombre que nombra DOS productos del mismo banco se queda en la bandeja, aunque el
  // texto diga el banco con toda claridad: el banco no es lo que falta saber. Sin esto, el
  // documento caería a la rama de sólo-texto, que declara `tipo: "tarjeta"` — o sea, una
  // cuenta de débito archivada con las tarjetas de crédito por no saber cuál de dos era.
  if (porNombre.motivo === "ambiguo-producto") {
    return { ok: false, motivo: "ambiguo-producto", candidatos: porNombre.candidatos };
  }

  if (producto.ok && porTexto.ok) {
    return { ...producto, fuente: "texto" };
  }

  // Para Amex, saber sólo el banco ya NO basta: hay dos tarjetas y por tanto dos carpetas.
  // Primero se conserva el guard banco↔nombre; después manda la identidad del documento,
  // cruzada contra el archivo existente sin persistir ni exponer el número.
  if (porTexto.ok && porTexto.emisor === EMISOR_AMEX) {
    if (porNombre.ok && porNombre.emisor !== porTexto.emisor) {
      return { ok: false, motivo: "contradiccion", candidatos: [porTexto.emisor, porNombre.emisor].sort() };
    }
    const producto = detectarTarjetaAmex(texto, referenciasAmex);
    if (!producto.ok) return producto;
    return { ok: true, emisor: EMISOR_AMEX, tarjeta: producto.tarjeta, cuenta: null, tipo: "tarjeta", fuente: "texto+archivo" };
  }

  if (porTexto.ok && porNombre.ok) {
    if (porTexto.emisor !== porNombre.emisor) {
      return { ok: false, motivo: "contradiccion", candidatos: [porTexto.emisor, porNombre.emisor].sort() };
    }
    // coinciden: el nombre además aporta tarjeta, CUENTA y tipo, que el texto no da.
    // `cuenta` viajaba en `detectarPorNombre` y se caía JUSTO acá: la rama donde el
    // documento SÍ tiene capa de texto perdía el discriminador, y con él la única
    // diferencia entre las dos cuentas de débito del mismo emisor.
    return { ok: true, emisor: porTexto.emisor, tarjeta: porNombre.tarjeta, cuenta: porNombre.cuenta, tipo: porNombre.tipo, fuente: "texto+nombre" };
  }
  // Sólo el texto: dice el banco y nada más. `cuenta: null` es explícito y fail-closed —
  // sin discriminador no se inventa una subcuenta, se archiva en la carpeta del emisor.
  if (porTexto.ok) return { ok: true, emisor: porTexto.emisor, tarjeta: null, cuenta: null, tipo: "tarjeta", fuente: "texto" };
  if (porNombre.ok) return porNombre;
  // ninguno resolvió: reportar el motivo del texto, que es la fuente fuerte
  return { ok: false, motivo: porTexto.motivo === "sin-texto" ? "sin-texto-ni-patron" : porTexto.motivo, candidatos: porTexto.candidatos };
}

/**
 * A qué CARPETA va un documento clasificado (ruta relativa bajo `data/estados_cuenta/`).
 *
 * LA ASIMETRÍA QUE CIERRA, y estaba medida hace meses (recibo 0088, cabecera de
 * `resolver-cuenta.mjs`): a una TARJETA se le conservaba su discriminador en la ruta
 * (`join(emisor, tarjeta)`) y a una CUENTA se le TIRABA (`join("_cuentas", emisor)`).
 * El discriminador nunca faltó — se descartaba acá. Consecuencia: las dos cuentas de
 * débito de un mismo emisor compartían carpeta, así que cada mes tenía DOS archivos para
 * el par (institución, mes), y el plan de carga —que con razón NO elige cuál— detenía los
 * 14 con `dos-archivos-mismo-mes`. No eran dos archivos peleando por un mes: eran dos
 * cuentas compartiendo carpeta. Con la carpeta separada la ambigüedad no existe.
 *
 * NO cambia la clave del LECTOR: `claveDePerfil` resuelve las cuentas por su 2º segmento
 * (`_cuentas/<banco>`), así que un 3er segmento no la mueve y las dos siguen leyéndose con
 * la misma plantilla — que es lo correcto, son el mismo producto del mismo banco.
 *
 * FAIL-CLOSED: una cuenta SIN discriminador (el nombre no lo dijo) va a la carpeta del
 * emisor tal cual, exactamente como hoy. La carpeta sólo se parte donde hay evidencia.
 *
 * @param {{tipo?:string, emisor:string, tarjeta?:string|null, cuenta?:string|null}} res
 *        lo que devuelve `clasificar`.
 * @returns {string} ruta relativa, con "/" — la arma `join` en el llamador si hace falta.
 */
export function rutaDeArchivo(res = {}) {
  const partes = res.tipo === "cuenta"
    ? ["_cuentas", res.emisor, res.cuenta]
    : [res.emisor, res.tarjeta];
  return partes.filter((s) => String(s ?? "").trim() !== "").join("/");
}

/**
 * ¿Este documento YA ARCHIVADO tiene que bajar a la carpeta de su cuenta?
 *
 * Existe para lo que se archivó ANTES de que `rutaDeArchivo` conservara el discriminador:
 * los estados que quedaron amontonados en `_cuentas/<emisor>/`. Se decide con el NOMBRE
 * —que es metadato— así que separar 14 documentos no abre ni uno.
 *
 * ⚠ NO ES UN RE-ACOMODO GENERAL DEL ÁRBOL, y el límite es la parte importante. Las
 * carpetas de tarjeta son hoy la referencia con la que el clasificador distingue sus
 * identidades: moverlas desde este viaje mezclaría autoridad y derivación en el mismo acto.
 * Por eso acá sólo se BAJA un nivel, sólo bajo `_cuentas/<emisor>/`, y sólo cuando el
 * nombre nombra una cuenta de ESE emisor.
 *
 * FAIL-CLOSED en todo lo demás: nunca sube, nunca cambia de emisor, nunca elige entre dos
 * discriminadores, y lo que no mueve lo dice con motivo.
 *
 * @param {{carpeta?:string, archivo?:string}} p carpeta relativa bajo `data/estados_cuenta`
 * @returns {{separa:boolean, destino?:string, motivo?:string}}
 *   motivos: `fuera-de-alcance` (no es `_cuentas/<emisor>` a secas) · `sin-discriminador`
 *   (el nombre no nombra ninguna cuenta) · `ambiguo` (nombra dos) · `otro-emisor`.
 */
export function separacionDeCuenta({ carpeta, archivo } = {}) {
  const segs = String(carpeta ?? "").split(/[\\/]+/).map((s) => s.trim()).filter(Boolean);
  // Sólo `_cuentas/<emisor>` EXACTO: una carpeta ya separada (3 segmentos) está en su
  // sitio, y cualquier otra rama del árbol es de tarjetas y no se toca.
  if (segs.length !== 2 || segs[0].toLowerCase() !== "_cuentas") return { separa: false, motivo: "fuera-de-alcance" };
  const d = detectarPorNombre(archivo);
  // `detectarPorNombre` ya es fail-closed en los dos ejes (emisor y producto): un nombre que
  // nombra dos cuentas no elige una. Acá sólo se traduce el motivo, nunca se re-decide.
  if (!d.ok) return { separa: false, motivo: /^ambiguo/.test(d.motivo) ? "ambiguo" : "sin-discriminador" };
  if (d.tipo !== "cuenta" || !d.cuenta) return { separa: false, motivo: "sin-discriminador" };
  // El nombre dice otro banco que la carpeta: eso es un archivo mal puesto, no una cuenta
  // por separar. Moverlo sería usar esta herramienta para tapar un problema distinto.
  if (normalizar(d.emisor) !== normalizar(segs[1])) return { separa: false, motivo: "otro-emisor" };
  return { separa: true, destino: rutaDeArchivo({ tipo: "cuenta", emisor: segs[1], cuenta: d.cuenta }) };
}

/**
 * Destino de un archivo dentro de la bandeja, sin pisar nada.
 *
 * Si ya existe un archivo con ese nombre en el destino, agrega un sufijo en vez de
 * sobrescribir. Dos bancos suelen nombrar sus descargas igual (`estado.pdf`), y perder
 * un estado por una colisión de nombres sería un error silencioso y definitivo.
 */
export function nombreLibre(nombre, existentes = []) {
  const set = new Set(existentes);
  if (!set.has(nombre)) return nombre;
  const punto = nombre.lastIndexOf(".");
  const base = punto > 0 ? nombre.slice(0, punto) : nombre;
  const ext = punto > 0 ? nombre.slice(punto) : "";
  for (let i = 2; i < 1000; i++) {
    const cand = `${base} (${i})${ext}`;
    if (!set.has(cand)) return cand;
  }
  return `${base} (${Date.parse("1970-01-01") + existentes.length})${ext}`;
}

/**
 * POR QUÉ un PDF se queda en la bandeja, dicho para el capitán. UNA tabla: la terminal
 * (`ordenar-estados`) y la pantalla «Bandeja y carga» de la app local (SPEC-app-local§11, P4) dicen
 * lo MISMO; una glosa escrita dos veces se separa. Sólo nombres de banco/producto, jamás contenido.
 */
export function glosaDePendiente({ motivo, candidatos } = {}) {
  const c = candidatos || [];
  return motivo === "cuenta-contradictoria"
    ? `el PDF parece de ${c[0]}, no de ${c[1]}; abre esa cuenta en Tu registro y vuelve a elegir el PDF`
    : motivo === "mes-contradictorio"
    ? "el mes del nombre y el del estado no coinciden, o aparecen dos meses de corte; revisa el PDF y su nombre antes de volver a elegirlo"
    : motivo === "sin-producto"
    ? "reconocí el banco, pero no cuál de sus cuentas; abre la cuenta en Tu registro y vuelve a elegir este PDF"
    : motivo === "ocr-tiempo-agotado"
    ? "no se terminó de identificar este PDF a tiempo; abre la cuenta en Tu registro y vuelve a elegir el PDF con el mes en su nombre (AAAA-MM.pdf)"
    : motivo === "ocr-identificacion-ocupada"
    ? "se está identificando otro PDF; vuelve a elegir este PDF aquí cuando termine"
    : motivo === "ocr-identificacion-grande" || motivo === "ocr-identificacion-fallo"
    ? "no pude leer la primera página; abre la cuenta en Tu registro y vuelve a elegir el PDF con el mes en su nombre (AAAA-MM.pdf)"
    : motivo === "ambiguo"
    ? `aparecen dos bancos (${c.join(", ")}); revisa que hayas elegido el estado correcto`
    : motivo === "ambiguo-producto"
    ? `el PDF o su nombre señalan dos productos (${c.join(" vs ")}); revisa que hayas elegido el estado correcto`
    : motivo === "contradiccion"
    ? `el PDF y su nombre no coinciden (${c.join(" vs ")}); revisa el archivo y su nombre antes de volver a elegirlo`
    : motivo === "amex-sin-identidad-tarjeta"
    ? "es Amex, pero el documento no trae una identidad de tarjeta legible"
    : motivo === "amex-identidad-ambigua"
    ? "es Amex, pero el documento trae más de una identidad de tarjeta"
    : motivo === "amex-identidad-desconocida"
    ? "es Amex, pero su identidad no coincide con ninguna carpeta ya clasificada"
    : motivo === "amex-identidad-en-dos-carpetas"
    ? "es Amex, pero la misma identidad aparece archivada en dos carpetas"
    : motivo === "sin-marcador" || motivo === "sin-texto-ni-patron" || motivo === "sin-texto"
    ? "no pude reconocer la cuenta; ábrela en Tu registro y vuelve a elegir este PDF"
    : "no pude reconocer este PDF; abre su cuenta en Tu registro y vuelve a elegirlo";
}

/** Resumen de una corrida de clasificación. Sólo conteos y nombres de archivo. */
export function resumir(resultados = []) {
  const porEmisor = {};
  const pendientes = [];
  for (const r of resultados) {
    if (r.ok) porEmisor[r.emisor] = (porEmisor[r.emisor] || 0) + 1;
    else pendientes.push({ archivo: r.archivo, motivo: r.motivo, candidatos: r.candidatos });
  }
  return {
    total: resultados.length,
    clasificados: resultados.filter((r) => r.ok).length,
    pendientes,
    por_emisor: porEmisor,
    // ¿hay suficientes de algún emisor para poder validar un perfil?
    listos_para_validar: Object.entries(porEmisor).filter(([, n]) => n >= 2).map(([e]) => e).sort(),
  };
}
