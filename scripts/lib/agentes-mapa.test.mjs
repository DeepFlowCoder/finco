// tanda: rapida
// Intención: pedido del capitán en FINC-79 (parte mapa-agentes de FINC-47): AGENTS.md y docs/agentes/
// son el mapa de las reglas, y un mapa que cita un archivo que no existe miente. Cada ruta o script
// que citan entre comillas invertidas existe en git; lo que hoy no existe está en una lista cerrada que
// sólo se achica. Los dos límites de la visión que AGENTS.md cita deben seguir siendo las palabras
// exactas de STRATEGY.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const leer = (ruta) => readFileSync(join(RAIZ, ruta), "utf8");

const DOCUMENTOS = [
  "AGENTS.md",
  ...readdirSync(join(RAIZ, "docs", "agentes"))
    .filter((n) => n.endsWith(".md"))
    .map((n) => `docs/agentes/${n}`),
];

const archivosEnGit = execFileSync("git", ["ls-files"], {
  cwd: RAIZ,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
})
  .split("\n")
  .filter(Boolean);
const enGit = new Set(archivosEnGit);
const nombresEnGit = new Set(archivosEnGit.map((f) => f.slice(f.lastIndexOf("/") + 1)));
const carpetasEnGit = new Set();
for (const f of archivosEnGit) {
  const partes = f.split("/");
  for (let i = 1; i < partes.length; i++) carpetasEnGit.add(partes.slice(0, i).join("/"));
}

// Una cita con `/` es una ruta del repo (o una carpeta); una sin `/` es un nombre de script que
// debe existir como archivo de algún lugar del repo.
function existe(cita) {
  if (cita.includes("/")) return enGit.has(cita) || carpetasEnGit.has(cita.replace(/\/$/, ""));
  return nombresEnGit.has(cita);
}

