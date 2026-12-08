import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  aliasDeInstituciones, aliasConMotivo, acortarAlias, PRESUPUESTO_ALIAS,
  motivoQueDetiene, motivoTrasElOcr, comandoDeCarga, planDeCarga, itemDelPlan,
  lineasQueExceden, LIMITE_COLUMNAS, INVOCACION, MOTIVOS, VIA_OCR,
  comandoDeSenalamiento, INVOCACION_SENALAR, senalamientoPorPerfil, empatesPorMes,
} from "./plan-de-carga.mjs";
import { PERFILES } from "./pdf-estado.mjs";
import { resolverPerfil, politicaDeGenericoResuelto } from "./perfil-de-artefacto.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const doc = (o = {}) => {
  const d = {
    institucion: "bbva", periodo: "2026-01", ruta: "data/estados_cuenta/bbva/2026-01.pdf",
    legible: "texto", ingerido: false, ...o,
  };
  return { cuenta: d.institucion, ...d };
};

// ─── el alias: corto, estable, y fail-closed ante la colisión ────────────────

test("alias — el último segmento, tecleable: `_cuentas/santander` → santander, `amex/Amex2` → amex2", () => {
  const m = aliasDeInstituciones(["bbva", "amex/Amex2", "_cuentas/santander"]);
  assert.equal(m.get("bbva"), "bbva");
  assert.equal(m.get("amex/Amex2"), "amex2");
  assert.equal(m.get("_cuentas/santander"), "santander");
});

test("alias — DOS instituciones que derivan el mismo token suben a dos segmentos, no se elige una", () => {
  // El escalón de DESAMBIGUACIÓN sigue igual: alarga hasta que los alias sean distintos. Lo que
  // cambió es que después corre el de ACORTADO, así que lo que se fija acá es lo portante —dos
  // instituciones, dos alias distintos— y no la forma larga intermedia.
  const m = aliasDeInstituciones(["_cuentas/santander", "santander/santander"]);
  assert.equal(new Set(m.values()).size, 2, "dos instituciones, dos alias distintos");
  assert.ok([...m.values()].every((v) => v && v.length <= PRESUPUESTO_ALIAS), "y los dos caben");
});

test("alias — si ni dos segmentos alcanzan y la ruta entera no cabe, NO hay alias: se NIEGA con motivo", () => {
  // `a/x/santander` y `b/x/santander` empatan en 1 y en 2 segmentos ⇒ caen a su ruta entera, que
  // mide 13 y no cabe en el presupuesto. ANTES esto emitía una línea impegable y el CLI abortaba
  // el plan ENTERO; ahora se niega el alias de esas dos y el resto del plan sigue vivo.
  const m = aliasConMotivo(["a/x/santander", "b/x/santander"]);
  assert.equal(m.get("a/x/santander").alias, null);
  assert.equal(m.get("a/x/santander").motivo, "alias-no-cabe-en-la-terminal");
  assert.equal(m.get("b/x/santander").alias, null);
});

// ─── el escalón de ACORTADO (SPEC-F2§B11): el invariante nuevo, y sus dos negativas ──────────

test("acortar — es DETERMINISTA y PURO en el token: no mira qué más hay en el árbol", () => {
  // La condición que lo hace aceptable: el mismo nombre largo da SIEMPRE el mismo corto. Si
  // dependiera del conjunto, el alias de una carpeta cambiaría al agregar otra — y una línea
  // pegada la semana pasada cargaría otra cosa.
  assert.equal(acortarAlias("fiesta-rewards"), "fiesta");
  assert.equal(acortarAlias("fiesta-rewards"), acortarAlias("fiesta-rewards"), "estable entre llamadas");
  assert.equal(aliasDeInstituciones(["santander/Fiesta Rewards"]).get("santander/Fiesta Rewards"), "fiesta");
  assert.equal(
    aliasDeInstituciones(["santander/Fiesta Rewards", "bbva", "hsbc", "amex/Amex2"]).get("santander/Fiesta Rewards"),
    "fiesta", "el mismo alias con o sin vecinos",
  );
});

test("acortar — corta en el SEPARADOR, nunca a la mitad de una palabra; y lo que no cabe se niega", () => {
  // `superlargon` no es el nombre de nada, y dos carpetas distintas pueden truncar igual sin que
  // se note. Cuando no hay corte posible se devuelve null y el llamador lo NIEGA por su nombre.
  assert.equal(acortarAlias("a-b-c-d-e-f-g-h"), "a-b-c-d-e-f", "el prefijo de PALABRAS más largo que cabe");
  assert.equal(acortarAlias("superlargonombreunico"), null, "una sola palabra que no cabe no se trunca");
  assert.equal(acortarAlias("likeu"), "likeu", "lo que ya cabe no se toca");
  assert.ok(acortarAlias("a-b-c-d-e-f-g-h").length <= PRESUPUESTO_ALIAS);
});

test("acortar — FAIL-CLOSED: dos carpetas que acortan al MISMO alias no reciben NINGUNA", () => {
  // El peor fallo posible de este sistema es teclear un alias que responde por dos cuentas: la
  // ingesta entraría en la equivocada, en silencio. Ni siquiera se le da a "la primera".
  const m = aliasConMotivo(["santander/Fiesta Rewards Oro", "santander/Fiesta Rewards Platino"]);
  assert.equal(m.get("santander/Fiesta Rewards Oro").alias, null);
  assert.equal(m.get("santander/Fiesta Rewards Oro").motivo, "alias-ambiguo-al-acortar");
  assert.equal(m.get("santander/Fiesta Rewards Platino").alias, null);
  assert.equal(m.get("santander/Fiesta Rewards Platino").motivo, "alias-ambiguo-al-acortar");
});

test("acortar — un documento SIN alias no se ofrece, y el plan dice por qué (no se cae entero)", () => {
  const plan = planDeCarga({
    archivos: [
      doc({ institucion: "santander/Fiesta Rewards Oro", cuenta: "oro", periodo: "2026-01" }),
      doc({ institucion: "santander/Fiesta Rewards Platino", cuenta: "platino", periodo: "2026-01" }),
      doc({ institucion: "bbva", cuenta: "bbva", periodo: "2025-12" }),
    ],
  });
  assert.equal(plan.porMotivo["alias-ambiguo-al-acortar"], 2);
  assert.equal(plan.ingeribles.length, 1, "el resto del plan sigue vivo");
  assert.equal(plan.ingeribles[0].alias, "bbva");
  assert.ok(MOTIVOS["alias-ambiguo-al-acortar"], "el motivo tiene su explicación, como todos");
  assert.ok(MOTIVOS["alias-no-cabe-en-la-terminal"]);
  // TODO detenido tiene la MISMA forma, incluida `institucion`: es lo que deja agrupar por
  // perfil y por emisor (`senalamientoPorPerfil`, `empatesPorMes`). Un detenido con otra forma
  // se cae del agrupado en silencio, que es justo lo que esos agrupados vinieron a evitar.
  for (const d of plan.detenidos) {
    assert.ok(typeof d.institucion === "string" && d.institucion, `detenido sin institucion: ${d.motivo}`);
    assert.ok("cuenta" in d && "periodo" in d && "motivo" in d);
  }
});

