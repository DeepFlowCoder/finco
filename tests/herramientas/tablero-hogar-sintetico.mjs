#!/usr/bin/env node
// tablero-hogar-sintetico — vuelca las páginas del «Tablero del hogar» sobre un hogar SINTÉTICO
// (`tests/fixtures/tablero-hogar/sembrar.mjs`), para medirlas en un navegador de verdad
// (`node tests/herramientas/arnes-visual.mjs`). Ni un byte de `data/`: el ledger, la raíz y la
// bitácora del asesor nacen en un temporal que se pasa por argumento.
//
// Uso: node tests/herramientas/tablero-hogar-sintetico.mjs <dir-de-salida>
// Escribe, por variante: app-<variante>.html (la app local entera, con montos), y para la completa
// también tel-montos.html / tel-sin.html (la puerta del teléfono —desde el PR 6, D2, recibo 0362:
// «/» ES el tablero del diseño, dibujado por la MISMA `paginaTableroTelefono` de la puerta—, con y
// sin permiso de montos).
// `metas` es la variante `metas` del hogar (la completa con cinco metas inventadas en su cadena,
// con el choque con el abono); también vuelca tel-metas-montos.html / tel-metas-sin.html (las
// metas en el teléfono, D2 = a);
// `categorias`, la completa con ocho categorías libres y gasto sin categoría (el presupuesto por
// categoría con su renglón plegado);
// `falta-dato`, la de metas con un «falta dato» de préstamo, tarjeta y cuenta (recibo 0313): en la
// app cada uno lleva su «Completar»; en el teléfono (tel-falta-dato-*.html), sin botón;
// `sin-minimo`, la completa con una tarjeta que vence en los próximos 7 días SIN pago mínimo (recibo
// 0324: el hueco y su glosa larga aplastaban el concepto de «Próximos 7 días» a una letra por renglón);
// `limites`, la de categorías con cinco límites propios: en el teléfono (tel-limites-*.html), los avisos
// de los que van cerca o pasados (FC-Entry 058).

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "../../scripts/lib/app-local/app.mjs";
import { leerTableroHogar } from "../../scripts/lib/tablero-hogar-disco.mjs";
import { paginaTableroTelefono, FORM_SALIR, RUTAS_PAGOS } from "../../scripts/lib/pagos-app.mjs";
import { RUTAS } from "../../scripts/lib/app-local/contrato.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const salida = process.argv[2];
if (!salida) { console.error("uso: node tests/herramientas/tablero-hogar-sintetico.mjs <dir-de-salida>"); process.exit(2); }
mkdirSync(salida, { recursive: true });

for (const variante of ["completo", "sin-ingreso", "sin-actividad", "sin-snapshots", "vacio", "metas", "categorias", "falta-dato", "sin-minimo", "limites"]) {
  const dir = mkdtempSync(join(salida, `ledger-${variante}-`));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante });
  const ctx = {
    rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
  };
  const exportDashboard = (name, consulta = {}) => {
    const response = manejar({ metodo: "GET", ruta: "/tablero", consulta, ctx });
    writeFileSync(join(salida, `${name}.html`), response.cuerpo);
    console.log(`${name}.html · ${response.codigo}`);
  };
  exportDashboard(`app-${variante}`);
  // First run (FINC-48 part 1): a freshly created ledger shows its welcome on «Tu registro» (the board is app-vacio).
  if (variante === "vacio") writeFileSync(join(salida, "primer-uso-registro.html"), manejar({ metodo: "GET", ruta: RUTAS.registro, consulta: {}, ctx }).cuerpo);
  if (variante === "completo") exportDashboard("tablero-nivel-conservador", { nivel: "conservador" });
  if (variante === "completo" || variante === "metas" || variante === "falta-dato" || variante === "sin-minimo" || variante === "limites") {
    const t = leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, asesor: false });
    // La puerta TAL CUAL la sirve: el tablero del diseño con su selector (`?nivel=`), el enlace a
    // «Pagos y deuda» y «Salir de este teléfono» (PR 6, D2; antes el volcador dibujaba otra página).
    const rutas = { inicio: RUTAS_PAGOS.inicio, pagos: RUTAS_PAGOS.pagos, planear: RUTAS_PAGOS.planear, gasto: RUTAS_PAGOS.gasto };
    for (const montos of [true, false]) {
      const nombre = `tel-${variante === "completo" ? "" : `${variante}-`}${montos ? "montos" : "sin"}.html`;
      writeFileSync(join(salida, nombre), paginaTableroTelefono(t.tablero, { cobertura: t.modelo.cobertura, montos, rutas, abajo: FORM_SALIR }));
      console.log(nombre);
    }
  }
}
