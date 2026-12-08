// app-local/gasto-cliente — el JavaScript ACOTADO de «Tu gasto» (D-GASTO 2026-11-11: el capitán
// enmendó «sin JavaScript» SÓLO para `/gasto`; D6 sigue para el resto de la app).
//
// Se SIRVE como archivo propio (`GET /gasto.js`, `script-src 'self'` en la CSP de la app): nada
// inline, nada de afuera, ningún manejador `on*=` en el HTML (los tests de sintaxis barren las
// demás pantallas). No red, no estado, no escritura: lo ÚNICO que hace es AISLAR una serie de la
// tendencia al tocar su chip «Ver sólo:» (la composición que con recarga completa perdería el
// contexto). Las series son las barras apiladas de cada categoría (fila 9b del diseño): volver a
// mostrarlas QUITA la opacidad puesta, para que el mes parcial conserve su 55 % del SVG.
// Todo lo demás de la pantalla son enlaces GET y formularios, como siempre.

export const JS_GASTO_CLIENTE = `(() => {
  "use strict";
  const leyenda = document.querySelector("[data-leyenda-tendencia]");
  if (!leyenda) return;
  const series = Array.from(document.querySelectorAll("[data-serie-tendencia]"));
  const botones = Array.from(leyenda.querySelectorAll("button[data-cat]"));
  let aislada = null;
  const pintar = () => {
    for (const p of series) p.style.opacity = !aislada || p.dataset.serieTendencia === aislada ? "" : "0.12";
    for (const b of botones) b.setAttribute("aria-pressed", String(b.dataset.cat === aislada));
  };
  for (const b of botones) {
    b.addEventListener("click", () => { aislada = aislada === b.dataset.cat ? null : b.dataset.cat; pintar(); });
  }
})();
`;
