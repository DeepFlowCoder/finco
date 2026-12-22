// hogar-contador — an invented household for the accountant's package (FC-Entry 100): two people, Ana and Beto, and
// accounts of each kind the package tells apart. Ana's debit account (holder Ana, statements every month of 2025 but
// March, plus one in December 2024 and one in January 2026), Ana's card (from June 2025), Beto's account, a joint
// account and one whose holder was never declared. The descriptions are worded like a bank prints them, so the live
// categorization sorts them with taxonomy.json's own rules. Names, amounts and numbers are invented.
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LIBRO } from "../../scripts/lib/datos-hogar.mjs";
import { MIGRACIONES_DEL_CODIGO } from "../../scripts/lib/guardia-esquema.mjs";
import { migrate, openLedger } from "../../scripts/lib/ledger.mjs";

/** Built at run time so no tracked line carries an RFC- or CLABE-shaped value (the privacy gate reads this file). */
export const RFC_INVENTADO = "GAR" + "C" + "850312" + "H" + "K9";
export const CLABE_INVENTADA = "146" + "18" + "0127" + "8901" + "23456";
export const CURP_INVENTADA = "GARC" + "850312" + "H" + "DFRMN" + "0" + "4";

export const CARPETAS = Object.freeze({
  debitoAna: "_cuentas/banco-azul",
  tarjetaAna: "banco-azul/oro",
  cuentaBeto: "_cuentas/banco-verde",
  comun: "_cuentas/banco-rojo",
  sinTitular: "_cuentas/banco-gris",
});

const meses = (anio, desde, hasta) => Array.from({ length: hasta - desde + 1 }, (_, i) => `${anio}-${String(desde + i).padStart(2, "0")}`);

/** Each folder's statements: its months and, when the statement printed it, the holder's last four. */
const ESTADOS = [
  { carpeta: CARPETAS.debitoAna, periodos: ["2024-12", ...meses(2025, 1, 12).filter((p) => p !== "2025-03"), "2026-01"], terminacion: "1234" },
  { carpeta: CARPETAS.tarjetaAna, periodos: meses(2025, 6, 12), terminacion: "4321" },
  { carpeta: CARPETAS.cuentaBeto, periodos: meses(2025, 1, 12), terminacion: "7788" },
  { carpeta: CARPETAS.comun, periodos: meses(2025, 1, 12), terminacion: "5566" },
  { carpeta: CARPETAS.sinTitular, periodos: meses(2025, 1, 12), terminacion: null },
];

/** The movements, by folder and statement month. `monto` in centavos, negative for what left the account. */
export const MOVIMIENTOS = [
  { carpeta: CARPETAS.debitoAna, periodo: "2024-12", fecha: "2024-12-20", descripcion: "CONSULTA DR INVENTADO", monto: -100000 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-01", fecha: "2025-01-15", descripcion: "DEPOSITO NOMINA EMPRESA INVENTADA", monto: 2500000 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-02", fecha: "2025-02-10", descripcion: "CONSULTA DR INVENTADO", monto: -150000 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-04", fecha: "2025-04-05", descripcion: "COLEGIATURA COLEGIO INVENTADO", monto: -350000 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-05", fecha: "2025-05-31", descripcion: "INTERESES GANADOS", monto: 1234 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-06", fecha: "2025-06-12", descripcion: "PAGO PREDIAL MUNICIPIO INVENTADO", monto: -480000 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-07", fecha: "2025-07-20", descripcion: "RETIRO CAJERO SUC 12", monto: -200000 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-08", fecha: "2025-08-03", descripcion: "TIENDA XQZ INVENTADA", monto: -9900 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-09", fecha: "2025-09-01", descripcion: `FARMACIA INVENTADA RFC ${RFC_INVENTADO} CLABE ${CLABE_INVENTADA}`, monto: -45600 },
  { carpeta: CARPETAS.debitoAna, periodo: "2025-10", fecha: "2025-10-02", descripcion: '=CONSULTA DR "PEREZ", SUC NORTE', monto: -70000 },
  { carpeta: CARPETAS.debitoAna, periodo: "2026-01", fecha: "2026-01-05", descripcion: "CONSULTA DR INVENTADO", monto: -90000 },
  { carpeta: CARPETAS.tarjetaAna, periodo: "2025-06", fecha: "2025-06-15", descripcion: "PAGO POLIZA ASEGURADORA INVENTADA", monto: -1200000 },
  { carpeta: CARPETAS.cuentaBeto, periodo: "2025-03", fecha: "2025-03-15", descripcion: "CONSULTA DR INVENTADO", monto: -50000 },
  { carpeta: CARPETAS.cuentaBeto, periodo: "2025-03", fecha: "2025-03-16", descripcion: "TIENDA XQZ INVENTADA", monto: -3300 },
  { carpeta: CARPETAS.comun, periodo: "2025-05", fecha: "2025-05-10", descripcion: "HOSPITAL INVENTADO", monto: -300000 },
  { carpeta: CARPETAS.sinTitular, periodo: "2025-07", fecha: "2025-07-10", descripcion: "FARMACIA INVENTADA", monto: -20000 },
];

