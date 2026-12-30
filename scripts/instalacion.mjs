// The row of this installation, for the shell wrappers and for the person who adds a household to the Mac's list.
//   node scripts/instalacion.mjs campo <nombre> --raiz <carpeta>      prints one name of the row (puertoHogar, puertoApp, cookie, ventana, etiqueta-<servicio>)
//   node scripts/instalacion.mjs registrar --raiz <carpeta> --nombre <texto> --fila <n>
// An installation with no entry in the Mac's list is row 1 (today's names), so every wrapper stays as it was.
import { resolve } from "node:path";
import { instalacionDe, registrarInstalacion, rutaDeLaLista, filaNumero, FILAS_DE_HOGAR } from "./lib/instalaciones-hogar.mjs";

const BANDERAS = new Set(["raiz", "nombre", "fila"]);
const [, , sub, ...resto] = process.argv;
const fallar = (m) => { console.error(m); process.exit(2); };
const args = {}, posicionales = [];
for (let i = 0; i < resto.length; i++) {
  if (resto[i].startsWith("--")) {
    const k = resto[i].slice(2);
    if (!BANDERAS.has(k)) fallar(`bandera desconocida --${k}; las válidas son: ${[...BANDERAS].map((b) => `--${b}`).join(", ")}`);
    if (resto[i + 1] === undefined || resto[i + 1].startsWith("--")) fallar(`--${k} necesita un valor`);
    args[k] = resto[++i];
  } else posicionales.push(resto[i]);
}
if (!args.raiz) fallar("falta --raiz");
const raiz = resolve(args.raiz);
try {
  if (sub === "campo" && posicionales.length === 1 && args.nombre === undefined && args.fila === undefined) {
    const inst = instalacionDe(raiz);
    const [campo] = posicionales;
    const valor = campo.startsWith("etiqueta-") ? inst.etiquetas[campo.slice(9)] : ["puertoHogar", "puertoApp", "cookie", "ventana", "fila"].includes(campo) ? inst[campo] : undefined;
    if (valor === undefined) fallar("campo desconocido");
    console.log(String(valor));
  } else if (sub === "registrar" && !posicionales.length && args.nombre && /^\d+$/.test(args.fila ?? "")) {
    if (!filaNumero(Number(args.fila))) fallar(`fila desconocida; las que hay: ${FILAS_DE_HOGAR.map((f) => f.fila).join(", ")}`);
    registrarInstalacion(rutaDeLaLista(), { carpeta: raiz, nombre: args.nombre, fila: Number(args.fila) });
    console.log("Instalación registrada.");
  } else fallar("uso: instalacion.mjs campo <nombre> --raiz <carpeta> | registrar --raiz <carpeta> --nombre <texto> --fila <n>");
} catch (e) { console.error(e.motivo ?? "fallo"); process.exit(1); }