test("acortar — el PRESUPUESTO sale de la línea más ancha que se emite, no de una constante", () => {
  // Si `INVOCACION` o la palabra `ocr` cambian de largo, el presupuesto cambia solo. Una
  // constante escrita a mano se separa del comando real, y la que se queda atrás emite una
  // línea impegable.
  const alMaximo = "x".repeat(PRESUPUESTO_ALIAS);
  assert.deepEqual(lineasQueExceden([comandoDeCarga({ alias: alMaximo, periodo: "2026-01", via: VIA_OCR })]), [],
    "un alias del tamaño exacto del presupuesto TIENE que caber");
  const unoMas = "x".repeat(PRESUPUESTO_ALIAS + 1);
  assert.equal(lineasQueExceden([comandoDeCarga({ alias: unoMas, periodo: "2026-01", via: VIA_OCR })]).length, 1,
    "y uno más, no — el presupuesto está justo en el borde");
});

test("alias — un choque TARDÍO (nivel 2 contra nivel 1 ya repartido) tampoco pasa", () => {
  // `x/santander` y `y/santander` empatan ⇒ suben a `x-santander`/`y-santander`. Si además
  // existe una carpeta literalmente llamada `x_santander`, su nivel 1 es `x-santander`.
  const m = aliasDeInstituciones(["x/santander", "y/santander", "x_santander"]);
  assert.equal(new Set(m.values()).size, 3, "tres instituciones, tres alias distintos");
});

// ─── el guard de columnas: una línea que no se puede pegar no es un plan ─────

test("guard — la línea de un emisor real entra en la terminal del capitán", () => {
  const cmd = comandoDeCarga({ alias: "bbva", periodo: "2025-12" });
  assert.equal(cmd, "sh ops/cargar.sh bbva 2025-12");
  assert.equal(cmd.length, 29);
  assert.deepEqual(lineasQueExceden([cmd]), []);
});

test("guard — SABOTAJE: alargar el prefijo tira el guard (no es decorativo)", () => {
  const largo = `${INVOCACION}-que-nadie-va-a-poder-pegar-nunca mas 2025-12`;
  assert.equal(lineasQueExceden([largo]).length, 1);
  assert.ok(lineasQueExceden([largo])[0].largo > LIMITE_COLUMNAS);
});

test("guard — un alias que cayó a su ruta entera puede NO caber, y eso se dice, no se esconde", () => {
  const cmd = comandoDeCarga({ alias: "_cuentas/santander/captacion", periodo: "2026-03" });
  assert.equal(lineasQueExceden([cmd]).length, 1);
});

// ─── qué se ofrece y qué no: los MISMOS guards que corre la ingesta ──────────

test("detiene — sin mes en el nombre no hay --periodo que emitir", () => {
  assert.equal(motivoQueDetiene({ periodo: null, legible: "texto", institucion: "bbva" }), "sin-periodo-en-el-nombre");
});

test("detiene — un PDF de IMAGEN no se ofrece: --ocr JAMÁS se activa solo", () => {
  assert.equal(motivoQueDetiene({ periodo: "2026-01", legible: "imagen", institucion: "bbva" }), "de-imagen");
});

test("detiene — legibilidad no medida (sin pdftotext) tampoco se ofrece", () => {
  assert.equal(motivoQueDetiene({ periodo: "2026-01", legible: "?", institucion: "bbva" }), "legibilidad-desconocida");
});

test("detiene — `_cuentas/santander` YA tiene lector, pero sus estados son de IMAGEN: siguen sin ofrecerse", () => {
  // Recibo 0113: el lector de `santander-débito` nació, así que este emisor deja de detenerse
  // por `perfil-sin-lector-de-movimientos`. La predicción tiene que coincidir con el guard
  // REAL de ingesta-pdf.mjs, no con su recuerdo:
  const inst = "_cuentas/santander";
  assert.equal(typeof resolverPerfil({ institucion: inst }).perfil.esMovimiento, "function");
  assert.equal(motivoQueDetiene({ periodo: "2026-01", legible: "texto", institucion: inst }), null);
  // PERO los estados reales de esta cuenta son PDFs de IMAGEN, y `de-imagen` se evalúa ANTES.
  // Que el lector exista NO abre esa puerta: `--ocr` sigue sin activarse solo, así que el plan
  // de `ops/cargar.sh` sigue sin ofrecerlos. Es la línea que separa "se puede leer" de "se
  // carga sin que nadie lo pida", y no se movió acá.
  assert.equal(motivoQueDetiene({ periodo: "2026-01", legible: "imagen", institucion: inst }), "de-imagen");
});

test("detiene — un perfil sin totales entraría sin aserción de saldo ⇒ no se ofrece", () => {
  // Emisor SINTÉTICO a propósito: los reales ya declaran todos su bloque (ver `sinPerfil`).
  const inst = "bancomer/tarjeta-sintetica";
  assert.equal(motivoQueDetiene({ periodo: "2026-01", legible: "texto", institucion: inst }), "perfil-sin-asercion");
  assert.equal(resolverPerfil({ institucion: inst }).asertivo, false);
  assert.equal(politicaDeGenericoResuelto(), "rechazo", "si la política cambia, este motivo deja de aplicar");
});

test("SPEC-F2§H1 — hsbc YA NO lo detiene el perfil: tiene bloque de totales Y silueta de fila", () => {
  // Éste es el bloqueo que el lector de §H1 cierra. El motivo fue migrando con la verdad:
  // `perfil-sin-asercion` hasta que nació su bloque de totales, `perfil-sin-lector-de-
  // movimientos` hasta que nació su silueta, y hoy ninguno — lo único que le queda es ser de
  // IMAGEN, que es lo que el carril del OCR atiende (ver el test del carril, más abajo).
  assert.equal(resolverPerfil({ institucion: "hsbc" }).asertivo, true);
  assert.equal(typeof PERFILES.hsbc.esMovimiento, "function");
  assert.equal(motivoQueDetiene({ periodo: "2026-01", legible: "texto", institucion: "hsbc" }), null);
});

