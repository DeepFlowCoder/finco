// documentos.test — la mitad PURA del registro de documentos (SPEC-finanzas§documentos-2, PR 3).
// Material sintético: textos inventados con vocabulario público; ningún documento de nadie.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TIPOS_DOCUMENTO, ENTIDAD_DE_TIPO, CARPETA_DE_ENTIDAD, VOCABULARIO, proponerTipo, tiposDeEntidad,
  carpetaDeSujeto, sujetoDeCarpeta, citaDocumento, documentosSinLeer, planDeDocumentos,
  vencimientosDeDocumentos, resumenDeDocumentos, lineasPlanDocumentos, comandosDePlanDocumentos,
} from "./documentos.mjs";
import { lineasQueExceden, lineasPlan, planDeHuecos } from "./plan-verificacion.mjs";
import { armarChecklist } from "./checklist.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SHA = (c) => c.repeat(64);
const MODELO = {
  seguro: [{ etiqueta: "gmm-familia" }, { etiqueta: "vida-titular" }],
  prestamo: [{ etiqueta: "coche" }],
  gasto_fijo: [{ etiqueta: "Renta Casa" }],
  tarjeta: [{ etiqueta: "Oro", institucion: "banco-a/oro" }, { etiqueta: "Sin carpeta", institucion: null }],
  ingreso: [],
};

