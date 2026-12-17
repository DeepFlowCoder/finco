// Intent: FINC-67, plan FINC-50 part repositorio-cerrado, item 4: every `uses:` in .github/workflows is pinned
// to a full commit SHA with its version in a comment, and a tag-pinned action is denied.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findUnpinnedUses } from "./pinned-actions.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FLUJOS = join(RAIZ, ".github", "workflows");
// The commit of actions/checkout v7.0.1, as the tags endpoint reports it.
const SHA_CHECKOUT_V7 = "3d3c42e5aac5ba805825da76410c181273ba90b1";

test("a tag-pinned action is denied", () => {
  const hallazgos = findUnpinnedUses("    steps:\n      - uses: actions/checkout@v7\n");
  assert.deepEqual(hallazgos, [
    { linea: 2, uses: "actions/checkout@v7", motivo: "not pinned to a full commit SHA" },
  ]);
});

test("a SHA without its version in a comment is denied", () => {
  const hallazgos = findUnpinnedUses(`      - uses: actions/checkout@${SHA_CHECKOUT_V7}\n`);
  assert.deepEqual(hallazgos, [
    { linea: 1, uses: `actions/checkout@${SHA_CHECKOUT_V7}`, motivo: "pinned to a SHA without its version in a comment" },
  ]);
});

test("a SHA with its version in a comment passes", () => {
  assert.deepEqual(findUnpinnedUses(`      - uses: actions/checkout@${SHA_CHECKOUT_V7} # v7.0.1\n`), []);
});

test("a local action has no release to pin and is not judged", () => {
  assert.deepEqual(findUnpinnedUses("      - uses: ./.github/actions/local\n"), []);
});

test("every uses line in the workflows of this repository is pinned", () => {
  const archivos = readdirSync(FLUJOS).filter((f) => f.endsWith(".yml"));
  const hallazgos = archivos.flatMap((f) =>
    findUnpinnedUses(readFileSync(join(FLUJOS, f), "utf8")).map((h) => ({ archivo: f, ...h })),
  );
  assert.deepEqual(hallazgos, []);
});
