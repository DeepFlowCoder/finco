// pagos-app — LA PUERTA de «Pagos y deuda» (SPEC-tablero§14-G, D1 = b′): la pantalla de sesión
// del capitán, servida a SU teléfono por SU tailnet, por minutos, en sólo lectura y sin archivo.
//
// ═══ QUÉ ES Y QUÉ NO ES ═════════════════════════════════════════════════════════════════
//
// Es el DESPACHADOR: entra una petición YA parseada (`{metodo, ruta, cabeceras, cuerpo}`), sale
// `{codigo, tipo, cuerpo, cabeceras, vida, apagar}`. NO IMPORTA `node:http` (el único archivo que
// escucha sigue siendo `scripts/onboarding-formulario.mjs`, `RECEPTOR_EXENTO`), NO LEE EL LEDGER
// (el modelo le llega por `ctx.leerModelo`, que arma el receptor con `lib/pagos-disco.mjs`) y NO
// ESCRIBE NADA por sí misma: ni el ledger, ni un archivo. Lo único que se escribe detrás de esta
// puerta es el estado de SESIÓN del juez permanente (`ctx.juez`, `lib/sesiones-disco.mjs`), que no
// es el modelo. Por eso toda la puerta —portero, identidad, código, rutas— se prueba entera sin
// abrir un puerto.
//
// NO JUZGA EL DINERO: el modelo ya viene decidido (`pagos-modelo.mjs`) y validado, y lo dibuja la
// vista (`pagos-pantalla.mjs`). Un `if` sobre un campo del modelo en este archivo significa que la
// decisión está mal puesta.
//
// ═══ EL ORDEN DE LOS GUARDS ES LA DECISIÓN ══════════════════════════════════════════════
//
// Una petición cruza CUATRO preguntas, en este orden, y la primera que dice que no la corta:
//   1 · ¿a QUÉ nombre le habló y desde QUÉ página? — `peticionEsLocal` con `nombresPermitidos`
//       (127.0.0.1:<puerto> y el nombre de la Mac en la tailnet; `Origin` foráneo negado);
//   2 · ¿QUIÉN pregunta? — `identidadDeServe`: por la tailnet, `Tailscale-User-Login` DEBE ser el
//       del capitán (medido en vivo con `serve --http`, recibo 0255);
//   3 · ¿tiene SESIÓN? — la cookie que sólo existe si alguien tecleó el código de un solo uso;
//   4 · ¿qué pidió? — la ruta.
// Ni el modelo se LEE antes del tercer sí: sin código, la página no rinde nada, ni enmascarado
// («cero bytes del centinela», §14-G). Y una petición que no cruzó la tercera NO es señal de vida
// (`vida: false`): un forastero, o alguien tecleando códigos al azar, no mantiene viva la puerta.
//
// ═══ EL CÓDIGO DE UN SOLO USO ═══════════════════════════════════════════════════════════
//
// `crearPuerta` sortea un código corto (alfabeto sin 0/O ni 1/I/L: se teclea en un teléfono) que
// el receptor imprime en la terminal de la Mac. Se teclea UNA vez, por POST, NUNCA en la URL (la
// URL se sincroniza por iCloud). El acierto lo CONSUME y deja una cookie `HttpOnly;
// SameSite=Strict` cuyo valor vive SÓLO en la RAM de este proceso: muere con él. Después de
// consumido, ese mismo código ya no abre nada — un segundo dispositivo no entra con él. TRES
// fallos apagan la puerta. En una tailnet de un solo usuario la identidad no distingue
// dispositivos: el código es lo que acota el dispositivo.
//
// LAS COMPARACIONES SON DE TIEMPO CONSTANTE (sha256 de los dos lados + `timingSafeEqual`): un
// código de ocho caracteres no se adivina por tiempos, pero un guard no debería tener que contar
// con eso.
//
// ═══ LAS RUTAS ══════════════════════════════════════════════════════════════════════════
//
//   GET  /                 la página entera (`renderPagos`), o el formulario del código (403)
//   POST /codigo           teclear el código; 303 a `/` con la cookie, o 403 (y al tercero, apaga)
//   GET  /ficha/<huella>   UNA ficha. La huella es el sha256 de su IDENTIDAD (`entidad|etiqueta`),
//                          jamás su etiqueta: la URL se sincroniza, y el nombre de una tarjeta en
//                          el historial de Safari es un dato del capitán en la nube de otro. Y jamás
//                          su posición: un ordinal nombra otra ficha cuando el modelo cambia.
//   GET  /planear          la pestaña «Planear», sola
//   GET  /gasto            «Tu gasto» AGREGADO (D-GASTO 2026-11-11, respuesta 3): categorías, banco,
//                          ritmo y hábitos; NUNCA un comercio ni un movimiento (recibo 0328 intacto).
//                          Sólo existe cuando quien sirve trae `ctx.leerGasto` (la permanente);
//                          sin él, `ruta-inexistente` como cualquier otra.
//   POST /salir            cierra la sesión de ESTE dispositivo (con sesión; `Origin` foráneo ya negado)
//   POST /apagar           apaga (sólo la puerta por minutos: la permanente no se apaga desde afuera)
//
// ═══ UNA INTERFAZ, DOS JUECES (SPEC-tablero§14-J-PR, PR 1) ══════════════════════════════
//
// La tercera pregunta —¿tiene SESIÓN?— la contesta un JUEZ que llega por `ctx.juez`:
//   · el de la puerta por MINUTOS (`juezDePuerta`, abajo): el código y la cookie en la RAM del
//     proceso; tres fallos apagan. Es el default: sin `ctx.juez` se arma con `puerta`, así que el
//     receptor de hoy no cambia;
//   · el de la puerta PERMANENTE (`crearJuezPermanente`, `lib/sesiones-disco.mjs`): la sesión en
//     disco (sólo su hash), atada al nodo, caducable y revocable; tres fallos cierran la VENTANA.
// Los dos contestan lo mismo —`sesion({cabeceras}) → {ok, motivo}`, `teclear({cabeceras, cuerpo,
// esquema}) → {ok, cookie} | {ok:false, motivo, quedan?, apagar?}`, `salir({cabeceras}) →
// {cookie}`— y declaran `tipo` y `apagable`. El juez DECIDE; esta puerta sólo dibuja lo decidido.

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { esc, envolver, REFERENTE_DE_PORTERO, cabezaDePagina, CSS_KIT, CSS_GRAFICAS, CSS_TABLERO, CSS_PUERTA_DISENO } from "./pagina-local.mjs";
import { peticionEsLocal, identidadDeServe, MOTIVOS_DE_ORIGEN, MOTIVOS_DE_IDENTIDAD } from "./origen-local.mjs";
import { renderPagos, paginaFicha, paginaPlanear, PIE_SOLO_LECTURA, tiraDeCobertura } from "./pagos-pantalla.mjs";
import { paginaGastoTelefono } from "./gasto-telefono-pantalla.mjs";
import { tableroCompacto, selectorDeNivel, cejaDelTablero } from "./tablero-hogar-pantalla.mjs";
import { leerCookie, normalizarCodigo, MOTIVOS_DE_SESION } from "./sesiones-telefono.mjs";

