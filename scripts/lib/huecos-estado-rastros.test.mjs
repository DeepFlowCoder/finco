// Tests of `huecos-estado`, continued from `huecos-estado.test.mjs`: the breakdown by class, the entity and
// trail lines of the plan and of `ops/verificar.sh`, and the origin of each mark.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  GLOSA_DE_CONTADOR, ROTULO_CONTADOR, estadoEstructurado, rastroDeContador, FALTANTES_SIN_CLASE,
  ROTULO_DE_ESTADO, rastroDeFaltantes, ROTULO_DESGLOSE_RESUMEN, desgloseDeClases, desgloseDeResumen,
  rastrosDeHuecos, rastroDeMarca,
} from "./huecos-estado.mjs";
import {
  CAMPOS, SIMBOLO_DE_ESTADO, FUENTES, DEPENDENCIAS as DEPENDENCIAS_DE_PRUEBA, confianzaDeSalida, estadoDeCampo,
  estadoDeConfianza, estadoDeEntidad, indexar, resumen,
} from "./verificacion.mjs";
import { RAIZ, MIGRATIONS, HOY, paginaDeLaApp, modeloDePrueba, campoDe, ledgerSintetico, correr, conDir, bloquesDelTexto, correrOps, caraOps } from "../../tests/herramientas/huecos-estado-ayudas.mjs";

// ─────────────────────────────────────────────────────────────────────────────
// §DESGLOSE — LA CABECERA DECÍA CUÁNTOS FALTAN Y NO DE QUÉ CLASE ERAN (recibo 0194)
//
// Es el defecto de 0187/0188/0189 sobre el OTRO contador de la misma página: `resumen()`, el
// que escribe el subtítulo. MEDIDO con tres ledgers idénticos salvo por POR QUÉ su único campo
// no está verificado: 1 cara de 3 en las dos pantallas.
// ─────────────────────────────────────────────────────────────────────────────

/** Un resumen con UN faltante de la clase pedida, de la forma que `resumen()` produce. */
const resumenDeUno = (motivo) => ({
  total: 1, verificados: 0, huecos: 1, por_motivo: { [motivo]: 1 },
});

test("§DESGLOSE EL PUNTO — el mismo conteo con tres clases da TRES frases distintas", () => {
  const caras = ["vencido", "solo-declarado", "nunca-verificado"].map((m) => desgloseDeResumen(resumenDeUno(m)));
  assert.equal(new Set(caras).size, 3, `un hueco caducado y uno que nadie miró no son el mismo hueco: ${caras}`);
  // Y cada una dice el glifo Y la palabra, como la leyenda de la pantalla y la terminal.
  for (const m of ["vencido", "solo-declarado", "nunca-verificado"]) {
    const f = desgloseDeResumen(resumenDeUno(m));
    assert.ok(f.includes(SIMBOLO_DE_ESTADO[m]), `${m} sin glifo: ${f}`);
    assert.ok(f.includes(ROTULO_DE_ESTADO[m]), `${m} sin palabra: ${f}`);
  }
  // El rótulo lleva el TOTAL: una composición que no dice de cuántos habla no se puede cruzar.
  assert.equal(desgloseDeResumen(resumenDeUno("vencido")),
    `${ROTULO_DESGLOSE_RESUMEN} (1): 1 ${SIMBOLO_DE_ESTADO.vencido} ${ROTULO_DE_ESTADO.vencido}`);
});

test("§DESGLOSE UNA SOLA REDACCIÓN: el tablero y el resumen comparten `desgloseDeClases`", () => {
  // `rastroDeFaltantes` es la compuerta de confianza MÁS esta frase; nada más. Sobre TODO
  // tablero `no-confiable` las dos tienen que decir exactamente lo mismo.
  const { porEntidad } = modeloDePrueba();
  const confs = Object.keys(DEPENDENCIAS_DE_PRUEBA).map((s) => confianzaDeSalida(s, porEntidad));
  const rojos = confs.filter((c) => estadoDeConfianza(c) === "no-confiable");
  assert.ok(rojos.length > 0, "el fixture depende de que algún tablero salga no-confiable");
  for (const c of rojos) {
    assert.equal(rastroDeFaltantes(c), desgloseDeClases(c),
      `si divergen, la zona 1 y la cabecera dicen dos cosas del mismo hecho (${c.salida})`);
  }
  // Y lo ÚNICO que `rastroDeFaltantes` agrega es la compuerta: con otro estado, calla.
  for (const c of confs.filter((x) => estadoDeConfianza(x) !== "no-confiable")) {
    assert.equal(rastroDeFaltantes(c), "", `${c.salida} no afirma que le falten campos`);
  }
  // Y el resumen la compone con el MISMO cuerpo, sólo con su propio rótulo delante.
  const r = resumenDeUno("vencido");
  assert.ok(desgloseDeResumen(r).endsWith(desgloseDeClases({ por_motivo: r.por_motivo, n_faltan: 1 })),
    "el cuerpo tiene que ser el mismo texto, no uno parecido");
});

test("§DESGLOSE LEE LAS DOS FORMAS del mismo número (contrato `huecos` · crudo `faltantes`)", () => {
  const por_motivo = { vencido: 1, "nunca-verificado": 2 };
  const contrato = desgloseDeResumen({ total: 5, verificados: 2, huecos: 3, por_motivo });
  const crudo = desgloseDeResumen({
    total: 5, verificados: 2, por_motivo,
    faltantes: [{ motivo: "vencido" }, { motivo: "nunca-verificado" }, { motivo: "nunca-verificado" }],
  });
  assert.equal(contrato, crudo, "`huecos` ES `faltantes.length`: leer los dos no es tener dos definiciones");
  assert.ok(contrato.includes("(3)"), contrato);
});

test("§DESGLOSE FAIL-CLOSED hacia lo DECLARADO sin `por_motivo`, y CALLADO con cero huecos", () => {
  // La cabecera ya AFIRMA que faltan N: callarse ahí dejaría la afirmación sin composición.
  assert.ok(desgloseDeResumen({ total: 3, verificados: 1, huecos: 2 }).includes(FALTANTES_SIN_CLASE));
  // Con CERO huecos no hay nada que componer y la frase de arriba ya lo dice.
  assert.equal(desgloseDeResumen({ total: 3, verificados: 3, huecos: 0, por_motivo: {} }), "");
  assert.equal(desgloseDeResumen(null), "");
  assert.equal(desgloseDeResumen({ total: 0, verificados: 0, huecos: 0, por_motivo: {} }), "");
});

