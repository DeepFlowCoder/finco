// perfil-de-artefacto.test — fija la INTENCIÓN de P1+P4, no la redacción.
//
// P1: el perfil sale del ARTEFACTO (la carpeta del archivo), no del proceso. El bug que cerró
//     esto: ingesta comparaba `institucion === "amex"` (string exacto) y regresion usaba UN flag
//     global; "amex/Amex2" nunca era "amex" ⇒ caía en `generico`, que no declara totales
//     (fail-open: se ingiere sin aserción de saldo y sale con exit 0).
// P4: los comandos que EMITE el sistema son ejecutables tal cual y NUNCA caen en generico por
//     omisión: siempre llevan --institucion y --perfil derivados de la carpeta.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  resolverPerfil, institucionRaiz, claveDePerfil, perfilEsAsertivo,
  politicaDeGenericoResuelto, comandoIngesta, entradaSinAsercion,
  bancoDeInstitucion, dpiOcrDeArtefacto, refuerzoPieOcrDeArtefacto, sinTrazosDeArtefacto, rayasDeArtefacto,
  psmOcrDeArtefacto, refuerzoDetalleOcrDeArtefacto, citarShell,
} from "./perfil-de-artefacto.mjs";
import { PERFILES } from "./pdf-estado.mjs";
import { armarChecklist } from "./checklist.mjs";
import { fuenteDelComando, fuenteDeLaParte, fuenteDeLaFamilia } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";

// ─── P1 — resolución POR ARTEFACTO ──────────────────────────────────────────────────────────

test("P1 — 'amex/Amex2' resuelve al perfil amex (el caso que HOY cae en generico por string exacto)", () => {
  const r = resolverPerfil({ institucion: "amex/Amex2" });
  assert.equal(r.perfilId, "amex");
  assert.equal(r.via, "por-institucion");
  assert.equal(r.asertivo, true, "amex declara totales ⇒ la ingesta SÍ puede afirmar el saldo");
});

test("P1 — la institución es el PRIMER segmento: 'amex' directo también resuelve amex", () => {
  assert.equal(resolverPerfil({ institucion: "amex" }).perfilId, "amex");
});

test("P1 — case-insensitive: 'AMEX/Foo' resuelve amex (preserva el .toLowerCase() del código viejo)", () => {
  assert.equal(resolverPerfil({ institucion: "AMEX/Foo" }).perfilId, "amex");
});

// ─── T1 (C4/Opción B firmada) — claveDePerfil: el ruteo del LECTOR por forma de ruta ────────
// El ruteo NO lo prueba la suite vieja (tests 35-42/58-63/101-106 pasan por el FALLBACK a
// generico, no por el ruteo). Este es su rojo/verde propio. La clave = qué LECTOR; el sufijo
// aparece SÓLO cuando un emisor necesita >1 lector (hoy: santander débito+crédito).
test("T1 — claveDePerfil rutea el lector por forma de ruta (regla 1-4 firmada)", () => {
  // regla 1 — _cuentas/<banco> = cuenta de captación/débito, por el 2º segmento
  assert.equal(claveDePerfil("_cuentas/santander"), "santander-débito");
  // regla 2 — <banco>/<tarjeta> = tarjeta de crédito (santander: Fiesta/Unique/likeu comparten lector)
  assert.equal(claveDePerfil("santander/likeu"), "santander-crédito");
  assert.equal(claveDePerfil("santander/Fiesta Rewards"), "santander-crédito");
  // regla 2 (excepción amex) — un solo lector aunque tenga subcarpeta: amex/Amex2 → amex, sin sufijo
  assert.equal(claveDePerfil("amex/Amex2"), "amex");
  // regla 3 — <banco> de un solo segmento = un producto por carpeta ⇒ clave = emisor, sin sufijo
  assert.equal(claveDePerfil("bbva"), "bbva");
  assert.equal(claveDePerfil("hsbc"), "hsbc"); // tipo SIN asumir (nunca OCR, sin medir): lo firma T9
  assert.equal(claveDePerfil("amex"), "amex");
  // case-insensitive en el banco; sin ruta derivable ⇒ generico
  assert.equal(claveDePerfil("AMEX/Foo"), "amex");
  assert.equal(claveDePerfil(""), "generico");
  assert.equal(claveDePerfil(null), "generico");
});

test("T1 — captación y cuenta-corriente COMPARTEN clave débito: un lector, dos cuentas", () => {
  // ambas viven bajo _cuentas/santander (2 segmentos); el NOMBRE de archivo las separa vía
  // resolverCuenta, NO el lector. Por eso su clave de perfil es la MISMA — el perfil es el lector.
  assert.equal(claveDePerfil("_cuentas/santander"), "santander-débito");
  assert.equal(claveDePerfil("_cuentas/santander/cualquier-cosa"), "santander-débito");
});

