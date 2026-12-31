// recordatorio-gastos — la lista que impide OLVIDAR un gasto fijo, derivada de la taxonomía
// REAL del capitán (SPEC-PL§N1, enmienda 2026-09-06). PURA: recibe la taxonomía ya leída, no
// toca `fs`.
//
// EL ENCARGO, TEXTUAL: *"ayúdame a que no se me olvide"*. Un formulario en blanco no ayuda a
// recordar. Una lista de lo que suele haber, sí — pero SÓLO si la lista es suya.
//
// DE DÓNDE SALE, Y POR QUÉ NO DE UNA LISTA GENÉRICA. `taxonomy.json` tiene 31 categorías (v4)
// construidas contra su gasto REAL, con las reglas que las detectan en sus estados de cuenta.
// Escribir acá "gimnasio, Netflix, seguro del coche" sería inventarle una vida: la lista honesta
// es la que sale de lo que él ya midió. Por eso este módulo NO tiene un catálogo propio — tiene
// un JUICIO por categoría suya, y un cruce que se pone rojo si aparece una categoría sin juicio.
//
// QUÉ CALIFICA. Un gasto fijo es un compromiso MENSUAL y RECURRENTE POR CONTRATO. Eso no se
// puede leer de `taxonomy.json`: el archivo dice cómo DETECTAR un movimiento, no si ese gasto
// se repite por contrato. Así que el juicio se DECLARA, categoría por categoría y con motivo,
// igual que `EXCLUIDOS` en el formulario. `cruceDeTaxonomia` afirma sugeridas ∪ fuera == todas:
// una categoría nueva sin entrada acá pone el test en rojo en vez de desaparecer de la lista.
//
// SUGERIR NO ES PREGUNTAR POR TODO. La lista se IMPRIME (ocho renglones y un hueco), no se
// dibuja como 31 casillas: un formulario con 25 casillas cansa y se abandona, y entonces no
// recuerda nada. Los bloques que se llenan siguen siendo pocos y de texto libre.
//
// LEAK-SAFE: de acá salen ids de categoría y textos fijos. Ni un peso, ni una descripción de
// movimiento suya.

/**
 * LO QUE SÍ SE SUGIERE: categorías de SU taxonomía que además son compromisos recurrentes.
 * `texto` es el recordatorio en su lengua; `id` es la categoría de la que sale, para que
 * cualquiera pueda ir a ver de dónde vino.
 *
 * El orden es el de la taxonomía (`recordatorioDeGastos` lo respeta), no el de este objeto:
 * el orden de `taxonomy.json` es SEMÁNTICO (primer match gana) y re-ordenar acá crearía una
 * segunda opinión sobre el mismo archivo.
 */
export const SUGERIDAS = {
  "gasto.suscripciones": "suscripciones que se cobran solas",
  "gasto.salud":         "gimnasio o mensualidad médica",
  "gasto.telecom":       "teléfono, internet, cable",
  "gasto.vivienda":      "renta o hipoteca, mantenimiento o condominio",
  "gasto.manutencion":   "manutención de dependientes",
  "gasto.servicios":     "luz, agua, gas",
  "gasto.educacion":     "colegiaturas y cursos",
  "gasto.seguros":       "seguros (auto, gastos médicos, vida)",
};

/**
 * LO QUE NO SE SUGIERE, CON MOTIVO. Sin esta tabla, "no está en la lista" y "todavía no lo
 * pensé" serían indistinguibles, y el cruce no podría afirmar nada.
 *
 * Tres motivos, y ninguno es "se me olvidó":
 *   · VARIABLE — se gasta cada mes pero no por un monto pactado. Un gasto fijo con monto
 *     inventado es peor que ninguno: entra al piso de todos los meses del calendario.
 *   · YA MODELADO — la entidad que lo representa ya existe, y registrarlo otra vez como gasto
 *     fijo lo contaría DOS VECES en el mismo total.
 *   · NO ES UN GASTO DEL HOGAR — es del lado del ingreso, o un asiento contable.
 */
