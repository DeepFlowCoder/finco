// app-local/pantallas/pagos — P6 «Pagos hechos» (SPEC-finanzas§pago-hecho-4). Vista PURA.
//
// Es `sh ops/pagos.sh pague | pagos | desmarcar` dibujado: la MISMA lista de lo por pagar, el MISMO
// acto, la MISMA puerta de escritura (el CLI hijo). La vista no juzga nada:
//
//   · MARCAR ES UN FORMULARIO por deuda: tipo (sólo los que esa deuda admite), día y —sólo para
//     «otro»— el monto. Tocar «simular» NO escribe: dibuja el antes/después (lo por pagar de esa
//     deuda, su deuda tras pagos, lo que queda del mes y el veredicto) y el estado que la marca
//     tendría, con su botón de guardar y su TOKEN. Un botón de guardar sin simulación no existe.
//   · EL MONTO DEL MODELO SE VE, NO SE TECLEA: con «minimo», «pngi» o «previsto» la simulación
//     enseña el número que el modelo ya tiene; con «otro» se teclea.
//   · CADA MARCA SE DIBUJA CON SU ESTADO en glifo y PALABRA (el color solo no sobrevive al sol), su
//     glosa, y su formulario de retiro (con motivo, también simulado antes de guardar).
//
// Los MONTOS se dibujan (D2): es la pantalla del capitán. Cero JavaScript.

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, bloqueHueco, oculto, pesos, anclaDePago } from "./marco.mjs";
import { nombreDeCifra } from "../../nombres-del-hogar.mjs";

/** Glifo y palabra de cada estado de una marca (el vocabulario cerrado del contrato). */
const CARA = {
  declarado: "~ declarado",
  confirmado: "✓ confirmado",
  "monto-distinto": "⚠ monto distinto",
  "no-encontrado": "⚠ no encontrado",
  ambiguo: "⚠ ambiguo",
  "sin-carril": "· sin documento que lo vea",
  retirado: "✗ retirado",
};
const TIPO = { minimo: "el mínimo (del modelo)", pngi: "para no generar intereses (del modelo)", previsto: "lo previsto (del modelo)", otro: "otro monto (lo tecleas)" };
const MOTIVO = { "error-de-captura": "error de captura", duplicado: "duplicado", "no-se-hizo": "no se hizo" };
const cifra = (c) => (Number.isInteger(c) ? pesos(c) : "— sin dato");
const veredicto = (v) => (v.cabe === true ? "✓ cabe" : v.cabe === false ? "⚠ no cabe" : `· sin veredicto (${v.motivo})`);

function formularioDeMarca(x, hoy) {
  const tipos = x.tipos.map((t) => `<option value="${esc(t)}">${esc(TIPO[t] ?? t)}</option>`).join("");
  return `<form method="post" action="${RUTAS.pagosSimular}">${oculto("entidad", x.entidad)}${oculto("etiqueta", x.etiqueta)}
<div class="ventana">
<label>tipo <select name="tipo">${tipos}</select></label>
<label>día del pago <input name="fecha" type="date" value="${esc(hoy)}" max="${esc(hoy)}"></label>
<label>monto (sólo «otro») <input name="monto" inputmode="decimal" autocomplete="off"></label>
</div>
<div class="botones"><button type="submit">simular</button></div>
</form>`;
}

function filaAntesDespues(nombre, a, d) {
  const cell = (value) => `<td${Number.isInteger(value) ? ' class="num"' : ""}>${cifra(value)}</td>`;
  return `<tr><td>${esc(nombre)}</td>${cell(a)}${cell(d)}</tr>`;
}

