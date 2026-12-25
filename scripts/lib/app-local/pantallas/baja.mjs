// app-local/pantallas/baja — DAR DE BAJA desde la ficha (Altas PR 5, recibo 0314). Vista PURA.
//
// Es el estado «Dar de baja» de la dirección A «La ficha» que el capitán eligió (2026-10-08, informe
// `finanzas-ux-diseno-altas`, estado s11 del prototipo): la MISMA mesa que la ficha.
//
//   · A LA IZQUIERDA, LA COSA Y SUS BAJAS: el resumen de la ficha y «¿Ya no la tienes?» abierto, con las
//     bajas que tiene (`seccionDeBaja`, la misma de la ficha). Lo que no existe se dice, no se dibuja.
//   · A LA DERECHA, «ANTES DE GUARDAR»: cuántas cuentan, la deuda, «libre de deudas», lo que el tablero
//     pide y el lugar en el orden de pago, antes → después. El botón de guardar sólo existe tras simular
//     y lleva su TOKEN.
//   · QUITAR BORRA FILAS: el aviso ⚠ dice qué se borra (marcas de papel, datos del archivo de
//     sesiones) y qué se queda (la historia de deuda); su botón ES el segundo «sí» (`segundo_si=1`),
//     como el robo de categorizar.
//
// Nada se calcula ni se juzga acá: qué baja existe, qué se niega y qué diría el tablero vienen en el
// estado (`acciones/baja.mjs`). Los nombres de cada cosa y dato salen de `nombres-del-hogar`.

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, oculto, bloqueHueco } from "./marco.mjs";
import { CSS_REGISTRO, cabeceraDeRegistro, deQuien, botonDeFicha, resumenDe } from "./registro.mjs";
import { CSS_FICHA, seccionDeBaja, renglon, deuda, libre, lugar } from "./ficha.mjs";
import { avisoDeCopias } from "../../copias-que-caducan.mjs";
import { nombreDeEntidad, nombreDeCampo } from "../../nombres-del-hogar.mjs";

/** Lo que dice cada baja: el título simulado, el botón de guardar y el de no guardar. */
const DICHO = Object.freeze({
  retirar: { sim: (x) => `Retirarías ${x}`, boton: (x) => `Retirar ${x}`, no: "No retirar" },
  reactivar: { sim: (x) => `Reactivarías ${x}`, boton: (x) => `Reactivar ${x}`, no: "No reactivar" },
  quitar: { sim: (x) => `Quitarías ${x} de tu registro`, boton: (x) => `Sí, quitar ${x} y borrar sus filas`, no: "No quitar" },
});
const QUE_PASA = Object.freeze({
  retirar: "No se borra nada: deja de aparecer en el tablero y en lo que te pide. Su historia se queda, y se reactiva desde «Retiradas» en Tu registro.",
  reactivar: "Vuelve a contar en tu tablero con los datos y los papeles que tenía.",
});

/** Lo que quitar borra y lo que deja, en palabras (conteos y nombres de dato; ni un valor). */
function loQueBorra(e, s) {
  const b = s.borra;
  const marcas = b.marcas.map((c) => nombreDeCampo(e.entidad, c.replace(/_/g, "-")));
  const filas = [
    `<li>Sus marcas de papel: ${marcas.length ? esc(marcas.join(", ")) : "ninguna"}.</li>`,
    `<li>Lo que el archivo de sesiones sabe de ella: ${b.slots} ${b.slots === 1 ? "dato" : "datos"} de ${b.sesiones} ${b.sesiones === 1 ? "sesión" : "sesiones"} dejan de leerse (no se reescriben: la baja es una sesión nueva).</li>`,
    b.retiradas ? `<li>Su baja de «retirar».</li>` : "",
    b.snapshots ? `<li>Se quedan ${b.snapshots} ${b.snapshots === 1 ? "foto" : "fotos"} de tu historia de deuda que la nombran.</li>` : "",
  ].filter(Boolean).join("");
  const g = s.huecos.find((h) => h.clase === "quitar-borra")?.glosa ?? "";
  const glosa = g ? `${g[0].toUpperCase()}${g.slice(1)}.` : "";
  return `<div class="reg-pierde" role="note" data-hueco="quitar-borra"><p class="reg-pierde-t">⚠ Esto borra filas</p><p>${esc(glosa)}</p><ul>${filas}</ul><p data-copias>${esc(avisoDeCopias())}</p></div>`;
}

