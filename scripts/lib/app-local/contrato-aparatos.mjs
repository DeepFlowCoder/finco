// «Aparatos» (FIC-38): the routes, the gaps and the validator of the household's devices screen. It lives
// apart because `contrato.mjs` cannot grow; it imports nothing.

/** SÓLO la Mac y sólo el capitán; el código de un solo uso se muestra en la respuesta del POST, jamás en una URL de la Mac. */
export const RUTAS_APARATOS = Object.freeze({
  aparatos: "/aparatos",
  aparatosEmparejar: "/aparatos/emparejar",
  aparatosRevocar: "/aparatos/revocar",
  // Encender la puerta desde la pantalla: lo MISMO que `sh ops/hogar.sh instalar`, tras una confirmación.
  aparatosEncender: "/aparatos/encender",
  // The people of the household: the same list as `sh ops/hogar.sh persona|rol`.
  aparatosPersona: "/aparatos/persona",
  aparatosRol: "/aparatos/rol",
  // El atajo «Gasto» del iPhone (FIC-65): la Mac abre la ventana; el atajo teclea el código en `atajoEmparejar`.
  aparatosEmparejarAtajo: "/aparatos/emparejar-atajo",
  atajoEmparejar: "/atajo/emparejar",
  // Desde finco en el iPhone ya emparejado: abre la ventana del atajo atada al nodo de ESA sesión (`atajo-disco.mjs`).
  atajoConectar: "/atajo/conectar",
  // La identidad de la app instalable (`identidad-instalable.mjs`): manifiesto e iconos del mismo origen.
  manifiesto: "/manifest.webmanifest",
  icono32: "/icono-32.png",
  icono180: "/icono-180.png",
  icono192: "/icono-192.png",
  icono512: "/icono-512.png",
});

/**
 * The numbered contract between the iPhone app (which TestFlight updates by itself) and the door (which the household's
 * administrator updates on the Mac, and can roll back). `aceptadoHasta` is the date from which the door stops accepting
 * that number, and `reemplazadoEn` the date of the release that replaced it. A door keeps accepting a number for at least
 * 90 days after its replacement (a TestFlight build lasts 90 days), so a phone that was not updated
 * still works; `contrato-app-puerta.test.mjs` fails when an entry breaks it. Add an entry when the app and the door
 * stop understanding each other; never edit a date already published.
 */
const DIAS_DE_GRACIA = 90;
const HISTORIAL = Object.freeze([
  Object.freeze({ numero: 1, desde: "v1.13", reemplazadoEn: null, aceptadoHasta: null }),
]);
/** `numero`: what this door speaks (the newest of the history); `minimo`: the oldest it still accepts (the oldest entry with no end date). */
export const CONTRATO = Object.freeze({
  historial: HISTORIAL,
  gracia: DIAS_DE_GRACIA,
  numero: HISTORIAL[HISTORIAL.length - 1].numero,
  minimo: Math.min(...HISTORIAL.filter((e) => e.aceptadoHasta === null).map((e) => e.numero)),
});

/**
 * What finco's iPhone app (`ios/`) reads from the phone door and the «Aparatos» QR. The app mirrors these values in
 * `ios/FincoCore/Sources/FincoCore/DoorContract.swift`; the door keeps its own constants, and
 * `scripts/lib/aparatos-iphone.test.mjs` proves each value against the real door and that mirror. The QR is built from
 * `entryPath` and `codeField`, so the app and «Aparatos» read one source.
 */
export const IPHONE_APP = Object.freeze({
  // The door stays http inside the tailnet (docs/atajo-gasto.md); https is a separate decision.
  scheme: "http",
  // The closed row table of `FILAS_DE_HOGAR` (instalaciones-hogar.mjs), which this file cannot import: row N is `ports[N - 1]`
  // and `cookies[N - 1]`. The QR names the door's port; the app reads the row's cookie name from this table and never from the
  // QR, so a QR cannot make the app send a session under a name the door does not use. `aparatos-iphone.test.mjs` proves both.
  ports: Object.freeze([8094, 8194]),
  entryPath: "/entrar",
  codeField: "codigo",
  codeLength: 8,
  codeAlphabet: "ABCDEFGHJKMNPQRSTUVWXYZ23456789",
  cookies: Object.freeze(["hogar_sesion", "hogar_sesion_2"]),
  home: "/tarjetas",
  // The page's own «Tus hogares» link (`RUTAS_TARJETAS.hogares`): the app answers it with its own list of this iPhone's pairings.
  households: "/hogares",
  // «Salir» on a page, and the app's own when the Keychain did not take a new session: the door revokes it there.
  signOut: "/salir",
  // The door's answer once it closed the session: a redirect to the entry page. Anything else, or no answer, leaves the
  // app not knowing whether the row is still live.
  signOutStatus: 303,
  // A fixed, small answer behind the session: 200 while the session lives, the denial page once it does not.
  probe: RUTAS_APARATOS.manifiesto,
  // The member of that manifest that holds the household's name as the door's pages say it: the one name the app's list and notes use.
  householdField: "hogar",
  // The contract number the app speaks and the oldest door number it works with (0: a door that predates numbering, which
  // says neither). The door's probe answer names, in these two members of the manifest, the number it speaks and the oldest it accepts.
  contract: CONTRATO.numero,
  oldestDoor: 0,
  contractField: "contrato",
  oldestField: "contratoMinimo",
  deniedStatus: 403,
  deniedPrefix: "No se pudo entrar (",
  // The session judge's refusals that only pairing again can mend; any other refusal shows the door's own page.
  pairAgain: Object.freeze(["sin-sesion", "sesion-revocada", "sesion-caducada", "nodo-cambio", "dispositivo-distinto"]),
});

