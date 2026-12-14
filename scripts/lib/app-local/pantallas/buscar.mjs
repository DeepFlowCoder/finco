// app-local/pantallas/buscar — «Búscalo en tu estado de <mes>» (D4 del capitán 2026-12-01, recibo 0427,
// `SPEC-onboarding§buscar-en-estado`). Vista PURA.
//
//   · Los RENGLONES del estado ya cargado (los de `señalar --listar`): eliges dónde dice el pago mínimo,
//     una vez; el lector aprende dónde lo imprime tu banco y los meses siguientes se llenan solos.
//   · Revisar antes de guardar: lo que se leería, lo que se aprende y con qué papel queda.
//   · «Lo veo en la app de mi banco» está SIEMPRE a la vista: es el respaldo de D4 para el banco donde
//     ningún renglón sirve, y abre la ficha en ese dato (fuente `portal`, recibo 0408).
//
// Nada se calcula ni se juzga acá: los renglones, el ancla y el token los da el acto (`buscar-en-estado`).

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, oculto } from "./marco.mjs";
import { CSS_REGISTRO, cabeceraDeRegistro, botonDeFicha, hrefDePuesta, ocultosDeVuelta } from "./registro.mjs";
import { mesCorto, nombreDeCampo } from "../../nombres-del-hogar.mjs";

const CSS_BUSCAR = `
.bus-lead{font-family:var(--t-display);font-size:24px;font-weight:700;line-height:1.25;margin:0}
.marcar.bus-op{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--linea);border-radius:12px;min-height:44px;cursor:pointer;white-space:normal;min-width:0}
.bus-op>span{min-width:0}
.bus-op input{margin-top:4px}
.bus-op b{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;font-size:var(--t-lg);overflow-wrap:anywhere}
.bus-op .bus-ctx{display:block;font-size:13px;color:var(--suave);line-height:1.4;overflow-wrap:anywhere}
.bus-lista{display:flex;flex-direction:column;gap:8px;margin:0}
.bus-respaldo{border-top:1px solid var(--linea);padding-top:12px}
`;

// El nombre del dato por su BANDERA (`pago-minimo` → «Pago mínimo»), de `nombres-del-hogar`.
const nombre = (campo) => nombreDeCampo("tarjeta", String(campo).replace(/_/g, "-"));
const dato = (e) => nombre(e.campo).toLowerCase();
const delMes = (e) => (e.mes ? ` de ${mesCorto(e.mes)}` : "");
const identidad = (e) => `${oculto("entidad", e.entidad)}${oculto("etiqueta", e.etiqueta)}${oculto("campo", e.campo)}${ocultosDeVuelta(e.de ? { de: e.de } : null)}`;

/** El respaldo de D4: la app del banco, en la ficha, en ese dato. */
function respaldo(e, { primero = false } = {}) {
  return `<div class="bus-respaldo"><p class="reg-glosa">¿Tu banco no lo imprime en un renglón que sirva, o no lo encuentras? Anótalo desde la app de tu banco.</p>
${botonDeFicha({ entidad: e.entidad, modo: "editar", etiqueta: e.etiqueta, campo: e.campo, texto: "Lo veo en la app de mi banco", clase: primero ? "pap-primero" : "reg-sec reg-chico", vuelta: { de: e.de ?? null, pendiente: null } })}</div>`;
}

