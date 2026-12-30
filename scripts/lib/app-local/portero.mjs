// @ts-check
// app-local/portero — ¿PUEDE ESTA PETICIÓN TOCAR LA APP? (SPEC-app-local§6, guards 2 y 3). PURO.
//
// La app ESCRIBE el ledger del capitán (aunque sea local), así que hereda los dos guards medidos
// del recibo 0174 —`Host` fijado y `Origin` foráneo negado, por `peticionEsLocal`, sin cambios— y
// gana el suyo: LA COOKIE DE SESIÓN sembrada por una URL de UN SOLO USO.
//
//   · Al encender, el receptor acuña una ENTRADA (un aleatorio) que sólo aparece en la URL que
//     `ops/app.sh` abre: `http://127.0.0.1:8096/entrar?t=<entrada>`. Jamás se imprime en la
//     terminal del receptor.
//   · `/entrar` la CONSUME (una vez, y sólo dentro de su vigencia), responde `Set-Cookie` con OTRO
//     aleatorio (`HttpOnly; SameSite=Strict; Path=/`) y redirige a la portada.
//   · TODA otra ruta sin esa cookie ⇒ 403 `sin-sesion`. También la portada, también el favicon,
//     también `/apagar`. La cookie vive en la RAM del receptor y muere con el proceso.
//
// LO QUE CIERRA: el `curl` accidental, el agente que «mira qué dice la app», el rebinding (que
// además ya niega el `Host`), el CSRF (la cookie `Strict` no viaja en un POST cruzado, el `Origin`
// foráneo se niega y toda escritura exige el token del plan, que sólo existe en una página que esta
// app dibujó). LO QUE NO CIERRA, sin disimulo (§6): un proceso malicioso del mismo usuario (lee el
// almacén de cookies del navegador o el ledger directo) y la ventana de milisegundos en que `open`
// lleva la entrada en sus argumentos (acotada: un solo uso, y vence).
//
// EL ORDEN ES EL DE SIEMPRE, lo específico primero: a QUIÉN le habló (`Host`), desde DÓNDE
// (`Origin`), y recién entonces QUIÉN es (la cookie). Un `Host` forjado ya descalifica la petición
// entera, y decirle «no tenés sesión» a quien le habla a otro nombre manda a mirar lo secundario.
//
// El estado (la entrada vigente y las sesiones) lo guarda el receptor en su RAM; acá sólo se
// JUZGA. El aleatorio lo pone el receptor (`randomBytes`): acá no hay reloj ni azar, para que el
// juez se pueda probar entero.

import { timingSafeEqual } from "node:crypto";
import { peticionEsLocal, MOTIVOS_DE_ORIGEN } from "../origen-local.mjs";
import { RUTAS } from "./contrato.mjs";

/** El nombre de la cookie de sesión. */
export const COOKIE = "sesion";

/** Cuánto vale una entrada sin usar: lo que tarda `open` en abrir el navegador, holgado. */
export const VIGENCIA_ENTRADA_MS = 120000;

/** Cuántas sesiones vivas a la vez, como mucho (dos navegadores, un reabrir). Las más viejas caen. */
export const MAX_SESIONES = 8;

/** Los motivos del portero: los del ORIGEN más los de la SESIÓN. Vocabulario CERRADO. */
export const MOTIVOS_DE_PORTERO = Object.freeze({
  ...MOTIVOS_DE_ORIGEN,
  "sin-sesion": "esta app sólo contesta a la pantalla que se abrió desde el icono de finco",
  "entrada-invalida": "esa URL de entrada no vale: ya se usó, venció o no es la de esta corrida (cada vez que abres la app se crea una nueva): ábrela de nuevo desde el icono de finco",
  "metodo-no-admitido": "a esa dirección se llega abriendo la app desde su icono, no de otra manera",
});

/** Una cadena con forma de aleatorio nuestro: 64 hex. Lo demás no se compara siquiera. */
const RE_ALEATORIO = /^[0-9a-f]{64}$/;

/** Compara dos aleatorios en tiempo constante (sin que el tiempo diga cuántos caracteres acertó). */
export function mismoAleatorio(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !RE_ALEATORIO.test(a) || !RE_ALEATORIO.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/** Las cookies de la cabecera `Cookie`, como Map. Lo que no tiene forma `k=v` se ignora. */
export function leerCookies(cabecera) {
  const m = new Map();
  for (const trozo of String(cabecera ?? "").split(";")) {
    const i = trozo.indexOf("=");
    if (i <= 0) continue;
    const k = trozo.slice(0, i).trim();
    if (k && !m.has(k)) m.set(k, trozo.slice(i + 1).trim());
  }
  return m;
}

/** La cabecera `Set-Cookie` de una sesión: sin `Max-Age` (muere con el navegador) y `Strict`. */
export function cabeceraDeSesion(valor, nombre = COOKIE) {
  return `${nombre}=${valor}; HttpOnly; SameSite=Strict; Path=/`;
}

/**
 * EL JUEZ. Entra la petición (método, ruta, consulta, cabeceras) y lo que el receptor sabe (su
 * puerto, la entrada vigente con su vencimiento, las sesiones vivas, la hora). Sale:
 *   · `{ok:false, codigo:403, motivo}` — se niega, y el motivo vive en `MOTIVOS_DE_PORTERO`;
 *   · `{ok:true, accion:"entrar"}` — la entrada vale: el receptor la consume, acuña la sesión y
 *     redirige;
 *   · `{ok:true, accion:"despachar", sesion}` — sesión viva: la petición pasa al despacho.
 *
 * @param {{ metodo?: string, ruta?: string, consulta?: Record<string, unknown>, host?: string | null, origin?: string | null, cookie?: string | null }} [peticion]
 * @param {{ puerto?: number, entrada?: { vence: number, token: string } | null, sesiones?: Iterable<string>, ahora?: number, cookieApp?: string }} [receptor]
 */
export function juzgar({ metodo, ruta, consulta = {}, host, origin, cookie } = {}, { puerto, entrada = null, sesiones = new Set(), ahora, cookieApp = COOKIE } = {}) {
  const origen = peticionEsLocal({ host, origin }, { puerto });
  if (!origen.ok) return { ok: false, codigo: 403, motivo: origen.motivo };
  if (ruta === RUTAS.entrar) {
    if (metodo !== "GET") return { ok: false, codigo: 403, motivo: "metodo-no-admitido" };
    const vigente = entrada && Number.isFinite(entrada.vence) && Number.isFinite(ahora) && ahora < entrada.vence;
    if (!vigente || !mismoAleatorio(String(consulta.t ?? ""), entrada.token)) {
      return { ok: false, codigo: 403, motivo: "entrada-invalida" };
    }
    return { ok: true, accion: "entrar" };
  }
  const valor = leerCookies(cookie).get(cookieApp);
  const viva = typeof valor === "string" ? [...sesiones].find((s) => mismoAleatorio(valor, s)) : undefined;
  if (!viva) return { ok: false, codigo: 403, motivo: "sin-sesion" };
  // `sesion`: cuál de las vivas es (la persona elegida en la Mac se recuerda por ella, recibo 0396).
  return { ok: true, accion: "despachar", sesion: viva };
}