export { leerCookie };

export const RUTAS_PAGOS = Object.freeze({
  inicio: "/", pagos: "/pagos", codigo: "/codigo", ficha: "/ficha/", planear: "/planear", gasto: "/gasto", salir: "/salir", apagar: "/apagar",
});

// EL RELOJ DE ESTE MODO (§14-G punto 7), declarado UNA vez y leído por el receptor. Es del MODO,
// no la constante global del receptor (60/120 min existen porque alguien está tecleando un
// formulario; acá nadie teclea nada más que el código).
export const ESPERA_PAGOS = 600;   // 10 min SIN señales de vida
export const TECHO_PAGOS = 3600;   // 60 min desde el encendido, pase lo que pase

export const MAX_FALLOS = 3;
export const LARGO_CODIGO = 8;
/** Sin 0/O ni 1/I/L: en un teclado de teléfono son la misma tecla para el ojo. */
export const ALFABETO_CODIGO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const COOKIE_SESION = "pagos_sesion";
/** Cómo se vuelve a abrir el teléfono: en la Mac, siempre (§14-J-3; el teléfono es de sólo lectura, D-G). */
export const COMANDO_ENROLAR = "sh ops/tablero.sh enrolar";

/** El vocabulario CERRADO de esta puerta (los de origen e identidad viven en `origen-local.mjs`). */
export const MOTIVOS_DE_PUERTA = {
  "sin-sesion": "todavía no se tecleó el código de esta sesión",
  "codigo-incorrecto": "el código no es el de esta sesión, o ya se usó",
  "tres-fallos": "tres códigos fallidos: la puerta se apagó",
  "ficha-inexistente": "no hay una ficha con esa huella en el modelo de hoy",
  "ruta-inexistente": "esta pantalla no tiene esa ruta",
  "metodo-no-admitido": "esta pantalla sólo contesta GET y POST",
  "modelo-ilegible": "el modelo no se pudo leer o no cumple el contrato: no se dibuja «con lo que haya»",
};

