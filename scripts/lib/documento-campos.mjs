// documento-campos — la LECTURA de un documento registrado, en su mitad PURA
// (SPEC-finanzas§documentos-3/-4; PR 4 de §documentos-PR).
//
// Un documento ya registrado (`documento`, PR 3) se lee en TRES pasos: `extraerPaginas` lo vuelve
// palabras con caja (impuro, en el CLI); ACÁ se propone un valor por campo; y el capitán lo
// confirma en SU terminal (impuro, en el CLI). Este módulo decide, sin `fs` ni red ni reloj:
//
//   · QUÉ campos lee cada tipo, con qué forma de token y bajo qué RÓTULOS (`CAMPOS_POR_TIPO`). Los
//     rótulos son vocabulario PÚBLICO de la carátula de póliza (CUSF 4.1.18) y de la carátula
//     CONDUSEF, normalizado como ancla; viven en CÓDIGO y no se aprenden de ningún documento
//     (D-D (a): nada se persiste en `perfiles.json`).
//   · QUÉ candidatos hay de cada forma, y cuál propone el rótulo: UNO ⇒ se propone; cero o varios
//     ⇒ la lista completa (fail-closed, como `elegirPorAncla`).
//   · QUÉ comandos escriben lo confirmado: por las puertas de siempre (`set-*` sin fuente +
//     `verificar marcar --fecha <del documento> --nota <huella>`, D-C (a)). Este módulo no escribe
//     nada: devuelve la LISTA de actos, y el CLI los corre tal cual.
//
// LOS CUATRO HUECOS DEL LECTOR (§documentos-4), y su cura acá, SIN tocar `tipoDeToken`,
// `resolverRegla`, `anclaEsSegura` ni un perfil de estados:
//   1. dos columnas fusionadas en una fila → `celdasDeFila` parte la fila por el hueco horizontal
//      (`columnasDeEncabezado`/`SEPARACION_DE_COLUMNA`) y el ancla vive DENTRO de la celda;
//   2. pares de fechas en una celda («desde … hasta …») → cada FECHA se ancla a lo que la precede
//      inmediatamente (`anclaDeFecha`);
//   3. tipos que faltan → `ENTERO` (exige `meses` en la celda) y `DIA` (exige `dia` y `cada mes`),
//      propios de este carril (`esDelTipo`);
//   4. la fecha entera → `valorDeToken` devuelve `AAAA-MM-DD` de una FECHA, no el día.
// Y el de PROSA: la puntuación de cierre se quita ANTES de clasificar (`limpiarToken`).
//
// LEAK-SAFE: `valor` y `contexto` de un candidato existen para la pantalla del capitán
// (`/dev/tty`) y para el argv de la puerta; ningún llamador los imprime por stdout. Lo que este
// módulo devuelve para stdout son campos, estados y motivos de vocabulario cerrado.

import { agruparFilas, formaToken, parsePorcentaje, parseImporteACentavos, columnasDeEncabezado, SEPARACION_DE_COLUMNA } from "./pdf-estado.mjs";
import { tipoDeToken, parseFecha, normalizarAncla, anclaEsSegura } from "./pdf-anclas.mjs";
import { CAMPOS, notaDeDocumento } from "./verificacion.mjs";
import { PERIODICIDADES } from "./seguros.mjs";
import { esCampoMigrado } from "./dato-resolucion.mjs";

/** Las formas de token que este carril sabe leer. Las tres primeras son las del juez compartido. */
export const TIPOS_DE_TOKEN = ["IMPORTE", "PORCENTAJE", "FECHA", "ENTERO", "DIA", "PERIODICIDAD"];

