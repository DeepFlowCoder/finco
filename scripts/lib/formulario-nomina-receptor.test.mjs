// Tests of the payroll form, continued from `formulario-nomina.test.mjs`: the page and its paper twin, the
// repository's network surface, and the receiver's clock, label guard and draft.
//
// Every amount in this file is invented and obvious, as in the first file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SECCIONES, EXCLUIDOS, planDeEnvio, nombreDeControl, seccion, bloquesDeSeccion, nombreDeCasilla,
  controlesDelFormulario, valoresDeBorrador, borradorDeCuerpo, bloquesQueExigeElBorrador, resumenDeBorrador,
  archivoDeBorrador, borradoresCaducados, DIR_BORRADORES, BORRADOR_CADUCA_DIAS, BORRADOR_MAX_LARGO,
  controlesDeCampo, entidadDeCampo, SUFIJOS_HORIZONTE, HORIZONTE_INDEFINIDO,
} from "./formulario-nomina.mjs";
import {
  paginaFormulario, paginaAcuse, paginaRechazo, paginaParcial, plantillaMarkdown, horaDeReloj, selloDeReloj,
} from "./formulario-nomina-paginas.mjs";
import { RECEPTOR_EXENTO, ARNES_EXENTO, auditarImports } from "./onboarding-privacy.mjs";
import { fuenteDeLaFamilia, fuenteDeLaParte } from "../../tests/herramientas/fuente-receptor.mjs";
import { RAIZ, recordatorioReal, INVENTADO, envioCompleto, marcarMeses } from "../../tests/herramientas/formulario-nomina-ayudas.mjs";

// --- Ni una petición a un tercero ----------------------------------------------