/** La glosa de un motivo: la de esta puerta, o la del juez de sesión permanente (§14-J-3). */
const glosa = (m) => MOTIVOS_DE_PUERTA[m] ?? MOTIVOS_DE_SESION[m] ?? m;
/** Una glosa dicha como frase: con mayúscula (sin el código entre paréntesis detrás, ya empieza la oración). */
const frase = (t) => (t ? `${t[0].toUpperCase()}${t.slice(1)}` : t);

/** Sortea el código. `azar(n)` devuelve un entero en [0, n): inyectable SÓLO para el test. */
export function sortearCodigo(azar = (n) => randomInt(n)) {
  let c = "";
  for (let i = 0; i < LARGO_CODIGO; i++) c += ALFABETO_CODIGO[azar(ALFABETO_CODIGO.length)];
  return c;
}

/**
 * El ESTADO de la puerta, en RAM y en ningún disco: el código, si ya se consumió, cuántos fallos
 * lleva y el token de la sesión abierta. `manejarPagos` lo muta; el receptor sólo lo guarda.
 */
export function crearPuerta({ codigo = sortearCodigo() } = {}) {
  return { codigo, consumido: false, fallos: 0, token: null };
}

/** El código impreso en la terminal, partido para leerlo en voz alta: `ABCD-EFGH`. */
export function codigoParaLeer(codigo) {
  return `${codigo.slice(0, 4)}-${codigo.slice(4)}`;
}

const sha = (s) => createHash("sha256").update(String(s)).digest();
/** Igualdad de tiempo constante: se comparan los DIGESTS, que siempre miden lo mismo. */
function iguales(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a === "" || b === "") return false;
  return timingSafeEqual(sha(a), sha(b));
}

function sesionValida(puerta, cabeceras) {
  return puerta.token !== null && iguales(leerCookie(cabeceras.cookie, COOKIE_SESION), puerta.token);
}

/**
 * EL JUEZ DE LA PUERTA POR MINUTOS (§14-G), con la interfaz de los dos jueces (cabecera). Su
 * estado es la `puerta` en RAM: la muta y nada más.
 */
export function juezDePuerta(puerta) {
  return {
    tipo: "minutos",
    apagable: true,
    sesion: ({ cabeceras = {} } = {}) => (sesionValida(puerta, cabeceras) ? { ok: true, motivo: null } : { ok: false, motivo: "sin-sesion" }),
    teclear: ({ cuerpo = null, esquema = "http" } = {}) => teclearEnPuerta(puerta, cuerpo, esquema),
    salir: () => {
      puerta.token = null;
      return { cookie: `${COOKIE_SESION}=; Max-Age=0; Path=/; SameSite=Strict; HttpOnly` };
    },
  };
}

/** El código de la puerta por minutos: el acierto lo consume; el tercer fallo pide apagar. */
function teclearEnPuerta(puerta, cuerpo, esquema) {
  const tecleado = normalizarCodigo(cuerpo?.codigo);
  if (!puerta.consumido && iguales(tecleado, puerta.codigo)) {
    puerta.consumido = true;
    puerta.token = randomBytes(32).toString("base64url");
    // Sin `Max-Age`: muere con el navegador; y su valor sólo existe en la RAM de este proceso, así
    // que muere también con la puerta. `Secure` cuando el teléfono llega por HTTPS.
    const cookie = `${COOKIE_SESION}=${puerta.token}; Path=/; HttpOnly; SameSite=Strict${esquema === "https" ? "; Secure" : ""}`;
    return { ok: true, cookie };
  }
  puerta.fallos += 1;
  if (puerta.fallos >= MAX_FALLOS) {
    return { ok: false, motivo: "tres-fallos", apagar: "tres códigos fallidos" };
  }
  return { ok: false, motivo: "codigo-incorrecto", quedan: MAX_FALLOS - puerta.fallos };
}

/**
 * La HUELLA de una ficha: el sha256 de su IDENTIDAD, recortado. Estable mientras la ficha sea la
 * misma (no depende de su posición) y opaca (no lleva el nombre de la tarjeta a la URL).
 */
export function huellaDeFicha(f) {
  return createHash("sha256").update(`${f.entidad}|${f.etiqueta}`).digest("hex").slice(0, 16);
}

