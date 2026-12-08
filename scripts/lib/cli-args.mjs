// Parser de flags CLI, función PURA y testeable. Un flag en `booleanas` vale `true` y NO
// consume el token siguiente; todo otro `--flag` consume su valor. Los posicionales van a `_`.
//
// SPEC-F2§A1 — nace de un bug de la activación en vivo (2026-08-11): `verificar.mjs` trataba
// TODO `--flag` como si llevara valor, así que `saldos --backfill --convencion deuda` hacía
// que `--backfill` se COMIERA `--convencion` y el guard rechazaba con [convencion-obligatoria]
// un comando que SÍ la traía (workaround usado en vivo: `--backfill si`). Peor todavía con el
// orden inverso: `--backfill` al final quedaba `undefined` y corría OTRO subcomando en
// silencio. `onboarding-mantenimiento.mjs` ya había pagado la lección con su set BOOLEANAS;
// esto porta el patrón a un lib compartido, no lo reinventa.
//
// SEGUNDA LECCIÓN (2026-08-31): un parser que ACEPTA toda `--bandera` que no conoce miente en
// la dirección que tranquiliza. El capitán corrió el tablero contra SU base y salió con datos
// de EJEMPLO: la bandera desconocida se guardó sin usarse, el script cayó al fixture, exit 0,
// salida de aspecto normal. Un `--bd` mal tecleado hoy haría lo mismo. Por eso `conocidas`:
// una lista blanca por CLI, y todo lo demás se RECHAZA nombrando la bandera. Fail-closed.
export function parseArgs(argv, booleanas = new Set(), conocidas = null) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      if (conocidas && !conocidas.has(k)) throw new BanderaDesconocida(a, conocidas);
      out[k] = booleanas.has(k) ? true : argv[++i];
    } else {
      out._.push(a);
    }
  }
  return out;
}

// El mensaje es PURO y compartido: todo CLI de este repo rechaza con la MISMA forma, para que
// nombrar la bandera no dependa de que cada script se acuerde de escribirlo bien.
export function mensajeBanderaDesconocida(bandera, conocidas) {
  const validas = [...conocidas].sort().map((k) => `--${k}`).join(" ");
  return `bandera no reconocida: ${bandera}\n  banderas válidas: ${validas}`;
}

export class BanderaDesconocida extends Error {
  constructor(bandera, conocidas) {
    super(mensajeBanderaDesconocida(bandera, conocidas));
    this.name = "BanderaDesconocida";
    this.bandera = bandera;
  }
}

// Envoltura para los CLIs que usan el parser compartido: rechaza con exit 2 nombrando la
// bandera, en vez de dejar que el stack trace de un throw parezca un bug del script.
export function parseArgsCLI(nombre, argv, booleanas = new Set(), conocidas = null) {
  try {
    return parseArgs(argv, booleanas, conocidas);
  } catch (e) {
    if (!(e instanceof BanderaDesconocida)) throw e;
    console.error(`${nombre}: ${e.message}`);
    process.exit(2);
  }
}
