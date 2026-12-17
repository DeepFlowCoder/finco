// tanda: lenta
// Intent: FINC-49: «antes de publicar, instalar el dmg anterior sobre un hogar inventado, ofrecerle el nuevo desde un
// servidor local, instalarlo, abrir el hogar y volver; publicar sólo si pasa». Corre el ensayo REAL (`ensayar.mjs`)
// sobre paquetes falsos armados con el código de este repositorio y los programas de Mac sustituidos
// (tests/herramientas/ensayo-falso.mjs); lo que no prueba, el dmg firmado real, lo dice esa herramienta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readdirSync, rmSync, unlinkSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensayar } from "../../ops/dev/publicacion/ensayar.mjs";
import { paqueteFalso, sustitutosDeMac } from "../../tests/herramientas/ensayo-falso.mjs";

// La página de notas que la oferta exige (`notasParaPersonas`): sin ella la versión se omite como «sin-notas».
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

const puertoLibre = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });

async function ensayo({ ajustarNuevo }) {
  const t = mkdtempSync(join(tmpdir(), "ensayo-pub-"));
  // `node --test` marca a sus hijos; sin quitarlo los programas del paquete hablan el protocolo de pruebas.
  delete process.env.NODE_TEST_CONTEXT;
  const antes = process.env.PATH, puerto = process.env.PUERTO_APP;
  try {
    const sust = sustitutosDeMac(join(t, "sust"));
    const previo = join(t, "previo"), nuevo = join(t, "nuevo");
    // La versión anterior no conoce la última migración: el cambio debe migrar el hogar y la vuelta debe restaurarlo.
    paqueteFalso({ version: "v1.7", destino: previo, sustitutos: sust, ajustar: (c) => { const m = join(c, "db/migrations"); unlinkSync(join(m, readdirSync(m).sort().at(-1))); } });
    const { sha } = paqueteFalso({ version: "v1.8", destino: nuevo, sustitutos: sust, ajustar: ajustarNuevo });
    const notas = join(t, "notas.md");
    writeFileSync(notas, NOTAS);
    process.env.PATH = `${sust}:${antes}`;
    process.env.PUERTO_APP = String(await puertoLibre());
    return await ensayar({ version: "v1.8", sha, nuevo, previo, previa: "v1.7", notas, chip: "x86_64", decir: () => {} });
  } finally {
    process.env.PATH = antes;
    if (puerto === undefined) delete process.env.PUERTO_APP; else process.env.PUERTO_APP = puerto;
    rmSync(t, { recursive: true, force: true });
  }
}

test("un par de versiones sanas pasa: instala, abre el hogar con la nueva y vuelve", { timeout: 240_000 }, async () => {
  await ensayo({ ajustarNuevo: () => {} });
});

test("una versión nueva cuya migración falla no se publica", { timeout: 240_000 }, async () => {
  await assert.rejects(
    ensayo({ ajustarNuevo: (c) => writeFileSync(join(c, "db/migrations/9999_rota.sql"), "ESTO NO ES SQL;\n") }),
    (e) => e.paso === "migracion-falla",
  );
});

test("una versión nueva que no arranca no se publica", { timeout: 240_000 }, async () => {
  await assert.rejects(
    ensayo({ ajustarNuevo: (c) => unlinkSync(join(c, "scripts/onboarding-formulario.mjs")) }),
    (e) => e.paso === "hogar-no-abre",
  );
});
