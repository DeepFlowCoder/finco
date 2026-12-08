// El teléfono sigue de SÓLO LECTURA y lo DICE (recibo 0320; D-4 de la auditoría UX, D-G de
// SPEC-tablero§14-J): la página servida al teléfono, sobre el hogar SINTÉTICO, no lleva un control que
// escriba (sólo «Salir de este teléfono»), dice UNA sola lista de los próximos días, y todo lo que
// invita a marcar, registrar, declarar o correr un comando dice que eso se hace en la Mac. Las páginas
// sin sesión dicen la frase sin el código, piden recargar tras enrolar, y «Salir» avisa ANTES lo que
// cuesta volver.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import {
  manejarPagos, paginaTelefono, paginaSalida, paginaNegada, paginaCodigo, FORM_SALIR, RUTAS_PAGOS, COMANDO_ENROLAR,
} from "./pagos-app.mjs";
import { PIE_SOLO_LECTURA } from "./pagos-pantalla.mjs";
import { COMPLETALO, COMPLETALO_EN_LA_MAC } from "./nombres-del-hogar.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const P = 8395;
const TN = "mac-sint.tailnet-sint.ts.net";
const CAP = "capitan@sint";
const TAILNET = { host: `${TN}:${P}`, "tailscale-user-login": CAP, "x-forwarded-for": "100.64.0.2" };

/** Un juez permanente de descarte: este dispositivo YA tiene sesión (lo que se mide es la página). */
const JUEZ = { tipo: "permanente", sesion: () => ({ ok: true }), hayVentana: () => false };

/** La página de inicio del teléfono, servida por `manejarPagos` sobre una variante del hogar sintético. */
async function paginaDelTelefono(variante, montos, ruta = RUTAS_PAGOS.inicio) {
  const dir = mkdtempSync(join(tmpdir(), `tel-solo-lectura-${variante}-`));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: RAIZ, variante });
    const t = leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, asesor: false });
    const ctx = {
      puerto: P, nombresPermitidos: [{ esquema: "http", nombre: TN, puerto: P }], usuario: CAP, esquema: "http", montos, juez: JUEZ,
      leerModelo: () => ({ ok: true, modelo: t.modelo, tablero: t.tablero }),
    };
    const r = manejarPagos({ metodo: "GET", ruta, cabeceras: TAILNET, ctx });
    assert.equal(r.codigo, 200, `${variante}${ruta}: la página se sirve`);
    return r.cuerpo;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
/**
 * Los TROZOS de texto de una página: lo que hay entre dos bordes de bloque (párrafo, renglón, caja,
 * título, `<small>`). Una invitación y su «en la Mac» tienen que caer en el MISMO trozo.
 */
const trozos = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, "")
  .split(/<\/?(?:p|li|div|ul|ol|section|h\d|small|summary|details|header|nav|main|form|svg)\b[^>]*>/)
  .map((s) => s.replace(/<code>/g, "\u0001").replace(/<[^>]*>/g, "").replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]).replace(/\s+/g, " ").trim())
  .filter(Boolean);
/**
 * Lo que invita a hacer algo: un comando que correr, un verbo que pide marcar, registrar o declarar, o
 * el lugar donde algo se cambia (los avisos de tus límites, FC-Entry 058).
 */
const INVITA = /\u0001|complétal|márcal|decláral|fíjal|elígel|regístral|cárgal|cargá|corrélo|córrelo|créal|crea esa|\bcarga la|\bse completa|declararlo|se cambian/i;

const VARIANTES = ["completo", "metas", "falta-dato"];
/** Con el panel de los avisos de tus límites, que dice dónde se cambian (FC-Entry 058). */
const CON_LIMITES = [...VARIANTES, "limites"];

test("el teléfono no escribe: ni un campo, ni un formulario que no sea «Salir de este teléfono»", async () => {
  for (const variante of CON_LIMITES) {
    for (const montos of [true, false]) {
      const html = await paginaDelTelefono(variante, montos);
      const forms = [...html.matchAll(/<form\b[^>]*>/g)].map((m) => m[0]);
      assert.deepEqual(forms, [`<form class="salir" method="post" action="${RUTAS_PAGOS.salir}">`], `${variante}/${montos}: un solo formulario, el de salir`);
      assert.doesNotMatch(html, /<input|<select|<textarea/, `${variante}/${montos}: ni un campo`);
      assert.equal((html.match(/<button\b/g) ?? []).length, 1, `${variante}/${montos}: un solo botón, el de salir`);
      assert.ok(html.includes(PIE_SOLO_LECTURA), `${variante}/${montos}: el pie dice qué se hace en la Mac`);
      // El selector de nivel (PR 6, D2) son ENLACES `?nivel=`: mirar otro nivel no escribe nada.
      assert.match(html, /href="\/\?nivel=(conservador|moderado|agresivo)"/, `${variante}/${montos}: el selector son enlaces`);
      assert.match(html, /Mirar otro aquí no lo cambia\. Se fija en la Mac/, `${variante}/${montos}: mirar no escribe, y lo dice`);
    }
  }
});

test("UNA sola lista de los próximos días en el teléfono: la del tablero compacto, sin la agenda repetida", async () => {
  for (const variante of VARIANTES) {
    const html = await paginaDelTelefono(variante, true);
    assert.equal((html.match(/id="t-proximos"/g) ?? []).length, 1, `${variante}: la lista del tablero`);
    assert.doesNotMatch(html, /data-capa="agenda"/, `${variante}: la agenda de abajo ya no se repite`);
  }
});