export const HUECOS_APARATOS = Object.freeze(["aparatos-persona-desconocida", "aparatos-aparato-desconocido", "aparatos-lista-ilegible", "aparatos-ventana-no-abierta", "aparatos-persona-en-lectura",
  "aparatos-tailscale-caido", "aparatos-tailscale-sin-programa", "aparatos-puerto-ocupado", "aparatos-version-no-aprobada", "aparatos-serve-ajeno",
  "aparatos-serve-ilegible", "aparatos-puerta-desconocida", "aparatos-no-encendio", "aparatos-persona-invalida", "aparatos-cuenta-repetida"]);

/** Same shape as `esIdPersona` (personas-hogar.mjs), which the contract cannot import: it reaches back here through rutas-hogar. */
export const idDePersona = (v) => typeof v === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(v);

/** «Aparatos»: la puerta, las personas y los aparatos ya leídos; el código y su QR sólo viajan en el emparejamiento abierto. */
function erroresDeAparatosPagina(a) {
  if (!a || typeof a !== "object") return ["aparatos:sin-forma"];
  const e = [];
  if (!["encendida", "apagada", "ocupada", "desconocida"].includes(a.puerta?.estado)) e.push("aparatos:puerta-sin-forma");
  if (typeof a.comando !== "string" || !a.comando) e.push("aparatos:comando-sin-forma");
  if (!["ok", "ilegible"].includes(a.lista)) e.push("aparatos:lista-sin-forma");
  if (!Array.isArray(a.personas) || a.personas.some((p) => !idDePersona(p?.persona) || typeof p.nombre !== "string"
    || typeof p.login !== "string" || !["capitan", "lectura", "escritura"].includes(p.rol)
    || ![true, false, null].includes(p.enLaRed))) e.push("aparatos:personas-sin-forma");
  if (typeof a.cuentaPropia !== "string" && a.cuentaPropia !== null) e.push("aparatos:cuenta-propia-sin-forma");
  if (a.sinAtajo !== undefined && a.sinAtajo !== true) e.push("aparatos:sin-atajo-sin-forma");
  if (!Array.isArray(a.dispositivos) || a.dispositivos.some((d) => !idDePersona(d?.persona) || typeof d.id !== "string"
    || !["navegador", "atajo"].includes(d.tipo) || typeof d.dispositivo !== "string" || !["viva", "caducada", "revocada"].includes(d.estado))) e.push("aparatos:dispositivos-sin-forma");
  const c = a.confirmar;
  if (c !== null && (!c || !["encender", "navegador", "atajo"].includes(c.tipo) || (c.tipo !== "encender" && !idDePersona(c.persona)))) e.push("aparatos:confirmar-sin-forma");
  const m = a.emparejamiento;
  if (m !== null && (!m || typeof m.codigo !== "string" || typeof m.nombre !== "string" || typeof m.vence !== "string"
    || !["navegador", "atajo"].includes(m.tipo) || (m.svg !== null && !/^<svg /.test(m.svg ?? "")) || (m.url != null && typeof m.url !== "string"))) e.push("aparatos:emparejamiento-sin-forma");
  return e;
}

/**
 * «Anota un gasto» en la puerta del hogar (`ofrecer`: el botón) y, tras abrir la ventana, el enlace que corre «Gasto emparejar»
 * (`enlace`, que sólo viaja en esa respuesta, y `vence`).
 */
function erroresDeConectarAtajo(c) {
  if (c === undefined) return [];
  const conBoton = c?.ofrecer === true && c.enlace === undefined;
  const abierto = typeof c?.enlace === "string" && typeof c.vence === "string" && /^shortcuts:\/\/run-shortcut\?name=Gasto%20emparejar&input=text&text=/.test(c.enlace);
  return conBoton || abierto ? [] : ["anotar:conectar-atajo-sin-forma"];
}

export const erroresDeAparatos = (estado) => (estado.pagina === "aparatos" ? erroresDeAparatosPagina(estado.aparatos)
  : estado.pagina === "anotar" ? erroresDeConectarAtajo(estado.conectarAtajo) : []);
