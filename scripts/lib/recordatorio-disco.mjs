import { readFileSync } from "node:fs";
import { recordatorioDeGastos } from "./recordatorio-gastos.mjs";

// The reminder list comes from `taxonomy.json`, the categories built against real spending, not from a
// catalog written here. If the file cannot be read the list goes EMPTY and SAYS so: falling back to a
// generic list of common expenses would invent a life. The file is tracked and holds no amount, so
// reading it does not move the privacy boundary.
export function leerRecordatorioDeDisco(ruta) {
  try {
    const r = recordatorioDeGastos(JSON.parse(readFileSync(ruta, "utf8")));
    if (!r.items.length) console.log(`  ⚠ el recordatorio va VACÍO: ${ruta} no declaró ninguna categoría sugerible.`);
    return r.items;
  } catch {
    console.log(`  ⚠ el recordatorio va VACÍO: no se pudo leer ${ruta}. El formulario funciona igual, pero sin la lista contra el olvido.`);
    return [];
  }
}
