// pendientes — núcleo puro de la "caja de Pandora" (SPEC-finanzas§pendientes-financieros).
//
// Lista de tareas financieras con fechas + surfacing por deadline. **NO usa el
// ledger** (dep de núcleo = §1): es una lista con fechas, no transacciones. El
// sistema **señala; el titular decide** — cero acciones automáticas. Funciones puras →
// node-testables; `hoy` se inyecta (determinismo).
//
// PRIVACIDAD: los pendientes REALES (títulos, fechas) viven en un store gitignored
// bajo `data/` — nunca trackeados. Fixtures y tests usan títulos SINTÉTICOS. El
// surfacing imprime títulos a la terminal del titular (ése es el producto), pero
// ningún título real entra a un archivo trackeado, recibo ni test.

const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PERIODICIDADES = new Set(["unica", "mensual", "bimestral", "trimestral", "semestral", "anual"]);
const ESTADOS = new Set(["abierto", "hecho", "pospuesto"]);
const UMBRAL_URGENTE = 14; // días

/**
 * Valida un pendiente. Requerido: `titulo` (no vacío). Opcional: `deadline`
 * (YYYY-MM-DD), `periodicidad`, `nota`. `estado` default 'abierto'. Leak-safe:
 * los errores son CATEGORÍAS, nunca el valor.
 * @returns {{ok:boolean, errores:string[]}}
 */
export function validatePendiente(p) {
  const errores = [];
  if (!p || typeof p.titulo !== "string" || p.titulo.trim() === "") errores.push("titulo-ausente");
  if (p && p.deadline != null && p.deadline !== "" && !RE_FECHA.test(p.deadline)) errores.push("deadline-invalido");
  if (p && p.periodicidad != null && p.periodicidad !== "" && !PERIODICIDADES.has(p.periodicidad)) errores.push("periodicidad-invalida");
  const estado = p && p.estado != null && p.estado !== "" ? p.estado : "abierto";
  if (!ESTADOS.has(estado)) errores.push("estado-invalido");
  return { ok: errores.length === 0, errores };
}

/** Agrega un pendiente a la lista (inmutable). Lanza si no valida. `id` = max+1. */
export function addPendiente(lista, p) {
  const v = validatePendiente(p);
  if (!v.ok) throw new Error(`pendiente-invalido: [${v.errores.join(",")}]`);
  const id = lista.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
  const nuevo = {
    id,
    titulo: p.titulo.trim(),
    deadline: p.deadline && p.deadline !== "" ? p.deadline : null,
    periodicidad: p.periodicidad && p.periodicidad !== "" ? p.periodicidad : "unica",
    estado: p.estado && p.estado !== "" ? p.estado : "abierto",
    nota: p.nota && p.nota !== "" ? p.nota : null,
  };
  return [...lista, nuevo];
}

/** Días entre `deadline` y `hoy` (ambos YYYY-MM-DD). Negativo = vencido. */
export function diasRestantes(deadline, hoy) {
  const d = Date.parse(`${deadline}T00:00:00Z`);
  const h = Date.parse(`${hoy}T00:00:00Z`);
  return Math.round((d - h) / 86400000);
}

/** Clasifica un pendiente por urgencia relativa a `hoy`. */
export function clasificar(p, hoy) {
  if (p.deadline == null || p.deadline === "") return { grupo: "sin-fecha", dias: null };
  const dias = diasRestantes(p.deadline, hoy);
  if (dias < 0) return { grupo: "vencido", dias };
  if (dias <= UMBRAL_URGENTE) return { grupo: "urgente", dias };
  return { grupo: "proximo", dias };
}

const ORDEN = { vencido: 0, urgente: 1, proximo: 2, "sin-fecha": 3 };

/**
 * Ordena/clasifica la lista para surfacing. Excluye 'hecho' salvo `incluirHechos`.
 * Orden: vencidos (más vencido primero) → urgentes (más próximo primero) →
 * próximos → sin-fecha. Puro y determinista dado `hoy`.
 * @returns {Array<{p:object, grupo:string, dias:number|null}>}
 */
export function surfacePendientes(lista, hoy, { incluirHechos = false } = {}) {
  const activos = lista.filter((p) => incluirHechos || (p.estado ?? "abierto") !== "hecho");
  const conClas = activos.map((p) => ({ p, ...clasificar(p, hoy) }));
  conClas.sort((a, b) => {
    if (ORDEN[a.grupo] !== ORDEN[b.grupo]) return ORDEN[a.grupo] - ORDEN[b.grupo];
    if (a.dias == null && b.dias == null) return 0;
    if (a.dias == null) return 1;
    if (b.dias == null) return -1;
    return a.dias - b.dias;
  });
  return conClas;
}
