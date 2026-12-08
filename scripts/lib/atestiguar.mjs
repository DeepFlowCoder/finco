// atestiguar — declarar de dónde salió un valor que YA es correcto, sin volver a teclearlo.
//
// POR QUÉ EXISTE. El plan del verificador partía los huecos en "señalar un documento" y
// "teclear el valor", y `ops/verificar.sh` EXIGÍA un valor: sin él, "sin valor no hay nada
// que escribir" y exit 2. Pero el 2026-09-06 los ocho huecos de esa segunda mitad YA tenían
// su número — los tres gastos fijos su monto, los cuatro eventos su deadline, el préstamo su
// tasa. Lo único que les faltaba era la PROCEDENCIA. Con el carril de entonces, atestiguar un
// número correcto obligaba a RE-TECLEARLO, y reteclear un valor bueno es una oportunidad de
// dedazo que cambia en silencio un dato que ya estaba bien, justo mientras se hace el gesto de
// darle más confianza: el acto de verificar podía corromper lo verificado.
//
// LAS DOS REGLAS QUE ESTE MÓDULO SOSTIENE:
//
//  1. CONFIRMAR NO ES TECLEAR — pero pesa lo mismo. Si el capitán confirma en pantalla un
//     valor que ya está guardado, eso es declararlo: la FUENTE sigue siendo obligatoria y
//     sigue sin default. Atestiguar no es un atajo para saltarse la procedencia; es un atajo
//     para no tocar el valor. Por eso acá no hay ninguna fuente por defecto, y `planAtestiguar`
//     RECHAZA nombrado cuando no se eligió una.
//
//  2. UN VALOR MOSTRADO ES UN VALOR IMPRESO. `ops/verificar.sh` presumía que "los valores los
//     tecleás vos y no vuelven por ningún lado". Mostrarle al capitán su propio monto en SU
//     terminal es correcto —es suyo, y nadie más lo ve—, pero ese texto tiene UNA sola salida
//     legal: la pantalla. Ni el log, ni el historial, ni un mensaje de estado. Por eso
//     `textoDeValor` es lo único de este módulo que devuelve un valor, está marcado, y el CLI
//     que lo usa (`verificar mostrar-valor`) lo escribe abriendo `/dev/tty` directo — nunca por
//     stdout/stderr, que son justo lo que un `> archivo` o un `| tee` capturan.
//
// PURO: sin `fs`, sin ledger, sin reloj. El CLI le pasa hechos y escribe lo que devuelva.

import { CAMPOS, FUENTES, FUENTES_QUE_VERIFICAN, columnaDeCampo, motivoSinValor, GLOSA_DE_SIN_VALOR } from "./verificacion.mjs";

/**
 * ¿El valor de este campo está guardado en centavos? Se decide por el NOMBRE DE LA COLUMNA,
 * no por una lista aparte: `_centavos` es la convención del esquema y un campo nuevo la hereda
 * solo. Una lista a mano se olvidaría de uno y ese se le mostraría al capitán multiplicado por
 * cien — el número que confirmaría no sería el que está guardado.
 */
export function esCentavos(entidad, campo) {
  return String(columnaDeCampo(entidad, campo)).endsWith("_centavos");
}

/**
 * El texto del valor guardado, para la PANTALLA del capitán y nada más.
 *
 * ÚNICA función del repo que convierte un valor del modelo en algo legible fuera de una
 * salida de negocio. Devuelve `{ok:false, motivo}` cuando no hay nada que mostrar, con las
 * mismas categorías que `motivoSinValor`: un campo vacío no se muestra ni se atestigua.
 *
 * Los no-centavos (tasa, corte, pago, plazo, deadline, días) salen TAL CUAL están guardados,
 * sin unidad agregada. Pintarle un `%` a una tasa que quizá se guardó como fracción sería
 * decirle al capitán que confirme una lectura nuestra en vez de su dato.
 */
