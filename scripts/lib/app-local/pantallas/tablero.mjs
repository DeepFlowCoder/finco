// app-local/pantallas/tablero — la página `/tablero` de la app local: el «Tablero del hogar».
// Vista PURA.
//
// Recibe un `estado` ya validado cuyo `cuerpo` viene YA DIBUJADO por `lib/tablero-hogar-pantalla.mjs`
// (lo arma el despacho, como las figuras de `/graficas`): acá sólo se envuelve en el marco. Sin
// JavaScript y sin nada de afuera, como toda pantalla; el selector de nivel son enlaces `?nivel=`.
//
// FIJAR EL NIVEL (D-9, recibo 0315): el botón «Fijar … como mi nivel» del selector SIMULA; la
// simulación llega en `estado.nivel` y se dibuja ARRIBA del tablero («Antes de guardar»: el nivel,
// lo que sobra al mes y cuándo quedarías libre de deudas, antes → después) con su botón de guardar y
// su TOKEN. Un botón de guardar sin simulación no existe. Nada se calcula acá: viene del acto
// (`acciones/nivel.mjs`).

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, bloqueHueco, oculto, pesosRedondos } from "./marco.mjs";
import { nombreDeCifra, mesCorto } from "../../nombres-del-hogar.mjs";
import { CSS_POR_DECIDIR } from "./por-decidir.mjs";
import { CSS_INICIO } from "./inicio.mjs";

// La app ABRE acá (recibo 0303): las tareas de la portada quedan a UN enlace, dicho en palabras de
// persona y sin comandos.
export const A_LAS_TAREAS = "ordenar gastos, marcar pagos y más tareas →";

// Los actos de cada día, a un toque desde el tablero (en la Mac y en el teléfono).
// «Mandar estado» sólo existe por la puerta del hogar (la Mac elige el PDF en «Tus estados de cuenta»);
// su `data-guarda` es la ruta que recibe el PDF, así `caraDelHogar` se lo quita a quien no es el capitán.
const atajosDelDia = (remoto) => `<nav class="k-atajos" aria-label="Lo de cada día">`
  + `<a href="${RUTAS.pagos}" data-guarda="${RUTAS.pagosGuardar}">Ya lo pagué</a><a href="${RUTAS.anotar}" data-guarda="${RUTAS.anotarGuardar}">Anotar gasto</a>`
  + `${remoto ? `<a href="${RUTAS.estados}" data-guarda="${RUTAS.estadosRecibirGuardar}">Mandar estado</a>` : ""}<a href="${RUTAS.semana}">Tu semana</a></nav>`;

const fuenteDe = (f) => (f === "declarado" ? "declarado" : "por defecto");
const nivelDe = (n) => `${n.nombre ?? "—"}${Number.isInteger(n.pct) ? ` (${n.pct} %)` : ""} · ${fuenteDe(n.fuente)}`;
// Se LEE, no se paga: redonda como toda cifra del tablero (D1 = a, recibo 0358).
const sobra = (c) => (Number.isInteger(c.centavos) ? pesosRedondos(c.centavos) : null);
const libre = (l) => (l.mes ? mesCorto(l.mes) : null);
const cell = (value) => value == null ? "<td>— falta dato</td>" : `<td class="num">${esc(value)}</td>`;
const fila = (nombre, a, d) => `<tr><td>${esc(nombre)}</td>${cell(a)}${cell(d)}</tr>`;

/** El acuse de un nivel fijado, en «tú» (lo arma el despacho con lo que el hijo guardó). */
export function textoDeNivel(acuse) {
  return `✓ Tu nivel ahora es ${acuse.nivel} (${acuse.pct} %), desde ${mesCorto(acuse.desde)}. El tablero ya lo usa.`;
}