test("`perfil-sin-lector-de-movimientos` ya no tiene emisor REAL, y su explicación se conserva", () => {
  // Con el lector de hsbc puesto, NINGÚN perfil registrado se queda sin silueta de fila — ésa
  // es la buena noticia de esta tanda. El motivo sigue vivo donde SIEMPRE fue el guard de
  // verdad (`extraerMovimientos`, probado en pdf-estado.test.mjs con un perfil sintético), así
  // que `MOTIVOS` conserva su explicación: es este plan el que dejó de poder predecirlo.
  for (const [clave, perfil] of Object.entries(PERFILES)) {
    assert.equal(typeof perfil.esMovimiento, "function", `${clave} sin silueta de fila`);
  }
  assert.ok(MOTIVOS["perfil-sin-lector-de-movimientos"], "la explicación no se borra con el testigo");
});

test("ofrece — bbva y amex, los dos asertivos y con lector, sí se ofrecen", () => {
  for (const inst of ["bbva", "amex", "amex/Amex2"]) {
    assert.equal(motivoQueDetiene({ periodo: "2026-01", legible: "texto", institucion: inst }), null, inst);
    assert.equal(typeof PERFILES[resolverPerfil({ institucion: inst }).perfilId].esMovimiento, "function");
  }
});

test("todo motivo emitido tiene su explicación declarada (un kebab suelto enseña a ignorar la línea)", () => {
  const plan = planDeCarga({
    archivos: [
      doc({ periodo: null }),
      doc({ periodo: "2026-02", legible: "imagen" }),
      doc({ periodo: "2026-03", legible: "?" }),
      // `_cuentas/santander` salió de esta lista al nacer su lector (recibo 0113): con
      // `legible:"texto"` ya es INGERIBLE, y lo que lo detiene de verdad es `de-imagen`, que
      // la segunda fila de arriba ya cubre. `MOTIVOS` conserva la explicación de
      // `perfil-sin-lector-de-movimientos` porque el guard REAL de la ingesta lo sigue
      // emitiendo para un emisor sin calibrar — este plan es quien dejó de predecirlo.
      doc({ institucion: "_cuentas/santander", cuenta: "_cuentas/santander", periodo: "2026-01", legible: "imagen" }),
      // `hsbc` salió de esta lista al nacer su LECTOR DE FILAS (SPEC-F2§H1): con
      // `legible:"texto"` ya es INGERIBLE. El testigo de `perfil-sin-asercion` es el mismo
      // SINTÉTICO que usa el bloque de señalar, y por el mismo motivo: ya no queda un emisor
      // real sin totales, y un guard sin testigo es un guard que nadie vuelve a poner rojo.
      doc({ institucion: "bancomer/tarjeta-sintetica", cuenta: "bancomer/tarjeta-sintetica", periodo: "2026-01" }),
      doc({ periodo: "2026-04", ruta: "a.pdf" }), doc({ periodo: "2026-04", ruta: "b.pdf" }),
    ],
  });
  assert.deepEqual(plan.ingeribles, [], "ninguno de estos seis se ofrece");
  for (const d of plan.detenidos) assert.ok(MOTIVOS[d.motivo], `motivo sin explicación: ${d.motivo}`);
  assert.equal(plan.porMotivo["dos-archivos-mismo-mes"], 2, "los DOS del mes empatado se detienen, no uno");
});

// ─── el plan ────────────────────────────────────────────────────────────────

test("plan — lo ya INGERIDO no vuelve a ofrecerse (ni cuenta como trabajo pendiente)", () => {
  const plan = planDeCarga({
    archivos: [doc({ periodo: "2026-01", ingerido: true }), doc({ periodo: "2026-02" })],
  });
  assert.equal(plan.ingeribles.length, 1);
  assert.equal(plan.ingeribles[0].periodo, "2026-02");
  assert.equal(plan.detenidos.length, 0);
});

test("plan — todas las líneas emitidas entran en la terminal", () => {
  const plan = planDeCarga({
    archivos: ["2025-10", "2025-11", "2025-12", "2026-01"].map((p) =>
      doc({ periodo: p, ruta: `data/estados_cuenta/bbva/${p}.pdf` })),
  });
  assert.equal(plan.ingeribles.length, 4);
  assert.deepEqual(lineasQueExceden(plan.ingeribles.map((i) => i.comando)), []);
});

test("plan — el ORDEN es estable (cuenta, después mes): un plan que se reordena hay que releerlo entero", () => {
  const a = planDeCarga({ archivos: [doc({ periodo: "2026-03" }), doc({ periodo: "2026-01" }), doc({ periodo: "2026-02" })] });
  assert.deepEqual(a.ingeribles.map((i) => i.periodo), ["2026-01", "2026-02", "2026-03"]);
});

test("plan — el perfil que emite es el que la ingesta va a resolver, no uno declarado acá", () => {
  const plan = planDeCarga({ archivos: [doc({ institucion: "amex/Amex2", cuenta: "amex/Amex2" })] });
  assert.equal(plan.ingeribles[0].perfilId, resolverPerfil({ institucion: "amex/Amex2" }).perfilId);
  assert.equal(plan.ingeribles[0].perfilId, "amex");
});

// ─── el resolutor que consume ops/cargar.sh ─────────────────────────────────

test("plan-item — (alias, mes) devuelve EL documento, con su ruta e institución reales", () => {
  const plan = planDeCarga({ archivos: [doc({ periodo: "2025-12", ruta: "data/estados_cuenta/bbva/2025-12.pdf" })] });
  const r = itemDelPlan(plan, { alias: "bbva", periodo: "2025-12" });
  assert.equal(r.ok, true);
  assert.equal(r.item.institucion, "bbva");
  assert.equal(r.item.ruta, "data/estados_cuenta/bbva/2025-12.pdf");
});

test("plan-item — el alias se compara EXACTO: nada de coincidencia parcial entre cuentas", () => {
  const plan = planDeCarga({
    archivos: [
      doc({ institucion: "_cuentas/bbva", cuenta: "_cuentas/bbva", periodo: "2026-01" }),
      doc({ institucion: "bbva/oro", cuenta: "bbva/oro", periodo: "2026-01" }),
    ],
  });
  // `bbva` NO es alias de ninguna de las dos (una es `bbva` de `_cuentas/bbva`… salvo colisión).
  const r = itemDelPlan(plan, { alias: "bbv", periodo: "2026-01" });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "alias-sin-nada-que-cargar");
});

