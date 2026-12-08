// El catálogo de la entrevista (`SPEC-finanzas§asesor-A8`): cada pregunta mapea a una puerta que
// EXISTE en el código (o a una extensión declarada), las respuestas de cifra son `por-stdin` (D2),
// y el texto es vocabulario cerrado sin cifras ni nombres de emisor (D1).

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  BLOQUES, CATALOGO_TEXTOS, CLASES_DE_HUECO, CUESTIONARIO, EXTENSIONES, LA_SUBO, MAX_POR_BLOQUE, NO_TENEMOS,
  TIPOS_DE_SEGURO_PREGUNTADOS,
  RESPUESTAS_DE_CIFRA, TIPOS_DE_DECISION, TIPOS_DE_RESPUESTA, VOCABULARIO_DEL_CATALOGO, preguntaPorId,
} from "./cuestionario.mjs";
import { scanLine } from "../finance-recognizers.mjs";
import { PERFILES } from "../pdf-estado.mjs";
import { FORMA_DE_CLASE } from "../declaraciones.mjs";
import { PERFIL_SLOTS } from "../onboarding-proyeccion.mjs";
import { columnaDeCampo } from "../verificacion.mjs";
import { SUBCOMANDO } from "../plan-verificacion.mjs";
import { CAMPOS_INGRESO, CAMPOS_PRESTACION } from "../perfil-laboral.mjs";
import { CAMPOS_GASTO_FIJO, CAMPOS_EVENTO } from "../gasto-fijo.mjs";
import { CAMPOS_META } from "../meta.mjs";
import { CAMPOS_SEGURO, TIPOS_SEGURO, validarSeguro } from "../seguros.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");
const MANTENIMIENTO = readFileSync(join(RAIZ, "scripts/onboarding-mantenimiento.mjs"), "utf8");

