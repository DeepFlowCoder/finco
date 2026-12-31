// Frontera IMPURA del asesor: abre el ledger en sólo lectura, arma el modelo y lo cierra.
// Ninguna herramienta importa este archivo; reciben el objeto ya leído.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  abrirLedgerLectura, leerTarjetas, leerPrestamos, leerCuentas, leerGastosFijos,
  leerEventos, leerIngresos, leerPrestaciones, leerParticipantes, leerVerificaciones,
  leerTrayectoriaDeuda, leerBodaPagos, leerLedgerCategorizado, leerDeclaraciones,
  leerMetas, leerPerfil, leerRetiradas, leerSeguros, leerDocumentos,
} from "../ledger.mjs";
import { declaracionesVigentes } from "../declaraciones.mjs";
import { declararCobertura } from "../cobertura-declarada.mjs";
import { leerTareasDePuesta } from "../pendientes-datos-disco.mjs";
import { construirPresupuesto } from "../presupuesto-modelo.mjs";
import { indexar } from "../verificacion.mjs";
import { puentePorTransaccion } from "../puente-disco.mjs";
import { conPuenteEnElAsesor } from "../puente-modelo.mjs";

const TAXONOMY = fileURLToPath(new URL("../../../taxonomy.json", import.meta.url));
const tax = Object.freeze(JSON.parse(readFileSync(TAXONOMY, "utf8")));

export function leerModeloAsesor({ dbPath, hoy }) {
  const db = abrirLedgerLectura(dbPath);
  try {
    const tarjetas = leerTarjetas(db);
    const prestamos = leerPrestamos(db);
    const cuentas = leerCuentas(db);
    const gastosFijos = leerGastosFijos(db);
    const eventos = leerEventos(db);
    const ingresos = leerIngresos(db);
    const prestaciones = leerPrestaciones(db);
    const participantes = leerParticipantes(db);
    const verificaciones = leerVerificaciones(db);

    // Consume la capa categorizada YA persistida por el compositor autorizado. Re-componer sin
    // las reglas locales cambiaría el juicio; leerlas acá cargaría texto privado innecesario.
    // Este lector no devuelve descripciones: la frontera impura entrega fecha, monto y categoría.
    // A row linked to the parents' shared book counts the administrator's share, as every composed view does (FC-Entry 152).
    const filas = conPuenteEnElAsesor(leerLedgerCategorizado(db), puentePorTransaccion(db));
    const presupuesto = construirPresupuesto({
      filas, tax, hoy, ingresos, prestaciones, participantes, prestamos,
      gastosFijos, eventos, bodaPagos: leerBodaPagos(db),
      verificadoEn: indexar(verificaciones),
    });

    return {
      hoy, tax, tarjetas, prestamos, cuentas, gastosFijos, eventos, ingresos,
      prestaciones, participantes, verificaciones, filas, presupuesto,
      trayectoriaDeuda: leerTrayectoriaDeuda(db),
      // Lo que la entrevista (§asesor-A8) pregunta cuando falta: qué declaración rige HOY (el MISMO
      // juez que pagos), el perfil del hogar, las metas y las deudas retiradas.
      declaraciones: declaracionesVigentes(leerDeclaraciones(db), { hoy }),
      perfil: leerPerfil(db),
      metas: leerMetas(db),
      retiradas: ["tarjeta", "prestamo"].flatMap((entidad) => leerRetiradas(db, entidad).map((r) => ({ entidad, ...r }))),
      // §documentos-6 (PR 6): los seguros y el REGISTRO de documentos (la tabla, jamás el árbol de
      // `data/documentos/`). Del registro sólo lo que juzga cobertura y «sin leer»: el nombre del
      // archivo puede llevar un folio y no entra al modelo del asesor.
      seguros: leerSeguros(db),
      documentos: leerDocumentos(db).map((d) => ({
        id: d.id, tipo: d.tipo, sujeto_entidad: d.sujeto_entidad, sujeto_etiqueta: d.sujeto_etiqueta,
        origen_sha256: d.origen_sha256,
      })),
      // Sin leer `data/estados_cuenta/` no se afirma cobertura documental. Ciego != vacío.
      cobertura: { nivel: "ciego", exigibles: null, cargados: null },
    };
  } finally {
    db.close();
  }
}

/**
 * The statement cards' reading for `tus-tarjetas`: the setup tasks «Tus tarjetas» draws its statement cards from
 * (`leerTareasDePuesta`, the coverage judge over the household's `data/estados_cuenta/`, read-only) and the coverage declaration
 * of that same map. Only the transmitter's process holds it; the tool turns it into counts. Without a household root (a client
 * that does not name it, such as Claude Desktop) or with tasks that could not be read, it is `null`, and the tool says `ciego`.
 */
export function leerEstadosDelHogar({ raiz = null, dbPath, hoy }) {
  if (!raiz) return null;
  const { mapa, tareas } = leerTareasDePuesta({ db: dbPath }, { raiz, hoy });
  if (!mapa || !tareas) return null;
  const d = declararCobertura(mapa);
  return { tareas, cobertura: { nivel: d.nivel, exigibles: d.exigibles, cargados: d.cargados } };
}
