// tanda: lenta
// Intent: FINC-49: «before publishing, install the previous dmg on an invented household, offer it the new one from a
// local server, install it, open the household and go back; publish only if it passes». It runs the REAL rehearsal
// (`ensayar.mjs`) on fake packages built from this repository's code and stand-in Mac programs
// (tests/herramientas/ensayo-falso.mjs); what it does not prove, the real signed dmg, that tool states.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensayar } from "../../ops/dev/publicacion/ensayar.mjs";
import { exigirAppCerrada } from "./version-registro.mjs";
import { idDeLlave, mensajeFirmado } from "./firma-formato.mjs";
import { textoDeFirma } from "../../ops/dev/firma/formato-dev.mjs";
import { CHIP_DE_ESTA_MAQUINA, paqueteFalso, sustitutosDeMac, tailscaleDeLaMacObservado } from "../../tests/herramientas/ensayo-falso.mjs";

// The notes page the offer requires (`notasParaPersonas`): without it the version is skipped as «sin-notas».
const NOTAS = `---
version: v1.8
desde: v1.7
hasta: ${"a".repeat(40)}
fecha: 2026-12-17
---

# v1.8 — 17 Dec 2026

## What's new

- Open matters appear as «Por decidir» cards above the household board.

## Fixes

- Importing a backup into a fresh install asks for one «sí».

Under the hood: 0 changes you don't see.
`;

const MAC_TEMPORAL = { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted", RUNNER_OS: "macOS" };

const puertoLibre = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });

// Real P-256 keys: the previous version trusts `confiada`; `firma` picks who signs the new dmg (or nobody).
const llaveDePrueba = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  return { privateKey, spki, id: idDeLlave(spki) };
};

async function ensayo({ ajustarNuevo, ajustarPrevio = () => {}, firma = "buena", sinFirmaAdmitida = false, previoSinLlaves = false }) {
  const confiada = llaveDePrueba(), ajena = llaveDePrueba();
  const t = mkdtempSync(join(tmpdir(), "ensayo-pub-"));
  // `node --test` marks its children; without removing it the package's programs speak the test protocol.
  delete process.env.NODE_TEST_CONTEXT;
  const antes = process.env.PATH, puerto = process.env.PUERTO_APP, candidatoAntes = process.env.FC_TAILSCALE_CANDIDATES;
  try {
    const sust = sustitutosDeMac(join(t, "sust"));
    // The Tailscale this Mac would reach by default is a recorder: the rehearsal's own environment must keep both packages away from it.
    const tailscale = tailscaleDeLaMacObservado(sust, t);
    process.env.FC_TAILSCALE_CANDIDATES = tailscale.candidato;
    const previo = join(t, "previo"), nuevo = join(t, "nuevo");
    // The previous version does not know the last migration: the switch must migrate the household and going back must restore it.
    paqueteFalso({ version: "v1.7", destino: previo, sustitutos: sust, ajustar: (c) => { const m = join(c, "db/migrations"); unlinkSync(join(m, readdirSync(m).sort().at(-1))); ajustarPrevio(c);
      if (previoSinLlaves) unlinkSync(join(c, "scripts/lib/llaves-firma.json"));
      else writeFileSync(join(c, "scripts/lib/llaves-firma.json"), JSON.stringify({ formato: 1, llaves: [{ id: confiada.id, papel: "enclave", spki: confiada.spki }] })); } });
    const { sha } = paqueteFalso({ version: "v1.8", destino: nuevo, sustitutos: sust, ajustar: ajustarNuevo });
    const dmg = readdirSync(nuevo).find((f) => f.endsWith(".dmg"));
    if (firma !== "ausente") {
      const k = firma === "de-otra-llave" ? ajena : confiada;
      const sha256 = createHash("sha256").update(readFileSync(join(nuevo, dmg))).digest("hex");
      writeFileSync(join(nuevo, `${dmg}.sig`), textoDeFirma(k.id, sign("sha256", mensajeFirmado({ version: "v1.8", nombre: dmg, sha256 }), { key: k.privateKey, dsaEncoding: "der" })));
    }
    const notas = join(t, "notas.md");
    writeFileSync(notas, NOTAS);
    process.env.PATH = `${sust}:${antes}`;
    process.env.PUERTO_APP = String(await puertoLibre());
    const resultado = await ensayar({ version: "v1.8", sha, nuevo, previo, previa: "v1.7", notas, chip: CHIP_DE_ESTA_MAQUINA, sinFirmaAdmitida, decir: () => {}, entornoDeLaMac: MAC_TEMPORAL });
    assert.equal(tailscale.consultas(), "", "a package of the rehearsal asked the Mac's own Tailscale");
    return resultado;
  } finally {
    if (candidatoAntes === undefined) delete process.env.FC_TAILSCALE_CANDIDATES; else process.env.FC_TAILSCALE_CANDIDATES = candidatoAntes;
    process.env.PATH = antes;
    if (puerto === undefined) delete process.env.PUERTO_APP; else process.env.PUERTO_APP = puerto;
    rmSync(t, { recursive: true, force: true });
  }
}

