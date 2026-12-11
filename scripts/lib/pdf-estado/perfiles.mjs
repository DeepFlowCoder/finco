// pdf-estado/perfiles — el registro PERFILES (claves y orden contractuales).

import { GENERICO } from "./generico.mjs";
import { AMEX } from "./amex.mjs";
import { BBVA } from "./bbva.mjs";
import { SANTANDER_DEBITO } from "./santander-debito.mjs";
import { HSBC } from "./hsbc.mjs";
import { SANTANDER_CREDITO } from "./santander-credito.mjs";

export const PERFILES = {
  generico: GENERICO,
  amex: AMEX,
  bbva: BBVA,
  "santander-débito": SANTANDER_DEBITO,
  hsbc: HSBC,
  "santander-crédito": SANTANDER_CREDITO,
};

export function perfilesDisponibles() {
  return Object.keys(PERFILES);
}