function enTuTablero(e, s) {
  const a = s.antes;
  const d = s.despues;
  const filas = [renglon(`${nombreDeEntidad(e.entidad, { plural: true })} que cuentan`, "", String(s.cuentan.antes), String(s.cuentan.despues)),
    renglon("Deuda total hoy", "", deuda(a.deuda_total), deuda(d.deuda_total)),
    renglon("Libre de deudas", "", libre(a.libre_en), libre(d.libre_en)),
    renglon("Datos que el tablero te pide", "", String(a.pide.n), String(d.pide.n))];
  const la = lugar(a.orden, s.etiqueta);
  const ld = lugar(d.orden, s.etiqueta);
  if (la || ld) filas.push(renglon("Lugar en el orden de pago", "", la ?? "— fuera del orden", ld ?? "— fuera del orden"));
  return `<p class="reg-ceja">En tu tablero</p><ul class="reg-cambios">${filas.join("")}</ul>`;
}

function panelSimulado(e, s) {
  const dicho = DICHO[s.baja];
  const guardar = s.baja === "quitar"
    ? `<button type="submit" name="segundo_si" value="1">${esc(dicho.boton(s.etiqueta))}</button>`
    : `<button type="submit">${esc(dicho.boton(s.etiqueta))}</button>`;
  const no = s.baja === "reactivar" ? `<a class="reg-volver" href="${RUTAS.registro}">${esc(dicho.no)}</a>`
    : botonDeFicha({ entidad: e.entidad, modo: "editar", etiqueta: s.etiqueta, texto: dicho.no, clase: "reg-enlace" });
  return `<section class="reg-panel reg-efecto is-filled" aria-labelledby="reg-ef-t"><div class="reg-cab"><h2 id="reg-ef-t">Antes de guardar</h2><span class="reg-tag calc">simulado</span></div>
<p class="reg-sim-t">${esc(dicho.sim(s.etiqueta))}</p>
${s.baja === "quitar" ? loQueBorra(e, s) : `<p class="reg-glosa">${esc(QUE_PASA[s.baja])}</p>`}
${enTuTablero(e, s)}
<form method="post" action="${RUTAS.registroBajaGuardar}">${oculto("entidad", e.entidad)}${oculto("etiqueta", s.etiqueta)}${oculto("accion", s.baja)}${oculto("token", s.token)}${guardar}</form>
${no}
<p class="reg-glosa">El botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p>
</section>`;
}

function panelRechazo(s) {
  const clase = s.huecos[0]?.clase ?? "baja-rechazada";
  return `<section class="reg-panel reg-efecto" aria-labelledby="reg-ef-t"><h2 id="reg-ef-t">Antes de guardar</h2>
<div class="reg-malo" role="alert" data-hueco="${esc(clase)}"><p class="reg-malo-t">✗ No se hizo nada</p>
<ul>${s.errores.map((x) => `<li data-error="${esc(x.cat)}">${esc(x.glosa)}</li>`).join("")}</ul></div>
${clase === "baja-rechazada" ? "" : s.huecos.map(bloqueHueco).join("")}
</section>`;
}

const VACIO = `<section class="reg-panel reg-efecto" aria-labelledby="reg-ef-t"><h2 id="reg-ef-t">Antes de guardar</h2>
<div class="vacio"><b>Nada se guarda todavía.</b> Elige por qué y toca <b>Simular la baja</b>: aquí verás qué cambia en tu tablero y el botón para guardar.</div>
</section>`;

/** El acuse de una baja hecha, en «tú» (lo arma el despacho con el plan). */
export function textoDeBaja(plan) {
  if (plan.baja === "retirar") return `✓ Retiraste ${plan.etiqueta}: ya no cuenta en tu tablero. Su historia se queda; se reactiva desde «Retiradas».`;
  if (plan.baja === "reactivar") return `✓ Reactivaste ${plan.etiqueta}: vuelve a contar en tu tablero.`;
  return `✓ Quitaste ${plan.etiqueta} de tu registro.`;
}

export function paginaBaja(e) {
  const o = e.opciones;
  const ceja = [nombreDeEntidad(e.entidad), o?.retirada ? "retirada" : e.entidad === "cuenta" ? null : deQuien(e.campos?.find((c) => c.bandera === "titular")?.valor ?? null)].filter(Boolean).join(" · ");
  const cabecera = cabeceraDeRegistro({ ceja, titulo: e.etiqueta, volver: "← Tu registro", href: RUTAS.registro });
  const s = e.simulacion;
  const efecto = !s ? VACIO : s.ok ? panelSimulado(e, s) : panelRechazo(s);
  const resumen = e.campos ? `<p class="reg-glosa">${esc(resumenDe(e.entidad, e.campos))}</p>` : "";
  const cuerpo = `<div class="registro">
<div class="reg-mesa${s ? " con-sim" : ""}">
<section class="reg-panel" aria-label="Dar de baja">${resumen}
${seccionDeBaja({ entidad: e.entidad, etiqueta: e.etiqueta, opciones: o, accion: e.accion ?? null, abierta: true })}
</section>
${efecto}
</div>
</div>`;
  return pagina({
    actual: "baja",
    titulo: `finco · ${e.etiqueta}`, encabezado: e.etiqueta, cabecera, css: `${CSS_REGISTRO}\n${CSS_FICHA}`,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