test("P1 — clave derivada SIN perfil aún (hsbc): cae a generico, `via` lo DICE (fallback B, no silencioso)", () => {
  // Bajo Opción B (C4): la clave se deriva pero su perfil-lector nace en su tanda (T8/T9/T10).
  // El fallback NO es silencioso — `via` distingue "clave-sin-perfil" de "generico-resuelto".
  // ESTA LISTA SE QUEDÓ SIN INSTITUCIONES REALES, y por eso la vigila una SINTÉTICA.
  // `_cuentas/santander` salió cuando nació su lector (recibo 0113); `hsbc` salió cuando nació
  // su bloque de totales (SPEC-F2§H1); y `santander/<tarjeta>` salió cuando nació el suyo
  // (SPEC-F2§B11). Las tres son buenas noticias — pero dejar el objeto VACÍO habría convertido
  // este test en un bucle que no corre y afirma nada, o sea un guard MUERTO justo cuando el
  // fallback sigue vivo en el código. Se re-apunta a un emisor que no existe, que es lo que
  // realmente vigila: el MISMO recurso que el recibo 0113 §note usó para el guard de
  // `extraerMovimientos` cuando su motivo dejó de ser alcanzable desde `resolverPerfil`.
  const esperado = {
    "bancomer/tarjeta-sintetica": "bancomer-crédito",
  };
  for (const [inst, clave] of Object.entries(esperado)) {
    const r = resolverPerfil({ institucion: inst });
    assert.equal(r.perfilId, "generico", inst);
    assert.equal(r.via, "clave-sin-perfil", inst);        // ≠ "generico-resuelto": hubo clave, falta el perfil
    assert.equal(r.claveDerivada, clave, inst);
    assert.equal(r.asertivo, false, `${inst}: generico no declara totales`);
  }
});

test("SPEC-F1§A2 — la cuenta de DÉBITO resuelve a su propio lector, con convención 'activo'", () => {
  // EL DEFECTO QUE CIERRA, medido en disco antes de escribir el perfil: `_cuentas/santander`
  // derivaba la clave `santander-débito` pero caía por fallback B a `generico`, que declara
  // `convencionSaldo: "deuda"`. Con esa convención `deltaSaldo` INVIERTE el signo: un depósito
  // de sueldo BAJABA el saldo, sin error y con exit 0. La cuenta corriente es el otro lado del
  // libro, no una tarjeta con el signo cambiado.
  for (const inst of ["_cuentas/santander", "_cuentas/santander/captacion"]) {
    const r = resolverPerfil({ institucion: inst });
    assert.equal(r.claveDerivada, "santander-débito", inst);
    assert.equal(r.perfilId, "santander-débito", inst);
    assert.equal(r.via, "por-institucion", inst);          // ya NO es "clave-sin-perfil"
    assert.equal(r.perfil.convencionSaldo, "activo", `${inst}: un saldo de débito es un ACTIVO`);
  }
  // Y las de CRÉDITO no se contagian: siguen siendo deuda.
  for (const inst of ["amex/Amex2", "bbva"]) {
    assert.equal(resolverPerfil({ institucion: inst }).perfil.convencionSaldo, "deuda", inst);
  }
});

test("SPEC-F1§A2 — el perfil de débito NO finge lo que no midió, y ahora SÍ midió su lector", () => {
  const { perfil } = resolverPerfil({ institucion: "_cuentas/santander" });
  // Lo que NO aplica a una cuenta corriente sigue AUSENTE, no en cero: un `tasa: 0` o un
  // `pago: 0` afirmarían que se midieron y dieron cero. `corte` es el caso interesante: SÍ
  // está declarado, y en null — porque la fila trae la fecha COMPLETA (`DD-MMM-YYYY`), así
  // que el corte no participa de resolver el mes. Eso es una medición, no una ausencia.
  for (const campo of ["tasa", "pago", "msi", "limite", "tolerancia_centavos", "tablaResumen"]) {
    assert.ok(!(campo in perfil), `'${campo}' no aplica a una cuenta corriente: debe estar AUSENTE, no en cero`);
  }
  assert.equal(perfil.corte, null, "la fecha es explícita en la fila: no hay corte que aplicar");
  // Recibo 0113 — lo que el 0101 dejó nombrado como faltante ya está calibrado contra los
  // estados reales (por formas y conteos, sin abrir un monto). El test cambia de sentido a
  // propósito: fija que el lector EXISTE, no que falta.
  assert.equal(typeof perfil.esMovimiento, "function", "la silueta de fila nació (recibo 0113)");
  assert.equal(typeof perfil.calibrar, "function", "y las columnas se leen del documento, no de una constante");
  assert.equal(perfil.formaTotales, "santander-débito");
  assert.equal(perfilEsAsertivo(perfil), true, "con bloque de totales, la ingesta ya puede afirmar un saldo");
});

test("SPEC-F2§B11 — las TRES tarjetas Santander resuelven a su lector, y comparten UNO solo", () => {
  // EL BLOQUEO QUE CIERRA, medido: `santander/<tarjeta>` derivaba la clave `santander-crédito`
  // desde siempre pero caía por fallback B a `generico`, que no declara totales ⇒ los 21
  // estados se rechazaban por `perfil-sin-asercion`. El rechazo era CORRECTO; lo que faltaba
  // era el lector.
  //
  // UN lector para los tres productos, y no por comodidad: medido por el canal leak-safe sobre
  // los 21 estados, los tres imprimen el mismo resumen en las mismas columnas y comparten la
  // firma dominante de fila. Tres perfiles habrían sido tres copias del mismo hecho.
  for (const inst of ["santander/likeu", "santander/Fiesta Rewards", "santander/Unique Rewards"]) {
    const r = resolverPerfil({ institucion: inst });
    assert.equal(r.claveDerivada, "santander-crédito", inst);
    assert.equal(r.perfilId, "santander-crédito", inst);
    assert.equal(r.via, "por-institucion", inst);          // ya NO es "clave-sin-perfil"
    assert.equal(r.asertivo, true, `${inst}: con bloque de totales la ingesta ya puede afirmar el saldo`);
    assert.equal(r.perfil.convencionSaldo, "deuda", `${inst}: una tarjeta de crédito es DEUDA`);
    assert.equal(typeof r.perfil.esMovimiento, "function", `${inst}: la silueta de fila existe`);
  }
  // y el débito de Santander NO se contagia: sigue siendo su propio lector, del otro lado del libro.
  assert.equal(resolverPerfil({ institucion: "_cuentas/santander" }).perfilId, "santander-débito");
});

