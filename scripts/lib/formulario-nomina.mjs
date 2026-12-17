// formulario-nomina — la superficie de ENTRADA del lado del ingreso (SPEC-PL§N1, enmendada
// 2026-09-05). PURA: sin `fs`, sin `sqlite`, sin red. Sólo arma texto y planes.
//
// QUÉ ES Y QUÉ NO ES. No es un carril nuevo: es la forma que toma la MISMA conversación de
// `ops/perfil.sh` cuando la persona que tiene los datos no está frente a la terminal del
// capitán. Todo lo que produce sale por `onboarding-mantenimiento.mjs` (`set-ingreso` /
// `set-prestacion` / `set-tarjeta`), con sus guards, sus vocabularios cerrados y su
// verificación atada al valor. Acá no se valida nada que allá no se vuelva a validar.
//
// UNA SOLA TABLA, DOS SALIDAS. `SECCIONES` es la fuente de verdad de las preguntas, y de ella
// salen las DOS superficies de §N1: la plantilla imprimible (`plantillaMarkdown`, papel, para
// preguntarle sin ninguna pantalla delante) y la página de teléfono (`paginaFormulario`). Si
// fueran dos listas, una se quedaría atrás y un campo preguntado en papel no tendría dónde
// aterrizar — que es exactamente el cruce que §N1 mandaba testear.
//
// LO QUE NO SE PREGUNTA SE DECLARA. `EXCLUIDOS` nombra, campo por campo y con motivo, lo que
// la entidad tiene y el formulario NO pide. `cruceDeCampos` afirma que preguntados ∪ excluidos
// == la entidad entera: un campo nuevo en `CAMPOS_INGRESO` sin entrada acá pone el test en
// rojo. Un campo del form sin slot destino se perdería en silencio; un campo de la entidad sin
// entrada en el form desaparecería sin que nadie lo note.
//
// LA FUENTE ES `declarado`, SIEMPRE (SPEC-PL§N1, intacto). El formulario es la PALABRA de una
// persona, no un documento: registra y NO verifica. Con el recibo al lado, el capitán repite
// el campo por `ops/perfil.sh` con `--fuente recibo-nomina`, que sí verifica.
//
// LEAK-SAFE: lo que este módulo devuelve para IMPRIMIR (`resumenDePlan`) son entidades,
// etiquetas y NOMBRES de campo. Los montos viajan sólo dentro de `paso.args`, que es lo que se
// le pasa al CLI — nunca lo que se imprime.

import { CAMPOS_INGRESO, CAMPOS_PRESTACION, MODALIDADES } from "./perfil-laboral.mjs";
import { CAMPOS_GASTO_FIJO, CAMPOS_EVENTO } from "./gasto-fijo.mjs";
import { CAMPOS } from "./verificacion.mjs";
// El CSS y el escape viven en `pagina-local.mjs`, no acá: el repo sirve DOS superficies web y
// la promesa "la página no trae nada de afuera" no se sostiene con dos hojas de estilo. La que
// se queda atrás es la que un día estrena un `url(...)` que nadie miró.
import { esc, CSS, envolver, REFERENTE_DE_PORTERO } from "./pagina-local.mjs";

/** Campos de `tarjeta` que el formulario ofrece. Los cinco verificables de `CAMPOS.tarjeta`
 *  más los tres descriptivos que el CLI acepta y ningún documento respalda. */
export const CAMPOS_TARJETA = [...Object.keys(CAMPOS.tarjeta), "msi", "institucion", "titular"];

const OPCIONES_MODALIDAD = [
  { valor: "observado", texto: "Es lo que me DEPOSITAN (ya con los descuentos)" },
  { valor: "modelo", texto: "Es lo que dice mi contrato, ANTES de descuentos" },
];

// El vocabulario cerrado de `clase_flujo`, dicho en la lengua de quien llena el formulario.
// El campo decide si el dinero SUMA, ACUMULA, BAJA LA VIDA o NO CUENTA (perfil-laboral.mjs):
// preguntarlo con su nombre técnico sería pedirle que adivine la consecuencia.
const OPCIONES_CLASE = [
  { valor: "entrada-real", texto: "Me lo depositan y lo puedo gastar" },
  { valor: "transferencia-interna", texto: "Se va a una cuenta de ahorro (no lo gasto)" },
  { valor: "reduce-vida", texto: "Me lo dan en vales o despensa (gasto menos de mi sueldo)" },
  { valor: "latente", texto: "Existe, pero todavía no lo tengo" },
];

const OPCIONES_TIPO = [
  { valor: "fondo_ahorro", texto: "Fondo de ahorro" },
  { valor: "vales", texto: "Vales / despensa" },
  { valor: "prima_vacacional", texto: "Prima vacacional" },
  { valor: "bono", texto: "Bono" },
];

// SPEC-PL§C4 en su forma preguntable. El tratamiento correcto del fondo depende de QUÉ neto
// declaró la persona, y esa pregunta no se puede adivinar mirando el número.
const OPCIONES_BASE_NETO = [
  { valor: "neto-ya-descuenta-aporte", texto: "Sí, al monto de arriba ya se lo descontaron" },
  { valor: "neto-incluye-aporte", texto: "No, todavía no se lo descuentan" },
];

const OPCIONES_CADENCIA = [
  { valor: "quincenal", texto: "Cada quincena (dos veces al mes)" },
  { valor: "mensual", texto: "Cada mes" },
  { valor: "anual", texto: "Una vez al año" },
];

// `periodicidad_pago` decide CUÁNTAS entradas al mes tiene el calendario, así que se pregunta
// antes que los días: la respuesta de acá es la que dice si hay que pedir uno o dos.
const OPCIONES_PERIODICIDAD = [
  { valor: "quincenal", texto: "Cada quincena (dos veces al mes)" },
  { valor: "mensual", texto: "Una vez al mes" },
];

// LOS MESES DE DISPOSICIÓN, en su lengua. Son los meses en que el dinero YA ACUMULADO se
// puede sacar — no cuándo se descuenta (eso es la cadencia). Se ofrecen como lista cerrada
// porque un mes tiene forma: "diciembre" tecleado a mano no se puede volver a leer.
//
// SON CASILLAS, UNA POR MES, y se pueden marcar TODAS LAS QUE APLIQUEN (enmienda 2026-09-05).
// Antes era un `<select>` de una sola respuesta: los doce meses sueltos más DOS combinaciones
// fijas ("diciembre y enero", "junio y diciembre"). La intención de esas dos era correcta —que
// una disposición de dos meses no cayera al texto libre, donde los datos con forma se van a
// morir— pero la solución no escala: son 4083 combinaciones posibles y alguien tenía que
// haberlas anticipado UNA POR UNA. El capitán chocó con eso el 2026-09-05 ("el fondo de ahorro
// se puede disponer 2 veces al año y no viene esa opción"), se quedó parado en el campo, y
// perdió el formulario entero.
//
// EL MALENTENDIDO QUE ESTO CORRIGE. "Se dispone en dic y enero" se leyó como UNA ventana de dos
// meses SEGUIDOS. No es eso: son DOS DISPOSICIONES AL AÑO, y el par puede ser cualquiera. El
// modelo siempre lo soportó (`dispone_en` es una LISTA de `MM`, no un rango); lo que inducía el
// error era el texto que la explicaba, y la lista de casos anticipados que la ofrecía.
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const OPCIONES_MES = MESES.map((m, i) => ({ valor: String(i + 1).padStart(2, "0"), texto: m }));

// EL CAMPO PORTANTE DEL GASTO FIJO, en la lengua de quien llena el formulario (SPEC-FINANZAS§2,
// enmienda 2026-09-06). Decide si el dinero se CONSUME o sólo cambia de bolsillo, y esa es
// exactamente la pregunta que el capitán no podía contestar: registrar su plan personal de
// retiro como gasto plano hacía que su ahorro saliera de la caja del mes y no llegara a ningún
// lado. Se pregunta con sus propios ejemplos, no con el nombre técnico de la clase: pedirle a
// alguien que elija "transferencia-interna" es pedirle que adivine la consecuencia.
const OPCIONES_CLASE_GASTO = [
  { valor: "gasto-real", texto: "Se gasta: sale y ya no vuelve (renta, colegiatura, manutención)" },
  { valor: "transferencia-interna", texto: "Se ahorra: sale de la cuenta pero sigue siendo mío (plan de retiro, ahorro)" },
];

/** La palabra que declara "esto no se termina nunca" (`RE_DEADLINE`, onboarding-mantenimiento).
 *  Es un VALOR, no la ausencia de uno: la renta no tiene fecha de fin, y eso ES el dato. Sin la
 *  palabra, "todavía no lo averigüé" y "no tiene fin" quedarían indistinguibles y el aviso de
 *  calendario incompleto se quedaría prendido para siempre por algo ya contestado. */
export const HORIZONTE_INDEFINIDO = "indefinido";

/**
 * LAS PREGUNTAS. `nombre` es el campo del formulario; `cubre` son los campos de la entidad que
 * esa pregunta responde (uno solo casi siempre — `monto` responde `neto` O `bruto`, según la
 * `modalidad`, que es la razón de que `cubre` sea una lista).
 */