function bloqueSimulacion(s) {
  if (!s) return "";
  if (!s.ok) return `<section class="caja">${s.huecos.map(bloqueHueco).join("\n")}<p class="meta">no se escribió nada.</p></section>`;
  const a = s.antes;
  const d = s.despues;
  const m = s.marca;
  const tabla = `<div class="tabla"><table><thead><tr><th></th><th class="num">antes</th><th class="num">después</th></tr></thead><tbody>
${filaAntesDespues("por pagar de esta deuda", a.por_pagar, d.por_pagar)}
${m.entidad === "gasto_fijo" ? "" : filaAntesDespues("lo que se debe (tras pagos)", a.deuda, d.deuda)}
${filaAntesDespues("ya pagado este mes (declarado)", a.pagado_mes, d.pagado_mes)}
${filaAntesDespues("lo que queda del mes", a.queda_mes, d.queda_mes)}
<tr><td>¿me alcanza?</td><td>${esc(veredicto(a))}</td><td>${esc(veredicto(d))}</td></tr>
</tbody></table></div>`;
  if (s.accion === "retirar") {
    return `<section class="caja"><h2>retirar la marca #${s.id} · ${esc(m.entidad)} ${esc(m.etiqueta)}</h2>
<p class="meta">pagada el ${esc(m.fecha)} · ${esc(pesos(m.centavos))} · motivo: ${esc(MOTIVO[s.motivo] ?? s.motivo)} · no se borra: queda como historia</p>
${tabla}
<form method="post" action="${RUTAS.pagosRetirarGuardar}">${oculto("id", s.id)}${oculto("motivo", s.motivo)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ retirar la marca</button></div></form></section>`;
  }
  const e = s.estado;
  return `<section class="caja"><h2>simulación · ${esc(m.entidad)} ${esc(m.etiqueta)}</h2>
<div class="sim">pagado el <b>${esc(m.fecha)}</b> · <b>${esc(pesos(m.centavos))}</b> · ${esc(TIPO[m.tipo] ?? m.tipo)}<br>
quedaría <b>${esc(CARA[e?.estado] ?? e?.estado ?? "?")}</b>${e?.por ? ` (${esc(e.por)})` : ""} — ${esc(e?.glosa ?? "")}${e?.efecto_glosa ? `<br>${esc(e.efecto_glosa)}` : ""}</div>
${tabla}
<form method="post" action="${RUTAS.pagosGuardar}">${oculto("entidad", m.entidad)}${oculto("etiqueta", m.etiqueta)}${oculto("tipo", m.tipo)}${oculto("fecha", m.fecha)}${m.tipo === "otro" ? oculto("monto", (m.centavos / 100).toFixed(2)) : ""}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ marcar como pagado</button></div></form></section>`;
}

function listaDeMarcas(marcas) {
  if (!marcas.length) return `<p class="vacio">no hay pagos marcados.</p>`;
  return marcas.map((x) => {
    const retiro = x.estado === "retirado" ? ""
      : `<form method="post" action="${RUTAS.pagosRetirarSimular}">${oculto("id", x.id)}
<div class="botones"><label>retirar porque <select name="motivo">${Object.entries(MOTIVO).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("")}</select></label>
<button class="otra" type="submit">simular el retiro</button></div></form>`;
    return `<div class="caja" data-marca="${esc(x.id)}" data-estado="${esc(x.estado)}">
<p><b>#${esc(x.id)} ${esc(x.entidad)} ${esc(x.etiqueta)}</b> · pagado el ${esc(x.fecha)} · ${esc(pesos(x.monto_centavos))} · ${esc(x.tipo)}</p>
<p class="meta"><b>${esc(CARA[x.estado])}</b>${x.por ? ` (${esc(x.por)})` : ""} — ${esc(x.glosa)}${x.efecto_glosa ? `<br>${esc(x.efecto_glosa)}` : ""}</p>
${retiro}</div>`;
  }).join("\n");
}

export function paginaPagos(e) {
  const v = e.veredicto;
  // La MISMA cifra y el MISMO nombre que el tablero (recibo 0308): `veredicto.disponible` es «para
  // pagar deudas este mes», y su origen (declarado · calculado) se dice como allá.
  const origen = v.disponible_origen === "declarado" || v.disponible_origen === "calculado" ? ` (${v.disponible_origen})` : "";
  const resumen = `<p class="meta">mes ${esc(v.mes)} · ${esc(nombreDeCifra("pagos-mes"))} ${esc(cifra(v.disponible_centavos))}${esc(origen)} · ya pagado (declarado) ${esc(cifra(v.pagado_centavos))} · queda ${esc(cifra(v.queda_centavos))} · ${esc(veredicto(v))}</p>`;
  const alertas = e.marcas.filter((x) => ["monto-distinto", "no-encontrado", "ambiguo"].includes(x.estado));
  const aviso = alertas.length
    ? `<div class="marca-hueco"><span class="clase">⚠ ${alertas.length} marca(s) no casan con el documento</span> — retíralas y vuelve a marcar el monto real, o revisa la fecha.</div>` : "";
  const deudas = e.por_pagar.map((x) => `<section class="caja" id="${anclaDePago(x.entidad, x.etiqueta)}"><h2>${esc(x.entidad)} · ${esc(x.etiqueta)}</h2>
<p class="meta">${x.entidad === "tarjeta" ? `próximo pago ${esc(x.cuando ?? "sin día de pago")}` : `mes ${esc(x.cuando ?? "")}`}</p>
${formularioDeMarca(x, e.hoy)}</section>`).join("\n");
  const cuerpo = `${resumen}${aviso}
${bloqueSimulacion(e.simulacion)}
<h2>¿qué pagaste?</h2>
${deudas || `<p class="vacio">no hay deudas en el modelo.</p>`}
<h2>los pagos que marcaste</h2>
${listaDeMarcas(e.marcas)}`;
  return pagina({
    titulo: "finco · pagos hechos",
    encabezado: "Ya lo pagué",
    ceja: "Pagos y deuda",
    actual: "tablero", volver: { href: RUTAS.tablero, texto: "Volver al tablero" },
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
