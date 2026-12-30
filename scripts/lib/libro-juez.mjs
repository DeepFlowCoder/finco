// Libro compartido: THE judge. Pure: it reads a snapshot and an act and answers what would be written or why not.
// Every act simulates here first and is saved from this same answer (libro-disco.mjs); no other code decides who may do what.
// Shapes approved on card diseno-libro-compartido. Nothing is deleted: «retirar» is a state.
import { createHash } from "node:crypto";
import { saldos } from "./libro-cuentas.mjs";

export const TIPO_LIBRO = "libro-compartido";
const MAX_PERSONAS_LIBRO = 12;
const PRUEBAS = Object.freeze(["dicho", "con-recibo", "visto-en-banco"]);
const CADENCIAS = Object.freeze(["semanal", "quincenal", "mensual", "anual"]);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ESCRIBEN = Object.freeze(["capitan", "escritura"]);
const centavosValidos = (c) => Number.isSafeInteger(c) && c > 0;
const texto = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const fechaValida = (f) => typeof f === "string" && FECHA.test(f) && !Number.isNaN(Date.parse(`${f}T00:00:00Z`)) && new Date(`${f}T00:00:00Z`).toISOString().startsWith(f);
const no = (motivo) => ({ ok: false, motivo });

/**
 * @typedef {{ persona: string, rol: string }} Actor  the household person and the role the transport verified
 * @typedef {{ tipo: string, listaHogar: string[], personas: any[], gastos: any[], pagos: any[], plantillas: any[] }} Estado
 */

const activa = (e, id) => e.personas.find((p) => p.id === id && !p.retirada_en);
const esAdmin = (a) => a.rol === "capitan";
const puedeEscribir = (a) => ESCRIBEN.includes(a.rol);
/** Author or administrator: the only ones who clarify, correct or withdraw. */
const esAutorOAdmin = (a, fila) => esAdmin(a) || a.persona === fila.autor;

/** The shares an act freezes: each named person with their weight now. Null when someone is not active. */
function partesDe(e, ids) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) return null;
  const partes = [];
  for (const id of ids) { const p = activa(e, id); if (!p) return null; partes.push({ persona_id: id, peso: p.peso }); }
  return partes;
}

function camposDeGasto(e, a) {
  if (!fechaValida(a.fecha) || !texto(a.concepto, 120) || !texto(a.categoria, 60)) return no("campos-invalidos");
  if (!centavosValidos(a.centavos)) return no("monto-invalido");
  if (!activa(e, a.pagador_id)) return no("pagador-invalido");
  const partes = partesDe(e, a.reparto);
  if (!partes) return no("reparto-invalido");
  if (!PRUEBAS.includes(a.prueba)) return no("prueba-invalida");
  if (a.recibo ? a.prueba !== "con-recibo" || !/^[0-9a-f]{64}$/.test(a.recibo.sha256 ?? "") || !texto(a.recibo.ruta, 200) : false) return no("recibo-invalido");
  return { ok: true, partes };
}

const filaGasto = (a, partes, ya = {}) => ({ fecha: a.fecha, concepto: a.concepto.trim(), centavos: a.centavos, categoria: a.categoria.trim(),
  pagador_id: a.pagador_id, prueba: a.prueba, recibo_ruta: a.recibo?.ruta ?? null, recibo_sha256: a.recibo?.sha256 ?? null, ...ya, partes });

const cambioDeEstado = (tabla, id, de, a) => ({ tabla, id, de, a });

/**
 * @param {Estado} e @param {Actor} actor @param {any} acto
 * @returns {{ok:true, escrituras:any[], historial:{acto:string, objeto:string, objeto_id:number|null, detalle:any}, token:string} | {ok:false, motivo:string}}
 */
export function juzgar(e, actor, acto) {
  const r = decidir(e, actor, acto ?? {});
  if (!r.ok) return r;
  return { ...r, token: createHash("sha256").update(JSON.stringify({ acto: acto.acto, escrituras: r.escrituras, historial: r.historial })).digest("hex") };
}

