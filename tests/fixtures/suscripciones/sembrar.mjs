// sembrar — el hogar SINTÉTICO de «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`, PR 6):
// el hogar del tablero (variante `categorias`, con Netflix y otros cargos mensuales inventados) más
// lo que la pantalla necesita para mostrar cada sección:
//   · una suscripción que SUBE de precio (Atención si la conservaste antes del alza);
//   · una comisión del banco con cadencia mensual (Comisiones del banco);
//   · un cargo SIN NOMBRE LEGIBLE cada mes (Posible: va plegado, fuera de las sumas);
//   · un texto que PARECE comisión fuera de Comisiones (Posible del bloque de comisiones);
//   · decisiones guardadas: una cancelada que sigue cobrando, una conservada que subió, una
//     cancelada esperando su estado, una conservada en silencio y una HUÉRFANA;
//   · una etiqueta «para tus padres» (D4 = a: subtotal propio, suma a todo).
// Todo inventado, en un temporal: ni un byte de `data/`.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { sembrarHogar, HOY } from "../tablero-hogar/sembrar.mjs";
import { openLedger, insertTransacciones } from "../../../scripts/lib/ledger.mjs";

export { HOY };

/** Los cargos que se agregan a los estados `bbva` 2026-07/08/09 del hogar. */
const CARGOS = Object.freeze([
  ["2026-07", "2026-07-12", "SPOTIFY sint", -11900], ["2026-08", "2026-08-12", "SPOTIFY sint", -11900], ["2026-09", "2026-09-12", "SPOTIFY sint", -14900],
  ["2026-07", "2026-07-25", "COMISION MANEJO DE CUENTA sint", -3500], ["2026-08", "2026-08-25", "COMISION MANEJO DE CUENTA sint", -3500], ["2026-09", "2026-09-25", "COMISION MANEJO DE CUENTA sint", -3500],
  ["2026-07", "2026-07-20", "* 4412 9981", -9900], ["2026-08", "2026-08-20", "* 4412 9981", -9900], ["2026-09", "2026-09-20", "* 4412 9981", -9900],
  ["2026-09", "2026-09-14", "PENALIZACION sint", -25000],
  ["2026-08", "2026-08-03", "MANEJO DE CUENTA sint", -4500],
]);

const ANCLA_HUERFANA = "ab".repeat(16);

/**
 * Siembra el hogar en `dir` y devuelve las rutas de la app (con los dos stores en el temporal).
 * `decisiones: false` deja el store sin crear (la pantalla recién abierta).
 */
export async function sembrarSuscripciones(dir, { raiz, decisiones = true } = {}) {
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz, variante: "categorias" });
  const h = openLedger(db);
  let anclas;
  try {
    const estado = (periodo) => h.prepare("SELECT id FROM estado_cuenta WHERE institucion = 'bbva' AND periodo = ?").get(periodo).id;
    for (const periodo of ["2026-07", "2026-08", "2026-09"]) {
      const filas = CARGOS.filter((c) => c[0] === periodo).map(([, fecha, descripcion, monto_centavos]) => ({ fecha, descripcion, monto_centavos, moneda: "MXN" }));
      insertTransacciones(h, estado(periodo), filas, `${periodo.replace("-", "")}`.padEnd(64, "5"));
    }
    const hash = (fecha, like) => h.prepare("SELECT linea_hash FROM transaccion WHERE fecha LIKE ? AND descripcion LIKE ?").get(fecha, like).linea_hash;
    anclas = {
      amazonPrimera: hash("2026-07-18", "AMAZON%"),
      spotifyAgosto: hash("2026-08-12", "SPOTIFY%"),
      netflixUltima: hash("2026-09-09", "NETFLIX%"),
      barberiaUltima: hash("2026-09-%", "BARBERIA%"),
      petcoUltima: hash("2026-09-%", "PETCO%"),
    };
  } finally { h.close(); }
  const rutas = {
    db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"),
    taxonomia: join(raiz, "taxonomy.json"), etiquetas: join(dir, "etiquetas.json"), recurrentes: join(dir, "recurrentes.json"),
  };
  if (decisiones) {
    const d = [
      { ancla: anclas.amazonPrimera, decision: "cancelar", fecha: "2026-07-20" },
      { ancla: anclas.spotifyAgosto, decision: "conservar", fecha: "2026-08-15" },
      { ancla: anclas.netflixUltima, decision: "cancelar", fecha: "2026-09-10" },
      { ancla: anclas.barberiaUltima, decision: "conservar", fecha: "2026-09-20" },
      { ancla: ANCLA_HUERFANA, decision: "revisar", fecha: "2026-08-01" },
    ].sort((a, b) => a.ancla.localeCompare(b.ancla));
    writeFileSync(rutas.recurrentes, `${JSON.stringify({ version: 1, decisiones: d }, null, 2)}\n`, { mode: 0o600 });
    writeFileSync(rutas.etiquetas, `${JSON.stringify({ version: 1, marcas: [{ linea_hash: anclas.petcoUltima, beneficiario: "padres", fecha: HOY }] }, null, 2)}\n`, { mode: 0o600 });
  }
  return { rutas, anclas: { ...anclas, huerfana: ANCLA_HUERFANA } };
}