test("§DESGLOSE un desglose que no cubre su propio total lo DICE", () => {
  const f = desgloseDeResumen({ total: 9, verificados: 4, huecos: 5, por_motivo: { vencido: 2 } });
  assert.ok(f.includes("3 sin clase declarada"), `media clasificación es la forma de no clasificar: ${f}`);
});

test("§DESGLOSE el contrato del paso 1 publica `resumen.por_motivo`, y cubre `huecos`", () => {
  const m = modeloDePrueba();
  const est = estadoEstructurado({ porEntidad: m.porEntidad, todos: m.todos, hoy: HOY });
  const pm = est.resumen.por_motivo;
  assert.ok(pm && typeof pm === "object", "sin la clave la cara cae al camino fail-closed");
  const suma = Object.values(pm).reduce((a, b) => a + b, 0);
  assert.equal(suma, est.resumen.huecos, "el desglose tiene que cubrir exactamente su total");
  // El fixture tiene una marca CADUCADA y una SÓLO DECLARADA: las dos clases están vivas acá.
  assert.equal(pm["vencido"], 1);
  assert.equal(pm["solo-declarado"], 1);
});

test("§DESGLOSE NO se puede componer restando: `vencidos` y `declarados` SE SUPERPONEN", () => {
  // Una marca `declarado` que además CADUCÓ es vencida Y sólo-declarada: los dos conteos viejos
  // cuentan PROPIEDADES y `por_motivo` cuenta CLASES. Ésta es la medición que justifica no
  // re-derivarlos (y que `huecos − vencidos − declarados` puede dar un número NEGATIVO).
  const idx = indexar([
    { entidad: "tarjeta", etiqueta: "Sint", campo: "saldo", fuente: "declarado", verificado_en: "2025-09-20" },
  ]);
  const filas = estadoDeEntidad("tarjeta",
    [{ etiqueta: "Sint", saldo_centavos: 1, limite_centavos: 2, tasa: "3", corte: 4, pago: 5, cat: null, cat_supuesto: null }],
    idx, HOY);
  const c = filas[0].campos.find((x) => x.campo === "saldo");
  assert.ok(c.vencido && c.solo_declarado, "el fixture depende de que el campo sea las DOS cosas");
  const r = resumen(filas);
  assert.equal(estadoDeCampo(c), "vencido", "la cascada elige una clase, no dos");
  const suma = Object.values(r.por_motivo).reduce((a, b) => a + b, 0);
  assert.equal(suma, r.faltantes.length, "`por_motivo` cubre los faltantes exactamente una vez");
  assert.ok(r.vencidos + r.declarados > r.por_motivo["vencido"],
    "si dejaran de superponerse, la advertencia de la cabecera de `resumen` sobra");
});

test("§DESGLOSE el ORDEN es el de `ESTADOS_DE_CAMPO` y lo desconocido sale DESPUÉS", () => {
  const f = desgloseDeResumen({
    total: 9, verificados: 0, huecos: 9,
    por_motivo: { "no-acordado": 1, "nunca-verificado": 3, vencido: 2, "solo-declarado": 3 },
  });
  const pos = (s) => f.indexOf(s);
  assert.ok(pos(ROTULO_DE_ESTADO.vencido) < pos(ROTULO_DE_ESTADO["solo-declarado"]), f);
  assert.ok(pos(ROTULO_DE_ESTADO["solo-declarado"]) < pos(ROTULO_DE_ESTADO["nunca-verificado"]), f);
  assert.ok(pos("no-acordado") > pos(ROTULO_DE_ESTADO["nunca-verificado"]),
    `el vocabulario abierto sale con su kebab, al final: ${f}`);
  assert.ok(!f.includes("sin clase declarada"), `cubre su total: ${f}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// §PLAN-ENTIDAD · EL PLAN DE LA TERMINAL DICE DE QUÉ ES CADA HUECO (recibo 0195)
//
// La ASIMETRÍA que lo encontró, contada: la identidad de un hueco tiene TRES partes y son SEIS
// las superficies que la nombran. Cinco lo hacían —`verificar listar` en su columna de entidad,
// `plan-item` en su segunda columna, `ops/verificar.sh` en su primer renglón, y las dos
// pantallas desde 0180/0181— y la SEXTA, `listar --plan`, dibujaba dos de las tres.
//
// Y es la superficie donde se ELIGE: el `n` que el capitán pega lo decide mirando esa lista.
// Cuando cinco superficies del mismo motor dicen un hecho y una no, la que no es la sospechosa.
// ─────────────────────────────────────────────────────────────────────────────

test("CLI · §PLAN-ENTIDAD el plan nombra la entidad de CADA hueco, cruzado contra el contrato", async () => {
  await conDir("huecos-plan-ent-", async (dir) => {
    const { ruta, centinelas } = await ledgerSintetico(dir);
    const plan = correr(["listar", "--plan"], ruta);
    assert.equal(plan.code, 0, plan.err);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloques = bloquesDelTexto(plan.out);
    assert.equal(bloques.length, est.plan.huecos.length,
      `un bloque por hueco: ${bloques.length} de ${est.plan.huecos.length}`);
    // BLOQUE POR BLOQUE contra el CONTRATO, que es la otra salida del mismo motor: el número
    // que abre el bloque tiene que llevar la entidad de ESE hueco, no la del vecino.
    let vioEntidades = new Set();
    for (const b of bloques) {
      const n = Number(b[0].trim().split(/\s+/)[0]);
      const h = est.plan.huecos.find((x) => x.n === n);
      assert.ok(h, `el plan abre un bloque con un número que el contrato no tiene: ${n}`);
      assert.match(b.join("\n"), new RegExp(`entidad: ${h.entidad}$`, "m"),
        `el bloque #${n} tiene que decir su entidad (${h.entidad})`);
      vioEntidades.add(h.entidad);
    }
    assert.ok(vioEntidades.size >= 3,
      `el ledger sintético tiene que rendir huecos de varias entidades: ${[...vioEntidades]}`);
    // Y sigue sin rendir un valor: la línea nueva es vocabulario del modelo.
    for (const c of centinelas) assert.ok(!plan.out.includes(c), `el plan filtró un valor: ${c}`);
  });
});