/** Las banderas que `onboarding-mantenimiento` ACEPTA: su lista blanca, leída del fuente real. */
function banderasAceptadas() {
  const bloque = MANTENIMIENTO.match(/const BANDERAS = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(bloque, "no encontré la lista blanca BANDERAS de onboarding-mantenimiento");
  const literales = [...bloque[1].replace(/\/\/.*$/gm, "").matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);
  return new Set([
    ...literales,
    ...[CAMPOS_INGRESO, CAMPOS_PRESTACION, CAMPOS_GASTO_FIJO, CAMPOS_EVENTO, CAMPOS_META].flatMap((t) => Object.values(t).map((d) => d.bandera)).filter(Boolean),
  ]);
}
const ACEPTADAS = banderasAceptadas();
const existeSub = (sub) => MANTENIMIENTO.includes(`cmd === "${sub}"`);
const ENTIDAD_DE_SUB = Object.fromEntries(Object.entries(SUBCOMANDO).map(([e, s]) => [s, e]));

/** ¿Esta puerta existe hoy? Devuelve null si sí, o el motivo. */
function puertaInexistente(p) {
  if (p.tipo === "mantenimiento") {
    if (!existeSub(p.sub)) return `subcomando ${p.sub} no existe`;
    // Un campo por STDIN tiene que ser uno que la tabla de la entidad DECLARA por STDIN (hoy, el
    // objetivo de `set-meta`): sin bandera, la lista blanca no lo puede atestiguar.
    if (p.stdin != null && !(p.sub === "set-meta" && CAMPOS_META[p.stdin]?.stdin === true)) return `${p.sub} no lee ${p.stdin} por stdin`;
    if (!p.banderas.length && p.stdin == null) return `${p.sub} sin banderas`;
    for (const b of p.banderas) if (!ACEPTADAS.has(b)) return `--${b} no está en la lista blanca`;
    return null;
  }
  if (p.tipo === "declaracion") {
    if (!existeSub("set-declaracion")) return "set-declaracion no existe";
    return Object.hasOwn(FORMA_DE_CLASE, p.clase) ? null : `clase ${p.clase} no existe`;
  }
  if (p.tipo === "slot") {
    if (!existeSub("slot-set")) return "slot-set no existe";
    return Object.hasOwn(PERFIL_SLOTS, p.slot) ? null : `slot ${p.slot} no existe`;
  }
  if (p.tipo === "guion") {
    const ruta = join(RAIZ, p.guion);
    if (!existsSync(ruta)) return `${p.guion} no existe`;
    if (p.sub && !new RegExp(`^\\s+${p.sub}\\)`, "m").test(readFileSync(ruta, "utf8"))) return `${p.guion} no tiene ${p.sub}`;
    return null;
  }
  if (p.tipo === "extension") return Object.hasOwn(EXTENSIONES, p.id) ? null : `extensión ${p.id} no declarada`;
  return `tipo de puerta desconocido: ${p.tipo}`;
}

/** ¿Esta puerta escribe DINERO? (un `*_centavos`, una declaración en centavos, un slot de monto). */
function escribeDinero(p) {
  if (p.tipo === "mantenimiento") {
    if (p.stdin != null && p.sub === "set-meta" && CAMPOS_META[p.stdin]?.columna?.endsWith("_centavos")) return true;
    const entidad = ENTIDAD_DE_SUB[p.sub];
    return p.banderas.some((b) => String(columnaDeCampo(entidad, b.replace(/-/g, "_"))).endsWith("_centavos")
      || (entidad === "gasto_fijo" && CAMPOS_GASTO_FIJO[b.replace(/-/g, "_")]?.columna?.endsWith("_centavos")));
  }
  if (p.tipo === "declaracion") return FORMA_DE_CLASE[p.clase]?.unidad === "centavos";
  if (p.tipo === "slot") return /\.monto$/.test(p.slot);
  return false;
}

test("§A8-CAT · ids únicos en kebab, bloques, clases y tipos de vocabulario cerrado", () => {
  const ids = CUESTIONARIO.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, "un pregunta_id repetido");
  for (const p of CUESTIONARIO) {
    assert.match(p.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, p.id);
    assert.ok(BLOQUES.includes(p.bloque), `${p.id}: bloque ${p.bloque}`);
    assert.ok(CLASES_DE_HUECO.includes(p.clase), `${p.id}: clase ${p.clase}`);
    assert.ok(TIPOS_DE_RESPUESTA.includes(p.tipo), `${p.id}: tipo ${p.tipo}`);
    assert.ok(Number.isInteger(p.impacto) && p.impacto >= 1, `${p.id}: impacto`);
    if (p.tipo === "opcion" || p.tipo === "si-no") assert.ok(p.opciones?.length >= 2, `${p.id}: opción sin opciones`);
    assert.equal(preguntaPorId(p.id), p);
  }
  for (const b of BLOQUES) {
    assert.ok(CUESTIONARIO.filter((p) => p.bloque === b).length <= MAX_POR_BLOQUE, `el bloque ${b} no cabe en un sobre`);
  }
  assert.equal(MAX_POR_BLOQUE, 12, "D3: un bloque es de a lo más 12 preguntas");
});

test("§A8-PUERTA · cada pregunta mapea a una puerta que EXISTE o a una extensión declarada E1-E9", () => {
  for (const p of CUESTIONARIO) {
    assert.ok(p.puertas.length >= 1, `${p.id} no tiene puerta: no entra al catálogo`);
    for (const puerta of p.puertas) assert.equal(puertaInexistente(puerta), null, `${p.id}: ${puertaInexistente(puerta)}`);
  }
  for (const id of Object.keys(EXTENSIONES)) assert.match(id, /^E[1-9]$/);
  // Una extensión declarada que ninguna pregunta usa es una promesa sin consumidor.
  const usadas = new Set(CUESTIONARIO.flatMap((p) => p.puertas).filter((x) => x.tipo === "extension").map((x) => x.id));
  assert.deepEqual([...usadas].sort(), Object.keys(EXTENSIONES).sort());
});

