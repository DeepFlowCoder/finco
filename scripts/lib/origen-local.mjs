// @ts-check
/**
 * scripts/lib/origen-local.mjs — ¿ESTA PETICIÓN VINO DE LA PANTALLA DEL CAPITÁN?
 *
 * PURO: entra un par de cabeceras y el puerto, sale un veredicto NOMBRADO. Sin `fs`, sin red,
 * sin reloj. El socket y el 403 viven en el receptor; acá sólo se juzga.
 *
 * POR QUÉ EXISTE, y está MEDIDO (recibo 0174). Escuchar en `127.0.0.1` impide que OTRA máquina
 * se conecte, y eso es lo único que impide. NO impide que el navegador del propio capitán sea
 * el mensajero:
 *
 *   · LECTURA — **DNS rebinding**. Una página cualquiera resuelve su propio dominio a
 *     127.0.0.1 y a partir de ahí sus peticiones son MISMO ORIGEN para el navegador, así que su
 *     JavaScript LEE la respuesta. Medido en vivo sobre «Los Huecos»: un `GET /` con
 *     `Host: evil.example:<puerto>` devolvió la pantalla ENTERA (16 131 bytes, con el monto
 *     centinela dentro) y `GET /api/estado?montos=1` devolvió el JSON entero. Eso es
 *     exactamente «los datos del capitán salieron de su máquina».
 *   · ESCRITURA — **CSRF**. Un `<form>` de un sitio cualquiera puede POSTear a este puerto.
 *     Medido: `POST /api/apagar` con `Origin: https://evil.example` contestó 200 y APAGÓ la app.
 *
 * LAS DOS PREGUNTAS SON DISTINTAS Y LLEVAN DOS CABECERAS (la misma forma que el token de
 * revisión y la huella del documento en los recibos 0171/0172: un hecho, un guard):
 *
 *   · `Host` contesta **¿a qué nombre le habló el navegador?** Bajo rebinding ese nombre es el
 *     del atacante, porque es lo que el capitán tiene en la barra. La nuestra dice
 *     `127.0.0.1:<puerto>` y nada más.
 *   · `Origin` contesta **¿desde qué página se disparó?** Un POST cruzado lo trae SIEMPRE, y es
 *     el del atacante.
 *
 * EL `Host` ES FAIL-CLOSED Y EL `Origin` NO, y la asimetría es deliberada y está declarada:
 *   · sin `Host` se NIEGA (`host-ausente`). HTTP/1.1 lo exige; su ausencia es un cliente raro,
 *     no el navegador del capitán.
 *   · sin `Origin` se ADMITE. Exigirlo rompería `curl` —incluida la línea de apagado que el
 *     propio receptor imprime— y, sobre todo, que un navegador mande `Origin` en un POST del
 *     MISMO origen no se puede medir desde acá. Un guard que le apaga la pantalla al capitán
 *     en su propio Safari es peor que el agujero que cierra. Lo que se niega es un `Origin`
 *     FORÁNEO, que es lo que el ataque produce, y eso sí es universal.
 *
 * `Origin: null` (un iframe con `sandbox`, una página con `no-referrer`) es FORÁNEO: no es una de
 * nuestras tres formas. MEDIDO EN CHROME (recibos 0256 y 0257): con `referrer-policy: no-referrer`
 * el POST de un `<form>` del MISMO origen sale con `Origin: null` (y `Sec-Fetch-Site:
 * same-origin`), así que una pantalla con esa política se niega a sí misma. La cura vive en la
 * PÁGINA, no acá: toda superficie con este portero sirve `REFERENTE_DE_PORTERO` (`same-origin`,
 * `lib/pagina-local.mjs`) y entonces su `Origin` vuelve a ser el suyo. Este juez NO se afloja: ni
 * `null` con cookie, ni `null` con `Sec-Fetch-Site` — cada uno sería un guard nuevo.
 *
 * ═══ UN SEGUNDO NOMBRE LEGÍTIMO: el de la máquina en la tailnet (SPEC-tablero§14-G, recibo 0255) ═══
 *
 * La pantalla de «Pagos y deuda» se publica con `tailscale serve`, así que ahí el navegador del
 * capitán —en su TELÉFONO— le habla al NOMBRE de la Mac en la tailnet, no a 127.0.0.1. Por eso
 * `peticionEsLocal` gana `nombresPermitidos`: los nombres que, ADEMÁS de los locales, son esta
 * pantalla. Es la MISMA función con un parámetro más, no una copia: dos porteros se separan, y el
 * que se queda atrás es el que un día deja pasar un `Host` forjado. Sin el parámetro el juez es
 * exactamente el de siempre (los tests de «Los Huecos» no se tocaron).
 *
 * Cada nombre permitido es `{ esquema, nombre, puerto }` y se compara ENTERO: el `Host` contra
 * `nombre` + `puerto` (sin puerto explícito vale el del esquema: 80 ó 443), y el `Origin` contra
 * los tres. El nombre se compara sin mayúsculas y sin el punto final del FQDN.
 *
 * ═══ Y LA TERCERA PREGUNTA: ¿QUIÉN? (`identidadDeServe`) ═══
 *
 * `Host` y `Origin` dicen a QUÉ nombre y desde QUÉ página; no dicen QUIÉN. Por la tailnet, quien
 * lo dice es Tailscale Serve: agrega `Tailscale-User-Login` con la cuenta del dispositivo que
 * pregunta. MEDIDO EN VIVO el 2026-10-06 con `tailscale serve --http` sobre un puerto de descarte
 * (recibo 0255): la cabecera llega con la cuenta del capitán; una `Tailscale-User-Login` FORJADA
 * por el cliente se REEMPLAZA por la verdadera; el `Host` llega tal como el navegador lo escribió
 * (`<nombre>:<puerto>`); y un `Host` que no es el nombre publicado (127.0.0.1, la IP, uno ajeno)
 * lo contesta Serve con 404 sin pasarlo a este proceso. De ahí las tres reglas:
 *   · `Host` de la tailnet ⇒ la identidad DEBE estar y DEBE ser la del capitán;
 *   · `Host` local SIN marcas del proxy ⇒ la Mac misma, no se pide identidad;
 *   · `Host` local CON marcas del proxy (`Tailscale-User-Login` o `X-Forwarded-For`) ⇒ se NIEGA.
 *     Hoy es inalcanzable por la tailnet (Serve no reenvía un `Host` que no es el suyo, medido);
 *     se escribe para que el día que un Serve nuevo reescriba el `Host` a 127.0.0.1 el guard se
 *     ponga ROJO a gritos en vez de dejar entrar la tailnet entera como si fuera la Mac.
 * Un proceso local puede forjar las tres cabeceras: ese proceso ya tiene el ledger y queda fuera
 * del modelo de amenaza, declarado (`SPEC-privacy-finanzas§4`).
 */