export const SECCIONES = [
  {
    id: "ingreso",
    entidad: "ingreso",
    comando: "set-ingreso",
    titulo: "1 · Tu sueldo",
    intro: "Lo único obligatorio son las dos primeras. Lo demás, si no lo sabes de memoria, déjalo en blanco: en blanco queda como “no lo dijo”, nunca como cero.",
    abierta: true,
    campos: [
      { nombre: "modalidad", cubre: ["modalidad"], control: "radio", opciones: OPCIONES_MODALIDAD,
        etiqueta: "El monto que vas a poner abajo…", requerido: true },
      { nombre: "monto", cubre: ["neto", "bruto"], control: "monto",
        etiqueta: "¿Cuánto es al mes?", ayuda: "Sólo el número, sin signo de pesos", requerido: true },
      { nombre: "periodicidad_pago", cubre: ["periodicidad_pago"], control: "radio", opciones: OPCIONES_PERIODICIDAD,
        etiqueta: "¿Cada cuándo te pagan?" },
      { nombre: "dia_pago", cubre: ["dia_pago"], control: "dia",
        etiqueta: "¿Qué día del mes te pagan?", ayuda: "Un número del 1 al 31. Si te pagan por quincena, el PRIMERO de los dos" },
      { nombre: "dia_pago_2", cubre: ["dia_pago_2"], control: "dia",
        etiqueta: "Si te pagan por quincena, ¿cuál es el segundo día?", ayuda: "Déjalo en blanco si te pagan una sola vez al mes" },
      { nombre: "inicio", cubre: ["inicio"], control: "fecha",
        etiqueta: "¿Cuándo entraste a trabajar ahí?" },
      { nombre: "aguinaldo_dias", cubre: ["aguinaldo_dias"], control: "entero",
        etiqueta: "¿Cuántos días de aguinaldo te dan?", ayuda: "Por ley son 15" },
      { nombre: "dias_vacaciones", cubre: ["dias_vacaciones"], control: "entero",
        etiqueta: "¿Cuántos días de vacaciones tienes al año?" },
      { nombre: "prima_vacacional_pct", cubre: ["prima_vacacional_pct"], control: "pct",
        etiqueta: "Prima vacacional (%)", ayuda: "Por ley es 25" },
    ],
  },
  {
    id: "prestacion",
    entidad: "prestacion",
    comando: "set-prestacion",
    titulo: "2 · Fondo de ahorro y otras prestaciones",
    intro: "Un bloque por prestación. Sáltate esta parte si no tienes ninguna, y deja en blanco los bloques que te sobren.",
    abierta: false,
    // REPETIBLE desde el 2026-09-05. Antes era un solo bloque, así que quien tenía varias sólo
    // podía declarar UNA y el resto se perdía sin que nada lo dijera. El default son CUATRO
    // bloques porque cuatro es el tamaño de `TIPOS_PRESTACION`: es el techo natural de
    // prestaciones DISTINTAS, no un número elegido a ojo. Se ajusta con `--prestaciones`.
    repetible: true,
    parametro: "prestaciones",
    bloques: 4,
    nombreBloque: "Prestación",
    campos: [
      { nombre: "tipo", cubre: ["tipo"], control: "opciones", opciones: OPCIONES_TIPO,
        etiqueta: "¿Cuál es?", requerido: true },
      { nombre: "clase_flujo", cubre: ["clase_flujo"], control: "radio", opciones: OPCIONES_CLASE,
        etiqueta: "¿Qué pasa con ese dinero?", requerido: true },
      { nombre: "monto", cubre: ["monto"], control: "monto",
        etiqueta: "¿De cuánto es?", ayuda: "Si es un monto fijo. Si son porcentajes, usa las dos casillas de abajo" },
      { nombre: "pct_propia", cubre: ["pct_propia"], control: "pct",
        etiqueta: "¿Qué % aportas tú?", ayuda: "Ej: 6.5" },
      { nombre: "pct_patronal", cubre: ["pct_patronal"], control: "pct",
        etiqueta: "¿Qué % aporta la empresa?" },
      { nombre: "cadencia", cubre: ["cadencia"], control: "opciones", opciones: OPCIONES_CADENCIA,
        etiqueta: "¿Cada cuándo te lo dan o te lo descuentan?" },
      { nombre: "desde", cubre: ["desde"], control: "mes",
        etiqueta: "¿Desde qué mes cuenta?", ayuda: "Obligatorio si escogiste “vales o despensa”" },
      { nombre: "cuenta_destino", cubre: ["cuenta_destino"], control: "cuentas",
        etiqueta: "¿A qué cuenta se va?", ayuda: "Obligatorio si escogiste “se va a una cuenta de ahorro”" },
      { nombre: "base_neto", cubre: ["base_neto"], control: "radio", opciones: OPCIONES_BASE_NETO,
        etiqueta: "En el sueldo que pusiste arriba, ¿ya te descontaron lo que aportas al fondo?" },
      // Las DOS mitades de "¿cuándo lo puedes sacar?", separadas a propósito: los MESES tienen
      // forma y van al campo estructurado; las CONDICIONES no la tienen y van al texto. Si
      // fuera una sola pregunta de texto libre, "en diciembre y enero" —que es una lista
      // perfectamente estructurada— quedaría guardado como una frase que nadie puede releer.
      { nombre: "dispone_en", cubre: ["dispone_en"], control: "meses", opciones: OPCIONES_MES,
        etiqueta: "¿En qué meses lo puedes sacar?",
        ayuda: "Marca TODOS los que apliquen. Si lo puedes sacar dos veces al año, marca los dos meses, sean cuales sean. Sólo si es un dinero que se acumula (como el fondo de ahorro)" },
      { nombre: "disponibilidad", cubre: ["disponibilidad"], control: "texto",
        etiqueta: "¿Hay alguna otra condición para sacarlo?", ayuda: "Ej: sólo al salir de la empresa, o sólo martes y jueves" },
    ],
  },
  {
    id: "tarjeta",
    entidad: "tarjeta",
    comando: "set-tarjeta",
    titulo: "3 · Tarjetas y créditos",
    intro: "Una por bloque. Deja en blanco los que no uses.",
    abierta: false,
    repetible: true,
    parametro: "tarjetas",
    bloques: 3,
    nombreBloque: "Tarjeta",
    campos: [
      { nombre: "etiqueta", cubre: [], control: "texto",
        etiqueta: "¿Cómo le dices?", ayuda: "Ej: mi Banamex azul", requerido: true },
      { nombre: "institucion", cubre: ["institucion"], control: "texto", etiqueta: "¿De qué banco es?", requerido: true },
      { nombre: "saldo", cubre: ["saldo"], control: "monto",
        etiqueta: "¿Cuánto debes hoy?", ayuda: "Sólo el número, sin signo" },
      { nombre: "limite", cubre: ["limite"], control: "monto", etiqueta: "¿Cuál es tu límite?" },
      { nombre: "tasa", cubre: ["tasa"], control: "pct",
        etiqueta: "Tasa de interés anual (%)", ayuda: "Viene en tu estado de cuenta" },
      { nombre: "corte", cubre: ["corte"], control: "dia", etiqueta: "¿Qué día corta?" },
      { nombre: "pago", cubre: ["pago"], control: "dia", etiqueta: "¿Qué día se paga?" },
      { nombre: "msi", cubre: ["msi"], control: "texto",
        etiqueta: "¿Tienes compras a meses?", ayuda: "Escríbelo como te acuerdes" },
    ],
  },
  {
    id: "gasto",
    entidad: "gasto_fijo",
    comando: "set-gasto-fijo",
    titulo: "4 · Gastos fijos de cada mes",
    intro: "Lo que sale todos los meses por un monto que ya sabes. Uno por bloque; deja en blanco los que sobren.",
    abierta: false,
    repetible: true,
    parametro: "gastos",
    // SEIS bloques, y el número no es a ojo: el recordatorio nombra ocho cosas (seis de su
    // taxonomía + los dos huecos), y ofrecer menos bloques que recuerdos sería recordarle algo
    // que no tiene dónde escribir. Seis es lo que cabe sin volver la sección una pared de
    // scroll; se ajusta con `--gastos`, y el borrador ENSANCHA solo lo que ya se llenó.
    bloques: 6,
    nombreBloque: "Gasto fijo",
    // La lista que impide olvidar (§2 del encargo, "ayúdame a que no se me olvide"). Sale de
    // `taxonomy.json` —su gasto REAL— y no de un catálogo inventado acá; ver
    // `lib/recordatorio-gastos.mjs`. Se IMPRIME, no se dibuja como casillas: sugerir no es
    // preguntar por todo, y 25 casillas cansan hasta que el formulario se abandona.
    recordatorio: true,
    campos: [
      // La etiqueta es la CLAVE NATURAL: `gasto_fijo` y `evento` se cruzan por ella (el
      // horizonte de un gasto es el `evento` que se llama IGUAL, ver `normalizarCompromisos`).
      // Por eso la teclea ella y no se deriva: es el nombre con el que va a volver a buscarlo.
      { nombre: "etiqueta", cubre: [], control: "texto",
        etiqueta: "¿Qué es?", ayuda: "Ej: colegiatura de Ana, plan de retiro, luz", requerido: true },
      { nombre: "monto", cubre: ["monto"], control: "monto",
        etiqueta: "¿Cuánto es al mes?", ayuda: "Sólo el número, sin signo de pesos" },
      // LA PREGUNTA QUE NO SE PUEDE SALTAR. Es la única obligatoria de un bloque repetible en
      // todo el formulario, y por la misma razón que `modalidad` lo es en el sueldo: sin ella
      // el monto no significa nada. Un número sin decir si ese dinero se consume o se ahorra
      // se lee como consumido, y entonces el ahorro de alguien desaparece de su patrimonio.
      { nombre: "clase", cubre: ["clase_flujo"], control: "radio", opciones: OPCIONES_CLASE_GASTO,
        etiqueta: "¿Qué pasa con ese dinero?", requerido: true },
      { nombre: "cuenta_destino", cubre: ["cuenta_destino"], control: "cuentas",
        etiqueta: "Si se ahorra, ¿a qué cuenta se va?",
        ayuda: "Obligatorio si escogiste “se ahorra”. Si la cuenta no está en la lista, avísale a quien te pasó este enlace: hay que darla de alta antes" },
      // EL HORIZONTE VIVE EN `evento`, NO EN `gasto_fijo` — y no es un rodeo: así estaba desde
      // la migración 0006, y `normalizarCompromisos` cruza las dos tablas por ETIQUETA para
      // saber hasta cuándo se paga cada cosa. Preguntarlo acá y emitir `set-evento` con la
      // MISMA etiqueta es lo que cierra `sin-evento-con-deadline`, que es donde caen hoy todos
      // los gastos fijos sin horizonte. Un campo `deadline` propio en `gasto_fijo` sería una
      // segunda copia del mismo hecho, compitiendo con la que ya existe.
      { nombre: "hasta", entidad: "evento", cubre: ["deadline"], control: "horizonte",
        etiqueta: "¿Hasta cuándo lo vas a estar pagando?",
        ayuda: "Si no se acaba nunca (como la renta o la luz), marca la casilla" },
    ],
  },
  {
    id: "evento",
    entidad: "evento",
    comando: "set-evento",
    titulo: "5 · Compromisos con fecha",
    intro: "Cosas que se pagan hasta una fecha y después se acaban, o que tienen un día marcado: una boda, un terreno, la tenencia. Uno por bloque.",
    abierta: false,
    repetible: true,
    parametro: "eventos",
    // TRES, no seis: un compromiso con fecha es más raro que un gasto de todos los meses, y el
    // que corresponde a un gasto fijo ya se declara ARRIBA (por su horizonte). Estos son los
    // que existen solos. Se ajusta con `--eventos`.
    bloques: 3,
    nombreBloque: "Compromiso",
    campos: [
      { nombre: "etiqueta", cubre: [], control: "texto",
        etiqueta: "¿Cómo le dices?", ayuda: "Ej: terreno, boda", requerido: true },
      { nombre: "descripcion", cubre: ["descripcion"], control: "texto",
        etiqueta: "¿Qué es?", ayuda: "Una línea, con tus palabras" },
      { nombre: "deadline", cubre: ["deadline"], control: "horizonte",
        etiqueta: "¿Para cuándo?",
        ayuda: "El mes en que se acaba o en que cae. Si es algo que no termina, marca la casilla" },
    ],
  },
];

