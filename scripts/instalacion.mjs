// The row of this installation, for the shell wrappers and for the person who adds a household to the Mac's list.
//   node scripts/instalacion.mjs campo <nombre> --raiz <carpeta>      prints one name of the row (puertoHogar, puertoApp, cookie, ventana, etiqueta-<servicio>)
//   node scripts/instalacion.mjs registrar --raiz <carpeta> --nombre <texto> --fila <n>
//   node scripts/instalacion.mjs puertos-app                          prints every row's app port (needs neither --raiz nor a readable list)
// An unlisted folder is row 1 (today's names) only while no folder owns row 1 in the list, and once the list is non-empty it may not
// nest with a listed folder; otherwise the lookup fails closed. Register the folder with its row instead of deleting the list.
import { resolve } from "node:path";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { instalacionDe, registrarInstalacion, rutaDeLaLista, filaNumero, FILAS_DE_HOGAR } from "./lib/instalaciones-hogar.mjs";

const BANDERAS = new Set(["raiz", "nombre", "fila"]);
const fallar = (m) => { console.error(m); process.exit(2); };
const [, , sub, ...resto] = process.argv;
const args = parseArgsCLI("instalacion", resto, new Set(), BANDERAS);
const posicionales = args._;
for (const k of BANDERAS) if (k in args && (args[k] === undefined || String(args[k]).startsWith("--"))) fallar(`--${k} necesita un valor`);
// The table needs no list: every row's app port, so a wrapper can find its own receiver when the list cannot be read.
if (sub === "puertos-app" && !posicionales.length) { for (const f of FILAS_DE_HOGAR) console.log(f.puertoApp); process.exit(0); }
if (!args.raiz) fallar("falta --raiz");
const raiz = resolve(args.raiz);
try {
  if (sub === "campo" && posicionales.length === 1 && args.nombre === undefined && args.fila === undefined) {
    const inst = instalacionDe(raiz);
    const [campo] = posicionales;
    const valor = campo.startsWith("etiqueta-") ? (Object.hasOwn(inst.etiquetas, campo.slice(9)) ? inst.etiquetas[campo.slice(9)] : undefined) : ["puertoHogar", "puertoApp", "cookie", "ventana", "fila"].includes(campo) ? inst[campo] : undefined;
    if (valor === undefined) fallar("campo desconocido");
    console.log(String(valor));
  } else if (sub === "registrar" && !posicionales.length && args.nombre && /^\d+$/.test(args.fila ?? "")) {
    if (!filaNumero(Number(args.fila))) fallar(`fila desconocida; las que hay: ${FILAS_DE_HOGAR.map((f) => f.fila).join(", ")}`);
    registrarInstalacion(rutaDeLaLista(), { carpeta: raiz, nombre: args.nombre, fila: Number(args.fila) });
    console.log("Instalación registrada.");
  } else fallar("uso: instalacion.mjs campo <nombre> --raiz <carpeta> | registrar --raiz <carpeta> --nombre <texto> --fila <n>");
} catch (e) { console.error(e.motivo ?? "fallo"); process.exit(1); }