test("§A8-PUERTA · el verificador de puertas NIEGA una puerta inventada (control no vacuo)", () => {
  assert.match(puertaInexistente({ tipo: "mantenimiento", sub: "set-seguro-falso", banderas: ["prima"] }), /no existe/);
  assert.match(puertaInexistente({ tipo: "mantenimiento", sub: "set-prestamo", banderas: ["dia-pago-x"] }), /lista blanca/);
  assert.match(puertaInexistente({ tipo: "declaracion", clase: "colchon-meses" }), /no existe/);
  assert.match(puertaInexistente({ tipo: "slot", slot: "perfil.riesgo" }), /no existe/);
  assert.match(puertaInexistente({ tipo: "guion", guion: "ops/perfil.sh", sub: "seguros" }), /no tiene/);
  assert.match(puertaInexistente({ tipo: "extension", id: "E7" }), /no declarada/);
  assert.match(puertaInexistente({ tipo: "mantenimiento", sub: "set-meta", banderas: [], stdin: "orden" }), /no lee orden por stdin/);
  assert.match(puertaInexistente({ tipo: "mantenimiento", sub: "set-evento", banderas: [], stdin: "target" }), /no lee target/);
});

test("§A8-D2 · el objetivo de una meta (set-meta, por STDIN) cuenta como DINERO: control no vacuo del test de abajo", () => {
  const p = preguntaPorId("gasto-grande-12-meses");
  assert.deepEqual([p.tipo, p.entidad, p.campo, p.puertas[0].sub, p.puertas[0].stdin], ["cifra", "meta", "target", "set-meta", "target"]);
  assert.equal(escribeDinero(p.puertas[0]), true);
  assert.equal(escribeDinero(preguntaPorId("gasto-grande-mes").puertas[0]), false);
});

test("§A8-D2 · toda puerta que escribe DINERO se pregunta como CIFRA y se contesta por stdin", () => {
  let conDinero = 0;
  for (const p of CUESTIONARIO) {
    if (p.puertas.some(escribeDinero)) {
      conDinero++;
      assert.equal(p.tipo, "cifra", `${p.id} escribe un monto y no es de tipo cifra: la cifra viajaría por el chat`);
    }
    if (p.tipo === "cifra") {
      assert.equal(p.cifra_por_stdin, true, p.id);
      // «no-tenemos» sólo en seguros (decisión del capitán 2026-10-07, PR 2): ver el test de abajo.
      assert.deepEqual(p.opciones, p.admite_no_tenemos ? [...RESPUESTAS_DE_CIFRA, NO_TENEMOS] : RESPUESTAS_DE_CIFRA,
        `${p.id}: el chat sólo dice «la tengo» o «la busco»`);
    } else {
      assert.equal(p.cifra_por_stdin, false, p.id);
    }
    if (TIPOS_DE_DECISION.includes(p.tipo)) assert.equal(p.puertas.some(escribeDinero), false, `${p.id}: decisión que escribe dinero`);
  }
  assert.ok(conDinero >= 4, "el control de dinero no mide nada si ninguna puerta escribe un monto");
  assert.deepEqual(RESPUESTAS_DE_CIFRA, ["la-tengo", "la-busco"]);
});

test("§A8-D1 · el texto del catálogo no lleva cifras, ni reconocedores, ni nombres de emisor", () => {
  const emisores = [...new Set(Object.keys(PERFILES).flatMap((k) => k.split("-")))]
    .filter((w) => !["generico", "débito", "crédito"].includes(w));
  assert.ok(emisores.length >= 4, "la lista de emisores salió vacía: la prueba no mediría nada");
  for (const t of CATALOGO_TEXTOS) {
    assert.doesNotMatch(t, /\d{3,}/, `cifra en el catálogo: ${t}`);
    assert.deepEqual(scanLine(t), [], `un reconocedor sensible muerde el catálogo: ${t}`);
    for (const e of emisores) assert.equal(t.toLowerCase().includes(e), false, `nombre de emisor «${e}» en el catálogo`);
  }
  assert.equal(CATALOGO_TEXTOS.size, new Set(CUESTIONARIO.flatMap((p) => [p.texto, p.porque])).size);
  for (const p of CUESTIONARIO) assert.ok(CATALOGO_TEXTOS.has(p.texto) && CATALOGO_TEXTOS.has(p.porque));
});