test("§PLAN-ENTIDAD las SEIS superficies que nombran la identidad la nombran todas", () => {
  // Control por SINTAXIS sobre las cinco que no son el plan (el plan lo mide el test de arriba y
  // los de `plan-verificacion.test.mjs`). El defecto que caza: una superficie nueva —o una
  // reescritura de una vieja— que vuelva a callar la entidad sin que nada se ponga rojo.
  const leer = (p) => readFileSync(join(RAIZ, p), "utf8");
  // (1) la terminal de `listar`: su columna de entidad.
  assert.match(leer("scripts/verificar.mjs"), /e\.entidad\.padEnd\(/);
  // (2) `plan-item`: la entidad es su segunda columna.
  assert.match(leer("scripts/verificar.mjs"), /plan-item[\s\S]*?\bentidad\b/);
  // (3) el guion que ESCRIBE: su primer renglón.
  assert.match(leer("ops/verificar.sh"), /hueco \$N: \$ENTIDAD/);
  // (4) y (5) la pantalla de la app (recibo 0319): el renglón y el grupo dicen la cosa con su NOMBRE.
  const app = leer("scripts/lib/app-local/pantallas/huecos.mjs");
  assert.match(app, /const sujeto = \(h\) => `\$\{h\.etiqueta\} · \$\{nombreDeEntidad\(h\.entidad\)\}`;/);
  assert.match(app, /<h3>\$\{esc\(g\.etiqueta\)\} <span class="meta">· \$\{esc\(nombreDeEntidad\(g\.entidad\)\)\}/);
  // (6) el plan: la línea vive UNA vez, en `renglonesDeHueco`, y las tres secciones la piden.
  const pv = leer("scripts/lib/plan-verificacion.mjs");
  assert.equal((pv.match(/^ *`       entidad: \$\{h\.entidad\}`,$/gm) || []).length, 1,
    "la línea de entidad se escribe UNA vez, no una por sección");
  assert.equal((pv.match(/renglonesDeHueco\(h, rastros\)/g) || []).length, 3,
    "las TRES secciones del plan piden el renglón compartido, con sus rastros");
});

// ─────────────────────────────────────────────────────────────────────────────
// §RASTRO-PLAN · EL BLOQUE DEL PLAN DICE DE CUÁNDO ES SU MARCA (recibo 0196)
//
// La asimetría que lo encontró, contada: `rastroDeMarca` tenía DOS superficies (las dos
// pantallas) mientras el hecho que afirma —«hubo marca»— lo afirman CUATRO. Y la que faltaba es la
// única donde el capitán ELIGE el número que va a pegar, con la sección B ATESTIGUANDO.
//
// Acá se mide EN VIVO, contra el cableado real, y cruzado contra `listar --json`: el contrato dice
// `verificado_en` de cada campo, y el bloque de su hueco tiene que decir ESA fecha y no la del
// vecino. Es el mismo instrumento de §PLAN-ENTIDAD, con otro hecho.
// ─────────────────────────────────────────────────────────────────────────────

/** Un ledger con DOS marcas de la MISMA clase y EDADES muy distintas, más DOS contadores —
 *  uno AGOTADO. Con una sola edad no se distingue «dice la fecha» de «dice algo» (0182). */
async function ledgerConMarcasYContadores(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Reciente", 1, 111111, null, null, null, null, "b", "s1");
  t.run("Vieja", 1, 111111, null, null, null, null, "b", "s1");
  const p = db.prepare("INSERT INTO prestamo (etiqueta, monto_centavos, tasa, plazo, sesion_id) VALUES (?,?,?,?,?)");
  p.run("Plazo Corrido", null, null, 36, "s1");
  p.run("Plazo Fresco", null, null, 36, "s1");
  const v = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
  v.run("tarjeta", "Reciente", "saldo", "estado-de-cuenta", "2026-07-15");   // vencido, ~2 meses
  v.run("tarjeta", "Vieja", "saldo", "estado-de-cuenta", "2024-12-31");      // vencido, ~20 meses
  v.run("prestamo", "Plazo Corrido", "plazo", "declarado", "2021-05-01");    // contador AGOTADO
  v.run("prestamo", "Plazo Fresco", "plazo", "declarado", "2025-09-01");     // contador que camina
  db.close();
  // ⚠ `plazo restante` SALIÓ DE ESTA LISTA EL 2026-09-21 (recibo 0203), y el motivo es exacto:
  // se eligió como proxy de «el contador no nombra el plazo guardado», pero resulta ser
  // **`CAMPOS.prestamo.plazo` palabra por palabra** — o sea el SOSTÉN declarado del campo, un
  // literal del código idéntico para todo préstamo del mundo. Desde que el plan y el guion lo
  // imprimen, un centinela global sobre esa cadena mide la prosa del repo, no una fuga. Lo que
  // queda son valores del MODELO (el saldo y la clave derivada), y la afirmación que reemplaza
  // al proxy es más fuerte y está en cada test: esa frase sólo puede aparecer en el renglón del
  // sostén, jamás en el del contador (`SOSTEN_DEL_PLAZO` abajo).
  return { ruta, centinelas: ["111111", "1111.11", "restantes"] };
}

/** La frase de `CAMPOS.prestamo.plazo`: un literal del código, NO un valor. Se mide dónde puede
 *  aparecer (el renglón del sostén) y dónde no (el del contador, que redacta `rastroDeContador`). */
const SOSTEN_DEL_PLAZO = "plazo restante";

/** La SECCIÓN del plan, recortada: `listar --plan` imprime primero el `listar` entero, y ahí ya
 *  vive el renglón del contador por campo — medir sobre la salida completa daría un verde por el
 *  vecino (la trampa de §MAPA-VACUO y de la zona 2b, del lado del texto). */
const seccionDelPlan = (salida) => salida.slice(salida.indexOf("\nplan: "));

test("CLI · §RASTRO-PLAN cada bloque dice la FECHA de SU marca, cruzado contra el contrato", async () => {
  await conDir("huecos-plan-rastro-", async (dir) => {
    const { ruta, centinelas } = await ledgerConMarcasYContadores(dir);
    const r = correr(["listar", "--plan"], ruta);
    assert.equal(r.code, 0, r.err);
    const plan = seccionDelPlan(r.out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloques = bloquesDelTexto(plan);
    assert.equal(bloques.length, est.plan.huecos.length);
    // Los huecos cuyo campo YA TIENE marca: los únicos que pueden decir una fecha.
    const campoDe = (h) => est.entidades
      .find((e) => e.entidad === h.entidad && e.etiqueta === h.etiqueta)
      ?.campos.find((c) => c.campo === h.campo);
    const conMarca = est.plan.huecos.filter((h) => campoDe(h)?.marcado === true);
    assert.ok(conMarca.length >= 4, `el ledger tiene que rendir huecos CON marca: ${conMarca.length}`);
    for (const h of conMarca) {
      const c = campoDe(h);
      const b = bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n).join("\n");
      assert.match(b, new RegExp(`^ {7}marca actual — fuente: ${c.fuente} · marcado el ${c.verificado_en}\\b`, "m"),
        `el bloque #${h.n} (${h.entidad}.${h.campo}, ${h.motivo}) tiene que decir de cuándo es su marca:\n${b}`);
    }
    // Y DOS `vencido` de edades muy distintas dejan de salir iguales, quitando el ordinal y el nombre.
    const cara = (etq) => {
      const h = conMarca.find((x) => x.etiqueta === etq && x.campo === "saldo");
      return bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n)
        .map((l) => l.replace(/^ {2} *\d+ {2}/, "  N  ").replaceAll(etq, "ETQ").replace(/verificar\.sh \d+/, "verificar.sh N"))
        .join("\n");
    };
    assert.notEqual(cara("Reciente"), cara("Vieja"),
      "dos `vencido` de dos meses y de veinte salen byte a byte iguales");
    // El contador AGOTADO se dice; el que camina, no.
    const bloqueDe = (etq) => {
      const h = est.plan.huecos.find((x) => x.etiqueta === etq && x.campo === "plazo");
      return bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n).join("\n");
    };
    assert.match(bloqueDe("Plazo Corrido"), /^ {7}cuenta regresiva — AGOTADO \(/m);
    assert.ok(!bloqueDe("Plazo Fresco").includes("AGOTADO"));
    // Y el plan sigue sin rendir un valor.
    for (const c of centinelas) assert.ok(!plan.includes(c), `el plan filtró ${c}`);
    for (const l of plan.split("\n").filter((x) => x.includes("cuenta regresiva"))) {
      assert.ok(!/\b(36|24)\b/.test(l), `el renglón del contador nombró el plazo: ${l}`);
      assert.ok(!l.includes(SOSTEN_DEL_PLAZO), `el contador no redacta el sostén: ${l}`);
    }
  });
});