export const FUERA_DEL_RECORDATORIO = {
  "mecanica.msi-diferimiento": "no es dinero que entre ni salga: es el asiento que difiere una compra a meses.",
  "gasto.msi-parcialidad":     "ya modelado: las parcialidades a meses las lee `msi` del estado de cuenta. Registrarlas también como gasto fijo las contaría dos veces.",
  "mecanica.pago-msi":         "no es un gasto: es la cuota de una compra a meses que ya se contó entera.",
  "mecanica.traspaso-propio":  "no es un gasto: el dinero se mueve entre cuentas suyas. Un ahorro mensual pactado se declara con su `cuenta_destino` (clase transferencia-interna).",
  "mecanica.pago-familiar":    "no es un gasto: es un hermano que te paga lo que te debe en el libro de tus padres.",
  "mecanica.pago-deuda":       "ya modelado: el pago de la tarjeta sale de la entidad `tarjeta`, con su saldo y su corte; el del préstamo, de `prestamo`.",
  "gasto.combustible":         "variable: cambia con lo que se maneje el mes.",
  "gasto.restaurantes":        "variable.",
  "gasto.entretenimiento":     "variable.",
  "gasto.despensa":            "variable: es el gasto de vida por excelencia, no un monto pactado.",
  "gasto.transporte":          "variable.",
  "gasto.viajes":              "variable, y por evento: un viaje con fecha es un `evento`, no una mensualidad.",
  "gasto.hogar":               "variable: muebles y ferretería se compran cuando se rompen, no cada mes.",
  "gasto.compras":             "variable.",
  "gasto.mascotas":            "variable.",
  "gasto.cuidado-personal":    "variable.",
  "gasto.impuestos":           "no es MENSUAL: predial y tenencia son anuales. Un compromiso con fecha se declara como `evento`, que es lo que sostiene su horizonte.",
  "gasto.comisiones":          "no se pacta: son cargos del banco, y aparecen solos en el estado.",
  "gasto.efectivo":            "un retiro de cajero no es un gasto fijo: es dinero que cambia de forma, y lo que se hace con él se gasta en otra categoría.",
  "gasto.boda":                "no es mensual: la boda es un proyecto con fecha y tiene su propio control (`ops/actualizar-boda.sh`). Declararla como gasto fijo la contaría con la tabla de la boda.",
  "ingreso.nomina":            "es del lado del INGRESO: entra por `set-ingreso` (SPEC-PL§E1).",
  "ingreso.reembolso":         "es del lado del INGRESO.",
  "ingreso.transferencia":     "es del lado del INGRESO.",
  "ingreso.rendimientos":      "es del lado del INGRESO.",
  "ingreso.extraordinario":    "es del lado del INGRESO, y por definición no se repite.",
};

/**
 * LOS HUECOS DE LA TAXONOMÍA, MEDIDOS.
 *
 * Los dos ejemplos que dio el capitán —un plan personal de retiro y la manutención de sus
 * dependientes— eran justo lo que su taxonomía NO tenía. La v4 (recibo 0236) cerró el segundo
 * (`gasto.manutencion`); el primero sigue acá por diseño (ver la entrada). No es una impresión: está medido
 * contra `categorizar()` y el resultado está anotado en `evidencia`. Aparecen igual en el
 * recordatorio —él los nombró, y esa es la lista que le importa— pero DICIENDO que no salen
 * de la taxonomía, porque una sugerencia sin procedencia se vuelve indistinguible de un
 * catálogo genérico inventado, que es exactamente lo que este módulo no puede ser.
 *
 * Arreglar la taxonomía queda FUERA de alcance a propósito: sus reglas se calibran contra
 * documentos reales (SPEC-finanzas§categorización), no de memoria, y tocarlas desde acá sería
 * cambiar cómo se leen sus estados de cuenta para arreglar un formulario.
 */