function pasoRenglones(e) {
  const r = e.renglones;
  const dudosos = r.lista.some((x) => x.dudoso);
  const ops = r.lista.map((x) => `<label class="marcar bus-op"><input type="radio" name="indice" value="${Number(x.indice)}" required><span><b>${esc(x.valor)}</b>${x.dudoso ? " ⚠" : ""}<span class="bus-ctx">${esc(x.contexto || "(renglón sin texto)")}</span></span></label>${oculto(`visto.${x.indice}`, x.valor)}`).join("\n");
  return `<section class="reg-panel"><p class="bus-lead">Búscalo en tu estado${esc(delMes(e))}</p>
<p>Elige el renglón donde tu estado dice el ${esc(dato(e))}. Lo señalas una vez: el lector aprende dónde lo imprime tu banco y los meses siguientes se llenan solos al cargar su estado.</p>
<p class="reg-glosa">${esc(r.nombre_archivo)} · ya cargado</p>
${r.ocr ? `<p class="reg-glosa">Este estado es una imagen: lo de abajo es una lectura hecha por una máquina. Los marcados ⚠ se leyeron con poca confianza.</p>` : ""}
<form method="post" action="${RUTAS.registroBuscarSimular}">${identidad(e)}${oculto("huella", r.huella)}${oculto("ocr", r.ocr ? "1" : "")}${oculto("dudoso", dudosos ? "1" : "")}
<div class="bus-lista">${ops}</div>
${dudosos ? `<label class="marcar bus-op"><input type="checkbox" name="acepto-dudoso" value="1"><span>Miré mi estado y el valor marcado ⚠ coincide con lo impreso</span></label>` : ""}
<div class="reg-acciones"><button class="pap-primero" type="submit">Revisar antes de guardar</button></div></form>
${respaldo(e)}</section>`;
}

function pasoSinRenglones(e) {
  return `<section class="reg-panel"><p class="bus-lead">No encontré dónde buscarlo${esc(delMes(e))}</p>
<p>Tu estado no trae un renglón con el ${esc(dato(e))} que se pueda señalar. No se escribió nada.</p>
${respaldo(e, { primero: true })}</section>`;
}

function pasoSimulacion(e) {
  const s = e.simulacion;
  return `<section class="reg-panel"><p class="bus-lead">Revisa antes de guardar</p>
<p>Se lee de tu estado${esc(delMes(e))} el renglón que elegiste${s.valor ? ` (<b>${esc(s.valor)}</b>)` : ""} y se guarda como el ${esc(dato(e))} de ${esc(e.etiqueta)}, con papel: tu estado de cuenta, fechado con ese estado.</p>
<p>El lector aprende dónde imprime tu banco el ${esc(dato(e))}: los meses siguientes se llenan solos al cargar su estado.</p>
<form method="post" action="${RUTAS.registroBuscarGuardar}">${identidad(e)}${oculto("indice", String(s.indice))}${oculto("huella", s.huella)}${oculto("ocr", s.ocr ? "1" : "")}${oculto("dudoso", s.dudoso ? "1" : "")}${s.acepto ? oculto("acepto-dudoso", "1") : ""}${oculto("token", s.token)}
<div class="reg-acciones"><button class="pap-primero" type="submit">Guardar</button></div></form>
<form method="post" action="${RUTAS.registroBuscar}">${identidad(e)}<div class="reg-acciones"><button class="reg-sec reg-chico" type="submit">Elegir otro renglón</button></div></form>
${respaldo(e)}</section>`;
}

export function paginaBuscar(e) {
  const cabecera = cabeceraDeRegistro({ ceja: "Poner al día · Estados de cuenta", titulo: e.etiqueta, volver: "← Poner al día", href: hrefDePuesta(e.de) });
  const cuerpo = e.paso === "renglones" ? pasoRenglones(e) : e.paso === "simulacion" ? pasoSimulacion(e) : pasoSinRenglones(e);
  return pagina({
    actual: "registro",
    titulo: `finco · búscalo en tu estado · ${e.etiqueta}`, encabezado: e.etiqueta, cabecera,
    css: `${CSS_REGISTRO}\n${CSS_BUSCAR}`, cuerpo: `<div class="registro">${cuerpo}</div>`, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}

/** El acuse al volver a Poner al día, en palabras (sin cifras). */
export function textoDeAcuseBuscar(r) {
  const que = `${nombre(r.campo)} de ${r.etiqueta}`;
  if (!r.ok) return `✗ ${que}: no se guardó (el carril lo rechazó). No se afirma nada escrito.`;
  if (r.sigue_abierto) return `· ${que} se leyó de tu estado de ${mesCorto(r.mes)} y el lector ya sabe dónde lo imprime tu banco, pero sigue pendiente: su papel ya no está vigente. Al cargar tu próximo estado se llena solo.`;
  return `✓ ${que}: leído de tu estado de ${mesCorto(r.mes)}. El lector ya sabe dónde lo imprime tu banco: los meses siguientes se llenan solos al cargar su estado.`;
}
