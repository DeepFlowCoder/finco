// «¿Quién eres?» en la Mac y la cara de cada página (recibo 0396). PURAS: el juez es `quien-mac.mjs`.
import { pagina, caraDeLaMac } from "./marco.mjs";
import { esc, panel } from "../../pagina-local.mjs";
import { caraDelHogar, conCara } from "../../hogar-pantalla.mjs";
import { RUTA_QUIEN, MOTIVOS_DE_QUIEN, permisoEnLaMac } from "../quien-mac.mjs";

/** La elección: un botón por persona de la lista. Sin contraseña: la Mac es de confianza. */
export function paginaQuienEres({ elecciones, destino, motivo = null }) {
  const botones = elecciones.map((p) => `<form method="post" action="${RUTA_QUIEN}">
<input type="hidden" name="persona" value="${esc(p.persona)}">
<input type="hidden" name="ruta" value="${esc(destino)}">
<button type="submit">${esc(p.nombre)}</button>
</form>`).join("\n");
  return pagina({ titulo: "¿Quién eres?", encabezado: "¿Quién eres?", sinCabeza: true,
    css: ".quien-botones{display:flex;flex-wrap:wrap;gap:12px}.quien-botones button{min-height:44px;min-width:12ch;font:inherit}",
    cuerpo: panel("Elige quién usa la Mac", "Lo que guardes queda a tu nombre", `${motivo ? `<p role="alert">${esc(MOTIVOS_DE_QUIEN[motivo] ?? "no se pudo")}.</p>` : ""}
<p>Esta elección dura mientras este navegador siga abierto. Puedes cambiarla desde la cabeza de cada pantalla.</p>
<div class="quien-botones">
${botones}
</div>`) });
}

/**
 * La página ya dibujada con quien mira: el capitán sólo gana su línea de identidad (en la Mac lo puede
 * todo); la pareja además pierde lo que el servidor le negaría (`caraDelHogar` con el juez de la Mac).
 */
export function caraEnLaMac(html, persona) {
  const cara = caraDeLaMac({ nombre: persona.nombre });
  if (persona.rol === "capitan") return conCara(html, cara);
  return caraDelHogar(html, { persona, cara, enLaMac: true, clase: (m, r, c) => permisoEnLaMac(persona, m, r, c) });
}
