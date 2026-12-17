// onboarding-privacy — garantía de no-transmisión, verificable (SPEC-privacy-onboarding§1).
//
// Dos mecanismos, ambos puros/node-testables:
//   (a) conRedEnvenenada(fn): corre `fn` con la red envenenada. Envenena `globalThis.fetch`
//       Y las superficies MUTABLES de los builtins de red accedidas por namespace
//       (http/https.request/get, net.connect/createConnection + Socket.prototype.connect,
//       dns.lookup/resolve(+promises), tls.connect). Si `fn` toca cualquiera → se detecta
//       (tocoRed=true + RED-PROHIBIDA). El intake determinista corre VERDE bajo esto.
//       LÍMITE HONESTO: un `import { request } from 'node:http'` captura el binding al
//       linkear → (a) NO puede interceptarlo (es de ESM). Eso lo cubre (b) a nivel módulo.
//       Import dinámico / dep transitiva / binario nativo tampoco los ve (a) — ver §1(a).
//   (b) auditarImports(codigo): auditoría ESTÁTICA — falla si el código importa módulos de
//       red (node:http/https/net/dns/tls/dgram) o SDKs de nube/STT-cloud/fetch-libs, O si usa
//       un `require`/`import()` con especificador NO-LITERAL (inanalizable → falla CERRADO).
//       (a) cubre runtime (namespace-access); (b) es la capa AUTORITATIVA para imports a nivel
//       módulo. `auditarArchivos` aplica la allowlist explícita `ARNES_EXENTO` y reporta
//       cuántos archivos audita vs. exime.
//   (a) reporta además COBERTURA (envenenadas/intentadas): una superficie no-writable NO cuenta
//       y el harness trata cobertura incompleta como ALARMA (no degrada en silencio).
//
// Este módulo es el ARNÉS de veneno: referencia los builtins de red por CONCATENACIÓN
// (`"node:"+"http"`) para no portar imports literales de red — así no auto-dispara la
// auditoría estática de (b) (que además ya lo excluye). Mismo patrón que los tokens
// sintéticos de scripts/lib/self-audit.mjs. `node:module` no está en la lista prohibida.
// LEAK-SAFE: las violaciones son CATEGORÍAS (nombres de módulo), nunca contenido.

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const N = "node:"; // especificador por concatenación (ver cabecera)

// --- (a) Canary de no-red ------------------------------------------------------

/**
 * Lista de superficies de red MUTABLES a envenenar: `[objeto, propiedad]`. Cada una es un
 * call-site de red accesible por namespace (los que la mutación de propiedad SÍ puede
 * interceptar). Los builtins son CJS-backed → sus props son writable (verificado empírico).
 */
function superficiesDeRed() {
  const http = require(N + "http");
  const https = require(N + "https");
  const net = require(N + "net");
  const dns = require(N + "dns");
  const tls = require(N + "tls");
  return [
    [globalThis, "fetch"],
    [http, "request"], [http, "get"],
    [https, "request"], [https, "get"],
    [net, "connect"], [net, "createConnection"],
    [net.Socket.prototype, "connect"],
    [dns, "lookup"], [dns, "resolve"], [dns, "resolve4"],
    [dns.promises, "lookup"], [dns.promises, "resolve"],
    [tls, "connect"],
  ];
}

/**
 * Corre `fn` (síncrona) con las superficies de red envenenadas. Restaura TODAS en `finally`
 * (sin fugas de estado), incluso si `fn` lanza un error ajeno a la red (que se re-lanza).
 *
 * REPORTA COBERTURA (§1b/FC-025 reserva 3): devuelve `envenenadas`/`intentadas` — cuántas
 * superficies pegaron de hecho vs. cuántas se intentaron. Una asignación que falla (superficie
 * no-writable) NO cuenta como envenenada, y el llamador (harness) trata `envenenadas<intentadas`
 * como ALARMA: la cobertura no puede degradarse en silencio. `superficies` es inyectable para
 * poder testear una superficie no-writable sin tocar los builtins reales. Firma compatible.
 * @returns {{tocoRed:boolean, envenenadas:number, intentadas:number}}
 */
export function conRedEnvenenada(fn, superficies = superficiesDeRed()) {
  let tocoRed = false;
  const veneno = () => {
    tocoRed = true;
    throw new Error("RED-PROHIBIDA");
  };
  const guardados = [];
  let envenenadas = 0;
  for (const [obj, key] of superficies) {
    guardados.push([obj, key, obj[key]]);
    try {
      obj[key] = veneno;
      if (obj[key] === veneno) envenenadas++; // confirmar que la asignación PEGÓ
    } catch {
      // superficie no-writable en este runtime: no se cuenta (cobertura incompleta → ALARMA)
    }
  }
  try {
    fn();
  } catch (e) {
    if (!(e && e.message === "RED-PROHIBIDA")) throw e; // error ajeno: re-lanzar (finally restaura)
  } finally {
    for (const [obj, key, orig] of guardados) {
      try {
        obj[key] = orig;
      } catch {
        /* no-op */
      }
    }
  }
  return { tocoRed, envenenadas, intentadas: superficies.length };
}