test("§RASTRO-PLAN las redacciones son UNA, y el CLI las pide en vez de escribirlas", () => {
  const leer = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  // (1) El CLI compone por `rastrosDeHuecos` y no arma ni una de las dos frases a mano.
  const cli = leer("scripts/verificar.mjs");
  assert.match(cli, /rastrosDeHuecos\(plan\.huecos, todos\)/);
  // (la sección D de documentos sin leer viaja como OTRA opción del mismo objeto: los rastros siguen ahí)
  assert.match(cli, /lineasPlan\(plan, \{ rastros(, [^}]*)? \}\)/);
  assert.ok(!cli.includes("marca actual"), "el CLI no escribe el rótulo: lo escribe el plan");
  assert.ok(!cli.includes("rastroDeMarca("), "el CLI no redacta la marca: la redacta `rastrosDeHuecos`");
  // (2) `marca actual — ` se escribe en DOS sitios y los dos son un RENDER (la pantalla hermana y
  //     el plan): es un RÓTULO de alcance, no la frase, y la frase (`rastroDeMarca`) vive una vez.
  assert.ok(leer("scripts/lib/plan-verificacion.mjs").includes("marca actual —"), "el plan dibuja el rótulo");
  // (3) Y `rastroDeMarca` tiene UNA definición, acá, con las pantallas re-exportándola.
  const est = leer("scripts/lib/huecos-estado.mjs");
  assert.equal((est.match(/export function rastroDeMarca\(/g) || []).length, 1);
  for (const p of ["scripts/lib/cierre-de-huecos.mjs", "scripts/lib/acciones/huecos.mjs", "scripts/lib/app-local/pantallas/huecos.mjs"]) {
    assert.equal((leer(p).match(/function rastroDeMarca\(/g) || []).length, 0, `${p} no la define: la pide`);
  }
});

test("§RASTRO-PLAN la familia de la marca y del contador vive en UN módulo, y el acto la pide de ahí", async () => {
  const est = await import("./huecos-estado.mjs");
  for (const n of ["frescuraDeMarca", "rastroDeMarca", "marcaDeHueco", "marcasDeHuecos", "contadorDeHueco", "contadoresDeHuecos"]) {
    assert.equal(typeof est[n], "function", `${n} vive en huecos-estado.mjs`);
  }
  const acto = readFileSync(join(RAIZ, "scripts", "lib", "acciones", "huecos.mjs"), "utf8");
  assert.match(acto, /marcasDeHuecos, contadoresDeHuecos, TABLERO_SIN_TABLERO,\n\} from "\.\.\/huecos-estado\.mjs";/);
});

// ─────────────────────────────────────────────────────────────────────────────
// §RASTRO-OPS · LA SÉPTIMA Y ÚLTIMA SUPERFICIE: `ops/verificar.sh`, la que ESCRIBE
//
// El hueco que el recibo 0196 dejó DECLARADO SIN MEDIR: «que el renglón que `ops/verificar.sh`
// imprime alcance no está medido». Medido acá, y no alcanzaba.
//
// Ese guion imprime `hueco N: <entidad> / <etiqueta>` y `campo: <campo>` — las TRES partes de la
// identidad, que es lo que el recibo 0195 le reconoció— y NADA de la marca que el hueco afirma
// tener. Y su sección B ATESTIGUA: muestra el valor guardado y escribe SÓLO la marca encima. O
// sea que es la ÚLTIMA pantalla antes de escribir, y la única de las siete que seguía muda.
//
// MEDIDO el 2026-09-21 con el cableado real sobre dos `prestamo.plazo` de 36 marcados hace 12 y
// hace 64 meses (uno AGOTADO, con `compromisos.mjs` ya tirándole el horizonte): los dos bloques
// del guion salían IDÉNTICOS quitando el ordinal y la etiqueta, `cuenta regresiva` aparecía 0
// veces, y los dos ofrecían el mismo «¿ese valor es correcto TAL COMO ESTÁ?».
// ─────────────────────────────────────────────────────────────────────────────

