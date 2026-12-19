// app-local/pantallas/propuestas — P1, las PROPUESTAS de generalización en pantalla. Vista PURA.
//
// Es la terminal de `sh ops/categorias.sh propuestas` con la MISMA decisión —aplicar una propuesta
// o no— dibujada al lado de su simulación:
//
//   · CADA PROPUESTA ES UNA CAJA. Ampliar a otra tarjeta dice qué regla se amplía, a qué carpeta y
//     con qué evidencia de la memoria; convertir correcciones en regla dice el texto, el lado y las
//     carpetas. Tocar «simular» NO guarda: el ledger entero se recompone con la regla y se dibuja
//     el efecto con su botón de guardar.
//   · UN BOTÓN DE GUARDAR SIN SIMULACIÓN PREVIA NO EXISTE: aparece recién con la simulación y lleva
//     su TOKEN.
//   · EL ROBO ES UN HUECO QUE PIDE UN SEGUNDO «SÍ»: con robo, el único botón de guardar es
//     «guardar igual (segundo sí)», y el hueco se dibuja con glifo y palabra DENTRO de su bloque.
//
// LA CARA (recibo 0369): la cabeza y los paneles del kit; cada propuesta es un panel con su tipo por
// título, el efecto en un callout y los botones del sistema.
//
// Nada de esto se calcula acá: viene en el estado. El TEXTO de la regla (un comercio) es la
// frontera de la pantalla del capitán; ni un monto se dibuja en esta página.

import { esc, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, bloqueHueco, oculto, carpeta, categoria, quitadas, CSS_CATEGORIZAR } from "./marco.mjs";

const TITULOS = {
  ampliar: "Ampliar a otra tarjeta",
  convertir: "Convertir correcciones en regla",
};

/** La línea de evidencia de una propuesta de ampliar (HTML; la sugerencia de la memoria, acotada). */
function evidenciaDe(s) {
  const tu = s.delCapitan ? ` (${esc(s.delCapitan)} ${s.delCapitan === 1 ? "tuyo" : "tuyos"})` : "";
  return `≈ ${esc(s.vecinos)} movimiento${s.vecinos === 1 ? "" : "s"} que ya confirmaste como ${categoria(s.categoria)}${tu} · similitud ${esc(s.similitud)}`;
}

function detalleDe(p) {
  if (p.tipo === "ampliar") {
    const evidencia = p.sugerencia ? `<p class="meta sugerida">${evidenciaDe(p.sugerencia)}</p>` : "";
    return `<p>Tu regla <b>#${p.regla}</b> (${categoria(p.categoria)}) · agregar la carpeta <code>${esc(carpeta(p.institucion))}</code> · ${p.filas} movimiento(s) sin categoría que alcanzaría ahí</p>
${evidencia}`;
  }
  return `<p>Regla «${esc(p.texto)}» · ${p.filas} corrección(es) a mano del mismo comercio → <b>${categoria(p.categoria)}</b></p>
<p class="cat-nota">Lado y carpetas: ${p.instituciones.map((i) => `<code>${esc(carpeta(i))}</code>`).join(" · ")}</p>`;
}

function simulacionDe(p) {
  const s = p.simulacion;
  if (!s) {
    return `<form method="post" action="${RUTAS.propuestasSimular}">${oculto("propuesta", p.id)}
<div class="botones"><button class="otra" type="submit">Simular esta propuesta</button></div>
</form>`;
  }
  if (!s.ok) {
    return `${s.huecos.map(bloqueHueco).join("\n")}<p class="cat-nota">No se escribió nada.</p>`;
  }
  const ef = s.efecto;
  const robadas = quitadas(ef.robadas);
  const conRobo = s.huecos.some((h) => h.clase === "robo");
  const boton = conRobo
    ? `<button class="k-boton is-filled" type="submit" name="segundo_si" value="1">Sí, guardar igual (segundo sí)</button>`
    : `<button class="k-boton is-filled" type="submit">Guardar la regla</button>`;
  return `<div class="sim">Regla <b>#${s.numero}</b> → <b>${categoria(p.categoria)}</b> · recomponiendo todo tu libro:<br>
ganaría <b>${ef.ganadas}</b> movimiento(s)${robadas ? ` · le QUITARÍA ${robadas}` : ""}${ef.perdidas ? ` · dejaría <b>${ef.perdidas}</b> sin categoría` : ""}</div>
${s.huecos.map(bloqueHueco).join("\n")}
<form method="post" action="${RUTAS.propuestasGuardar}">${oculto("propuesta", p.id)}${oculto("token", s.token)}
<div class="botones">${boton}</div>
</form>
<p class="cat-nota">El botón está atado a esta simulación: si tu libro o tus reglas cambian antes, se niega y no escribe nada.</p>`;
}

export function paginaPropuestas(e) {
  const n = e.propuestas.length;
  const lista = n
    ? e.propuestas.map((p, i) => panel(TITULOS[p.tipo], `propuesta ${i + 1} de ${n}`, `${detalleDe(p)}
${simulacionDe(p)}`)).join("\n")
    : panel("Nada que proponer", "", `<div class="vacio"><b>No hay propuestas por ahora.</b> <span>Aparecen cuando una regla alcanza a otra tarjeta o dos correcciones coinciden en el mismo comercio.</span></div>`);
  const cuerpo = `<div class="cat-hoja">
${lista}
<p class="cat-nota">Lo que guardas aquí queda en tus reglas; llega al tablero cuando lo apliques al libro: <a class="k-action" href="${RUTAS.aplicar}">Aplicar al libro →</a></p>
</div>`;
  return pagina({
    titulo: "finco · propuestas",
    encabezado: "Categorías propuestas",
    ceja: "Categorizar · lo que ya confirmaste",
    actual: "categorizar", volver: { href: RUTAS.gasto, texto: "Volver a Tu gasto" },
    css: CSS_CATEGORIZAR,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