/**
 * LO QUE LA ENTIDAD TIENE Y EL FORMULARIO NO PREGUNTA, con el motivo al lado. Sin esta tabla,
 * "no está en el form" y "todavía no lo agregué" serían indistinguibles, y `cruceDeCampos` no
 * podría afirmar nada.
 */
export const EXCLUIDOS = {
  // D4 de SPEC-tablero§14 (migración 0040). El día existe desde el PR 2 de §documentos-PR, que sólo
  // trae la columna, su puerta y su lectura en el calendario: preguntarlo acá (con el control `dia`
  // del sueldo) es una pregunta MÁS en el teléfono de quien llena esto, y entra con su propio cambio.
  gasto_fijo: {
    dia_pago:
      "no se pregunta todavía: el día de pago de un gasto fijo entra por `set-gasto-fijo --dia-pago` (ops/gasto.sh) o leído del contrato (SPEC-finanzas§documentos).",
    periodicidad:
      "este formulario registra gastos mensuales; los apartados del año se declaran por set-gasto-fijo --periodicidad anual (D-R3).",
    mes_de_pago:
      "el mes anual exige su periodicidad en el mismo acto: set-gasto-fijo --mes-de-pago (D-R3); aquí sólo se preguntan gastos mensuales.",
  },
  ingreso: {
    pct_destinado_aguinaldo:
      "es una DECISIÓN del hogar (qué parte del aguinaldo va al préstamo), no un hecho que ella tenga. La toma el capitán por ops/perfil.sh.",
  },
  prestacion: {
    titular:
      "no se pregunta: se DERIVA de la etiqueta del ingreso de este mismo envío. Pedirle que teclee una etiqueta que ya tiene que existir es una trampa fail-closed en su teléfono.",
  },
  tarjeta: {
    titular:
      "no se pregunta: se DERIVA de la etiqueta del ingreso de este mismo envío — la tarjeta es de quien llena el formulario.",
    // SPEC-finanzas§CAT. Es la exclusión más fuerte de esta tabla, y no es por comodidad: este
    // formulario escribe SIEMPRE con `--fuente declarado` (la palabra de una persona), y el CAT
    // es exactamente la cifra que nadie recuerda bien. Una respuesta de memoria daría un
    // porcentaje PLAUSIBLE, indistinguible de uno leído, sobre el único campo que existe para
    // comparar un banco contra otro. `FUENTES_POR_CAMPO.tarjeta.cat` no lista `declarado` por
    // el mismo motivo: entra leyéndolo del estado o del contrato, o no entra.
    cat:
      "no se pregunta: el CAT no se contesta de memoria. Este formulario escribe con fuente `declarado` y el CAT sólo entra desde el estado de cuenta o el contrato (ops/verificar.sh, señalar).",
    // D3 de SPEC-tablero§14. Mismo motivo que el CAT y uno más: el mínimo es de UN corte y caduca
    // a los 35 días, así que la respuesta de quien llena esto un domingo sería el mínimo de otro
    // mes con cara del de hoy. `FUENTES_POR_CAMPO.tarjeta.pago_minimo` sólo lista el estado.
    pago_minimo:
      "no se pregunta: el pago mínimo es de cada corte y sólo lo confirma el estado de cuenta. Este formulario escribe con fuente `declarado`; el mínimo entra desde el estado (ops/verificar.sh).",
  },
};

/**
 * El cruce que §N1 mandaba testear: preguntados ∪ excluidos == los campos de la entidad.
 * `faltantes` no vacío significa que un campo de la entidad no tiene ni pregunta ni motivo —
 * el hueco silencioso. `sobrantes` significa una pregunta que no aterriza en ningún slot.
 */
/** La sección por su id. Buscar por id y no por índice: el orden de `SECCIONES` es del render. */
export function seccion(id) {
  const s = SECCIONES.find((x) => x.id === id);
  if (!s) throw new Error(`formulario-nomina: sección desconocida ${id}`);
  return s;
}

/**
 * La entidad en la que aterriza una pregunta: la suya si la declara, la de su sección si no.
 *
 * Existe porque una sección puede escribir en DOS entidades: el horizonte de un gasto fijo
 * (“¿hasta cuándo lo pagas?”) se pregunta con el gasto —que es donde tiene sentido para quien
 * contesta— pero aterriza en `evento`, que es donde el modelo lo guarda desde la migración
 * 0006. Sin este override, el cruce de campos creería que `evento.deadline` no se pregunta y
 * que el gasto tiene una pregunta de más: se equivocaría en las dos direcciones a la vez.
 */
export function entidadDeCampo(seccion, campo) {
  return campo.entidad ?? seccion.entidad;
}

export function cruceDeCampos(entidades = {
  ingreso: Object.keys(CAMPOS_INGRESO),
  prestacion: Object.keys(CAMPOS_PRESTACION),
  tarjeta: CAMPOS_TARJETA,
  gasto_fijo: Object.keys(CAMPOS_GASTO_FIJO),
  evento: Object.keys(CAMPOS_EVENTO),
}) {
  const out = {};
  for (const [entidad, todos] of Object.entries(entidades)) {
    // TODAS las secciones, no la primera que coincida: `evento.deadline` se pregunta en dos
    // (el horizonte del gasto fijo y el compromiso suelto), y quedarse con una lo daría por
    // no preguntado.
    const preguntados = SECCIONES.flatMap((s) =>
      s.campos.filter((c) => entidadDeCampo(s, c) === entidad).flatMap((c) => c.cubre));
    const excluidos = Object.keys(EXCLUIDOS[entidad] || {});
    const cubiertos = new Set([...preguntados, ...excluidos]);
    out[entidad] = {
      preguntados,
      excluidos,
      faltantes: todos.filter((c) => !cubiertos.has(c)),
      sobrantes: preguntados.filter((c) => !todos.includes(c)),
    };
  }
  return out;
}

// --- El plan de envío ----------------------------------------------------------

const vacio = (v) => v == null || String(v).trim() === "";
const limpio = (v) => String(v).trim();

/**
 * Nombre del control en el cuerpo del formulario. Las tarjetas se numeran porque hay varias
 * (`tarjeta.2.saldo`); el resto es `<seccion>.<campo>`.
 */
export function nombreDeControl(seccionId, campo, indice = null) {
  return indice == null ? `${seccionId}.${campo}` : `${seccionId}.${indice}.${campo}`;
}

/**
 * El nombre de UNA casilla dentro de un campo de varias (`prestacion.1.dispone_en.03`).
 *
 * Cada casilla lleva su PROPIO nombre en vez de repetir el del campo. Un `name` repetido es
 * legal en HTML, pero llega al receptor como varios pares con la misma clave y
 * `Object.fromEntries(new URLSearchParams(...))` se queda con el ÚLTIMO: marcar enero y
 * diciembre habría guardado diciembre, en silencio y con cara de éxito. Con un nombre por
 * casilla el cuerpo del formulario sigue siendo un objeto plano y nada se pisa.
 */
export function nombreDeCasilla(base, valor) {
  return `${base}.${valor}`;
}

/**
 * Las DOS mitades de un horizonte (`…hasta.mes` y `…hasta.indefinido`), que juntas contestan
 * UNA pregunta: “¿hasta cuándo?”.
 *
 * Son dos controles porque las dos respuestas tienen formas distintas —un mes es un
 * `<input type=month>`, “no se acaba nunca” es una palabra— y ningún control de HTML sin
 * JavaScript acepta las dos. Lo que NO se hace es dejar que la palabra caiga al texto libre:
 * `indefinido` es un VALOR del modelo, y escrito a mano ("no se acaba") no se puede releer.
 */
export const SUFIJOS_HORIZONTE = { mes: "mes", indefinido: "indefinido" };

/** Los nombres de control CONCRETOS que un campo dibuja. Uno casi siempre; varios cuando la
 *  pregunta se contesta con varias casillas (`meses`) o con dos formas (`horizonte`). Es la
 *  cuenta que comparten el render, el borrador y el lector del plan: si cada uno la hiciera
 *  por su lado, un control dibujado sin lector se llenaría y se perdería callado. */
export function controlesDeCampo(c, base) {
  if (c.control === "meses") return c.opciones.map((o) => nombreDeCasilla(base, o.valor));
  if (c.control === "horizonte") return Object.values(SUFIJOS_HORIZONTE).map((s) => nombreDeCasilla(base, s));
  return [base];
}

/**
 * TODOS los nombres de control que la página dibuja con estas opciones, en orden de render.
 *
 * Es la MISMA cuenta que usa el borrador para decidir qué guarda y qué re-dibuja: si el
 * borrador guardara claves que la página no dibuja, lo que ella escribió en ese bloque
 * volvería del disco y no aparecería en ningún lado — la desincronización de `bloquesDeSeccion`
 * otra vez, pero atravesando el disco.
 */
