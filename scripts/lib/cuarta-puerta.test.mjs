// §CUARTA-PUERTA — «no se certifica un campo sin valor» tiene CUATRO puertas, no tres.
//
// La regla vive UNA vez: `motivoSinValor` (`verificacion.mjs`). Hasta el recibo 0200 la corrían
// `verificar marcar`, `verificar marcar-lote` y `planAtestiguar` — y NO la corría la cuarta,
// `onboarding-mantenimiento set-* --fuente`, que es por donde el carril de TECLEAR de
// `ops/verificar.sh` escribe de verdad. MEDIDO en vivo: `sh ops/verificar.sh <n> 0` sobre una
// tarjeta con el límite en cero dejaba `limite✓ VERIFICADO` con `presente:false` y
// `sin_valor:"limite-en-cero"` en el MISMO objeto del contrato, el hueco desaparecía del plan y
// el guion salía 0. Es «la ausencia pintada de verde», que es la regla dura que este build no
// puede aflojar, en la dirección que tranquiliza.
//
// De paso cae el hueco que el recibo 0199 declaró INALCANZABLE («un campo verificado no puede
// tener `sin_valor`»): se producía con un solo comando.
//
// Fixtures SINTÉTICOS en `mkdtemp`; ningún test lee data/, config/ ni output/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// `filaDeEntidad`/`LECTOR_DE_ENTIDAD` entran por import DINÁMICO dentro de su test: un símbolo
// nuevo en el import de arriba vuelve TODO el archivo un SyntaxError contra el árbol de ANTES, y
// entonces el rojo que el recibo mide es «pass 0 · fail 1» en vez del conteo honesto (0199 §red).
import { openLedger, leerTarjetas, leerVerificaciones } from "./ledger.mjs";
import { motivoSinValor, GLOSA_DE_SIN_VALOR, CAMPOS } from "./verificacion.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const VERIF = join(RAIZ, "scripts", "verificar.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const conDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "cuarta-puerta-"));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