// ── Las páginas de la puerta. Ninguna recibe el modelo: no tienen con qué filtrarlo. ──────────

export const CSS_PUERTA = `
.codigo input{letter-spacing:.2em;text-transform:uppercase;text-align:center;border-color:var(--t-linea-fuerte)}
.aviso{border-left:3px solid var(--alarma);padding:.6em .9em;background:var(--caja);border-radius:0 6px 6px 0;margin:0 0 1.2em}
.nav-tel{display:flex;gap:4px;margin:0 0 16px;padding:4px;border:1px solid var(--linea);border-radius:10px;background:var(--caja)}
.nav-tel a{flex:1 1 0;min-width:0;min-height:44px;display:flex;align-items:center;justify-content:center;padding:0 8px;border-radius:8px;text-decoration:none;font-weight:600;color:var(--suave);text-align:center}
.nav-tel a:hover{color:var(--tinta);background:var(--papel)}
form.salir{margin:0 0 8px}
form.salir button{width:auto;min-height:44px;margin:0;padding:0 16px;font-size:var(--t-sm);background:transparent;color:var(--suave);border:1px solid var(--linea)}
`;

// TODA la puerta viste los tokens del diseño (PR 6, D2; recibo 0362): la hoja de siempre MÁS la
// identidad (fondo, letra, un solo negro en oscuro). El tablero y el kit leen los mismos tokens.
const CSS_DE_LA_PUERTA = `${CSS_PUERTA}\n${CSS_PUERTA_DISENO}`;

/** El formulario del código. Lo único que esta pantalla dibuja antes del código. */
export function paginaCodigo({ error = null, quedan = null } = {}) {
  const aviso = error
    ? `<p class="aviso" role="alert" data-motivo="${esc(error)}">${esc(frase(MOTIVOS_DE_PUERTA[error] ?? error))}.${
      Number.isInteger(quedan) ? ` Quedan ${quedan} intento(s): al acabarse, la puerta se apaga.` : ""}</p>`
    : "";
  return envolver({ referente: REFERENTE_DE_PORTERO,
    titulo: "Pagos y deuda — código",
    encabezado: "Pagos y deuda",
    subtitulo: "Pantalla de sesión, sólo lectura",
    cuerpo: `${aviso}<p class="nota">Teclea el código que apareció en la terminal de la Mac. Se usa UNA vez:
después, esta pantalla te reconoce hasta que se apague.</p>
<form class="codigo" method="post" action="${RUTAS_PAGOS.codigo}">
<label class="preg" for="codigo">Código de sesión</label>
<input type="text" id="codigo" name="codigo" required maxlength="12" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false">
<button type="submit">Entrar</button>
</form>
<p class="pie">Nada de esta página se guarda. Se apaga sola a los ${ESPERA_PAGOS / 60} minutos sin uso.</p>`,
    css: CSS_DE_LA_PUERTA,
  });
}

/**
 * Una negativa: su glosa en palabras. Ni un dato del modelo, ni la forma de la pantalla. El motivo
 * (un código) no se le dice a quien mira el teléfono: viaja en `data-motivo` (recibo 0320).
 */
export function paginaNegada(motivo, glosa) {
  return envolver({ referente: REFERENTE_DE_PORTERO,
    titulo: "Pagos y deuda — negado",
    encabezado: "No es esta pantalla",
    cuerpo: `<p class="aviso" data-motivo="${esc(motivo)}">${esc(frase(glosa ?? motivo))}.</p>`,
    css: CSS_DE_LA_PUERTA,
  });
}

/** El acuse del apagado: lo último que la pantalla dice. */
export function paginaApagada(motivo) {
  return envolver({ referente: REFERENTE_DE_PORTERO,
    titulo: "Pagos y deuda — apagada",
    encabezado: "Apagada",
    cuerpo: `<p class="nota">La pantalla por minutos se apagó: ${esc(motivo)}. Ese camino fue retirado:
usa el tablero permanente del teléfono.</p>`,
    css: CSS_DE_LA_PUERTA,
  });
}

/**
 * La puerta PERMANENTE sin sesión (§14-J-3): «este dispositivo no tiene sesión»; el formulario del
 * código SÓLO si hay una ventana abierta, y si no, cómo abrirla en la Mac. Si el juez dijo por qué
 * (caducada, revocada, otro dispositivo…), lo dice. Ni un dato del modelo.
 */
