#!/usr/bin/env node
// hogar-nuevo — the Terminal half of «Crear otro hogar» (scripts/lib/hogar-nuevo.mjs). The app opens it; nobody types it.
//
//   node scripts/hogar-nuevo.mjs crear --pedido <archivo> --paquete <finco.app>
//        with this household's code: copies finco.app into the new household's folder and runs that copy's `hogar-nuevo`
//   node scripts/hogar-nuevo.mjs dentro
//        with the new household's own code (its finco.app runs it): its volume, with the recovery code shown once on this
//        terminal and typed back, its household inside, its kind, its administrator and a shared book's people (stdin, JSON)
//
// Exit 0 done, 1 refused (one line `hogar-nuevo: [motivo] …` on stderr), 2 usage.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { crearDesdeLaTerminal, terminarDentro } from "./lib/hogar-nuevo.mjs";
import { PREGUNTA_DEL_CODIGO, leerDeLaTerminal, mostrarCodigo } from "./lib/volumen-terminal.mjs";

const AQUI = fileURLToPath(import.meta.url);
const RAIZ = join(dirname(AQUI), "..");
const args = parseArgsCLI("hogar-nuevo", process.argv.slice(2), new Set(), new Set(["pedido", "paquete"]));
const [sub, ...resto] = args._;

/** What a refusal says to the person, by its reason; a reason not named here says only that nothing more was done. */
const FRASES = Object.freeze({
  "hogar-no-esta-por-crear": "ese hogar ya no está por crear: vuelve a «Tus hogares».",
  "hogar-sin-tipo": "no se sabe qué tipo de hogar era: vuelve a crearlo desde «Tus hogares».",
  "sin-paquete": "no encuentro el finco.app que copiar.",
  "paquete-no-copiado": "no pude copiar finco a la carpeta del hogar nuevo (¿falta espacio en el disco?).",
  "pedido-ilegible": "no pude leer lo que pediste en la ventana: vuelve a «Tus hogares».",
  "entrada-ilegible": "no pude leer lo que pediste en la ventana: vuelve a «Tus hogares».",
  "libro-sin-administrador": "el libro compartido necesita saber quién lo administra: agrégate primero en «Aparatos».",
  "volumen-codigo-distinto": "el código que tecleaste no es el que te mostré: no se creó el volumen. Vuelve a «Tus hogares» y elige «Terminar de crear».",
  "volumen-sin-terminal": "esto se hace en la Terminal que abrió finco.",
});

function rechazar(e) {
  const motivo = e?.motivo ?? e?.codigo ?? "hogar-nuevo-fallo";
  console.error(`hogar-nuevo: [${motivo}] ${FRASES[motivo] ?? "no se terminó; vuelve a «Tus hogares» y elige «Terminar de crear»."}`);
  process.exit(1);
}

try {
  if (sub === "crear" && !resto.length && args.pedido && args.paquete) {
    const estado = crearDesdeLaTerminal({ raiz: RAIZ, pedido: resolve(args.pedido), paquete: resolve(args.paquete), decir: (t) => console.log(t) });
    if (estado !== 0) process.exit(1);
  } else if (sub === "dentro" && !resto.length) {
    terminarDentro({
      raiz: RAIZ, entrada: readFileSync(0, "utf8"), decir: (t) => console.log(t),
      volumen: { mostrarCodigo, pedirCodigo: () => leerDeLaTerminal(PREGUNTA_DEL_CODIGO) },
    });
    // The volume is open: its own `abrir` marks it in use and starts the guardian that closes it after a while unused.
    const g = spawnSync(process.execPath, [join(RAIZ, "scripts", "volumen.mjs"), "abrir"], { cwd: RAIZ, stdio: ["ignore", "ignore", "inherit"] });
    if (g.status !== 0) { console.error("hogar-nuevo: [volumen-sin-guardia] el hogar quedó creado y su volumen se cerró: ábrelo desde «Tus hogares»."); process.exit(1); }
    console.log("Listo: el hogar nuevo está creado. Vuelve a «Tus hogares» en la ventana de finco y elige «Abrir».");
  } else {
    console.error("uso: node scripts/hogar-nuevo.mjs crear --pedido <archivo> --paquete <finco.app> | dentro");
    process.exit(2);
  }
} catch (e) { rechazar(e); }