export function textoDeValor(entidad, campo, fila) {
  const motivo = motivoSinValor(entidad, campo, fila);
  if (motivo) return { ok: false, motivo };
  const bruto = fila?.[columnaDeCampo(entidad, campo)];
  if (!esCentavos(entidad, campo)) return { ok: true, texto: String(bruto) };
  const n = Number(bruto);
  // Un centavo que no es entero no es un centavo: mostrarlo redondeado escondería la rotura
  // detrás de un número que se ve bien, y el capitán confirmaría un dato corrupto.
  if (!Number.isInteger(n)) return { ok: false, motivo: "centavos-no-entero" };
  const signo = n < 0 ? "-" : "";
  return { ok: true, texto: `${signo}$${(Math.abs(n) / 100).toFixed(2)}` };
}

/**
 * Los motivos por los que NO se puede atestiguar, con el arreglo de cada uno.
 *
 * Los dos de `motivoSinValor` COMPONEN su significado desde `GLOSA_DE_SIN_VALOR`
 * (`verificacion.mjs`) en vez de escribirlo: lo que es propio de ESTA tabla es el arreglo
 * —el comando— y no la explicación, que la dicen también la pantalla y el renglón del plan.
 */
export const ARREGLO_SIN_ATESTIGUAR = {
  "campo-vacio": `${GLOSA_DE_SIN_VALOR["campo-vacio"]}: no hay nada que atestiguar. Tecléalo con \`sh ops/verificar.sh <n> <valor>\`.`,
  "limite-en-cero": `${GLOSA_DE_SIN_VALOR["limite-en-cero"]}. Tecléalo con \`sh ops/verificar.sh <n> <valor>\`.`,
  "centavos-no-entero": "el valor guardado no es un entero de centavos: está roto. Arregla el dato antes de sellarlo.",
  "campo-invalido": "esa entidad o ese campo no están en el modelo verificable.",
  "entidad-inexistente": "no hay una fila con esa etiqueta en el modelo: sellarla dejaría una marca colgando de nada.",
  "fuente-ausente": "atestiguar no salta la procedencia: elige de dónde salió el valor. No hay default.",
  "fuente-invalida": "esa fuente no está en el vocabulario del sistema.",
  "confirmacion-ausente": "confirmar es declarar: si el valor no es correcto tal como está, no se sella.",
};

/**
 * La decisión entera de atestiguar, como función pura. El CLI le pasa hechos (la fila, la
 * fuente elegida, si el capitán confirmó) y escribe SÓLO lo que esto devuelva.
 *
 * Fail-closed en los tres bordes que importan, y ninguno tiene default:
 *   - sin valor guardado ⇒ no hay nada que atestiguar (ver `motivoSinValor`);
 *   - sin fuente ⇒ RECHAZO. Confirmar en pantalla pesa lo mismo que teclear, así que exige la
 *     misma procedencia. Un default acá sería el sello que miente, igual que en el plan;
 *   - sin confirmación explícita ⇒ RECHAZO. El default es NO.
 *
 * `verifica` viaja en la salida para que el CLI diga la verdad sobre la marca que acaba de
 * nacer: `declarado` se REGISTRA y NO verifica, y anunciarla como verificada sería el mismo
 * lavado de procedencia con otra cara.
 *
 * LEAK-SAFE: la salida son categorías, etiquetas y la fuente. El valor NO viaja acá.
 */
export function planAtestiguar({ entidad, etiqueta, campo, fila, fuente, confirmado, fecha } = {}) {
  if (!CAMPOS[entidad]?.[campo]) return { ok: false, motivo: "campo-invalido" };
  if (typeof etiqueta !== "string" || etiqueta.trim() === "") return { ok: false, motivo: "etiqueta-ausente" };
  const sinValor = motivoSinValor(entidad, campo, fila);
  if (sinValor) return { ok: false, motivo: sinValor };
  if (fuente == null || String(fuente).trim() === "") return { ok: false, motivo: "fuente-ausente" };
  if (!FUENTES.has(fuente)) return { ok: false, motivo: "fuente-invalida" };
  if (confirmado !== true) return { ok: false, motivo: "confirmacion-ausente" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ""))) return { ok: false, motivo: "fecha-invalida" };
  return {
    ok: true,
    verifica: FUENTES_QUE_VERIFICAN.has(fuente),
    marca: { entidad, etiqueta, campo, fuente, verificado_en: fecha },
  };
}