export function controlesDelFormulario(opts = {}) {
  const out = [];
  for (const s of SECCIONES) {
    const n = bloquesDeSeccion(s, opts);
    for (let i = 1; i <= n; i++) {
      const idx = s.repetible ? i : null;
      for (const c of s.campos) out.push(...controlesDeCampo(c, nombreDeControl(s.id, c.nombre, idx)));
    }
  }
  return out;
}

/**
 * Cuántos bloques renderiza/lee una sección repetible. El número sale de `opts[s.parametro]`
 * (`--prestaciones`, `--tarjetas`) con el default de la sección; las secciones no repetibles
 * devuelven 1. Existe para que el render, el papel y `planDeEnvio` cuenten IGUAL: si cada uno
 * llevara su propio número, un bloque dibujado sin lector se llenaría y se perdería callado.
 */
export function bloquesDeSeccion(s, opts = {}) {
  if (!s.repetible) return 1;
  const n = Number(opts[s.parametro] ?? s.bloques);
  return Number.isInteger(n) && n >= 1 && n <= 9 ? n : s.bloques;
}

/**
 * La etiqueta de una prestación se DERIVA de su tipo (`pareja-fondo_ahorro`): es un id del
 * modelo, y pedirle un id a quien llena el formulario es pedirle que adivine una convención.
 *
 * Con VARIOS bloques, dos del mismo tipo derivarían la MISMA etiqueta — y `set-prestacion` es
 * un upsert por etiqueta, así que el segundo pisaría al primero reportando éxito las dos veces.
 * Un instrumento que dice "guardado" mientras borra es peor que uno que falla. Por eso la
 * segunda ocurrencia y las siguientes llevan sufijo (`-2`, `-3`), y el resumen lo MUESTRA: la
 * terminal del capitán ve dos etiquetas distintas, no una repetida.
 *
 * El sufijo va por ORDEN DE APARICIÓN, no por número de bloque, para que la primera conserve
 * su nombre limpio y reenviar el formulario pise exactamente lo mismo.
 */
/**
 * DOS BLOQUES CON EL MISMO NOMBRE NO SE GUARDAN: se preguntan.
 *
 * Todos los `set-*` son upserts por etiqueta, así que dos bloques con el mismo nombre hacen
 * que el segundo PISE al primero **reportando éxito las dos veces** — un instrumento que dice
 * "guardado" mientras borra. Es el mismo defecto que las prestaciones ya tenían, pero acá la
 * etiqueta la TECLEA ella, y por eso el arreglo no puede ser el mismo: a una prestación se le
 * puede poner sufijo porque su etiqueta es derivada y nadie la va a buscar por nombre; a un
 * gasto fijo no, porque su nombre es la clave con la que su horizonte lo encuentra (y un
 * `terreno-2` inventado por nosotros dejaría de cruzar con el `evento` que sí se llama
 * `terreno`). Con dos nombres iguales no hay forma de saber cuál quiso: se rechaza y se dice.
 *
 * Cubre también a `tarjeta`, que arrastraba el mismo hueco desde que la sección es repetible.
 *
 * La comparación es EXACTA sobre el texto recortado: es la misma que hace el upsert, así que
 * es la única que predice de verdad si una fila va a pisar a la otra.
 *
 * @returns {boolean} true si estaba repetida (el bloque NO se emite).
 */
function repetida(usadas, etiqueta, queEs, errores) {
  const n = limpio(etiqueta);
  if (!usadas.has(n)) { usadas.add(n); return false; }
  errores.push(`etiqueta-repetida:${queEs}:${n}`);
  return true;
}

function etiquetaDePrestacion(base, tipo, usadas) {
  const raiz = `${base}-${vacio(tipo) ? "prestacion" : limpio(tipo)}`;
  if (!usadas.has(raiz)) { usadas.add(raiz); return raiz; }
  for (let n = 2; ; n++) {
    const cand = `${raiz}-${n}`;
    if (!usadas.has(cand)) { usadas.add(cand); return cand; }
  }
}

/**
 * Traduce un envío en la lista ORDENADA de invocaciones del carril de mantenimiento.
 *
 * El orden no es cosmético: `set-prestacion` valida `titular` FAIL-CLOSED contra los ingresos
 * que EXISTEN, así que el ingreso tiene que estar escrito antes. Y `set-tarjeta --titular` sólo
 * tiene sentido con el mismo criterio.
 *
 * REGLA HEREDADA de `ops/perfil.sh`, intacta: **vacío = no lo declaro**, y un campo no
 * declarado queda AUSENTE, nunca en cero. Acá se traduce a "la bandera no se agrega".
 *
 * NO valida vocabularios ni rangos: eso lo hace `validarSlotFill` + los guards del CLI, y
 * duplicarlo acá crearía un segundo juez que puede discrepar del primero. Lo único que se
 * juzga es lo que el CLI no puede: que el envío traiga la sección obligatoria.
 *
 * @param cuerpo objeto plano `{control: valor}` (lo que produce URLSearchParams).
 * @param opts   `{etiqueta, db, store, prestaciones, tarjetas}` — `etiqueta` la fija el capitán
 *               al encender el receptor; ella nunca teclea un id. Los dos conteos de bloques
 *               tienen que ser los MISMOS con los que se dibujó la página, o un bloque que ella
 *               llenó no se leería; por eso el receptor los pasa a las dos funciones.
 * @returns {{ok:boolean, errores:string[], pasos:Array}}
 */