/** Los motivos son un vocabulario CERRADO: lo que no está acá no se puede negar por origen. */
export const MOTIVOS_DE_ORIGEN = {
  "host-ausente": "la petición no dijo a qué nombre le habla",
  "host-no-local": "la petición le habla a otro nombre, no a 127.0.0.1 de esta máquina",
  "origen-foraneo": "la petición se disparó desde otra página",
};

/** Los nombres que SON esta máquina. Cerrada: `0.0.0.0` no está, y no es un olvido. */
const NOMBRES_LOCALES = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Parte un `Host:` en nombre y puerto sin `new URL` (que exigiría un esquema y aceptaría cosas
 * que una cabecera `Host` no es). Un IPv6 va entre corchetes, así que el ÚLTIMO `:` sólo separa
 * el puerto cuando cae después del `]`.
 */
function partirHost(host) {
  const s = String(host).trim();
  if (s === "") return null;
  const cierre = s.lastIndexOf("]");
  const dosPuntos = s.lastIndexOf(":");
  if (dosPuntos > cierre && dosPuntos !== -1) {
    const puerto = s.slice(dosPuntos + 1);
    if (!/^\d+$/.test(puerto)) return null;
    return { nombre: s.slice(0, dosPuntos), puerto: Number(puerto), explicito: true };
  }
  // Sin puerto explícito el navegador habló al 80. No se supone el nuestro: suponerlo sería
  // regalarle el guard a cualquiera que omita el puerto. (`explicito` existe para los nombres de
  // la tailnet: por HTTPS el navegador omite el 443, y ahí el puerto ausente es el del ESQUEMA.)
  return { nombre: s, puerto: 80, explicito: false };
}

/** El puerto que un navegador omite para cada esquema. Cerrado: otro esquema no tiene default. */
const PUERTO_DEL_ESQUEMA = { http: 80, https: 443 };

/** Un nombre de DNS se compara sin mayúsculas y sin el punto final del FQDN. */
const normalizarNombre = (n) => String(n).trim().toLowerCase().replace(/\.$/, "");

/** ¿`p` (de `partirHost`) es exactamente el nombre permitido `n`? Fail-closed ante una `n` rota. */
function esNombrePermitido(p, n) {
  if (!n || typeof n.nombre !== "string" || n.nombre.trim() === "") return false;
  if (!Object.hasOwn(PUERTO_DEL_ESQUEMA, n.esquema) || !Number.isInteger(n.puerto)) return false;
  const puerto = p.explicito ? p.puerto : PUERTO_DEL_ESQUEMA[n.esquema];
  return normalizarNombre(p.nombre) === normalizarNombre(n.nombre) && puerto === n.puerto;
}

/** El nombre permitido al que le habla este `Host`, o `null`. */
function nombrePermitidoDe(host, nombresPermitidos) {
  if (host === undefined || host === null) return null;
  const p = partirHost(host);
  if (p === null) return null;
  return (nombresPermitidos || []).find((n) => esNombrePermitido(p, n)) ?? null;
}