test("P1 — 'bbva' resuelve al perfil bbva (segundo emisor de crédito con lector propio)", () => {
  const r = resolverPerfil({ institucion: "bbva" });
  assert.equal(r.perfilId, "bbva");
  assert.equal(r.via, "por-institucion");
  assert.equal(r.claveDerivada, "bbva");
  assert.equal(r.asertivo, true, "bbva declara totales ⇒ la ingesta SÍ puede afirmar el saldo");
});

test("P1 — SIN clave derivable (institución vacía) ⇒ generico-resuelto: el OTRO caso, distinto del fallback", () => {
  const r = resolverPerfil({ institucion: "" });
  assert.equal(r.perfilId, "generico");
  assert.equal(r.via, "generico-resuelto"); // no había clave que derivar (no es lo mismo que "clave-sin-perfil")
});

test("institucionRaiz — primer segmento; tolera '/' , '\\', espacios y vacío", () => {
  assert.equal(institucionRaiz("amex/Amex2"), "amex");
  assert.equal(institucionRaiz("_cuentas/santander"), "_cuentas");
  assert.equal(institucionRaiz("santander/Fiesta Rewards"), "santander");
  assert.equal(institucionRaiz("amex\\Amex2"), "amex");
  assert.equal(institucionRaiz(""), "");
  assert.equal(institucionRaiz(null), "");
});

test("bancoDeInstitucion — el segmento con el que `ops/dev/senalar-ocr.sh` encuentra la carpeta", () => {
  assert.equal(bancoDeInstitucion("hsbc"), "hsbc");
  assert.equal(bancoDeInstitucion("santander/likeu"), "santander"); // crédito: el banco, no la tarjeta
  assert.equal(bancoDeInstitucion("santander/Fiesta Rewards"), "santander");
  assert.equal(bancoDeInstitucion("_cuentas/santander"), "santander"); // débito: el 2º segmento, no `_cuentas`
  assert.equal(bancoDeInstitucion("amex/Amex2"), "amex");
  assert.equal(bancoDeInstitucion("bbva"), "bbva");
  assert.equal(bancoDeInstitucion(""), "");
  assert.equal(bancoDeInstitucion(null), "");
});

test("perfilEsAsertivo — true sólo si declara bloque de totales (tabla, bbva, hsbc, santander o etiquetas)", () => {
  assert.equal(perfilEsAsertivo(resolverPerfil({ institucion: "amex" }).perfil), true);
  assert.equal(perfilEsAsertivo(resolverPerfil({ institucion: "bbva" }).perfil), true);
  // SPEC-F2§H1 — hsbc YA declara su bloque (y su ecuación lo guarda). Que sea asertivo no lo
  // vuelve ingerible: sigue sin lector de movimientos, y ése es otro gate.
  assert.equal(perfilEsAsertivo(resolverPerfil({ institucion: "hsbc" }).perfil), true);
  // SPEC-F2§B11 — las tres tarjetas Santander también declaran el suyo desde que nació su lector.
  assert.equal(perfilEsAsertivo(resolverPerfil({ institucion: "santander/likeu" }).perfil), true);
  assert.equal(perfilEsAsertivo(resolverPerfil({ institucion: "_cuentas/santander" }).perfil), true);
  // YA NO QUEDA UN EMISOR REAL SIN TOTALES, así que el testigo del NO es uno SINTÉTICO. Dejar el
  // caso falso sin cubrir volvería este test una lista de verdades, y `perfilEsAsertivo` es lo
  // que decide si la ingesta puede afirmar un saldo: su rama `false` es la que hay que probar.
  assert.equal(perfilEsAsertivo(resolverPerfil({ institucion: "bancomer/tarjeta-sintetica" }).perfil), false);
});

test("P1 — --perfil override gana SÓLO cuando el llamador lo pasa (override de un --file puntual)", () => {
  const conOverride = resolverPerfil({ institucion: "bbva", override: "amex" });
  assert.equal(conOverride.via, "override");
  assert.equal(conOverride.perfilId, "amex");
  // sin override, bbva NO es amex aunque el flag exista en otro lado: nada de flag global
  assert.equal(resolverPerfil({ institucion: "bbva" }).perfilId, "bbva");
});

test("resolverPerfil — override a un perfil inexistente TIRA perfil-desconocido (fail-closed)", () => {
  assert.throws(() => resolverPerfil({ institucion: "amex", override: "no-existe" }), /perfil-desconocido/);
});

// ─── el SEAM del titular: decidido en "rechazo" (2026-08-14), con salida de emergencia ──────────