export function planDeEnvio(cuerpo = {}, opts = {}) {
  const { etiqueta, db = null, store = null } = opts;
  const prestaciones = bloquesDeSeccion(seccion("prestacion"), opts);
  const tarjetas = bloquesDeSeccion(seccion("tarjeta"), opts);
  const errores = [];
  const pasos = [];
  const et = limpio(etiqueta ?? "");
  if (et === "") errores.push("etiqueta-de-ingreso-ausente");

  const comunes = [];
  if (db) comunes.push("--db", db);
  if (store) comunes.push("--store", store);
  // La FUENTE del formulario es SIEMPRE `declarado` (SPEC-PL§N1): es la palabra de una persona,
  // no un documento. Se registra, no verifica. Va en `comunes` para que ningún paso la olvide.
  comunes.push("--fuente", "declarado");

  const leer = (seccionId, campo, indice = null) => cuerpo[nombreDeControl(seccionId, campo, indice)];

  /**
   * Un campo, sea de un control o de varias casillas. Los MESES se ensamblan en orden de
   * CALENDARIO —que es el orden de `OPCIONES_MES`, no el de las claves del cuerpo— porque
   * marcar casillas no tiene orden y un `MM[,MM…]` sí lo va a tener: dejarlo al azar del
   * navegador haría que el mismo par de meses produjera dos valores distintos.
   *
   * Sólo se leen las casillas DECLARADAS: un `prestacion.1.dispone_en.99` inventado en un POST
   * a mano no entra al valor, y el guard `RE_DISPONE_EN` del CLI sigue siendo el segundo juez.
   */
  const leerCampo = (seccionId, c, indice = null) => {
    const base = nombreDeControl(seccionId, c.nombre, indice);
    if (c.control === "meses") {
      return c.opciones.filter((o) => !vacio(cuerpo[nombreDeCasilla(base, o.valor)])).map((o) => o.valor).join(",");
    }
    // EL HORIZONTE se arma de sus dos mitades. La palabra GANA sólo cuando está sola: la
    // contradicción (marcar "no se acaba nunca" Y escribir un mes) la caza `erroresDeHorizonte`
    // ANTES, y el plan entero se rechaza — resolverla a favor de una descartaría en silencio
    // lo que ella escribió, o afirmaría un fin que dijo que no existe.
    if (c.control === "horizonte") {
      const mes = cuerpo[nombreDeCasilla(base, SUFIJOS_HORIZONTE.mes)];
      return vacio(cuerpo[nombreDeCasilla(base, SUFIJOS_HORIZONTE.indefinido)]) ? mes : HORIZONTE_INDEFINIDO;
    }
    return leer(seccionId, c.nombre, indice);
  };

  /** Las dos respuestas opuestas a la misma pregunta, dichas por bloque. */
  const erroresDeHorizonte = (s, indice) => {
    for (const c of s.campos.filter((x) => x.control === "horizonte")) {
      const base = nombreDeControl(s.id, c.nombre, indice);
      const mes = cuerpo[nombreDeCasilla(base, SUFIJOS_HORIZONTE.mes)];
      const nunca = !vacio(cuerpo[nombreDeCasilla(base, SUFIJOS_HORIZONTE.indefinido)]);
      if (nunca && !vacio(mes)) errores.push(`horizonte-contradictorio:${s.nombreBloque} ${indice}`);
    }
  };

  // --- 1 · ingreso (obligatorio) ---
  const modalidad = limpio(leer("ingreso", "modalidad") ?? "");
  const monto = leer("ingreso", "monto");
  if (modalidad === "") errores.push("modalidad-ausente");
  else if (!MODALIDADES.has(modalidad)) errores.push("modalidad-invalida");
  if (vacio(monto)) errores.push("monto-ausente");

  if (errores.length === 0) {
    // `monto` aterriza en `--neto` o en `--bruto` según la modalidad: es UNA pregunta en su
    // lengua ("¿te lo depositan o es lo del contrato?") en vez de dos campos de dinero que
    // ella podría llenar en contradicción.
    const args = ["set-ingreso", "--etiqueta", et, "--modalidad", modalidad,
      modalidad === "observado" ? "--neto" : "--bruto", limpio(monto)];
    const campos = ["modalidad", modalidad === "observado" ? "neto" : "bruto"];
    for (const c of seccion("ingreso").campos) {
      if (c.nombre === "modalidad" || c.nombre === "monto") continue;
      const v = leerCampo("ingreso", c);
      if (vacio(v)) continue;
      args.push(`--${CAMPOS_INGRESO[c.nombre].bandera}`, limpio(v));
      campos.push(c.nombre);
    }
    pasos.push({ entidad: "ingreso", etiqueta: et, campos, args: [...args, ...comunes] });
  }

  // --- 2 · prestaciones (opcionales, VARIAS) ---
  // Varias desde el 2026-09-05: la pareja del capitán tiene más de una y sólo podía declarar
  // UNA. Todas van DESPUÉS del ingreso y ninguna cambia ese orden — `set-prestacion` valida
  // `titular` fail-closed contra los ingresos que EXISTEN, así que el ingreso va primero
  // siempre. Entre ellas el orden da igual: cada una cuelga del mismo ingreso, no de la otra.
  const usadas = new Set();
  for (let i = 1; i <= prestaciones; i++) {
    const tipo = leer("prestacion", "tipo", i);
    const clase = leer("prestacion", "clase_flujo", i);
    if (vacio(tipo) && vacio(clase)) continue; // un bloque sin ninguna de las dos no se llenó
    const etPrest = etiquetaDePrestacion(et, tipo, usadas);
    const args = ["set-prestacion", "--etiqueta", etPrest, "--titular", et];
    const campos = ["titular"];
    for (const c of seccion("prestacion").campos) {
      const v = leerCampo("prestacion", c, i);
      if (vacio(v)) continue;
      args.push(`--${CAMPOS_PRESTACION[c.nombre].bandera}`, limpio(v));
      campos.push(c.nombre);
    }
    pasos.push({ entidad: "prestacion", etiqueta: etPrest, campos, args: [...args, ...comunes] });
  }

  // --- 3 · tarjetas (opcionales, varias) ---
  const etiquetasTarjeta = new Set();
  for (let i = 1; i <= tarjetas; i++) {
    const etTar = leer("tarjeta", "etiqueta", i);
    if (vacio(etTar)) continue; // un bloque sin nombre es un bloque que ella no llenó
    if (repetida(etiquetasTarjeta, etTar, "tarjeta", errores)) continue;
    if (vacio(leer("tarjeta", "institucion", i))) {
      errores.push(`institucion-ausente:tarjeta:${limpio(etTar)}`);
      continue;
    }
    const args = ["set-tarjeta", "--etiqueta", limpio(etTar), "--titular", et];
    const campos = ["titular"];
    for (const c of seccion("tarjeta").campos) {
      if (c.nombre === "etiqueta") continue;
      const v = leerCampo("tarjeta", c, i);
      if (vacio(v)) continue;
      args.push(`--${c.nombre}`, limpio(v));
      campos.push(c.nombre);
    }
    pasos.push({ entidad: "tarjeta", etiqueta: limpio(etTar), campos, args: [...args, ...comunes] });
  }

  // --- 4 · gastos fijos (opcionales, varios) + su HORIZONTE ---
  // El horizonte de un gasto fijo NO es un campo suyo: es un `evento` que se llama IGUAL
  // (`normalizarCompromisos` cruza las dos tablas por etiqueta). Por eso un bloque de gasto
  // puede emitir DOS pasos, y el segundo lleva la misma etiqueta a propósito — es lo que cierra
  // `sin-evento-con-deadline`, que es donde caen hoy los gastos fijos sin horizonte declarado.
  const etiquetasGasto = new Set();
  const etiquetasEvento = new Set();
  const gastos = bloquesDeSeccion(seccion("gasto"), opts);
  for (let i = 1; i <= gastos; i++) {
    const etG = leer("gasto", "etiqueta", i);
    if (vacio(etG)) continue;
    erroresDeHorizonte(seccion("gasto"), i);
    if (repetida(etiquetasGasto, etG, "gasto fijo", errores)) continue;
    const nombre = limpio(etG);
    // LA CLASE ES OBLIGATORIA EN UN BLOQUE QUE SE LLENÓ, y es la única de todo el formulario
    // que lo es dentro de una sección repetible. Misma razón que `modalidad` en el sueldo: sin
    // ella el monto no significa nada. Un gasto fijo sin clase se lee como dinero consumido, y
    // aplicado a un plan de retiro eso borra el ahorro de alguien de su propio patrimonio.
    // El CLI es más permisivo A PROPÓSITO (tiene que poder editar las filas anteriores a la
    // migración 0020, que nacieron sin el campo); el formulario sólo CREA, así que puede pedirlo.
    if (vacio(leerCampo("gasto", seccion("gasto").campos.find((c) => c.nombre === "clase"), i))) {
      errores.push(`gasto-sin-clase:${nombre}`);
      continue;
    }
    const args = ["set-gasto-fijo", "--etiqueta", nombre];
    const campos = [];
    let horizonte = null;
    for (const c of seccion("gasto").campos) {
      if (c.nombre === "etiqueta") continue;
      const v = leerCampo("gasto", c, i);
      if (vacio(v)) continue;
      // El `hasta` no es del gasto: se guarda para el paso de `evento` de más abajo.
      if (entidadDeCampo(seccion("gasto"), c) === "evento") { horizonte = limpio(v); continue; }
      args.push(`--${CAMPOS_GASTO_FIJO[c.cubre[0]].bandera}`, limpio(v));
      campos.push(c.cubre[0]);
    }
    pasos.push({ entidad: "gasto_fijo", etiqueta: nombre, campos, args: [...args, ...comunes] });
    if (horizonte != null) {
      etiquetasEvento.add(nombre);
      pasos.push({
        entidad: "evento", etiqueta: nombre, campos: ["deadline"],
        args: ["set-evento", "--etiqueta", nombre, "--deadline", horizonte, ...comunes],
      });
    }
  }

  // --- 5 · compromisos con fecha (opcionales, varios) ---
  // Comparten el conjunto de etiquetas con los horizontes de arriba: `set-evento` es un upsert,
  // así que un compromiso que se llame igual que el horizonte de un gasto pisaría su deadline
  // REPORTANDO ÉXITO LAS DOS VECES. No se resuelve con un sufijo (como en las prestaciones):
  // un `terreno-2` dejaría de cruzar con `gasto_fijo[terreno]` y el horizonte apuntaría a la
  // nada, en silencio. Con dos nombres iguales no se puede saber cuál quiso: se pregunta.
  const eventos = bloquesDeSeccion(seccion("evento"), opts);
  for (let i = 1; i <= eventos; i++) {
    const etEv = leer("evento", "etiqueta", i);
    if (vacio(etEv)) continue;
    erroresDeHorizonte(seccion("evento"), i);
    if (repetida(etiquetasEvento, etEv, "compromiso", errores)) continue;
    const args = ["set-evento", "--etiqueta", limpio(etEv)];
    const campos = [];
    for (const c of seccion("evento").campos) {
      if (c.nombre === "etiqueta") continue;
      const v = leerCampo("evento", c, i);
      if (vacio(v)) continue;
      args.push(`--${CAMPOS_EVENTO[c.cubre[0]].bandera}`, limpio(v));
      campos.push(c.cubre[0]);
    }
    if (campos.length === 0) continue; // un bloque con nombre y nada más no declara nada
    pasos.push({ entidad: "evento", etiqueta: limpio(etEv), campos, args: [...args, ...comunes] });
  }

  // UN PLAN RECHAZADO NO TIENE PASOS. Los primeros bloques se arman antes de que un bloque
  // posterior falle (el ingreso se lee antes que los gastos), así que sin esta línea un plan
  // con `ok:false` volvería cargado de invocaciones listas para correr. Hoy nadie las ejecuta
  // —el receptor mira `ok` primero—, pero eso es una convención, y una convención es lo que se
  // olvida: el día que un consumidor itere `pasos` sin mirar `ok`, escribiría a medias un envío
  // que se rechazó entero. Vacío es la única forma de que no se pueda.
  return errores.length === 0
    ? { ok: true, errores, pasos }
    : { ok: false, errores, pasos: [] };
}

/**
 * Lo que la terminal del capitán —y por lo tanto el agente— puede ver de un envío: entidades,
 * etiquetas, NOMBRES de campo y conteos. Ni un peso. Es la misma frontera que `ops/perfil.sh
 * ver` y que el reporte del intake.
 */
export function resumenDePlan(plan) {
  if (!plan?.ok) return [`RECHAZADO — [${(plan?.errores || []).join(",")}] (nada se escribió)`];
  return plan.pasos.map(
    (p) => `${p.entidad}/${p.etiqueta} · ${p.campos.length} campo(s): [${p.campos.join(", ")}]`,
  );
}

// --- EL BORRADOR: que lo tecleado sobreviva a la interrupción -------------------
//
// POR QUÉ EXISTE. Hasta el 2026-09-05 no se guardaba NADA hasta que se enviaba TODO, y el
// capitán perdió el formulario entero DOS VECES el mismo día: una porque el reloj venció
// mientras pensaba, otra porque un campo no admitía su respuesta y se quedó parado. No fue
// mala suerte: doce campos, varias prestaciones y DOS personas involucradas son una
// conversación que se interrumpe por diseño, y el formulario exigía terminarla de un tirón.
//
// QUÉ ES. Lo tecleado se guarda tal cual, SIN pasar por el modelo, y vuelve a la página la
// próxima vez que se abre — aunque el receptor se haya apagado en medio. No es una entrega:
// nada entra a `ledger` hasta que se presiona Enviar, así que el borrador no puede escribir
// una fila a medias ni disparar un guard.
//
// DÓNDE VIVE Y CUÁNDO SE BORRA (las dos preguntas que hay que contestar antes de escribir el
// sueldo de alguien en un disco):
//   · vive en `data/onboarding/borradores/<etiqueta>.json`, o sea DENTRO de `data/` — el mismo
//     árbol gitignored donde ya viven el ledger y las sesiones. No estrena una clase de dato;
//   · el archivo se escribe con modo 0600 y su carpeta con 0700 (el receptor los aplica);
//   · se borra SOLO, en tres momentos: (1) cuando el envío completo se guarda —ya está en el
//     modelo, el borrador sobra—; (2) a los `BORRADOR_CADUCA_DIAS` días, que el receptor
//     purga al encender y el canary diario (`self-audit`) purga sin necesidad del capitán;
//     (3) a mano, con `ops/formulario.sh borrar <etiqueta>`.
// Un borrador con el sueldo de alguien que se queda ahí para siempre es peor que perder el
// formulario, y "se borra la próxima vez que abras el formulario" es una regla que se puede
// no cumplir nunca. Por eso el que manda es el canary, que corre solo.
//
// LEAK-SAFE: de este bloque sólo salen NOMBRES de control y conteos. Los valores viven en
// `valores`, que va al disco y a la página, y jamás a una línea de la terminal.

