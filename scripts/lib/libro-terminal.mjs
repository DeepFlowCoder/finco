// The shared book from the household's own Mac terminal: start a new household's book, read its balances, simulate an act
// and save it with the simulation's token. The act arrives on stdin (arguments end up in process lists and shell history)
// and everything that shows names, concepts or amounts goes to the person's screen only (pantalla.mjs): stdout stays empty and
// stderr carries a category. Every path derives from the one household root, so the ledger, the kind, the list of people and the
// receipts cannot belong to different households.
import { closeSync, existsSync, openSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { BanderaDesconocida, parseArgs } from "./cli-args.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";
import { crearCarpetaPrivada } from "./permisos-hogar.mjs";
import { DESTINO, escribirEnPantalla } from "./pantalla.mjs";
import { ID_ADMINISTRADOR } from "./personas-hogar.mjs";
import { fijarTipoDeHogar, tipoDeHogar, leerAcotado, leerLibro, prepararLibro, aplicar, simular } from "./libro-disco.mjs";
import { saldos, pagosMinimos } from "./libro-cuentas.mjs";

const BANDERAS = new Set(["raiz", "token", "recibo"]);
const rechazo = (err, motivo, codigo = 1) => { err(`libro: RECHAZADO — [${motivo}]`); return codigo; };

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
  const [sub] = args._;
  if (!["iniciar", "saldos", "simular", "aplicar"].includes(sub)) { io.err("libro: uso: iniciar | saldos | simular | aplicar"); return 2; }
  const abrir = io.abrir ?? (() => openSync(DESTINO, "w"));
  try { closeSync(abrir()); } catch { return rechazo(io.err, "sin-terminal", 3); }
  const pantalla = (t) => escribirEnPantalla(t, abrir);
  const raiz = resolve(args.raiz ?? io.raizPorDefecto ?? process.cwd());
  const ctx = {
    rutaLibro: resolve(rutaHogar("data/base_datos/ledger.sqlite", raiz)), dirConfig: resolve(rutaHogar("config", raiz)),
    dirHogar: resolve(rutaHogar("data/hogar", raiz)), dirDatos: resolve(rutaHogar("data", raiz)),
  };
  try {
    if (sub === "iniciar") {
      // A new household only: an existing ledger may hold finances, and its kind is not changed from here.
      if (existsSync(ctx.rutaLibro) || tipoDeHogar(ctx.dirConfig) !== "finanzas") return rechazo(io.err, "hogar-ya-existe");
      crearCarpetaPrivada(ctx.dirConfig); crearCarpetaPrivada(dirname(ctx.rutaLibro));
      prepararLibro(ctx); fijarTipoDeHogar(ctx.dirConfig, "libro-compartido");
      pantalla("libro: iniciado");
      return 0;
    }
    if (sub === "saldos") {
      const estado = leerLibro(ctx), s = saldos(estado);
      const nombre = new Map(estado.personas.map((p) => [p.id, p.nombre]));
      pantalla([...estado.personas.map((p) => `${nombre.get(p.id)}${p.retirada_en ? " (retirada)" : ""}: ${s.get(p.id)}`),
        ...pagosMinimos(s).map((x) => `${nombre.get(x.de)} paga a ${nombre.get(x.a)}: ${x.centavos}`)].join("\n"));
      return 0;
    }
    let acto;
    try { acto = JSON.parse(io.stdin()); } catch { return rechazo(io.err, "acto-no-es-json"); }
    if (args.recibo !== undefined) acto = { ...acto, recibo_bytes: leerAcotado(resolve(args.recibo)) };
    const actor = { persona: ID_ADMINISTRADOR, via: "mac" };
    if (sub === "simular") {
      const r = simular(ctx, actor, acto);
      if (!r.ok) return rechazo(io.err, r.motivo);
      pantalla(`token ${r.token}\nse escribiría: ${JSON.stringify({ escrituras: r.escrituras, historial: r.historial })}`);
      return 0;
    }
    if (!/^[0-9a-f]{64}$/.test(args.token ?? "")) return rechazo(io.err, "falta-token");
    const r = aplicar(ctx, actor, acto, args.token);
    if (!r.ok) return rechazo(io.err, r.motivo);
    pantalla("libro: guardado");
    return 0;
  } catch (e) {
    return rechazo(io.err, e?.motivo ?? e?.codigo ?? "error");
  }
}
