// salidas-de-la-mac — the ONE registry of the ways data can leave this Mac, and the pure reading of each one's state.
// «Lo que sale de esta Mac» (Tu registro) draws its rows from `REGISTRO_DE_SALIDAS` and from nothing typed on the screen:
// a new exit is a new entry here, and the panel cannot show one that is not in this list. The Vision (STRATEGY.md) fixes the
// exit toward an outside model at exactly one, the advisor's envelope; the other entries are not toward a model.
//
// PURE: no disk, no network, no clock. `acciones/salidas.mjs` reads the switches the app already uses and hands the readings
// here as `fuentes`. This module adds no exit, no switch and no permission: `cambio` only says where each one is turned on or off.
import { RUTAS } from "./contrato.mjs";
import { ESTADOS_DE_SALIDA } from "./contrato-agentes.mjs";
import { lineasDeCondiciones } from "../asesor/condiciones.mjs";

const SIN_SABER = Object.freeze({ cuando: null, legible: false });
const NUNCA = Object.freeze({ cuando: null, legible: true });
/** finco keeps no record of when this one happened: it is neither «never» nor unreadable, and the panel does not invent a date. */
const SIN_REGISTRO = Object.freeze({ cuando: null, legible: true, sinRegistro: true });
/** The saved offer has no usable check (missing, damaged, stale for this install, or a state that never looked anywhere): not «never», and no date is invented. */
const SIN_COMPROBACION = Object.freeze({ cuando: null, legible: true, sinComprobacion: true });
// The offer's states that mean a search asked GitHub and read an answer; `no-leida` is an attempt that failed.
const COMPROBO = new Set(["lista", "al-dia"]);

// A recorded use remains evidence of activity even when its timestamp cannot order it.
function ultimaDe(marcas) {
  if (marcas === null) return SIN_SABER;
  if (!marcas.length) return NUNCA;
  let cuando = null, latest = -Infinity, undated = false;
  for (const mark of marcas) {
    // Date.parse alone accepts bare numbers and rolls impossible calendar dates into the next month.
    let ms = NaN;
    if (typeof mark === "string" && Number.isFinite(Date.parse(mark))) {
      try { ms = Temporal.Instant.from(mark).epochMilliseconds; } catch (e) { if (!(e instanceof RangeError)) throw e; }
    }
    if (!Number.isFinite(ms)) undated = true;
    else if (ms > latest) { latest = ms; cuando = mark; }
  }
  return undated ? { cuando, legible: true, undated } : { cuando, legible: true };
}

const PUERTA = { encendida: "disponible", apagada: "apagada" };
const delaPuerta = (v) => PUERTA[v] ?? "desconocida";

/**
 * One door per household row of this Mac (instalaciones-hogar.mjs): its own port, its own state, and the last phone use only when
 * the household that is open here owns that row, because one household never reads another's sessions.
 */
function puertaDelHogar(fila) {
  const clave = fila === 1 ? "puerta" : `puerta${fila}`;
  // `fila: null` is a window that cannot tell which household it is (the list is unreadable): it owns no door.
  const propia = (f) => f.fila !== null && (f.fila ?? 1) === fila;
  return Object.freeze({
    id: fila === 1 ? "puerta-del-hogar" : `puerta-del-hogar-${fila}`,
    nombre: fila === 1 ? "La puerta del hogar hacia los teléfonos" : "La puerta del segundo hogar hacia los teléfonos",
    hacia: fila === 1
      ? "Los teléfonos que emparejaste. La puerta está pensada para tu red privada (Tailscale)"
      : "Los teléfonos que emparejaste en el segundo hogar de esta Mac. Es otra puerta, con otro puerto, y está pensada para tu red privada (Tailscale)",
    lleva: "Lo que cada persona abre en su teléfono, según su rol: lectura (ve las pantallas, con sus montos), escritura (además categoriza y anota) o capitán (además lo que sólo el capitán decide). Abrir esta puerta no inicia un envío.",
    // «Aparatos» of this window manages only this window's own door; the other row's is managed from its own window, so it has no link here.
    cambio: (f) => (propia(f)
      ? Object.freeze({ ruta: RUTAS.aparatos, texto: "En Aparatos emparejas, revocas teléfonos y enciendes la puerta; apagarla o quitarla no se hace desde esta ventana." })
      : Object.freeze({ ruta: null, texto: f.fila === null
        ? "No pude saber de qué hogar es esta ventana (la lista de instalaciones no se lee), así que no ofrezco administrar esta puerta."
        : "Esta puerta es de otro hogar de esta Mac: se empareja, se revoca y se enciende desde la ventana de ese hogar, no desde ésta." })),
    estadoDe: (f) => delaPuerta(f[clave]),
    rotuloDeUltima: "Último uso de un teléfono",
    ultimaDe: (f) => (!propia(f) || f.dispositivos === null ? SIN_SABER : ultimaDe(f.dispositivos.map((d) => d.ultima_vez))),
  });
}