const sha = (b) => createHash("sha256").update(b).digest("hex");

/**
 * Writes the household under a new temporary folder (or into `en`, a copy of finco's tree for a test that runs the
 * program) and returns `{raiz, libro}`. Each statement is a small file named
 * by its month under `data/estados_cuenta/<folder>/`, and the ledger records it as loaded by that file's digest, so the
 * coverage map reads it as loaded; the missing March is simply absent.
 */
export function hogarContador({ base = tmpdir(), en = null } = {}) {
  const raiz = en ?? mkdtempSync(join(base, "hogar-contador-"));
  const libro = join(raiz, LIBRO);
  mkdirSync(dirname(libro), { recursive: true });
  const db = openLedger(libro);
  try {
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.exec("BEGIN");
    const persona = db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?, 's')");
    const ana = persona.run("Ana").lastInsertRowid, beto = persona.run("Beto").lastInsertRowid;
    const cuenta = db.prepare("INSERT INTO cuenta (etiqueta, institucion, titular, sesion_id) VALUES (?, ?, ?, 's')");
    cuenta.run("Débito Ana", CARPETAS.debitoAna, "Ana");
    cuenta.run("Cuenta Beto", CARPETAS.cuentaBeto, "Beto");
    cuenta.run("Cuenta común", CARPETAS.comun, "mancomunada");
    cuenta.run("Cuenta vieja", CARPETAS.sinTitular, null);
    db.prepare("INSERT INTO tarjeta (etiqueta, institucion, titular, sesion_id) VALUES (?, ?, ?, 's')").run("Oro Ana", CARPETAS.tarjetaAna, "Ana");
    db.prepare("INSERT INTO seguro (etiqueta, tipo, estado, aseguradora, participante_id) VALUES (?, 'gmm', 'contratado', ?, ?)").run("Gastos médicos Ana", "Aseguradora Inventada", ana);
    db.prepare("INSERT INTO seguro (etiqueta, tipo, estado, aseguradora, participante_id) VALUES (?, 'gmm', 'contratado', ?, ?)").run("Gastos médicos Beto", "Otra Aseguradora", beto);
    db.prepare("INSERT INTO prestamo (etiqueta, titular, institucion) VALUES (?, ?, ?)").run("Crédito hipotecario", "Ana", "banco-hipotecario");

    const estado = db.prepare("INSERT INTO estado_cuenta (institucion, periodo, archivo, origen_sha256, formato, ingerido_en) VALUES (?, ?, ?, ?, 'pdf', '2026-01-10T12:00:00Z')");
    const terminacion = db.prepare("INSERT INTO terminacion_de_estado (estado_id, terminacion, rol, fuente) VALUES (?, ?, 'titular', 'ingesta')");
    const ids = new Map();
    for (const e of ESTADOS) {
      for (const periodo of e.periodos) {
        const bytes = Buffer.from(`%PDF-1.4\n% estado inventado ${e.carpeta} ${periodo}\n`);
        const archivo = join(raiz, "data", "estados_cuenta", e.carpeta, `${periodo}.pdf`);
        mkdirSync(dirname(archivo), { recursive: true });
        writeFileSync(archivo, bytes, { mode: 0o600 });
        const id = estado.run(e.carpeta, periodo, `${periodo}.pdf`, sha(bytes)).lastInsertRowid;
        if (e.terminacion) terminacion.run(id, e.terminacion);
        ids.set(`${e.carpeta}|${periodo}`, id);
      }
    }
    const mov = db.prepare("INSERT INTO transaccion (estado_id, fecha, descripcion, monto_centavos, linea_hash) VALUES (?, ?, ?, ?, ?)");
    for (const m of MOVIMIENTOS) mov.run(ids.get(`${m.carpeta}|${m.periodo}`), m.fecha, m.descripcion, m.monto, sha(`${m.carpeta}|${m.fecha}|${m.descripcion}|${m.monto}`));
    db.exec("COMMIT");
  } finally { db.close(); }
  return { raiz, libro };
}

/** A copy of a household built by `hogarContador`, for a test that writes to it (migrating a new one takes seconds). */
export function copiaDeHogar(hogar, { base = tmpdir() } = {}) {
  const raiz = mkdtempSync(join(base, "hogar-contador-"));
  cpSync(hogar.raiz, raiz, { recursive: true });
  return { raiz, libro: join(raiz, LIBRO) };
}