/** El CLI de mantenimiento contra un ledger de descarte. Nunca lanza: acá se afirma el rechazo. */
function mant(dir, cmd, args) {
  const r = spawnSync("node", [MANT, cmd, ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")],
    { cwd: RAIZ, encoding: "utf8", env });
  return { code: r.status, salida: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

/** El contrato del paso 1 (`listar --json`), que es de donde salen las cinco caras. */
function estado(dir) {
  const out = execFileSync("node", [VERIF, "listar", "--json", "--db", join(dir, "l.sqlite")],
    { cwd: RAIZ, encoding: "utf8", env });
  return JSON.parse(out);
}

const campoDe = (est, etq, campo) =>
  est.entidades.find((e) => e.etiqueta === etq)?.campos.find((c) => c.campo === campo);

/** Una tarjeta con su límite REAL, escrita por la puerta de verdad (no por SQL). */
function tarjetaCon(dir, etiqueta, limite) {
  const r = mant(dir, "set-tarjeta", ["--etiqueta", etiqueta, "--institucion", "banco-inventado",
    "--saldo", "1111.11", "--limite", String(limite)]);
  assert.equal(r.code, 0, r.salida);
}

/**
 * I6 (recibo 0401): `tarjeta.limite` se resuelve entre fuentes. Para que un papel de HOY lo mueva, el
 * vigente tiene que ser otro PAPEL más viejo (C10): uno que confirme lo tecleado, de hace diez días.
 * Sobre tu respuesta sola, un papel que dice otra cosa abre la diferencia (D1 = a) — eso lo mide (3).
 */
function papelPrevio(dir, etiqueta, limite) {
  const hace = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
  const r = mant(dir, "set-tarjeta", ["--etiqueta", etiqueta, "--limite", String(limite), "--fuente", "estado-de-cuenta", "--fecha", hace]);
  assert.equal(r.code, 0, r.salida);
}

// ── (1) EL PUNTO, medido sobre el cableado real ───────────────────────────────────
test("§CUARTA-PUERTA set-* con --fuente NO sella un campo que `motivoSinValor` declara sin valor", () => {
  conDir((dir) => {
    tarjetaCon(dir, "Cerocero", 500);
    // Control POSITIVO primero: con un límite de verdad, esta puerta marca como siempre.
    papelPrevio(dir, "Cerocero", 500);
    assert.equal(campoDe(estado(dir), "Cerocero", "limite").estado, "verificado");

    // Y ahora el cero. El VALOR entra —es del capitán— y la MARCA no.
    const r = mant(dir, "set-tarjeta", ["--etiqueta", "Cerocero", "--limite", "0", "--fuente", "estado-de-cuenta"]);
    assert.equal(r.code, 1, `escribir un límite en cero con fuente tiene que salir ≠ 0:\n${r.salida}`);
    assert.match(r.salida, /MARCA NO ESCRITA — \[limite-en-cero\] tarjeta\/Cerocero\.limite/);
    assert.ok(r.salida.includes(GLOSA_DE_SIN_VALOR["limite-en-cero"]), r.salida);
    // NO es «RECHAZADO»: esa palabra significa «nada se escribió» y acá el valor SÍ se escribió.
    assert.doesNotMatch(r.salida, /RECHAZADO/);

    const db = openLedger(join(dir, "l.sqlite"));
    assert.equal(leerTarjetas(db).find((t) => t.etiqueta === "Cerocero").limite_centavos, 0,
      "el valor que el capitán tecleó se guarda");
    assert.deepEqual(leerVerificaciones(db).filter((v) => v.campo === "limite"), [],
      "y la marca VIEJA se INVALIDA: no puede quedar pegada a un valor que no sirve");

    // El contrato deja de contradecirse a sí mismo, y el hueco SIGUE ABIERTO.
    const c = campoDe(estado(dir), "Cerocero", "limite");
    assert.equal(c.estado, "nunca-verificado");
    assert.equal(c.marcado, false);
    assert.equal(c.sin_valor, "limite-en-cero");
    assert.ok(estado(dir).plan.huecos.some((h) => h.etiqueta === "Cerocero" && h.campo === "limite"),
      "un hueco que no se pudo cerrar no puede desaparecer de la lista");
  });
});

// ── (2) EL ARREGLO NO PUEDE SER EL LAZO DEL 0199 ──────────────────────────────────
test("§CUARTA-PUERTA el motivo no manda a hacer lo que el capitán acaba de hacer", () => {
  conDir((dir) => {
    tarjetaCon(dir, "Cerocero", 500);
    papelPrevio(dir, "Cerocero", 500);
    const r = mant(dir, "set-tarjeta", ["--etiqueta", "Cerocero", "--limite", "0", "--fuente", "estado-de-cuenta"]);
    // `ARREGLO_SIN_ATESTIGUAR` dice «Tecleálo con `sh ops/verificar.sh <n> <valor>`», que es
    // correcto desde ATESTIGUAR (no hay nada que mostrar) y CIRCULAR acá: el capitán viene de
    // teclear. Esta puerta lleva su propio marco sobre el MISMO significado compartido.
    assert.doesNotMatch(r.salida, /Tecléalo con/);
    assert.match(r.salida, /el hueco SIGUE ABIERTO/);
    assert.match(r.salida, /el VALOR se guardó; la marca de verificado NO/);
  });
});

// ── (3) EL CARRIL DE TECLEAR ENTERO, por el guion que el capitán pega ─────────────
test("§CUARTA-PUERTA `ops/verificar.sh <n> 0` no cierra el hueco ni lo pinta de verde", () => {
  conDir((dir) => {
    tarjetaCon(dir, "Cerocero", 500);
    const n = estado(dir).plan.huecos.find((h) => h.etiqueta === "Cerocero" && h.campo === "limite").n;
    // `tarjeta.limite` admite DOS fuentes desde el PR 2 de §asesor-A8 (`declarado` al final): el
    // guion ya no elige y pregunta; «1» es `estado-de-cuenta`, la que el carril pegaba antes.
    const r = spawnSync("sh", ["ops/verificar.sh", String(n), "0"], {
      cwd: RAIZ, encoding: "utf8", input: "1\ns\n",
      env: { ...env, FC_DB: join(dir, "l.sqlite"), FC_STORE: join(dir, "ses.jsonl") },
    });
    const salida = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    assert.notEqual(r.status, 0, `el guion tiene que decirle al capitán que el hueco NO se cerró:\n${salida}`);
    assert.match(salida, /MARCA NO ESCRITA/);
    // Y ningún VALOR sale por acá: la promesa del guion no se movió.
    for (const s of ["1111.11", "111111"]) assert.ok(!salida.includes(s), `filtró «${s}»`);
    assert.ok(estado(dir).plan.huecos.some((h) => h.etiqueta === "Cerocero" && h.campo === "limite"));
  });
});

// ── (4) UNA SOLA DEFINICIÓN de la fila que las puertas juzgan ─────────────────────
test("§CUARTA-PUERTA `filaDeEntidad` vive UNA vez y cubre las siete entidades verificables", async () => {
  const { filaDeEntidad, LECTOR_DE_ENTIDAD } = await import("./ledger.mjs");
  // Bajó de `verificar.mjs` a `ledger.mjs` porque la cuarta puerta necesita la misma fila y
  // ese CLI no importa `verificar.mjs`. Dos mapas del mismo hecho son una entidad nueva
  // cubierta de un lado y muda del otro — el defecto que `marcar-lote` ya había pagado.
  assert.deepEqual(Object.keys(LECTOR_DE_ENTIDAD).sort(), Object.keys(CAMPOS).sort(),
    "toda entidad verificable tiene que tener lector, y al revés");
  const sinComentarios = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  for (const p of ["scripts/verificar.mjs", "scripts/onboarding-mantenimiento.mjs"]) {
    const src = sinComentarios(p);
    assert.match(src, /filaDeEntidad/, `${p} tiene que PEDIRLA`);
    assert.doesNotMatch(src, /function filaDeEntidad/, `${p} no puede tener su propia copia`);
  }
  // Y la cuarta puerta corre la regla COMPARTIDA, no una escrita a mano.
  assert.match(sinComentarios("scripts/onboarding-mantenimiento.mjs"), /motivoSinValor\(/);
  assert.equal(filaDeEntidad(null, "no-existe", "x"), null, "una entidad sin lector cae a null, no revienta");
});

// ── (5) LA REGLA NO CAMBIÓ: sólo la corre una puerta más ──────────────────────────
test("§CUARTA-PUERTA la regla sigue siendo `motivoSinValor` y no se aflojó ni se endureció", () => {
  const fila = { limite_centavos: 0, saldo_centavos: 100 };
  assert.equal(motivoSinValor("tarjeta", "limite", fila), "limite-en-cero");
  assert.equal(motivoSinValor("tarjeta", "saldo", fila), null);
  assert.equal(motivoSinValor("tarjeta", "tasa", fila), "campo-vacio");
  // Un saldo en cero NO es «sin valor»: sólo `limite` tiene la regla del cero.
  assert.equal(motivoSinValor("tarjeta", "saldo", { saldo_centavos: 0 }), null);
});

// ── (6) LA OTRA CATEGORÍA ES INALCANZABLE POR ESTA PUERTA, y se MIDE ──────────────
test("§CUARTA-PUERTA `campo-vacio` no llega acá hoy: lo ataja `valor-ausente` antes", () => {
  conDir((dir) => {
    tarjetaCon(dir, "Vaciavacia", 900);
    // De las dos categorías de `motivoSinValor`, por esta puerta sólo puede entrar
    // `limite-en-cero`: un valor vacío se rechaza ARRIBA (`valor-ausente`, cero escritura), así
    // que `set-*` no puede dejar un campo tocado y vacío. La rama se escribe fail-closed igual
    // —para la próxima categoría— y se DECLARA inalcanzable-hoy en vez de presentarse como la
    // cura de un caso vivo (misma honestidad que 0170 con `se_abre` y 0181 con las sub-páginas).
    for (const vacio of ["", " "]) {
      const r = mant(dir, "set-tarjeta", ["--etiqueta", "Vaciavacia", "--tasa", vacio, "--fuente", "estado-de-cuenta"]);
      assert.equal(r.code, 1, r.salida);
      assert.match(r.salida, /valor-ausente/);
      assert.doesNotMatch(r.salida, /MARCA NO ESCRITA/, "no llega a la cuarta puerta");
    }
    const c = campoDe(estado(dir), "Vaciavacia", "tasa");
    assert.equal(c.estado, "nunca-verificado");
    assert.equal(c.marcado, false);
  });
});
