// huecos-estado-faltantes — the word for each field state and the breakdown of what is missing, by
// class. Pure, like `huecos-estado.mjs`, which re-exports every name here: callers import from there.

import { ESTADOS_DE_CAMPO, SIMBOLO_DE_ESTADO, estadoDeConfianza } from "./verificacion.mjs";

/**
 * La PALABRA de cada estado, al lado de su glifo. Cubre los cuatro de `ESTADOS_DE_CAMPO`: los
 * tres que el capitán pidió distinguir más `solo-declarado`, que existe en el modelo y colapsarlo
 * dentro de otro sería pintarle a un campo un estado que no tiene.
 *
 * VIVE ACÁ desde el recibo 0187, no en `huecos-pantalla.mjs` donde nació: la zona 1 y la TERMINAL
 * comparten la redacción de `rastroDeFaltantes`, y una palabra escrita dos veces se separa. Es la
 * misma mudanza que `rastroDeRetirada` (0184) y `rastroDeContador` (0186). «Los Huecos» la
 * re-exporta, con test de que es el MISMO objeto.
 */
export const ROTULO_DE_ESTADO = {
  "verificado": "verificado",
  "vencido": "vencido",
  "solo-declarado": "sólo declarado",
  "nunca-verificado": "nunca verificado",
};

/** Qué significa cada estado, en una línea. Es la leyenda; sin ella los glifos son decoración. */
export const GLOSA_DE_ESTADO = {
  "verificado": "hay marca y todavía vale",
  "vencido": "hubo marca y ya caducó: el dato pudo cambiar",
  "solo-declarado": "alguien lo dijo; ningún documento lo confirma",
  "nunca-verificado": "no hay ninguna marca (así empieza todo campo)",
};

/** Lo que se dice cuando el `conf` no declara de qué clase son sus faltantes. */
export const FALTANTES_SIN_CLASE = "no se midió de qué clase son";

/**
 * «NO CONFIABLE» NO ES UNA SOLA COSA — y la zona 1 lo decía como si lo fuera (recibo 0187).
 *
 * El panel que contesta «¿en qué puedo confiar hoy?» rendía `⚠ no confiable — faltan N`, y esa
 * N mezcla los TRES estados negativos que la MISMA página distingue con glifo y palabra una
 * pulgada más abajo (`ESTADOS_DE_CAMPO`, leyenda de la zona 2):
 *
 *   ⏰ vencido          hubo marca y caducó          → el dato PUDO cambiar
 *   ~ sólo declarado    alguien lo dijo              → ningún documento lo respalda
 *   · nunca verificado  no hay ninguna marca         → NADIE lo miró jamás
 *
 * MEDIDO el 2026-09-21 sobre un ledger con una `cuenta` cuyo saldo caducó, un `gasto_fijo` con
 * el monto sólo declarado y un `prestamo` con el monto nunca verificado: `tablero:patrimonio`,
 * `tablero:vida` y `tablero:prestamos` dibujaban la MISMA celda —`⚠ no confiable — faltan 1`—
 * en la pantalla y `NO — faltan 1 campo(s)` en la terminal. Seis tableros compartían cara.
 *
 * NO ES COSMÉTICO: «esto caducó» y «nadie lo miró nunca» son dos cantidades de duda distintas y
 * dos trabajos distintos (re-confirmar lo que casi seguro sigue valiendo, contra ir a buscar un
 * dato que no existe). Al colapsarlos, el tablero PEOR se lee igual de cerca del verde que el
 * mejor — la dirección que tranquiliza.
 *
 * ACÁ NO SE CALCULA NADA: los conteos salen de `por_motivo`, que `confianzaDeSalida` arma en una
 * pasada sobre el MISMO `faltan` del que ya derivaba `n_vencidos` y `n_solo_declarados`.
 *
 * EL ORDEN ES EL DE `ESTADOS_DE_CAMPO` (vocabulario cerrado, `verificado` excluido: no puede
 * estar en `faltan`), y lo que no esté ahí sale DESPUÉS con su kebab — el vocabulario de
 * `por_motivo` es abierto, y un motivo sin palabra (`no-acordado`, el del acuerdo de §5 del
 * tablero) tiene que salir igual en vez de desaparecer en un resto mudo.
 *
 * FAIL-CLOSED HACIA LO DECLARADO, como `rastroDeRetirada` y al revés que `marcaDeHueco`: acá el
 * renglón EXISTE y ya AFIRMA que faltan N, así que un `conf` sin `por_motivo` dice que no se
 * midió la clase en vez de callarse. Y si los conteos no suman `n_faltan` se DICE el resto: un
 * desglose que no cubre su propio total se lee como el total entero.
 */
export function rastroDeFaltantes(conf) {
  if (!conf || estadoDeConfianza(conf) !== "no-confiable") return "";
  return desgloseDeClases(conf);
}

/**
 * LA REDACCIÓN SOLA, SIN LA COMPUERTA — para que el resumen de la CABECERA la pueda reusar.
 *
 * `rastroDeFaltantes` es esta frase más UNA pregunta: «¿este tablero es `no-confiable`?». Esa
 * pregunta es de `estadoDeConfianza` y sólo tiene sentido sobre un `conf` de `confianzaDeSalida`;
 * el resumen de la página (`resumen()`, verificacion.mjs) no es un tablero y su compuerta es
 * otra («¿queda algún hueco?»). Dos compuertas distintas sobre UNA redacción — separarlas es lo
 * que impide que la cabecera estrene una segunda forma de decir el mismo desglose.
 *
 * Acá no se calcula nada: los conteos salen de `por_motivo`, que `confianzaDeSalida` y `resumen`
 * arman los dos en UNA pasada sobre las filas que ya recorren.
 */
