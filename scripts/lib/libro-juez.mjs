// Libro compartido: THE judge. Pure: it reads a snapshot and an act and answers what would be written or why not.
// Every act simulates here first and is saved from this same answer (libro-disco.mjs); no other code decides who may do what.
// Nothing is deleted: «retirar» is a state.
import { createHash } from "node:crypto";
import { saldos } from "./libro-cuentas.mjs";

export const TIPO_LIBRO = "libro-compartido";
const MAX_PERSONAS_LIBRO = 12;
const MAX_CENTAVOS = 100_000_000_000, MAX_PESO = 1000;
const CADENCIAS = Object.freeze(["semanal", "quincenal", "mensual", "anual"]);
const EXTENSIONES = Object.freeze(["pdf", "jpg", "png"]);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ESCRIBEN = Object.freeze(["capitan", "escritura"]);
const entero = (n, max) => Number.isSafeInteger(n) && n >= 1 && n <= max;
const texto = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const fechaValida = (f) => typeof f === "string" && FECHA.test(f) && new Date(`${f}T00:00:00Z`).toISOString().startsWith(f);
const no = (motivo) => ({ ok: false, motivo });

/**
 * @typedef {{ persona: string, via: string }} Actor  who acts and the channel the transport verified («mac» or another)
 * @typedef {{ tipo: string, listaHogar: {persona:string, login:string, rol:string}[], revision: number, personas: any[], gastos: any[], pagos: any[], plantillas: any[] }} Estado
 */

/**
 * A person's identity is their id in the household's list together with the account that holds it. The list lets an id
 * pass to another account, so authorship and links store this pair: an id handed to someone else is another identity and
 * inherits nothing, and the administrator links the new account again.
 */
const identidadDe = (miembro) => `${miembro.persona}:${miembro.login}`;
/** The book person is linked to an identity that is still in the household's list. */
const vinculada = (e, p) => Boolean(p?.persona_hogar) && e.listaHogar.some((m) => identidadDe(m) === p.persona_hogar);
const activa = (e, id) => e.personas.find((p) => p.id === id && !p.retirada_en);
/** Author or administrator: the only ones who clarify, correct or withdraw. */
const esAutorOAdmin = (a, fila) => a.rol === "capitan" || a.identidad === fila.autor;
const antes = (obj, campos) => Object.fromEntries(campos.map((c) => [c, obj[c] ?? null]));
const CAMPOS_GASTO = ["fecha", "concepto", "centavos", "categoria", "pagador_id", "prueba", "recibo_ruta", "recibo_sha256", "estado"];

/** The shares an act freezes: each named person with their weight now. Null when someone is not active. */
function partesDe(e, ids) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) return null;
  const partes = [];
  for (const id of ids) { const p = activa(e, id); if (!p) return null; partes.push({ persona_id: id, peso: p.peso }); }
  return partes;
}
const todasLasActivas = (e) => e.personas.filter((p) => !p.retirada_en).map((p) => p.id);

/** The receipt an act names is its hash and kind; the path is derived from them and never typed. */
function reciboDe(a) {
  if (a.recibo === undefined || a.recibo === null) return { ok: true, recibo: null };
  const { sha256, ext } = a.recibo;
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256) || !EXTENSIONES.includes(ext)) return no("recibo-invalido");
  return { ok: true, recibo: { sha256, ruta: `libro/recibos/${sha256}.${ext}` } };
}