export const HUECOS_DE_TAXONOMIA = [
  {
    texto: "ahorro o plan de retiro (PPR, aportaciones voluntarias)",
    // ENMENDADO por el guard de ambigüedad (`ambiguedad-categoria.mjs`): la mitad grave del
    // hueco se cerró. La regla `retiro` YA NO se queda con la frase — el match se frena y el
    // movimiento queda pendiente, con motivo, en vez de entrar como efectivo gastado.
    // ENMENDADO OTRA VEZ por la taxonomía v4 (recibo 0236, D4): NO se creó `gasto.ahorro-retiro`
    // A PROPÓSITO — el ahorro no es gasto, es `mecanica.traspaso-propio` con el destino que
    // `gasto_fijo.clase_flujo` declara. Lo que dice `inversion` ya cae ahí; lo que sólo dice
    // `ahorro` o `retiro` sigue sin regla, y declararlo es del capitán. Por eso sigue en la lista.
    porque: "la taxonomía no tiene categoría de ahorro/retiro y no la va a tener: el ahorro es un TRASPASO a una cuenta suya, no un gasto. Un cargo que diga «plan personal de retiro» queda PENDIENTE (el guard de ambigüedad lo frena); el compromiso se declara como gasto fijo de clase transferencia-interna.",
    evidencia: 'categorizar("APORTACION PLAN PERSONAL DE RETIRO") → sin-categoria [ambiguo:gasto.efectivo/retiro]',
  },
  // «manutención de dependientes» SALIÓ de esta lista con la taxonomía v4 (recibo 0236): ahora
  // es `gasto.manutencion` y se sugiere desde la taxonomía, como cualquier otra categoría suya.
];

/**
 * El recordatorio, listo para imprimir: primero lo que sale de SU taxonomía (en el orden del
 * archivo), después los dos huecos que él nombró.
 *
 * @param taxonomia el objeto ya parseado de `taxonomy.json`. Si viene vacío o ilegible, la
 *   parte derivada va VACÍA — no se cae a un catálogo de emergencia, porque un catálogo de
 *   emergencia es precisamente la lista genérica que este módulo existe para no tener.
 * @returns {{items:Array<{texto,origen,id}>, derivadas:number, huecos:number}}
 */
export function recordatorioDeGastos(taxonomia) {
  const cats = Array.isArray(taxonomia?.categorias) ? taxonomia.categorias : [];
  const items = cats
    .filter((c) => SUGERIDAS[c?.id])
    .map((c) => ({ texto: SUGERIDAS[c.id], origen: "taxonomia", id: c.id }));
  for (const h of HUECOS_DE_TAXONOMIA) items.push({ texto: h.texto, origen: "hueco", id: null });
  return { items, derivadas: items.filter((i) => i.origen === "taxonomia").length, huecos: HUECOS_DE_TAXONOMIA.length };
}

/**
 * El cruce que sostiene la honestidad de la lista: sugeridas ∪ fuera == las categorías de la
 * taxonomía, exactamente.
 *
 * `sinJuicio` es una categoría suya que nadie decidió si es un gasto fijo o no — el hueco
 * silencioso, que haría que la lista se quedara vieja sin avisar. `fantasma` es una entrada de
 * acá que ya no existe en la taxonomía: sugeriría algo que él dejó de medir.
 */
export function cruceDeTaxonomia(taxonomia) {
  const ids = (Array.isArray(taxonomia?.categorias) ? taxonomia.categorias : []).map((c) => c?.id).filter(Boolean);
  const juzgadas = new Set([...Object.keys(SUGERIDAS), ...Object.keys(FUERA_DEL_RECORDATORIO)]);
  const sinJuicio = ids.filter((id) => !juzgadas.has(id));
  const fantasma = [...juzgadas].filter((id) => !ids.includes(id));
  return { ok: sinJuicio.length === 0 && fantasma.length === 0, sinJuicio, fantasma, total: ids.length };
}