const POLIZA = {
  sujeto: "seguro",
  fuente: "poliza",
  // La marca se fecha con el DOCUMENTO (§documentos-5): una póliza, con su inicio de vigencia.
  fecha_de_marca: "vigencia_desde",
  campos: [
    { campo: "prima", tipo: "IMPORTE", rotulos: ["prima total"], entidad: "seguro", bandera: "prima" },
    { campo: "periodicidad_pago", tipo: "PERIODICIDAD", rotulos: ["forma de pago", "periodicidad"], entidad: "seguro", bandera: "periodicidad-pago" },
    { campo: "vigencia_desde", tipo: "FECHA", rotulos: ["vigencia desde", "inicio de vigencia", "desde"], entidad: "seguro", bandera: "vigencia-desde", vigencia: "desde" },
    { campo: "vigencia_hasta", tipo: "FECHA", rotulos: ["vigencia hasta", "fin de vigencia", "hasta"], entidad: "seguro", bandera: "vigencia-hasta", vigencia: "hasta" },
    { campo: "suma_asegurada", tipo: "IMPORTE", rotulos: ["suma asegurada"], entidad: "seguro", bandera: "suma-asegurada" },
    { campo: "deducible", tipo: "IMPORTE", rotulos: ["deducible"], entidad: "seguro", bandera: "deducible" },
    { campo: "coaseguro", tipo: "PORCENTAJE", rotulos: ["coaseguro"], entidad: "seguro", bandera: "coaseguro" },
  ],
};

/**
 * EL VOCABULARIO de cada tipo que se LEE (`§documentos-1`). Un campo sin `entidad` no se escribe en
 * el modelo: es la FECHA del documento con la que se sellan las marcas (la disposición de un
 * crédito, la firma de un contrato), o una vigencia que sólo guarda el registro.
 *
 * Fuera A PROPÓSITO, con su razón: el monto original y el CAT de un préstamo (no tienen columna;
 * opcionales con su propio GO, §documentos-1), la cuota de mantenimiento (es OTRO gasto fijo, otro
 * sujeto), el importe por pagar de una póliza (no tiene columna). `recibo-nomina` y `carta-oferta`
 * sólo se REGISTRAN en v1 (D-J (b)): no están acá, y leerlos se niega.
 */
export const CAMPOS_POR_TIPO = {
  "poliza-vida": POLIZA,
  "poliza-gmm": POLIZA,
  "poliza-auto": POLIZA,
  "poliza-hogar": POLIZA,
  "poliza-otro": POLIZA,
  "contrato-credito": {
    sujeto: "prestamo",
    fuente: "contrato",
    fecha_de_marca: "fecha_disposicion",
    campos: [
      { campo: "tasa", tipo: "PORCENTAJE", rotulos: ["tasa de interes anual ordinaria", "tasa ordinaria", "tasa de interes ordinaria"], entidad: "prestamo", bandera: "tasa" },
      // El plazo TOTAL del contrato; la marca fechada con la disposición deja que `contadorHoy`
      // derive los restantes de hoy (§documentos-5).
      { campo: "plazo", tipo: "ENTERO", rotulos: ["plazo"], entidad: "prestamo", bandera: "plazo" },
      { campo: "dia_pago", tipo: "DIA", rotulos: ["fecha limite de pago", "dia de pago"], entidad: "prestamo", bandera: "dia-pago" },
      // La mensualidad que el contrato IMPRIME (migración 0042, PR 5): sólo se CRUZA contra la
      // derivada (`pagoMensualPrestamo`); jamás la reemplaza (§documentos-6).
      { campo: "pago_mensual", tipo: "IMPORTE", rotulos: ["monto del pago mensual", "pago mensual", "mensualidad"], entidad: "prestamo", bandera: "pago-mensual" },
      { campo: "fecha_disposicion", tipo: "FECHA", rotulos: ["fecha de disposicion"] },
    ],
  },
  "contrato-renta": {
    sujeto: "gasto_fijo",
    fuente: "contrato",
    fecha_de_marca: "fecha_firma",
    campos: [
      { campo: "monto", tipo: "IMPORTE", rotulos: ["renta mensual"], entidad: "gasto_fijo", bandera: "monto" },
      { campo: "dia_pago", tipo: "DIA", rotulos: ["cada mes"], entidad: "gasto_fijo", bandera: "dia-pago" },
      { campo: "vigencia_desde", tipo: "FECHA", rotulos: ["vigente del", "vigencia desde", "inicio de vigencia", "a partir del"], vigencia: "desde" },
      // El fin del contrato es el HORIZONTE del gasto: el `evento` de la MISMA etiqueta (§documentos-1).
      { campo: "deadline", tipo: "FECHA", rotulos: ["al", "hasta", "vigencia hasta", "fin de vigencia"], entidad: "evento", bandera: "deadline", vigencia: "hasta" },
      { campo: "fecha_firma", tipo: "FECHA", rotulos: ["firma", "firmado", "firman"] },
    ],
  },
  "contrato-tarjeta": {
    sujeto: "tarjeta",
    fuente: "contrato",
    fecha_de_marca: "fecha_contrato",
    campos: [
      // El CAT no se escribe solo: su supuesto lo teclea el capitán (§CAT-4, `acompananteDeCampo`).
      { campo: "cat", tipo: "PORCENTAJE", rotulos: ["cat", "costo anual total"], entidad: "tarjeta", bandera: "cat" },
      { campo: "fecha_contrato", tipo: "FECHA", rotulos: ["fecha de contratacion", "fecha de firma"] },
    ],
  },
};