export function desgloseDeClases(conf) {
  const porMotivo = conf?.por_motivo;
  if (!porMotivo || typeof porMotivo !== "object") return FALTANTES_SIN_CLASE;
  const partes = [];
  let contados = 0;
  const decir = (n, palabra, glifo) => {
    contados += n;
    partes.push(`${n} ${glifo ? `${glifo} ` : ""}${palabra}`);
  };
  // `verificado` se SALTA en los dos bucles: no puede estar en `faltan` (`confianzaDeSalida`
  // sólo empuja lo NO verificado), así que un mapa que lo trajera está mal armado y dibujarlo
  // como faltante sería pintar un estado que ese tablero no tiene.
  for (const e of ESTADOS_DE_CAMPO) {
    if (e === "verificado") continue;
    const n = Number(porMotivo[e] ?? 0);
    if (n > 0) decir(n, ROTULO_DE_ESTADO[e], SIMBOLO_DE_ESTADO[e]);
  }
  for (const [motivo, bruto] of Object.entries(porMotivo)) {
    if (ESTADOS_DE_CAMPO.includes(motivo)) continue;
    const n = Number(bruto ?? 0);
    if (n > 0) decir(n, motivo, null);
  }
  // NADA clasificado no es «clasificado en cero»: es que no se midió la clase (`ciego`/`vacía`).
  if (contados === 0) return FALTANTES_SIN_CLASE;
  const total = Number(conf.n_faltan);
  if (Number.isFinite(total) && total > contados) partes.push(`${total - contados} sin clase declarada`);
  return partes.join(" · ");
}

/** Cómo se presenta el desglose cuando lo que se está componiendo es el resumen de la página. */
export const ROTULO_DESGLOSE_RESUMEN = "de lo que falta";

/**
 * LA CIFRA MÁS GRANDE DE LAS DOS PANTALLAS NO DECÍA DE QUÉ CLASE ERA LO QUE FALTA.
 *
 * Es el defecto que el recibo 0187 midió en la zona 1, el 0188 en el mapa de la pantalla
 * hermana y el 0189 en la compuerta del tablero — los tres sobre `confianzaDeSalida`. Éste es el
 * OTRO contador de la misma página: `resumen()` (verificacion.mjs), el que escribe la CABECERA.
 *
 * MEDIDO el 2026-09-21 sobre el cableado real, con TRES ledgers idénticos salvo POR QUÉ su único
 * campo no está verificado (marca caducada · sólo declarada · ninguna):
 *
 *   «Los Huecos»      `0 de 1 campos verificados · 1 hueco(s) abierto(s)`   → 1 cara de 3
 *   pantalla hermana  `0 de 1 campos ya están verificados`                  → 1 cara de 3
 *   terminal          nombra `vencido` y CALLA las otras dos                → 2 caras de 3
 *
 * Y `resumen.declarados` —computado desde siempre— no lo leía NINGUNA de las tres caras: la
 * tercera vez que un conteo calculado y jamás dibujado señala el defecto (0184 con el `motivo`
 * de la retirada, 0187 con `n_vencidos`/`n_solo_declarados`).
 *
 * ⚠ NO SE PUEDE COMPONER RESTANDO, y eso está MEDIDO: `vencidos` y `declarados` son propiedades
 * que SE SUPERPONEN (una marca `declarado` que caducó es las dos), así que sobre un ledger con UN
 * campo `huecos − vencidos − declarados` da **−1**. `por_motivo` cuenta CLASES y es la única
 * fuente honesta; ver la cabecera de `resumen` en `verificacion.mjs`.
 *
 * LEE LAS DOS FORMAS DEL MISMO NÚMERO, que es la lección del recibo 0193: el contrato del paso 1
 * resuelve `huecos` y la lectura cruda de `resumen()` trae `faltantes`, y `huecos` ES
 * `faltantes.length`. Preguntar por las dos no es tener dos definiciones: es leer el mismo hecho
 * por donde venga.
 *
 * FAIL-CLOSED HACIA LO DECLARADO, como `rastroDeFaltantes` y al revés que `marcaDeHueco`: la
 * cabecera ya AFIRMA que faltan N, así que un resumen sin `por_motivo` dice que no se midió la
 * clase en vez de callarse. Con CERO huecos se calla: no hay nada que componer, y la frase de
 * arriba ya lo dice.
 */
export function desgloseDeResumen(r) {
  if (!r || typeof r !== "object") return "";
  const bruto = Number.isFinite(Number(r.huecos))
    ? Number(r.huecos)
    : (Array.isArray(r.faltantes) ? r.faltantes.length : null);
  if (bruto === 0) return "";
  const cuerpo = desgloseDeClases({ por_motivo: r.por_motivo, n_faltan: bruto });
  if (!cuerpo) return "";
  return `${ROTULO_DESGLOSE_RESUMEN}${bruto == null ? "" : ` (${bruto})`}: ${cuerpo}`;
}
