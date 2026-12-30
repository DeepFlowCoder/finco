// app-local/pdf-recibido — what «Tus tarjetas» says about a PDF it just received. PURE.
//
// The account and the month are the plan's own (`planDeLote`: the folder `ordenar-estados` chose and the month in the name),
// never read from the document here. Whether the statement balances is NOT decided here either: the ingestion judges it when
// the CFO's pass loads the PDF, so the card says what will happen in both cases and claims neither.
import { nombreDeCarpeta } from "../nombres-del-hogar.mjs";
import { mesCorto } from "../fecha-palabras.mjs";

const ESPERA_EN_LA_MAC = "Espera en tu Mac";
const PORQUE_ESPERA = Object.freeze({
  "requiere-ocr": "es una imagen y se lee en la Mac",
  "mes-ocupado": "esa cuenta ya tiene un estado de ese mes",
  "mes-repetido": "otro PDF de este envío es de la misma cuenta y mes",
  "sin-mes": "el nombre no dice el mes",
  "sin-cuenta": "no se reconoce la cuenta",
  "otra-cuenta": "es de otra cuenta",
});

/** `recibida`: `{nombre, ok, glosa, nota}` from the reception; `doc`: its entry of the batch plan, or undefined. */
export function fichaDeRecibido(recibida, doc) {
  const archivo = recibida.nombre;
  if (!recibida.ok) return { archivo, ok: false, cuenta: null, mes: null, nota: null, linea: `No se guardó: ${recibida.glosa ?? "no se pudo copiar"}.` };
  const cuenta = doc?.destino ? nombreDeCarpeta(doc.destino) : null;
  const mes = doc?.periodo ? mesCorto(doc.periodo) : null;
  const entra = doc?.estado === "se-intentara";
  const linea = entra ? "Entra en la próxima pasada del CFO si cuadra exacto; si no, espera en tu Mac."
    : `${ESPERA_EN_LA_MAC}${PORQUE_ESPERA[doc?.estado] ? `: ${PORQUE_ESPERA[doc.estado]}` : ""}.`;
  return { archivo, ok: true, cuenta, mes, nota: recibida.nota ?? null, linea };
}