function decidir(e, actor, a) {
  if (e.tipo !== TIPO_LIBRO) return no("hogar-sin-libro");
  if (!puedeEscribir(actor)) return no("rol-sin-permiso");
  const con = (escrituras, objeto, objeto_id, detalle = {}) => ({ ok: true, escrituras, historial: { acto: a.acto, objeto, objeto_id, detalle } });
  const gasto = () => e.gastos.find((g) => g.id === a.id);
  const pago = () => e.pagos.find((p) => p.id === a.id);
  const plantilla = () => e.plantillas.find((p) => p.id === a.id);
  switch (a.acto) {
    case "persona-anadir": {
      if (!esAdmin(actor)) return no("solo-administra");
      if (!texto(a.nombre, 80)) return no("campos-invalidos");
      const peso = a.peso ?? 1;
      if (!Number.isSafeInteger(peso) || peso < 1) return no("peso-invalido");
      if (e.personas.filter((p) => !p.retirada_en).length >= MAX_PERSONAS_LIBRO) return no("demasiadas-personas");
      const v = vinculoValido(e, a.persona_hogar ?? null, null);
      if (v) return no(v);
      return con([{ tabla: "lc_persona", insertar: { nombre: a.nombre.trim(), peso, persona_hogar: a.persona_hogar ?? null } }], "persona", null);
    }
    case "persona-cambiar": {
      if (!esAdmin(actor)) return no("solo-administra");
      const p = activa(e, a.id);
      if (!p) return no("persona-desconocida");
      const cambios = {};
      if (a.nombre !== undefined) { if (!texto(a.nombre, 80)) return no("campos-invalidos"); cambios.nombre = a.nombre.trim(); }
      if (a.peso !== undefined) { if (!Number.isSafeInteger(a.peso) || a.peso < 1) return no("peso-invalido"); cambios.peso = a.peso; }
      if (a.persona_hogar !== undefined) { const v = vinculoValido(e, a.persona_hogar, a.id); if (v) return no(v); cambios.persona_hogar = a.persona_hogar; }
      if (!Object.keys(cambios).length) return no("sin-cambios");
      return con([{ tabla: "lc_persona", id: a.id, cambios }], "persona", a.id, { cambios });
    }
    case "persona-retirar": {
      if (!esAdmin(actor)) return no("solo-administra");
      if (!activa(e, a.id)) return no("persona-desconocida");
      if (saldos(e).get(a.id) !== 0) return no("saldo-pendiente");
      return con([{ tabla: "lc_persona", id: a.id, retirar: true }], "persona", a.id);
    }
    case "gasto-anotar": {
      const c = camposDeGasto(e, a);
      if (!c.ok) return c;
      return con([{ tabla: "lc_gasto", insertar: filaGasto(a, c.partes, { autor: actor.persona, estado: "anotado" }) }], "gasto", null, { centavos: a.centavos });
    }
    case "gasto-dudar": {
      const g = gasto();
      if (!g) return no("gasto-desconocido");
      if (g.estado !== "anotado") return no("estado-no-permite");
      return con([cambioDeEstado("lc_gasto", g.id, "anotado", "en-duda")], "gasto", g.id, { de: "anotado", a: "en-duda" });
    }
    case "gasto-aclarar": {
      const g = gasto();
      if (!g) return no("gasto-desconocido");
      if (!esAutorOAdmin(actor, g)) return no("solo-autor-o-administra");
      if (g.estado !== "en-duda") return no("estado-no-permite");
      return con([cambioDeEstado("lc_gasto", g.id, "en-duda", "anotado")], "gasto", g.id, { de: "en-duda", a: "anotado" });
    }
    case "gasto-corregir": {
      const g = gasto();
      if (!g) return no("gasto-desconocido");
      if (!esAutorOAdmin(actor, g)) return no("solo-autor-o-administra");
      if (g.estado === "retirado") return no("estado-no-permite");
      const c = camposDeGasto(e, a);
      if (!c.ok) return c;
      // A correction answers the doubt: the corrected expense is noted again.
      return con([{ tabla: "lc_gasto", id: g.id, reemplazar: filaGasto(a, c.partes), estado: "anotado" }], "gasto", g.id, { de: g.estado, centavos: a.centavos });
    }
    case "gasto-retirar": {
      const g = gasto();
      if (!g) return no("gasto-desconocido");
      if (!esAutorOAdmin(actor, g)) return no("solo-autor-o-administra");
      if (g.estado === "retirado") return no("estado-no-permite");
      return con([cambioDeEstado("lc_gasto", g.id, g.estado, "retirado")], "gasto", g.id, { de: g.estado, a: "retirado" });
    }
    case "pago-anotar": {
      const de = activa(e, a.de_id), para = activa(e, a.a_id);
      if (!de || !para || a.de_id === a.a_id) return no("personas-invalidas");
      if (!centavosValidos(a.centavos)) return no("monto-invalido");
      if (!fechaValida(a.fecha)) return no("campos-invalidos");
      // Only the one who pays says so; the administrator may note it for someone who cannot.
      if (!esAdmin(actor) && de.persona_hogar !== actor.persona) return no("solo-quien-paga");
      return con([{ tabla: "lc_pago", insertar: { de_id: a.de_id, a_id: a.a_id, centavos: a.centavos, fecha: a.fecha, estado: "dicho", autor: actor.persona } }], "pago", null, { centavos: a.centavos });
    }
    case "pago-confirmar":
    case "pago-no-lo-ve": {
      const p = pago();
      if (!p) return no("pago-desconocido");
      const recibe = e.personas.find((x) => x.id === p.a_id);
      // Only the receiver answers; the administrator answers for a receiver nobody can act as, and the history says so.
      const porAdministra = !recibe?.persona_hogar && esAdmin(actor);
      if (recibe?.persona_hogar !== actor.persona && !porAdministra) return no("solo-quien-recibe");
      if (p.estado !== "dicho") return no("estado-no-permite");
      const a2 = a.acto === "pago-confirmar" ? "confirmado" : "no-lo-ve";
      return con([cambioDeEstado("lc_pago", p.id, "dicho", a2)], "pago", p.id, { de: "dicho", a: a2, ...(porAdministra ? { por: "administra" } : {}) });
    }
    case "pago-corregir": {
      const p = pago();
      if (!p) return no("pago-desconocido");
      if (!esAutorOAdmin(actor, p)) return no("solo-autor-o-administra");
      if (!["dicho", "no-lo-ve"].includes(p.estado)) return no("estado-no-permite");
      if (!centavosValidos(a.centavos)) return no("monto-invalido");
      if (!fechaValida(a.fecha)) return no("campos-invalidos");
      return con([{ tabla: "lc_pago", id: p.id, cambios: { centavos: a.centavos, fecha: a.fecha, estado: "dicho" } }], "pago", p.id, { de: p.estado, centavos: a.centavos });
    }
    case "pago-retirar": {
      const p = pago();
      if (!p) return no("pago-desconocido");
      if (!esAutorOAdmin(actor, p)) return no("solo-autor-o-administra");
      if (p.estado === "retirado") return no("estado-no-permite");
      return con([cambioDeEstado("lc_pago", p.id, p.estado, "retirado")], "pago", p.id, { de: p.estado, a: "retirado" });
    }
    case "plantilla-crear": {
      if (!texto(a.concepto, 120) || !texto(a.categoria, 60)) return no("campos-invalidos");
      if (!centavosValidos(a.centavos)) return no("monto-invalido");
      if (!CADENCIAS.includes(a.cadencia)) return no("cadencia-invalida");
      const partes = partesDe(e, a.reparto);
      if (!partes) return no("reparto-invalido");
      return con([{ tabla: "lc_plantilla", insertar: { concepto: a.concepto.trim(), centavos: a.centavos, cadencia: a.cadencia, categoria: a.categoria.trim(), autor: actor.persona, estado: "activa", partes } }], "plantilla", null);
    }
    case "plantilla-pausar":
    case "plantilla-reanudar":
    case "plantilla-retirar": {
      const p = plantilla();
      if (!p) return no("plantilla-desconocida");
      if (!esAutorOAdmin(actor, p)) return no("solo-autor-o-administra");
      const [de, a2] = { "plantilla-pausar": ["activa", "en-pausa"], "plantilla-reanudar": ["en-pausa", "activa"], "plantilla-retirar": [p.estado, "retirada"] }[a.acto];
      if (p.estado !== de || p.estado === "retirada") return no("estado-no-permite");
      return con([cambioDeEstado("lc_plantilla", p.id, de, a2)], "plantilla", p.id, { de, a: a2 });
    }
    default: return no("acto-desconocido");
  }
}

/** A link names someone in the household's list and nobody else active in the book. Returns a reason or null. */
function vinculoValido(e, persona_hogar, propia) {
  if (persona_hogar === null) return null;
  if (!e.listaHogar.includes(persona_hogar)) return "vinculo-fuera-de-la-lista";
  return e.personas.some((p) => !p.retirada_en && p.id !== propia && p.persona_hogar === persona_hogar) ? "vinculo-repetido" : null;
}