test("toda invitación a marcar, registrar, declarar, cambiar o correr un comando dice «en la Mac» en el mismo trozo", async () => {
  // La meta del colchón, el ingreso y el mes a medio ingerir sólo se dicen en /pagos y /planear; «sin actividad» sólo sin actividad.
  const RUTAS_CON_PASOS = [RUTAS_PAGOS.inicio, RUTAS_PAGOS.pagos, RUTAS_PAGOS.planear];
  for (const variante of [...CON_LIMITES, "sin-actividad"]) {
    for (const montos of [true, false]) for (const ruta of RUTAS_CON_PASOS) {
      const html = await paginaDelTelefono(variante, montos, ruta);
      const sinLugar = trozos(html).filter((t) => INVITA.test(t) && !/\bMac\b/.test(t));
      assert.deepEqual(sinLugar, [], `${variante}${ruta}/${montos}: invitaciones sin «en la Mac»`);
      assert.ok(!new RegExp(`${COMPLETALO.replace("complétalo", "complét[ao]l[oa]")}(?!, en la Mac)`).test(html), `${variante}${ruta}/${montos}: todo «${COMPLETALO}» lleva su lugar`);
    }
  }
  // El falsador del guard: la MISMA página con un «complétalo» sin lugar SÍ se acusa.
  const html = await paginaDelTelefono("falta-dato", true);
  assert.ok(html.includes(COMPLETALO_EN_LA_MAC), "la variante falta-dato trae un «complétalo»");
  const roto = html.replaceAll(COMPLETALO_EN_LA_MAC, COMPLETALO);
  assert.ok(trozos(roto).some((t) => INVITA.test(t) && !/\bMac\b/.test(t)), "el guard acusa la invitación sin lugar");
  // Y la de la meta del colchón: «crea esa meta» sin lugar, en /planear, SÍ se acusa.
  const planear = await paginaDelTelefono("completo", true, RUTAS_PAGOS.planear);
  const conLugar = "créala en la Mac, al final de «Tu registro», en «Para quien mantiene la app», para que cuente";
  assert.ok(planear.includes(conLugar), "/planear dice dónde se crea la meta del colchón");
  assert.ok(trozos(planear.replace(conLugar, "crea esa meta para que cuente")).some((t) => INVITA.test(t) && !/\bMac\b/.test(t)), "el guard acusa «crea esa meta» sin lugar");
  // Y la de los límites: «se cambian» sin «en la Mac» también se acusa.
  const lim = await paginaDelTelefono("limites", true);
  assert.ok(lim.includes("se cambian en la Mac"), "la variante limites dice dónde se cambian");
  assert.ok(trozos(lim.replaceAll("se cambian en la Mac", "se cambian")).some((t) => INVITA.test(t) && !/\bMac\b/.test(t)), "el guard acusa «se cambian» sin lugar");
});

test("las páginas sin sesión dicen el motivo en palabras, sin el código (que viaja en data-motivo)", () => {
  const casos = [
    [paginaTelefono({ ventana: true, motivo: "codigo-incorrecto", quedan: 2 }), "codigo-incorrecto"],
    [paginaTelefono({ ventana: false, motivo: "sesion-revocada" }), "sesion-revocada"],
    [paginaTelefono({ ventana: false, motivo: "dispositivo-distinto" }), "dispositivo-distinto"],
    [paginaCodigo({ error: "codigo-incorrecto", quedan: 1 }), "codigo-incorrecto"],
    [paginaNegada("ruta-inexistente", "esta pantalla no tiene esa ruta"), "ruta-inexistente"],
  ];
  for (const [html, motivo] of casos) {
    assert.ok(html.includes(`data-motivo="${motivo}"`), `${motivo}: viaja en el atributo`);
    const visible = trozos(html).join(" ");
    assert.ok(!visible.includes(motivo), `${motivo}: el código no se le dice a quien mira`);
    assert.match(html, /<p class="aviso"[^>]*>[A-ZÁÉÍÓÚÑ¿]/, `${motivo}: la frase empieza con mayúscula`);
  }
  // Por el despachador también: un GET sin sesión no muestra el código.
  const juez = { tipo: "permanente", sesion: () => ({ ok: false, motivo: "sesion-caducada" }), hayVentana: () => false };
  const r = manejarPagos({ metodo: "GET", ruta: RUTAS_PAGOS.inicio, cabeceras: TAILNET,
    ctx: { puerto: P, nombresPermitidos: [{ esquema: "http", nombre: TN, puerto: P }], usuario: CAP, juez, leerModelo: () => assert.fail("sin sesión no se lee") } });
  assert.equal(r.codigo, 403);
  assert.ok(!trozos(r.cuerpo).join(" ").includes("sesion-caducada"));
});

test("sin ventana, la página dice que el código se pide en la Mac y que después se RECARGA, sin comandos; salir avisa antes lo que cuesta", () => {
  const sin = trozos(paginaTelefono({ ventana: false })).join(" ");
  assert.match(sin, /Pide el código en la Mac y recarga esta página/);
  assert.doesNotMatch(sin, /sh ops\//);
  assert.ok(FORM_SALIR.includes("Salir de este teléfono"));
  assert.match(trozos(FORM_SALIR).join(" "), /Si sales, para volver a entrar necesitas pedir un código nuevo en la Mac\./);
  assert.ok(!FORM_SALIR.includes(COMANDO_ENROLAR));
  const salida = trozos(paginaSalida()).join(" ");
  assert.match(salida, /pide un código nuevo en la Mac y recarga esta página\./);
});