/** Dónde viven los borradores, relativo a la raíz del repo. Una sola fuente para el receptor
 *  (que escribe) y el canary (que purga): dos rutas escritas aparte se separan un día. */
export const DIR_BORRADORES = "data/onboarding/borradores";

/** Los días que un borrador sobrevive sin tocarse. Siete: alcanza para preguntarle a alguien
 *  más y volver el fin de semana, y no llega a "para siempre". */
export const BORRADOR_CADUCA_DIAS = 7;

/** Techos de sanidad al leer un archivo de borrador: es un JSON del disco, no una entrada de
 *  confianza. Un `msi` o una `disponibilidad` de verdad no pasan de un renglón largo. */
export const BORRADOR_MAX_CAMPOS = 400;
export const BORRADOR_MAX_LARGO = 500;

// La gramática de un nombre de control: `<seccion>[.<bloque>].<campo>[.<casilla>]`. Lo que no
// la cumple NO es respuesta a ninguna pregunta (el `etiqueta` oculto, basura de un POST a mano)
// y se ignora sin ruido; lo que SÍ la cumple pero trae un valor imposible se DESCARTA con
// nombre, para que la terminal lo pueda decir.
// El último segmento admite palabras desde el 2026-09-06 (`…hasta.indefinido`), no sólo los dos
// dígitos de un mes: un horizonte se contesta con una casilla que dice una PALABRA. Sigue siendo
// UN segmento y sigue acotado, y la lista blanca de verdad es `controlesDelFormulario` —
// `borradorDeCuerpo` intersecta contra lo que la página DIBUJA, así que aflojar acá no admite
// nada nuevo al borrador; lo que evita es que un control legítimo se caiga por la forma.
// El primer segmento sigue SIN guión bajo a propósito, y por eso la sección de gastos fijos se
// llama `gasto` y no `gasto_fijo`: el id de sección es el prefijo de todos sus controles.
const RE_CONTROL = /^[a-z]+(?:\.[1-9])?\.[a-z0-9_]+(?:\.[a-z0-9_]{1,12})?$/;

/**
 * Sanea el contenido de un archivo de borrador. Fail-closed por forma: sólo claves con la
 * gramática de un control y valores string no vacíos dentro del techo.
 * @returns {{valores:Object, descartados:string[]}} — `descartados` son NOMBRES de control.
 */
export function valoresDeBorrador(crudo) {
  const v = crudo && typeof crudo === "object" && !Array.isArray(crudo) ? crudo : {};
  const valores = {};
  const descartados = [];
  for (const k of Object.keys(v).sort()) {
    if (!RE_CONTROL.test(k)) continue;
    if (Object.keys(valores).length >= BORRADOR_MAX_CAMPOS) { descartados.push(k); continue; }
    const bruto = v[k];
    if (typeof bruto !== "string") { descartados.push(k); continue; }
    const t = bruto.trim();
    if (t === "") continue;              // vacío = no lo dijo: no se guarda, y no es un descarte
    if (t.length > BORRADOR_MAX_LARGO) { descartados.push(k); continue; }
    valores[k] = t;
  }
  return { valores, descartados };
}

/**
 * Qué se guarda de un envío. Lo que la página DIBUJA con estas opciones, y nada más.
 * `fuera` son controles con forma válida que esta página no dibuja (p.ej. `prestacion.6.tipo`
 * con cuatro bloques): no se guardan, y se NOMBRAN para que el receptor pueda decirlo en vez
 * de tragárselos.
 * @returns {{valores:Object, campos:string[], fuera:string[], descartados:string[]}}
 */
export function borradorDeCuerpo(cuerpo = {}, opts = {}) {
  const dibujados = new Set(controlesDelFormulario(opts));
  const { valores: candidatos, descartados } = valoresDeBorrador(cuerpo);
  const valores = {};
  const fuera = [];
  for (const [k, v] of Object.entries(candidatos)) {
    if (dibujados.has(k)) valores[k] = v;
    else fuera.push(k);
  }
  return { valores, campos: Object.keys(valores), fuera, descartados };
}

/**
 * Cuántos bloques repetibles hacen falta para que un borrador quepa ENTERO.
 *
 * Existe porque el receptor se enciende dos veces y no tiene por qué llevar las mismas
 * banderas: si ella llenó seis prestaciones con `--prestaciones 6` y mañana se abre con el
 * default de cuatro, dos bloques suyos no tendrían dónde dibujarse y desaparecerían callados —
 * exactamente el defecto que `bloquesDeSeccion` existe para impedir, pero atravesando el disco.
 * El receptor toma el MÁXIMO entre lo que le pidieron y lo que el borrador exige.
 */
export function bloquesQueExigeElBorrador(valores = {}) {
  const out = {};
  for (const s of SECCIONES.filter((x) => x.repetible)) {
    let max = 0;
    const re = new RegExp(`^${s.id}\\.(\\d+)\\.`);
    for (const k of Object.keys(valores)) {
      const m = re.exec(k);
      if (m) max = Math.max(max, Number(m[1]));
    }
    if (max > 0) out[s.parametro] = Math.min(max, 9);
  }
  return out;
}

/**
 * Lo que la terminal del capitán —y por lo tanto el agente— puede ver de un borrador:
 * el conteo y los NOMBRES de control. Ni un peso, igual que `resumenDePlan`.
 */
export function resumenDeBorrador(campos = []) {
  return `${campos.length} campo(s): [${[...campos].sort().join(", ")}]`;
}

/**
 * El nombre de archivo del borrador de una etiqueta. La etiqueta la teclea el capitán en la
 * línea de comandos, así que se SANEA: `--etiqueta ../../algo` escribiría fuera de `data/`, y
 * el archivo que guarda el sueldo de alguien no puede aterrizar donde diga un argumento.
 *
 * Se rechaza en vez de caer a un nombre por default: un default acá mezclaría los borradores
 * de dos personas en un archivo. Y como el saneo puede COLAPSAR dos etiquetas distintas en el
 * mismo nombre ("Ana" y "Ána"), el archivo guarda su etiqueta adentro y el receptor se niega a
 * cargar un borrador que no es de quien abrió el formulario.
 */
export function archivoDeBorrador(etiqueta) {
  const seguro = String(etiqueta ?? "").trim()
    .normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  if (seguro === "") throw new Error("formulario-nomina: la etiqueta no produce un nombre de archivo seguro");
  return `${seguro}.json`;
}

/**
 * El veredicto de caducidad, PURO: qué borradores hay que borrar y cuáles siguen vivos. El
 * borrado en sí lo hace quien tiene `fs` (el receptor al encender, el canary diario).
 * @param entradas `[{archivo, modificado_en}]` — `modificado_en` en milisegundos.
 */
export function borradoresCaducados(entradas = [], ahora = 0, dias = BORRADOR_CADUCA_DIAS) {
  const corte = ahora - dias * 24 * 3600 * 1000;
  const caducados = [];
  const vivos = [];
  for (const e of entradas) (Number(e.modificado_en) <= corte ? caducados : vivos).push(e);
  return { caducados, vivos, corte };
}

// --- Las dos superficies -------------------------------------------------------

/**
 * La HORA de un instante, `HH:MM`, para imprimirla en la página. 24 horas y sin locale a
 * propósito: `toLocaleTimeString` depende de la configuración de la máquina que sirve, y una
 * hora que se lee distinto según quién la generó es peor que ninguna. PURA (Date → string).
 */
export function horaDeReloj(fecha) {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Día y hora de un instante, `DD/MM a las HH:MM`. Es lo que se imprime de un borrador: "lo
 * que escribiste" sin fecha no se distingue de lo que se escribió hace una semana, y la
 * diferencia importa cuando el número pudo cambiar. Mismo criterio que `horaDeReloj`: 24 h y
 * sin locale, porque la máquina que sirve no decide qué se lee. PURA.
 */
export function selloDeReloj(fecha) {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} a las ${horaDeReloj(d)}`;
}

/**
 * Plantilla IMPRIMIBLE (§N1(a)). Sobrevive junto a la pantalla porque sirve para lo que la
 * pantalla no puede: preguntarle sin ningún dispositivo delante — en la mesa, con un lápiz,
 * sin encender un receptor ni publicar nada en la tailnet. Sale de la MISMA tabla que la
 * página, así que no se puede desincronizar.
 *
 * SIN DATOS, por contrato: nombres de campo y líneas en blanco. Es trackeable justamente
 * porque no lleva un solo número.
 */
export function plantillaMarkdown({ recordatorio = [] } = {}) {
  const L = [
    "# Formulario de nómina — plantilla imprimible",
    "",
    "<!-- GENERADO por scripts/lib/formulario-nomina.mjs. No se edita a mano:",
    "     `node scripts/onboarding-formulario.mjs --plantilla docs/form-nomina.md`. -->",
    "",
    "Espejo en papel del formulario de teléfono (SPEC-PL§N1). Las dos superficies salen de la",
    "misma tabla de preguntas, así que preguntan lo mismo. Esta existe para el caso en que la",
    "pantalla estorba: preguntar en la mesa, con un lápiz, sin encender ningún receptor.",
    "",
    "Lo capturado acá lo transcribe el capitán con `ops/perfil.sh` (o `ops/formulario.sh`). La",
    "fuente es `declarado`: es la palabra de una persona, se REGISTRA y **no** verifica. Con el",
    "recibo de nómina al lado, el mismo campo se repite con `--fuente recibo-nomina`, que sí",
    "verifica.",
    "",
    "**Vacío = “no lo dijo”.** Un campo en blanco queda AUSENTE en el modelo, nunca en cero.",
    "",
  ];
  for (const s of SECCIONES) {
    L.push(`## ${s.titulo}`, "", s.intro, "");
    // El papel lleva el MISMO recordatorio que la pantalla: es la mitad del encargo ("ayúdame
    // a que no se me olvide") y una plantilla sin él preguntaría lo mismo sin ayudar a nada.
    if (s.recordatorio && recordatorio.length) {
      L.push("**¿Se te olvida alguno? Suele haber:**", "");
      for (const r of recordatorio) L.push(`- ${r.texto}`);
      L.push("");
    }
    // Los bloques salen de la MISMA cuenta que la pantalla (`bloquesDeSeccion`): si el papel
    // imprimiera tres y la página cuatro, una respuesta capturada en la mesa no tendría dónde
    // aterrizar — que es la desincronización entera que las dos superficies existen para evitar.
    const n = bloquesDeSeccion(s);
    const bloques = s.repetible
      ? Array.from({ length: n }, (_, i) => `${s.nombreBloque} ${i + 1}`)
      : [""];
    for (const b of bloques) {
      if (b) L.push(`### ${b}`, "");
      for (const c of s.campos) {
        // En un bloque repetible NADA es obligatorio: un bloque vacío es un bloque que no se usó.
        const req = c.requerido && !s.repetible ? " **(obligatorio)**" : "";
        L.push(`- ${c.etiqueta}${req}`);
        if (c.ayuda) L.push(`  - _${c.ayuda}_`);
        if (c.opciones) for (const o of c.opciones) L.push(`  - [ ] ${o.texto}`);
        // El horizonte tiene DOS respuestas de formas distintas, y en papel también: la casilla
        // primero (quien tiene una renta contesta ahí) y el mes después. Escribir sólo la raya
        // dejaría que "no se acaba" cayera al texto libre, donde el dato con forma se muere.
        else if (c.control === "horizonte") L.push("  - [ ] No se acaba: lo voy a seguir pagando siempre", "  - o el mes en que termina: `______ / 20__`");
        else L.push("  - `____________________`");
      }
      L.push("");
    }
  }
  L.push("## Lo que este formulario NO pregunta, y por qué", "");
  for (const [entidad, campos] of Object.entries(EXCLUIDOS)) {
    for (const [campo, motivo] of Object.entries(campos)) L.push(`- \`${entidad}.${campo}\` — ${motivo}`);
  }
  L.push("");
  return `${L.join("\n")}\n`;
}