export const REGISTRO_DE_SALIDAS = Object.freeze([
  Object.freeze({
    id: "asesor",
    nombre: "El sobre del asesor",
    hacia: "Claude (Anthropic)",
    // The conditions are ONE text (`asesor/condiciones.mjs`): the junta's confirmation, «Tu semana», «Tu CFO» and this panel say the same words.
    lleva: `${[0, 1, 4].map((k) => lineasDeCondiciones()[k]).join(" ")} Una consulta tuya en Tu CFO manda además lo que escribes y las vueltas anteriores, tal como las escribiste y aunque no se emita ningún sobre: la garantía de nombres es del sobre y de los datos del libro, no de ese texto, así que escribe sin nombres ni cifras.`,
    cambio: (f) => (f.juntasAjenas?.includes("encendido") && f.agentes?.find((x) => x.id === "junta")?.estado !== "encendido"
      ? Object.freeze({ ruta: null, texto: "El sobre lo envía la junta de otro hogar de esta Mac: se apaga desde la ventana de ese hogar, no desde ésta." })
      : Object.freeze({ ruta: `${RUTAS.registro}#lo-que-corre-solo`, texto: "Se enciende o se apaga en «Lo que corre solo» (la junta del CFO); una consulta tuya en Tu CFO también lo manda." })),
    estadoDe: (f) => {
      const junta = f.agentes?.find((x) => x.id === "junta");
      // The junta of another household's installation on this Mac also sends: «nothing leaves by itself» needs every row's junta read.
      const todas = [junta?.estado, ...(f.juntasAjenas ?? [])];
      // One junta known on is enough to say it sends, whatever the other reads as; only «nothing leaves» needs every read.
      if (todas.includes("encendido")) return "encendida";
      if (!junta || todas.some((e) => e !== "apagado")) return "desconocida";
      return "a-peticion";
    },
    rotuloDeUltima: "Último sobre registrado en esta instalación",
    sinFecha: "Esta instalación no registra ningún sobre. Una consulta tuya, o la junta de otra copia de finco, no aparece aquí.",
    ultimaDe: (f) => ultimaDe(f.bitacora === null ? null : f.bitacora.filter((l) => l.resultado === "emitido").map((l) => l.ts)),
  }),
  Object.freeze({
    id: "version",
    nombre: "La búsqueda de versión nueva",
    hacia: "El sitio público de versiones de finco (GitHub)",
    lleva: "Al buscar pregunta «¿hay una versión más nueva?» a GitHub, y al instalar descarga el paquete de tu chip con su firma y comprueba los dos; quien contesta puede ver la dirección de red desde la que preguntas. Nada de tu hogar.",
    cambio: Object.freeze({ ruta: RUTAS.novedades, texto: "Sólo ocurre cuando tú lo pides: «Buscar versión nueva» o «Instalar» en Novedades, o los mismos actos desde el menú y la barra de la ventana." }),
    estadoDe: () => "a-peticion",
    rotuloDeUltima: "Última comprobación guardada",
    ultimaDe: (f) => {
      if (!f.oferta) return SIN_COMPROBACION;
      if (COMPROBO.has(f.oferta.estado)) return ultimaDe([f.oferta.leida_en]);
      return f.oferta.estado === "no-leida" ? { ...ultimaDe([f.oferta.leida_en]), intento: true } : SIN_COMPROBACION;
    },
  }),
  Object.freeze({
    id: "exportar",
    nombre: "Exportar mis datos",
    hacia: "La carpeta que tú eliges al guardar; si esa carpeta se sincroniza, el .zip viaja con ella",
    lleva: "Todo tu hogar en un .zip sin contraseña: el libro, los estados de cuenta y la configuración. finco no lo cifra.",
    cambio: Object.freeze({ ruta: `${RUTAS.registro}#tus-datos`, texto: "Sólo ocurre cuando pulsas «Exportar mis datos» en Tu registro y eliges la carpeta." }),
    estadoDe: () => "a-peticion",
    ultimaDe: () => SIN_REGISTRO,
  }),
  Object.freeze({
    id: "contador",
    nombre: "Paquete para tu contador",
    hacia: "La carpeta que tú eliges al guardar; si esa carpeta se sincroniza, el .zip viaja con ella",
    lleva: "Un .zip sin contraseña con los movimientos de un año de una sola persona en salud, educación, seguros, impuestos, nómina e intereses, y una hoja que los resume. Sin estados de cuenta ni números completos de cuenta. finco no lo envía: tú lo entregas.",
    cambio: Object.freeze({ ruta: RUTAS.registroContador, texto: "Sólo ocurre cuando eliges el año y la persona en «Paquete para tu contador» y lo guardas desde la ventana de finco." }),
    estadoDe: () => "a-peticion",
    ultimaDe: () => SIN_REGISTRO,
  }),
  puertaDelHogar(1),
  puertaDelHogar(2),
  Object.freeze({
    id: "puerta-del-tablero",
    nombre: "La puerta permanente del tablero",
    hacia: "Los teléfonos que emparejaste con el instalador del tablero. Esta puerta usa otro puerto y está pensada para tu red privada (Tailscale)",
    lleva: "Páginas de sólo lectura, con sus montos: el Tablero, Pagos y deuda, Planear y Tu gasto, a todo teléfono que admitiste con su código; «Aparatos» no administra esta puerta. Abrir esta puerta no inicia un envío.",
    cambio: Object.freeze({ ruta: RUTAS.registro, texto: "Se instala o se quita fuera de esta ventana, con el instalador del tablero; esta ventana no lo enciende ni lo apaga." }),
    estadoDe: (f) => delaPuerta(f.tablero),
    rotuloDeUltima: "Último uso anotado en esta instalación",
    ultimaDe: (f) => (f.tableroUso == null ? SIN_SABER : ultimaDe(f.tableroUso)),
  }),
]);

