// app-local/pantallas/aplicar — APLICAR AL LIBRO: `probar` y `aplicar` en una pantalla. Vista PURA.
//
// Es la terminal de `sh ops/categorias.sh probar | aplicar` (SPEC-app-local§11, PR 3; recibo 0335):
//   · LO PENDIENTE (D9): si tus reglas, tus correcciones a mano o la taxonomía cambiaron desde la
//     última vez que se aplicaron al libro, dicho con PALABRAS (cuál cambió), sin una cifra.
//   · PROBAR no escribe: el acuse de `categorizar --dry-run` —cuántos movimientos quedarían con
//     categoría, cuánto del dinero, qué sigue pendiente de tu declaración—, en conteos y porcentajes.
//   · APLICAR aparece con la prueba y lleva su TOKEN: si el libro o tus archivos cambiaron desde que
//     probaste, se niega (409) y no escribe nada.
//
// Nada de esto se calcula acá: viene en el estado (el acuse lo arma el hijo).

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, oculto, pct, bloqueHueco } from "./marco.mjs";
import { nombreDeOrigen } from "../../nombres-del-hogar.mjs";

/** Cómo se dice cada archivo cuya huella se registra. */
const NOMBRE_DE_ARCHIVO = { local: "tus reglas", store: "tus correcciones", taxonomia: `la ${nombreDeOrigen({ origen: "taxonomia" })}` };

/** Lo pendiente, en una frase. */
function lineaDePendiente(a) {
  const cuando = a.aplicado_el ? ` (la última vez: ${esc(a.aplicado_el)})` : "";
  if (a.estado === "al-dia") return `<div class="acuse">Al día: tu libro ya usa tus reglas y tus correcciones de ahora${cuando}.</div>`;
  if (a.estado === "pendiente") {
    return `<div class="marca-hueco" data-pendiente="pendiente"><span class="clase">⚠ pendiente de aplicar</span> — cambiaron desde la última vez${cuando}: ${a.cambiaron.map((k) => esc(NOMBRE_DE_ARCHIVO[k] ?? k)).join(" · ")}. El tablero todavía no lo ve.</div>`;
  }
  if (a.estado === "registro-invalido") {
    return `<div class="marca-hueco" data-pendiente="registro-invalido"><span class="clase">✗ registro ilegible</span> — el registro de la última aplicación no se entiende: no se sabe si hay algo pendiente. Aplicar lo vuelve a escribir.</div>`;
  }
  return `<div class="marca-hueco" data-pendiente="sin-registro"><span class="clase">· sin registro</span> — no hay registro de la última aplicación: no se sabe si hay algo pendiente. Pruébalo; aplicarlo deja el registro.</div>`;
}

/** La palabra corta de lo pendiente, para la portada y el pie de categorizar. */
export function palabraDePendiente(a) {
  return { "al-dia": "al día", pendiente: "pendiente", "sin-registro": "sin registro", "registro-invalido": "registro ilegible" }[a?.estado] ?? "—";
}

/** El acuse del hijo, en renglones: conteos y porcentajes. */
function renglonesDelAcuse(a) {
  return `<div class="sim"><b>${a.categorizadas}</b> de <b>${a.total}</b> movimientos con categoría (${pct(a.cobertura)})${a.sin_categoria ? ` · <b>${a.sin_categoria}</b> sin categoría${a.pendientes ? `, de esos ${a.pendientes} pendiente(s) de tu declaración` : ""}` : ""}</div>
<ul class="colas">
<li><span>por dinero: cargos</span><span class="conteo">${pct(a.por_dinero.cargos)}</span></li>
<li><span>por dinero: abonos</span><span class="conteo">${pct(a.por_dinero.abonos)}</span></li>
${a.por_declarar ? `<li><span>por declarar: su única regla es del lado contrario</span><span class="conteo">${a.por_declarar}</span></li>` : ""}
${a.reglas != null ? `<li><span>tus reglas${a.muertas.length ? ` · ⚠ no capturan nada: ${a.muertas.map((n) => `#${n}`).join(" ")}` : ""}</span><span class="conteo">${a.reglas}</span></li>` : ""}
${a.vivienda ? `<li><span>vivienda por total: resueltos · ambiguos · sin combinación</span><span class="conteo">${a.vivienda.resueltos} · ${a.vivienda.ambiguos} · ${a.vivienda.sinCombinacion}</span></li>` : ""}
<li><span>categorías que vienen de una corrección tuya</span><span class="conteo">${a.overrides.aplicados}</span></li>
${a.overrides.no_encontrados ? `<li><span>correcciones que apuntan a movimientos que ya no están (se conservan)</span><span class="conteo">${a.overrides.no_encontrados}</span></li>` : ""}
</ul>`;
}

/** El acuse de lo aplicado, en una frase (lo arma la vista del acuse del hijo). */
export function textoDeAplicado(a) {
  return `✓ Aplicado al libro: ${a.categorizadas} de ${a.total} movimientos con categoría (${pct(a.cobertura)}).${a.registro_aplicado ? "" : " El registro de lo aplicado no quedó escrito: esta pantalla seguirá sin saber si hay algo pendiente."}`;
}

function panelDePrueba(e) {
  const s = e.simulacion;
  if (!s) {
    return `<form method="post" action="${RUTAS.aplicarSimular}">
<div class="botones"><button class="k-boton is-filled" type="submit">probar (no escribe nada)</button></div>
</form>`;
  }
  if (!s.ok) {
    return `${s.huecos.map(bloqueHueco).join("\n")}
<p class="meta">no se escribió nada.</p>
<form method="post" action="${RUTAS.aplicarSimular}">
<div class="botones"><button class="k-boton is-filled" type="submit">probar otra vez</button></div>
</form>`;
  }
  return `<h3>Así quedaría tu libro</h3>
${renglonesDelAcuse(s.acuse)}
<form method="post" action="${RUTAS.aplicarGuardar}">${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ aplicar al libro</button></div>
</form>
<p class="meta">el botón está atado a ESTA prueba: si tu libro o tus archivos cambian antes, se niega (409) y no escribe nada.</p>`;
}

export function paginaAplicar(e) {
  const cuerpo = `<section class="caja"><h2>Lo pendiente</h2>
${lineaDePendiente(e.aplicado)}
<p class="meta">tus reglas, tus correcciones y las categorías de grupos y colas se guardan en tus archivos al instante; el tablero y el presupuesto leen el LIBRO, y al libro llegan cuando las aplicas aquí.</p>
</section>
<section class="caja"><h2>Probar y aplicar</h2>
${panelDePrueba(e)}
</section>`;
  return pagina({
    titulo: "finco · aplicar",
    encabezado: "Aplicar al libro",
    ceja: "Categorizar",
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