/** El comando `set-*` de cada entidad que la lectura puede escribir. */
export const PUERTA_DE_ENTIDAD = {
  seguro: "set-seguro",
  prestamo: "set-prestamo",
  gasto_fijo: "set-gasto-fijo",
  evento: "set-evento",
  tarjeta: "set-tarjeta",
};

/** Los importes que `set-seguro` y `set-prestamo` reciben por STDIN (valor `-`): jamás en argv (§documentos-5/6). */
const MONTO_POR_STDIN = { seguro: new Set(["prima", "suma_asegurada", "deducible"]), prestamo: new Set(["pago_mensual"]) };

/** ¿Este tipo se lee? Los de sólo registro (nómina) y los que no existen, no. */
export function tipoSeLee(tipo) {
  return Object.hasOwn(CAMPOS_POR_TIPO, tipo);
}

// ─── el token y su celda ─────────────────────────────────────────────────────────────────────

/**
 * EL HUECO DE PROSA: la puntuación de cierre («…2027.», «5,») y de apertura («(36») se quita ANTES
 * de clasificar. Sin esto, una fecha al final de una oración deja de ser FECHA y su año cuenta como
 * corrida de dígitos. Nada de lo que tiene forma de importe pierde un carácter: sus bordes son
 * dígitos (o el `$`/`-` que `RE_IMPORTE` ya admite).
 */