test("§A8-D1 · el vocabulario corto del catálogo no incluye el texto de las preguntas", () => {
  for (const t of CATALOGO_TEXTOS) assert.equal(VOCABULARIO_DEL_CATALOGO.has(t), false);
  for (const v of VOCABULARIO_DEL_CATALOGO) assert.match(v, /^[a-z0-9_]+(?:[-:][a-z0-9_]+)*$/, `«${v}» no es un valor corto cerrado`);
});

test("§A8-NT · «no-tenemos» lo admiten SÓLO las preguntas de seguro sin fila, junto a «la-subo», y escribe la AUSENCIA", () => {
  const conNo = CUESTIONARIO.filter((p) => p.admite_no_tenemos);
  assert.equal(conNo.length, TIPOS_DE_SEGURO_PREGUNTADOS.length);
  for (const p of CUESTIONARIO) {
    assert.equal(p.admite_no_tenemos, p.bloque === "seguros" && p.id.endsWith("-sin-dato"), `${p.id}: «no-tenemos» fuera de lugar`);
    assert.equal((p.opciones ?? []).includes(NO_TENEMOS), p.admite_no_tenemos, p.id);
    assert.equal((p.opciones ?? []).includes(LA_SUBO), p.admite_no_tenemos, p.id);
  }
  for (const p of conNo) {
    assert.deepEqual([p.tipo, p.opciones, p.no_tenemos], ["opcion", [NO_TENEMOS, LA_SUBO], { estado: "no-contratado" }], p.id);
    // lo que «no-tenemos» escribe es una fila que `validarSeguro` acepta (D-E (a): ausencia sin prima)
    const fila = Object.fromEntries(Object.entries({ ...p.no_tenemos, ...p.fijos }).map(([c, v]) => [CAMPOS_SEGURO[c].columna, v]));
    assert.deepEqual(validarSeguro(fila), { ok: true, errores: [] }, p.id);
  }
});

test("§DOC-6 · el bloque seguros pregunta por la PÓLIZA: ninguna pregunta pide la prima por el chat", () => {
  const seguros = CUESTIONARIO.filter((p) => p.bloque === "seguros");
  assert.deepEqual(seguros.map((p) => p.id), [
    ...TIPOS_DE_SEGURO_PREGUNTADOS.map((t) => `seguro-${t}-sin-dato`), "seguro-sin-poliza", "seguro-renovacion",
  ]);
  for (const p of seguros) {
    assert.notEqual(p.tipo, "cifra", `${p.id}: la cifra la trae el papel (§documentos-6)`);
    assert.equal(p.entidad, "seguro", p.id);
    assert.equal(p.clase, "documentos", p.id);
    assert.ok(p.puertas.some((x) => x.tipo === "guion" && x.guion === "ops/documentos.sh" && x.sub === "ordenar"), `${p.id}: sin el atajo que sube la póliza`);
    assert.match(p.texto, /«sh ops\/documentos\.sh ordenar»/, p.id);
  }
  for (const t of TIPOS_DE_SEGURO_PREGUNTADOS) {
    const p = preguntaPorId(`seguro-${t}-sin-dato`);
    assert.ok(TIPOS_SEGURO.has(t));
    assert.deepEqual([p.fijos, p.etiqueta_sugerida, p.puertas[0].sub], [{ tipo: t }, `seguro-${t}`, "set-seguro"]);
  }
  assert.deepEqual(["seguro-sin-poliza", "seguro-renovacion"].map((id) => preguntaPorId(id).tipo), ["accion", "accion"]);
});
