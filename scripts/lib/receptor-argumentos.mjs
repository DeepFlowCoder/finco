// The receiver's command-line flags: the allowlist, the flags that take no value, and the parser that
// refuses anything else before the receiver reads a file or opens a port.
import { mensajeBanderaDesconocida } from "./cli-args.mjs";

// LISTA BLANCA de banderas (regla dura del repo, recibo 0099). Una bandera desconocida cae al
// default y sale con exit 0 y aspecto normal — el instrumento mintiendo en la dirección que
// tranquiliza. Acá sería peor: `--puertoo 9000` dejaría al capitán mirando un puerto que nadie
// sirve mientras el receptor escucha en otro.
const BANDERAS = new Set([
  "etiqueta", "puerto", "espera", "prestaciones", "tarjetas", "gastos", "eventos",
  "db", "store", "html", "plantilla", "taxonomia",
  "comprobar", "sin-participante", "borrador", "borrar-borrador",
  // Las dos superficies de huecos RETIRADAS (recibo 0319): se reconocen sólo para negarse por nombre.
  "verificar", "huecos-app",
  // La raíz de los estados de cuenta y los perfiles de `señalar`: los usa «Los Huecos» de la app.
  "estados", "perfiles",
  // El permiso de montos del proceso de la puerta histórica de pagos (sólo arneses).
  "montos",
  // La cuarta: la puerta de «Pagos y deuda». El nombre y la cuenta de la tailnet van JUNTOS o no
  // van; `--raiz` es la raíz de la cobertura (las pruebas no leen `data/`, como `pagos --raiz`).
  "pagos", "tailnet-host", "tailnet-usuario", "raiz",
  // La quinta: la app local. `--entrada` es dónde deja la URL de un solo uso; las otras tres son
  // los archivos del capitán que la categorización escribe (los mismos nombres que en los CLI).
  "app", "entrada", "local", "reclasificaciones", "sesion", "bitacora",
  // …y el registro de lo aplicado al libro (D9, recibo 0335), que escribe `categorizar --aplicado`.
  "aplicado",
  // …y el store de las ETIQUETAS (recibo 0346), el cuarto archivo que la categorización escribe.
  "etiquetas",
  // La sexta: la puerta permanente. `--sesiones` y `--enrolar` son los dos archivos del juez
  // (el de las sesiones y el de la ventana); el nombre y la cuenta de la tailnet, los de `--pagos`.
  "tablero", "sesiones", "enrolar", "hogar", "hogar-dir",
  // The standalone form's own tailnet machine name (the phone's Host), not a flag of the permanent door.
  "nombre-formulario",
]);
// Banderas SIN valor. Sin esta lista se comerían el siguiente token como si fuera su valor y el
// argumento de atrás desaparecería en silencio (mismo criterio que `onboarding-mantenimiento`).
const BOOLEANAS = new Set(["comprobar", "sin-participante", "borrar-borrador", "verificar", "huecos-app", "montos", "pagos", "app", "tablero", "hogar"]);

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { console.error(`onboarding-formulario: argumento no reconocido: ${a}`); process.exit(2); }
    const k = a.slice(2);
    if (!BANDERAS.has(k)) { console.error(`onboarding-formulario: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    out[k] = BOOLEANAS.has(k) ? true : argv[++i];
  }
  return out;
}