test("CLI · §RASTRO-OPS `ops/verificar.sh` dice de cuándo es la marca y si el contador se AGOTÓ", async () => {
  await conDir("ops-rastro-", async (dir) => {
    const { ruta, centinelas } = await ledgerConMarcasYContadores(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const campoDe = (h) => est.entidades
      .find((e) => e.entidad === h.entidad && e.etiqueta === h.etiqueta)
      ?.campos.find((c) => c.campo === h.campo);

    // (1) EL PUNTO: los dos `prestamo.plazo` son gemelos salvo la EDAD de su marca, y uno está
    //     AGOTADO. El guion tiene que decirlo, y sus dos caras tienen que dejar de ser iguales.
    const plazos = est.plan.huecos.filter((h) => h.entidad === "prestamo" && h.campo === "plazo");
    assert.equal(plazos.length, 2, "el ledger tiene que rendir los dos plazos");
    const caras = plazos.map((h) => caraOps(correrOps(h.n, ruta), h.etiqueta));
    assert.notEqual(caras[0], caras[1],
      `dos plazos de edades muy distintas no pueden ofrecer la MISMA cara:\n${caras[0]}`);
    const agotado = plazos.find((h) => campoDe(h).contador?.motivo === "agotado");
    assert.ok(agotado, "uno de los dos plazos tiene que estar AGOTADO, o este test no mide nada");
    const salidaAgotada = correrOps(agotado.n, ruta);
    assert.match(salidaAgotada, new RegExp(`^ {2}${ROTULO_CONTADOR} — AGOTADO`, "m"), salidaAgotada);
    assert.ok(salidaAgotada.includes(GLOSA_DE_CONTADOR.agotado), "el motivo va GLOSADO");
    // …y la dice ANTES de preguntar si el valor está bien: después sería tarde.
    assert.ok(salidaAgotada.indexOf(ROTULO_CONTADOR) < salidaAgotada.indexOf("YA está registrado"),
      "el rastro va ARRIBA de la pregunta que atestigua");

    // (2) TODO hueco con marca dice de cuándo es la suya, cruzado contra el contrato — la marca
    //     del VECINO sería peor que el silencio (el join es por las TRES partes de la identidad).
    const conMarca = est.plan.huecos.filter((h) => campoDe(h)?.marcado === true);
    assert.ok(conMarca.length >= 4, `hacen falta huecos CON marca: ${conMarca.length}`);
    for (const h of conMarca) {
      const c = campoDe(h);
      assert.match(correrOps(h.n, ruta),
        new RegExp(`^ {2}marca actual — fuente: ${c.fuente} · marcado el ${c.verificado_en}\\b`, "m"),
        `el hueco #${h.n} (${h.entidad}.${h.campo}) tiene que decir de cuándo es SU marca`);
    }

    // (3) FAIL-CLOSED HACIA EL SILENCIO: a un hueco sin marca no se le inventa un «sin marca»
    //     —su `[motivo]` ya lo dice— ni un «este campo no decrece».
    const sinMarca = est.plan.huecos.find((h) => campoDe(h)?.marcado !== true);
    assert.ok(sinMarca, "el ledger tiene que rendir un hueco sin marca");
    const mudo = correrOps(sinMarca.n, ruta);
    assert.ok(!mudo.includes("marca actual"), `un hueco sin marca no afirma ninguna:\n${mudo}`);
    assert.ok(!mudo.includes(ROTULO_CONTADOR), `un campo que no es contador no dibuja contador:\n${mudo}`);

    // (4) NI UN VALOR DEL MODELO por este canal, que es el que el capitán puede redirigir.
    for (const h of est.plan.huecos) {
      const s = correrOps(h.n, ruta);
      for (const c of centinelas) assert.ok(!s.includes(c), `fuga de '${c}' en el hueco #${h.n}`);
      // La frase de `CAMPOS.prestamo.plazo` es un LITERAL del código, así que puede salir — pero
      // sólo en el renglón del sostén, jamás mezclada con la del contador.
      for (const l of s.split("\n").filter((x) => x.includes(ROTULO_CONTADOR))) {
        assert.ok(!l.includes(SOSTEN_DEL_PLAZO), `el contador redactó el sostén: ${l}`);
      }
    }
  });
});

test("CLI · §RASTRO-OPS `plan-item` emite los rastros YA redactados, sin una segunda frase", async () => {
  await conDir("ops-rastro-item-", async (dir) => {
    const { ruta } = await ledgerConMarcasYContadores(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    // La expectativa se arma con `rastrosDeHuecos` —la MISMA función que el plan consume— sobre
    // las entidades que el CONTRATO publica, y el CLI se corre de verdad: lo que se mide es que
    // las columnas 11 y 12 sean ESAS frases y no una segunda redacción escrita en el resolutor.
    const esperados = rastrosDeHuecos(est.plan.huecos, est.entidades);
    let conMarca = 0;
    let conContador = 0;
    for (const h of est.plan.huecos) {
      const r = correr(["plan-item", "--n", String(h.n)], ruta);
      assert.equal(r.code, 0, r.err);
      const cols = r.out.trimEnd().split("\t");
      assert.equal(cols.length, 16, `el hueco #${h.n} tiene que emitir 16 columnas`);
      for (const c of cols) assert.ok(c.length > 0, `columna vacía en el hueco #${h.n}`);
      // La identidad de las tres primeras no se movió: los rastros van AL FINAL justo para eso.
      assert.deepEqual(cols.slice(1, 4), [h.entidad, h.etiqueta, h.campo]);
      const e = esperados[`${h.entidad}|${h.etiqueta}|${h.campo}`] ?? {};
      assert.equal(cols[10], e.marca ?? "-", `columna 11 del hueco #${h.n}`);
      assert.equal(cols[11], e.contador ?? "-", `columna 12 del hueco #${h.n}`);
      assert.equal(cols[12], e.sin_valor ?? "-", `columna 13 del hueco #${h.n}`);
      // COLUMNA 14 — el SOSTÉN (recibo 0203). Se cruza contra la MISMA `rastrosDeHuecos`, y se
      // exige no vacía: todo hueco sale de una clave de `CAMPOS`, así que la frase existe siempre.
      assert.equal(cols[13], e.porque ?? "-", `columna 14 del hueco #${h.n}`);
      assert.notEqual(cols[13], "-", `el hueco #${h.n} tiene que declarar para qué sirve su campo`);
      // COLUMNA 15 — el ACOMPAÑANTE (recibo 0204). Se cruza contra la MISMA `rastrosDeHuecos`;
      // acá sí puede ser '-', porque la inmensa mayoría de los campos se escriben solos.
      assert.equal(cols[14], e.acompanante ?? "-", `columna 15 del hueco #${h.n}`);
      // COLUMNA 16 — señalable que admite teclear (PR 2b): sólo el pago mínimo.
      assert.equal(cols[15], h.campo === "pago_minimo" && h.entidad === "tarjeta" ? "teclear" : "-", `columna 16 del hueco #${h.n}`);
      if (e.marca) conMarca += 1;
      if (e.contador) conContador += 1;
    }
    assert.ok(conMarca >= 4, `el ledger tiene que ejercitar la columna de la marca: ${conMarca}`);
    assert.ok(conContador >= 2, `y la del contador: ${conContador}`);
  });
});

test("§RASTRO-OPS ninguna de las dos frases puede llevar un TAB: por eso no hace falta un guard", () => {
  // La `etiqueta` es texto LIBRE del capitán y por eso `plan-item` la RECHAZA con un separador.
  // Estas dos se componen de vocabulario CERRADO más fechas y números — se MIDE sobre todos sus
  // estados en vez de suponerlo, porque de eso depende que las diez columnas de la izquierda,
  // que son las que deciden la ESCRITURA, no se corran de lugar.
  const frases = [];
  for (const fuente of FUENTES) {
    frases.push(rastroDeMarca({ fuente, verificado_en: "2026-09-21", caduca_dias: 35, dias_desde: 629 }));
    frases.push(rastroDeMarca({ fuente, verificado_en: "2026-09-21", caduca_dias: null, dias_desde: null }));
  }
  frases.push(rastroDeMarca({}));
  frases.push(rastroDeContador({ es_contador: true, contador: null }));
  frases.push(rastroDeContador({ es_contador: true, contador: { ok: true, meses_transcurridos: 12 } }));
  for (const motivo of [...Object.keys(GLOSA_DE_CONTADOR), "motivo-que-no-existe-todavia"]) {
    frases.push(rastroDeContador({ es_contador: true, contador: { ok: false, motivo, meses_transcurridos: 64 } }));
  }
  assert.ok(frases.length > 10, "el barrido tiene que cubrir los estados de las dos frases");
  for (const f of frases) assert.ok(!/[\t\r\n]/.test(f), `una frase con separador rompería el TSV: ${JSON.stringify(f)}`);
});

test("§RASTRO-OPS el guion IMPRIME los rastros y no los redacta: la frase vive una sola vez", async () => {
  const { ROTULO_SIN_VALOR } = await import("./huecos-estado.mjs");
  // Control por SINTAXIS, hermano del que fija el acompañante: el defecto que caza es que alguien
  // escriba «hace N días» en shell, que es el idioma que menos se testea.
  const sh = readFileSync(join(RAIZ, "ops", "verificar.sh"), "utf8")
    .split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.match(sh, /R_MARCA=\$\(campo 11\)/, "el guion lee la marca del plan");
  assert.match(sh, /R_CONTADOR=\$\(campo 12\)/, "y el contador también");
  assert.match(sh, /\[ "\$R_MARCA" = "-" \] \|\| echo/, "el '-' no se imprime: es la ausencia");
  assert.match(sh, /\[ "\$R_CONTADOR" = "-" \] \|\| echo/);
  // La TERCERA frase (columna 13, recibo 0199) entra por la misma puerta y con la misma regla.
  assert.match(sh, /R_SIN_VALOR=\$\(campo 13\)/, "el guion lee qué hay guardado");
  assert.match(sh, /\[ "\$R_SIN_VALOR" = "-" \] \|\| echo/);
  // Y la CUARTA (columna 14, recibo 0203): para qué sirve el campo. El defecto que caza acá es
  // que alguien copie una entrada de `CAMPOS` al shell, que es la segunda definición de siempre.
  assert.match(sh, /R_PORQUE=\$\(campo 14\)/, "el guion lee para qué sirve el campo");
  assert.match(sh, /\[ "\$R_PORQUE" = "-" \] \|\| echo/);
  // Y la QUINTA (columna 15, recibo 0204): si el campo arrastra otro. Mismo control: el guion la
  // RECIBE redactada — un `if [ "$CAMPO" = cat ]` acá sería la regla escrita por segunda vez.
  assert.match(sh, /R_ACOMPANANTE=\$\(campo 15\)/, "el guion lee si el campo se escribe solo");
  assert.match(sh, /\[ "\$R_ACOMPANANTE" = "-" \] \|\| echo/);
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const [c, frase] of Object.entries(campos)) {
      assert.ok(!sh.includes(frase), `el guion copió el sostén de ${ent}.${c}: lo tiene que RECIBIR`);
    }
  }
  assert.ok(!sh.includes(ROTULO_CONTADOR), "el guion no escribe el rótulo del contador: lo recibe");
  assert.ok(!sh.includes(ROTULO_SIN_VALOR), "ni el de qué hay guardado: también lo recibe");
  assert.ok(!/hace .*d[ií]a|marcado el|caduca a los/.test(sh),
    "el guion no redacta ni un pedazo de la frescura de una marca");
  // Y el CLI tampoco redacta: compone por `rastrosDeHuecos`, la misma del plan.
  const cli = readFileSync(join(RAIZ, "scripts", "verificar.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  assert.match(cli, /rastrosDeHuecos\(\[slot\], todos\)\[claveDeHueco\(slot\)\]/,
    "plan-item pide los rastros por la IDENTIDAD, no por el ordinal");
});

// ─────────────────────────────────────────────────────────────────────────────
// §ORIGEN · LA ÚNICA COLUMNA DE `verificacion` QUE NINGUNA DERIVACIÓN REENVIABA
//
// `leerVerificaciones` devuelve SEIS columnas y `estadoDeEntidad` reenviaba CINCO: la `nota` se
// tiraba en la primera derivación, así que llegaba a CERO de las siete superficies.
//
// Y adentro de esa columna vive un hecho que NO es prosa: la lectura de la ingesta —el único
// camino del repo que marca un campo sin que nadie teclee nada— escribe una nota con prefijo
// DECLARADO, tras exigir capa de TEXTO (no OCR), bloque verificable, CUADRE exacto, saldo del
// modelo IGUAL al del documento al centavo y el estado dentro de su vigencia. La del capitán
// pide una `s`.
//
// MEDIDO el 2026-09-21 sobre dos `tarjeta.saldo` con la MISMA fuente y la MISMA fecha, una de la
// ingesta y otra del capitán: el contrato rendía los dos campos byte a byte iguales salvo el
// ordinal, y las caras de `listar`, `listar --plan`, `ops/verificar.sh` y las dos pantallas
// también. `automática` aparecía 0 veces en los 24 195 bytes de «Los Huecos».
// ─────────────────────────────────────────────────────────────────────────────

/** Un ledger con DOS `tarjeta.saldo` GEMELOS: misma fuente, misma fecha, mismo valor. Lo ÚNICO
 *  que los separa es quién escribió la marca. Con una sola no se distingue «lo dice» de «lo
 *  dice de todas» (la lección de las dos edades del 0182). */
async function ledgerConMarcaAutomatica(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const { notaDeMarcaAutomatica } = await import("./verificacion.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Maquina", 1, 111111, null, null, null, null, "b1", "s1");
  t.run("Capitan", 1, 111111, null, null, null, null, "b2", "s1");
  const v = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en, nota) VALUES (?,?,?,?,?,?)");
  v.run("tarjeta", "Maquina", "saldo", "estado-de-cuenta", "2026-07-15", notaDeMarcaAutomatica("2026-07"));
  v.run("tarjeta", "Capitan", "saldo", "estado-de-cuenta", "2026-07-15", null);
  // Y una nota del CAPITÁN, con un centinela adentro: es prosa LIBRE y puede llevar una cifra.
  v.run("tarjeta", "Capitan", "limite", "declarado", "2026-09-01", "lo vi en la app: 987654.32");
  db.close();
  // DOS listas, y la distinción es de ALCANCE: la pantalla hermana dibuja los VALORES a
  // propósito (su razón de ser, recibo 0112), así que el saldo no es una fuga allá. La NOTA no
  // se dibuja en NINGUNA de las siete: es prosa libre del capitán y puede llevar una cifra.
  return {
    ruta,
    centinelas: ["111111", "1111.11"],
    centinelasNota: ["987654.32", "lo vi en la app", "auto: estado de cuenta"],
  };
}

