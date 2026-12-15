// «Lo que corre solo» (Tu registro): the act of turning avisos, CFO and junta on and off. The plist, launchctl and
// every write live in `agentes-disco.mjs` (the same split as `hogar-disco.mjs`): an act in this folder never writes a file itself.
import { leer, describir, encender, apagar, visto } from "../agentes-disco.mjs";

export { DIAS_DE_AVISO, IDS_DE_AGENTES } from "../agentes-disco.mjs";
export const agentes = Object.freeze({ leer, describir, encender, apagar, visto });
