// Recibos HEREDADOS — la lista CERRADA de recibos cuyo `green` es prosa (recibo 0386).
//
// Estos recibos se escribieron con el `green` en prosa, sin un `comando => resultado` entre
// backticks. La regla no cambió (`extractGreenCommands` es la misma desde el recibo 0013): el
// formato se desvió y, como nadie corría `self-audit` en el CI, el rojo creció a ochenta sin
// que nadie lo viera. Reescribirles hoy un comando sería inventar evidencia que nadie corrió
// entonces, así que se HEREDAN: `self-audit` los cuenta aparte, como «heredados», jamás como
// válidos ni verificados, y no los re-ejecuta.
//
// La lista sólo puede ACHICARSE:
//   - un número de acá que ya parsea es ALARMA (`heredado-ya-parsea`): se quita de la lista;
//   - un número de acá sin archivo es ALARMA (`heredado-sin-recibo`);
//   - un recibo de acá con otro defecto (frontmatter, novedad) sigue INVALID: la herencia
//     cubre SÓLO `green-no-parseable`;
//   - `self-audit.test.mjs` niega agregar un número posterior a `ULTIMO_HEREDADO`.
// Un recibo nuevo cita un `comando => resultado` parseable o sale INVALID, como siempre.

export const ULTIMO_HEREDADO = "0370";

export const RECIBOS_HEREDADOS = Object.freeze([
  "0076", "0079", "0082", "0084", "0085", "0095", "0096", "0097", "0098", "0099",
  "0101", "0102", "0125", "0130", "0137", "0142", "0146", "0149", "0152", "0205",
  "0208", "0209", "0210", "0211", "0212", "0213", "0214", "0215", "0241", "0291",
  "0294", "0299", "0303", "0304", "0305", "0307", "0308", "0312", "0313", "0314",
  "0315", "0316", "0317", "0318", "0319", "0320", "0321", "0322", "0323", "0324",
  "0326", "0331", "0333", "0334", "0336", "0337", "0338", "0339", "0340", "0341",
  "0343", "0344", "0345", "0346", "0347", "0348", "0349", "0350", "0351", "0352",
  "0354", "0357", "0358", "0359", "0360", "0361", "0362", "0363", "0369", "0370",
]);