export function paginaTelefono({ ventana = false, motivo = null, quedan = null } = {}) {
  const m = motivo === "sin-sesion" ? null : motivo;
  const aviso = m
    ? `<p class="aviso" role="alert" data-motivo="${esc(m)}">${esc(frase(glosa(m)))}.${
      Number.isInteger(quedan) ? ` Quedan ${quedan} intento(s): al acabarse, la ventana se cierra.` : ""}</p>`
    : "";
  const accion = ventana
    ? `<p class="nota">Teclea el código que apareció en la Mac. Así se vincula ESTE dispositivo:
después, esta pantalla lo reconoce hasta que la sesión caduque o la revoques.</p>
<form class="codigo" method="post" action="${RUTAS_PAGOS.codigo}">
<label class="preg" for="codigo">Código para vincular</label>
<input type="text" id="codigo" name="codigo" required maxlength="12" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false">
<button type="submit">Vincular</button>
</form>`
    : `<p class="nota">Este teléfono todavía no está vinculado. Pide el código en la Mac y recarga esta página:
aparecerá dónde teclearlo (vale dos minutos).</p>`;
  return envolver({ referente: REFERENTE_DE_PORTERO,
    titulo: "Tablero del hogar — sin sesión",
    encabezado: "Tablero del hogar",
    subtitulo: "Este dispositivo no tiene sesión",
    cuerpo: `${aviso}${accion}
<p class="pie">Nada de esta página se guarda.</p>`,
    css: CSS_DE_LA_PUERTA,
  });
}

/**
 * El botón «salir de este teléfono» de la puerta permanente (§14-J-3): un POST a `/salir`, con el
 * `Origin` de la pantalla (el portero niega uno foráneo). Revoca la sesión en el servidor; no lleva
 * nada del modelo. Debajo, ANTES de tocarlo, lo que cuesta (recibo 0320): volver exige la Mac.
 */
export const FORM_SALIR = `<form class="salir" method="post" action="${RUTAS_PAGOS.salir}"><button type="submit">Salir de este teléfono</button></form>`
  + `<p class="nota" data-salir-aviso>Si sales, para volver a entrar necesitas pedir un código nuevo en la Mac.</p>`;

/** El acuse de `POST /salir`: la sesión de este dispositivo se cerró. */
export function paginaSalida() {
  return envolver({ referente: REFERENTE_DE_PORTERO,
    titulo: "Sesión cerrada",
    encabezado: "Sesión cerrada",
    cuerpo: `<p class="nota">La sesión de este dispositivo se cerró. Para volver a mirar, pide un código nuevo
en la Mac y recarga esta página.</p>`,
    css: CSS_DE_LA_PUERTA,
  });
}

/** De la página de «Pagos y deuda» de vuelta al tablero (PR 6, D2): el primer destino de su navegación. */
export const VOLVER_AL_TABLERO = Object.freeze({ href: RUTAS_PAGOS.inicio, texto: "← Tablero" });

/**
 * LA PUERTA ABRE EN EL TABLERO DEL DISEÑO (PR 6 del plan de la comparación, D2 = a, GO del capitán
 * 2026-11-18; recibo 0362): ceja → «Tablero del hogar» → el SELECTOR DE NIVEL (enlaces `?nivel=`
 * sobre la MISMA ruta: mirar otro nivel relee el modelo y no escribe nada; fijarlo es de la Mac,
 * como dice el selector sin `fijarEn`), y la versión compacta de siempre (Hoy · Próximos 7 días ·
 * Gasto libre del mes · los avisos de tus límites, FC-Entry 058 · chips · una línea por meta activa).
 * «Pagos y deuda» (tarjeta por tarjeta, ¿me alcanza?) queda a UN enlace, con Planear y Tu gasto.
 * Sólo lectura: el pie de siempre lo dice y el único formulario es «Salir». Sin el permiso de montos,
 * la página no recibe ni un centavo (`tableroCompacto` proyecta sin montos) y lo DECLARA.
 */
