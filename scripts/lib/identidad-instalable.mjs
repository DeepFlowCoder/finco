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

/** El manifiesto: pantalla completa (`standalone`), abre en «Tus tarjetas» y declara los iconos de arriba. */
export function manifiesto({ inicio }) {
  return {
    name: "finco",
    short_name: "finco",
    description: "Finanzas del hogar",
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
export function activoDeIdentidad(ruta, { inicio }) {
  const png = (cuerpo) => ({ codigo: 200, tipo: "image/png", cuerpo });
  switch (ruta) {
    case RUTAS_DE_IDENTIDAD.manifiesto: return { codigo: 200, tipo: "application/manifest+json; charset=utf-8", cuerpo: JSON.stringify(manifiesto({ inicio })) };
    case RUTAS_DE_IDENTIDAD.icono32: return png(icono(32, false));
    case RUTAS_DE_IDENTIDAD.icono180: return png(icono(180, true));
    case RUTAS_DE_IDENTIDAD.icono192: return png(icono(192, true));
    case RUTAS_DE_IDENTIDAD.icono512: return png(icono(512, true));
    default: return null;
  }
}