test("§ORIGEN `origenDeMarca` es fail-closed y NO republica prosa ajena", async () => {
  const { origenDeMarca, notaDeMarcaAutomatica, PREFIJO_NOTA_AUTOMATICA, ORIGENES_DE_MARCA } =
    await import("./verificacion.mjs");
  // (a) LA NUESTRA, con período de forma: sale la categoría Y el documento.
  assert.deepEqual(origenDeMarca(notaDeMarcaAutomatica("2026-07")),
    { origen: "automatica", periodo: "2026-07" });
  // (b) LA NUESTRA con un sufijo que NO tiene forma de período: la categoría sí, el sufijo NO.
  //     Es el guard que hace estructural la garantía: lo que se republica es un `AAAA-MM`, jamás
  //     un texto. Sin él, `--periodo "<lo que sea>"` viajaría a las siete superficies.
  assert.deepEqual(origenDeMarca(`${PREFIJO_NOTA_AUTOMATICA}saldo 1234.56`),
    { origen: "automatica", periodo: null });
  assert.deepEqual(origenDeMarca(`${PREFIJO_NOTA_AUTOMATICA}2026-7`), { origen: "automatica", periodo: null });
  // (c) FAIL-CLOSED: toda nota que no sea la NUESTRA es `no-declarado`, que NO dice «la escribió
  //     una persona» — dice que la marca no declara haber nacido de la ingesta.
  for (const n of [null, undefined, "", 7, {}, "auto: estado", "lo vi en la app: 987654.32",
    " auto: estado de cuenta 2026-07"]) {
    assert.deepEqual(origenDeMarca(n), { origen: "no-declarado", periodo: null }, String(n));
  }
  assert.deepEqual(ORIGENES_DE_MARCA, ["automatica", "documento", "no-declarado"], "el vocabulario es CERRADO");
});