test("plan-item — un mes que no está NOMBRA los que sí, en vez de no cargar nada en silencio", () => {
  const plan = planDeCarga({ archivos: [doc({ periodo: "2025-12" }), doc({ periodo: "2026-01" })] });
  const r = itemDelPlan(plan, { alias: "bbva", periodo: "2026-07" });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "mes-sin-nada-que-cargar");
  assert.deepEqual(r.mesesDeEseAlias, ["2025-12", "2026-01"]);
});

test("plan-item — un mes mal escrito se RECHAZA, no se busca a ciegas", () => {
  const plan = planDeCarga({ archivos: [doc({ periodo: "2025-12" })] });
  assert.equal(itemDelPlan(plan, { alias: "bbva", periodo: "2025-13" }).motivo, "periodo-invalido");
  assert.equal(itemDelPlan(plan, { alias: "bbva", periodo: "dic" }).motivo, "periodo-invalido");
  assert.equal(itemDelPlan(plan, { alias: "", periodo: "2025-12" }).motivo, "alias-ausente");
});

test("plan-item — un documento DETENIDO no es resoluble: el plan no ofrece lo que la ingesta rechaza", () => {
  const inst = "bancomer/tarjeta-sintetica"; // testigo sintético: ya no hay emisor real sin totales
  const plan = planDeCarga({ archivos: [doc({ institucion: inst, cuenta: inst, periodo: "2026-01" })] });
  const m = aliasDeInstituciones([inst]).get(inst);
  assert.equal(itemDelPlan(plan, { alias: m, periodo: "2026-01" }).ok, false);
});

// ─── leak-safe ──────────────────────────────────────────────────────────────

test("leak-safe — lo que el plan MUESTRA (cuenta, mes, motivo) nunca trae un nombre de archivo", () => {
  const plan = planDeCarga({
    archivos: [doc({ periodo: null, ruta: "data/estados_cuenta/bbva/DETALLE-SECRETO-4321.pdf" })],
  });
  const mostrado = JSON.stringify(plan.detenidos);
  assert.ok(!mostrado.includes("SECRETO"), "la ruta no sale por `detenidos`");
  // `institucion` es la CARPETA (metadato, igual que `cuenta`), no un nombre de archivo: es la
  // llave con la que se agrupan los detenidos por perfil/emisor.
  assert.deepEqual(Object.keys(plan.detenidos[0]).sort(), ["cuenta", "institucion", "motivo", "periodo"]);
});

// ─── el carril del OCR ──────────────────────────────────────────────────────
//
// Lo que estos tests fijan como CONTRATO EJECUTABLE: (1) el modo OCR existe y sale con su
// línea pegable; (2) NO se activa solo — no hay default, no es un respaldo cuando la capa de
// texto falla, y no es alcanzable sin escribir la palabra; (3) no aparece dentro de `todo`.
// Ni un PDF real se abre acá: todo entra como metadatos sintéticos.

const imagen = (o = {}) => doc({ legible: "imagen", institucion: "_cuentas/santander", cuenta: "_cuentas/santander", ...o });

test("ocr — un PDF de imagen que sólo necesita el OCR sale con su línea, y la línea entra en la terminal", () => {
  const plan = planDeCarga({ archivos: [imagen({ periodo: "2026-01" })] });
  assert.equal(plan.ingeribles.length, 0, "no se ingiere tal cual: eso no cambió");
  assert.equal(plan.porOcr.length, 1);
  assert.equal(plan.porOcr[0].comando, "sh ops/cargar.sh ocr santander 2026-01");
  assert.deepEqual(lineasQueExceden([plan.porOcr[0].comando]), [], "una línea impegable reintroduce el defecto");
  // El perfil que emite es el que la ingesta va a resolver, igual que en el carril de texto.
  assert.equal(plan.porOcr[0].perfilId, resolverPerfil({ institucion: "_cuentas/santander" }).perfilId);
});

test("ocr — el documento SIGUE detenido y con su motivo: la puerta se suma, no reemplaza al bloqueo", () => {
  // Un plan que moviera los de imagen a "ingeribles" diría que se cargan solos. Se cuentan
  // en los dos lados a propósito: hoy NO entran, y ahora se sabe por dónde entrarían.
  const plan = planDeCarga({ archivos: [imagen({ periodo: "2026-01" })] });
  assert.equal(plan.detenidos.length, 1);
  assert.equal(plan.detenidos[0].motivo, "de-imagen");
  assert.equal(plan.porMotivo["de-imagen"], 1);
});

test("ocr — NO SE ACTIVA SOLO: sin la vía escrita, un documento de imagen es irresoluble", () => {
  // Ésta es la línea que la tarea no podía cruzar. `via` default = "pegar", y las dos listas
  // son disjuntas: no hay camino desde el carril de siempre hasta un documento de imagen.
  const plan = planDeCarga({ archivos: [imagen({ periodo: "2026-01" })] });
  const sinVia = itemDelPlan(plan, { alias: "santander", periodo: "2026-01" });
  assert.equal(sinVia.ok, false, "el OCR se alcanzó sin pedirlo");
  assert.equal(sinVia.motivo, "alias-sin-nada-que-cargar");
  // Y CON la vía escrita, sí resuelve — el mismo documento, por la puerta que se pidió.
  const conVia = itemDelPlan(plan, { alias: "santander", periodo: "2026-01", via: VIA_OCR });
  assert.equal(conVia.ok, true);
  assert.equal(conVia.item.ruta, "data/estados_cuenta/bbva/2026-01.pdf");
});

test("ocr — al revés también: pedirle OCR a un PDF que YA tiene capa de texto se RECHAZA", () => {
  // Cambiar una lectura exacta por una aproximada no lo puede ofrecer la herramienta, ni
  // siquiera cuando lo piden. El carril del OCR contiene SÓLO documentos de imagen.
  const plan = planDeCarga({ archivos: [doc({ periodo: "2025-12" })] });
  assert.equal(plan.porOcr.length, 0);
  assert.equal(itemDelPlan(plan, { alias: "bbva", periodo: "2025-12", via: VIA_OCR }).ok, false);
  assert.equal(itemDelPlan(plan, { alias: "bbva", periodo: "2025-12" }).ok, true);
});

