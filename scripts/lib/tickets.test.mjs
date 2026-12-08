// Tests de tickets — node:test, sin deps externas (node:sqlite built-in).
//
// Fixtures SINTÉTICOS trackeados en `tests/fixtures/tickets/`; ledger de prueba
// `:memory:`. El fixture bien-formado incluye header de comercio + DIRECCIÓN +
// NOMBRE del comprador a propósito: los tests prueban que la redacción estructural
// los descarta y NUNCA entran a los ítems.
//
// Correr: node --test scripts/lib/tickets.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { normalizeTicketTexto, ticketHash, ticketItemHash } from "./tickets.mjs";
import { openLedger, migrate, insertTicket, insertTicketItems, contarTicketItems } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "tickets");
const MIGRATIONS = join(HERE, "..", "..", "db", "migrations");
const leer = (n) => readFileSync(join(FIX, n), "utf8");

test("VERDE: ticket bien formado → 3 ítems, importes y cantidades correctos", () => {
  const r = normalizeTicketTexto(leer("ticket-bien-formado.txt"));
  assert.ok(r.ok);
  assert.equal(r.items.length, 3);
  assert.deepEqual(r.items[0], { descripcion: "LECHE ENTERA 1L", cantidad: 2, importe_centavos: 3850, moneda: "MXN" });
  assert.deepEqual(r.items[1], { descripcion: "PAN BLANCO", cantidad: 1, importe_centavos: 3200, moneda: "MXN" });
  assert.deepEqual(r.items[2], { descripcion: "HUEVO 12PZ", cantidad: 1, importe_centavos: 5490, moneda: "MXN" });
});

test("REDACCIÓN: nombre/dirección/comercio del comprador NUNCA entran a los ítems", () => {
  const r = normalizeTicketTexto(leer("ticket-bien-formado.txt"));
  const blob = JSON.stringify(r.items);
  assert.ok(!blob.includes("JUAN"));
  assert.ok(!blob.includes("CLIENTE"));
  assert.ok(!blob.includes("CALLE"));
  assert.ok(!blob.includes("SINTETICA"));
  assert.ok(!blob.includes("SUPER SYNTHETIC"));
});

test("REDACCIÓN: totales/subtotales/efectivo/cambio se descartan (denylist)", () => {
  const r = normalizeTicketTexto(leer("ticket-bien-formado.txt"));
  const blob = JSON.stringify(r.items);
  for (const kw of ["TOTAL", "SUBTOTAL", "IVA", "EFECTIVO", "CAMBIO"]) assert.ok(!blob.includes(kw));
  assert.ok(r.omitidas.some((o) => o.motivo === "linea-de-total"));
  assert.ok(r.omitidas.some((o) => o.motivo === "no-item"));
});

test("ROJO: ticket sin líneas de ítem (solo header + total) → ok:false [sin-lineas-de-item]", () => {
  const r = normalizeTicketTexto(leer("ticket-sin-items.txt"));
  assert.ok(!r.ok);
  assert.equal(r.items.length, 0);
  assert.ok(r.errores.some((e) => e.motivo === "sin-lineas-de-item"));
});

test("LÍMITE DOCUMENTADO: un nombre que IMITA una línea de ítem SÍ se captura", () => {
  // Redacción estructural ≠ semántica. Una línea `<texto> <precio.dd>` con forma de
  // ítem no se distingue de PII sin NER/LLM (fuera de alcance de esta fase). Este
  // test HORNEA el límite: si algún día se promete cobertura semántica, falla.
  const r = normalizeTicketTexto("JUAN SINTETICO PEREZ    99.00\n");
  assert.ok(r.ok);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].importe_centavos, 9900);
});

test("Cantidad opcional: sin entero pegado → cantidad 1", () => {
  const r = normalizeTicketTexto("REFRESCO 600ML    18.00\n");
  assert.ok(r.ok);
  assert.equal(r.items[0].cantidad, 1);
  assert.equal(r.items[0].descripcion, "REFRESCO 600ML");
});

test("ticketHash: determinista, estable ante orden, cambia con los ítems", () => {
  const a = [{ descripcion: "A", cantidad: 1, importe_centavos: 100 }, { descripcion: "B", cantidad: 1, importe_centavos: 200 }];
  const b = [a[1], a[0]]; // orden invertido
  const c = [a[0], { descripcion: "B", cantidad: 1, importe_centavos: 201 }];
  assert.equal(ticketHash("X", "2026-07-20", a), ticketHash("X", "2026-07-20", b));
  assert.notEqual(ticketHash("X", "2026-07-20", a), ticketHash("X", "2026-07-20", c));
});

test("VERDE end-to-end: carga a :memory: → 3 ítems de ticket", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const norm = normalizeTicketTexto(leer("ticket-bien-formado.txt"));
  const id = insertTicket(db, {
    comercio: "SUPER-SYNTHETIC", fecha: "2026-07-20", origen_sha256: "sha-t1",
    ticket_hash: ticketHash("SUPER-SYNTHETIC", "2026-07-20", norm.items), formato: "texto",
    ingerido_en: "2026-08-03T00:00:00Z",
  });
  const nuevas = insertTicketItems(db, id, norm.items, "sha-t1");
  assert.equal(nuevas, 3);
  assert.equal(contarTicketItems(db, id), 3);
});

test("Idempotencia: re-insertar los mismos ítems NO duplica", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const norm = normalizeTicketTexto(leer("ticket-bien-formado.txt"));
  const id = insertTicket(db, {
    comercio: "SUPER-SYNTHETIC", fecha: "2026-07-20", origen_sha256: "sha-t2",
    ticket_hash: ticketHash("SUPER-SYNTHETIC", "2026-07-20", norm.items), formato: "texto",
    ingerido_en: "2026-08-03T00:00:00Z",
  });
  insertTicketItems(db, id, norm.items, "sha-t2");
  assert.equal(insertTicketItems(db, id, norm.items, "sha-t2"), 0);
  assert.equal(contarTicketItems(db, id), 3);
});

test("Las migraciones aplican (≥2: incluye tickets) e idempotentes", () => {
  const db = openLedger(":memory:");
  // Robusto al crecimiento del set (0001, 0002, 0003, …): aplica ≥2 la primera vez
  // (al menos ledger + tickets) y 0 la segunda. El intent es la idempotencia.
  assert.ok(migrate(db, MIGRATIONS) >= 2);
  assert.equal(migrate(db, MIGRATIONS), 0);
});

test("LEAK-SAFE: omitidas/errores solo llevan {fila, motivo}, nunca el texto", () => {
  const r = normalizeTicketTexto(leer("ticket-bien-formado.txt"));
  for (const o of r.omitidas) assert.deepEqual(Object.keys(o).sort(), ["fila", "motivo"]);
  const blob = JSON.stringify(r.omitidas);
  assert.ok(!blob.includes("JUAN"));
  assert.ok(!blob.includes("CALLE"));
});