// Las palabras de un bloque entre comillas invertidas que parecen ruta o script. Las extensiones
// sueltas (`.mjs`) y las rutas absolutas no son citas de archivo.
function citasAusentes() {
  const ausentes = new Map();
  for (const doc of DOCUMENTOS) {
    for (const bloque of leer(doc).matchAll(/`([^`\n]+)`/g)) {
      for (const palabra of bloque[1].split(/\s+/)) {
        const cita = palabra.replace(/[.,;:)]+$/, "");
        if (!/^[\w.\-/]+$/.test(cita) || cita.startsWith("/")) continue;
        if (!cita.includes("/") && !/^\w[\w.-]*\.(mjs|js|sh|json|md|yml|plist)$/.test(cita)) continue;
        if (existe(cita)) continue;
        if (!ausentes.has(cita)) ausentes.set(cita, new Set());
        ausentes.get(cita).add(doc);
      }
    }
  }
  return ausentes;
}

// Citas que hoy no existen en git. Sólo se achica: al crear o renombrar el archivo, la cita sale de
// aquí en el mismo cambio. Los `falsar-*`/`medir-*` de tests/herramientas esperan a FINC-59, que
// reemplaza a los medidores de pantalla; cuando su herramienta tenga nombre, esas citas cambian.
const AUSENTES_CERRADOS = [
  "0104-a.md",
  "0104-b.md",
  "Data/Tablero",
  "Info.plist",
  "Resources/bin/git",
  "Resources/bin/tailscale",
  "Resources/code-manifest.json",
  "Resources/commit",
  "Resources/lib",
  "Resources/licenses/NOTICES.txt",
  "Resources/programas",
  "_cuentas/santander",
  "acciones/anotar.mjs",
  "acciones/aparatos.mjs",
  "acciones/baja.mjs",
  "acciones/buscar-en-estado.mjs",
  "acciones/cargar",
  "acciones/cargar.mjs",
  "acciones/corregir.mjs",
  "acciones/etiquetas.mjs",
  "acciones/huecos.mjs",
  "acciones/ingreso.mjs",
  "acciones/limites.mjs",
  "acciones/nivel.mjs",
  "acciones/ordenar.mjs",
  "acciones/presupuesto.mjs",
  "acciones/propuestas",
  "acciones/recorte.mjs",
  "acciones/refinanciar.mjs",
  "acciones/registro.mjs",
  "acciones/reglas",
  "acciones/saldo-hoy.mjs",
  "acciones/salud.mjs",
  "acciones/semana.mjs",
  "antes-de-importar/",
  "apodos-medios.json",
  "app-local/app.mjs",
  "app-local/contrato-puesta.mjs",
  "app-local/gasto-cliente.mjs",
  "app-local/pantallas/etiquetas.mjs",
  "app-local/por-decidir.mjs",
  "app-local/quien-mac.mjs",
  "asesor/",
  "asesor/consulta-cfo.mjs",
  "asesor/hilo-cfo.mjs",
  "asesor/junta.mjs",
  "asesor/nombres-en-pantalla.mjs",
  "ausente/ilegible",
  "config/",
  "data/",
  "data/asesor",
  "data/asesor/clave",
  "data/asesor/junta.json",
  "data/cfo-historial.jsonl",
  "data/comentarios.jsonl",
  "data/estados_cuenta",
  "data/etiquetas.json",
  "data/hogar",
  "data/invocaciones-escritura.log",
  "data/revisiones-documento.json",
  "data/tablero",
  "data/tablero/",
  "data/version-instalada.json",
  "data/version-oferta.json",
  "datos-importar.test.mjs",
  "docs/identidad-entidad.md",
  "docs/modo-hogar.md",
  "docs/personas-hogar.md",
  "docs/superado/",
  "docs/superado/README.md",
  "docs/superado/comentarios.md",
  "emisores.json",
  "falsar-documentos.sh",
  "falsar-hogar.sh",
  "falsar-lectura-documentos.sh",
  "falsar-seguros.sh",
  "falsar-ventana-mac.sh",
  "finco-datos.json",
  "firstmate/data/finanzas-diseno-figma-comparacion/report.md",
  "firstmate/data/finanzas-reocr-dirigido-dudosas/report.md",
  "gastos-anotados.json",
  "hogar-migracion.json",
  "hogar/",
  "junta.json",
  "lib/abono-deuda.mjs",
  "lib/ambiguedad-categoria.mjs",
  "lib/boda-ledger.mjs",
  "lib/canary-cargado.mjs",
  "lib/categorizacion-aplicado.mjs",
  "lib/cobertura.mjs",
  "lib/documento-campos.mjs",
  "lib/documentos.mjs",
  "lib/etiquetas.mjs",
  "lib/extraer-paginas.mjs",
  "lib/formulario-nomina.mjs",
  "lib/nombres-del-hogar.mjs",
  "lib/pagina-local.mjs",
  "lib/proyeccion-registro.mjs",
  "lib/pruebas-retiradas.mjs",
  "lib/recordatorio-gastos.mjs",
  "lib/seguros.mjs",
  "lineas-por-revisar.json",
  "medir-app-local.sh",
  "medir-tablero-hogar.sh",
  "medir-texto.js",
  "n/a",
  "output/",
  "output/cobertura.html",
  "pago/credito",
  "pantallas/marco.mjs",
  "pantallas/por-decidir.mjs",
  "pantallas/registro.mjs",
  "pantallas/salud-bloques.mjs",
  "pdf-estado/",
  "prototipos/armar-escenario/README.md",
  "reclasificaciones.json",
  "restauracion/",
  "rutas/X.mjs",
  "rutas/comun.mjs",
  "rutas/por-decidir.mjs",
  "saldos-hoy.json",
  "sbom.spdx.json",
  "scripts/lib/carpeta-de-uso.test.mjs",
  "tablero/",
  "tests/herramientas/falsar-baja.sh",
  "tests/herramientas/falsar-destino-transferencia.sh",
  "tests/herramientas/falsar-fuga-pagos.sh",
  "tests/herramientas/falsar-instalar-icono.sh",
  "tests/herramientas/falsar-pago-hecho.sh",
  "tests/herramientas/falsar-tablero-siempre.sh",
  "tests/herramientas/medir-app-local.sh",
  "tests/herramientas/medir-tablero-hogar.sh",
  "version-instalada.json",
  "version-oferta.json",
];

test("cada ruta o script que AGENTS.md y docs/agentes/ citan existe en git, salvo los de la lista cerrada", () => {
  const nuevas = [...citasAusentes().keys()].filter((c) => !AUSENTES_CERRADOS.includes(c)).sort();
  assert.deepEqual(
    nuevas,
    [],
    `citas que no existen en git y no están en la lista cerrada: ${nuevas.join(", ")}. ` +
      "Corregí la cita al nombre que existe."
  );
});

test("la lista cerrada de citas ausentes sólo se achica: cada entrada sigue ausente y citada", () => {
  const vigentes = [...citasAusentes().keys()];
  const sobran = AUSENTES_CERRADOS.filter((c) => !vigentes.includes(c));
  assert.deepEqual(
    sobran,
    [],
    `entradas que ya existen o ya no se citan (sacalas de la lista): ${sobran.join(", ")}`
  );
});

test("AGENTS.md cita los dos límites de la visión con las palabras exactas de STRATEGY.md", () => {
  const citas = [...leer("AGENTS.md").matchAll(/"([^"\n]+)" \(\[STRATEGY\.md\]\(STRATEGY\.md#vision\)\)/g)].map(
    (m) => m[1]
  );
  assert.equal(citas.length, 2, "AGENTS.md debe citar los dos límites de la visión con su enlace a STRATEGY.md");
  const estrategia = leer("STRATEGY.md");
  const ajenas = citas.filter((c) => !estrategia.includes(c));
  assert.deepEqual(ajenas, [], `citas que STRATEGY.md ya no dice: ${ajenas.join(" | ")}`);
});
