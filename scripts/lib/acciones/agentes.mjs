// «Lo que corre solo» (Tu registro): the act of turning avisos, CFO and junta on and off. The plist, launchctl and
// every write live in `agentes-disco.mjs` (the same split as `hogar-disco.mjs`): an act in this folder never writes a file itself.
import { leer, preguntar, encender, apagar } from "../agentes-disco.mjs";
import { guardarConfirmacion, leerConfirmacion } from "../asesor/condiciones-disco.mjs";

export { DIAS_DE_AVISO, IDS_DE_AGENTES } from "../agentes-disco.mjs";
export const agentes = Object.freeze({ leer, preguntar, encender, apagar });
/** What the person confirmed about the account setting before the junta sends totals: read, and saved once with the day. */
export const condiciones = Object.freeze({ leer: leerConfirmacion, guardar: guardarConfirmacion });