test("§ORIGEN la marca de un DOCUMENTO: UNA plantilla con la huella entera, y la huella no viaja", async () => {
  const { origenDeMarca, notaDeDocumento, PREFIJO_NOTA_DOCUMENTO } = await import("./verificacion.mjs");
  const { rastroDeOrigen, ROTULO_ORIGEN_DOCUMENTO } = await import("./huecos-estado.mjs");
  const sha = "0f".repeat(32);
  assert.equal(notaDeDocumento(sha.toUpperCase()), `${PREFIJO_NOTA_DOCUMENTO}${sha}`);
  assert.deepEqual(origenDeMarca(notaDeDocumento(sha)), { origen: "documento", periodo: null });
  // FAIL-CLOSED: el prefijo sin la huella ENTERA (o con prosa detrás) NO es una marca de documento.
  for (const n of [PREFIJO_NOTA_DOCUMENTO, `${PREFIJO_NOTA_DOCUMENTO}${sha.slice(1)}`, `${PREFIJO_NOTA_DOCUMENTO}${sha} prima 123.45`]) {
    assert.deepEqual(origenDeMarca(n), { origen: "no-declarado", periodo: null }, n);
  }
  const r = rastroDeOrigen({ origen: "documento", origen_periodo: null });
  assert.ok(r.startsWith(ROTULO_ORIGEN_DOCUMENTO) && !r.includes(sha), r);
});