// Un `<input>` por control. 16px de tamaño de letra NO es estético: por debajo de eso iOS
// hace zoom al enfocar el campo y la persona pierde de vista el formulario.
//
// `valores` es el BORRADOR: lo que ella misma tecleó antes, devuelto a su propio teléfono. No
// es pre-llenado desde el modelo (eso sigue prohibido: la página nace vacía), y por eso el
// único camino por el que un valor llega acá es haber salido de este mismo formulario.
function control(c, nombre, cuentas, valores = {}) {
  const id = nombre.replace(/\./g, "_");
  const req = c.requerido ? " required" : "";
  const previo = valores[nombre];
  if (c.control === "radio") {
    return c.opciones
      .map((o, i) => `<label class="op"><input type="radio" name="${esc(nombre)}" value="${esc(o.valor)}" id="${esc(id)}_${i}"${req}${previo === o.valor ? " checked" : ""}><span>${esc(o.texto)}</span></label>`)
      .join("\n");
  }
  // Los MESES son casillas: cualquier combinación, no una lista de casos anticipados. Dos
  // columnas para que los doce quepan sin volverse una pared de scroll en 360 px; siguen
  // midiendo 48 px de alto, que es lo que importa para el dedo.
  if (c.control === "meses") {
    return `<div class="meses">${c.opciones.map((o) => {
      const n = nombreDeCasilla(nombre, o.valor);
      const idc = n.replace(/\./g, "_");
      const marcado = vacio(valores[n]) ? "" : " checked";
      return `<label class="op mes"><input type="checkbox" name="${esc(n)}" value="${esc(o.valor)}" id="${esc(idc)}"${marcado}><span>${esc(o.texto)}</span></label>`;
    }).join("")}</div>`;
  }
  // EL HORIZONTE: un mes, o la palabra que dice que no hay fin. Dos controles para UNA
  // pregunta, porque las dos respuestas tienen formas distintas y ninguno de HTML acepta las
  // dos. La casilla va PRIMERO: quien tiene una renta contesta ahí y ya no mira el mes.
  if (c.control === "horizonte") {
    const nMes = nombreDeCasilla(nombre, SUFIJOS_HORIZONTE.mes);
    const nNunca = nombreDeCasilla(nombre, SUFIJOS_HORIZONTE.indefinido);
    const vMes = vacio(valores[nMes]) ? "" : ` value="${esc(valores[nMes])}"`;
    const marcado = vacio(valores[nNunca]) ? "" : " checked";
    return [
      `<label class="op"><input type="checkbox" name="${esc(nNunca)}" value="${esc(HORIZONTE_INDEFINIDO)}" id="${esc(nNunca.replace(/\./g, "_"))}"${marcado}><span>No se acaba: lo voy a seguir pagando siempre</span></label>`,
      `<input type="month" name="${esc(nMes)}" id="${esc(nMes.replace(/\./g, "_"))}"${vMes}>`,
    ].join("\n");
  }
  if (c.control === "opciones" || c.control === "cuentas") {
    const ops = c.control === "cuentas"
      ? cuentas.map((v) => ({ valor: v, texto: v }))
      : c.opciones;
    const items = ops.map((o) => `<option value="${esc(o.valor)}"${previo === o.valor ? " selected" : ""}>${esc(o.texto)}</option>`).join("");
    return `<select name="${esc(nombre)}" id="${esc(id)}"${req}><option value="">— sin respuesta —</option>${items}</select>`;
  }
  const attrs = {
    monto: 'type="text" inputmode="decimal" autocomplete="off"',
    pct: 'type="text" inputmode="decimal" autocomplete="off"',
    dia: 'type="number" inputmode="numeric" min="1" max="31"',
    entero: 'type="number" inputmode="numeric" min="1"',
    fecha: 'type="date"',
    mes: 'type="month"',
    texto: 'type="text" autocomplete="off"',
  }[c.control] || 'type="text" autocomplete="off"';
  const value = vacio(previo) ? "" : ` value="${esc(previo)}"`;
  return `<input ${attrs} name="${esc(nombre)}" id="${esc(id)}"${req}${value}>`;
}

function campoHTML(c, nombre, cuentas, valores = {}) {
  const id = nombre.replace(/\./g, "_");
  // Un campo de VARIAS casillas no tiene un control al que apuntar con `for=`: la pregunta es
  // del grupo, no de una casilla. Mismo caso que el radio.
  const suelto = c.control === "radio" || c.control === "meses" || c.control === "horizonte";
  const etiquetaTag = suelto ? "p" : "label";
  const attrFor = suelto ? "" : ` for="${esc(id)}"`;
  return [
    '<div class="campo">',
    `<${etiquetaTag} class="preg"${attrFor}>${esc(c.etiqueta)}${c.requerido ? ' <em class="ob">obligatorio</em>' : ""}</${etiquetaTag}>`,
    c.ayuda ? `<p class="ayuda">${esc(c.ayuda)}</p>` : "",
    control(c, nombre, cuentas, valores),
    "</div>",
  ].filter(Boolean).join("\n");
}

/**
 * La página de teléfono. **360 px de primera clase**: una columna, controles de 48 px de alto,
 * y cero JavaScript — las secciones opcionales se pliegan con `<details>`, que el navegador ya
 * sabe hacer. Sin JS no hay nada que pueda salir a buscar un recurso.
 *
 * @param opts `{etiqueta, cuentas, tarjetas, valores, borrador, recordatorio}`. `cuentas` son las etiquetas
 *   de las cuentas que EXISTEN en el modelo: `validarPrestacion` es fail-closed contra ellas,
 *   así que ofrecerlas como lista evita un callejón sin salida en su teléfono. Son ETIQUETAS,
 *   ni un peso. `valores` es el BORRADOR —lo que ella misma tecleó y no alcanzó a enviar—, y
 *   `borrador` es `{tipo:"guardado"|"recuperado", sello}` para el aviso de arriba.
 *   `recordatorio` es la lista de `recordatorioDeGastos(taxonomia).items` — la memoria contra
 *   el olvido, derivada de la taxonomía REAL. Vacía por default a propósito: si la taxonomía
 *   no se pudo leer, la sección va sin lista en vez de caer a un catálogo genérico inventado.
 */
