// The shared book's door for the bridge (FC-Entry 152). The administrator's own household, a second installation on the
// same Mac, runs `node scripts/puente.mjs <acto>` inside THIS installation, with this installation's code, and gives the
// act on stdin (puente-cliente.mjs); it never opens this household's files. The door answers ONE line of JSON, and only to
// a pipe: written to a file or a screen it would leave names and amounts behind, so it refuses with nothing on stdout.
//
// It acts as this household's administrator through the judge's two bridge acts (libro-juez.mjs) and nothing else, once the
// account the other side names is this household's administrator and has a person in the book. What it sends back is closed
// in puente-contrato.mjs: the book's people (never the common fund), the administrator's position with each, the state and
// share of what the bridge noted, and the payments a sibling said to make them. Never an expense of the others.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BanderaDesconocida, parseArgs } from "./cli-args.mjs";
import { ID_ADMINISTRADOR } from "./personas-hogar.mjs";
import { contextoDelHogar, leerLibro, simular, aplicar } from "./libro-disco.mjs";
import { saldos, pagosMinimos, cuotasDe, esFondo, fondoDe } from "./libro-cuentas.mjs";
import { ACTOS_DEL_PUENTE, VERSION_PUENTE, entradaInvalida, motivoDeSalida } from "./puente-contrato.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BANDERAS = new Set();
const error = (motivo) => Object.assign(new Error(motivo), { motivo });
/** A balance crosses as a plain number of cents; one past what a Number holds exactly is refused, never rounded. */
const numero = (c) => {
  if (c < -BigInt(Number.MAX_SAFE_INTEGER) || c > BigInt(Number.MAX_SAFE_INTEGER)) throw error("monto-fuera-de-rango");
  return Number(c);
};

/** The administrator's person in the book, when `cuenta` is this household's administrator and is linked to one. */
function personaDelAdministrador(estado, cuenta) {
  const admin = estado.listaHogar.find((m) => m.persona === ID_ADMINISTRADOR);
  if (!admin || admin.login !== cuenta) return { ok: false, motivo: "cuenta-ajena" };
  const yo = estado.personas.find((p) => p.persona_hogar === `${admin.persona}:${admin.login}` && !p.retirada_en);
  return yo ? { ok: true, yo } : { ok: false, motivo: "sin-persona-en-el-libro" };
}

/**
 * What the act «estado» sends back, from one reading of the book. A position is what that person owes the administrator in
 * «Para quedar a mano» (negative: what the administrator owes them); a step whose other end is the common fund is left out,
 * so what the fund holds or lacks shows only in this household. PURE.
 */
function vistaDelPuente(estado, yo) {
  const fondo = fondoDe(estado);
  const gente = estado.personas.filter((p) => !p.retirada_en && !esFondo(p) && p.id !== yo.id);
  const posicion = new Map(gente.map((p) => [p.id, 0n]));
  for (const x of pagosMinimos(saldos(estado), fondo?.id ?? null)) {
    if (x.a === yo.id && posicion.has(x.de)) posicion.set(x.de, posicion.get(x.de) + x.centavos);
    if (x.de === yo.id && posicion.has(x.a)) posicion.set(x.a, posicion.get(x.a) - x.centavos);
  }
  const envios = (estado.envios ?? []).map((x) => ({ envio: x.envio, acto: x.acto === "puente-gasto" ? "gasto" : "pago", id: x.objeto_id }));
  const delPuente = new Set(envios.filter((x) => x.acto === "gasto").map((x) => x.id));
  return {
    libro: estado.libroId,
    yo: yo.id,
    personas: gente.map((p) => ({ id: p.id, nombre: p.nombre })),
    posiciones: gente.map((p) => ({ persona: p.id, centavos: numero(posicion.get(p.id)) })),
    envios,
    gastos: estado.gastos.filter((g) => delPuente.has(g.id))
      .map((g) => ({ id: g.id, estado: g.estado, centavos: g.centavos, parte: numero(cuotasDe(g).get(yo.id) ?? 0n) })),
    pagos: estado.pagos.filter((p) => p.a_id === yo.id && p.estado === "dicho" && posicion.has(p.de_id))
      .map((p) => ({ id: p.id, de: p.de_id, centavos: p.centavos, fecha: p.fecha })),
  };
}

/**
 * @param {string[]} argv
 * @param {{ esTubo: () => boolean, entrada: () => Buffer|null, salida: (linea: string) => void, err: (t: string) => void, raiz?: string, ahora?: string }} io
 *   `entrada` is stdin, or null when it passes MAX_ENTRADA_BYTES; `raiz` exists only for a test. Returns the exit code:
 *   0 answered, 1 refused (its code on the pipe), 2 usage, 3 stdout is not a pipe (nothing written to it).
 */
export function ejecutarPuente(argv, io) {
  if (!io.esTubo()) { io.err("puente: RECHAZADO — [sin-tubo]"); return 3; }
  const responder = (r, codigo) => { io.salida(JSON.stringify({ ok: r.ok, version: VERSION_PUENTE, ...r })); return codigo; };
  const rechazar = (motivo, codigo = 1) => responder({ ok: false, motivo: motivoDeSalida(motivo) }, codigo);
  let args;
  try { args = parseArgs(argv, new Set(), BANDERAS); } catch (e) {
    if (!(e instanceof BanderaDesconocida)) throw e;
    io.err(`puente: ${e.message}`);
    return rechazar("uso", 2);
  }
  const [acto, ...resto] = args._;
  if (!ACTOS_DEL_PUENTE.includes(acto) || resto.length) return rechazar("uso", 2);
  const bytes = io.entrada();
  if (bytes === null) return rechazar("entrada-demasiado-grande");
  let entrada;
  try { entrada = JSON.parse(bytes.toString("utf8")); } catch { return rechazar("entrada-no-es-json"); }
  const mal = entradaInvalida(acto, entrada);
  if (mal) return rechazar(mal);
  const actor = { persona: ID_ADMINISTRADOR, via: "puente" };
  try {
    const ctx = contextoDelHogar(io.raiz ?? RAIZ);
    const leido = leerLibro(ctx, actor);
    const quien = personaDelAdministrador(leido, entrada.cuenta);
    if (!quien.ok) return rechazar(quien.motivo);
    if (acto === "estado") return responder({ ok: true, ...vistaDelPuente(leido, quien.yo) }, 0);
    const { version: _v, cuenta: _c, ...campos } = entrada;
    const pedido = { ...campos, acto: acto === "gasto" ? "puente-gasto" : "puente-pago" };
    const s = simular(ctx, actor, pedido);
    if (!s.ok && s.motivo !== "envio-repetido") return rechazar(s.motivo);
    if (s.ok) {
      const r = aplicar(ctx, actor, pedido, s.token, io.ahora);
      if (!r.ok) return rechazar(r.motivo);
    }
    // What was saved, read again: the id and the share come from the book, not from the request.
    const estado = leerLibro(ctx, actor);
    const id = (estado.envios ?? []).find((x) => x.envio === entrada.envio)?.objeto_id;
    if (!Number.isSafeInteger(id)) return rechazar("error");
    if (acto === "pago") return responder({ ok: true, id }, 0);
    const g = estado.gastos.find((x) => x.id === id);
    return responder({ ok: true, id, parte: numero(cuotasDe(g).get(quien.yo.id) ?? 0n) }, 0);
  } catch (e) {
    return rechazar(e?.motivo ?? e?.codigo);
  }
}