test("ocr — una vía inventada se rechaza NOMBRADA, jamás cae a la de siempre", () => {
  const plan = planDeCarga({ archivos: [doc({ periodo: "2025-12" })] });
  for (const via of ["OCR!", "forzar", "", null]) {
    assert.equal(itemDelPlan(plan, { alias: "bbva", periodo: "2025-12", via }).motivo, "via-invalida", String(via));
  }
});

test("ocr — la puerta se abre SÓLO cuando el OCR es lo único que falta (el testigo es sintético)", () => {
  // Un documento de imagen cuyo perfil NO declara totales termina en el mismo rechazo aunque se
  // rasterice, así que ofrecerle una línea sería mandarlo a gastar una corrida para nada — y
  // enseñaría que "el OCR no funciona" cuando lo que falla es otra cosa.
  const inst = "bancomer/tarjeta-sintetica";
  assert.equal(motivoTrasElOcr({ periodo: "2026-01", institucion: inst }), "perfil-sin-asercion");
  assert.equal(motivoTrasElOcr({ periodo: "2026-01", institucion: "_cuentas/santander" }), null);
  const plan = planDeCarga({ archivos: [imagen({ institucion: inst, cuenta: inst, periodo: "2026-01" })] });
  assert.equal(plan.porOcr.length, 0);
  assert.equal(plan.detenidos[0].motivoTrasElOcr, "perfil-sin-asercion");
  assert.equal(plan.porMotivoTrasElOcr["perfil-sin-asercion"], 1);
});

test("SPEC-F2§H1 — hsbc YA recibe su línea de OCR (antes lo paraba el lector de filas)", () => {
  // El otro lado del mismo hecho, y el que este lector cierra: los 9 estados de HSBC salían
  // `perfil-sin-lector-de-movimientos` tras el OCR y por eso NO recibían línea. El rechazo era
  // CORRECTO — lo que faltaba era el lector, y `motivoTrasElOcr` lo dice sin que nadie toque
  // este carril. Es el mismo movimiento que hicieron las tarjetas Santander en §B11.
  assert.equal(motivoTrasElOcr({ periodo: "2026-01", institucion: "hsbc" }), null);
  const plan = planDeCarga({ archivos: [imagen({ institucion: "hsbc", cuenta: "hsbc", periodo: "2026-01" })] });
  assert.equal(plan.porOcr.length, 1);
  assert.equal(plan.porOcr[0].comando, "sh ops/cargar.sh ocr hsbc 2026-01");
  assert.deepEqual(lineasQueExceden(plan.porOcr.map((p) => p.comando)), []);
});

test("SPEC-F2§B11 — las tarjetas Santander YA reciben su línea de OCR (antes las paraba el perfil)", () => {
  // Éste es el bloqueo que el lector cierra: los 21 estados salían `perfil-sin-asercion`
  // porque `santander-crédito` caía a `generico`. El rechazo era CORRECTO — lo que faltaba
  // era el lector, y `motivoTrasElOcr` lo dice sin que nadie toque este carril.
  for (const inst of ["santander/likeu", "santander/Fiesta Rewards", "santander/Unique Rewards"]) {
    assert.equal(motivoTrasElOcr({ periodo: "2026-01", institucion: inst }), null, inst);
  }
  const plan = planDeCarga({
    archivos: [imagen({ institucion: "santander/likeu", cuenta: "santander/likeu", periodo: "2026-01" })],
  });
  assert.equal(plan.porOcr.length, 1);
  assert.equal(plan.porOcr[0].comando, "sh ops/cargar.sh ocr likeu 2026-01");
  assert.deepEqual(lineasQueExceden([plan.porOcr[0].comando]), [], "una línea impegable reintroduce el defecto");
  // sigue contado en `detenidos` con su motivo intacto: lo que gana es una PUERTA, no un pase.
  assert.equal(plan.detenidos.length, 1);
  assert.equal(plan.detenidos[0].motivo, "de-imagen");
});

test("ocr — `motivoTrasElOcr` NO es una segunda lista de guards: corre los MISMOS con capa de texto", () => {
  // Un guard nuevo en `motivoQueDetiene` tiene que aplicar a los dos carriles sin tocar nada.
  for (const inst of ["bbva", "amex", "hsbc", "_cuentas/santander"]) {
    assert.equal(
      motivoTrasElOcr({ periodo: "2026-01", institucion: inst }),
      motivoQueDetiene({ periodo: "2026-01", legible: "texto", institucion: inst }), inst,
    );
  }
  // Y el OCR no inventa un mes: sin periodo en el nombre no hay `--periodo` que emitir.
  assert.equal(motivoTrasElOcr({ periodo: null, institucion: "_cuentas/santander" }), "sin-periodo-en-el-nombre");
});

test("ocr — un mes que YA tiene un archivo con capa de texto no se ofrece por OCR", () => {
  // Leer el texto siempre gana sobre una lectura. Abrir las dos puertas para el mismo mes
  // sería invitar a elegir la peor, y encima duplicaría el mes en el ledger.
  const inst = "_cuentas/santander";
  const plan = planDeCarga({
    archivos: [
      doc({ institucion: inst, cuenta: inst, periodo: "2026-01", ruta: "a.pdf" }),
      imagen({ periodo: "2026-01", ruta: "b-escaneado.pdf" }),
    ],
  });
  assert.equal(plan.ingeribles.length, 1, "el de texto sí se ofrece, tal cual");
  assert.equal(plan.porOcr.length, 0);
  assert.equal(plan.porMotivoTrasElOcr["ya-hay-uno-con-capa-de-texto"], 1);
});

test("ocr — DOS imágenes del mismo mes tampoco: el plan no elige cuál, igual que en el carril de texto", () => {
  const plan = planDeCarga({
    archivos: [imagen({ periodo: "2026-01", ruta: "a.pdf" }), imagen({ periodo: "2026-01", ruta: "b.pdf" })],
  });
  assert.equal(plan.porOcr.length, 0);
  assert.equal(plan.porMotivoTrasElOcr["dos-archivos-mismo-mes"], 2, "los DOS, no uno");
});

test("ocr — todo `motivoTrasElOcr` emitido tiene su explicación declarada", () => {
  const plan = planDeCarga({
    archivos: [
      imagen({ institucion: "hsbc", cuenta: "hsbc", periodo: "2026-01" }),
      imagen({ periodo: "2026-02", ruta: "a.pdf" }), imagen({ periodo: "2026-02", ruta: "b.pdf" }),
    ],
  });
  const emitidos = Object.keys(plan.porMotivoTrasElOcr);
  assert.ok(emitidos.length, "el fixture tiene que emitir alguno o el test no prueba nada");
  for (const m of emitidos) assert.ok(MOTIVOS[m], `motivo sin explicación: ${m}`);
});

