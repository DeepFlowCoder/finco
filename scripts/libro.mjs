#!/usr/bin/env node
// libro — the shared book of a household of the kind «Libro compartido», from the Mac's terminal.
//
// Uso:
//   node scripts/libro.mjs tipo [--fijar libro-compartido|finanzas]
//   node scripts/libro.mjs saldos
//   node scripts/libro.mjs simular --acto '<json>' [--recibo <archivo>]
//   node scripts/libro.mjs aplicar --acto '<json>' --token <token> [--recibo <archivo>]
//
// The act is `{ "acto": "gasto-anotar", … }`; its names and reasons are in docs/libro-compartido.md. Whoever runs it from
// this terminal acts as the household's administrator. Simular writes nothing; aplicar saves only with simular's token.
// Exit 1 = refused (the reason is named); exit 2 = usage.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";
import { leerPersonas } from "./lib/hogar-disco.mjs";
import { ID_ADMINISTRADOR } from "./lib/personas-hogar.mjs";
import { tipoDeHogar, fijarTipoDeHogar, leerLibro, simular, aplicar } from "./lib/libro-disco.mjs";
import { saldos, pagosMinimos } from "./lib/libro-cuentas.mjs";

const BANDERAS = new Set(["db", "config", "datos", "dir", "fijar", "acto", "token", "recibo"]);
const args = parseArgsCLI("libro", process.argv.slice(2), new Set(), BANDERAS);
const [sub] = args._;
const rutaLibro = resolve(args.db ?? rutaHogar("data/base_datos/ledger.sqlite"));
const dirConfig = resolve(args.config ?? rutaHogar("config"));
const dirDatos = resolve(args.datos ?? dirname(dirname(rutaLibro)));
const rechazo = (motivo) => { console.error(`libro: RECHAZADO — [${motivo}]`); process.exit(1); };

if (sub === "tipo") {
  if (args.fijar !== undefined) fijarTipoDeHogar(dirConfig, args.fijar);
  console.log(`libro: tipo del hogar — ${tipoDeHogar(dirConfig)}`);
  process.exit(0);
}
const listaHogar = leerPersonas(resolve(args.dir ?? "data/hogar")).map(({ persona, login, rol }) => ({ persona, login, rol }));
const ctx = { rutaLibro, dirConfig, dirDatos, listaHogar };
const actor = { persona: ID_ADMINISTRADOR, via: "mac" };
if (sub === "saldos") {
  const estado = leerLibro(ctx);
  const s = saldos(estado);
  for (const p of estado.personas) console.log(`${p.id} · ${p.nombre}${p.retirada_en ? " (retirada)" : ""} · ${s.get(p.id)}`);
  for (const x of pagosMinimos(s)) console.log(`paga ${x.de} → ${x.a} · ${x.centavos}`);
  process.exit(0);
}
if (sub === "simular" || sub === "aplicar") {
  let acto;
  try { acto = JSON.parse(args.acto ?? ""); } catch { rechazo("acto-no-es-json"); }
  if (args.recibo !== undefined) acto = { ...acto, recibo_bytes: readFileSync(resolve(args.recibo)) };
  if (sub === "simular") {
    const r = simular(ctx, actor, acto);
    if (!r.ok) rechazo(r.motivo);
    console.log(`libro: simulado — token ${r.token}\n${JSON.stringify(r.historial)}`);
    process.exit(0);
  }
  if (!/^[0-9a-f]{64}$/.test(args.token ?? "")) rechazo("falta-token");
  const r = aplicar(ctx, actor, acto, args.token);
  if (!r.ok) rechazo(r.motivo);
  console.log("libro: guardado");
  process.exit(0);
}
console.error("libro: uso: tipo | saldos | simular | aplicar");
process.exit(2);