test("SEAM — politicaDeGenericoResuelto es 'rechazo' (decisión del titular: fail-closed ruidoso)", () => {
  const p = politicaDeGenericoResuelto();
  assert.ok(p === "declarado" || p === "rechazo", "la política sólo tiene dos valores válidos");
  assert.equal(p, "rechazo");
});

test("HUELLA — entradaSinAsercion es JSONL (misma forma que bendiciones.log), leak-safe, con motivo", () => {
  const linea = entradaSinAsercion({ fecha: "2026-08-14T00:00:00Z", institucion: "bbva", periodo: "2026-03", sha: "abc123", perfil: "generico", motivo: "cierre urgente, calibro después" });
  assert.ok(linea.endsWith("\n"), "append-only: una línea terminada en \\n");
  const obj = JSON.parse(linea);
  assert.equal(obj.institucion, "bbva");
  assert.equal(obj.periodo, "2026-03");
  assert.equal(obj.origen_sha256, "abc123");
  assert.equal(obj.perfil, "generico");
  assert.equal(obj.motivo, "cierre urgente, calibro después"); // el motivo es lo que la hace auditable
  // leak-safe: la huella son metadatos, jamás un monto — ningún número con forma de centavos/pesos
  assert.ok(!/\$|centavos|\d+\.\d{2}/.test(linea), "la huella no debe cargar montos");
});

// ─── P4 — comandos emitidos EJECUTABLES, sin agujero de generico ─────────────────────────────

test("P4 — comandoIngesta trae --file, --institucion y --perfil DERIVADO de la carpeta", () => {
  const cmd = comandoIngesta({ ruta: "data/estados_cuenta/amex/Amex2/x.pdf", institucion: "amex/Amex2", periodo: "2026-02" });
  assert.match(cmd, /--file data\/estados_cuenta\/amex\/Amex2\/x\.pdf/);
  assert.match(cmd, /--institucion amex\/Amex2/);
  assert.match(cmd, /--perfil amex/);
  assert.match(cmd, /--periodo 2026-02/);
});

test("P4 — NINGÚN comando emitido puede caer en generico por OMISIÓN: siempre --perfil explícito", () => {
  for (const inst of ["amex/Amex2", "bbva", "hsbc", "santander/likeu", "_cuentas/santander"]) {
    const cmd = comandoIngesta({ ruta: `data/estados_cuenta/${inst}/x.pdf`, institucion: inst, periodo: "2026-02" });
    assert.match(cmd, /--perfil \S+/, `${inst}: el comando salió sin --perfil`);
  }
});

test("P4 honesto — el comando de un perfil NO asertivo AVISA que saldrá RECHAZADO y nombra la salida", () => {
  // El testigo era `hsbc`, y dejó de serlo cuando nació su bloque de totales (SPEC-F2§H1);
  // después fue `santander/likeu`, y dejó de serlo cuando nació el suyo (SPEC-F2§B11). Ya no
  // queda un emisor REAL sin totales — buena noticia — así que el aviso lo prueba un emisor
  // SINTÉTICO. El aviso sigue vivo en el código y tiene que seguir probado.
  const cmd = comandoIngesta({ ruta: "data/estados_cuenta/bancomer/tarjeta-sintetica/2026-03.pdf", institucion: "bancomer/tarjeta-sintetica", periodo: "2026-03" });
  assert.match(cmd, /--institucion bancomer\/tarjeta-sintetica --perfil generico/, "el comando base sigue completo");
  assert.match(cmd, /RECHAZADO/, "avisa antes, no falla en la cara sin decir nada");
  assert.match(cmd, /--sin-asercion --motivo/, "nombra la salida de emergencia deliberada");
});

test("P4 honesto — el comando de un perfil asertivo (amex) NO lleva aviso: es ejecutable liso", () => {
  const cmd = comandoIngesta({ ruta: "data/estados_cuenta/amex/Amex2/x.pdf", institucion: "amex/Amex2", periodo: "2026-03" });
  assert.ok(!/RECHAZADO/.test(cmd), "amex es asertivo: no hay nada que avisar");
  assert.ok(!/--sin-asercion/.test(cmd));
});

test("P4 — el CHECKLIST emite el comando de ingesta con el perfil RESUELTO por archivo", () => {
  const docsEnDisco = [
    { institucion: "amex/Amex2", periodo: "2026-02", ruta: "data/estados_cuenta/amex/Amex2/2026-02-11.pdf" },
    { institucion: "bbva", periodo: "2026-03", ruta: "data/estados_cuenta/bbva/2026-03.pdf" },
  ];
  const r = armarChecklist({
    hoy: "2026-08-14", docsEnDisco,
    cobertura: { total: { cargados: 0, enDisco: 2, faltan: 0, ilegibles: 0, exigibles: 2 } },
  });
  const enDisco = r.secciones.find((s) => s.nombre === "documentos").items.find((i) => i.id === "docs.en-disco");
  assert.ok(enDisco, "el item docs.en-disco existe");
  const pasos = enDisco.arreglo.pasos;
  const texto = pasos.join("\n");
  assert.match(texto, /--institucion amex\/Amex2 --perfil amex/);
  assert.match(texto, /--institucion bbva --perfil bbva/);
  // invariante DURO de P4: cada paso que invoque ingesta-pdf lleva --perfil (jamás el comando a secas)
  for (const p of pasos) {
    if (p.includes("ingesta-pdf.mjs")) assert.match(p, /--perfil \S+/, `paso de ingesta sin --perfil: ${p}`);
  }
});