export function limpiarToken(t) {
  return String(t ?? "").replace(/^[(\[¿¡"«]+/, "").replace(/[.,;:)\]?!"»]+$/, "");
}

/**
 * HUECO 1 — LAS CELDAS DE UNA FILA. Una carátula CONDUSEF pone dos rótulos con su valor en UNA fila
 * visual («CAT … | TASA DE INTERÉS … »); `agruparFilas` la junta entera. Se parte por el hueco
 * horizontal entre palabras con el MISMO derivado que §D1 (`columnasDeEncabezado`,
 * `SEPARACION_DE_COLUMNA`: un hueco tipográfico, no una coordenada).
 *
 * Y una celda que SÓLO trae valores (sin una palabra) es el valor alineado a la derecha de su
 * rótulo («Prima total ……… $1,234.00»): se une a la celda de su izquierda. Sin esa unión, un
 * importe lejos de su rótulo quedaría sin ancla.
 *
 * @param fila  palabras de UNA fila (`agruparFilas`), ordenadas por x
 * @returns {Array<Array<{texto,x,x2,y,conf?}>>} celdas de izquierda a derecha
 */
export function celdasDeFila(fila, { separacion = SEPARACION_DE_COLUMNA } = {}) {
  const cols = columnasDeEncabezado(fila, { separacion });
  const celdas = cols.map((c) => fila.filter((w) => w.x >= c.x && w.x2 <= c.x2));
  const unidas = [];
  for (const c of celdas) {
    const soloValores = !c.some(esTexto);
    if (soloValores && unidas.length) unidas[unidas.length - 1].push(...c);
    else unidas.push([...c]);
  }
  return unidas;
}

/** Una PALABRA de la celda: ni un valor ni puro signo (un `$` suelto, una línea de puntos). */
function esTexto(w) {
  const t = limpiarToken(w.texto);
  return formaToken(t) === "TXT" && normalizarAncla(t) !== "";
}

const palabrasDe = (texto) => ` ${normalizarAncla(texto)} `;
const tienePalabras = (texto, frase) => palabrasDe(texto).includes(` ${normalizarAncla(frase)} `);

/**
 * HUECO 3 — ¿este token es de este tipo, en esta celda? IMPORTE, PORCENTAJE y FECHA los juzga
 * `tipoDeToken` (el juez compartido de los estados, intacto). ENTERO y DIA son de ESTE carril: un
 * número suelto no es nada hasta que la celda dice qué cuenta («36 meses», «día 15 de cada mes»).
 */
export function esDelTipo(token, tipo, textoCelda) {
  const t = limpiarToken(token);
  if (tipo === "IMPORTE" || tipo === "PORCENTAJE" || tipo === "FECHA") return tipoDeToken(t) === tipo;
  if (tipo === "ENTERO") return /^\d{1,3}$/.test(t) && Number(t) > 0 && tienePalabras(textoCelda, "meses");
  if (tipo === "DIA") {
    return /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31
      && tienePalabras(textoCelda, "dia") && tienePalabras(textoCelda, "cada mes");
  }
  if (tipo === "PERIODICIDAD") return PERIODICIDADES.has(normalizarAncla(t));
  return false;
}


/**
 * HUECO 2 — EL ANCLA DE UNA FECHA en una celda con VARIAS fechas: lo que la precede inmediatamente
 * (desde la fecha anterior), no la celda entera. «vigencia desde 01/02/2026 hasta 31/01/2027» ⇒
 * «vigencia desde» y «hasta». Con una sola fecha en la celda, el ancla es la celda (como siempre).
 */
function anclaDeFecha(celda, i) {
  const fechas = celda.map((w, j) => (tipoDeToken(limpiarToken(w.texto)) === "FECHA" ? j : -1)).filter((j) => j >= 0);
  if (fechas.length < 2) return null;
  const previa = fechas.filter((j) => j < i).pop() ?? -1;
  return celda.slice(previa + 1, i).filter(esTexto).map((w) => w.texto).join(" ");
}

/**
 * LOS CANDIDATOS DE UN TIPO, celda por celda, con el texto de su celda como CONTEXTO. Es la lista
 * que el capitán ve numerada en su terminal cuando no hay propuesta única (la de `señalar`).
 *
 * El filtro de identificadores es el de `señalar`: una celda que trae un RFC, una CURP, una CLABE
 * o un folio (`anclaEsSegura` sobre el contexto CRUDO) NO se ofrece — mostrarla expone un dato a
 * cambio de nada. «Ancla demasiado corta» no oculta acá: el ancla no viaja a ningún archivo
 * (D-D (a)), y «CAT» tiene tres letras.
 */
export function candidatosDelTipo(paginas, tipo, { columnas = true } = {}) {
  const out = [];
  for (const pg of paginas ?? []) {
    agruparFilas(pg.palabras).forEach((fila, f) => {
      const celdas = columnas ? celdasDeFila(fila) : [fila];
      celdas.forEach((celda, k) => {
        const textoCelda = celda.map((w) => limpiarToken(w.texto)).join(" ");
        celda.forEach((w, i) => {
          if (!esDelTipo(w.texto, tipo, textoCelda)) return;
          // El contexto se arma con los tokens YA limpios: el guard juzga lo que el lector clasificó
          // (una «…2027.» de prosa es una fecha, y su año no es una corrida de dígitos).
          const contexto = celda.filter((_, j) => j !== i).map((x) => limpiarToken(x.texto)).join(" ").trim();
          const motivos = anclaEsSegura(contexto).motivos.filter((m) => m !== "ancla-demasiado-corta");
          if (motivos.length) return;
          const local = tipo === "FECHA" ? anclaDeFecha(celda, i) : null;
          const ancla = normalizarAncla(local ?? celda.filter((x, j) => j !== i && esTexto(x)).map((x) => x.texto).join(" "));
          out.push({ pagina: pg.numero, fila: f + 1, celda: k + 1, valor: limpiarToken(w.texto), conf: w.conf ?? null, contexto, ancla });
        });
      });
    });
  }
  return out;
}

/**
 * LA PROPUESTA DE UN CAMPO: los candidatos de su tipo cuyo ancla CONTIENE uno de sus rótulos (por
 * palabras enteras, en una sola dirección, como `resolverRegla`). Exactamente UNO ⇒ `unico`; si no,
 * la lista completa del tipo (`lista`) o nada (`ninguno`), con el motivo nombrado.
 */
export function proponerCampo(paginas, def, opts = {}) {
  const lista = candidatosDelTipo(paginas, def.tipo, opts);
  const casan = lista.filter((c) => def.rotulos.some((r) => tienePalabras(c.ancla, r)));
  if (casan.length === 1) return { campo: def.campo, estado: "unico", propuesta: casan[0], lista };
  if (!lista.length) return { campo: def.campo, estado: "ninguno", motivo: "sin-candidatos", lista };
  return { campo: def.campo, estado: "lista", motivo: casan.length ? "varios-casan" : "ningun-rotulo", lista };
}

/** La lectura entera de un tipo: una propuesta por campo, en el orden de la tabla. */
export function planDeLectura(paginas, tipo, opts = {}) {
  const t = CAMPOS_POR_TIPO[tipo];
  if (!t) return { ok: false, motivo: "tipo-sin-lectura" };
  return { ok: true, tipo, sujeto: t.sujeto, fuente: t.fuente, fecha_de_marca: t.fecha_de_marca, campos: t.campos.map((def) => ({ def, ...proponerCampo(paginas, def, opts) })) };
}

/** Un día real del calendario (no sólo con forma). */
function fechaReal(anio, mes, dia) {
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}
const dos = (n) => String(n).padStart(2, "0");

/**
 * HUECO 4 — EL VALOR QUE RECIBE LA PUERTA, como se teclearía. De una FECHA, la fecha ENTERA
 * `AAAA-MM-DD` (una vigencia no es un día de corte); de un IMPORTE, pesos con dos decimales
 * armados desde CENTAVOS enteros (nunca un float intermedio); de un ENTERO o un DIA, el número; de
 * una PERIODICIDAD, la palabra del vocabulario cerrado. `null` si no convierte: no se adivina.
 */
export function valorDeToken(tipo, token) {
  const t = limpiarToken(token);
  if (tipo === "IMPORTE") {
    const c = parseImporteACentavos(t);
    if (c == null || c < 0) return null;
    return `${Math.trunc(c / 100)}.${dos(c % 100)}`;
  }
  if (tipo === "PORCENTAJE") {
    const p = parsePorcentaje(t);
    return p == null ? null : String(p);
  }
  if (tipo === "FECHA") {
    const f = parseFecha(t);
    if (!f || !fechaReal(f.anio, f.mes, f.dia)) return null;
    return `${f.anio}-${dos(f.mes)}-${dos(f.dia)}`;
  }
  if (tipo === "ENTERO" || tipo === "DIA") return /^\d+$/.test(t) ? String(Number(t)) : null;
  if (tipo === "PERIODICIDAD") {
    const p = normalizarAncla(t);
    return PERIODICIDADES.has(p) ? p : null;
  }
  return null;
}

/**
 * ¿El valor leído es el que el modelo YA tiene? `null` si el modelo no tiene nada (no hay con qué
 * comparar); `true`/`false` si lo tiene. Lo usa la pantalla para decir `≠ modelo` (§documentos-3).
 */
export function igualAlModelo(tipo, valor, valorModelo) {
  if (valorModelo == null || String(valorModelo).trim() === "") return null;
  if (tipo === "IMPORTE") return Math.round(Number(valor) * 100) === Number(valorModelo);
  if (tipo === "PORCENTAJE" || tipo === "ENTERO" || tipo === "DIA") return Number(valor) === Number(valorModelo);
  return String(valor) === String(valorModelo);
}

/**
 * LOS ACTOS QUE ESCRIBEN LO CONFIRMADO, por las puertas de siempre (D-C (a)). PURA: devuelve la
 * lista, no la corre.
 *
 *   · UN `set-*` por campo, SIN `--fuente` (borra la marca vieja: una marca no queda pegada a un
 *     valor nuevo). Los importes de `set-seguro` van por STDIN con el valor `-`.
 *   · y, si el campo es verificable (`CAMPOS`) y el documento dio su fecha, UN `verificar marcar
 *     --fuente <la del papel> --fecha <la del documento> --nota <notaDeDocumento(sha)>`. Sin la
 *     fecha del documento NO hay marca (sellar con hoy queda descartado, D-C): el campo se dice
 *     `sin-fecha-del-documento`.
 *
 * Así lo que escribe la lectura son los MISMOS bytes que escribiría el capitán tecleando esas
 * líneas (la identidad terminal↔puerta que fija el falsador).
 *
 * @param p.tipo         tipo del documento
 * @param p.etiqueta     la etiqueta del sujeto (del registro, no del papel)
 * @param p.confirmados  {campo: valor} — sólo lo que el capitán confirmó, ya convertido
 * @param p.sha          huella del documento
 * @param p.acompanantes {campo: texto} — lo que el capitán tecleó para un campo que no se escribe solo
 */
export function actosDeEscritura({ tipo, etiqueta, confirmados = {}, sha, acompanantes = {} }) {
  const t = CAMPOS_POR_TIPO[tipo];
  if (!t) return { ok: false, motivo: "tipo-sin-lectura" };
  const nota = notaDeDocumento(sha);
  if (!nota) return { ok: false, motivo: "huella-invalida" };
  const fecha = confirmados[t.fecha_de_marca] ?? null;
  const actos = [];
  const vigencia = {};
  for (const def of t.campos) {
    const valor = confirmados[def.campo];
    if (valor == null) continue;
    if (def.vigencia) vigencia[def.vigencia] = valor;
    if (!def.entidad) continue;
    const porStdin = MONTO_POR_STDIN[def.entidad]?.has(def.campo) ?? false;
    // I5 (recibo 0400): un dato que se resuelve entre fuentes entra como OBSERVACIÓN del papel, en UN
    // acto: `set-*` con su fuente, la fecha del documento y la huella en la nota. Ya no hay un sello
    // aparte (el ✓ lo decide la resolución) y sin la fecha del documento no se escribe: un papel sin
    // fecha no puede compararse con nada (C11), se dice y queda la vía manual.
    if (esCampoMigrado(def.entidad, def.campo)) {
      const set = fecha ? [PUERTA_DE_ENTIDAD[def.entidad], "--etiqueta", etiqueta, `--${def.bandera}`, porStdin ? "-" : valor,
        "--fuente", t.fuente, "--fecha", fecha, "--nota", nota] : null;
      actos.push({ campo: def.campo, entidad: def.entidad, set, stdin: set && porStdin ? `${valor}\n` : null, marca: null,
        sin_marca: set ? "resuelto-entre-fuentes" : "sin-fecha-del-documento" });
      continue;
    }
    const set = [PUERTA_DE_ENTIDAD[def.entidad], "--etiqueta", etiqueta, `--${def.bandera}`, porStdin ? "-" : valor];
    const acomp = acompanantes[def.campo];
    if (def.entidad === "tarjeta" && def.campo === "cat" && acomp) set.push("--cat-supuesto", acomp);
    const verificable = Object.hasOwn(CAMPOS[def.entidad] ?? {}, def.campo);
    const marca = verificable && fecha
      ? ["marcar", "--entidad", def.entidad, "--etiqueta", etiqueta, "--campo", def.campo, "--fuente", t.fuente, "--fecha", fecha, "--nota", nota]
      : null;
    actos.push({
      campo: def.campo,
      entidad: def.entidad,
      set,
      stdin: porStdin ? `${valor}\n` : null,
      marca,
      sin_marca: marca ? null : (verificable ? "sin-fecha-del-documento" : "no-verificable"),
    });
  }
  return { ok: true, fuente: t.fuente, fecha_de_marca: fecha, actos, vigencia };
}