/** «Antes de guardar»: la simulación de fijar el nivel, o por qué no se hizo nada. */
function panelDeNivel(s) {
  if (!s) return "";
  if (!s.ok) {
    return `<section class="caja" data-nivel="rechazo"><h2>Antes de guardar</h2>
<div class="marca-hueco" role="alert"><span class="clase">✗ No se hizo nada</span><ul>${s.errores.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></div>
${s.huecos.filter((h) => h.clase !== "nivel-rechazado").map(bloqueHueco).join("\n")}</section>`;
  }
  const a = s.antes;
  const d = s.despues;
  return `<section class="caja" data-nivel="simulado"><h2>Antes de guardar · simulado</h2>
<p class="sim">Fijarías <b>${esc(s.nivel)}</b> (${esc(s.pct)} %) como tu nivel, desde ${esc(mesCorto(s.desde))}. El tablero lo usará cada vez que lo abras.</p>
<div class="tabla"><table><thead><tr><th></th><th class="num">antes</th><th class="num">después</th></tr></thead><tbody>
<tr><td>Tu nivel</td><td>${esc(nivelDe(a.nivel))}</td><td>${esc(nivelDe(d.nivel))}</td></tr>
${fila(nombreDeCifra("sobra-tras-mensualidades", { mayuscula: true }), sobra(a.a_deuda), sobra(d.a_deuda))}
${fila("Libre de deudas", libre(a.libre_en), libre(d.libre_en))}
</tbody></table></div>
<form method="post" action="${RUTAS.nivelGuardar}">${oculto("nivel", s.nivel)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Guardar ${esc(s.nivel)} como mi nivel</button></div></form>
<p class="meta"><a class="k-action" href="${RUTAS.tablero}">No guardar</a> · el botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p>
</section>`;
}

export function paginaTablero(e) {
  return pagina({
    actual: "tablero",
    titulo: "finco · tablero del hogar",
    encabezado: "Tablero del hogar",
    // LA CABEZA (recibos 0357 y 0449): ceja → «Tablero del hogar» → los actos de cada día
    // a un toque. El selector de nivel ya no vive acá: baja a su bloque, tras «Hoy». Las demás tareas
    // (recibo 0303) quedan DICHAS al pie, en un enlace discreto: la marca «finco» lleva a la portada
    // sólo con un `title` (recibo 0354), que no se ve. «Ya lo pagué» y «Anotar gasto» llevan `data-guarda`
    // (la ruta que guarda el acto): `caraDelHogar` los quita al rol que no puede guardar, aunque pueda
    // abrir la página; «Tu semana» es sólo lectura y queda para todos.
    ceja: e.ceja ?? "",
    lado: atajosDelDia(e.remoto === true),
    cuerpo: `${panelDeNivel(e.nivel ?? null)}${e.decidir ?? ""}${e.cuerpo}<p class="tablero-pie"><a class="k-discreto" href="${RUTAS.portada}">${esc(A_LAS_TAREAS)}</a></p>`,
    acuse: e.acuse ?? null,
    huecos: e.huecos ?? [],
    aPortada: A_LAS_TAREAS,
    css: `${CSS_POR_DECIDIR}\n${CSS_INICIO}\n.tablero{padding-inline:0}.tablero .hoy-arriba{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--sp-5)}
.tablero .day-headline{font-size:var(--t-xl);line-height:1.2;text-wrap:wrap}.day-unit{margin:var(--sp-2) 0 0;color:var(--t-suave)}
.period-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2)}
.period-rule{min-width:0}.period-rule[style] .k-ruler-fill{background:linear-gradient(to right,var(--t-suave) var(--cap),var(--t-mal) var(--cap))}.period-rule .apunte{margin-top:var(--sp-2)}
.tablero .datos .v,.tablero .datos .v .num{font-size:var(--t-xl)}
@media(min-width:761px){.tablero .grid2:has(>.hoy){grid-template-columns:minmax(0,1.32fr) minmax(0,1fr);align-items:start}
.tablero [aria-labelledby=t-proximos] .lista li{grid-template-columns:minmax(6ch,.5fr) minmax(13ch,1.6fr) minmax(7ch,.7fr);padding-block:var(--sp-3)}
.tablero .hoy details.de-donde{border-top:1px solid var(--t-linea);padding-top:var(--sp-1)}}`,
  });
}