test("P4 — sin docsEnDisco (sólo conteos) el item NO emite un comando de ingesta incompleto", () => {
  const r = armarChecklist({
    hoy: "2026-08-14",
    cobertura: { total: { cargados: 0, enDisco: 3, faltan: 0, ilegibles: 0, exigibles: 3 } },
  });
  const enDisco = r.secciones.find((s) => s.nombre === "documentos").items.find((i) => i.id === "docs.en-disco");
  const texto = enDisco.arreglo.pasos.join("\n");
  assert.ok(!texto.includes("ingesta-pdf.mjs"), "el fallback NO debe emitir el comando a secas que caía en generico");
});

test("SPEC-F2§B11 — la RESOLUCIÓN del OCR sale del perfil, y sólo de los que la midieron", () => {
  // MEDIDO: con el default de 300 dpi el mes más movido de Fiesta capturó 8 movimientos y a 450
  // capturó 46, con el resto del cableado idéntico. Y la escalera NO es monótona: 600 devuelve
  // lo mismo que 300. O sea que el punto bueno es un hecho de ESA familia de documentos.
  assert.equal(dpiOcrDeArtefacto({ institucion: "santander/likeu" }), 450);
  assert.equal(dpiOcrDeArtefacto({ institucion: "santander/Fiesta Rewards" }), 450);
  // Los que NO lo midieron se quedan con el default de `extraerPaginas`: subirlo para todos
  // habría cambiado de rebote lo que leen el débito y hsbc, que no se midieron acá.
  for (const inst of ["_cuentas/santander", "hsbc", "bbva", "amex/Amex2"]) {
    assert.equal(dpiOcrDeArtefacto({ institucion: inst }), null, inst);
  }
  // NO TIRA ante un override inexistente: esto es un default, y el error de ese override ya
  // lo emite `resolverPerfil`, que es quien debe hacerlo.
  assert.equal(dpiOcrDeArtefacto({ institucion: "bbva", override: "no-existe" }), null);
});

test("SPEC-F2§B11 — el CLI le pasa a extraerPaginas el dpi del perfil, no una constante suya", () => {
  // Guard por SINTAXIS (mismo recurso que el del `/dev/tty` de 0108): si alguien vuelve a
  // escribir el dpi a mano en el CLI, el default con procedencia se queda sin efecto y nadie
  // se entera — la lectura vuelve a 300 y el estado entra con 1 de cada 5 filas.
  const CLI = fuenteDeLaParte("lectura");
  assert.match(CLI, /dpiOcrDeArtefacto\(\{ institucion: args\.institucion, override: args\.perfil \}\)/);
  assert.match(CLI, /dpi: dpiEfectivo/);
  assert.match(CLI, /Number\(args\.dpi\) \|\| dpiDelPerfil \|\| undefined/, "--dpi explícito tiene que seguir ganando");
});

test("pie OCR — el refuerzo 600/Vision está cerrado al crédito y el CLI lo anuncia", () => {
  assert.deepEqual(refuerzoPieOcrDeArtefacto({ institucion: "santander/likeu" }),
    { motor: "vision", dpi: 600 });
  assert.deepEqual(refuerzoPieOcrDeArtefacto({ institucion: "santander/Fiesta Rewards" }),
    { motor: "vision", dpi: 600 });
  for (const inst of ["_cuentas/santander", "hsbc", "bbva", "amex/Amex2"]) {
    assert.equal(refuerzoPieOcrDeArtefacto({ institucion: inst }), null, inst);
  }

  const CLI = fuenteDeLaParte("lectura");
  assert.match(CLI, /extraerTotales\(paginas, perfilParaPie\)\?\.motivo === "importe-del-pie-ilegible"/,
    "la segunda lectura no es un fallback general: la pide el motivo exacto");
  assert.match(CLI, /refuerzo del pie:/, "un cambio de motor/resolución nunca ocurre en silencio");
});

test("SPEC-F2§H1 — el DES-LINEADO lo declara el perfil, y la lista es CERRADA (sólo hsbc)", () => {
  // Tercera hermana de `dpiOcr` y `lecturaOcr`: las tres contestan CÓMO SE LEE ESTE EMISOR y las
  // tres son hechos medidos de esa familia de documentos.
  assert.equal(sinTrazosDeArtefacto({ institucion: "hsbc" }), true);
  // Y NO SE AMPLÍA POR ANALOGÍA: está MEDIDO que no transfiere. `corriente 2026-01` sigue
  // `bloque-de-totales-no-formado` y `fiesta 2026-01` sigue con su pie no reconocido, CON y SIN
  // trazos — sus bloqueos son de otra clase. Los otros emisores traen capa vectorial igual; lo
  // que no traen es la evidencia de que quitársela sirva.
  for (const inst of ["_cuentas/santander", "santander/Fiesta Rewards", "santander/likeu", "bbva", "amex", "amex/Amex2"]) {
    assert.equal(sinTrazosDeArtefacto({ institucion: inst }), false, inst);
  }
  const conDeslineado = Object.entries(PERFILES).filter(([, p]) => p.sinTrazosOcr === true).map(([k]) => k);
  assert.deepEqual(conDeslineado, ["hsbc"], "la lista es CERRADA: agregar uno pide su propia medición");
  // NO TIRA ante un override inexistente, igual que sus hermanas: es un default con procedencia.
  assert.equal(sinTrazosDeArtefacto({ institucion: "bbva", override: "no-existe" }), false);
});