test("§N1: la página NO hace ni una petición a un tercero — se revisa el HTML entero", () => {
  const conBorrador = borradorDeCuerpo(envioCompleto(), {}).valores;
  const paginas = {
    // Con el recordatorio REAL puesto: la lista contra el olvido es markup nuevo, y una lista
    // que se dibujara con algo externo delataría la visita igual que una tipografía remota.
    formulario: paginaFormulario({ etiqueta: "pareja", cuentas: ["cuenta-inventada"], recordatorio: recordatorioReal() }),
    acuse: paginaAcuse(planDeEnvio(envioCompleto(), { etiqueta: "pareja" })),
    rechazo: paginaRechazo(["monto-ausente", "etiqueta-repetida:gasto fijo:colegiatura", "gasto-sin-clase:plan de retiro"]),
    parcial: paginaParcial(["ingreso/pareja"], ["prestacion/pareja-fondo_ahorro"]),
    // Las superficies NUEVAS del borrador entran al mismo barrido: guardar sin enviar no
    // puede ser la rendija por la que se cuele un `<script>` que las otras no tienen.
    recuperado: paginaFormulario({ etiqueta: "pareja", valores: conBorrador, borrador: { tipo: "recuperado", sello: "05/09 a las 19:42" } }),
    guardado: paginaFormulario({ etiqueta: "pareja", valores: conBorrador, borrador: { tipo: "guardado", sello: "05/09 a las 19:42" } }),
  };
  // Una tipografía de Google acá delataría la visita, que es justo el canje que se rechazó.
  const PROHIBIDO = [
    [/<script/i, "script"],
    [/<link/i, "link (hoja de estilo o icono externo)"],
    [/\bsrc\s*=/i, "src="],
    [/:\/\//, "URL absoluta"],
    [/url\s*\(/i, "url() de CSS"],
    [/@import/i, "@import"],
    [/<iframe|<object|<embed/i, "marco embebido"],
    [/\bfetch\s*\(|XMLHttpRequest|EventSource|WebSocket/i, "llamada de red desde el navegador"],
    [/\son[a-z]+\s*=/i, "manejador de evento en línea (JS)"],
  ];
  for (const [nombre, html] of Object.entries(paginas)) {
    for (const [re, que] of PROHIBIDO) {
      assert.ok(!re.test(html), `página ${nombre}: contiene ${que}`);
    }
    // La única acción del formulario es este mismo receptor, por ruta relativa. `formaction`
    // entra en el mismo barrido: el botón de guardar apunta a `/borrador`, y un `formaction`
    // absoluto mandaría el sueldo de alguien a otro origen desde el mismo formulario.
    for (const a of [...html.matchAll(/\b(?:form)?action="([^"]*)"/g)].map((m) => m[1])) {
      assert.ok(a.startsWith("/"), `página ${nombre}: action="${a}" no es relativa al receptor`);
    }
    // Y los enlaces de "volver al formulario" también son de este receptor.
    for (const h of [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])) {
      assert.ok(h.startsWith("/"), `página ${nombre}: href="${h}" sale del receptor`);
    }
  }
});

test("360 px de primera clase: viewport, una columna, y 16px de letra en los campos", () => {
  const html = paginaFormulario({ etiqueta: "pareja" });
  assert.match(html, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
  // Por debajo de 16px iOS hace zoom al enfocar y ella pierde de vista el formulario.
  assert.match(html, /input\[type=text\][^{]*\{[^}]*font-size:16px/);
  // Blancos táctiles: nada por debajo de 48px de alto en los controles.
  assert.match(html, /min-height:48px/);
  assert.ok(!/\bfloat\s*:|display:\s*table/.test(html), "nada de layouts de dos columnas");
});

test("la página trae un control por cada pregunta declarada, con su nombre de control", () => {
  // `controlesDelFormulario` es la MISMA cuenta que usa el borrador para decidir qué guarda:
  // cruzarla contra el HTML es lo que impide que un control se dibuje y no se lea, o al revés.
  const opts = { etiqueta: "pareja", tarjetas: 2, prestaciones: 2 };
  const html = paginaFormulario(opts);
  const controles = controlesDelFormulario(opts);
  assert.ok(controles.length > 0);
  for (const n of controles) assert.ok(html.includes(`name="${n}"`), `falta el control ${n}`);
  // `cuenta_destino` se ofrece como LISTA de lo que existe: validarPrestacion es fail-closed
  // contra las cuentas del modelo, y un campo libre sería un callejón sin salida en su teléfono.
  assert.match(paginaFormulario({ etiqueta: "pareja", cuentas: ["ahorro-inventada"] }), /<option value="ahorro-inventada">/);
});

// --- El papel y la pantalla no se pueden desincronizar -------------------------

test("la plantilla de papel sale de la MISMA tabla: pregunta lo mismo que la pantalla", () => {
  const md = plantillaMarkdown();
  for (const s of SECCIONES) for (const c of s.campos) {
    assert.ok(md.includes(c.etiqueta), `el papel no pregunta “${c.etiqueta}”`);
  }
  // Y dice, por escrito, lo que NO pregunta.
  for (const campos of Object.values(EXCLUIDOS)) for (const campo of Object.keys(campos)) {
    assert.ok(md.includes(campo), `el papel no declara la exclusión de ${campo}`);
  }
  // SIN DATOS, por contrato: cada línea de captura es un blanco vacío, y no hay un solo importe.
  assert.ok(!/`_+`[^\n]*\S/.test(md), "la plantilla imprimible se entrega en blanco");
  assert.ok(!/\d[\d,]*\.\d{2}\b|\$/.test(md), "la plantilla imprimible no lleva un solo importe");
});

test("papel y pantalla dibujan el MISMO número de bloques repetibles", () => {
  // Si el papel imprimiera tres bloques y la página cuatro, una respuesta capturada en la mesa
  // no tendría dónde aterrizar — la desincronización que las dos superficies existen para evitar.
  const md = plantillaMarkdown();
  for (const s of SECCIONES.filter((x) => x.repetible)) {
    const n = bloquesDeSeccion(s);
    for (let i = 1; i <= n; i++) assert.ok(md.includes(`### ${s.nombreBloque} ${i}`), `el papel no trae ${s.nombreBloque} ${i}`);
    assert.ok(!md.includes(`### ${s.nombreBloque} ${n + 1}`), `el papel trae un bloque de más en ${s.id}`);
  }
});

test("docs/form-nomina.md es el generado vigente (archivo generado: se regenera, no se edita)", () => {
  const ruta = join(RAIZ, "docs", "form-nomina.md");
  assert.ok(existsSync(ruta), "falta docs/form-nomina.md — generalo con --plantilla");
  // Con la MISMA taxonomía real que le pasa el CLI: el recordatorio del papel sale de
  // `taxonomy.json`, así que compararlo contra un generador sin lista diría "quedó atrás" por
  // algo que no cambió — o peor, dejaría pasar un papel SIN la lista contra el olvido.
  assert.equal(
    readFileSync(ruta, "utf8"), plantillaMarkdown({ recordatorio: recordatorioReal() }),
    "el papel quedó atrás: `node scripts/onboarding-formulario.mjs --plantilla docs/form-nomina.md`",
  );
});

// --- La superficie de red del repo, acotada por test ---------------------------

test("only the exempt receiver (app) and the rehearsal server (dev, named apart) touch a network module", () => {
  // The fake versions API belongs to release tooling, never to the app receiver’s exemptions.
  const rehearsalListeners = ["ops/dev/publicacion/servidor-versiones.mjs"];
  const conRed = [];
  const recorrer = (sub) => {
    for (const e of readdirSync(join(RAIZ, sub), { withFileTypes: true })) {
      const rel = `${sub}/${e.name}`;
      if (e.isDirectory()) { recorrer(rel); continue; }
      if (!/\.mjs$/.test(e.name) || e.name.includes(".test.") || ARNES_EXENTO.includes(rel)) continue;
      const r = auditarImports(readFileSync(join(RAIZ, rel), "utf8"));
      if (r.violaciones.includes("modulo-red")) conRed.push(rel);
    }
  };
  for (const sub of ["scripts", "ops"]) recorrer(sub);
  assert.deepEqual([...conRed].sort(), [...RECEPTOR_EXENTO, ...rehearsalListeners].sort(),
    "opening one more listener (or renaming one) must hurt: the network surface is named, the app's is ONE");
});

test("el receptor escucha en 127.0.0.1 y NUNCA en 0.0.0.0 (servir sin interfaz ya publicó .git una vez)", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  assert.match(codigo, /servidor\.listen\(puerto, "127\.0\.0\.1"/);
  assert.ok(!/0\.0\.0\.0/.test(fuenteDeLaFamilia().replace(/^\s*\/\/.*$/gm, "")), "ni siquiera como opción");
});

test("el receptor es de UN SOLO USO: cierra en cuanto el envío se guarda, y tiene reloj", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  assert.match(codigo, /servidor\.close\(\);\s*\n\s*responder\(res, 200, paginaAcuse/);
  assert.match(codigo, /reloj = setTimeout\(/, "sin reloj, 'de un solo uso' sólo aplica al caso feliz");
});

// --- EL RELOJ QUE PERDIÓ EL TRABAJO DEL CAPITÁN --------------------------------
// Se apagaba a los 900s contados DESDE EL ENCENDIDO. Él lo llenó, envió, y del otro lado ya
// no había nadie. Dos cosas estaban mal: el número, y lo que el reloj MEDÍA.

test("§N1 enm · el reloj mide INACTIVIDAD y se reinicia cuando la página se abre", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  // Cargar la página es la señal de vida más clara que hay: si hay alguien del otro lado,
  // apagarse es tirar su trabajo. El reinicio va ANTES de armar la página, para que la hora
  // límite impresa sea la de ESTA visita.
  assert.match(codigo, /const cuando = reiniciarReloj\(\);[\s\S]{0,400}?responder\(res, 200, html\(horaDeReloj\(cuando\)\)\)/,
    "el GET de la página tiene que reiniciar el reloj antes de responder");
  // Un envío rechazado también: ella va a corregir y reenviar, y el reloj no puede vencer ahí.
  assert.match(codigo, /reiniciarReloj\(\);\s*\n\s*const cuerpo = Object\.fromEntries/);
  // Y el techo que la actividad NO corre: sin él, una pestaña olvidada lo dejaría vivo toda
  // la tarde, que es exactamente lo que la enmienda de §N1 prohíbe.
  // El techo es DEL MODO desde la puerta de pagos (SPEC-tablero§14-G: 60 min, no 120): se fija que
  // el del formulario sigue siendo el de siempre y que sólo la cuarta superficie lo acorta.
  assert.match(codigo, /const TECHO = NACIDO \+ TECHO_DEL_MODO \* 1000/);
  assert.match(codigo, /const TECHO_DEL_MODO = MODO_PAGOS \? TECHO_PAGOS : MODO_APP_LOCAL \? TECHO_SEGUNDOS_APP_LOCAL : TECHO_SEGUNDOS;/);
  assert.match(codigo, /const TECHO_SEGUNDOS = 7200;/);
  assert.match(codigo, /Math\.min\(Date\.now\(\) \+ espera \* 1000, TECHO\)/);
  // El default deja de ser 15 minutos: no alcanzan para llenarlo por primera vez en un teléfono.
  assert.match(codigo, /const ESPERA_DEFAULT = 3600;/);
});

test("§N1 enm · la página DICE hasta cuándo puede enviar (sin una línea de JavaScript)", () => {
  const con = paginaFormulario({ etiqueta: "pareja", limite: "19:42" });
  assert.match(con, /Tienes hasta las <strong>19:42<\/strong>/);
  assert.match(con, /lo que hayas guardado no se pierde/i);
  // Sin límite conocido no se inventa uno: una hora falsa es peor que ninguna.
  assert.ok(!/Tienes hasta las/.test(paginaFormulario({ etiqueta: "pareja" })));
  // Y sigue sin traer nada externo ni un solo `<script>` (el aviso es texto, no un contador).
  assert.ok(!/<script|\bsrc\s*=|:\/\//.test(con));
});

test("§N1 enm · `horaDeReloj` es 24 h y sin locale (la máquina que sirve no decide qué se lee)", () => {
  assert.equal(horaDeReloj(new Date(2026, 8, 5, 9, 5)), "09:05");
  assert.equal(horaDeReloj(new Date(2026, 8, 5, 19, 42)), "19:42");
  assert.equal(horaDeReloj(new Date(2026, 8, 5, 0, 0)), "00:00");
});

// --- LA ETIQUETA, CAZADA DONDE TODAVÍA SE PUEDE CORREGIR ------------------------

test("§N1 enm · la etiqueta se cruza ANTES de escuchar y ANTES de publicar, no en un aviso", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  // El aviso viejo salía DENTRO del callback de `listen`, debajo del banner, y se lo llevaba
  // el scroll: se abrió el formulario como "pareja" en vez de "Luna" y nadie lo leyó hasta
  // que ya estaba lleno. Ahora es un rechazo, y ocurre antes de que exista el puerto.
  const gate = codigo.indexOf("exigirEtiquetaValida();\n\n// --- El reloj");
  const listen = codigo.indexOf("servidor.listen(");
  assert.ok(gate > 0 && gate < listen, "el cruce de la etiqueta tiene que correr antes de listen()");
  assert.ok(!/avisarSiLaEtiquetaNoEsUnParticipante/.test(fuenteDeLaFamilia()), "el aviso tardío no puede sobrevivir al lado del guard");
  assert.match(fuenteDeLaParte("formulario"), /function exigirEtiquetaValida\(\) \{[\s\S]*?process\.exit\(2\);\n  \}/, "una etiqueta inexistente es un ERROR, no una nota");

  // Y `ops/formulario.sh` lo corre ANTES de `tailscale serve` y del "ABRÍ ESTO EN SU TELÉFONO":
  // después de eso el teléfono ya cambió de manos. Un solo juez, usado dos veces.
  const guion = readFileSync(join(RAIZ, "ops", "formulario.sh"), "utf8");
  const comprobar = guion.indexOf('node "$CLI" --etiqueta "$ET" --comprobar');
  const publica = guion.indexOf('tailscale serve --http="$PUERTO" "http');
  assert.ok(comprobar > 0 && comprobar < publica, "ops/formulario.sh publica antes de cruzar la etiqueta");
  assert.ok(guion.indexOf("ABRE ESTO") > comprobar);
});

// --- EL BORRADOR: lo tecleado sobrevive a la interrupción ----------------------
// No se guardaba NADA hasta que se enviaba TODO, y el capitán perdió el formulario entero DOS
// VECES el 2026-09-05: una porque el reloj venció mientras pensaba, otra porque un campo no
// admitía su respuesta y se quedó parado. Doce campos, varias prestaciones y dos personas es
// una conversación que se interrumpe por diseño.

/** Un cuerpo que llena TODOS los controles que la página dibuja, con valores sintéticos. */
function cuerpoQueLlenaTodo(opts = {}) {
  const cuerpo = {};
  for (const s of SECCIONES) {
    const n = bloquesDeSeccion(s, opts);
    for (let i = 1; i <= n; i++) {
      const idx = s.repetible ? i : null;
      for (const c of s.campos) {
        const base = nombreDeControl(s.id, c.nombre, idx);
        if (c.control === "meses") for (const o of c.opciones) cuerpo[nombreDeCasilla(base, o.valor)] = o.valor;
        // El horizonte dibuja DOS controles y acá se llenan los dos, porque esta función existe
        // para cruzar "lo que se dibuja" contra "lo que se guarda". Llenar los dos es además la
        // CONTRADICCIÓN que `planDeEnvio` rechaza: quien use este cuerpo para un plan tiene que
        // quitar una mitad (lo hace el test del plan, y lo dice).
        else if (c.control === "horizonte") {
          for (const n of controlesDeCampo(c, base)) cuerpo[n] = n.endsWith(SUFIJOS_HORIZONTE.mes) ? "2031-01" : HORIZONTE_INDEFINIDO;
        }
        else if (c.opciones) cuerpo[base] = c.opciones[0].valor;
        // Las ETIQUETAS que ella teclea tienen que ser DISTINTAS entre bloques: dos iguales son
        // un upsert encima del otro, y desde 2026-09-06 el plan las rechaza (`repetida`).
        else if (c.nombre === "etiqueta") cuerpo[base] = `${s.id}-${i}`;
        else cuerpo[base] = "1";
      }
    }
  }
  return cuerpo;
}

test("§N1 enm(3) · lo tecleado a MEDIAS se guarda y vuelve a la página tal cual", () => {
  // El caso entero, en puro: llena una parte, se interrumpe, y lo que escribió reaparece.
  const aMedias = {
    "ingreso.modalidad": "observado",
    "ingreso.monto": INVENTADO.sueldo,
    "ingreso.dia_pago": "15",
    "prestacion.1.tipo": "fondo_ahorro",
    "prestacion.1.monto": INVENTADO.fondo,
    ...marcarMeses(1, "01", "12"),
    "tarjeta.1.etiqueta": "tarjeta-inventada",
    "tarjeta.1.saldo": INVENTADO.saldo,
  };
  const b = borradorDeCuerpo(aMedias, {});
  assert.deepEqual(b.campos.sort(), Object.keys(aMedias).sort(), "el borrador tiene que guardar TODO lo tecleado");

  const html = paginaFormulario({ etiqueta: "pareja", valores: b.valores, borrador: { tipo: "recuperado", sello: "05/09 a las 19:42" } });
  // Cada control vuelve en su forma: texto con `value`, radio y casilla `checked`, select `selected`.
  assert.match(html, new RegExp(`name="ingreso\\.monto"[^>]*value="${INVENTADO.sueldo}"`));
  assert.match(html, /name="ingreso\.dia_pago"[^>]*value="15"/);
  assert.match(html, /name="ingreso\.modalidad" value="observado"[^>]*checked/);
  assert.match(html, /<option value="fondo_ahorro" selected>/);
  assert.match(html, /name="prestacion\.1\.dispone_en\.01"[^>]*checked/);
  assert.match(html, /name="prestacion\.1\.dispone_en\.12"[^>]*checked/);
  assert.ok(!/name="prestacion\.1\.dispone_en\.06"[^>]*checked/.test(html), "un mes que NO marcó no puede volver marcado");
  assert.match(html, new RegExp(`name="tarjeta\\.1\\.saldo"[^>]*value="${INVENTADO.saldo}"`));
  // Y se le DICE de cuándo es, porque un sueldo pudo cambiar entre una sesión y la otra.
  assert.match(html, /dejaste escrito el <strong>05\/09 a las 19:42<\/strong>/);
});

test("§N1 enm(3) · una sección opcional con algo escrito se ABRE sola (plegada, el rescate no se ve)", () => {
  const vacia = paginaFormulario({ etiqueta: "pareja" });
  assert.match(vacia, /<details><summary>3 · Tarjetas/, "sin nada escrito, las opcionales nacen plegadas");
  const con = paginaFormulario({ etiqueta: "pareja", valores: { "tarjeta.1.etiqueta": "tarjeta-inventada" } });
  assert.match(con, /<details open><summary>3 · Tarjetas/, "lo recuperado tiene que verse, o se da por perdido otra vez");
});

test("§N1 enm(3) · el botón de guardar es HTML, no JavaScript, y NO valida los obligatorios", () => {
  const html = paginaFormulario({ etiqueta: "pareja" });
  // `formnovalidate` es el que importa: sin él el navegador se negaría a guardar mientras
  // falten las dos preguntas obligatorias — que es EXACTAMENTE cuando ella se interrumpe.
  assert.match(html, /<button type="submit" class="otra" formaction="\/borrador" formnovalidate>/);
  assert.match(html, /Guardar y seguir después/);
  // Y sigue sin un solo byte de JS: ni `<script>`, ni un manejador en línea.
  assert.ok(!/<script|\son[a-z]+\s*=|\bfetch\s*\(/i.test(html));
});

test("§N1 enm(3) · el borrador guarda EXACTAMENTE lo que la página dibuja, ni más ni menos", () => {
  // Guardar una clave que la página no dibuja sería devolverla del disco a ningún lado; no
  // guardar una que sí dibuja sería perderla. `controlesDelFormulario` es la única cuenta.
  const opts = { prestaciones: 2, tarjetas: 1, gastos: 2, eventos: 1 };
  const b = borradorDeCuerpo(cuerpoQueLlenaTodo(opts), opts);
  assert.deepEqual(b.campos.sort(), controlesDelFormulario(opts).sort());
  assert.deepEqual(b.fuera, []);
});

test("§N1 enm(3) SABOTAJE · un control fuera de los bloques dibujados NO se guarda callado", () => {
  // El receptor se enciende dos veces y no tiene por qué llevar las mismas banderas.
  const b = borradorDeCuerpo({
    "ingreso.monto": INVENTADO.sueldo,
    "prestacion.6.tipo": "bono",       // seis bloques, pero la página dibujó cuatro
    "etiqueta": "pareja",              // el campo oculto: no es respuesta a ninguna pregunta
  }, {});
  assert.deepEqual(b.campos, ["ingreso.monto"]);
  assert.deepEqual(b.fuera, ["prestacion.6.tipo"], "lo que no cabe se NOMBRA, no se traga");
  assert.ok(!("etiqueta" in b.valores));
});

test("§N1 enm(3) · el borrador ENSANCHA los bloques para caber entero (o dos se perderían)", () => {
  // Seis prestaciones guardadas y una página de cuatro: dos bloques suyos no tendrían dónde
  // dibujarse. Es el defecto de `bloquesDeSeccion`, pero atravesando el disco.
  assert.deepEqual(bloquesQueExigeElBorrador({}), {});
  assert.deepEqual(
    bloquesQueExigeElBorrador({ "prestacion.6.tipo": "bono", "tarjeta.2.etiqueta": "x", "ingreso.monto": "1" }),
    { prestaciones: 6, tarjetas: 2 },
  );
  // Y con los bloques ensanchados, el mismo borrador cabe entero.
  const valores = { "prestacion.6.tipo": "bono" };
  const opts = bloquesQueExigeElBorrador(valores);
  assert.deepEqual(borradorDeCuerpo(valores, opts).fuera, []);
  assert.ok(paginaFormulario({ etiqueta: "pareja", ...opts, valores }).includes('name="prestacion.6.tipo"'));
});

test("§N1 enm(3) · lo que el borrador guarda, el PLAN lo lee (ningún control se dibuja para nada)", () => {
  // El cruce que impide la pérdida silenciosa entre las tres superficies: si un control se
  // dibujara y `planDeEnvio` no lo leyera, ella lo llenaría y nunca llegaría al modelo.
  const opts = { prestaciones: 1, tarjetas: 1, gastos: 1, eventos: 1 };
  const cuerpo = cuerpoQueLlenaTodo(opts);
  // Se quita la mitad "no se acaba nunca" de cada horizonte: `cuerpoQueLlenaTodo` llena las DOS
  // (es su trabajo, cruzar dibujado↔guardado) y las dos juntas son la contradicción que el plan
  // rechaza. Acá lo que se cruza es dibujado↔leído, así que se contesta una sola.
  for (const k of Object.keys(cuerpo)) if (k.endsWith(`.${SUFIJOS_HORIZONTE.indefinido}`)) delete cuerpo[k];
  const plan = planDeEnvio(cuerpo, { etiqueta: "pareja", ...opts });
  assert.ok(plan.ok, `errores: ${plan.errores}`);
  // Se ACUMULA por entidad: una sección puede emitir dos pasos de la misma entidad (el horizonte
  // de un gasto fijo es un `evento`), y quedarse con el último escondería lo que trajo el otro.
  const porEntidad = {};
  for (const p of plan.pasos) (porEntidad[p.entidad] ??= []).push(...p.campos);
  for (const s of SECCIONES) {
    for (const c of s.campos) {
      if (c.cubre.length === 0) continue;                       // `tarjeta.etiqueta`: es la llave
      // `cubre[0]` y no `nombre`: la pregunta puede llamarse distinto del campo que llena
      // (`ingreso.monto` → `neto`, `gasto.clase` → `clase_flujo`, `gasto.hasta` → `deadline`).
      const ent = entidadDeCampo(s, c);
      assert.ok(porEntidad[ent]?.includes(c.cubre[0]),
        `${s.id}.${c.nombre} se dibuja pero el plan no lo lee en ${ent}`);
    }
  }
});

test("FUGA §N1 enm(3) · lo que la terminal ve de un borrador son NOMBRES y conteos, ni un peso", () => {
  const b = borradorDeCuerpo(envioCompleto(), {});
  const linea = resumenDeBorrador(b.campos);
  for (const [nombre, valor] of Object.entries(INVENTADO)) {
    assert.ok(!linea.includes(valor), `el resumen del borrador filtró ${nombre}`);
  }
  assert.match(linea, /campo\(s\)/);
  assert.match(linea, /ingreso\.monto/);
});

test("§N1 enm(3) · un archivo de borrador es dato del disco, no entrada de confianza", () => {
  const { valores, descartados } = valoresDeBorrador({
    "ingreso.monto": INVENTADO.sueldo,
    "ingreso.dia_pago": "  15  ",                 // se recorta
    "ingreso.inicio": "",                          // vacío = no lo dijo: no se guarda, no se descarta
    "ingreso.aguinaldo_dias": 15,                  // no es string
    "tarjeta.1.msi": "x".repeat(BORRADOR_MAX_LARGO + 1),
    "no.es!un.control": "lo que sea",              // no es respuesta a ninguna pregunta
    "../../fuera": "escape",
  });
  assert.deepEqual(valores, { "ingreso.monto": INVENTADO.sueldo, "ingreso.dia_pago": "15" });
  assert.deepEqual(descartados, ["ingreso.aguinaldo_dias", "tarjeta.1.msi"], "lo descartado se NOMBRA");
  // Y una lectura de basura no explota ni inventa contenido.
  assert.deepEqual(valoresDeBorrador(null).valores, {});
  assert.deepEqual(valoresDeBorrador("hola").valores, {});
  assert.deepEqual(valoresDeBorrador([1, 2]).valores, {});
});

test("§N1 enm(3) SABOTAJE · la etiqueta no puede sacar el archivo de `data/`", () => {
  assert.equal(archivoDeBorrador("Luna"), "Luna.json");
  assert.equal(archivoDeBorrador("mi pareja"), "mi-pareja.json");
  // Una travesía no produce una ruta: produce un NOMBRE, y el nombre no lleva separadores
  // ni segmentos `..`. El archivo con el sueldo de alguien no aterriza donde diga un argumento.
  for (const malo of ["../../etc/passwd", "/etc/passwd", "a/b", "~/.ssh/id_rsa"]) {
    const r = archivoDeBorrador(malo);
    assert.ok(!r.includes("/"), `${malo} produjo una ruta: ${r}`);
    assert.ok(!r.split(/[^A-Za-z0-9_-]+/).includes(".."), `${malo} produjo una travesía: ${r}`);
    assert.equal(join(DIR_BORRADORES, r), `${DIR_BORRADORES}/${r}`, `${malo} se salió de ${DIR_BORRADORES}`);
  }
  // Y lo que no da ningún nombre se RECHAZA en vez de caer a un default que mezclaría personas.
  for (const vacia of ["", "   ", "///", "!!!", "..", "."]) {
    assert.throws(() => archivoDeBorrador(vacia), /nombre de archivo seguro/, `'${vacia}' no se rechazó`);
  }
});

test("§N1 enm(3) · el borrador CADUCA, y la regla es una función pura (no una promesa en prosa)", () => {
  const dia = 24 * 3600 * 1000;
  const ahora = 1_000 * dia;
  const r = borradoresCaducados([
    { archivo: "recien.json", modificado_en: ahora },
    { archivo: "de-ayer.json", modificado_en: ahora - dia },
    { archivo: "justo-al-borde.json", modificado_en: ahora - BORRADOR_CADUCA_DIAS * dia },
    { archivo: "viejo.json", modificado_en: ahora - 30 * dia },
  ], ahora);
  assert.deepEqual(r.caducados.map((x) => x.archivo), ["justo-al-borde.json", "viejo.json"]);
  assert.deepEqual(r.vivos.map((x) => x.archivo), ["recien.json", "de-ayer.json"]);
  // Siete días: alcanza para preguntarle a alguien más y volver, y no llega a "para siempre".
  assert.equal(BORRADOR_CADUCA_DIAS, 7);
  // Y vive DENTRO de `data/`, que es el árbol gitignored donde ya viven el ledger y las sesiones.
  assert.match(DIR_BORRADORES, /^data\//);
});

test("§N1 enm(3) · `selloDeReloj` es 24 h y sin locale (la máquina que sirve no decide qué se lee)", () => {
  assert.equal(selloDeReloj(new Date(2026, 8, 5, 19, 42)), "05/09 a las 19:42");
  assert.equal(selloDeReloj(new Date(2026, 0, 1, 0, 0)), "01/01 a las 00:00");
});

// --- El receptor, leído: el orden en que guarda es el arreglo entero -----------

test("§N1 enm(3) · el receptor GUARDA antes de juzgar, y borra sólo cuando todo entró al modelo", () => {
  const codigo = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
  const iGuarda = codigo.indexOf("try { b = guardarBorrador(cuerpo); }");
  const iPlan = codigo.indexOf("const plan = planDeEnvio(cuerpo,");
  assert.ok(iGuarda > 0 && iGuarda < iPlan,
    "guardar tiene que ocurrir ANTES de armar el plan: un rechazo de los guards no puede costar el formulario");
  // El borrado sólo cuelga del camino en que TODO entró: si colgara del rechazo o del parcial,
  // el instrumento borraría justo lo que ella todavía necesita.
  const iBorra = codigo.indexOf('borrarBorrador("el envío completo entró al modelo")');
  const iAcuse = codigo.indexOf("paginaAcuse(plan,");
  assert.ok(iBorra > 0 && iBorra < iAcuse);
  assert.ok(codigo.indexOf("return responder(res, 400, paginaRechazo") < iBorra, "el rechazo no borra");
  assert.ok(codigo.indexOf("return responder(res, 400, paginaParcial") < iBorra, "el parcial tampoco");
  // Y `/borrador` NO escribe al modelo: contesta y RETORNA antes de que exista el plan.
  const iEsBorrador = codigo.indexOf("if (esBorrador) {");
  assert.ok(iEsBorrador > 0 && iEsBorrador < iPlan, "/borrador tiene que contestar antes de planDeEnvio");
  assert.match(codigo.slice(iEsBorrador, iPlan), /return responder\(res, 200, paginaFormulario\(/,
    "/borrador tiene que RETORNAR ahí: caer al camino de abajo escribiría al modelo sin que nadie lo pidiera");
});

test("§N1 enm(3) · el canary diario purga los borradores caducados (la única mano que corre sola)", () => {
  // "Se borra la próxima vez que abras el formulario" es una regla que se puede no cumplir
  // nunca. Un borrador con el sueldo de alguien que se queda ahí para siempre es peor que
  // perder el formulario, así que el que manda es el canary.
  const codigo = readFileSync(join(RAIZ, "scripts", "self-audit.mjs"), "utf8");
  assert.match(codigo, /borradoresCaducados/, "self-audit no purga: la caducidad sería sólo prosa");
  assert.match(codigo, /DIR_BORRADORES/);
  assert.match(codigo, /borradores de formulario/, "y lo tiene que REPORTAR, o purgar en silencio es lo mismo que no purgar");
});

// --- El borrador, visto EN DISCO ------------------------------------------------

test("§N1 enm(3) SABOTAJE en disco · --borrar-borrador borra de verdad; una etiqueta insegura no escribe", () => {
  const dir = mkdtempSync(join(tmpdir(), "form-bor-"));
  try {
    const ruta = join(dir, "b.json");
    const correr = (args) => {
      try {
        return { code: 0, salida: execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-formulario.mjs"), ...args],
          { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: ["ignore", "pipe", "pipe"] }) };
      } catch (e) { return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` }; }
    };

    writeFileSync(ruta, JSON.stringify({ etiqueta: "Uno", guardado_en: new Date().toISOString(), valores: { "ingreso.monto": INVENTADO.sueldo } }));
    const borra = correr(["--etiqueta", "Uno", "--borrar-borrador", "--borrador", ruta]);
    assert.equal(borra.code, 0, borra.salida);
    assert.match(borra.salida, /borrador BORRADO/);
    assert.ok(!existsSync(ruta), "el archivo tiene que dejar de existir, no sólo decirse");
    // Y jamás repite el valor que borró.
    assert.ok(!borra.salida.includes(INVENTADO.sueldo));

    // Idempotente: borrar dos veces no es un error.
    const otra = correr(["--etiqueta", "Uno", "--borrar-borrador", "--borrador", ruta]);
    assert.equal(otra.code, 0);
    assert.match(otra.salida, /no había borrador/);

    // Y la etiqueta no puede sacar el archivo de `data/`. Una travesía se CONTIENE: la ruta
    // que el CLI imprime sigue estando dentro de la carpeta de borradores, con el nombre
    // saneado, y no hay nada escrito dos niveles más arriba.
    const contenida = correr(["--etiqueta", "../../fuera", "--borrar-borrador"]);
    assert.equal(contenida.code, 0, contenida.salida);
    assert.match(contenida.salida, new RegExp(`${DIR_BORRADORES}/fuera\\.json`));
    assert.ok(!/\.\./.test(contenida.salida.split("—")[1] ?? ""), "la ruta impresa no puede llevar `..`");
    assert.ok(!existsSync(join(RAIZ, "..", "..", "fuera.json")), "no puede haber quedado nada escrito fuera");

    // Y lo que no produce NINGÚN nombre se rechaza, en vez de caer a un default que mezclaría
    // los borradores de dos personas en un archivo.
    const sinNombre = correr(["--etiqueta", "..", "--borrar-borrador"]);
    assert.equal(sinNombre.code, 2, `una etiqueta sin nombre seguro tiene que ser un ERROR:\n${sinNombre.salida}`);
    assert.match(sinNombre.salida, /nombre de archivo seguro/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("seccion(): se busca por id, no por índice (el orden de SECCIONES es del render)", () => {
  assert.equal(seccion("tarjeta").entidad, "tarjeta");
  assert.throws(() => seccion("inventada"), /sección desconocida/);
});

// --- El guard de la etiqueta, VISTO NEGARSE EN DISCO ---------------------------
// "Ningún guard sin sabotaje verificado EN DISCO" (regla transversal de SPEC-PL). `--comprobar`
// no escucha en ningún puerto: cruza la etiqueta y sale. Ledger SINTÉTICO en tmp, jamás `data/`.

test("§N1 enm SABOTAJE · una etiqueta que no es participante se RECHAZA (exit 2) y nombra las que sí", async () => {
  const { openLedger, migrate } = await import("./ledger.mjs");
  const dir = mkdtempSync(join(tmpdir(), "form-etq-"));
  try {
    const db = join(dir, "l.sqlite");
    const conn = openLedger(db);
    migrate(conn, join(RAIZ, "db", "migrations"));
    // Nombres SINTÉTICOS, no los del capitán.
    for (const n of ["Uno", "Dos"]) conn.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run(n, "s1");

    const correr = (args) => {
      try {
        return { code: 0, salida: execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-formulario.mjs"), ...args],
          { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" }, stdio: ["ignore", "pipe", "pipe"] }) };
      } catch (e) { return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` }; }
    };

    const mala = correr(["--etiqueta", "inventada", "--comprobar", "--db", db]);
    assert.equal(mala.code, 2, `una etiqueta inexistente tiene que ser un ERROR:\n${mala.salida}`);
    assert.match(mala.salida, /ETIQUETA RECHAZADA/);
    assert.match(mala.salida, /Uno, Dos/, "el rechazo nombra las etiquetas que SÍ existen");
    assert.match(mala.salida, /ops\/formulario\.sh abrir Uno/, "y nombra el arreglo, no sólo el problema");

    assert.equal(correr(["--etiqueta", "Dos", "--comprobar", "--db", db]).code, 0, "la etiqueta buena pasa");

    // La salida está NOMBRADA, no cerrada: un ingreso cuyo titular no es participante es
    // legítimo. Lo que no puede ser es el default silencioso.
    const forzada = correr(["--etiqueta", "inventada", "--comprobar", "--sin-participante", "--db", db]);
    assert.equal(forzada.code, 0);
    assert.match(forzada.salida, /--sin-participante/, "seguir adelante queda DICHO");

    // Sin participantes contra qué cruzar, no se inventa un veredicto.
    assert.match(correr(["--etiqueta", "quien-sea", "--comprobar", "--db", join(dir, "no-existe.sqlite")]).salida,
      /sin cruzar/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