export function paginaTableroTelefono(tablero, { cobertura, montos = false, rutas = {}, abajo = "" } = {}) {
  const hrefNivel = (nombre) => `${RUTAS_PAGOS.inicio}?nivel=${encodeURIComponent(nombre)}`;
  const enlaces = [
    rutas.pagos ? `<a href="${esc(rutas.pagos)}">Pagos y deuda</a>` : "",
    rutas.planear ? `<a href="${esc(rutas.planear)}">Planear</a>` : "",
    rutas.gasto ? `<a href="${esc(rutas.gasto)}">Tu gasto</a>` : "",
  ].filter(Boolean).join("");
  const tira = montos ? "" : `<p class="tira">Montos OCULTOS (·····): esta copia no lleva cifras.</p>`;
  return envolver({ referente: REFERENTE_DE_PORTERO,
    titulo: "Tablero del hogar",
    cabecera: cabezaDePagina({ ceja: cejaDelTablero(tablero), titulo: "Tablero del hogar",
      lado: selectorDeNivel(tablero, hrefNivel) }),
    cuerpo: `${tiraDeCobertura(cobertura)}${tira}${tableroCompacto(tablero, { montos })}<nav class="nav-tel" aria-label="secciones">${enlaces}</nav>`
      + `<p class="pie">${PIE_SOLO_LECTURA}.</p>${abajo}`,
    css: `${CSS_DE_LA_PUERTA}\n${CSS_KIT}\n${CSS_GRAFICAS}\n${CSS_TABLERO}`,
  });
}

/** Lo que ve una petición sin sesión, según el juez: el código de la puerta por minutos o la del teléfono. */
function paginaSinSesion(juez, { motivo = null, error = null, quedan = null } = {}) {
  if (juez.tipo === "permanente") return paginaTelefono({ ventana: juez.hayVentana(), motivo: error ?? motivo, quedan });
  return paginaCodigo({ error, quedan });
}

// ── El despachador ────────────────────────────────────────────────────────────────────────

const HTML = "text/html; charset=utf-8";
const negar = (codigo, motivo, glosa) => ({ codigo, tipo: HTML, cuerpo: paginaNegada(motivo, glosa), vida: false, motivo });

/**
 * LA PUERTA. Pura respecto del I/O: muta `puerta` (su estado en RAM) y llama `ctx.leerModelo`,
 * nada más.
 *
 * @param {object} p
 * @param {string} p.metodo
 * @param {string} p.ruta      sin la consulta
 * @param {object} p.cabeceras en minúsculas, como las entrega `node:http`
 * @param {object|null} p.cuerpo  el formulario ya parseado (sólo `/codigo` lo lee)
 * @param {object} [p.puerta]  de `crearPuerta` (la puerta por minutos, cuando no hay `ctx.juez`)
 * @param {object} p.ctx
 * @param {object} [p.ctx.juez]  el juez de sesión (cabecera); sin él, `juezDePuerta(puerta)`
 * @param {number} p.ctx.puerto
 * @param {object[]} [p.ctx.nombresPermitidos]  `{esquema, nombre, puerto}` de la tailnet
 * @param {string|null} [p.ctx.usuario]  el login del capitán en la tailnet
 * @param {"http"|"https"} [p.ctx.esquema]  por dónde llega el teléfono (decide `Secure`)
 * @param {boolean} [p.ctx.montos]  si ESTA corrida revela cifras (el permiso del PROCESO)
 * @param {(nivel?: string|null) => ({ok:true, modelo:object, tablero?:object|null, tablero_motivo?:string}|{ok:false, motivo:string})} p.ctx.leerModelo
 *        Recibe el `?nivel=` de «/» (mirar otro nivel NO escribe; el armado decide si lo conoce).
 *        It may answer a promise: the door that also reads the parents' shared book (FC-Entry 153) runs that installation's
 *        command, and then this answer is a promise too.
 * @returns {{codigo:number, tipo:string, cuerpo:string, cabeceras?:object, vida:boolean,
 *            motivo?:string, apagar?:string}}
 */
