// volumen-falso — the chip helper and `diskutil`/`hdiutil` as far as the volume's tests need them, recording every call.
// The real ones are measured on a Mac (ops/dev/volumen-aceptacion.mjs, scripts/lib/volumen-mac.test.mjs).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

/** The chip, as far as the volume's tests need it: it keeps a secret behind a blob file, and refuses the way the real helper names its refusals. */
export function chipFalso() {
  const llamadas = [], wrapped = new Map();
  const ejecutar = (bin, args, { entrada }) => {
    llamadas.push({ args, entrada: entrada?.toString() });
    const [orden, blob, envuelto] = args;
    if (orden === "crear") { writeFileSync(blob, "BLOB", { mode: 0o600 }); return { estado: 0, salida: Buffer.alloc(0), errores: "" }; }
    if (orden === "envolver") { const handle = `wrapped-${wrapped.size}`; wrapped.set(handle, Buffer.from(entrada)); writeFileSync(envuelto, handle, { mode: 0o600 }); return { estado: 0, salida: Buffer.alloc(0), errores: "" }; }
    const falla = (error) => ({ estado: 10, salida: Buffer.alloc(0), errores: JSON.stringify({ ok: false, error }) + "\n" });
    if (args.includes("--sin-interaccion")) return falla("interaccion-no-permitida");
    if (readFileSync(blob, "utf8") === "INVALIDA") return falla("llave-no-abre");
    return { estado: 0, salida: Buffer.from(wrapped.get(readFileSync(envuelto, "utf8"))), errores: "" };
  };
  return { llamadas, opcionesLlave: { bin: "llave-falsa", ejecutar } };
}

/** `diskutil` and `hdiutil`, as far as the volume's tests need them: it remembers the passphrase an image was made with and which mount points are attached. */
export function diskutilFalso() {
  const llamadas = [], montados = new Set();
  let clave = null;
  const ejecutar = (programa, args, { entrada } = {}) => {
    llamadas.push({ programa, args, entrada: entrada?.toString() });
    if (args.includes("create")) { clave = entrada.toString(); mkdirSync(args.at(-1)); return { estado: 0, salida: "", errores: "" }; }
    if (args.includes("attach")) {
      if (entrada.toString() !== clave) return { estado: 0, salida: "", errores: "Error: Incorrect passphrase" };
      montados.add(args[args.indexOf("-mountpoint") + 1]);
      return { estado: 0, salida: "<plist/>", errores: "" };
    }
    if (args[0] === "eject") { montados.delete(args[1]); return { estado: 0, salida: "", errores: "" }; }
    return { estado: 1, salida: "", errores: "orden desconocida" };
  };
  return { llamadas, montados, ejecutar, montado: (raiz, punto) => montados.has(punto), identidad: (raiz, punto) => (montados.has(punto) ? "propia" : "ninguna") };
}
