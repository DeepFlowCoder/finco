// tanda: lenta
// Tests of `huecos-estado`, continued from `huecos-estado-rastros.test.mjs`: marks of opposite ages, fields
// verified with no value, what each field is for, and the companion field written with another.
//
// Its tests run the CLI through `huecos-estado-ayudas.mjs`, so its own text names no child process: the mark
// keeps it in the slow batch, with the rest of these tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { estadoEstructurado, rastroDeMarca } from "./huecos-estado.mjs";
import { CAMPOS } from "./verificacion.mjs";
import { RAIZ, MIGRATIONS, paginaDeLaApp, correr, conDir, bloquesDelTexto, correrOps, caraOps } from "../../tests/herramientas/huecos-estado-ayudas.mjs";

// ─────────────────────────────────────────────────────────────────────────────
// §MARCA-LISTAR · LA PRIMERA SUPERFICIE ERA LA ÚLTIMA QUE NO DECÍA DE CUÁNDO ERA LA MARCA
//
// `⏰ vencido` significa literalmente «hubo marca y ya caducó» y `~ sólo declarado» «alguien lo
// dijo»: los dos AFIRMAN que existe una marca. El recibo 0182 cerró esa omisión en «Los
// Huecos», el 0183 en la pantalla hermana, el 0196 en `listar --plan` y el 0197 en
// `ops/verificar.sh` — y la lista que el capitán corre PRIMERO, `verificar listar`, dibujaba
// esos mismos glifos y se callaba la fuente y la fecha.
//
// MEDIDO el 2026-09-21 sobre DOS `tarjeta.saldo` marcados por la MISMA fuente con 630 días de
// diferencia (los dos `⏰ vencido`, etiquetas del mismo largo para que el padding no invente
// una diferencia):
//
//                                        ANTES            HOY
//   bloques con marca que dicen su FECHA  0 de 2           2 de 2
//   `marcado el` en la salida entera      0                2
//   caras de los gemelos                  1 de 2           2 de 2
//   bytes de `listar`                     3 991            4 194
//
// Y EL ORIGEN DEJA DE PEDIR MEDIA FRASE APARTE: `rastroDeMarca` ya lo compone al final desde el
// recibo 0198, así que esta lista pasa a llevar la frase ENTERA en vez de su calificativo solo.
// ─────────────────────────────────────────────────────────────────────────────

/** DOS `tarjeta.saldo` marcados por la MISMA fuente con 630 días de diferencia, más un `limite`
 *  en CERO marcado (para el orden marca → lo que hay guardado). Etiquetas del MISMO largo: con
 *  largos distintos el `padEnd(19)` del renglón inventa una diferencia que no es la que se mide. */
async function ledgerDeDosMarcas(dir) {
  const { openLedger, migrate, marcarVerificacion } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Alfa", 1, 111111, 0, "33.33", 7, 8, "banco-a", "s1");
  t.run("Beta", 1, 111111, 222222, "33.33", 7, 8, "banco-b", "s1");
  for (const [etq, fecha] of [["Alfa", "2024-12-31"], ["Beta", "2026-08-01"]]) {
    marcarVerificacion(db, { entidad: "tarjeta", etiqueta: etq, campo: "saldo", fuente: "estado-de-cuenta", verificado_en: fecha, nota: null });
  }
  // El `limite` en CERO, VERIFICADO: es el residuo del recibo 0200/0201 y el único campo donde
  // la frase de la marca y la de «lo que hay guardado» conviven en el mismo renglón.
  marcarVerificacion(db, { entidad: "tarjeta", etiqueta: "Alfa", campo: "limite", fuente: "estado-de-cuenta", verificado_en: "2026-09-20", nota: null });
  db.close();
  return { ruta, centinelas: ["111111", "1111.11", "222222", "2222.22", "33.33"] };
}

test("§MARCA-LISTAR `marcaDeCampo` es la compuerta, y `marcaDeHueco` la COMPONE", async () => {
  const { marcaDeCampo, marcaDeHueco } = await import("./huecos-estado.mjs");
  const campo = {
    campo: "saldo", marcado: true, fuente: "estado-de-cuenta", verificado_en: "2026-08-01",
    caduca_dias: 35, dias_desde: 51, origen: "automatica", origen_periodo: "2026-07",
  };
  // (a) LA COMPUERTA: sin marca no se inventa una, y `marcado` tiene que ser EXACTAMENTE true.
  assert.equal(marcaDeCampo(null), null);
  assert.equal(marcaDeCampo({ campo: "saldo", marcado: false }), null);
  assert.equal(marcaDeCampo({ campo: "saldo", marcado: 1 }), null, "fail-closed: 1 no es true");
  // (b) LA PROYECCIÓN: exactamente las seis claves que `rastroDeMarca` lee, ni una más.
  assert.deepEqual(Object.keys(marcaDeCampo(campo)).sort(),
    ["caduca_dias", "dias_desde", "fuente", "origen", "origen_periodo", "verificado_en"]);
  // (c) UNA SOLA DEFINICIÓN: el join de arriba devuelve el MISMO objeto que la compuerta, así
  //     que la terminal y las pantallas no pueden discrepar sobre si un campo tiene marca.
  const entidades = [{ entidad: "tarjeta", etiqueta: "Alfa", campos: [campo] }];
  const h = { entidad: "tarjeta", etiqueta: "Alfa", campo: "saldo" };
  assert.deepEqual(marcaDeHueco(h, entidades), marcaDeCampo(campo));
  assert.equal(marcaDeHueco({ ...h, campo: "tasa" }, entidades), null);
  // (d) Y NO SE REDACTA NADA NUEVO: la frase por campo ES `rastroDeMarca` sobre esa proyección.
  const { rastroDeMarcaDeCampo } = await import("./huecos-estado.mjs");
  assert.equal(rastroDeMarcaDeCampo(campo), rastroDeMarca(marcaDeCampo(campo)));
  assert.equal(rastroDeMarcaDeCampo({ campo: "saldo", marcado: false }), "",
    "sin marca la terminal no dibuja nada: su glifo ya lo dice");
});