// --- (b) Auditoría estática de imports -----------------------------------------

// Cada entrada: [categoría, regex]. Detecta imports/require de red y SDKs de nube.
//
// ENMENDADO 2026-10-07 (`SPEC-finanzas§asesor`, cura de `§frontera-R7.2`): el detector era CIEGO a
// las dos formas con las que se cruzaría hacia un proveedor — `globalThis.fetch(…)` (el
// lookbehind de `fetch-call` lo esquiva) y el paquete real `@anthropic-ai/sdk` (el patrón exigía
// que el especificador fuera exactamente `anthropic`; lo mismo `@aws-sdk/<algo>` y compañía,
// que exigían la comilla justo después de la barra). Medido antes de cambiarlo: fuera de los
// exentos, la única coincidencia nueva en `scripts/` y `ops/` es la sonda de `self-audit.mjs`,
// que ahora se declara en `SONDA_EXENTA`.
const PROHIBIDOS = [
  ["modulo-red", /\b(?:import|require)\b[^\n]*['"]node:(?:https?|net|dns|tls|dgram)['"]/],
  ["fetch-call", /(?<![.\w])fetch\s*\(/],
  ["fetch-global", /\b(?:globalThis|window|self|global)\s*\.\s*fetch\s*\(/],
  ["http-lib", /['"](?:axios|node-fetch|got|undici|superagent|request)['"]/],
  ["sdk-nube", /['"](?:@?(?:openai|anthropic)(?:-ai)?(?:\/[^'"\n]*)?|aws-sdk|@aws-sdk\/[^'"\n]*|@google-cloud\/[^'"\n]*|googleapis|@azure\/[^'"\n]*)['"]/i],
];

// `require(...)` / `import(...)` (dinámico) cuyo argumento NO sea un string literal es
// INANALIZABLE por regex (FC-025 reserva 1+2): `require(N+"http")`, `import("node:"+"net")`,
// `require(x)` ocultan el módulo real. Principio: lo inanalizable FALLA CERRADO. Un literal
// (`require("node:fs")`, `import("./x.mjs")`) SÍ es analizable → lo cubren las reglas de arriba.
const LLAMADA_MODULO = /(?<![.\w])(?:require|import)\s*\(\s*([^)]*?)\s*\)/g;
const ARG_LITERAL = /^'[^']*'$|^"[^"]*"$/; // exactamente UN string literal

function tieneEspecificadorNoLiteral(codigo) {
  LLAMADA_MODULO.lastIndex = 0;
  let m;
  while ((m = LLAMADA_MODULO.exec(String(codigo))) !== null) {
    const arg = m[1].trim();
    if (arg === "") continue; // p.ej. no aplica; sin argumento no oculta un módulo
    if (!ARG_LITERAL.test(arg)) return true; // concat / variable / template → inanalizable
  }
  return false;
}

/**
 * Audita el CÓDIGO fuente por imports/llamados de red prohibidos + especificadores no-literales.
 * @returns {{ok:boolean, violaciones:string[]}}
 */
export function auditarImports(codigo) {
  const violaciones = [];
  for (const [cat, re] of PROHIBIDOS) {
    if (re.test(String(codigo))) violaciones.push(cat);
  }
  if (tieneEspecificadorNoLiteral(codigo)) violaciones.push("especificador-no-literal");
  return { ok: violaciones.length === 0, violaciones };
}

// Allowlist EXPLÍCITA del arnés: archivos que referencian las superficies de red por
// construcción (para envenenarlas / probar la garantía), no para transmitir. Antes vivía
// implícita en una línea del test + una frase del spec (FC-025 reserva 2); ahora es una
// constante nombrada y REPORTADA — una exención que no se reporta es una que nadie revisa.
// Clave = ruta RELATIVA AL REPO (FC-027/reserva FC-026): el set auditado incluye los CLI de
// `scripts/` además de `scripts/lib/`, y hay colisión de basename (p.ej. `onboarding-intake.mjs`
// existe en ambos), así que se etiqueta por ruta, no por basename.
export const ARNES_EXENTO = ["scripts/lib/onboarding-privacy.mjs"];

/**
 * SEGUNDA exención, con OTRO motivo — y por eso es otra constante, no una línea más en
 * `ARNES_EXENTO`. El arnés referencia la red para ENVENENARLA; el receptor del formulario de
 * §N1 (`scripts/onboarding-formulario.mjs`) la usa de verdad: abre un `http.createServer` en
 * 127.0.0.1 para recibir el envío del teléfono. Meterlos en la misma lista diría que exime a
 * "los que tocan la red", que es una exención que ya no significa nada.
 *
 * El nombre del archivo empieza con `onboarding-` a propósito: entra en el glob auditado en vez
 * de esconderse de él. Y la exención NO queda sola: `formulario-nomina.test.mjs` afirma que
 * EXACTAMENTE UN archivo del repo importa `node:http`, y que es éste — copiarlo, renombrarlo o
 * abrir un segundo listener pone ese test en rojo aunque la exención siga acá.
 *
 * Lo que este receptor NO hace: transmitir. Recibe en loopback y escribe on-device.
 */
export const RECEPTOR_EXENTO = ["scripts/onboarding-formulario.mjs"];

/**
 * Dev-only exemption with its own reason (FINC-49): the publication rehearsal serves the versions API on 127.0.0.1 so the
 * previous version's reader can be offered the new one before it is published. It runs in CI and on a maintainer's
 * machine, never in the app. It is named here, apart from the form receiver, so the network surface stays
 * «one app listener plus one named rehearsal listener» and a third file still fails the surface test.
 */
export const ENSAYO_EXENTO = ["ops/dev/publicacion/servidor-versiones.mjs"];

/** Las dos exenciones juntas, que es lo que el harness aplica y reporta. */
export const EXENTOS = [...ARNES_EXENTO, ...RECEPTOR_EXENTO];

/**
 * TERCERA constante, con un motivo que NO es de red: el TRANSMISOR ÚNICO del sobre del asesor
 * (`SPEC-finanzas§asesor`, `§frontera-R5`). Es el único archivo del repo cuyo stdout lee un
 * cliente que manda lo leído a un proveedor: Claude Desktop o, desde FC-Entry 078, el programa
 * `claude` que lanza `LANZADOR_DE_CLAUDE` (→ Anthropic). No toca la red: la transmisión la hace el
 * cliente. Por eso **NO está en `EXENTOS`** —no se le exime de ninguna
 * auditoría de red; al revés, se le exige limpieza en TODAS las categorías— y lo que esta
 * constante nombra es otra cosa: «el único que puede emitir nivel B hacia afuera». El barrido
 * que lo sostiene vive en `scripts/lib/asesor/transmisor.test.mjs`.
 */
export const TRANSMISOR_EXENTO = ["scripts/asesor-mcp.mjs"];

/**
 * El ÚNICO archivo que lanza el programa `claude` hacia el transmisor (`SPEC-finanzas§asesor-A9`,
 * FC-Entry 078). No produce sobres ni importa herramientas, compuerta, disco del modelo ni libro, y
 * un `spawn` no cae en ninguna categoría de `auditarImports`: por eso lo nombra esta constante y lo
 * sostiene `transmisor.test.mjs` (imports fijos y ningún otro archivo que arme el comando).
 */
export const LANZADOR_DE_CLAUDE = ["scripts/lib/asesor/consulta-cfo.mjs"];

/**
 * La SONDA del canary (`§frontera-R7.3`, hallazgo medido el 2026-09-19): `self-audit.mjs` llama
 * a `globalThis.fetch` hacia 127.0.0.1 DENTRO de la red envenenada, para probar que el veneno
 * atrapa esa superficie. No transmite: si llegara a salir, el canary sale en ALARMA. Hasta hoy
 * esa llamada no la veía ningún detector y el archivo no figuraba en ninguna lista; ahora el
 * detector la ve (`fetch-global`) y la exención está DECLARADA. Tampoco entra a `EXENTOS`: el
 * barrido de `onboarding-*` no la mira.
 */
export const SONDA_EXENTA = ["scripts/self-audit.mjs"];

/**
 * El ACTUALIZADOR del paquete (FIC-149, pieza versiones): `actualizar-paquete.mjs` hace GET a la API y a las
 * descargas del repo público de finco, y SÓLO cuando la persona presiona «Buscar versión nueva» o «Instalar».
 * No manda nada de la casa: sin cuerpo, sin libro, sin cabeceras propias más que el agente. La fuente es
 * fija; el entorno sólo la mueve a 127.0.0.1. No es el transmisor ni entra a `EXENTOS`.
 */
export const ACTUALIZADOR_EXENTO = ["scripts/lib/actualizar-paquete.mjs"];

/**
 * Audita una lista de `{archivo, codigo}` aplicando la allowlist del arnés. PURA (el I/O de
 * lectura vive en el CLI). Leak-safe: nombres de archivo + categorías, nunca contenido.
 * @returns {{ok:boolean, auditados:number, exentos:string[], violaciones:Array<{archivo:string, categorias:string[]}>}}
 */
export function auditarArchivos(entradas, exentos = EXENTOS) {
  const exentosSet = new Set(exentos);
  const auditados = [];
  const exentosVistos = [];
  const violaciones = [];
  for (const { archivo, codigo } of entradas) {
    if (exentosSet.has(archivo)) {
      exentosVistos.push(archivo);
      continue;
    }
    auditados.push(archivo);
    const r = auditarImports(codigo);
    if (!r.ok) violaciones.push({ archivo, categorias: r.violaciones });
  }
  return { ok: violaciones.length === 0, auditados: auditados.length, exentos: exentosVistos, violaciones };
}