test("el vocabulario de tipos es el MISMO CHECK de la migración 0041", () => {
  const ddl = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations", "0041_documento.sql"), "utf8");
  const enDdl = [...ddl.match(/tipo\s+TEXT NOT NULL CHECK \(tipo IN \(([^)]*)\)\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(enDdl, TIPOS_DOCUMENTO);
  const entidades = [...ddl.match(/sujeto_entidad IN \(([^)]*)\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(entidades, Object.keys(CARPETA_DE_ENTIDAD).sort());
  for (const t of TIPOS_DOCUMENTO) assert.ok(CARPETA_DE_ENTIDAD[ENTIDAD_DE_TIPO[t]], `${t} sin carpeta`);
});

test("proponerTipo: UN tipo ⇒ se propone; ninguno o dos ⇒ no (y jamás devuelve el texto)", () => {
  assert.deepEqual(proponerTipo("CARÁTULA DE PÓLIZA\nSeguro de Gastos Médicos Mayores"), { ok: true, tipo: "poliza-gmm" });
  assert.deepEqual(proponerTipo("Carátula de póliza … (página 2) Seguro de Vida Individual"), { ok: true, tipo: "poliza-vida" });
  assert.deepEqual(proponerTipo("CONTRATO DE ARRENDAMIENTO entre EL ARRENDADOR y EL ARRENDATARIO"), { ok: true, tipo: "contrato-renta" });
  assert.deepEqual(proponerTipo("Carátula de crédito personal · CAT promedio"), { ok: true, tipo: "contrato-credito" });
  const dos = proponerTipo("Póliza · seguro de vida · gastos médicos mayores");
  assert.equal(dos.ok, false);
  assert.equal(dos.motivo, "dos-tipos");
  assert.deepEqual(dos.candidatos, ["poliza-gmm", "poliza-vida"]);
  assert.deepEqual(proponerTipo("aviso de privacidad sin nada más"), { ok: false, motivo: "sin-vocabulario" });
  assert.deepEqual(proponerTipo("   "), { ok: false, motivo: "sin-texto" });
  // «cat» es una PALABRA: dentro de «catálogo» no cuenta.
  assert.equal(proponerTipo("Crédito personal — catálogo de productos").ok, false);
  // una póliza sin ramo reconocido NO se adivina como poliza-otro.
  assert.equal(proponerTipo("Carátula de póliza de responsabilidad civil").ok, false);
  assert.equal(VOCABULARIO["poliza-otro"], undefined);
});

test("tiposDeEntidad: la lista cerrada para elegir cuando la carpeta ya dice la entidad", () => {
  assert.deepEqual(tiposDeEntidad("seguro"), ["poliza-vida", "poliza-gmm", "poliza-auto", "poliza-hogar", "poliza-otro"]);
  assert.deepEqual(tiposDeEntidad("gasto_fijo"), ["contrato-renta"]);
  assert.deepEqual(tiposDeEntidad("ingreso"), ["recibo-nomina", "carta-oferta"]);
});

test("carpetaDeSujeto ↔ sujetoDeCarpeta: la carpeta ES el vínculo, fail-closed", () => {
  assert.deepEqual(carpetaDeSujeto("seguro", "GMM-familia", MODELO), { ok: true, carpeta: "seguros/gmm-familia" });
  assert.deepEqual(carpetaDeSujeto("gasto_fijo", "renta casa", MODELO), { ok: true, carpeta: "renta/Renta Casa" });
  // la tarjeta va bajo su carpeta de ESTADOS, no bajo su etiqueta
  assert.deepEqual(carpetaDeSujeto("tarjeta", "Oro", MODELO), { ok: true, carpeta: "tarjetas/banco-a/oro" });
  assert.deepEqual(carpetaDeSujeto("tarjeta", "Sin carpeta", MODELO), { ok: false, motivo: "tarjeta-sin-carpeta" });
  assert.deepEqual(carpetaDeSujeto("seguro", "no-existe", MODELO), { ok: false, motivo: "sujeto-inexistente" });

  assert.deepEqual(sujetoDeCarpeta("seguros/gmm-familia", MODELO), { ok: true, entidad: "seguro", etiqueta: "gmm-familia" });
  assert.deepEqual(sujetoDeCarpeta("renta/renta casa", MODELO), { ok: true, entidad: "gasto_fijo", etiqueta: "Renta Casa" });
  assert.deepEqual(sujetoDeCarpeta("tarjetas/banco-a/oro", MODELO), { ok: true, entidad: "tarjeta", etiqueta: "Oro" });
  assert.equal(sujetoDeCarpeta("seguros", MODELO).motivo, "sin-carpeta-de-sujeto");
  assert.equal(sujetoDeCarpeta("seguros/otro", MODELO).motivo, "sujeto-inexistente");
  assert.equal(sujetoDeCarpeta("estados_cuenta/bbva", MODELO).motivo, "fuera-del-arbol");
  const dobles = { tarjeta: [{ etiqueta: "A", institucion: "x" }, { etiqueta: "B", institucion: "x" }] };
  assert.equal(sujetoDeCarpeta("tarjetas/x", dobles).motivo, "sujeto-ambiguo");
});

test("citaDocumento: sólo la huella ENTERA cita; un prefijo o una huella mal formada no", () => {
  const s = SHA("a");
  assert.equal(citaDocumento(`documento ${s}`, s), true);
  assert.equal(citaDocumento(`documento ${s.toUpperCase()}`, s), true);
  assert.equal(citaDocumento(`documento ${s.slice(0, 12)}`, s), false);
  assert.equal(citaDocumento("otra nota", s), false);
  assert.equal(citaDocumento(null, s), false);
  assert.equal(citaDocumento("aaaa", "aaaa"), false);
});

const doc = (id, tipo, entidad, etiqueta, sha, extra = {}) => ({
  id, tipo, sujeto_entidad: entidad, sujeto_etiqueta: etiqueta, archivo: `ARCHIVO-SECRETO-${id}.pdf`,
  origen_sha256: sha, legible: "texto", paginas: 1, vigencia_desde: null, vigencia_hasta: null, registrado_en: "2026-10-08", ...extra,
});

test("planDeDocumentos: bandeja, carpetas, registro, sin leer, retirados y duplicados", () => {
  const archivos = [
    { dir: "_bandeja", sha: SHA("1"), legible: "texto", propuesta: { ok: true, tipo: "poliza-gmm" }, archivo: "ARCHIVO-SECRETO-b.pdf" },
    { dir: "_bandeja", sha: SHA("2"), legible: "texto", propuesta: { ok: true, tipo: "poliza-vida" }, archivo: "ARCHIVO-SECRETO-dup.pdf" },
    { dir: "seguros/gmm-familia", sha: SHA("2"), legible: "texto", propuesta: { ok: true, tipo: "poliza-gmm" } },
    { dir: "seguros/gmm-familia", sha: SHA("2"), legible: "texto", propuesta: { ok: true, tipo: "poliza-gmm" } },
    { dir: "renta/Renta Casa", sha: SHA("3"), legible: "imagen", propuesta: { ok: false, motivo: "sin-texto" } },
    { dir: "seguros/otro", sha: SHA("4"), legible: "texto", propuesta: { ok: false, motivo: "sin-vocabulario" } },
    { dir: "seguros/vida-titular", sha: SHA("5"), legible: "texto", propuesta: { ok: true, tipo: "poliza-vida" } },
    { dir: "basura", sha: SHA("6"), legible: "texto", propuesta: { ok: false, motivo: "sin-vocabulario" } },
  ];
  const documentos = [
    doc(1, "poliza-gmm", "seguro", "gmm-familia", SHA("2")),
    doc(2, "recibo-nomina", "ingreso", "sueldo", SHA("7")),
    doc(3, "poliza-vida", "seguro", "vida-titular", SHA("8")),
  ];
  const verificaciones = [{ nota: `documento ${SHA("8")}` }];
  const plan = planDeDocumentos({ archivos, documentos, retirados: [{ origen_sha256: SHA("5") }], verificaciones, modelo: MODELO });
  assert.equal(plan.bandeja.length, 2);
  assert.deepEqual(plan.bandeja.map((b) => b.yaRegistrado), [false, true]);
  assert.deepEqual(plan.sinRegistrar.map((s) => s.sujeto.ok ? `${s.sujeto.entidad}|${s.sujeto.etiqueta}` : s.sujeto.motivo),
    ["gasto_fijo|Renta Casa", "sujeto-inexistente"]);
  assert.equal(plan.duplicadosEnDisco, 1);
  assert.equal(plan.retiradosEnDisco, 1);
  assert.equal(plan.fueraDelArbol, 1);
  // el de nómina es SÓLO registro (no cuenta «sin leer»); el de vida tiene una marca que lo cita
  assert.deepEqual(plan.sinLeer.map((d) => d.id), [1]);
  assert.deepEqual(documentosSinLeer(documentos, verificaciones).map((d) => d.id), [1]);
  assert.equal(plan.sinArchivo, 2); // #2 y #3 no están en disco
  // LEAK: ni un nombre de archivo en las líneas del plan
  const texto = lineasPlanDocumentos(plan).join("\n");
  assert.ok(!texto.includes("ARCHIVO-SECRETO"), texto);
  assert.match(texto, /#1 poliza-gmm · seguro\|gmm-familia/);
  assert.match(texto, /1 retirado\(s\) siguen en disco/);
  // toda línea pegable cabe en 40 columnas
  assert.deepEqual(lineasQueExceden(comandosDePlanDocumentos(plan)), []);
});

test("vencimientosDeDocumentos: manda el documento MÁS NUEVO del sujeto; sin vigencia no es vigente", () => {
  const documentos = [
    doc(1, "poliza-gmm", "seguro", "gmm-familia", SHA("1"), { vigencia_hasta: "2025-12-31" }),
    doc(2, "poliza-gmm", "seguro", "gmm-familia", SHA("2"), { vigencia_hasta: "2027-01-31" }),
    doc(3, "poliza-vida", "seguro", "vida-titular", SHA("3"), { vigencia_hasta: "2026-10-20" }),
    doc(4, "contrato-renta", "gasto_fijo", "Renta Casa", SHA("4"), { vigencia_hasta: "2026-01-31" }),
    doc(5, "poliza-auto", "seguro", "auto", SHA("5")),
    doc(6, "recibo-nomina", "ingreso", "sueldo", SHA("6")),
  ];
  const v = vencimientosDeDocumentos(documentos, "2026-10-08");
  const por = Object.fromEntries(v.map((x) => [`${x.entidad}|${x.etiqueta}`, x.estado]));
  assert.deepEqual(por, {
    "gasto_fijo|Renta Casa": "vencido",
    "seguro|auto": "sin-vigencia",
    "seguro|gmm-familia": "vigente",       // el viejo venció, pero hay uno NUEVO
    "seguro|vida-titular": "por-vencer",
  });
  const plan = planDeDocumentos({ documentos, modelo: MODELO });
  const r = resumenDeDocumentos(plan, v);
  assert.deepEqual(
    [r.polizasVencidas, r.polizasPorVencer, r.polizasSinVigencia, r.registrados, r.sinLeer],
    [0, 1, 1, 6, 5],
  );
});

test("verificar --plan: SIN documentos el plan es el de siempre, byte a byte; con ellos gana la sección D", () => {
  const plan = planDeHuecos([]);
  assert.deepEqual(lineasPlan(plan, { documentosSinLeer: [] }), lineasPlan(plan));
  const con = lineasPlan(plan, { documentosSinLeer: [doc(7, "contrato-renta", "gasto_fijo", "Renta Casa", SHA("9"))] }).join("\n");
  assert.match(con, /D · DOCUMENTOS REGISTRADOS SIN LEER/);
  assert.match(con, /#7  contrato-renta\n {7}sujeto: gasto_fijo\|Renta Casa/);
  assert.ok(!con.includes("ARCHIVO-SECRETO"));
});

test("checklist: la sección del registro es sin-datos sin libro, y cuenta lo mismo que el plan", () => {
  const base = { hoy: "2026-10-08", cobertura: null, verificacion: null, lectores: null, pendientes: null, boda: null };
  const sec = (d) => armarChecklist({ ...base, documentos: d }).secciones.find((s) => s.nombre === "documentos registrados").items;
  assert.deepEqual(sec(null).map((i) => i.id), ["documentos.sin-datos"]);
  assert.deepEqual(sec({ ledger: false, resumen: {} }).map((i) => i.id), ["documentos.sin-datos"]);
  const cero = { bandeja: 0, sinRegistrar: 0, registrados: 0, sinLeer: 0, sinArchivo: 0, polizasVencidas: 0, polizasPorVencer: 0, polizasSinVigencia: 0 };
  assert.deepEqual(sec({ ledger: true, resumen: cero }).map((i) => [i.id, i.nivel]), [["documentos.ok", "ok"]]);
  const items = sec({ ledger: true, resumen: { ...cero, bandeja: 2, sinRegistrar: 1, registrados: 3, sinLeer: 3, polizasVencidas: 1, polizasSinVigencia: 1 } });
  assert.deepEqual(items.map((i) => [i.id, i.nivel]), [
    ["documentos.polizas-vencidas", "falta"],
    ["documentos.sin-vigencia", "atencion"],
    ["documentos.sin-leer", "atencion"],
    ["documentos.bandeja", "atencion"],
    ["documentos.sin-registrar", "atencion"],
  ]);
  // sin la clave, el checklist sigue teniendo sus secciones de siempre
  assert.ok(!armarChecklist(base).secciones.some((s) => s.nombre === "documentos registrados"));
});