test("CLI · §MARCA-LISTAR dos marcas de edades opuestas dejan de tener la misma cara", async () => {
  await conDir("huecos-marca-listar-", async (dir) => {
    const { ruta, centinelas } = await ledgerDeDosMarcas(dir);
    const r = correr(["listar"], ruta);
    assert.equal(r.code, 0, r.err);
    // EL BLOQUE de una entidad = su renglón MÁS sus líneas indentadas (la lección del 0186: una
    // ventana de N líneas fijas se lleva el renglón del vecino y difiere por eso).
    const ls = r.out.split("\n");
    const bloque = (etq) => {
      const i = ls.findIndex((l) => l.includes(etq));
      assert.ok(i >= 0, `no salió el renglón de ${etq}`);
      let j = i + 1;
      while (j < ls.length && /^ {6}\S/.test(ls[j])) j += 1;
      return ls.slice(i, j).join("\n").replaceAll(etq, "ETQ");
    };
    const a = bloque("Alfa"); const b = bloque("Beta");
    // (1) EL PUNTO: los dos `saldo⏰` salían BYTE A BYTE iguales quitando la etiqueta.
    assert.notEqual(a, b, `seguían idénticos salvo la etiqueta:\n${a}`);
    assert.ok(a.includes("marcado el 2024-12-31") && b.includes("marcado el 2026-08-01"),
      "cada bloque dice la fecha de SU marca");
    // (2) LA REDACCIÓN ES LA MISMA que la de las pantallas y la del plan, sin rótulo porque acá
    //     `fuente:` no está tomada por nadie más (la colisión del 0183 no existe en esta lista).
    const { estadoDelModelo } = await import("./verificar-receptor.mjs");
    const m = estadoDelModelo(ruta);
    const saldos = m.todos.flatMap((e) => e.campos.map((c) => ({ etq: e.etiqueta, ...c })))
      .filter((c) => c.campo === "saldo");
    assert.equal(saldos.length, 2);
    for (const c of saldos) {
      const frase = rastroDeMarca(c);
      assert.ok(r.out.includes(`      saldo: ${frase}`), `la terminal no imprime: ${frase}`);
    }
    // (3) UN CAMPO SIN MARCA NO AFIRMA NINGUNA: `corte`/`pago` nunca se marcaron.
    for (const campo of ["corte", "pago", "cat"]) {
      assert.ok(!new RegExp(`^ {6}${campo}: fuente:`, "m").test(r.out),
        `${campo} nunca se marcó y la terminal le inventó una marca`);
    }
    // (4) EL ORDEN es el de las pantallas (marca → lo que hay guardado), medido en el TEXTO.
    const bloqueAlfa = a.split("\n");
    const iMarca = bloqueAlfa.findIndex((l) => /^ {6}limite: fuente:/.test(l));
    const iSinV = bloqueAlfa.findIndex((l) => /^ {6}limite: lo que hay guardado/.test(l));
    assert.ok(iMarca >= 0 && iSinV >= 0, `faltó una de las dos frases del limite:\n${a}`);
    assert.ok(iMarca < iSinV, "la marca va ANTES de lo que hay guardado, como en las pantallas");
    // (5) Y SIGUE SIN LEER UN SOLO VALOR: categorías, fuentes, fechas y conteos.
    for (const c of centinelas) {
      assert.ok(!new RegExp(`\\b${c.replace(".", "\\.")}\\b`).test(r.out), `la terminal filtró «${c}»`);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §SIN-VALOR · «EL MODELO TODAVÍA NO LO TIENE» NO ES CIERTO DE TODOS LOS QUE LO DICEN
//
// El carril de TECLEAR lo decide `motivoSinValor`, que devuelve DOS categorías: `campo-vacio`
// —no hay nada guardado— y `limite-en-cero` —hay un número y NO sirve como línea de crédito—.
// Esa partición viajaba entera en el contrato del paso 1 (`sin_valor`, con los montos APAGADOS)
// y no la leía NI UNA superficie, mientras TRES literales afirmaban lo contrario de una de las
// dos: `C · TECLEANDO EL VALOR (el modelo todavía no lo tiene…)`, `falta el valor: escribilo` y
// `falta el valor: el modelo todavía no lo tiene y sólo vos lo sabés`.
//
// MEDIDO el 2026-09-21 con dos tarjetas idénticas salvo su `limite` (una en CERO, otra en NULL):
// los dos bloques del plan, los dos renglones de «Los Huecos» y los dos de la hermana salían
// BYTE A BYTE iguales quitando la etiqueta y el ordinal; `limite-en-cero` aparecía 0 veces en
// `listar`, 0 en el plan, 0 en los bytes de las dos pantallas — y 2 en el JSON del paso 1.
//
// Y EL LAZO, medido en vivo: si el capitán teclea el cero que ya está, `verificar marcar` lo
// rechaza `[limite-en-cero]` … «Tecleálo con `sh ops/verificar.sh <n> <valor>`» (exit 1), o sea
// le manda a hacer lo que acaba de hacer. La regla que rechaza es la MISMA que decide el carril.
// ─────────────────────────────────────────────────────────────────────────────

/** DOS tarjetas idénticas salvo su `limite`: una en CERO (hay número y no sirve) y otra en NULL
 *  (no hay nada). Con una sola no se distingue «lo dice» de «se lo dice a todos». */
async function ledgerConLimiteEnCero(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Cerocero", 1, 111111, 0, "33.33", 7, 8, "banco-a", "s1");
  t.run("Vaciavacia", 1, 222222, null, "44.44", 7, 8, "banco-b", "s1");
  db.close();
  return { ruta, centinelas: ["111111", "1111.11", "222222", "2222.22", "33.33", "44.44"] };
}

test("§SIN-VALOR `rastroDeSinValor` habla sólo cuando HAY algo guardado", async () => {
  const { rastroDeSinValor, ROTULO_SIN_VALOR } = await import("./huecos-estado.mjs");
  const { GLOSA_DE_SIN_VALOR } = await import("./verificacion.mjs");
  // (a) SILENCIO cuando hay valor (no es un hueco de este carril) y cuando no hay NADA guardado:
  //     `campo-vacio` es exactamente lo que la frase de al lado ya dice, así que repetirlo en
  //     cada renglón es el aviso que enseña a ignorar los avisos (la asimetría de `rastroDeOrigen`).
  assert.equal(rastroDeSinValor({}), "");
  assert.equal(rastroDeSinValor({ sin_valor: null }), "");
  assert.equal(rastroDeSinValor({ sin_valor: "campo-vacio" }), "");
  // (b) LA CATEGORÍA QUE CONTRADICE la frase de al lado: sale con rótulo, motivo y glosa.
  const f = rastroDeSinValor({ sin_valor: "limite-en-cero" });
  assert.ok(f.startsWith(`${ROTULO_SIN_VALOR} — LIMITE-EN-CERO`), f);
  assert.ok(f.includes(GLOSA_DE_SIN_VALOR["limite-en-cero"]), f);
  // (c) FAIL-CLOSED HACIA LO DICHO: una categoría futura sin glosa sale igual, con su kebab.
  //     La frase de al lado AFIRMA que no hay nada guardado; tragarse lo que no sabemos
  //     clasificar la dejaría afirmándolo. Es la decisión opuesta a `marcaDeHueco`, y el criterio
  //     es el mismo: allá el renglón no afirmaba nada.
  const g = rastroDeSinValor({ sin_valor: "algo-que-no-existe-todavia" });
  assert.ok(g.includes("ALGO-QUE-NO-EXISTE-TODAVIA"), g);
  // (d) NI UNA de sus salidas puede llevar un separador: viaja como columna 13 del TSV, y las
  //     DOCE de la izquierda son las que deciden la ESCRITURA.
  for (const m of [...Object.keys(GLOSA_DE_SIN_VALOR), "categoria-nueva"]) {
    assert.ok(!/[\t\r\n]/.test(rastroDeSinValor({ sin_valor: m })), m);
  }
});

test("§SIN-VALOR el SIGNIFICADO de cada categoría vive UNA sola vez, medido en el FUENTE", () => {
  // Comparar dos constantes de texto con `===` NO mide una sola definición: dos literales
  // idénticos son `===` (la lección del recibo 0191). Se cuenta en el FUENTE, sin comentarios.
  const sinComentarios = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  const fuentes = [
    "scripts/lib/verificacion.mjs", "scripts/lib/atestiguar.mjs",
    "scripts/lib/cierre-de-huecos.mjs", "scripts/lib/huecos-estado.mjs",
    "scripts/lib/huecos-lista.mjs", "scripts/lib/plan-verificacion.mjs",
    "scripts/lib/acciones/huecos.mjs", "scripts/lib/app-local/pantallas/huecos.mjs",
    "scripts/verificar.mjs",
  ];
  const frase = "un límite en cero no es una línea de crédito";
  const total = fuentes.reduce((n, p) => n + (sinComentarios(p).split(frase).length - 1), 0);
  assert.equal(total, 1, `la explicación está escrita ${total} veces; tiene que estar UNA`);
  // Y los tres consumidores la PIDEN en vez de escribirla.
  for (const p of ["scripts/lib/atestiguar.mjs", "scripts/lib/cierre-de-huecos.mjs", "scripts/lib/huecos-estado.mjs"]) {
    assert.match(sinComentarios(p), /GLOSA_DE_SIN_VALOR/, `${p} tiene que componerla`);
  }
});

test("CLI · §SIN-VALOR las CINCO superficies dicen qué hay guardado, y los gemelos dejan de ser iguales", async () => {
  await conDir("sinvalor-vivo-", async (dir) => {
    const { ruta, centinelas } = await ledgerConLimiteEnCero(dir);
    const { rastroDeSinValor } = await import("./huecos-estado.mjs");
    const esperada = rastroDeSinValor({ sin_valor: "limite-en-cero" });

    // (1) EL CONTRATO ya lo sabía, y con los montos APAGADOS: es de donde salen las cinco caras.
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const limites = est.plan.huecos.filter((h) => h.campo === "limite");
    assert.equal(limites.length, 2, "el ledger tiene que tener los dos gemelos abiertos");
    assert.deepEqual(limites.map((h) => h.sin_valor).sort(), ["campo-vacio", "limite-en-cero"]);
    assert.ok(limites.every((h) => h.via === "teclear"), "los dos van al MISMO carril: por eso se confunden");

    // (2) LA TERMINAL — `listar` y `listar --plan`. Se recorta el `listar` de adelante: el plan
    //     lo imprime entero, y contar sobre el total mide al vecino (la trampa del 0196).
    const listar = correr(["listar"], ruta).out;
    const plan = correr(["listar", "--plan"], ruta).out;
    const soloPlan = plan.slice(plan.indexOf("\nplan: "));
    assert.equal((listar.match(/LIMITE-EN-CERO/g) || []).length, 1, "listar lo dice de UNO");
    assert.equal((soloPlan.match(/LIMITE-EN-CERO/g) || []).length, 1, "el plan lo dice de UNO");
    assert.ok(soloPlan.includes(esperada), "y con la MISMA frase, sin redactar una segunda");

    // (3) LOS DOS BLOQUES DEL PLAN DEJAN DE TENER LA MISMA CARA, quitando ordinal y etiqueta —
    //     que es lo que ya los distinguía por accidente.
    const bloque = (etq) => {
      const ls = soloPlan.split("\n");
      const i = ls.findIndex((l) => l.includes(`${etq} · limite`));
      assert.ok(i >= 0, `no encontré el bloque de ${etq}`);
      const out = [ls[i]];
      for (let k = i + 1; k < ls.length && /^ {7}\S/.test(ls[k]); k++) out.push(ls[k]);
      return out.join("\n").replace(/^\s*\d+\s+/, "").replaceAll(etq, "ETQ")
        .replace(/verificar\.sh \d+/g, "verificar.sh N");
    };
    assert.notEqual(bloque("Cerocero"), bloque("Vaciavacia"),
      "dos huecos con distinto `sin_valor` no pueden dibujar la misma cara");

    // (4) `ops/verificar.sh` — LA QUE ESCRIBE. Se resuelve el número desde el plan, por identidad.
    const nDe = (etq) => est.plan.huecos.find((h) => h.etiqueta === etq && h.campo === "limite").n;
    const opsCero = correrOps(nDe("Cerocero"), ruta);
    const opsVacia = correrOps(nDe("Vaciavacia"), ruta);
    assert.ok(opsCero.includes(esperada), `el guion tiene que imprimirlo:\n${opsCero}`);
    assert.ok(!opsVacia.includes("LIMITE-EN-CERO"), "y callarlo donde no hay nada guardado");
    assert.notEqual(caraOps(opsCero, "Cerocero"), caraOps(opsVacia, "Vaciavacia"));
    // VA ARRIBA de la pregunta que pide el valor: dicho después llega cuando ya se tecleó.
    const iFrase = opsCero.indexOf(esperada);
    const iPreg = opsCero.indexOf("valor de limite");
    assert.ok(iFrase >= 0 && iPreg >= 0 && iFrase < iPreg, "el hecho va ANTES de la pregunta");

    // (5) LA PANTALLA de la app (recibo 0319): lo dice de UNO, en el TEXTO y con la MISMA frase.
    const html = await paginaDeLaApp(ruta);
    assert.equal((html.match(/LIMITE-EN-CERO/g) || []).length, 1, "«Los Huecos» lo dice de UNO");
    assert.ok(html.replace(/<style[\s\S]*?<\/style>/g, "").includes(esperada), "en el texto, no en un color");

    // (6) NI LA TERMINAL NI EL GUION RINDEN UN VALOR: la promesa de `verificar.mjs` no se movió.
    for (const s of centinelas) {
      for (const [n, t] of [["listar", listar], ["plan", plan], ["ops", opsCero]]) {
        assert.ok(!t.includes(s), `${n} filtró «${s}»`);
      }
    }
  });
});

test("CLI · §SIN-VALOR el LAZO existe: teclear el cero que ya está vuelve a rechazarse", async () => {
  await conDir("sinvalor-lazo-", async (dir) => {
    const { ruta } = await ledgerConLimiteEnCero(dir);
    // Es lo que vuelve NO-cosmética la omisión: la MISMA regla que manda el hueco al carril de
    // teclear es la que rechaza la escritura, y hasta el recibo 0199 ninguna lista la decía.
    const r = correr(["marcar", "--entidad", "tarjeta", "--etiqueta", "Cerocero",
      "--campo", "limite", "--fuente", "estado-de-cuenta"], ruta);
    assert.equal(r.code, 1, "marcar un límite en cero tiene que RECHAZARSE");
    assert.match(r.out + r.err, /limite-en-cero/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §SIN-VALOR-2B · UN `✓ VERIFICADO` SELLADO SOBRE «EL HUECO SIN LLENAR»
//
// El recibo 0200 cerró la CUARTA puerta (`set-* --fuente`) que producía el estado
// `verificado` + `sin_valor` no nulo, y dejó DECLARADO que **un ledger que ya tiene una marca
// de ésas no se limpia solo**: la fila sigue dibujándose `✓ verificado` hasta que alguien la
// toque. Ese hueco declarado nombraba la zona 2b de las dos pantallas como «residuo histórico».
//
// La zona 2 no puede cubrirlo POR CONSTRUCCIÓN —dibuja `plan.huecos`, y un campo verificado no
// es un hueco—, así que la zona 2b es el ÚNICO sitio donde ese campo aparece en una pantalla.
//
// MEDIDO el 2026-09-21 sobre dos tarjetas GEMELAS con el `limite` marcado por la MISMA fuente y
// el MISMO día, una en CERO y otra con una línea de verdad:
//
//                                       ANTES            HOY
//   claves de `camposVerificados`       12               13 (`sin_valor`)
//   «Los Huecos»                        0 / 22 613 B     1 / 22 757 B
//   la pantalla hermana                 0 / 16 711 B     1 / 16 860 B
//   caras de los gemelos en la zona 2b  1 de 2           2 de 2
//   `verificar listar`                  1                1  (no se movió)
//
// La clave se caía en la DERIVACIÓN, no en el contrato: el objeto del paso 1 se contradice a sí
// mismo en dos claves adyacentes (`estado:"verificado"` junto a `presente:false`) y ninguna de
// las dos zonas 2b lo recibía. Es la lección del recibo 0198 (contar claves desde el lector) con
// el borde una capa más arriba.
// ─────────────────────────────────────────────────────────────────────────────

/** EL RESIDUO HISTÓRICO, tal cual queda en un ledger sellado antes del recibo 0200: dos tarjetas
 *  GEMELAS con el `limite` VERIFICADO por la misma fuente y el mismo día, y la única diferencia
 *  es que una lo tiene en CERO. Con una sola no se distingue «lo dice» de «se lo dice a todos». */
async function ledgerConVerificadoSinValor(dir) {
  const { openLedger, migrate, marcarVerificacion } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  t.run("Cerocero", 1, 111111, 0, "33.33", 7, 8, "banco-a", "s1");
  t.run("Buenabuena", 1, 222222, 999900, "44.44", 7, 8, "banco-b", "s1");
  for (const etq of ["Cerocero", "Buenabuena"]) {
    marcarVerificacion(db, { entidad: "tarjeta", etiqueta: etq, campo: "limite", fuente: "estado-de-cuenta", verificado_en: "2026-09-20", nota: null });
  }
  db.close();
  return { ruta, centinelas: ["111111", "1111.11", "222222", "2222.22", "999900", "9999.00", "33.33", "44.44"] };
}

/** El contrato, los verificados y la pantalla de la app, sobre el MISMO ledger. */
async function pantallasDe(ruta) {
  const { estadoDelModelo } = await import("./verificar-receptor.mjs");
  const { camposVerificados } = await import("./cierre-de-huecos.mjs");
  const m = estadoDelModelo(ruta);
  return { m, est: estadoEstructurado(m), verificados: camposVerificados(m.todos), app: await paginaDeLaApp(ruta) };
}

/** Las caras de lo ya verificado (los `<li>` del `<details>` plegado de la app), sin la etiqueta. */
function carasDeVerificados(html, campo) {
  const z = html.slice(html.indexOf("ya verificado(s)"));
  return [...z.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => x[1])
    .filter((s) => s.includes(campo))
    .map((s) => s.replace(/Cerocero|Buenabuena/g, "ETQ"));
}

test("§SIN-VALOR-2B `camposVerificados` lleva `sin_valor`: la clave se caía en la DERIVACIÓN", async () => {
  await conDir("sinvalor2b-clave-", async (dir) => {
    const { ruta } = await ledgerConVerificadoSinValor(dir);
    const { est, verificados } = await pantallasDe(ruta);
    // (a) EL CONTRATO SE CONTRADICE A SÍ MISMO EN DOS CLAVES ADYACENTES, y eso es el defecto.
    const enContrato = est.entidades.flatMap((e) => (e.campos ?? []).map((c) => ({ etiqueta: e.etiqueta, ...c })))
      .filter((c) => c.campo === "limite");
    const cero = enContrato.find((c) => c.etiqueta === "Cerocero");
    assert.equal(cero.estado, "verificado");
    assert.equal(cero.presente, false, "«verificado» y «no hay valor» en el mismo objeto");
    assert.equal(cero.sin_valor, "limite-en-cero");
    // (b) LA ZONA 2 NO PUEDE CUBRIRLO: un campo verificado no es un hueco, así que la 2b es el
    //     único sitio de una pantalla donde esa fila aparece.
    assert.equal(est.plan.huecos.filter((h) => h.campo === "limite").length, 0);
    // (c) Y LA CLAVE LLEGA, con la MISMA categoría que el contrato.
    const vs = verificados.filter((v) => v.campo === "limite");
    assert.equal(vs.length, 2);
    assert.deepEqual(vs.map((v) => v.sin_valor).sort(), ["limite-en-cero", null]);
  });
});

test("CLI · §SIN-VALOR-2B las DOS zonas 2b lo dicen, y los gemelos dejan de tener la misma cara", async () => {
  await conDir("sinvalor2b-vivo-", async (dir) => {
    const { ruta, centinelas } = await ledgerConVerificadoSinValor(dir);
    const { rastroDeSinValor } = await import("./huecos-estado.mjs");
    const esperada = rastroDeSinValor({ sin_valor: "limite-en-cero" });
    const { app } = await pantallasDe(ruta);

    for (const [nombre, html] of [["Los Huecos", app]]) {
      // (1) LO DICE, y de UNO solo: el gemelo sano sigue callado (la asimetría de `campo-vacio`).
      assert.equal((html.match(/LIMITE-EN-CERO/g) || []).length, 1, `${nombre} tiene que decirlo de UNO`);
      // (2) CON LA MISMA FRASE de la terminal y del plan: no se redacta una segunda.
      assert.ok(html.includes(esperada), `${nombre} tiene que usar la MISMA redacción`);
      // (3) EN EL TEXTO, no en un color: se le quita el `<style>` y tiene que seguir ahí.
      assert.ok(html.replace(/<style[\s\S]*?<\/style>/g, "").includes(esperada), nombre);
      // (4) LAS DOS CARAS DEJAN DE SER LA MISMA, quitando la etiqueta —que es lo único que las
      //     distinguía—. Es la aserción que se pone roja si la frase se dibuja en las dos o en
      //     ninguna.
      const caras = carasDeVerificados(html, "Límite");  // la app lo NOMBRA (recibo 0319)
      assert.equal(caras.length, 2, `${nombre}: la zona 2b tiene que traer los dos gemelos`);
      assert.notEqual(caras[0], caras[1], `${nombre}: dos campos con distinto \`sin_valor\` no pueden dibujar la misma cara`);
      // (5) EL ORDEN, en el TEXTO y sin CSS: marca → contador → lo que hay guardado, el MISMO de
      //     `verificar listar`. El calificativo que contradice la pastilla se lee AL FINAL.
      const cara = caras.find((c) => c.includes("LIMITE-EN-CERO"));
      assert.ok(cara.indexOf("marcado el") < cara.indexOf("LIMITE-EN-CERO"), `${nombre}: la marca va primero`);
      // (6) NO ESTRENA NINGUNA PUERTA DE ESCRITURA: no es un hueco, no hay nada que cerrar acá.
      assert.ok(!/name=/.test(cara), `${nombre}: la zona 2b no puede tener un control`);
      // (7) Y SIGUE SIN RENDIR UN VALOR: lo que se agregó es una CATEGORÍA.
      //     ⚠ DOS LISTAS DE CENTINELAS, y es por ALCANCE, no por laxitud (la lección del recibo
      //     0198): «Los Huecos» enmascara por default y no puede llevar NINGUNO, mientras la
      //     pantalla hermana dibuja los valores de sus huecos A PROPÓSITO (es la razón de ser del
      //     recibo 0112). Lo que ahí no puede aparecer es el valor del campo que este bloque
      //     toca — el `limite`—, que no es un hueco y por lo tanto nadie tiene que verlo.
      const suyos = centinelas.filter((s) => /^9999/.test(s));
      for (const s of suyos) assert.ok(!html.includes(s), `${nombre} filtró «${s}»`);
    }

    // (8) LA TERMINAL YA LO DECÍA Y NO SE MOVIÓ — es la asimetría que lo encontró: cuando dos
    //     superficies del mismo motor cubren conjuntos distintos, la que cubre menos es la
    //     sospechosa. Acá `verificar listar` lo imprime aunque el campo salga `✓`.
    const listar = correr(["listar"], ruta).out;
    assert.equal((listar.match(/LIMITE-EN-CERO/g) || []).length, 1, "la terminal lo dice de UNO");
    assert.ok(listar.includes(esperada), "y con la MISMA frase");
    assert.match(listar, /limite✓/, "el campo sigue saliendo VERIFICADO: el sello no se toca");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §SOSTEN-PLAN — LA LISTA DONDE SE ELIGE NO DECÍA PARA QUÉ SIRVE NINGÚN CAMPO (recibo 0203)
//
// `CAMPOS` es la única prosa del repo que contesta «¿por qué me estás pidiendo esto?»: cada
// entrada es la CONSECUENCIA de que el campo sea falso. Las DOS pantallas la ponen en el renglón
// de cada hueco (recibo 0191) y el contrato del paso 1 la publica en `porque`. `verificar listar`
// la imprime ENTERA al final… y `--plan` sale por `process.exit(0)` ANTES de ese catálogo.
//
// MEDIDO el 2026-09-21 sobre una tarjeta con sus seis campos: frases de `CAMPOS` presentes en la
// sección del plan **0 de 24**, en `listar` a secas **24 de 24**. O sea que la lista ACCIONABLE
// —la que el propio `listar` señala con «para verlos con su comando corto y su fuente honesta»—
// era ESTRICTAMENTE MENOS INFORMATIVA que la que manda a usarla, en el único hecho que contesta
// por qué vale la pena cerrar ese hueco y no otro. Y ahí es donde se ELIGE el número (0195), con
// la sección B ATESTIGUANDO: una marca sobre el valor guardado, con la fuente que él eligió.
// ─────────────────────────────────────────────────────────────────────────────

/** La sección del plan, recortada — `listar --plan` imprime el `listar` entero antes, y ahí ya
 *  vive el catálogo de `CAMPOS`: medir sobre la salida completa daría un verde por el vecino. */
const soloElPlan = (salida) => salida.slice(salida.indexOf("\nplan: "));

test("CLI · §SOSTEN-PLAN EL PUNTO — cada bloque dice para qué sirve SU campo", async () => {
  await conDir("sosten-plan-", async (dir) => {
    const { ruta, centinelas } = await ledgerConLimiteEnCero(dir);
    const r = correr(["listar", "--plan"], ruta);
    assert.equal(r.code, 0, r.err);
    const plan = soloElPlan(r.out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloques = bloquesDelTexto(plan);
    assert.equal(bloques.length, est.plan.huecos.length, "un bloque por hueco");
    assert.ok(est.plan.huecos.length >= 10, `el fixture tiene que rendir huecos de sobra: ${est.plan.huecos.length}`);

    // (a) TODOS. No «alguno»: la omisión que se cierra era total, así que el numerador es N de N.
    for (const h of est.plan.huecos) {
      const b = bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n);
      assert.ok(b, `el plan tiene que dibujar el bloque de ${h.entidad}.${h.campo}`);
      const frase = CAMPOS[h.entidad][h.campo];
      assert.ok(frase, `${h.entidad}.${h.campo} tiene que declarar su sostén en CAMPOS`);
      assert.ok(b.includes(`       ${frase}`),
        `el bloque de ${h.entidad}.${h.campo} no dice para qué sirve:\n${b.join("\n")}`);
      // Y es EL MISMO hecho que el contrato publica: una redacción, no dos.
      assert.equal(h.porque, frase, `el contrato y el plan tienen que decir lo mismo de ${h.campo}`);
    }

    // (b) `tarjeta.cat` es el ÚNICO campo del repo con `vistasDeSlot` vacío A PROPÓSITO
    //     (SPEC-finanzas§CAT-3), así que es justo el que una superficie organizada por tablero
    //     deja sin una palabra de su propósito. Tiene que estar, y con su frase entera.
    const cat = est.plan.huecos.find((h) => h.entidad === "tarjeta" && h.campo === "cat");
    assert.ok(cat, "el fixture tiene que rendir el hueco del CAT");
    assert.ok(plan.includes(CAMPOS.tarjeta.cat), "el CAT, que ningún tablero necesita, dice para qué sirve");

    // (c) UNA redacción: la frase del plan es, byte a byte, la que la terminal imprime en su
    //     catálogo. Dos prosas del mismo hecho se separan, y la que se queda atrás miente.
    const listar = correr(["listar"], ruta).out;
    for (const h of est.plan.huecos) assert.ok(listar.includes(CAMPOS[h.entidad][h.campo]));

    // (d) Y no rinde ni un valor: el sostén es un LITERAL del código, no una lectura de la fila.
    for (const c of centinelas) assert.ok(!plan.includes(c), `el plan filtró ${c}`);
  });
});

test("CLI · §SOSTEN-PLAN el sostén va al FINAL del bloque y ANTES de lo que decide la escritura", async () => {
  await conDir("sosten-orden-", async (dir) => {
    const { ROTULO_SIN_VALOR } = await import("./huecos-estado.mjs");
    const { ruta } = await ledgerConLimiteEnCero(dir);
    const plan = soloElPlan(correr(["listar", "--plan"], ruta).out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloqueDe = (ent, etq, campo) => {
      const h = est.plan.huecos.find((x) => x.entidad === ent && x.etiqueta === etq && x.campo === campo);
      assert.ok(h, `el fixture tiene que rendir ${ent}.${etq}.${campo}`);
      return bloquesDelTexto(plan).find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n);
    };
    // El `limite` en CERO es el único hueco del fixture que dibuja las DOS frases: la de «lo que
    // hay guardado» (0199) y la del sostén. El orden es el de las dos pantallas.
    const b = bloqueDe("tarjeta", "Cerocero", "limite");
    const iSin = b.findIndex((l) => l.includes(ROTULO_SIN_VALOR));
    const iPor = b.findIndex((l) => l.trim() === CAMPOS.tarjeta.limite);
    assert.ok(iSin >= 0, `el fixture tiene que dibujar «lo que hay guardado»:\n${b.join("\n")}`);
    assert.ok(iPor === iSin + 1, `el sostén va PEGADO abajo de lo que hay guardado: ${iSin} · ${iPor}`);
    // Y las dos líneas que deciden la ESCRITURA quedan DESPUÉS: dicho después de elegir la
    // fuente y de leer el comando, el propósito llega cuando la decisión ya se tomó.
    const iCmd = b.findIndex((l) => l.includes("ops/verificar.sh"));
    assert.ok(iCmd > iPor, `el comando va después del sostén: ${iPor} · ${iCmd}`);
    for (const l of b.slice(iPor + 1)) {
      assert.ok(!l.includes("marca actual") && !l.includes("cuenta regresiva"),
        `los rastros de estado van ARRIBA del sostén: ${l}`);
    }
  });
});

test("CLI · §SOSTEN-OPS la pantalla que ESCRIBE lo declara, ARRIBA de toda pregunta", async () => {
  await conDir("sosten-ops-", async (dir) => {
    const { ruta, centinelas } = await ledgerConLimiteEnCero(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    let vistos = 0;
    for (const h of est.plan.huecos) {
      const s = correrOps(h.n, ruta);
      const frase = CAMPOS[h.entidad][h.campo];
      assert.ok(s.includes(`  ${frase}`),
        `el guion no dice para qué sirve ${h.entidad}.${h.campo}:\n${s}`);
      // ARRIBA DE LA PREGUNTA: dicho después llega cuando la decisión ya se tomó. Toda pregunta
      // de este guion abre con `¿`, así que se mide contra la PRIMERA que aparezca.
      const iPregunta = s.indexOf("¿");
      if (iPregunta >= 0) assert.ok(s.indexOf(frase) < iPregunta, `el sostén llega tarde:\n${s}`);
      for (const c of centinelas) assert.ok(!s.includes(c), `fuga de '${c}' en el hueco #${h.n}`);
      vistos += 1;
    }
    assert.ok(vistos >= 10, `el barrido tiene que cubrir todos los huecos: ${vistos}`);
  });
});

test("§SOSTEN-PLAN una sola definición: ni el plan ni el CLI reescriben una frase de CAMPOS", () => {
  const leer = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  // `plan-verificacion.mjs` NO puede importar `huecos-estado.mjs` (el ciclo va al revés), así que
  // la frase le llega YA redactada por `rastrosDeHuecos`. El defecto que esto caza es la copia.
  const planMjs = leer("scripts/lib/plan-verificacion.mjs");
  const cli = leer("scripts/verificar.mjs");
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const [c, frase] of Object.entries(campos)) {
      assert.ok(!planMjs.includes(frase), `el plan copió el sostén de ${ent}.${c}`);
      assert.ok(!cli.includes(frase), `el CLI copió el sostén de ${ent}.${c}`);
    }
  }
  // Y `sostenDeCampo` sigue teniendo UNA definición, acá.
  const est = leer("scripts/lib/huecos-estado.mjs");
  assert.equal((est.match(/export function sostenDeCampo\(/g) || []).length, 1);
  assert.match(est, /const porque = sostenDeCampo\(h\);/, "`rastrosDeHuecos` la PIDE, no la escribe");
  // TODA entrada de `CAMPOS` tiene frase: por eso la columna 14 nunca sale '-' para un hueco real
  // (`slotsVerificables` enumera justamente las claves de `CAMPOS`).
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const [c, frase] of Object.entries(campos)) {
      assert.ok(typeof frase === "string" && frase.trim().length > 0, `${ent}.${c} sin sostén`);
      assert.ok(!/[\t\r\n]/.test(frase), `el sostén de ${ent}.${c} rompería el TSV`);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// §ACOMPANANTE-PLAN — LA LISTA DONDE SE ELIGE NO DECÍA CUÁNTO CUESTA CERRAR EL HUECO,
// Y EL CARRIL POR EL QUE ESE CAMPO SE CIERRA TAMPOCO (recibo 0204)
//
// `ACOMPANANTE_DE_CAMPO` declara los campos que NO SE PUEDEN ESCRIBIR SOLOS (hoy `tarjeta.cat`,
// SPEC-finanzas§CAT). Ese hecho lo publica el contrato del paso 1 (`acompanante`), lo ANUNCIA el
// renglón de «Los Huecos», lo PREGUNTA la pantalla hermana, y lo pide `ops/verificar.sh` en su
// carril de TECLEAR — que para `cat` es INALCANZABLE, porque `viaDeSlot` devuelve `señalar` para
// todo campo señalable antes de mirar `presente`.
//
// MEDIDO el 2026-09-21 sobre una tarjeta con sus seis campos: bloques del plan que nombran su
// acompañante **0 de 1**, con el bloque del `cat` saliendo byte a byte igual al de `tasa` quitando
// el ordinal, el nombre del campo y su sostén; y `sh ops/verificar.sh <n>` sobre ese hueco
// imprimiendo su campo, su sostén y su vía y entregando el proceso a `senalar-ocr.sh` sin nombrar
// el supuesto — que `señalar.mjs` recién pregunta DESPUÉS del OCR y de elegir el candidato.
// ─────────────────────────────────────────────────────────────────────────────

/** Un ledger con UNA tarjeta: rinde el hueco del `cat` (el único con acompañante) y cinco que
 *  se escriben solos, que es lo que hace comparable la CARA de los dos. */
async function ledgerConCat(dir) {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta); migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("A", "s1");
  db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("Tarjeta", 1, 111111, 222222, "33.33", 7, 8, "banco-a", "s1");
  db.close();
  return { ruta, centinelas: ["111111", "1111.11", "222222", "2222.22", "33.33"] };
}

test("§ACOMPANANTE `rastroDeAcompanante` nombra el CAMPO, no la bandera, y calla si se escribe solo", async () => {
  const { rastroDeAcompanante, ROTULO_ACOMPANANTE } = await import("./huecos-estado.mjs");
  const { ACOMPANANTE_DE_CAMPO } = await import("./plan-verificacion.mjs");
  // (a) SILENCIO fail-closed: un campo que se escribe solo no estrena un «éste sí».
  assert.equal(rastroDeAcompanante({ entidad: "tarjeta", campo: "tasa" }), "");
  assert.equal(rastroDeAcompanante({ entidad: "no-existe", campo: "cat" }), "");
  assert.equal(rastroDeAcompanante(), "");
  // (b) TODA entrada de la tabla sale nombrada, con el CAMPO y jamás con la BANDERA: el repo es
  //     explícito en que `dia_pago` se escribe `--dia-pago` y que no son el mismo token.
  let vistas = 0;
  for (const [entidad, campos] of Object.entries(ACOMPANANTE_DE_CAMPO)) {
    for (const [campo, comp] of Object.entries(campos)) {
      const f = rastroDeAcompanante({ entidad, campo });
      assert.ok(f.startsWith(`${ROTULO_ACOMPANANTE} — `), `${entidad}.${campo}: ${f}`);
      assert.ok(f.includes(comp.campo), `${entidad}.${campo} no nombra su acompañante: ${f}`);
      if (comp.bandera !== comp.campo) {
        assert.ok(!f.includes(comp.bandera), `${entidad}.${campo} nombró la BANDERA en vez del campo: ${f}`);
      }
      // (c) Y NO HACE LA PREGUNTA: ésa mide 62 columnas y va donde se escribe, no donde se elige.
      assert.ok(!f.includes(comp.pregunta), `la pregunta entera no entra en el renglón: ${f}`);
      // (d) Ni un separador: viaja como columna 15 del TSV, y las catorce de la izquierda deciden.
      assert.ok(!/[\t\r\n]/.test(f), `una frase con separador rompería el TSV: ${JSON.stringify(f)}`);
      assert.ok(f.length <= 48, `el renglón del plan lleva 7 de sangría: ${f.length} + 7`);
      vistas += 1;
    }
  }
  assert.ok(vistas >= 1, "la tabla tiene que declarar al menos un acompañante, o esto no midió nada");
});

test("CLI · §ACOMPANANTE-PLAN EL PUNTO — el bloque del CAT deja de tener la cara de uno que se escribe solo", async () => {
  await conDir("acomp-plan-", async (dir) => {
    const { rastroDeAcompanante, ROTULO_ACOMPANANTE } = await import("./huecos-estado.mjs");
    const { ruta, centinelas } = await ledgerConCat(dir);
    const r = correr(["listar", "--plan"], ruta);
    assert.equal(r.code, 0, r.err);
    const plan = soloElPlan(r.out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const bloques = bloquesDelTexto(plan);
    const bloqueDe = (h) => bloques.find((x) => Number(x[0].trim().split(/\s+/)[0]) === h.n);

    // (a) N de N: todo hueco que el CONTRATO declara con acompañante lo NOMBRA en su bloque.
    const conComp = est.plan.huecos.filter((h) => h.acompanante);
    assert.ok(conComp.length >= 1, "el fixture tiene que rendir el hueco del CAT");
    for (const h of conComp) {
      const b = bloqueDe(h);
      assert.ok(b, `el plan tiene que dibujar el bloque de ${h.entidad}.${h.campo}`);
      assert.ok(b.some((l) => l.trim() === rastroDeAcompanante(h)),
        `el bloque de ${h.entidad}.${h.campo} no dice que arrastra otro campo:\n${b.join("\n")}`);
      // Y es EL MISMO hecho que el contrato publica: una declaración, no dos.
      assert.ok(b.join("\n").includes(h.acompanante.campo));
    }
    // (b) Y los que se escriben SOLOS no estrenan la línea: el silencio es fail-closed.
    for (const h of est.plan.huecos.filter((x) => !x.acompanante)) {
      assert.ok(!bloqueDe(h).some((l) => l.includes(ROTULO_ACOMPANANTE)),
        `${h.entidad}.${h.campo} se escribe solo y el plan dice que no`);
    }
    // (c) LA CARA. Quitando el ordinal, el nombre del campo y su sostén —lo que ya los distingue
    //     por otro motivo—, el bloque del CAT y el de `tasa` salían IDÉNTICOS: el único campo que
    //     necesita DOS hechos dibujaba la misma cara que uno que necesita uno.
    const cara = (h) => bloqueDe(h)
      .filter((l) => l.trim() !== h.porque)
      .map((l) => l.replace(/^ {2} *\d+ {2}/, "  N  ").replaceAll(h.campo, "<CAMPO>").replace(/verificar\.sh \d+/, "verificar.sh N"))
      .join("\n");
    const cat = est.plan.huecos.find((h) => h.campo === "cat");
    const tasa = est.plan.huecos.find((h) => h.campo === "tasa");
    assert.ok(cat && tasa, "el fixture necesita los dos señalables para que la cara sea comparable");
    assert.notEqual(cara(cat), cara(tasa),
      `el hueco que arrastra un segundo dato no puede salir igual que uno que no:\n${cara(cat)}`);

    // (d) Y no rinde ni un valor: el acompañante es un LITERAL de la tabla, no una lectura de fila.
    for (const c of centinelas) assert.ok(!plan.includes(c), `el plan filtró ${c}`);
  });
});

test("CLI · §ACOMPANANTE-PLAN va ÚLTIMA de las factuales y ANTES de lo que decide la escritura", async () => {
  await conDir("acomp-orden-", async (dir) => {
    const { rastroDeAcompanante, ROTULO_ACOMPANANTE } = await import("./huecos-estado.mjs");
    const { ruta } = await ledgerConCat(dir);
    const plan = soloElPlan(correr(["listar", "--plan"], ruta).out);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const cat = est.plan.huecos.find((h) => h.campo === "cat");
    const b = bloquesDelTexto(plan).find((x) => Number(x[0].trim().split(/\s+/)[0]) === cat.n);
    const iPor = b.findIndex((l) => l.trim() === cat.porque);
    const iComp = b.findIndex((l) => l.includes(ROTULO_ACOMPANANTE));
    const iCmd = b.findIndex((l) => l.includes("ops/verificar.sh"));
    assert.ok(iPor >= 0 && iComp >= 0 && iCmd >= 0, `el bloque tiene que tener las tres:\n${b.join("\n")}`);
    // El mismo orden que «Los Huecos»: el aviso va entre la cabecera del hueco y el formulario.
    assert.ok(iComp === iPor + 1, `el acompañante va PEGADO abajo del sostén: ${iPor} · ${iComp}`);
    assert.ok(iCmd > iComp, `el comando va después: ${iComp} · ${iCmd}`);
    // Y la línea entra en la terminal del capitán con su sangría de 7.
    for (const l of b) assert.ok(l.length <= 56 || !l.includes(ROTULO_ACOMPANANTE), `${l.length}: ${l}`);
  });
});

test("CLI · §ACOMPANANTE-OPS el guion lo dice en el carril que SÍ corre para ese campo", async () => {
  await conDir("acomp-ops-", async (dir) => {
    const { rastroDeAcompanante, ROTULO_ACOMPANANTE } = await import("./huecos-estado.mjs");
    const { ruta, centinelas } = await ledgerConCat(dir);
    const est = JSON.parse(correr(["listar", "--json"], ruta).out);
    const cat = est.plan.huecos.find((h) => h.campo === "cat");
    assert.equal(cat.via, "señalar",
      "si el CAT dejara de ser señalable, este test mide otra cosa: `viaDeSlot` decide el carril");
    const s = correrOps(cat.n, ruta);
    // (a) LA FRASE, la MISMA que el plan, y ARRIBA de la línea que entrega el proceso: dicha
    //     después llega cuando el capitán ya está mirando el OCR.
    const frase = rastroDeAcompanante(cat);
    assert.ok(s.includes(`  ${frase}`), `el guion no dice que el CAT arrastra su supuesto:\n${s}`);
    const iComp = s.indexOf(frase);
    const iVia = s.indexOf("se cierra SEÑALANDO");
    assert.ok(iVia > iComp, `el aviso va ANTES de entregar el proceso: ${iComp} · ${iVia}`);
    // (b) Y los que se escriben solos no lo llevan: el '-' es la ausencia, no un renglón.
    for (const h of est.plan.huecos.filter((x) => !x.acompanante)) {
      assert.ok(!correrOps(h.n, ruta).includes(ROTULO_ACOMPANANTE),
        `${h.entidad}.${h.campo} se escribe solo y el guion dice que no`);
    }
    // (c) Ni un valor del modelo en ninguna de las salidas.
    for (const c of centinelas) assert.ok(!s.includes(c), `el guion filtró ${c}`);
  });
});

test("§ACOMPANANTE una sola definición: ni el plan ni el CLI ni el shell deciden por el nombre `cat`", () => {
  const leer = (p) => readFileSync(join(RAIZ, p), "utf8")
    .split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*|#)/.test(l)).join("\n");
  const est = leer("scripts/lib/huecos-estado.mjs");
  assert.equal((est.match(/export function rastroDeAcompanante\(/g) || []).length, 1);
  assert.match(est, /const acompanante = rastroDeAcompanante\(h\);/, "`rastrosDeHuecos` la PIDE");
  // El plan la RECIBE ya redactada (no puede importar `huecos-estado.mjs`: el ciclo va al revés).
  const planMjs = leer("scripts/lib/plan-verificacion.mjs");
  assert.match(planMjs, /r\.acompanante/, "el renglón del plan consume el rastro");
  assert.ok(!planMjs.includes("no se escribe solo"), "el plan no escribe el rótulo: lo recibe");
  // Y NADIE decide por el nombre del campo: la tabla es la autoridad, en los tres idiomas.
  const sh = leer("ops/verificar.sh");
  assert.ok(!/=\s*"?cat"?\b/.test(sh), "un `if [ \"$CAMPO\" = cat ]` sería la regla escrita en shell");
  assert.ok(!sh.includes("no se escribe solo"), "el guion no redacta el aviso: lo imprime");
  const cli = leer("scripts/verificar.mjs");
  assert.ok(!cli.includes("no se escribe solo"), "el CLI tampoco lo redacta");
  assert.match(cli, /rastro\.acompanante \|\| "-"/, "la columna 15 sale del rastro compartido");
});