export function paginaFormulario(opts = {}) {
  const { etiqueta, cuentas = [], titulo = "Tus ingresos y tus gastos fijos", limite = null,
    valores = {}, borrador = null, recordatorio = [] } = opts;
  const secciones = SECCIONES.map((s) => {
    const bloques = [];
    if (s.repetible) {
      // En un bloque repetible NADA es obligatorio: un bloque vacío es un bloque que no se usó,
      // y `required` en el bloque 4 le impediría enviar el formulario por no tener 4 tarjetas.
      const n = bloquesDeSeccion(s, opts);
      for (let i = 1; i <= n; i++) {
        bloques.push(
          `<div class="bloque"><h3>${esc(s.nombreBloque)} ${i}</h3>${s.campos.map((c) => campoHTML({ ...c, requerido: false }, nombreDeControl(s.id, c.nombre, i), cuentas, valores)).join("\n")}</div>`,
        );
      }
    } else {
      bloques.push(s.campos.map((c) => campoHTML(c, nombreDeControl(s.id, c.nombre), cuentas, valores)).join("\n"));
    }
    // EL RECORDATORIO va ARRIBA de los bloques y se IMPRIME, no se dibuja como casillas: el
    // encargo era "ayúdame a que no se me olvide", y 25 casillas no ayudan a recordar — cansan
    // hasta que el formulario se abandona. Ocho renglones se leen de un vistazo y dejan la
    // decisión (y el teclado) del lado de quien contesta. Sale de SU taxonomía; ver
    // `lib/recordatorio-gastos.mjs`.
    const lista = s.recordatorio && recordatorio.length
      ? `<div class="recuerdo"><p class="rtit">¿Se te olvida alguno? Suele haber:</p><ul>${
        recordatorio.map((r) => `<li>${esc(r.texto)}</li>`).join("")}</ul></div>`
      : "";
    const cuerpo = `<div class="cuerpo"><p class="intro">${esc(s.intro)}</p>${lista}${bloques.join("\n")}</div>`;
    // Una sección opcional que YA trae algo escrito se abre sola: plegada, el borrador
    // recuperado estaría ahí pero invisible, y ella lo daría por perdido otra vez. Todo control
    // lleva su sección de prefijo (`nombreDeControl`), así que el prefijo es la pregunta entera.
    const conAlgo = Object.keys(valores).some((k) => k.startsWith(`${s.id}.`));
    return `<details${s.abierta || conAlgo ? " open" : ""}><summary>${esc(s.titulo)}</summary>${cuerpo}</details>`;
  }).join("\n");

  // EL RELOJ, EN LA PANTALLA. El receptor se apaga solo, y hasta hoy ella no tenía forma de
  // saberlo: el capitán llenó el formulario, envió, y del otro lado ya no había nadie. Se
  // imprime la HORA LÍMITE (no una cuenta regresiva) porque la página no lleva un solo byte de
  // JavaScript, y una hora fija es cierta sin necesidad de correr nada. El reloj se reinicia
  // cuando esta página se carga, así que el límite impreso es el de ESTA visita.
  const aviso = limite
    ? `<p class="nota reloj">Tienes hasta las <strong>${esc(limite)}</strong> para enviarlo. Después, esta página deja de recibir y hay que pedirle al titular que la vuelva a abrir — <strong>lo que hayas guardado no se pierde</strong>.</p>`
    : "";

  // EL AVISO DEL BORRADOR. Se dice CUÁNDO se guardó, no sólo que se guardó: "lo que escribiste"
  // sin fecha no se distingue de lo de hace una semana, y un sueldo pudo cambiar en medio.
  const avisoBorrador = borrador
    ? (borrador.tipo === "no-guardado" ? `<p class="nota"><strong>No se pudo guardar lo que escribiste:</strong> la carpeta de datos está ocupada o cambió de lugar. Lo que tecleaste sigue aquí abajo; espera un momento y vuelve a presionar el botón.</p>` : borrador.tipo === "guardado" ? `<p class="nota">Guardado el <strong>${esc(borrador.sello)}</strong>. Puedes cerrar esta página y seguir después: lo que escribiste te va a estar esperando. <strong>Todavía no se ha enviado nada.</strong></p>` : `<p class="nota">Esto es lo que dejaste escrito el <strong>${esc(borrador.sello)}</strong>. Revísalo, complétalo y envíalo cuando lo tengas.</p>`)
    : "";

  return envolver({
    referente: REFERENTE_DE_PORTERO,
    titulo, encabezado: titulo,
    subtitulo: "Se guarda en la computadora de la casa. No sale de ahí.",
    cuerpo: `<p class="nota">Sólo las dos primeras preguntas son obligatorias. Lo que dejes en blanco queda como <strong>“no lo dijo”</strong>, nunca como cero. Y no hace falta terminarlo de un tirón: con <strong>“Guardar y seguir después”</strong> se queda lo que llevas escrito, aunque falten respuestas.</p>
${avisoBorrador}
${aviso}
<form method="post" action="/enviar">
<input type="hidden" name="etiqueta" value="${esc(etiqueta)}">
${secciones}
<button type="submit">Enviar</button>
<!-- GUARDAR SIN ENVIAR. formaction y formnovalidate son HTML de siempre, no JavaScript:
     el segundo es el que importa, porque sin él el navegador se negaría a guardar mientras
     falten las dos preguntas obligatorias — que es exactamente el momento en que ella se
     interrumpe y necesita guardar. Nada de esto entra al modelo: sólo al borrador. -->
<button type="submit" class="otra" formaction="/borrador" formnovalidate>Guardar y seguir después</button>
</form>
<p class="pie">Al enviar, esta página deja de funcionar: el receptor se apaga solo. Guardar no la apaga.</p>`,
  });
}

/** Página de acuse. Repite lo que se guardó en NOMBRES de campo, jamás en valores. */
export function paginaAcuse(plan, { borradorBorrado = false } = {}) {
  const items = plan.pasos
    .map((p) => `<li><strong>${esc(p.etiqueta)}</strong> — ${p.campos.length} dato(s) guardados</li>`)
    .join("\n");
  // Se DICE que el borrador se borró. Es el otro extremo de la promesa "esto se queda
  // esperándote": si nadie dice cuándo deja de estar en el disco, la promesa suena a que se
  // queda ahí para siempre — y con el sueldo de alguien adentro, eso no puede quedar implícito.
  const limpieza = borradorBorrado
    ? '<p class="pie">Lo que habías guardado a medias ya se borró de la computadora: ahora vive en el sistema.</p>'
    : "";
  return pagina("Listo", "Listo, ya quedó",
    "Se guardó en la computadora de la casa y el receptor ya se apagó. Esta página ya no responde.",
    `<p class="ok">✓</p><ul>${items}</ul>
${limpieza}<p class="pie">Si algo quedó mal, avísale a quien te pasó este enlace y lo vuelve a encender.</p>`);
}

const MENSAJES_RECHAZO = {
  "modalidad-ausente": "Falta decir si el monto es lo que te depositan o lo del contrato.",
  "modalidad-invalida": "La respuesta sobre el monto no se entendió. Escoge una de las dos opciones.",
  "monto-ausente": "Falta el monto mensual del sueldo.",
  "etiqueta-de-ingreso-ausente": "El formulario se abrió mal. Avísale a quien te pasó este enlace.",
};

/**
 * Los rechazos que llevan un DATO adentro (qué nombre se repitió, qué bloque se contradijo).
 * Van aparte porque no se pueden escribir de antemano: el mensaje sin el nombre —"hay dos
 * bloques repetidos"— obliga a leer los seis para encontrarlos.
 *
 * Leak-safe: lo que se devuelve es la ETIQUETA que ella misma tecleó y el número de bloque.
 * Ni un peso, la misma frontera que `resumenDePlan`.
 */
const MENSAJES_CON_DATO = [
  ["institucion-ausente:tarjeta:", (r) => `Falta el banco de “${r}”; sin él no se puede encontrar su estado de cuenta.`],
  ["etiqueta-repetida:", (r) => {
    const [queEs, ...resto] = r.split(":");
    return `Hay dos bloques de ${queEs} con el mismo nombre (“${resto.join(":")}”). Ponles nombres distintos: si se llaman igual, el segundo borra al primero.`;
  }],
  ["gasto-sin-clase:", (r) => `Falta decir qué pasa con el dinero de “${r}”: si se gasta o si se ahorra. Sin eso no se puede saber si ese dinero sigue siendo tuyo.`],
  ["horizonte-contradictorio:", (r) => `En “${r}” marcaste que no se acaba nunca y además pusiste un mes. Deja sólo una de las dos.`],
];

/** Traduce una categoría de rechazo a la frase que ella lee. */
export function mensajeDeRechazo(e) {
  if (MENSAJES_RECHAZO[e]) return MENSAJES_RECHAZO[e];
  for (const [prefijo, f] of MENSAJES_CON_DATO) if (e.startsWith(prefijo)) return f(e.slice(prefijo.length));
  return e;
}

function pagina(titulo, encabezado, subtitulo, cuerpo) {
  return envolver({
    referente: REFERENTE_DE_PORTERO,
    titulo, encabezado, subtitulo, cuerpo,
    css: `.ok{font-size:3rem;text-align:center;margin:.4em 0}
ul{padding-left:1.2em}li{margin:0 0 8px}
h2{font-size:1rem;margin:1.6em 0 .4em}`,
  });
}

// La vuelta al formulario. Es un enlace a este MISMO receptor, no el botón de atrás: el
// borrador ya guardó lo tecleado, así que volver por `/` lo re-dibuja entero y con certeza,
// mientras que "atrás" depende de que el navegador haya conservado el formulario — y cuando no
// lo conserva, se pierde justo lo que este arreglo existe para no perder.
const VOLVER = '<p><a class="volver" href="/">← Volver al formulario (está como lo dejaste)</a></p>';

/**
 * Rechazo ANTES de escribir: el plan ni se armó, así que "en el sistema no entró nada" es
 * cierto. Categorías traducidas, nunca valores. El receptor sigue encendido para que ella
 * corrija — y lo que tecleó quedó en el borrador, así que volver no le cuesta re-escribirlo.
 */
export function paginaRechazo(errores) {
  const items = errores.map((e) => `<li>${esc(mensajeDeRechazo(e))}</li>`).join("\n");
  return pagina("Falta algo", "Falta algo",
    "Al sistema no entró nada todavía, pero lo que escribiste quedó guardado: no lo tienes que teclear de nuevo.",
    `<ul>${items}</ul>\n${VOLVER}\n<p class="pie">El receptor sigue encendido, esperando.</p>`);
}

/**
 * ENVÍO A MEDIAS. Existe porque el caso apareció en la falsación (recibo 0104): el ingreso y
 * la tarjeta se escribieron y la prestación la rechazó un guard — y la página le decía "no se
 * guardó nada". Un instrumento que miente en la dirección que tranquiliza es peor que uno que
 * falla: ella habría vuelto a llenarlo todo creyendo que no había quedado nada.
 *
 * No se deshace lo escrito: `set-*` es incremental e idempotente, así que reenviar el
 * formulario corregido pisa lo mismo sin duplicar. Lo que hace falta es DECIRLO.
 */
export function paginaParcial(guardados, fallidos) {
  const li = (xs) => xs.map((x) => `<li>${esc(x)}</li>`).join("\n");
  return pagina(
    "Se guardó a medias", "Se guardó una parte",
    "Lo de abajo sí quedó. Lo otro no pasó las validaciones — vuelve al formulario, revísalo y envía otra vez (reenviar no duplica nada).",
    `<h2>Sí se guardó</h2><ul>${li(guardados)}</ul>
<h2>No se guardó</h2><ul>${li(fallidos)}</ul>
${VOLVER}
<p class="pie">El receptor sigue encendido, esperando.</p>`,
  );
}