test("ocr — leak-safe: el detenido sigue sin llevar la ruta, ni con su motivo tras el OCR", () => {
  const inst = "bancomer/tarjeta-sintetica";
  const plan = planDeCarga({
    archivos: [imagen({ institucion: inst, cuenta: inst, periodo: "2026-01", ruta: "data/estados_cuenta/x/DETALLE-SECRETO-4321.pdf" })],
  });
  const mostrado = JSON.stringify(plan.detenidos);
  assert.ok(!mostrado.includes("SECRETO"));
  assert.deepEqual(Object.keys(plan.detenidos[0]).sort(), ["cuenta", "institucion", "motivoTrasElOcr", "motivo", "periodo"].sort());
});

// ─── señalar por PERFIL y duplicados por EMISOR+MES ───────────────────────────
//
// El último tramo: un detenido no alcanzaba con su motivo, le faltaba el CAMINO. Los de
// `perfil-sin-asercion` se agrupan por el perfil que les falta (señalar es por perfil, no por
// documento), y los de `dos-archivos-mismo-mes` se nombran por emisor y mes para que el capitán
// mire la carpeta y desempate. Ninguna línea emitida elige entre dos archivos del mismo mes.

// El testigo de `perfil-sin-asercion` fue `hsbc` hasta que nació su bloque de totales
// (SPEC-F2§H1), y después `santander/likeu` hasta que nació el suyo (SPEC-F2§B11). Ya NO queda
// un emisor REAL sin totales — que es la buena noticia de las dos tandas — así que el testigo
// pasa a ser uno SINTÉTICO. El motivo sigue vivo en `motivoQueDetiene` y tiene que seguir
// probado: un guard sin testigo es un guard que nadie vuelve a poner rojo.
const sinPerfil = (o = {}) => imagen({ institucion: "bancomer/tarjeta-sintetica", cuenta: "bancomer/tarjeta-sintetica", ...o });

test("señalar — la línea es `ver <banco>`, una por PERFIL, y entra en la terminal", () => {
  assert.equal(comandoDeSenalamiento({ emisor: "hsbc" }), "sh ops/dev/senalar-ocr.sh ver hsbc");
  assert.ok(comandoDeSenalamiento({ emisor: "santander" }).length <= LIMITE_COLUMNAS, "santander es el banco más largo");
  assert.deepEqual(lineasQueExceden([comandoDeSenalamiento({ emisor: "santander" })]), []);
});

test("señalar — los detenidos por perfil-sin-asercion se AGRUPAN por el perfil que falta, no por documento", () => {
  // 29 de hsbc (un perfil) + 14 de santander-crédito (otro perfil) = DOS renglones, no 43.
  const detenidos = [
    ...Array.from({ length: 29 }, (_, i) => ({ cuenta: "hsbc", institucion: "hsbc", periodo: `2026-0${(i % 9) + 1}`, motivo: "de-imagen", motivoTrasElOcr: "perfil-sin-asercion" })),
    ...Array.from({ length: 14 }, (_, i) => ({ cuenta: "santander/likeu", institucion: "santander/likeu", periodo: `2026-0${(i % 7) + 1}`, motivo: "de-imagen", motivoTrasElOcr: "perfil-sin-asercion" })),
  ];
  const s = senalamientoPorPerfil(detenidos);
  assert.equal(s.length, 2, "un puñado de perfiles, no un documento por renglón");
  // Ordenado por cuánto desbloquea: hsbc (29) antes que santander-crédito (14).
  assert.deepEqual(s.map((e) => e.perfil), ["hsbc", "santander-crédito"]);
  assert.equal(s[0].desbloquea, 29);
  assert.equal(s[0].comando, "sh ops/dev/senalar-ocr.sh ver hsbc");
  assert.equal(s[1].desbloquea, 14);
  // El emisor es el BANCO con el que ops/dev/senalar-ocr.sh encuentra la carpeta, no la clave del lector.
  assert.equal(s[1].emisor, "santander");
  assert.equal(s[1].comando, "sh ops/dev/senalar-ocr.sh ver santander");
});

test("señalar — el motivo DIRECTA (texto) también cuenta: un perfil sin totales para a texto e imagen igual", () => {
  const detenidos = [
    { cuenta: "hsbc", institucion: "hsbc", periodo: "2026-01", motivo: "perfil-sin-asercion" },
    { cuenta: "hsbc", institucion: "hsbc", periodo: "2026-02", motivo: "de-imagen", motivoTrasElOcr: "perfil-sin-asercion" },
  ];
  const s = senalamientoPorPerfil(detenidos);
  assert.equal(s.length, 1);
  assert.equal(s[0].desbloquea, 2, "texto e imagen del mismo perfil suman");
});

test("señalar — un motivo que NO es perfil-sin-asercion no aparece en el agrupamiento", () => {
  const s = senalamientoPorPerfil([
    { cuenta: "x", institucion: "x", periodo: "2026-01", motivo: "sin-periodo-en-el-nombre" },
    { cuenta: "x", institucion: "x", periodo: "2026-01", motivo: "de-imagen", motivoTrasElOcr: "dos-archivos-mismo-mes" },
  ]);
  assert.deepEqual(s, []);
});

test("duplicados — salen nombrados por EMISOR y MES, no como un número sin salida", () => {
  const plan = planDeCarga({
    archivos: [imagen({ periodo: "2026-01", ruta: "a.pdf" }), imagen({ periodo: "2026-01", ruta: "b.pdf" })],
  });
  assert.equal(plan.duplicados.length, 1);
  assert.deepEqual(plan.duplicados[0], { emisor: "santander", mes: "2026-01", n: 2 });
});

test("duplicados — el plan NO elige cuál: el empate queda como VISIBILIDAD, sin línea que ingiera", () => {
  const plan = planDeCarga({
    archivos: [imagen({ periodo: "2026-01", ruta: "a.pdf" }), imagen({ periodo: "2026-01", ruta: "b.pdf" })],
  });
  // Ninguna de las DOS listas que emiten comandos (ingeribles/porOcr) ofrece un documento del
  // mes empatado, y el agrupamiento por duplicados no lleva comando — sólo emisor, mes y n.
  assert.equal(plan.ingeribles.length, 0);
  assert.equal(plan.porOcr.length, 0);
  assert.deepEqual(Object.keys(plan.duplicados[0]).sort(), ["emisor", "mes", "n"]);
});

