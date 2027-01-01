// The reading behind «Ratos libres»: the groups of `/grupos` and, for each lone expense among them, its row of today's pending
// queue (`/cola?c=pendientes`), through the same acts (`grupos.ver`, `tarjetaDeGrupo`, `reclasificar.ver`), plus the household's
// own marks. It adds no store; a source that cannot be read gives no cards, never invented ones.
import { grupos, tarjetaDeGrupo } from "../../acciones/grupos.mjs";
import { reclasificar, filtrosDeCola } from "../../acciones/reclasificar.mjs";
import { indexar, storeVacio } from "../../etiquetas.mjs";

/** How many groups are weighed: the heaviest ones; a card needs a suggestion and each group asks the memory once. */
const GRUPOS_LEIDOS = 40;

/**
 * `{menu, gastos, grupos, total}` as `tarjetasDeClasificar` takes it, or null when the pending queue cannot be read. `total` is
 * how many merchants and lone expenses wait, each one card, before the lane's cap.
 */
export function leerRatos(insumos) {
  try {
    const est = grupos.ver(insumos);
    const conTarjeta = est.pendientes.filter((g) => g.lado === "cargo" && g.via === "cabeza");
    const leidos = conTarjeta.slice(0, GRUPOS_LEIDOS).map((g) => ({
      id: g.id, clave: g.clave, via: g.via, peso: g.peso,
      filas: g.filas.map((id) => est.filasPorId.get(id)?.linea_hash).filter(Boolean),
      sugerida: g.filas.length > 1 ? (tarjetaDeGrupo(est, g).sugerencia?.categoria ?? null) : null,
    }));
    // A lone expense's card is its queue row: heavier rows with no card (transfers, repeated amounts) must not push it off the
    // queue's first page, so the queue is read for exactly these rows.
    const solas = new Set(leidos.filter((g) => g.filas.length === 1).map((g) => g.filas[0]));
    const cola = reclasificar.ver(insumos, { ...filtrosDeCola("pendientes"), lineas: solas, limite: solas.size });
    if (!cola.ok) return null;
    const sin = insumos.tax.sin_categoria;
    const marcas = indexar(insumos.etiquetas ?? storeVacio());
    const gastos = new Map(cola.cola.map((f) => [f.linea_hash, {
      ...f, sugerencia: f.sugerencia && f.sugerencia.categoria !== sin ? f.sugerencia : null, etiqueta: marcas.get(f.linea_hash) ?? null,
    }]));
    return { menu: est.menu.cargo, gastos, grupos: leidos, total: conTarjeta.length };
  } catch { return null; }
}