/** Fields of an expense an act writes, shares included. `previo` is the stored expense when correcting. */
function camposDeGasto(e, a, previo = null) {
  if (!fechaValida(a.fecha) || !texto(a.concepto, 120) || !texto(a.categoria, 60)) return no("campos-invalidos");
  if (!entero(a.centavos, MAX_CENTAVOS)) return no("monto-invalido");
  if (!activa(e, a.pagador_id)) return no("pagador-invalido");
  // «visto-en-banco» is the bridge's mark: no person writes it here.
  if (a.prueba === "visto-en-banco") return no("prueba-reservada");
  if (!["dicho", "con-recibo"].includes(a.prueba)) return no("prueba-invalida");
  const r = reciboDe(a);
  if (!r.ok) return r;
  const recibo = r.recibo ?? (previo && a.prueba === "con-recibo" && previo.recibo_ruta ? { sha256: previo.recibo_sha256, ruta: previo.recibo_ruta } : null);
  if ((a.prueba === "con-recibo") !== (recibo !== null)) return no("recibo-invalido");
  let partes;
  if (a.reparto === undefined) {
    // Omitted: a correction keeps the frozen shares; a new expense goes among everyone in the book.
    partes = previo ? previo.partes.map((p) => ({ ...p })) : partesDe(e, todasLasActivas(e));
  } else {
    partes = partesDe(e, a.reparto);
    // The same people as before keep their frozen weights, so changing a concept never moves what anyone owes.
    if (partes && previo && sameIds(partes, previo.partes)) partes = previo.partes.map((p) => ({ ...p }));
  }
  if (!partes) return no("reparto-invalido");
  return { ok: true, partes, recibo };
}
const sameIds = (a, b) => a.length === b.length && a.every((p) => b.some((q) => q.persona_id === p.persona_id));

const filaGasto = (a, partes, recibo, extra = {}) => ({ fecha: a.fecha, concepto: a.concepto.trim(), centavos: a.centavos, categoria: a.categoria.trim(),
  pagador_id: a.pagador_id, prueba: a.prueba, recibo_ruta: recibo?.ruta ?? null, recibo_sha256: recibo?.sha256 ?? null, ...extra, partes });
const cambioDeEstado = (tabla, id, de, a) => ({ tabla, id, de, a });

/**
 * @param {Estado} e @param {Actor} actor @param {any} acto
 * @returns {{ok:true, escrituras:any[], historial:{acto:string, objeto:string, objeto_id:number|null, detalle:any}, token:string} | {ok:false, motivo:string}}
 */
export function juzgar(e, actor, acto) {
  const miembro = e.listaHogar.find((p) => p.persona === actor?.persona);
  const r = decidir(e, miembro ? { persona: actor.persona, via: actor.via, rol: miembro.rol, identidad: identidadDe(miembro) } : null, acto ?? {});
  if (!r.ok) return r;
  // The token names what is written, who asked and the revision of the book the person saw: a repeat or a stale save fails.
  const token = createHash("sha256").update(JSON.stringify({ actor: identidadDe(miembro), revision: e.revision, acto: acto.acto, escrituras: r.escrituras, historial: r.historial })).digest("hex");
  return { ...r, token };
}

