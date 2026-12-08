// huecos-lista — lo que la LISTA de «Los Huecos» decide, sin dibujar nada. PURA: sin `fs`, sin
// ledger, sin red, sin reloj.
//
// Nació como la página de «Los Huecos» en su propio puerto (`huecos-pantalla.mjs`, recibos 0166-0201).
// Desde el recibo 0319 esa página es la pantalla `/huecos` de la app local, y su DIBUJO vive en
// `app-local/pantallas/huecos.mjs`; acá quedan sólo los jueces que la pantalla sigue consultando por
// medio del acto `acciones/huecos.mjs`: el filtro por panel (con el cajón de lo que ningún panel usa),
// la agrupación por cosa, la CARA del cero (`vacioDeLista`: vacío no es un solo hecho), las palabras de
// la confianza de un panel y la traducción de un `<form>` al pedido.

import { DEPENDENCIAS, estadoDeConfianza } from "./verificacion.mjs";
import { TABLERO_SIN_TABLERO, GLOSA_SIN_TABLERO } from "./huecos-estado.mjs";
import { vistasDeSlot } from "./cierre-de-huecos.mjs";

// La palabra del cajón vive en `huecos-estado.mjs` (recibo 0191); acá se re-exporta porque es CLAVE
// del filtro.
export { TABLERO_SIN_TABLERO, GLOSA_SIN_TABLERO };

/**
 * La PALABRA de cada estado de la ZONA 1. `sin datos` es la que faltaba: hasta el 2026-09-20
 * esta zona sólo sabía decir «confiable» o «faltan N», así que un tablero cuyas entidades NO
 * EXISTEN —no hay tarjetas, no hay préstamos— se pintaba verde. La cascada la decide
 * `estadoDeConfianza`; acá sólo se le pone nombre.
 */
export const ROTULO_DE_CONFIANZA = {
  "confiable": "confiable",
  "sin-datos": "sin datos",
  "no-confiable": "no confiable",
};

/** La leyenda de la zona 1. `sin-datos` la necesita más que las otras dos: no es un matiz de verde. */
export const GLOSA_DE_CONFIANZA = {
  "confiable": "todos los campos que necesita están verificados",
  "sin-datos": "no hay NI UN campo que medir: esto no es un visto bueno, es que no se miró",
  "no-confiable": "le faltan campos por verificar",
};

/** El tablero «todos», que no es un tablero: es la ausencia de filtro. Nombrarlo evita un `null`. */
export const TABLERO_TODOS = "";

/**
 * Los tableros que este hueco desbloquea. Sale de `vistasDeSlot`, que lee `DEPENDENCIAS` — la
 * única tabla donde el repo declara qué necesita cada salida. Una lista propia acá envejecería
 * mientras la pantalla se sigue dibujando.
 */
export function tablerosDeHueco(h) {
  return vistasDeSlot(h?.entidad, h?.campo);
}

/** Los huecos que no sostienen NINGÚN tablero. Es el complemento exacto de los 11 filtros. */
export function huecosSinTablero(huecos = []) {
  return (huecos ?? []).filter((h) => tablerosDeHueco(h).length === 0);
}

/**
 * La lista filtrada. `tablero` vacío ⇒ todos. Un tablero DESCONOCIDO no cae en silencio a
 * "todos": devuelve `{ok:false}` y la pantalla lo dice — un filtro que se ignora solo enseña a
 * desconfiar de lo que se está viendo.
 *
 * `TABLERO_SIN_TABLERO` es el CAJÓN, no un tablero más: se contesta ANTES de preguntarle a
 * `DEPENDENCIAS`, porque ahí no está ni va a estar.
 */
export function filtrarPorTablero(huecos = [], tablero = TABLERO_TODOS) {
  if (!tablero) return { ok: true, tablero: TABLERO_TODOS, huecos };
  if (tablero === TABLERO_SIN_TABLERO) return { ok: true, tablero, huecos: huecosSinTablero(huecos) };
  if (!Object.hasOwn(DEPENDENCIAS, tablero)) return { ok: false, motivo: "tablero-desconocido", huecos };
  return { ok: true, tablero, huecos: huecos.filter((h) => tablerosDeHueco(h).includes(tablero)) };
}

/**
 * De lo que manda un `<form>` a la petición que entiende la app.
 *
 * Es traducción de TRANSPORTE, no una decisión: los mismos campos que `filaDeHueco` escribe como
 * `name=`, leídos de vuelta. Los guards (fuente obligatoria, vía que cambió, valor negativo,
 * lectura dudosa) siguen viviendo en `planDeCierre`, que es el juez de los dos caminos.
 */
export function peticionDeFormulario(cuerpo = {}) {
  const s = (k) => {
    const v = cuerpo[k];
    return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
  };
  const p = {
    entidad: s("entidad"), etiqueta: s("etiqueta"), campo: s("campo"), via: s("via"),
  };
  const fuente = s("fuente");
  if (fuente) p.fuente = fuente;
  const valor = s("valor");
  if (valor) p.valor = valor;
  // El acompañante de §CAT es TEXTO LIBRE («sin IVA, al 31-ago, con saldo supuesto»): no se
  // normaliza más allá del recorte, porque recortarle algo más sería editarle la letra chica.
  const acompanante = s("acompanante");
  if (acompanante) p.acompanante = acompanante;
  const archivo = s("archivo");
  const indice = s("indice");
  // El documento elegido viaja EN LA PETICIÓN, que es lo que permite que el servidor no tenga
  // sesión: lo que en la página de `--verificar` vive en RAM, acá vive en campos ocultos.
  if (archivo && indice != null) {
    p.senalado = {
      archivo, indice: Number(indice), emisor: s("emisor") ?? "",
      // LA HUELLA DEL DOCUMENTO viaja con el índice porque el índice sólo significa algo dentro
      // de ESOS bytes. Se lleva tal cual llegó (vacía si no llegó): quien la juzga es
      // `cerrarHueco`, que la vuelve a medir contra el archivo. Rellenarla acá con un default
      // sería fabricar la prueba que el guard va a mirar.
      huella: s("huella") ?? "",
      ocr: cuerpo.ocr === "1", dudoso: cuerpo.dudoso === "1", acepto: cuerpo["acepto-dudoso"] === "1",
    };
  }
  return p;
}