/**
 * The rows of the panel: one per registry entry, in its order, with the state and last time read from `fuentes`.
 * `registro` is a parameter so a test can prove the rows come from it and not from typed text; production passes `REGISTRO_DE_SALIDAS`.
 */
export function filasDeSalidas(fuentes, registro) {
  return registro.map((s) => {
    const estado = s.estadoDe(fuentes ?? {});
    return { id: s.id, nombre: s.nombre, hacia: s.hacia, lleva: s.lleva, cambio: typeof s.cambio === "function" ? s.cambio(fuentes ?? {}) : s.cambio, rotuloDeUltima: s.rotuloDeUltima ?? "Última vez", sinFecha: s.sinFecha ?? null, estado: ESTADOS_DE_SALIDA.includes(estado) ? estado : "desconocida", ultima: s.ultimaDe(fuentes ?? {}) };
  });
}

/**
 * What the panel says on top. `nada` only when every row was read and none is on or open: a row that could not be read never lets the panel say
 * that nothing leaves (blind is not green); an open door is not a send, but it is not «nothing» either.
 */
export function resumenDeSalidas(filas) {
  if (filas.some((f) => f.estado === "desconocida")) return "sin-saber";
  if (filas.some((f) => f.estado === "encendida")) return "algo";
  return filas.some((f) => f.estado === "disponible") ? "puertas" : "nada";
}