test("duplicados — la cuenta cuadra a la vista: 4 entran + 29 señalar + 14 desempatar", () => {
  const plan = planDeCarga({
    archivos: [
      ...["2025-12", "2026-01", "2026-02", "2026-04"].map((p) => doc({ periodo: p })), // 4 bbva de texto
      ...Array.from({ length: 29 }, (_, i) => sinPerfil({ periodo: `2026-0${(i % 9) + 1}`, ruta: `hsbc-${i}.pdf` })),
      ...Array.from({ length: 14 }, (_, i) => imagen({ periodo: `2026-0${(i % 7) + 1}`, ruta: `dup-${i}.pdf` })),
    ],
  });
  assert.equal(plan.ingeribles.length, 4);
  const senalar = plan.senalar.reduce((a, s) => a + s.desbloquea, 0);
  const dup = plan.duplicados.reduce((a, d) => a + d.n, 0);
  assert.equal(senalar, 29);
  assert.equal(dup, 14);
  assert.equal(4 + senalar + dup, 47, "la cuenta cierra sin sumar de cabeza");
});

test("duplicados — un mes empatado entre TEXTO e IMAGEN no se ofrece por OCR, y el empate se nombra", () => {
  const plan = planDeCarga({
    archivos: [
      doc({ institucion: "_cuentas/santander", cuenta: "_cuentas/santander", periodo: "2026-01", ruta: "a.pdf" }),
      imagen({ periodo: "2026-01", ruta: "b-escaneado.pdf" }),
    ],
  });
  assert.equal(plan.ingeribles.length, 1, "el de texto sí se ofrece");
  assert.equal(plan.porOcr.length, 0);
  assert.equal(plan.porMotivoTrasElOcr["ya-hay-uno-con-capa-de-texto"], 1);
});

// ─── el cableado: `ops/cargar.sh` y el CLI, leídos como texto ────────────────

const GUION = readFileSync(join(RAIZ, "ops", "cargar.sh"), "utf8");
const CLI = readFileSync(join(RAIZ, "scripts", "cargar.mjs"), "utf8");

/**
 * Lo que CORRE, sin los comentarios. Estas aserciones preguntan por lo que el archivo HACE, y
 * un comentario que dice "acá NO se pasa --ocr" contiene literalmente `--ocr`: sin esto, la
 * frase que explica el guard es lo que lo pone rojo, y la salida obvia es borrar la frase.
 */
const sinComentarios = (txt, marca) => txt.split("\n")
  .map((l) => l.replace(new RegExp(`\\s*${marca}.*$`), ""))
  .filter((l) => l.trim()).join("\n");

test("ops/cargar.sh · el modo OCR existe, y la palabra viaja como argumento POSICIONAL", () => {
  // Una bandera `--ocr` se pega al final de cualquier línea vieja del historial sin releerla;
  // `ocr` al principio obliga a escribir la línea entera. El cableado es texto: se lee.
  assert.match(GUION, /if \[ "\$A" = "ocr" \]; then/);
  assert.match(GUION, /VIA="--ocr"/);
  assert.match(GUION, /sh ops\/cargar\.sh ocr <emisor> <YYYY-MM>/);
});

test("ops/cargar.sh · `todo` NO puede correr el OCR — la tanda no lo menciona ni de casualidad", () => {
  // La garantía de fondo es ESTRUCTURAL: `todo` le pasa una vía vacía al lote. La única
  // llamada con `--ocr` vive en el despacho separado que exige las palabras `ocr todo`.
  const tanda = sinComentarios(GUION.slice(GUION.indexOf("  todo)"), GUION.indexOf("  -h|--help|ayuda)")), "#");
  assert.ok(tanda.length > 20, "no encontré el bloque de la tanda");
  assert.match(tanda, /todo\)\s+cargar_lote ""/);
  assert.ok(!tanda.includes("ocr"), "`todo` menciona OCR");
  assert.ok(!tanda.includes("$VIA"), "`todo` arrastra la vía");
});

test("ops/cargar.sh · `ocr <sub> <mes>` NO puede caer en un subcomando: se despacha ANTES del case", () => {
  // `ocr todo 2026-01` tomaría `todo` como emisor y correría la tanda entera. El despacho
  // temprano es lo que lo impide, y su orden respecto del `case` es la propiedad.
  const despacho = GUION.indexOf('if [ -n "$VIA" ]; then\n  cargar_uno');
  const caso = GUION.indexOf('case "$A" in');
  // Se afirma que EXISTE antes de afirmar que va primero: `indexOf` de lo que no está devuelve
  // -1, y -1 es menor que cualquier índice — borrar el guard entero habría pasado el test.
  assert.notEqual(despacho, -1, "no encontré el despacho temprano del carril del OCR");
  assert.notEqual(caso, -1, "no encontré el despacho por subcomando");
  assert.ok(despacho < caso, "el carril del OCR tiene que resolverse antes del despacho por subcomando");
});

test("scripts/cargar.mjs · los dos TSV son carriles disjuntos y la vía se escribe", () => {
  const bloque = sinComentarios(CLI.slice(CLI.indexOf("if (args.tsv) {"), CLI.indexOf("console.log(`cargar — plan de carga")), "//");
  assert.ok(bloque.length > 60, "no encontré el bloque del TSV");
  assert.match(bloque, /args\.ocr \? plan\.porOcr : plan\.ingeribles/,
    "sin --ocr tienen que salir sólo los ingeribles; con --ocr, sólo porOcr");
  assert.match(GUION, /mapa plan --tsv \$_via > "\$TSV"/,
    "el lote tiene que pedirle al plan el carril que el capitán escribió");
});

test("ops/cargar.sh · `ocr todo` es explícito, corto y conserva una ingesta por documento", () => {
  const comando = "sh ops/cargar.sh ocr todo";
  assert.ok(comando.length <= LIMITE_COLUMNAS, `${comando} no cabe en la terminal`);
  assert.match(GUION, /if \[ "\$\{2:-\}" = "todo" \]; then[\s\S]*LOTE_OCR="1"/,
    "el lote OCR no está detrás de las dos palabras explícitas");
  assert.match(GUION, /if \[ -n "\$LOTE_OCR" \]; then\s+cargar_lote "--ocr"/,
    "el despacho explícito no conserva la vía OCR");
  const lote = sinComentarios(GUION.slice(GUION.indexOf("cargar_lote()"), GUION.indexOf("# El lote OCR sólo existe")), "#");
  assert.match(lote, /while IFS=.*read -r ALIAS MES FILE INST PERF/);
  assert.match(lote, /SALIDA=\$\(ingerir --file "\$FILE" --institucion "\$INST" --periodo "\$MES" \$_via 2>&1\)/,
    "cada documento tiene que pasar por su propia invocación de ingesta");
  assert.ok(!lote.includes("--force"), "el lote no puede forzar un documento");
});