// Intent: the captain chose to rehearse the previous signed package only on GitHub's throwaway Mac (review of the two-installation change).
test("the rehearsal refuses before it opens any package unless it stands on a hosted runner's throwaway Mac", async () => {
  for (const entorno of [{}, { GITHUB_ACTIONS: "true" }, { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "self-hosted", RUNNER_OS: "macOS" }, { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted", RUNNER_OS: "Linux" }, { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted", RUNNER_OS: "Windows" }]) {
    await assert.rejects(ensayar({ version: "v1.8", sha: "a".repeat(40), nuevo: "/no/existe", previo: "/no/existe", previa: "v1.7", notas: "/no/existe", decir: () => { throw new Error("it started"); }, entornoDeLaMac: entorno }), { paso: "ensayo-fuera-de-la-mac-temporal" });
  }
});

test("the rehearsal version guard refuses its own open port and allows a switch once it closes", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rehearsal-guard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  {
    await using listener = createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    // On macOS the child's program is looked up in the real environment, not in a replaced `process.env`: the stand-in `lsof`
    // (which redirects the check from the installed app's port to this one) is only found if PATH really changes.
    const { PATH, PUERTO_APP } = process.env;
    t.after(() => { process.env.PATH = PATH; if (PUERTO_APP === undefined) delete process.env.PUERTO_APP; else process.env.PUERTO_APP = PUERTO_APP; });
    process.env.PATH = `${sustitutosDeMac(dir)}:${PATH}`;
    process.env.PUERTO_APP = String(listener.address().port);
    assert.throws(() => exigirAppCerrada(dir), { codigo: "version-cierra-app-local" });
  }
  exigirAppCerrada(dir);
});

test("a healthy pair of versions passes: installs, opens the household with the new one and goes back", { timeout: 240_000 }, async () => {
  await ensayo({ ajustarNuevo: () => {} });
});

// What the engines of the versions published BEFORE the rehearsal-on-a-copy shipped do: they swap the package and leave the
// migration and the start to the next opening. The rehearsal's own checks still stand for them.
function motorSinEnsayoPrevio(c) {
  const f = join(c, "scripts/lib/actualizar-paquete.mjs");
  let t = readFileSync(f, "utf8");
  for (const hook of ["ensayar: (opciones) => ensayarVersionNueva(opciones),", "abrir: (opciones) => abrirHogarConPaquete(opciones),"]) {
    if (!t.includes(hook)) throw new Error(`the engine no longer has ${hook}: update this stand-in`);
    t = t.replace(hook, hook.split(":")[0] + ": async () => {},");
  }
  writeFileSync(f, t);
}
const rota = (c) => writeFileSync(join(c, "db/migrations/9999_rota.sql"), "ESTO NO ES SQL;\n");
// Starts only in the rehearsal's private household: the real open after the swap is the one that fails.
const noAbreElHogarReal = (c) => {
  const f = join(c, "scripts/onboarding-formulario.mjs");
  const [shebang, ...resto] = readFileSync(f, "utf8").split("\n");
  writeFileSync(f, [shebang, 'if (!/finco-ensayo-previo-/.test(process.argv.join(" "))) process.exit(1);', ...resto].join("\n"));
};
const sinArranque = (c) => unlinkSync(join(c, "scripts/onboarding-formulario.mjs"));

// Intent: FINC-49, extend the release rehearsal with two sabotaged cases (a version that does not start, a migration
// that fails). The previous version's engine is the one installing, so each case runs with the new engine and with the old one.
test("a new version whose migration fails is not published: the installing engine refuses it before the swap", { timeout: 240_000 }, async () => {
  await assert.rejects(ensayo({ ajustarNuevo: rota }), (e) => e.paso === "cambiar-fallo" && /version-ensayo-migracion/.test(e.message));
});