export function manejarPagos({ metodo, ruta, consulta = {}, cabeceras = {}, cuerpo = null, puerta, ctx = {} } = {}) {
  const { puerto, nombresPermitidos = [], usuario = null, esquema = "http", montos = false, leerModelo, leerGasto = null } = ctx;
  const juez = ctx.juez ?? juezDePuerta(puerta);

  // 1 · ¿a qué nombre y desde qué página?
  const origen = peticionEsLocal({ host: cabeceras.host, origin: cabeceras.origin }, { puerto, nombresPermitidos });
  if (!origen.ok) return negar(403, origen.motivo, MOTIVOS_DE_ORIGEN[origen.motivo]);
  // 2 · ¿quién?
  const quien = identidadDeServe(
    { host: cabeceras.host, login: cabeceras["tailscale-user-login"], reenviadoPor: cabeceras["x-forwarded-for"] },
    { nombresPermitidos, usuario },
  );
  if (!quien.ok) return negar(403, quien.motivo, MOTIVOS_DE_IDENTIDAD[quien.motivo]);

  if (metodo === "GET" && ruta === "/favicon.ico") return { codigo: 204, tipo: HTML, cuerpo: "", vida: false };
  if (metodo !== "GET" && metodo !== "POST") return negar(405, "metodo-no-admitido", MOTIVOS_DE_PUERTA["metodo-no-admitido"]);

  // 3 · ¿sesión? — el código, si es lo que se está tecleando
  const sesion = juez.sesion({ cabeceras });
  const conSesion = sesion.ok === true;
  if (metodo === "POST" && ruta === RUTAS_PAGOS.codigo) return teclearCodigo(juez, cabeceras, cuerpo, conSesion, esquema);
  if (!conSesion) {
    const motivo = sesion.motivo ?? "sin-sesion";
    if (metodo === "GET") return { codigo: 403, tipo: HTML, cuerpo: paginaSinSesion(juez, { motivo }), vida: false, motivo };
    return negar(403, motivo, glosa(motivo));
  }

  // 4 · la ruta, con sesión
  if (metodo === "POST" && ruta === RUTAS_PAGOS.salir) {
    const { cookie } = juez.salir({ cabeceras });
    return { codigo: 200, tipo: HTML, cuerpo: paginaSalida(), cabeceras: { "set-cookie": cookie }, vida: false, motivo: null };
  }
  if (metodo === "POST" && ruta === RUTAS_PAGOS.apagar && juez.apagable === true) {
    return { codigo: 200, tipo: HTML, cuerpo: paginaApagada("la apagaste desde la pantalla"), vida: true,
      apagar: "la apagaste desde la pantalla" };
  }
  if (metodo === "GET" && ruta === RUTAS_PAGOS.codigo) {
    return { codigo: 303, tipo: HTML, cuerpo: "", cabeceras: { location: RUTAS_PAGOS.inicio }, vida: true };
  }
  if (metodo !== "GET") return negar(404, "ruta-inexistente", MOTIVOS_DE_PUERTA["ruta-inexistente"]);

  const esFicha = ruta.startsWith(RUTAS_PAGOS.ficha);
  if (ruta !== RUTAS_PAGOS.inicio && ruta !== RUTAS_PAGOS.pagos && ruta !== RUTAS_PAGOS.planear && ruta !== RUTAS_PAGOS.gasto && !esFicha) {
    return { ...negar(404, "ruta-inexistente", MOTIVOS_DE_PUERTA["ruta-inexistente"]), vida: true };
  }

  // «TU GASTO» AGREGADO (D-GASTO, respuesta 3): su modelo es OTRO (agregados, jamás comercios) y se
  // lee AHORA, recién con la sesión abierta. Sin `ctx.leerGasto` (la puerta por minutos de los
  // arneses), la ruta no existe. Con modelo ilegible, 500 nombrado sin una cifra.
  if (ruta === RUTAS_PAGOS.gasto) {
    if (typeof leerGasto !== "function") return { ...negar(404, "ruta-inexistente", MOTIVOS_DE_PUERTA["ruta-inexistente"]), vida: true };
    const leidoG = leerGasto(consulta);
    if (!leidoG?.ok) {
      return { codigo: 500, tipo: HTML, cuerpo: paginaNegada("modelo-ilegible", MOTIVOS_DE_PUERTA["modelo-ilegible"]),
        vida: true, motivo: "modelo-ilegible" };
    }
    return { codigo: 200, tipo: HTML, vida: true,
      cuerpo: paginaGastoTelefono(leidoG, { montos, rutas: { inicio: RUTAS_PAGOS.inicio } }) };
  }

  // El modelo se lee AHORA, recién con la sesión abierta, y de nuevo en cada petición: entre dos
  // miradas pudo entrar un estado de cuenta. El `?nivel=` de «/» viaja a la lectura: mirar otro
  // nivel redibuja el tablero y NO escribe nada (PR 6, D2; recibo 0362).
  const mira = ruta === RUTAS_PAGOS.inicio && typeof consulta.nivel === "string" && consulta.nivel !== "" ? consulta.nivel : null;
  const leido = leerModelo(mira);
  const pagina = (l) => paginaConModelo(l, { ruta, juez, montos, conGasto: typeof leerGasto === "function" });
  return typeof leido?.then === "function" ? leido.then(pagina) : pagina(leido);
}