test("SPEC-F2§H1 — el CLI consulta el des-lineado al perfil, y NO lo activa sin --ocr", () => {
  // Guard por SINTAXIS, mismo recurso que el del dpi. Dos cosas que no pueden perderse:
  // que se consulte por la ÚNICA resolución de perfil (y no una tabla propia del CLI), y que
  // vaya condicionado a `--ocr` — el des-lineado actúa sobre el RÁSTER, y por el camino de la
  // capa de texto anunciarlo sería anunciar una lectura que no ocurrió.
  const CLI = fuenteDeLaParte("lectura");
  assert.match(CLI, /!!args\.ocr && sinTrazosDeArtefacto\(\{ institucion: args\.institucion, override: args\.perfil \}\)/);
  assert.match(CLI, /sinTrazos,/, "y se le pasa a extraerPaginas");
  // Y NO hay bandera: una que sólo puede coincidir con el perfil es un segundo nombre del mismo
  // hecho, y una que pueda discrepar es la puerta a des-linear emisores donde está medido que
  // no sirve. La lista blanca de banderas es la que lo fija.
  assert.equal(/BANDERAS = new Set\(\[[^\]]*"sin-trazos"/.test(fuenteDeLaFamilia()), false,
    "el des-lineado NO es una bandera de CLI: lo declara el perfil");
});

test("SPEC-F2§B11-GEO — LEER las rayas lo declara el perfil, y la lista es CERRADA (sólo santander-crédito)", () => {
  // CUARTA hermana. Y NO ES `sinTrazosOcr`: aquélla QUITA los trazos antes de rasterizar (el mal
  // de hsbc, tinta que estorba), ésta los LEE (borde que informa). Son los dos usos de la misma
  // señal y son INDEPENDIENTES.
  assert.equal(rayasDeArtefacto({ institucion: "santander/likeu" }), true);
  assert.equal(rayasDeArtefacto({ institucion: "santander/Fiesta Rewards" }), true);
  for (const inst of ["hsbc", "_cuentas/santander", "bbva", "amex", "amex/Amex2"]) {
    assert.equal(rayasDeArtefacto({ institucion: inst }), false, inst);
  }
  const conRayas = Object.entries(PERFILES).filter(([, p]) => p.rayasDeTabla === true).map(([k]) => k);
  assert.deepEqual(conRayas, ["santander-crédito"], "la lista es CERRADA: agregar uno pide su propia medición");
  assert.equal(rayasDeArtefacto({ institucion: "bbva", override: "no-existe" }), false, "no tira");
});

test("SPEC-F2§B11-GEO — las DOS listas son DISJUNTAS hoy, y eso NO es un descuido", () => {
  // Que la rejilla de santander INFORME está razonado (el alcance no tenía tercera fuente, y las
  // rayas no pasan por el OCR). Que ESTORBE no está medido — lo mide el bloque (f) de
  // `ops/dev/sondeo.sh` sobre los documentos reales. Meterlo en `sinTrazosOcr` por analogía es
  // exactamente la conjetura que esa lista cerrada existe para impedir; y al revés, hsbc no
  // recibe lector de rejilla porque su alcance no depende de eso.
  const deslinean = Object.entries(PERFILES).filter(([, p]) => p.sinTrazosOcr === true).map(([k]) => k);
  const leen = Object.entries(PERFILES).filter(([, p]) => p.rayasDeTabla === true).map(([k]) => k);
  assert.deepEqual(deslinean.filter((k) => leen.includes(k)), [],
    "si un perfil entra en las dos, tiene que ser con DOS mediciones, no con una analogía");
});

test("SPEC-F2§B11-GEO — el CLI consulta las rayas al perfil, y NO las cuelga de --ocr", () => {
  // Guard por SINTAXIS. La diferencia con el des-lineado es la que importa: aquél actúa sobre el
  // RÁSTER y sin rasterizador no querría decir nada; las rayas se leen del ARCHIVO y valen igual
  // por el camino de la capa de texto. Colgarlas de `--ocr` las esconderría justo donde no hay
  // OCR al que culpar.
  const CLI = fuenteDeLaParte("lectura");
  const familia = fuenteDeLaFamilia();
  assert.match(CLI, /const conRayas = rayasDeArtefacto\(\{ institucion: args\.institucion, override: args\.perfil \}\)/);
  assert.match(CLI, /rayas: conRayas/, "y se le pasa a extraerPaginas");
  assert.equal(/!!args\.ocr && rayasDeArtefacto/.test(familia), false, "NO cuelga de --ocr");
  assert.equal(/BANDERAS = new Set\(\[[^\]]*"rayas"/.test(familia), false,
    "leer la capa vectorial NO es una bandera de CLI: lo declara el perfil");
});

test("SPEC-F2§B11 — la SEGMENTACIÓN del fondo se declara POR PRODUCTO, y la lista es CERRADA", () => {
  // QUINTA hermana. MEDIDO (recibo 0208): el detalle de `likeu` no imprime fecha legible con el
  // psm default (0 filas y 0 renglones de pie en 8 de 9 estados) y con `psm 11` da 22-40 filas Y
  // su pie en los 9. Y `unique rewards` pierde la ETIQUETA del pie en 2 de 7 con el default
  // (`renglonesDePie`=0 ⇒ `totales-incompletos`, un motivo FALSO: la etiqueta está impresa) y la
  // lee en 7 de 7 con `psm 11`. Fiesta lee con la de siempre: no se mueve por analogía.
  assert.equal(psmOcrDeArtefacto({ institucion: "santander/likeu" }), "11");
  assert.equal(psmOcrDeArtefacto({ institucion: "santander/Unique Rewards" }), "11");
  // La búsqueda NO distingue mayúsculas: la carpeta del capitán y la clave del perfil no tienen
  // por qué coincidir en caso, y una clave que sólo matchea con la ortografía exacta es una
  // trampa de tipeo, no un guard.
  assert.equal(psmOcrDeArtefacto({ institucion: "santander/Likeu" }), "11");
  // El TERCER plástico del MISMO perfil se queda con la lectura de siempre: la tabla es por
  // producto, y declararla a nivel de perfil se los cambiaría a los tres a la vez.
  for (const inst of ["santander/Fiesta Rewards",
    "_cuentas/santander", "hsbc", "bbva", "amex", "amex/Amex2"]) {
    assert.equal(psmOcrDeArtefacto({ institucion: inst }), null, inst);
  }
  // LA LISTA ES CERRADA, y en las dos direcciones: sólo `likeu` y `unique rewards` dentro del
  // perfil, y ningún otro perfil declara la tabla. Agregar una entrada pide su propia medición,
  // jamás una analogía.
  assert.deepEqual(Object.keys(PERFILES["santander-crédito"].psmOcrPorProducto), ["likeu", "unique rewards"]);
  const conTabla = Object.entries(PERFILES).filter(([, p]) => p.psmOcrPorProducto != null).map(([k]) => k);
  assert.deepEqual(conTabla, ["santander-crédito"]);
  // NO TIRA ante un override inexistente, igual que sus hermanas: es un default con procedencia.
  assert.equal(psmOcrDeArtefacto({ institucion: "bbva", override: "no-existe" }), null);
});

test("SPEC-F2§B11 — el CLI le pasa a extraerPaginas el psm del producto, no una constante suya", () => {
  // Guard por SINTAXIS, mismo recurso que el del dpi: si alguien vuelve a leer likeu con el
  // default, el estado sale `sin-movimientos-reconocidos` y nadie sabe por qué. Y que NO sea una
  // bandera de CLI — una que sólo puede coincidir con el perfil es un segundo nombre del mismo
  // hecho, y una que pueda discrepar lee un producto con la segmentación de otro.
  const CLI = fuenteDeLaParte("lectura");
  assert.match(CLI, /psmOcrDeArtefacto\(\{ institucion: args\.institucion, override: args\.perfil \}\)/);
  assert.match(CLI, /lectura: \{ psm: psmDelProducto \}/, "y se le pasa a extraerPaginas");
  assert.equal(/BANDERAS = new Set\(\[[^\]]*"psm"/.test(fuenteDeLaFamilia()), false,
    "la segmentación declarada NO es una bandera de CLI: la declara el perfil");
});

test("SPEC-F2§B11-refuerzo — la SEGUNDA lectura la declara el perfil, y la lista es CERRADA", () => {
  // SEXTA hermana. MEDIDO (scout 2026-09-27): Vision 600 sube el cuadre de santander-crédito de
  // 1/25 a 10/25, y REGRESA débito (pierde la partición por regiones) y no sirve en hsbc
  // (0132/0151). Por eso el refuerzo vive en el perfil y la lista es CERRADA: un solo miembro hoy.
  assert.deepEqual(refuerzoDetalleOcrDeArtefacto({ institucion: "santander/likeu" }), { motor: "vision", dpi: 600 });
  assert.deepEqual(refuerzoDetalleOcrDeArtefacto({ institucion: "santander/Fiesta Rewards" }), { motor: "vision", dpi: 600 });
  assert.deepEqual(refuerzoDetalleOcrDeArtefacto({ institucion: "santander/Unique Rewards" }), { motor: "vision", dpi: 600 });
  // SEGUNDO miembro (recibo 0215): `santander-débito`, a dpi DEFAULT. `dpi: null` NO es un
  // descuido — significa "el default del rasterizador", y está MEDIDO: a 600 el bloque de este
  // perfil NO se forma y la compuerta misma lo rechaza (`refuerzo-no-verificable`); a default el
  // mes CUADRA exacto.
  assert.deepEqual(refuerzoDetalleOcrDeArtefacto({ institucion: "_cuentas/santander" }), { motor: "vision", dpi: null });
  assert.deepEqual(refuerzoDetalleOcrDeArtefacto({ institucion: "_cuentas/santander/captacion" }), { motor: "vision", dpi: null });
  for (const inst of ["hsbc", "bbva", "amex", "amex/Amex2"]) {
    assert.equal(refuerzoDetalleOcrDeArtefacto({ institucion: inst }), null, inst);
  }
  // LA LISTA ES CERRADA: hoy DOS miembros, cada uno con su medición. Ampliarla es una MEDICIÓN
  // nueva, jamás una analogía (Vision no abre hsbc, 0132/0151; y como lectura PRIMARIA de débito
  // es estrictamente peor: 5 de 5 meses que cuadran dejan de cuadrar, recibo 0215).
  const conRefuerzo = Object.entries(PERFILES).filter(([, p]) => p.refuerzoDetalleOcr != null).map(([k]) => k).sort();
  assert.deepEqual(conRefuerzo, ["santander-crédito", "santander-débito"]);
  // ⚠ `dpi` AUSENTE significa default; `dpi` PRESENTE Y NO FINITO se RECHAZA, no cae al default.
  // Un `dpi: "600"` tecleado como cadena leería a una resolución que nadie declaró, en silencio.
  const falso = { ...PERFILES.bbva, refuerzoDetalleOcr: { motor: "vision", dpi: "600" } };
  const antes = PERFILES.bbva;
  try {
    PERFILES.bbva = falso;
    assert.equal(refuerzoDetalleOcrDeArtefacto({ institucion: "bbva" }), null, "un dpi no finito se rechaza");
    PERFILES.bbva = { ...antes, refuerzoDetalleOcr: { motor: "vision" } };
    assert.deepEqual(refuerzoDetalleOcrDeArtefacto({ institucion: "bbva" }), { motor: "vision", dpi: null }, "sin dpi ⇒ default");
  } finally { PERFILES.bbva = antes; }
  // NO TIRA ante un override inexistente, igual que sus hermanas: es un default con procedencia.
  assert.equal(refuerzoDetalleOcrDeArtefacto({ institucion: "bbva", override: "no-existe" }), null);
});

test("SPEC-F2§B11-refuerzo — el CLI consulta el refuerzo al perfil, y NO lo cuelga de una bandera", () => {
  // Guard por SINTAXIS. Tres cosas que no pueden perderse: que se consulte por la ÚNICA resolución
  // de perfil (no una tabla propia del CLI), que vaya condicionado a `--ocr` (el refuerzo ES una
  // lectura OCR), y que NO sea una bandera — una que sólo puede coincidir con el perfil es un
  // segundo nombre del mismo hecho, y una que pueda discrepar corre Vision sobre un emisor donde
  // está medido que no sirve.
  const lectura = fuenteDeLaParte("lectura");
  const CLI = fuenteDeLaParte("refuerzos");
  const familia = fuenteDeLaFamilia();
  assert.match(lectura, /refuerzoDetalleOcrDeArtefacto\(\{ institucion: args\.institucion, override: args\.perfil \}\)/);
  assert.match(lectura, /args\.ocr \? refuerzoDetalleOcrDeArtefacto/, "el refuerzo cuelga de --ocr");
  // ⚠ `?? undefined` y NO `dpi` a secas: un refuerzo sin dpi declarado significa "el default del
  // rasterizador", y `dpi: null` hace ABORTAR a pdftoppm (`ocr-fallo`) — medido sobre el documento
  // real antes de cablear esto. Nunca se vio porque el único miembro declaraba 600.
  assert.match(CLI, /dpi: refuerzoDelPerfil\.dpi \?\? undefined, motor: refuerzoDelPerfil\.motor/,
    "motor y dpi salen del perfil, y un dpi ausente llega como undefined (nunca null)");
  assert.ok(!/dpi \$\{refuerzoDelPerfil\.dpi\}/.test(familia), "el anuncio no puede decir 'dpi null'");
  assert.match(CLI, /reforzarLecturaPorCuadre\(\{\s*paginas, refuerzo: paginasRefuerzo, perfil, periodo: args\.periodo, opcionesMovimiento,\s*\}\)/,
    "la compuerta es la del selector PURO y recibe las mismas opciones de fecha");
  assert.match(CLI, /disparoDeRefuerzoDetalle\(\{ extraccion: r, verificacion: ver \}\)/,
    "el disparo consulta el desenlace de la PRIMERA lectura");
  const comando = fuenteDelComando();
  const iRefuerzos = comando.indexOf("extraerConRefuerzos(");
  assert.ok(CLI.includes("if (refuerzoDelPerfil && disparoRefuerzo &&") && iRefuerzos > 0 && iRefuerzos < comando.indexOf("if (!r.ok)"),
    "sin-movimientos alcanza el refuerzo ANTES del rechazo del extractor");
  assert.match(CLI, /refuerzo del detalle: motor \$\{refuerzoDelPerfil\.motor\} · dpi \$\{refuerzoDelPerfil\.dpi \?\? "default"\} · aplicado/,
    "motor, dpi y aplicado sí/no se anuncian siempre que corre — y un dpi ausente se dice `default`");
  assert.match(CLI, /filas primera=\$\{refuerzoConteos\.primera\} · refuerzo=/,
    "el anuncio sólo agrega conteos leak-safe");
  assert.equal(/BANDERAS = new Set\(\[[^\]]*"refuerzo"/.test(familia), false,
    "el refuerzo NO es una bandera de CLI: lo declara el perfil");
});

// Intent: a command the tool prints for the person to paste must name the file that was chosen, whatever its name holds.
test("citarShell: a pasted path reaches the shell as the same literal text, for names with spaces, quotes, $, backticks and backslashes", () => {
  for (const nombre of ["plain/a.pdf", "con espacio/b.pdf", "$HOME/c.pdf", "`id`/d.pdf", 'comilla "doble"/e.pdf', "it's/f.pdf", "back\\slash/g.pdf", "$(echo x)/h.pdf", ""]) {
    assert.equal(execFileSync("sh", ["-c", `printf %s ${citarShell(nombre)}`], { encoding: "utf8" }), nombre, nombre);
  }
});