test("§ORIGEN UNA plantilla: la escribe la lectura de la ingesta (`marcaDeDato`) y la lee `origenDeMarca`", async () => {
  const { observacionDeSaldoDesdeEstado, origenDeMarca } = await import("./verificacion.mjs");
  const { resolverDato, marcaDeDato } = await import("./dato-resolucion.mjs");
  const r = observacionDeSaldoDesdeEstado({
    tarjetas: [{ etiqueta: "Oro", institucion: "bbva", saldo_centavos: 5000 }],
    institucion: "bbva", periodo: "2026-09",
    totales: { verificable: true, saldo_cierre: 5000 }, cuadre: { verificable: true, ok: true },
    lectura: "texto", hoy: "2026-09-20", cierreEs: "total",
  });
  assert.equal(r.ok, true, JSON.stringify(r));
  const o = { ...r.observacion, id: 1, clave: "oro", capturado_en: "2026-09-20T10:00:00Z" };
  const marca = marcaDeDato({ entidad: "tarjeta", campo: "saldo", ...resolverDato({ observaciones: [o] }) });
  // El productor y el consumidor NO pueden escribir dos plantillas: indexar con una y consultar
  // con otra deja el renglón MUDO sin que nada falle (la lección de `claveDeHueco`, 0196).
  assert.deepEqual(origenDeMarca(marca.nota), { origen: "automatica", periodo: "2026-09" });
  // Y la plantilla vive UNA vez: el CLI de la ingesta no la escribe a mano.
  const fuente = readFileSync(join(RAIZ, "scripts", "lib", "verificacion.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  assert.equal((fuente.match(/auto: estado de cuenta/g) || []).length, 1,
    "el prefijo de la nota automática se escribe en UN solo sitio");
});

test("§ORIGEN la frase vieja se conserva byte a byte y el silencio es el default", async () => {
  const { rastroDeOrigen, ROTULO_ORIGEN_AUTOMATICO } = await import("./huecos-estado.mjs");
  const base = { fuente: "estado-de-cuenta", verificado_en: "2026-07-15", caduca_dias: 35, dias_desde: 68 };
  const vieja = "fuente: estado-de-cuenta · marcado el 2026-07-15 · hace 68 día(s) · caduca a los 35";
  // SIN origen declarado la frase es EXACTAMENTE la de antes — seis superficies la tienen fijada.
  assert.equal(rastroDeMarca(base), vieja);
  assert.equal(rastroDeMarca({ ...base, origen: "no-declarado" }), vieja);
  assert.equal(rastroDeOrigen({ origen: "no-declarado" }), "");
  assert.equal(rastroDeOrigen({}), "");
  // CON origen declarado la vieja sigue siendo su PREFIJO: lo que se añade va DETRÁS de lo que ya
  // se lee (la decisión de las columnas 11/12 del 0197).
  const con = rastroDeMarca({ ...base, origen: "automatica", origen_periodo: "2026-07" });
  assert.ok(con.startsWith(`${vieja} · `), con);
  assert.ok(con.includes(ROTULO_ORIGEN_AUTOMATICO) && con.includes("2026-07"), con);
  // Sin período con forma se dice la categoría y NO se inventa un documento.
  const sinDoc = rastroDeOrigen({ origen: "automatica", origen_periodo: null });
  assert.ok(sinDoc.includes(ROTULO_ORIGEN_AUTOMATICO) && !/estado 20/.test(sinDoc), sinDoc);
});

test("CLI · §ORIGEN las SIETE superficies distinguen la marca de la ingesta de la del capitán", async () => {
  await conDir("huecos-origen-", async (dir) => {
    const { ruta, centinelas, centinelasNota } = await ledgerConMarcaAutomatica(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const campoDe = (etq, campo) => est.entidades
      .find((e) => e.entidad === "tarjeta" && e.etiqueta === etq)?.campos.find((c) => c.campo === campo);

    // (1) EL CONTRATO: los dos campos son gemelos salvo el ordinal, y ahora el ORIGEN los separa.
    const maq = campoDe("Maquina", "saldo"), cap = campoDe("Capitan", "saldo");
    assert.equal(maq.fuente, cap.fuente); assert.equal(maq.verificado_en, cap.verificado_en);
    assert.equal(maq.origen, "automatica"); assert.equal(maq.origen_periodo, "2026-07");
    assert.equal(cap.origen, "no-declarado"); assert.equal(cap.origen_periodo, null);
    const sinN = (c) => { const { n, ...r } = c; return JSON.stringify(r); };
    assert.notEqual(sinN(maq), sinN(cap), "el contrato los rendía BYTE A BYTE iguales");
    // Un campo SIN marca no declara origen: no se le inventa un «no-declarado» a quien no tiene marca.
    assert.equal(campoDe("Maquina", "tasa").origen, null);

    // (2) LA NOTA NO SALE. Ni la del capitán —prosa libre, con una cifra adentro— ni por el JSON.
    const crudo = correr(["listar", "--json"], ruta).out;
    for (const s of [...centinelas, ...centinelasNota]) assert.ok(!crudo.includes(s), `el JSON filtró «${s}»`);
    assert.ok(!/"nota"/.test(crudo), "la columna `nota` no es parte del contrato");

    // (3) LAS SIETE CARAS. `listar` · `listar --plan` · `ops/verificar.sh` · las dos pantallas.
    const listar = correr(["listar"], ruta).out;
    // Desde el recibo 0202 el origen NO pide su propia línea acá: viaja al FINAL de la frase de
    // la marca, que es donde `rastroDeMarca` lo compone para las otras seis superficies. La
    // redacción es la misma palabra por palabra; lo que cambió es que la terminal dejó de pedir
    // media frase por separado. El conteo de UNA sola aparición se conserva.
    assert.match(listar, /^ {6}saldo: fuente: estado-de-cuenta · marcado el .* · automática — la escribió la ingesta del estado 2026-07/m, listar);
    assert.equal((listar.match(/automática/g) || []).length, 1,
      "sólo la marca que lo DECLARA lo dice: el silencio es el default");

    const plan = correr(["listar", "--plan"], ruta).out;
    const secc = seccionDelPlan(plan);
    const bloques = bloquesDelTexto(secc);
    const hueco = (etq) => est.plan.huecos.find((h) => h.etiqueta === etq && h.campo === "saldo");
    const cara = (etq) => bloques.find((b) => Number(b[0].trim().split(/\s+/)[0]) === hueco(etq).n)
      .map((l) => l.replace(/^ *\d+ {2}/, "N  ").replaceAll(etq, "ETQ").replace(/verificar\.sh \d+/, "verificar.sh N"))
      .join("\n");
    assert.notEqual(cara("Maquina"), cara("Capitan"), `el plan los rendía iguales:\n${cara("Maquina")}`);
    assert.match(cara("Maquina"), /automática — la escribió la ingesta del estado 2026-07/);

    const ops = (n) => spawnSync("sh", ["ops/verificar.sh", String(n)], {
      cwd: RAIZ, encoding: "utf8", input: "",
      env: { ...process.env, NODE_NO_WARNINGS: "1", FC_DB: ruta, FC_STORE: join(dir, "s.jsonl") },
    }).stdout || "";
    const caraOps = (etq) => ops(hueco(etq).n).replace(/^hueco \d+:/m, "hueco N:")
      .replaceAll(etq, "ETQ").replace(/verificar\.sh \d+/g, "verificar.sh N");
    assert.notEqual(caraOps("Maquina"), caraOps("Capitan"),
      "la pantalla que ESCRIBE los rendía iguales, y su sección B atestigua");
    assert.match(caraOps("Maquina"), /automática — la escribió la ingesta del estado 2026-07/);
    for (const n of est.plan.huecos) for (const s of centinelasNota) {
      assert.ok(!ops(n.n).includes(s), `ops/verificar.sh filtró «${s}» en el hueco ${n.n}`);
    }

    // «Los Huecos» de la app (recibo 0319): la MISMA frase de origen, de la de la ingesta y de ninguna
    // otra, y sin la nota del capitán. (Los VALORES sí se dibujan en esa pantalla, a propósito: D2.)
    const html = await paginaDeLaApp(ruta);
    assert.equal((html.match(/automática/g) || []).length, 1, "lo dice de la de la ingesta y de ninguna otra");
    assert.match(html, /automática — la escribió la ingesta del estado 2026-07/);
    for (const s of centinelasNota) assert.ok(!html.includes(s), `«Los Huecos» filtró «${s}»`);
  });
});