/** The page of `ruta` drawn from the model just read, after the session said yes. */
function paginaConModelo(leido, { ruta, juez, montos, conGasto }) {
  if (!leido?.ok) {
    return { codigo: 500, tipo: HTML, cuerpo: paginaNegada("modelo-ilegible", MOTIVOS_DE_PUERTA["modelo-ilegible"]),
      vida: true, motivo: "modelo-ilegible" };
  }
  const modelo = leido.modelo;
  const rutas = { inicio: RUTAS_PAGOS.inicio, pagos: RUTAS_PAGOS.pagos, planear: RUTAS_PAGOS.planear, ficha: (f) => `${RUTAS_PAGOS.ficha}${huellaDeFicha(f)}`, gasto: conGasto ? RUTAS_PAGOS.gasto : null };

  const abajo = juez.tipo === "permanente" ? FORM_SALIR : "";
  // LA PUERTA ABRE EN EL TABLERO DEL DISEÑO (PR 6, D2; recibo 0362): con el tablero leído, «/» ES
  // la versión compacta con el selector de nivel, y «Pagos y deuda» (tarjeta por tarjeta, ¿me
  // alcanza?) queda a un enlace, en `/pagos`. Sin tablero leído, «/» es la página de siempre, con
  // el motivo del tablero dicho arriba. En la página de pagos la agenda es la suya: cada página
  // dice UNA sola lista de los próximos días (recibo 0320).
  if (ruta === RUTAS_PAGOS.inicio && leido.tablero) {
    return { codigo: 200, tipo: HTML, vida: true,
      cuerpo: paginaTableroTelefono(leido.tablero, { cobertura: modelo.cobertura, montos, rutas, abajo }) };
  }
  if (ruta === RUTAS_PAGOS.inicio || ruta === RUTAS_PAGOS.pagos) {
    const arriba = ruta === RUTAS_PAGOS.inicio && leido.tablero_motivo
      ? `<p class="tira" data-tablero="ausente">⊘ El tablero del hogar no se pudo armar [${esc(leido.tablero_motivo)}]; lo de abajo sí.</p>` : "";
    const volver = ruta === RUTAS_PAGOS.pagos && leido.tablero ? VOLVER_AL_TABLERO : null;
    return { codigo: 200, tipo: HTML, cuerpo: renderPagos(modelo, { montos, rutas, arriba, abajo, volver }), vida: true };
  }
  if (ruta === RUTAS_PAGOS.planear) return { codigo: 200, tipo: HTML, cuerpo: paginaPlanear(modelo, { montos, rutas }), vida: true };
  const huella = ruta.slice(RUTAS_PAGOS.ficha.length);
  const indice = /^[0-9a-f]{16}$/.test(huella) ? modelo.fichas.findIndex((f) => huellaDeFicha(f) === huella) : -1;
  if (indice < 0) return { ...negar(404, "ficha-inexistente", MOTIVOS_DE_PUERTA["ficha-inexistente"]), vida: true };
  return { codigo: 200, tipo: HTML, cuerpo: paginaFicha(modelo, indice, { montos, rutas }), vida: true };
}

/**
 * `POST /codigo`. Lo DECIDE el juez (consumir, contar el fallo, cerrar la ventana o pedir apagar);
 * acá sólo se dibuja lo decidido. Un fallo jamás es señal de vida.
 */
function teclearCodigo(juez, cabeceras, cuerpo, conSesion, esquema) {
  // Ya adentro: el formulario reenviado no consume nada ni cuenta como fallo.
  if (conSesion) return { codigo: 303, tipo: HTML, cuerpo: "", cabeceras: { location: RUTAS_PAGOS.inicio }, vida: true };
  const v = juez.teclear({ cabeceras, cuerpo, esquema });
  if (v.ok) {
    return {
      codigo: 303, tipo: HTML, cuerpo: `<!doctype html><meta charset=utf-8><a href="${RUTAS_PAGOS.inicio}">Entrar</a>`,
      cabeceras: { location: RUTAS_PAGOS.inicio, "set-cookie": v.cookie }, vida: true, motivo: null,
    };
  }
  if (v.apagar) {
    return { codigo: 403, tipo: HTML, cuerpo: paginaApagada(glosa(v.motivo)), vida: false, motivo: v.motivo, apagar: v.apagar };
  }
  if (v.motivo === "codigo-incorrecto") {
    return { codigo: 403, tipo: HTML, cuerpo: paginaSinSesion(juez, { error: v.motivo, quedan: v.quedan }),
      vida: false, motivo: "codigo-incorrecto" };
  }
  return { codigo: 403, tipo: HTML, cuerpo: paginaSinSesion(juez, { error: v.motivo }), vida: false, motivo: v.motivo };
}

/** Las cabeceras de esta pantalla, además de las del receptor: tampoco se deja enmarcar. */
export const CSP_PAGOS = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
