// identidad-instalable — la IDENTIDAD de «finco» como app instalable en la pantalla de inicio del teléfono.
//
// Todo sale del código y se sirve desde el MISMO origen: las etiquetas de la cabeza, el manifiesto y
// los iconos PNG (dibujados desde `icono-finanzas.mjs`, la misma fuente que el icono del Dock). Ningún
// recurso externo. PURO: no toca disco, red ni reloj; los iconos se calculan una vez y se guardan.
//
// Los colores no se teclean acá: salen de `TOKENS_DE_COLOR`, la tabla que ya manda en la app. La barra
// del navegador toma `--caja` (la superficie de la cabecera), en claro y en oscuro.

import { TOKENS_DE_COLOR } from "./pagina-local.mjs";
import { pngDelIcono } from "./icono-finanzas.mjs";
import { RUTAS_APARATOS } from "./app-local/contrato-aparatos.mjs";
import { TIPO_LIBRO } from "./libro-juez.mjs";

const [CLARO, OSCURO] = TOKENS_DE_COLOR["t-sup"];
const [FONDO_CLARO] = TOKENS_DE_COLOR["t-bg"];

// Las rutas viven UNA vez, en `contrato-aparatos.mjs`; acá sólo se nombran para las etiquetas y el despacho.
const { manifiesto: RUTA_MANIFIESTO, icono32, icono180, icono192, icono512 } = RUTAS_APARATOS;
export const RUTAS_DE_IDENTIDAD = Object.freeze({ manifiesto: RUTA_MANIFIESTO, icono32, icono180, icono192, icono512 });

/** Lo que la cabeza de cada página declara. `crossorigin` manda la cookie: el manifiesto vive tras la sesión. */
export const ETIQUETAS_DE_APP = [
  `<meta name="theme-color" content="${CLARO}" media="(prefers-color-scheme: light)">`,
  `<meta name="theme-color" content="${OSCURO}" media="(prefers-color-scheme: dark)">`,
  `<meta name="color-scheme" content="light dark">`,
  `<meta name="application-name" content="finco">`,
  `<meta name="apple-mobile-web-app-capable" content="yes">`,
  `<meta name="mobile-web-app-capable" content="yes">`,
  `<meta name="apple-mobile-web-app-title" content="finco">`,
  `<meta name="apple-mobile-web-app-status-bar-style" content="default">`,
  `<link rel="manifest" href="${RUTAS_DE_IDENTIDAD.manifiesto}" crossorigin="use-credentials">`,
  `<link rel="icon" type="image/png" sizes="32x32" href="${RUTAS_DE_IDENTIDAD.icono32}">`,
  `<link rel="apple-touch-icon" href="${RUTAS_DE_IDENTIDAD.icono180}">`,
].join("\n");

/** What a household is, in the person's words: a shared book, or the finances of a household of any other kind. */
export const QUE_ES_EL_HOGAR = Object.freeze({ libro: "Libro compartido", finanzas: "Finanzas del hogar" });
const queEsElHogar = (tipoDeHogar) => (tipoDeHogar === TIPO_LIBRO ? QUE_ES_EL_HOGAR.libro : QUE_ES_EL_HOGAR.finanzas);

/** The manifest: full screen (`standalone`), opens on «Tus tarjetas», says what the household is and declares the icons above. */
export function manifiesto({ inicio, tipoDeHogar = null }) {
  return {
    name: "finco",
    short_name: "finco",
    description: queEsElHogar(tipoDeHogar),
    lang: "es",
    id: "/",
    start_url: inicio,
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: FONDO_CLARO,
    theme_color: CLARO,
    icons: [
      { src: RUTAS_DE_IDENTIDAD.icono192, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: RUTAS_DE_IDENTIDAD.icono512, sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}

const guardados = new Map();
const una = (clave, f) => guardados.get(clave) ?? guardados.set(clave, f()).get(clave);
const icono = (lado, sangrado) => una(`${lado}${sangrado}`, () => pngDelIcono(lado, { sangrado }));

/** `ruta → {codigo, tipo, cuerpo}` de los activos estáticos de la identidad. */
export function activoDeIdentidad(ruta, { inicio, tipoDeHogar = null }) {
  const png = (cuerpo) => ({ codigo: 200, tipo: "image/png", cuerpo });
  switch (ruta) {
    case RUTAS_DE_IDENTIDAD.manifiesto: return { codigo: 200, tipo: "application/manifest+json; charset=utf-8", cuerpo: JSON.stringify(manifiesto({ inicio, tipoDeHogar })) };
    case RUTAS_DE_IDENTIDAD.icono32: return png(icono(32, false));
    case RUTAS_DE_IDENTIDAD.icono180: return png(icono(180, true));
    case RUTAS_DE_IDENTIDAD.icono192: return png(icono(192, true));
    case RUTAS_DE_IDENTIDAD.icono512: return png(icono(512, true));
    default: return null;
  }
}

const NOMBRE_DE_FINCO = "finco";
const escaparAtributo = (t) => t.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

/**
 * The household's own name in the manifest the iPhone app's session check reads, under `campo` (`IPHONE_APP.householdField`):
 * the same name the door's pages say, whatever the installed web app is called. Other answers pass untouched.
 */
export function conHogarEnManifiesto(r, campo, nombre) {
  if (typeof r?.cuerpo !== "string" || !String(r.tipo ?? "").startsWith("application/manifest+json")) return r;
  return { ...r, cuerpo: JSON.stringify({ ...JSON.parse(r.cuerpo), [campo]: nombre }) };
}

/** The manifest with the contract numbers the door speaks and accepts (`IPHONE_APP.contractField`, `oldestField`). Other answers pass untouched. */
export function conContratoEnManifiesto(r, { campo, campoMinimo, numero, minimo }) {
  if (typeof r?.cuerpo !== "string" || !String(r.tipo ?? "").startsWith("application/manifest+json")) return r;
  return { ...r, cuerpo: JSON.stringify({ ...JSON.parse(r.cuerpo), [campo]: numero, [campoMinimo]: minimo }) };
}

/**
 * The same response with the household's web name: the home-screen title and the manifest of a second household say
 * which household it is, so two icons on one phone are told apart. Row 1's name is «finco» and the response is returned as it is.
 * The pages are composed once for every installation, so the name is applied at the door that knows its row.
 */
export function conNombreWeb(r, nombre) {
  if (!nombre || nombre === NOMBRE_DE_FINCO || typeof r?.cuerpo !== "string") return r;
  const tipo = String(r.tipo ?? "text/html");
  if (tipo.startsWith("application/manifest+json")) {
    const m = JSON.parse(r.cuerpo);
    return { ...r, cuerpo: JSON.stringify({ ...m, name: nombre, short_name: nombre }) };
  }
  if (!tipo.startsWith("text/html")) return r;
  const n = escaparAtributo(nombre);
  return { ...r, cuerpo: r.cuerpo
    // Replacer functions: a name with «$&» or «$'» must land as text, never as a replacement pattern.
    .replace(`<meta name="application-name" content="${NOMBRE_DE_FINCO}">`, () => `<meta name="application-name" content="${n}">`)
    .replace(`<meta name="apple-mobile-web-app-title" content="${NOMBRE_DE_FINCO}">`, () => `<meta name="apple-mobile-web-app-title" content="${n}">`) };
}