/** ¿`origin` es una de las formas en que ESTA pantalla se nombra a sí misma? */
function origenEsNuestro(origin, puerto, nombresPermitidos = []) {
  const s = String(origin).trim();
  const m = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(s);
  if (!m) return false;
  const esquema = m[1].toLowerCase();
  const partes = partirHost(m[2]);
  if (partes === null) return false;
  if (esquema === "http" && NOMBRES_LOCALES.has(partes.nombre.toLowerCase()) && partes.puerto === puerto) return true;
  return (nombresPermitidos || []).some((n) => n?.esquema === esquema && esNombrePermitido(partes, n));
}

/**
 * EL JUEZ. `{ok:true}` o `{ok:false, motivo}` con el motivo dentro de `MOTIVOS_DE_ORIGEN`.
 *
 * El orden importa y es el de siempre —lo específico primero—: primero a QUIÉN le habló
 * (`Host`), después DESDE DÓNDE (`Origin`). Un `Host` forjado ya descalifica la petición entera,
 * y decirle «tu Origin es foráneo» a quien encima le habla a otro nombre manda a mirar lo
 * secundario.
 *
 * @param {{ host?: string | null, origin?: string | null }} [peticion]
 * @param {{ puerto?: number, nombresPermitidos?: any[] }} [receptor]
 */
export function peticionEsLocal({ host, origin } = {}, { puerto, nombresPermitidos = [] } = {}) {
  if (host === undefined || host === null || String(host).trim() === "") {
    return { ok: false, motivo: "host-ausente" };
  }
  const partes = partirHost(host);
  const esLocal = partes !== null && NOMBRES_LOCALES.has(partes.nombre.toLowerCase()) && partes.puerto === puerto;
  if (!esLocal && nombrePermitidoDe(host, nombresPermitidos) === null) {
    return { ok: false, motivo: "host-no-local" };
  }
  // Ausente se admite A PROPÓSITO (ver la cabecera). Presente y ajeno se niega.
  if (origin !== undefined && origin !== null && String(origin).trim() !== "") {
    if (!origenEsNuestro(origin, puerto, nombresPermitidos)) return { ok: false, motivo: "origen-foraneo" };
  }
  return { ok: true, motivo: null };
}

/** Vocabulario CERRADO de la tercera pregunta. Aparte de `MOTIVOS_DE_ORIGEN`: es otro hecho. */
export const MOTIVOS_DE_IDENTIDAD = {
  "identidad-ausente": "llegó por la tailnet sin la identidad que Tailscale Serve agrega",
  "identidad-ajena": "llegó por la tailnet con la identidad de OTRA cuenta, no la del capitán",
  "proxy-sin-nombre": "trae las marcas del proxy de la tailnet pero le habla a 127.0.0.1: sin el nombre no se sabe quién pregunta",
};

const presente = (v) => v !== undefined && v !== null && String(v).trim() !== "";

/**
 * EL JUEZ DE LA TERCERA PREGUNTA (ver la cabecera). Corre DESPUÉS de `peticionEsLocal`: acá el
 * `Host` ya es uno de los nombres de esta pantalla, y lo que se decide es si hay que pedir quién.
 *
 * @param {{host?:string, login?:string, reenviadoPor?:string}} p  — `login` es
 *   `Tailscale-User-Login`; `reenviadoPor`, `X-Forwarded-For` (la marca que Serve siempre pone).
 * @param {{nombresPermitidos?:object[], usuario?:string|null}} c  — `usuario` es el login del
 *   capitán, leído al encender. Sin él, NINGUNA petición por la tailnet pasa (fail-closed).
 * @returns {{ok:true, motivo:null, via:"local"|"tailnet"} | {ok:false, motivo:string}}
 */
export function identidadDeServe({ host, login, reenviadoPor } = {}, { nombresPermitidos = [], usuario = null } = {}) {
  if (nombrePermitidoDe(host, nombresPermitidos) === null) {
    if (presente(login) || presente(reenviadoPor)) return { ok: false, motivo: "proxy-sin-nombre" };
    return { ok: true, motivo: null, via: "local" };
  }
  if (!presente(login)) return { ok: false, motivo: "identidad-ausente" };
  if (!presente(usuario) || String(login).trim() !== String(usuario).trim()) return { ok: false, motivo: "identidad-ajena" };
  return { ok: true, motivo: null, via: "tailnet" };
}

/**
 * A tailnet machine name as the phone types it (short or FQDN, no trailing dot), or null when absent or malformed.
 * The standalone form (`onboarding-formulario.mjs` without `--app`) admits exactly this one name besides the local
 * ones, through `nombresPermitidos`: `ops/formulario.sh abrir` publishes it with `tailscale serve`, which passes the
 * phone's Host and Origin through unchanged (receipt 0255).
 */
export function nombreDeMaquina(valor) {
  if (valor === undefined || valor === null) return null;
  const nombre = String(valor).trim().replace(/\.$/, "");
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i.test(nombre) ? nombre : null;
}
