// The shared book from the household's own Mac terminal: start a new household's book, read its balances, simulate an act
// and save it with the simulation's token. The act arrives on stdin (arguments end up in process lists and shell history)
// and everything that shows names, concepts or amounts goes to the person's screen only (pantalla.mjs): stdout stays empty and
// stderr carries a category. Every path derives from the one household root, so the ledger, the kind, the list of people and the
// receipts cannot belong to different households.
import { closeSync, openSync } from "node:fs";
import { resolve } from "node:path";
import { BanderaDesconocida, parseArgs } from "./cli-args.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";
import { DESTINO, escribirEnPantalla } from "./pantalla.mjs";
import { ID_ADMINISTRADOR } from "./personas-hogar.mjs";
import { pesos } from "./pesos.mjs";
import { iniciarLibro, leerAcotado, leerLibro, aplicar, simular } from "./libro-disco.mjs";
import { saldos, pagosMinimos } from "./libro-cuentas.mjs";

const BANDERAS = new Set(["raiz", "token", "recibo"]);
const rechazo = (err, motivo, codigo = 1) => { err(`libro: RECHAZADO — [${motivo}]`); return codigo; };
/** An amount in whole cents as pesos (the project's one formatter); past what a Number holds exactly, the cents themselves with their unit. */
const dinero = (c) => (c >= -BigInt(Number.MAX_SAFE_INTEGER) && c <= BigInt(Number.MAX_SAFE_INTEGER) ? pesos(Number(c)) : `${c} centavos`);

/** The paths of one household, resolved twice: a pointer that moved between the two reads is refused, never mixed. */
function rutasDelHogar(raiz) {
  const resolver = () => ({
    rutaLibro: resolve(rutaHogar("data/base_datos/ledger.sqlite", raiz)), dirConfig: resolve(rutaHogar("config", raiz)),
    dirHogar: resolve(rutaHogar("data/hogar", raiz)), dirDatos: resolve(rutaHogar("data", raiz)),
  });
  const ctx = resolver();
  if (JSON.stringify(resolver()) !== JSON.stringify(ctx)) throw Object.assign(new Error("hogar-cambio"), { motivo: "hogar-cambio" });
  return ctx;
}

/**
 * @param {string[]} argv
 * @param {{ stdin: () => string, err: (t:string)=>void, abrir?: () => number, raizPorDefecto?: string }} io
 *   `abrir` opens the screen; only a test passes another (pantalla.mjs). Returns the exit code: 0 done, 1 refused, 2 usage, 3 no screen.
 */
export function ejecutarLibro(argv, io) {
  let args;
  try { args = parseArgs(argv, new Set(), BANDERAS); } catch (e) {
    if (!(e instanceof BanderaDesconocida)) throw e;
    io.err(`libro: ${e.message}`);
    return 2;
  }
  // A flag with no value must never fall back to another household or drop the receipt of the request.
  for (const k of BANDERAS) if (k in args && (typeof args[k] !== "string" || args[k] === "")) { io.err(`libro: la bandera --${k} necesita un valor`); return 2; }
  const [sub] = args._;
  if (!["iniciar", "saldos", "simular", "aplicar"].includes(sub)) { io.err("libro: uso: iniciar | saldos | simular | aplicar"); return 2; }
  const abrir = io.abrir ?? (() => openSync(DESTINO, "w"));
  try { closeSync(abrir()); } catch { return rechazo(io.err, "sin-terminal", 3); }
  const pantalla = (t) => escribirEnPantalla(t, abrir).ok;
  const actor = { persona: ID_ADMINISTRADOR, via: "mac" };
  try {
    const ctx = rutasDelHogar(resolve(args.raiz ?? io.raizPorDefecto ?? process.cwd()));
    if (sub === "iniciar") {
      iniciarLibro(ctx, actor);
      // The book exists by now: only the confirmation is missing, and the refusal says so.
      return pantalla("libro: iniciado") ? 0 : rechazo(io.err, "iniciado-sin-pantalla", 3);
    }
    if (sub === "saldos") {
      const estado = leerLibro(ctx, actor), s = saldos(estado);
      const nombre = new Map(estado.personas.map((p) => [p.id, p.nombre]));
      const lineas = [...estado.personas.map((p) => `${nombre.get(p.id)}${p.retirada_en ? " (retirada)" : ""}: ${dinero(s.get(p.id))}`),
        ...pagosMinimos(s).map((x) => `${nombre.get(x.de)} paga a ${nombre.get(x.a)}: ${dinero(x.centavos)}`)];
      return pantalla(lineas.join("\n")) ? 0 : rechazo(io.err, "sin-terminal", 3);
    }
    let acto;
    try { acto = JSON.parse(io.stdin()); } catch { return rechazo(io.err, "acto-no-es-json"); }
    if (args.recibo !== undefined) acto = { ...acto, recibo_bytes: leerAcotado(resolve(args.recibo)) };
    if (sub === "simular") {
      const r = simular(ctx, actor, acto);
      if (!r.ok) return rechazo(io.err, r.motivo);
      return pantalla(`token ${r.token}\nse escribiría: ${JSON.stringify({ escrituras: r.escrituras, historial: r.historial })}`) ? 0 : rechazo(io.err, "sin-terminal", 3);
    }
    if (!/^[0-9a-f]{64}$/.test(args.token ?? "")) return rechazo(io.err, "falta-token");
    const r = aplicar(ctx, actor, acto, args.token);
    if (!r.ok) return rechazo(io.err, r.motivo);
    return pantalla("libro: guardado") ? 0 : rechazo(io.err, "guardado-sin-pantalla", 3);
  } catch (e) {
    return rechazo(io.err, e?.motivo ?? e?.codigo ?? "error");
  }
}