test("scripts/cargar.mjs · las líneas del OCR pasan por el MISMO guard de columnas", () => {
  // Dos listas con dos límites se atrasan, y la que se atrasa emite lo impegable.
  assert.match(CLI, /lineasQueExceden\(\[\.\.\.plan\.ingeribles, \.\.\.plan\.porOcr\]/);
  // Y las de SEÑALAR también: son igual de pegables y se parten igual.
  assert.match(CLI, /\.concat\(plan\.senalar\.map\(\(s\) => s\.comando\)\)/);
});

// ─── separar las dos cuentas DISUELVE el empate, no lo desempata ─────────────
//
// El guard "el plan NO elige cuál" se queda tal cual: lo que cambia es que deja de tener
// nada que elegir. Los 14 documentos detenidos por `dos-archivos-mismo-mes` no eran dos
// archivos peleando por un mes — eran dos CUENTAS compartiendo carpeta, y aun eligiendo
// archivo, ingerirlas bajo la misma institución habría mezclado las dos series en el
// ledger. Metadatos sintéticos: siete meses inventados, cero PDFs, cero cifras.

const MESES = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07"];
const CARPETA_JUNTAS = "_cuentas/santander";
const CARPETAS_SEPARADAS = ["_cuentas/santander/captacion", "_cuentas/santander/corriente"];

test("ANTES — dos cuentas en la misma carpeta empatan CADA mes, y el plan detiene los dos", () => {
  const plan = planDeCarga({
    archivos: MESES.flatMap((p, i) => ["a", "b"].map((c) => doc({
      institucion: CARPETA_JUNTAS, cuenta: CARPETA_JUNTAS, periodo: p, ruta: `${c}${i}.pdf`,
    }))),
  });
  assert.equal(plan.ingeribles.length, 0);
  assert.equal(plan.porMotivo["dos-archivos-mismo-mes"], 14, "los 14, con el guard funcionando");
});

test("DESPUÉS — con una carpeta por cuenta, `dos-archivos-mismo-mes` DESAPARECE de los 14", () => {
  const plan = planDeCarga({
    archivos: MESES.flatMap((p, i) => CARPETAS_SEPARADAS.map((inst) => doc({
      institucion: inst, cuenta: inst, periodo: p, ruta: `${inst}/${i}.pdf`,
    }))),
  });
  assert.equal(plan.ingeribles.length, 14, "cada (institución, mes) tiene UN archivo: no hay qué elegir");
  assert.equal(plan.porMotivo["dos-archivos-mismo-mes"], undefined);
  assert.equal(plan.detenidos.length, 0);
  // Y son DOS series, no una: el ledger las registra por institución.
  assert.equal(new Set(plan.ingeribles.map((i) => i.institucion)).size, 2);
});

test("DESPUÉS — el guard NO se relajó: dos archivos de la MISMA cuenta siguen empatando", () => {
  // Lo que se disolvió es la ambigüedad de raíz, no la regla. Si mañana bajan dos veces el
  // mismo mes de la misma cuenta, el plan sigue sin elegir cuál.
  const inst = CARPETAS_SEPARADAS[0];
  const plan = planDeCarga({
    archivos: ["a.pdf", "b.pdf"].map((r) => doc({ institucion: inst, cuenta: inst, periodo: "2026-01", ruta: r })),
  });
  assert.equal(plan.ingeribles.length, 0);
  assert.equal(plan.porMotivo["dos-archivos-mismo-mes"], 2);
});

test("DESPUÉS — las dos carpetas dan alias DISTINTOS y los dos ENTRAN en la terminal", () => {
  // El nombre de la carpeta es lo que el capitán teclea, así que su largo es un requisito,
  // no estética: con `cuenta-corriente` la línea del OCR mide 45 columnas y el plan
  // ABORTARÍA —con razón— por el nombre de una carpeta.
  const m = aliasDeInstituciones([...CARPETAS_SEPARADAS, "santander/likeu", "bbva", "amex/Amex2"]);
  const alias = CARPETAS_SEPARADAS.map((i) => m.get(i));
  assert.equal(new Set(alias).size, 2, "dos cuentas con el mismo alias ingieren en la equivocada, en silencio");
  for (const a of alias) {
    for (const via of ["pegar", VIA_OCR]) {
      const linea = comandoDeCarga({ alias: a, periodo: "2026-01", via });
      assert.deepEqual(lineasQueExceden([linea]), [], `${linea} (${linea.length} col > ${LIMITE_COLUMNAS})`);
    }
  }
});

test("DESPUÉS — separar la carpeta NO movió el LECTOR: las dos siguen leyéndose igual", () => {
  // Es lo que vuelve esto un movimiento de archivos y no una migración: `claveDePerfil`
  // resuelve las cuentas por su 2º segmento, así que un 3ero no la toca. Dos cuentas del
  // mismo banco son el mismo producto y comparten plantilla; lo que las separa es su
  // IDENTIDAD, no su lector.
  const claves = CARPETAS_SEPARADAS.map((i) => resolverPerfil({ institucion: i }).perfilId);
  assert.equal(new Set(claves).size, 1);
  assert.equal(claves[0], resolverPerfil({ institucion: CARPETA_JUNTAS }).perfilId);
  // Y el plan emite ese mismo perfil, no uno declarado acá.
  const plan = planDeCarga({ archivos: CARPETAS_SEPARADAS.map((i) => doc({ institucion: i, cuenta: i })) });
  for (const i of plan.ingeribles) assert.equal(i.perfilId, claves[0]);
});

test("DESPUÉS — `plan-item` resuelve cada cuenta por su alias, sin coincidencia parcial", () => {
  const plan = planDeCarga({
    archivos: CARPETAS_SEPARADAS.map((i) => doc({ institucion: i, cuenta: i, periodo: "2026-03", ruta: `${i}/x.pdf` })),
  });
  const m = aliasDeInstituciones(CARPETAS_SEPARADAS);
  for (const inst of CARPETAS_SEPARADAS) {
    const r = itemDelPlan(plan, { alias: m.get(inst), periodo: "2026-03" });
    assert.equal(r.ok, true, inst);
    assert.equal(r.item.institucion, inst, "el alias tiene que devolver SU cuenta, no la otra");
  }
});
