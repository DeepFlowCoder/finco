// tablero-hogar-espera — «Alertas y pendientes», la sección del tablero con lo que espera del capitán.
// PURA: tablero → HTML. Vive aparte de `tablero-hogar-pantalla.mjs` por el tope de líneas.
import { esc } from "./pagina-local.mjs";
import { panel, plegableTel } from "./tablero-hogar-piezas.mjs";

/**
 * Sólo CONTEOS. Cada chip es un ENLACE a su pantalla (recibo 0359: `enlaces`, que pasa quien arma la
 * página: `campos` a Los Huecos, `propuestas` a las del asesor, `diferido` a Tu registro, `estados`
 * a la bandeja), jamás un comando; el que no tiene pantalla (las preguntas de la entrevista, que se
 * responden con el asesor) queda en palabras. En el teléfono (`compacto`) van sin enlaces (se
 * atienden en la Mac) y sin los dos conteos del asesor, que esa superficie no lee (`null`: no es
 * «?» ni cero, no se intentó).
 */
export function seccionEspera(t, { compacto = false, h = 3, enlaces = {}, plegable = !compacto } = {}) {
  const e = t.espera;
  if (!e) return "";
  // UNA FICHA es el número en su celda, el texto al lado y, si el conteo no se pudo medir, POR QUÉ en
  // palabras de persona debajo (nunca en una tercera columna). Un conteo en CERO no es una alerta: no
  // se dibuja; lo desconocido (`?`) sí, con su razón.
  const ficha = (cifra, que, porque, flecha) => `<b class="n">${cifra}</b><span class="t">${que}${flecha ? " →" : ""}</span>${porque ? `<small class="porque">${esc(porque)}</small>` : ""}`;
  const chip = (dato, que, destino = null) => {
    if (dato == null || dato.n === 0) return "";
    const conocido = Number.isInteger(dato.n);
    const href = !compacto && destino && enlaces[destino] ? enlaces[destino] : null;
    const dentro = ficha(conocido ? esc(dato.n) : "?", esc(que), conocido ? "" : porQueNoSe(dato.motivo), Boolean(href));
    const accion = typeof href === "object" && href
      ? `<form method="post" action="${esc(href.ruta)}"><input type="hidden" name="de" value="todo"><input type="hidden" name="pendiente" value="${esc(href.pendiente)}"><button type="submit">${dentro}</button></form>`
      : href ? `<a href="${esc(href)}">${dentro}</a>` : `<span class="chip-in">${dentro}</span>`;
    return `<li class="chip">${accion}</li>`;
  };
  // Los campos sin verificar se cierran en «Los Huecos» (recibo 0319): el chip enlaza a su pantalla.
  // «0 de 0» no es un cero medido: sin campos de deuda no hay nada que verificar TODAVÍA, y eso no avisa.
  const campos = e.campos_sin_verificar.total === 0 ? ""
    : chip({ n: e.campos_sin_verificar.n }, e.campos_sin_verificar.total == null ? "campos del registro sin verificar" : `de ${e.campos_sin_verificar.total} campos del registro sin verificar`, "campos");
  const estados = e.estados_faltan == null
    ? (() => {
      const href = !compacto && enlaces.estados ? enlaces.estados : null;
      const dentro = ficha("?", "estados de cuenta por cargar", e.cobertura.nivel === "ciego" ? "Aún no hay un mapa de tus estados de cuenta: no sé cuántos faltan." : "Todavía no se pudo medir cuántos faltan.", Boolean(href));
      return `<li class="chip">${href ? `<a href="${esc(href)}">${dentro}</a>` : `<span class="chip-in">${dentro}</span>`}</li>`;
    })()
    : chip({ n: e.estados_faltan }, "estado(s) de cuenta por bajar", "estados");
  const chips = [
    chip(e.propuestas, "propuestas del asesor por aplicar", "propuestas"),
    chip(e.preguntas, "preguntas abiertas de la entrevista"),
    // Las dos palabras de la puesta a punto (`contarPuesta`), las mismas de Tu registro.
    e.pendientes ? chip({ n: e.pendientes.por_hacer, motivo: e.pendientes.desconocidas.length ? "fuentes sin leer" : null }, "por hacer en tu puesta a punto", enlaces.pendientes ? "pendientes" : "campos") : "",
    e.pendientes && Number.isInteger(e.pendientes.esperan_papel) && e.pendientes.esperan_papel > 0 ? chip({ n: e.pendientes.esperan_papel }, "esperan papel") : "",
    campos,
    chip({ n: e.sin_diferido }, "tarjeta(s) sin diferido a meses medido", "diferido"),
    estados,
  ].filter(Boolean);
  // En el teléfono se ve UNA y el resto se pliega; a lo ancho todas, en la misma fila de fichas.
  // Sin los conteos del asesor (`null`: no se miraron, no son cero) «nada» sólo vale para lo que se miró.
  const sinAsesor = e.propuestas == null || e.preguntas == null;
  const cuerpo = !chips.length ? `<p class="apunte" data-sin-alertas>${sinAsesor ? "Nada por atender de lo que se ve aquí; lo del asesor se ve en la Mac." : "Nada por atender ahora."}</p>`
    : `<div class="chips-fila"><ul class="chips">${plegable ? chips[0] : chips.join("")}</ul>`
      + `${plegable && chips.length > 1 ? plegableTel(chips.length === 2 ? "1 aviso más" : `${chips.length - 1} avisos más`, `<ul class="chips">${chips.slice(1).join("")}</ul>`) : ""}</div>`;
  const pie = compacto || !chips.length ? "" : `<p class="apunte">Cada cifra «por lo que se sabe» se vuelve firme cuando llega el dato que le falta.</p>`;
  // En el teléfono no hay enlace ni botón (sólo lectura, D-G): el subtítulo dice dónde se atienden.
  const sub = compacto ? "conteos, sin valores · se atienden en la Mac" : "conteos, sin valores";
  return panel("t-espera", "Alertas y pendientes", sub, `${cuerpo}${pie}`, { clase: compacto ? "alertas suelta" : "alertas", h });
}

/** Por qué un conteo no se pudo medir, en palabras llanas (el código del motivo no llega a la pantalla). */
function porQueNoSe(motivo) {
  if (motivo === "fuentes sin leer") return "Faltan datos de tu registro por confirmar.";
  if (/^(propuestas|censo|asesor)/.test(motivo ?? "")) return "No pude leer lo que dejó el asesor.";
  return "Todavía no se pudo medir.";
}