function decidir(e, actor, a) {
  if (e.tipo !== TIPO_LIBRO) return no("hogar-sin-libro");
  if (!actor) return no("sin-acceso");
  if (!ESCRIBEN.includes(actor.rol)) return no("rol-sin-permiso");
  const con = (escrituras, objeto, objeto_id, detalle = {}) => ({ ok: true, escrituras, historial: { acto: a.acto, autor: actor.identidad, objeto, objeto_id, detalle } });
  const gasto = () => e.gastos.find((g) => g.id === a.id);
  const pago = () => e.pagos.find((p) => p.id === a.id);
  const plantilla = () => e.plantillas.find((p) => p.id === a.id);
  if (a.acto?.startsWith("persona-")) {
    if (actor.rol !== "capitan") return no("solo-administra");
    if (actor.via !== "mac") return no("solo-desde-la-mac");
  }
  switch (a.acto) {
    case "persona-anadir": {
      if (!texto(a.nombre, 80)) return no("campos-invalidos");
      const peso = a.peso ?? 1;
      if (!entero(peso, MAX_PESO)) return no("peso-invalido");
      if (e.personas.filter((p) => !p.retirada_en).length >= MAX_PERSONAS_LIBRO) return no("demasiadas-personas");
      const v = vinculoValido(e, a.persona_hogar ?? null, null);
      if (v) return no(v);
      return con([{ tabla: "lc_persona", insertar: { nombre: a.nombre.trim(), peso, persona_hogar: a.persona_hogar ?? null } }], "persona", null);
    }
    case "persona-cambiar": {
      const p = activa(e, a.id);
      if (!p) return no("persona-desconocida");
      const cambios = {};
      if (a.nombre !== undefined) { if (!texto(a.nombre, 80)) return no("campos-invalidos"); cambios.nombre = a.nombre.trim(); }
      if (a.peso !== undefined) { if (!entero(a.peso, MAX_PESO)) return no("peso-invalido"); cambios.peso = a.peso; }
      if (a.persona_hogar !== undefined) { const v = vinculoValido(e, a.persona_hogar, a.id); if (v) return no(v); cambios.persona_hogar = a.persona_hogar; }
      if (!Object.keys(cambios).length) return no("sin-cambios");
      return con([{ tabla: "lc_persona", id: a.id, cambios }], "persona", a.id, { antes: antes(p, Object.keys(cambios)), despues: cambios });
    }
    case "persona-retirar": {
      const p = activa(e, a.id);
      if (!p) return no("persona-desconocida");
      if (saldos(e).get(a.id) !== 0) return no("saldo-pendiente");
      // The link is freed so its household person can be added again; the history keeps who it was.
      return con([{ tabla: "lc_persona", id: a.id, retirar: true }], "persona", a.id, { antes: antes(p, ["nombre", "peso", "persona_hogar"]) });
    }
    case "gasto-anotar": {
      const c = camposDeGasto(e, a);
      if (!c.ok) return c;
      return con([{ tabla: "lc_gasto", insertar: filaGasto(a, c.partes, c.recibo, { autor: actor.identidad, estado: "anotado" }) }], "gasto", null, { centavos: a.centavos });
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
      const c = camposDeGasto(e, a, g);
      if (!c.ok) return c;
      // A correction answers the doubt: the corrected expense is noted again. The history keeps the version it replaced.
      const nueva = filaGasto(a, c.partes, c.recibo);
      return con([{ tabla: "lc_gasto", id: g.id, reemplazar: nueva, estado: "anotado" }], "gasto", g.id,
        { antes: { ...antes(g, CAMPOS_GASTO), partes: g.partes }, despues: { ...antes({ ...nueva, estado: "anotado" }, CAMPOS_GASTO), partes: c.partes } });
    }
    case "gasto-retirar": {
      const g = gasto();
      if (!g) return no("gasto-desconocido");
      if (!esAutorOAdmin(actor, g)) return no("solo-autor-o-administra");
      if (g.estado === "retirado") return no("estado-no-permite");
      return con([cambioDeEstado("lc_gasto", g.id, g.estado, "retirado")], "gasto", g.id, { de: g.estado, a: "retirado" });
    }
    case "pago-anotar":
    case "pago-recibido": {
      const de = e.personas.find((p) => p.id === a.de_id), para = e.personas.find((p) => p.id === a.a_id);
      if (!de || !para || a.de_id === a.a_id) return no("personas-invalidas");
      if (!entero(a.centavos, MAX_CENTAVOS)) return no("monto-invalido");
      if (!fechaValida(a.fecha)) return no("campos-invalidos");
      // Someone taken out of the book can still be paid off, never charged anew: only a payment that brings their balance toward zero.
      const s = saldos(e);
      if (!puedeLiquidar(de, a.centavos, true, s) || !puedeLiquidar(para, a.centavos, false, s)) return no("personas-invalidas");
      if (a.acto === "pago-anotar") {
        // «Ya le pagué»: only the one who pays says so; the administrator may note it for someone who cannot.
        if (actor.rol !== "capitan" && de.persona_hogar !== actor.identidad) return no("solo-quien-paga");
        return con([{ tabla: "lc_pago", insertar: { de_id: a.de_id, a_id: a.a_id, centavos: a.centavos, fecha: a.fecha, estado: "dicho", autor: actor.identidad } }], "pago", null, { centavos: a.centavos });
      }
      // «Ya me pagó»: the receiver says it, and it is born confirmed, so it counts once.
      if (para.persona_hogar !== actor.identidad) return no("solo-quien-recibe");
      return con([{ tabla: "lc_pago", insertar: { de_id: a.de_id, a_id: a.a_id, centavos: a.centavos, fecha: a.fecha, estado: "confirmado", autor: actor.identidad } }], "pago", null, { centavos: a.centavos });
    }
    case "pago-confirmar":
    case "pago-no-lo-ve": {
      const p = pago();
      if (!p) return no("pago-desconocido");
      const recibe = e.personas.find((x) => x.id === p.a_id);
      // The receiver answers. For a receiver nobody can act as, the administrator may confirm (never say no lo ve); the history says so.
      const porAdministra = a.acto === "pago-confirmar" && !vinculada(e, recibe) && actor.rol === "capitan";
      if (!(vinculada(e, recibe) && recibe.persona_hogar === actor.identidad) && !porAdministra) return no("solo-quien-recibe");
      if (p.estado !== "dicho") return no("estado-no-permite");
      const a2 = a.acto === "pago-confirmar" ? "confirmado" : "no-lo-ve";
      return con([cambioDeEstado("lc_pago", p.id, "dicho", a2)], "pago", p.id, { de: "dicho", a: a2, ...(porAdministra ? { por: "administra" } : {}) });
    }
    case "pago-dudar": {
      // Anyone who writes may doubt a payment; it stops counting until its author or the administrator clarifies it.
      const p = pago();
      if (!p) return no("pago-desconocido");
      if (!["dicho", "confirmado"].includes(p.estado)) return no("estado-no-permite");
      return con([cambioDeEstado("lc_pago", p.id, p.estado, "en-duda")], "pago", p.id, { de: p.estado, a: "en-duda" });
    }
    case "pago-aclarar": {
      // It comes back as «dicho»: the receiver confirms it again.
      const p = pago();
      if (!p) return no("pago-desconocido");
      if (!esAutorOAdmin(actor, p)) return no("solo-autor-o-administra");
      if (p.estado !== "en-duda") return no("estado-no-permite");
      return con([cambioDeEstado("lc_pago", p.id, "en-duda", "dicho")], "pago", p.id, { de: "en-duda", a: "dicho" });
    }
    case "pago-corregir": {
      const p = pago();
      if (!p) return no("pago-desconocido");
      if (!esAutorOAdmin(actor, p)) return no("solo-autor-o-administra");
      if (!["dicho", "no-lo-ve"].includes(p.estado)) return no("estado-no-permite");
      if (!entero(a.centavos, MAX_CENTAVOS)) return no("monto-invalido");
      if (!fechaValida(a.fecha)) return no("campos-invalidos");
      const despues = { centavos: a.centavos, fecha: a.fecha, estado: "dicho" };
      return con([{ tabla: "lc_pago", id: p.id, cambios: despues }], "pago", p.id, { antes: antes(p, ["centavos", "fecha", "estado"]), despues });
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
      if (!entero(a.centavos, MAX_CENTAVOS)) return no("monto-invalido");
      if (!CADENCIAS.includes(a.cadencia)) return no("cadencia-invalida");
      const partes = partesDe(e, a.reparto === undefined ? todasLasActivas(e) : a.reparto);
      if (!partes) return no("reparto-invalido");
      return con([{ tabla: "lc_plantilla", insertar: { concepto: a.concepto.trim(), centavos: a.centavos, cadencia: a.cadencia, categoria: a.categoria.trim(), autor: actor.identidad, estado: "activa", partes } }], "plantilla", null);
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

/** Whether `p` may still be a party to a payment; a retired person only when it brings their balance toward zero. */
function puedeLiquidar(p, centavos, paga, saldo) {
  if (!p.retirada_en) return true;
  const b = saldo.get(p.id) ?? 0;
  return paga ? b < 0 && centavos <= -b : b > 0 && centavos <= b;
}

/** A link names an identity in the household's list, and nobody else in the book (retired people have none). Returns a reason or null. */
function vinculoValido(e, persona_hogar, propia) {
  if (persona_hogar === null) return null;
  if (!e.listaHogar.some((m) => identidadDe(m) === persona_hogar)) return "vinculo-fuera-de-la-lista";
  return e.personas.some((p) => p.id !== propia && p.persona_hogar === persona_hogar) ? "vinculo-repetido" : null;
}