test("a new version that does not start is not published: the installing engine refuses it before the swap", { timeout: 240_000 }, async () => {
  await assert.rejects(ensayo({ ajustarNuevo: sinArranque }), (e) => e.paso === "cambiar-fallo" && /version-ensayo-arranque/.test(e.message));
});

test("a new version that passes the rehearsal but does not open the real household is not installed", { timeout: 240_000 }, async () => {
  await assert.rejects(ensayo({ ajustarNuevo: noAbreElHogarReal }), (e) => e.paso === "cambiar-fallo" && /version-no-abrio-hogar/.test(e.message));
});

test("a new version whose migration fails is not published: caught by the rehearsal when the installing engine does not rehearse", { timeout: 240_000 }, async () => {
  await assert.rejects(ensayo({ ajustarNuevo: rota, ajustarPrevio: motorSinEnsayoPrevio }), (e) => e.paso === "migracion-falla");
});

test("a new version that does not start is not published: caught by the rehearsal when the installing engine does not rehearse", { timeout: 240_000 }, async () => {
  await assert.rejects(ensayo({ ajustarNuevo: sinArranque, ajustarPrevio: motorSinEnsayoPrevio }), (e) => e.paso === "hogar-no-abre");
});

// Intent: FINC-70, «the updater refuses a package without a valid signature from an embedded key»: the rehearsal runs the
// previous version's own engine, so a new version nobody signed, or a stranger signed, is never offered and never published.
test("a new version without the maintainer's signature is not offered by the previous version, so it is not published", { timeout: 240_000 }, async () => {
  await assert.rejects(ensayo({ ajustarNuevo: () => {}, firma: "ausente" }), (e) => e.paso === "sin-oferta");
});

test("a new version signed by a key the previous version does not trust is not offered by it, so it is not published", { timeout: 240_000 }, async () => {
  await assert.rejects(ensayo({ ajustarNuevo: () => {}, firma: "de-otra-llave" }), (e) => e.paso === "sin-oferta");
});

// Intent: FINC-70, «a transition version, installed the old way, teaches installed copies the keys»: a copy whose engine is the
// one from before signatures (the last commit without them, never itself released) knows no keys and asks for no `.sig`, so it
// installs the new, unsigned version by its hash alone. The engine actually published is judged by the release's own `ensayo`
// job against the real previous dmg; this test covers only the old way of installing.
const SIN_FIRMAS = "e7f050bb6c56f0ede68520aa29c6fa727e7c176d";
const motorAnteriorALasFirmas = (c) => writeFileSync(join(c, "scripts/lib/actualizar-paquete.mjs"),
  execFileSync("git", ["show", `${SIN_FIRMAS}:scripts/lib/actualizar-paquete.mjs`], { encoding: "utf8", maxBuffer: 1 << 24 }));

test("an engine from before signatures (e7f050b) installs the first keyed version by its hash alone", { timeout: 240_000 }, async () => {
  await ensayo({ ajustarNuevo: () => {}, ajustarPrevio: motorAnteriorALasFirmas, firma: "ausente" });
});

// Intent: FINC-70, the daily journey («comprobar que rechaza la versión sin firma y saltar ese ensayo»): with `sinFirmaAdmitida` and
// an unsigned candidate, a previous package that carries keys must refuse it, and the verdict comes from its keys file, not from
// what it happens to do.
test("an unsigned candidate with the option set: a keyed previous version refuses it and the update rehearsal is skipped", { timeout: 240_000 }, async () => {
  const r = await ensayo({ ajustarNuevo: () => {}, firma: "ausente", sinFirmaAdmitida: true });
  assert.equal(r.modo, "rechazo-sin-firma");
});

test("an unsigned candidate with the option set: a keyed previous version that would install it turns the step red", { timeout: 240_000 }, async () => {
  await assert.rejects(ensayo({ ajustarNuevo: () => {}, ajustarPrevio: motorAnteriorALasFirmas, firma: "ausente", sinFirmaAdmitida: true }), (e) => e.paso === "sin-firma-ofrecida");
});

test("an unsigned candidate with the option set: a previous version without keys runs the whole update and go-back rehearsal", { timeout: 240_000 }, async () => {
  const r = await ensayo({ ajustarNuevo: () => {}, ajustarPrevio: motorAnteriorALasFirmas, previoSinLlaves: true, firma: "ausente", sinFirmaAdmitida: true });
  assert.equal(r.modo, "completo");
});
