// Recibos HEREDADOS — las listas CERRADAS de recibos sin un `green` parseable (recibos 0386 y 0482).
//
// La primera: recibos con el `green` en prosa, sin un `comando => resultado` entre backticks. La
// regla no había cambiado desde el recibo 0013: el formato se desvió y, como nadie corría
// `self-audit` en el CI, el rojo creció a ochenta sin que nadie lo viera. Reescribirles hoy un
// comando sería inventar evidencia que nadie corrió entonces, así que se HEREDAN: `self-audit` los
// cuenta aparte, como «heredados», jamás como válidos ni verificados, y no los re-ejecuta.
//
// The list can only SHRINK:
//   - a listed number whose green already parses is an ALARMA in self-audit: take it off the list;
//   - a listed number with no receipt file is an ALARMA;
//   - a listed receipt with another defect (frontmatter, `novedad`) stays INVALID: inheriting covers
//     ONLY `green-no-parseable`;
//   - `recibos-heredados.test.mjs` refuses a number that the list's closed copy does not hold.
// self-audit applies the lists, and raises those two alarms, only where `receipts/` holds the old
// history; a copy with `receipts/registro/INICIO` judges its own receipts without them.
// A new receipt cites a parseable `command => result` INSIDE one pair of backticks, or it comes out
// INVALID.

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

// La SEGUNDA lista cerrada (recibo 0482): recibos que citan «`comando` => resultado», con la flecha
// FUERA de los backticks. Hasta el 0481 el parser casaba el tramo entre dos spans y los contaba
// válidos con un comando basura que no re-ejecutaba nada; con la flecha dentro del span salen
// `green-no-parseable`. No se reescriben: tocarlos los metería en las notas de la próxima versión
// como si fueran nuevos. Mismas reglas que la primera lista, con su propio tope.
export const RECIBOS_FLECHA_FUERA = Object.freeze([
  "0086", "0087", "0088", "0089", "0090", "0091", "0092", "0113", "0116", "0117",
  "0119", "0120", "0121", "0122", "0123", "0129", "0131", "0132", "0133", "0166",
  "0167", "0168", "0169", "0170", "0171", "0172", "0173", "0174", "0175", "0176",
  "0177", "0178", "0179", "0180", "0181", "0182", "0183", "0184", "0185", "0186",
  "0187", "0188", "0191", "0206", "0293", "0355", "0388", "0394", "0397", "0398",
  "0423", "0424", "0425", "0427", "0431", "0435", "0436", "0437", "0438", "0439",
  "0440", "0452", "0454", "0456", "0459", "0460", "0462", "0463", "0465", "0469",
  "0477", "0479", "0481",
]);

/** Las dos listas juntas: lo que `aplicarHerencia` recibe. */
export const TODOS_LOS_HEREDADOS = Object.freeze([...RECIBOS_HEREDADOS, ...RECIBOS_FLECHA_FUERA].sort());
