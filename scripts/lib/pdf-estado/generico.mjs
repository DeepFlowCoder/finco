// pdf-estado/generico — perfil de respaldo: un documento sin banco conocido.

import { esMovimientoGenerico } from "./fechas.mjs";
export const GENERICO = {
    id: "generico",
    signo: -1,
    minTokens: 3,
    corte: null, // día de corte del emisor; null ⇒ se pide por --corte o se cae a la regla cronológica
    etiquetasTotales: null,
    convencionSaldo: "deuda",
    esMovimiento(tokens) { return esMovimientoGenerico(tokens, this.minTokens); },
};