/**
 * P3 · AGRUPAR POR ENTIDAD, conservando el orden que traiga la lista.
 *
 * Los huecos siguen siendo los mismos y ninguno se pierde: lo único que cambia es que los de una
 * misma entidad quedan juntos bajo un encabezado, para que su nombre —lo REPETIDO— se diga una
 * vez y el CAMPO —lo que distingue— pueda ser el título de cada renglón.
 *
 * El grupo hereda la posición de su PRIMER hueco, así que el orden de P4b se conserva: la
 * entidad con la marca más vieja sigue saliendo primero.
 */
export function agruparPorEntidad(huecos = []) {
  const grupos = [];
  const porClave = new Map();
  for (const h of huecos) {
    const clave = `${h.entidad}|${h.etiqueta}`;
    let g = porClave.get(clave);
    if (!g) { g = { entidad: h.entidad, etiqueta: h.etiqueta, huecos: [] }; porClave.set(clave, g); grupos.push(g); }
    g.huecos.push(h);
  }
  return grupos;
}

/** Los casos de una lista vacía. CERRADO: lo que no está acá no se puede dibujar. */
export const CASOS_DE_VACIO = ["todos", "confiable", "sin-datos", "no-confiable", "sin-medir", "sin-tablero"];

/**
 * CERO HUECOS NO ES UN HECHO: SON VARIOS, Y OPUESTOS.
 *
 * MEDIDO el 2026-09-21 sobre un ledger sintético: filtrando por `tablero:vida` —que la zona 1
 * pinta `✓ confiable`, con su campo verificado— la lista decía «Este tablero no tiene huecos
 * abiertos»; filtrando por `tablero:patrimonio` —que la zona 1 pinta `⊘ sin datos`, porque el
 * ledger no tiene NI UNA cuenta— la lista decía **la misma frase, palabra por palabra**. Dos
 * hechos opuestos (está todo hecho · no hay nada que medir) con una sola cara, y la que se lee
 * es la tranquilizadora: en la zona 2 es donde el capitán concluye «con esto ya terminé».
 *
 * Es la vacuidad de los recibos 0168/0169/0170 reapareciendo un renglón más abajo: allá la
 * arreglamos en el VEREDICTO de la zona 1 y acá seguía decidiéndose por `huecos.length === 0`,
 * que no sabe de dónde viene ese cero. El juez es el MISMO `estadoDeConfianza` que dibuja la
 * zona 1 — dos zonas de la misma página no pueden decir dos cosas del mismo tablero.
 *
 * Acá no se calcula nada nuevo: se lee el estado que `confianzaDeSalida` ya emitió por tablero.
 * Fail-closed: un tablero que no figura en el panel cae en `sin-medir`, jamás en la frase buena.
 */
export function vacioDeLista({ tablero = TABLERO_TODOS, confianza = [] } = {}) {
  const panel = confianza ?? [];
  if (!tablero) {
    // SIN FILTRO la frase de siempre es CIERTA (no queda un hueco abierto) y se conserva. Lo que
    // se le agrega es el denominador que falta: cero huecos no es «se puede confiar en todo»
    // mientras haya tableros cuyas entidades no existen.
    const vacios = panel.filter((c) => estadoDeConfianza(c) === "sin-datos").map((c) => c.salida);
    return { caso: "todos", estado: null, alarma: vacios.length > 0, sin_datos: vacios };
  }
  // EL CAJÓN NO TIENE CONFIANZA QUE PREGUNTAR, y preguntársela al panel lo tiraría a `sin-medir`
  // —«no se pudo medir en qué estado está»— que sobre el cajón es FALSO: no es un tablero, no
  // tiene estado, y nadie falló al medirlo. Se contesta antes de mirar el panel.
  if (tablero === TABLERO_SIN_TABLERO) {
    return { caso: "sin-tablero", estado: null, alarma: false, sin_datos: [] };
  }
  const c = panel.find((x) => x?.salida === tablero);
  if (!c) {
    return { caso: "sin-medir", estado: null, alarma: true, sin_datos: [] };
  }
  const e = estadoDeConfianza(c);
  if (e === "sin-datos") {
    return { caso: "sin-datos", estado: e, alarma: true, sin_datos: [tablero] };
  }
  if (e === "no-confiable") {
    // DISCREPANCIA, y se NOMBRA. La zona 1 cuenta campos que faltan y esta lista cuenta huecos
    // abiertos: si una dice N y la otra cero, callarlo deja al capitán leyendo «listo» sobre un
    // tablero que arriba está en rojo.
    return { caso: "no-confiable", estado: e, alarma: true, sin_datos: [] };
  }
  return { caso: "confiable", estado: e, alarma: false, sin_datos: [] };
}
