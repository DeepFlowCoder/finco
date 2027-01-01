// nombres-del-hogar — how a screen SAYS what the code keeps under an id. Pure: its only import is the pure date
// formatter (`fecha-palabras.mjs`), so a date reads the same on every screen.
//
// Una pantalla del capitán no muestra `gasto.cuidado-personal`, `mecanica.pago-deuda`, `local:3`
// ni `2026-05-14`: muestra «Cuidado personal», «Pago de tarjeta o préstamo», «tu regla #3» y
// «14 may». Este módulo es el ÚNICO lugar donde vive esa traducción; toda pantalla de la app local
// y el tablero del hogar la piden acá (recibo 0306). El id interno NO desaparece: la vista lo deja
// en `title=` (y en `value=` cuando es lo que viaja), así el capitán lo encuentra si lo busca.
//
// Formato, no juicio: nombrar no decide nada. Un id que este módulo no conoce se nombra por su
// forma (`gasto.algo-nuevo` → «Algo nuevo»), jamás se calla ni se muestra crudo.
//
// También vive aquí el NOMBRE de cada CIFRA (`NOMBRES_DE_CIFRA`, recibo 0308): una cifra, un nombre.

import { fechaCorta, mesCorto } from "./fecha-palabras.mjs";

// El historial sólo nombra vocabularios cerrados: nunca humaniza texto libre de un log.
export const NOMBRES_DEL_HISTORIAL = Object.freeze({
  accion: Object.freeze({ editar: "Editar", retirar: "Retirar", reactivar: "Reactivar", quitar: "Quitar", marcar: "Marcar", verificar: "Confirmar un dato", categorizar: "Categorizar", cargar: "Cargar", ordenar: "Ordenar", guardar: "Guardar", otro: "Otro acto registrado" }),
  entidad: Object.freeze({ tarjeta: "Tarjeta", prestamo: "Préstamo", cuenta: "Cuenta", ingreso: "Ingreso", prestacion: "Prestación", gasto_fijo: "Gasto fijo", evento: "Evento", meta: "Meta", seguro: "Seguro", regla: "Regla", etiqueta: "Etiqueta", modelo: "Registro del hogar", documento: "Documento", pago: "Pago", declaracion: "Plan del hogar", categorizacion: "Categorías", semana: "Tu semana", actividad: "Actividad provisional", comentario: "Comentario", suscripcion: "Suscripciones", "sin-registro": "Tipo sin registrar" }),
  quien: Object.freeze({ titular: "Titular", pareja: "Tu pareja", cfo: "Tu CFO", otra: "Otra persona registrada", "sin-registro": "Autor sin registrar" }),
  dispositivo: Object.freeze({ mac: "Mac", telefono: "Teléfono", laptop: "Laptop", otro: "Otro dispositivo", "sin-registro": "Dispositivo sin registrar" }),
  via: Object.freeze({ terminal: "Terminal", "app-local": "App de la Mac", hogar: "App del hogar", "sin-registro": "Vía sin registrar" }),
  resultado: Object.freeze({ guardado: "Guardado", "sin-cambios": "Sin cambios", "cambios-con-error": "Hubo cambios y un error", rechazado: "Sin cambios; terminó con error", "sin-detalle": "Resultado sin detalle" }),
});

/**
 * How the save notice and the change history name a writer that is not a household person (`personas-hogar.mjs` reserves
 * their ids): the CFO, the shared book finishing a save of its own that was cut off, and a writer the shared book could not name.
 */
export const NOMBRES_DE_QUIEN_GUARDA = Object.freeze({ cfo: NOMBRES_DEL_HISTORIAL.quien.cfo, hogar: "El libro compartido", desconocido: "Otra sesión" });

/** The words for a writer that is not a household person, or `null` for a person's id, even one the list does not hold. */
export const nombreDeQuienNoEsPersona = (quien) => (Object.hasOwn(NOMBRES_DE_QUIEN_GUARDA, quien) ? NOMBRES_DE_QUIEN_GUARDA[quien] : null);

// The devices the change history names (`historial-cambios.mjs`), as a sentence says them after «desde».
const DESDE_EL_DISPOSITIVO = Object.freeze({ mac: "la Mac", telefono: "el teléfono", laptop: "la laptop", otro: "otro dispositivo" });

/**
 * Where a save came from, as the save notice says it after the writer, with its leading space: «desde la Mac», and any other
 * device as the history names it, «desde otro dispositivo». The shared book's own save (`hogar`) comes from no person's
 * device, so it says none.
 */
export function desdeDondeGuarda(dispositivo) {
  if (dispositivo === "hogar") return "";
  return ` desde ${Object.hasOwn(DESDE_EL_DISPOSITIVO, dispositivo) ? DESDE_EL_DISPOSITIVO[dispositivo] : DESDE_EL_DISPOSITIVO.otro}`;
}

export function nombreDeHistorial(campo, id) {
  const tabla = Object.hasOwn(NOMBRES_DEL_HISTORIAL, campo) ? NOMBRES_DEL_HISTORIAL[campo] : null;
  return tabla && Object.hasOwn(tabla, id) ? tabla[id] : "Sin detalle";
}

/**
 * Los nombres que la forma del id no da (un acento, o una palabra de banco que no se entiende).
 * Los siete primeros son los del diseño «La mesa» (2026-10-08); los demás sólo ponen el acento.
 */
export const NOMBRES_DE_CATEGORIA = Object.freeze({
  "gasto.servicios": "Luz, agua y gas",
  "gasto.telecom": "Teléfono e internet",
  "gasto.msi-parcialidad": "Mensualidad a meses",
  "mecanica.msi-diferimiento": "Diferimiento a meses",
  "mecanica.pago-deuda": "Pago de tarjeta o préstamo",
  "mecanica.traspaso-propio": "Traspaso entre tus cuentas",
  "gasto.comisiones": "Comisiones del banco",
  "mecanica.pago-msi": "Mensualidad ya contada",
  "mecanica.pago-familiar": "Pago de un familiar",
  "gasto.educacion": "Educación",
  "gasto.manutencion": "Manutención",
  "ingreso.nomina": "Nómina",
  "sin-categoria": "Sin categoría",
});

/** Cómo se dice la familia de un comodín de filtro (`gasto.*`). */
const FAMILIAS = Object.freeze({ gasto: "gastos", ingreso: "ingresos", mecanica: "movimientos internos" });

const capital = (x) => x.replace(/^./, (c) => c.toUpperCase());

/** `gasto.cuidado-personal` → «Cuidado personal»; los de la tabla, con su nombre. */
export function nombreDeCategoria(id) {
  const s = String(id ?? "");
  if (Object.hasOwn(NOMBRES_DE_CATEGORIA, s)) return NOMBRES_DE_CATEGORIA[s];
  const comodin = s.match(/^([a-z]+)\.\*$/);
  if (comodin) return `todos los ${FAMILIAS[comodin[1]] ?? comodin[1]}`;
  return capital(s.replace(/^[a-z]+\./, "").replace(/-/g, " "));
}

/**
 * Los TIPOS en que se agrupa el menú de categorías (mockup «Categorizar», aprobado 2026-11-18;
 * recibo 0369), en este orden: cada uno junta las `clase` de `menuDeCategorias` (la necesidad de un
 * gasto, o el tipo de la categoría). La deuda y las mecánicas son movimientos de dinero, no consumo
 * que se recorte. Una clase que no está en ninguno va a «Otras»: se ofrece, jamás se calla.
 */
export const TIPOS_DE_CATEGORIA = Object.freeze([
  Object.freeze({ id: "necesario", nombre: "Necesario", clases: Object.freeze(["necesario"]) }),
  Object.freeze({ id: "recortable", nombre: "Recortable", clases: Object.freeze(["discrecional"]) }),
  Object.freeze({ id: "mixto", nombre: "Mixto", clases: Object.freeze(["mixto"]) }),
  Object.freeze({ id: "dinero", nombre: "Movimientos de dinero", clases: Object.freeze(["deuda", "mecanica"]) }),
  Object.freeze({ id: "ingreso", nombre: "Ingresos", clases: Object.freeze(["ingreso"]) }),
  Object.freeze({ id: "otras", nombre: "Otras", clases: Object.freeze([]) }),
]);

/** El tipo del menú al que va una `clase` (el de «Otras» si ninguno la nombra). */
export function tipoDeCategoria(clase) {
  return TIPOS_DE_CATEGORIA.find((t) => t.clases.includes(clase)) ?? TIPOS_DE_CATEGORIA.at(-1);
}

/** Un filtro de cola (`sin-categoria,gasto.*`) en palabras: «Sin categoría · todos los gastos». */
export function nombreDeFiltro(objetivo) {
  return String(objetivo ?? "").split(",").filter(Boolean).map(nombreDeCategoria).join(" · ");
}

/** Por qué una fila quedó en su categoría, en palabras. Un origen que no está acá se dice «otra capa». */
const NOMBRES_DE_ORIGEN = Object.freeze({
  taxonomia: "regla general",
  manual: "a mano",
  ambiguo: "regla dudosa",
  lado: "regla del otro lado",
  par: "par de traspasos",
  ligadura: "ligada a su compra a meses",
  "vivienda-mensual": "total de vivienda",
  "vivienda-mensual:resto": "resto de vivienda",
  anotacion: "gasto anotado", // I8: la categoría la declaró quien lo anotó
});

/**
 * El origen de una fila: «regla general» · «tu regla #n» (`local`, con su `regla` `local:<n>`) ·
 * «a mano» · «sin regla» (null, dicho). Recibe la fila (`{origen, regla}`).
 */
export function nombreDeOrigen({ origen = null, regla = null } = {}) {
  if (origen == null) return "sin regla";
  if (origen === "local") {
    const n = String(regla ?? "").match(/^local:(\d+)$/)?.[1];
    return n ? `tu regla #${n}` : "tu regla";
  }
  return Object.hasOwn(NOMBRES_DE_ORIGEN, origen) ? NOMBRES_DE_ORIGEN[origen] : "otra capa";
}

/** El id interno de un origen, para su `title=`: la regla si la hay, si no el origen; null si no hay. */
export function idDeOrigen({ origen = null, regla = null } = {}) {
  return origen === "local" && regla ? regla : origen;
}

// Re-exported: callers still import these two from here.
export { fechaCorta, mesCorto };

// ── el NOMBRE de cada cifra ─────────────────────────────────────────────────────────────────
//
// UNA CIFRA, UN NOMBRE (recibo 0308, hallazgo A6 de la auditoría UX): «disponible» nombraba dos
// números distintos (lo libre de la QUINCENA en el tablero y lo que el MES deja para pagos en «ya lo
// pagué») y «Sobra para deuda al mes» nombraba otros dos (el abono del plan con las mensualidades en
// el tablero, y el mismo sin ellas en el teléfono). Aquí no se calcula nada: cada clave nombra una
// cifra que YA existe en un modelo, y la pantalla que la dibuja pide su nombre por esa clave.
//
//   libre-quincena           `tablero.hoy_.diario.disponible` — el tope de la quincena menos lo
//                            gastado en ella (`rangoDiarioDeQuincena`).
//   pagos-mes                `ModeloPagos.veredicto.disponible` — lo declarado del mes, o lo que el
//                            plan calcula más el reintegro de las mensualidades con día; es lo que
//                            juzga «¿me alcanza?» (`planDeCortes`).
//   sobra-tras-mensualidades `ModeloPagos.plan.presupuesto.capacidad.a_deuda` — ingreso − necesario −
//                            mensualidades de préstamos − gasto libre conservado (`capacidadDeAbono`).
//   a-deudas-plan            `ModeloPagos.plan.escenarios[].a_deuda` — lo anterior MÁS las
//                            mensualidades: lo que el plan manda a deudas cada mes en los dos órdenes.
//   abono-mensual-extra      `ModeloPagos.plan.horizonte.supuestos[].valor` — el abono extra que
//                            supone la línea de tiempo: el declarado o, sin él, el que calcula el plan.

/** La tabla única: clave → nombre en minúscula (la pantalla lo capitaliza al empezar un renglón). */
export const NOMBRES_DE_CIFRA = Object.freeze({
  "libre-quincena": "para gastos libres esta quincena",
  "pagos-mes": "para pagar deudas este mes",
  "sobra-tras-mensualidades": "sobra al mes tras las mensualidades",
  "a-deudas-plan": "a deudas al mes en el plan",
  "abono-mensual-extra": "abono extra al mes",
  "apartados-mes": "apartados al mes",
  "apartados-ventana": "apartado de esta ventana",
  // Las cifras que «la cuenta, paso a paso» rehace en los plegables del tablero (recibo 0390).
  "disponible-ventana": "margen de esta ventana",
  "deuda-total": "deuda total hoy",
  "cambio-deuda": "cambio de tu deuda",
  "ingreso-mes": "ingreso del mes",
  "tope-libre-mes": "tope del gasto libre del mes",
  "colchon-previo": "colchón antes de acelerar",
  cobro: "cobro esperado",
});

/**
 * LA CUENTA, PASO A PASO (recibo 0390): el nombre de cada OPERANDO de una cuenta (`Traza` de
 * `pagos-contrato`, cuyas `CLAVES_DE_OPERANDO` un test cruza con estas claves). `de` marca los que
 * nombran UNA cosa del registro: su etiqueta va detrás («Deuda de Visa oro»).
 */
export const NOMBRES_DE_OPERANDO = Object.freeze({
  ingreso: "Ingreso del mes",
  "ingreso-de": "Ingreso de",
  necesario: "Gasto necesario",
  "libre-conservado": "Gasto libre que conservas",
  apartados: "Apartados del mes",
  "gasto-libre-promedio": "Gasto libre promedio",
  "tope-ventana": "Tope de esta ventana",
  "gastado-ventana": "Gastado en lo libre en esta ventana",
  "apartado-ventana": "Apartado de esta ventana",
  "saldo-de-gasto": "Saldo de tus cuentas de gasto",
  "deuda-de": "Deuda de",
  "deuda-hoy": "Deuda total hoy",
  "deuda-foto": "Deuda total de la primera foto",
  nivel: "el % de tu nivel",
  "fraccion-de-mes": "la parte del mes",
  "veces-que-cobras": "las veces que cobras al mes",
  "tope-del-nivel": "Tope del nivel, sin tus límites",
  "limites-propios": "Lo libre de tus límites frente a la propuesta",
  "necesario-medido": "Gasto necesario promedio, sin tus límites",
  "limites-en-lo-necesario": "Lo necesario de tus límites frente a la propuesta",
});

/** El nombre de un operando, con la etiqueta de su cosa si la nombra. */
export function nombreDeOperando(clave, etiqueta = null) {
  const n = NOMBRES_DE_OPERANDO[clave];
  if (!n) throw new Error(`nombres-del-hogar: [operando-desconocido] ${clave}`);
  return clave.endsWith("-de") && etiqueta ? `${n} ${etiqueta}` : n;
}

/** A dónde lleva un renglón de la cuenta (`DESTINOS_DE_PASO`): el texto del enlace. */
export const NOMBRES_DE_DESTINO = Object.freeze({
  gasto: "Ver los movimientos",
  ficha: "Abrir su ficha",
  bandeja: "Ver el estado de cuenta",
  registro: "Tu registro",
  presupuesto: "Plan",
});

/** De dónde salió una cifra, dicho en una palabra: su clase y su papel, jamás su id. */
export function origenDeCifra(c) {
  if (!c || c.estado === "sin-dato") return "sin dato";
  if (c.estado === "medido") return c.fuente === "estado-de-cuenta" ? `del estado de cuenta${c.periodo ? ` de ${mesCorto(c.periodo)}` : ""}` : "confirmado";
  if (c.estado === "declarado") return "lo dijiste tú";
  return "calculado";
}

/** El nombre de una cifra. Una clave que no existe es un error de programa, jamás un texto vacío. */
export function nombreDeCifra(clave, { mayuscula = false } = {}) {
  const n = NOMBRES_DE_CIFRA[clave];
  if (!n) throw new Error(`nombres-del-hogar: [cifra-desconocida] ${clave}`);
  return mayuscula ? n[0].toUpperCase() + n.slice(1) : n;
}

/** Las palabras de una carpeta de estados: banco y producto; una terminación, RFC o cuenta no sale. */
const palabrasDeCarpeta = (cuenta) => String(cuenta ?? "").split("/").filter((p) => p && p !== "_cuentas")
  .map((p) => p.replace(/[^\s]*\d[^\s]*/gu, "").replace(/[-_]+/g, " ").trim()).filter(Boolean);

/** Salud sólo nombra banco/producto: una terminación, RFC o cuenta en la carpeta no sale. */
export function nombreDeCuentaDeCobertura(cuenta, n) {
  const palabras = palabrasDeCarpeta(cuenta);
  return `Cuenta ${n}${palabras.length ? ` · ${palabras.join(" · ")}` : ""}`;
}

/**
 * «Bandeja y carga» (recibo 0429) nombra cada estado de cuenta por su carpeta, en palabras: `bbva` →
 * «BBVA», `santander/likeu` → «Santander · Likeu», `_cuentas/santander` → «Santander». Una sigla corta
 * (hasta cuatro letras) va en mayúsculas; lo demás, con mayúscula inicial. Sin palabras, «Cuenta».
 */
export function nombreDeCarpeta(cuenta) {
  const palabras = palabrasDeCarpeta(cuenta).map((p) => (/^\p{L}{2,4}$/u.test(p) ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)));
  return palabras.length ? palabras.join(" · ") : "Cuenta";
}

// ── «Tu registro» y la ficha (Altas PR 3, recibo 0312) ─────────────────────────────────────────
//
// La ficha nombra tres cosas que el código guarda con un id: la COSA (`prestamo`), cada DATO (la
// bandera de su `set-*`: `dia-pago`, `pago-minimo`) y cada PAPEL (la fuente: `estado-de-cuenta`).

/**
 * Cada cosa del registro: [singular, plural]. Las cinco de abajo no tienen ficha: las nombra «Los
 * Huecos» de la app (recibo 0319), que cierra un dato de cualquier cosa verificable.
 */
export const NOMBRES_DE_ENTIDAD = Object.freeze({
  tarjeta: Object.freeze(["Tarjeta", "Tarjetas"]),
  prestamo: Object.freeze(["Préstamo", "Préstamos"]),
  cuenta: Object.freeze(["Cuenta", "Cuentas"]),
  gasto_fijo: Object.freeze(["Gasto fijo", "Gastos fijos"]),
  evento: Object.freeze(["Compromiso con fecha", "Compromisos con fecha"]),
  ingreso: Object.freeze(["Ingreso", "Ingresos"]),
  prestacion: Object.freeze(["Prestación", "Prestaciones"]),
  seguro: Object.freeze(["Seguro", "Seguros"]),
});

/** `prestamo` → «Préstamo» (o «Préstamos» con `plural`). Uno que no está, por su forma. */
export function nombreDeEntidad(entidad, { plural = false } = {}) {
  const n = NOMBRES_DE_ENTIDAD[entidad];
  return n ? n[plural ? 1 : 0] : capital(String(entidad ?? "").replace(/[_-]/g, " "));
}

/**
 * Cada dato de una ficha, por su bandera: como lo pregunta la ficha. El mismo dato se llama distinto
 * según la cosa (el `monto` de un préstamo es lo que debes HOY; la `institucion` de una tarjeta es la
 * carpeta de sus estados y la de una cuenta, su banco).
 */
export const NOMBRES_DE_CAMPO = Object.freeze({
  tarjeta: Object.freeze({
    saldo: "Saldo hoy", limite: "Límite", tasa: "Tasa anual", corte: "Día de corte", pago: "Día límite de pago",
    msi: "Compras a meses", titular: "¿De quién es?", institucion: "Carpeta de sus estados de cuenta",
    cat: "CAT", "cat-supuesto": "Lo que dice el banco junto al CAT", "pago-minimo": "Pago mínimo",
  }),
  prestamo: Object.freeze({
    monto: "Saldo hoy", plazo: "Mensualidades que faltan", tasa: "Interés", titular: "¿De quién es?",
    institucion: "Carpeta de sus estados de cuenta", prioritaria: "Va primero", "dia-pago": "Día de pago", "pago-mensual": "Mensualidad del contrato",
  }),
  cuenta: Object.freeze({ saldo: "Saldo hoy", titular: "¿De quién es?", institucion: "Carpeta de sus estados de cuenta", "de-gasto": "La uso para gasto diario" }),
  // Los datos verificables de las cosas sin ficha (`CAMPOS` de `verificacion.mjs`), por su bandera.
  gasto_fijo: Object.freeze({
    monto: "Monto por pago", "clase-flujo": "Qué pasa con el dinero", "cuenta-destino": "Cuenta de destino",
    "dia-pago": "Día de pago", periodicidad: "Cada cuándo se paga", "mes-de-pago": "Mes de pago anual",
  }),
  evento: Object.freeze({ deadline: "Fecha" }),
  ingreso: Object.freeze({
    bruto: "Sueldo bruto", neto: "Sueldo neto", "periodicidad-pago": "Cada cuándo te pagan", "dia-pago": "Día de pago",
    "dia-pago-2": "Segundo día de pago", inicio: "Fecha de ingreso", "aguinaldo-dias": "Días de aguinaldo",
    "dias-vacaciones": "Días de vacaciones", "prima-pct": "Prima vacacional",
  }),
  prestacion: Object.freeze({ monto: "Monto", "pct-propia": "Tu aporte", "pct-patronal": "Aporte de la empresa" }),
  seguro: Object.freeze({
    prima: "Prima", "periodicidad-pago": "Cada cuándo se paga", "vigencia-hasta": "Vigente hasta",
    "suma-asegurada": "Suma asegurada", deducible: "Deducible", coaseguro: "Coaseguro",
  }),
});

/**
 * Cada PANEL o salida que un dato sostiene (las claves de `DEPENDENCIAS`, `verificacion.mjs`), como
 * lo dice una persona: «Los Huecos» de la app filtra por ellos (recibo 0319). El id va en `title=`.
 */
export const NOMBRES_DE_TABLERO = Object.freeze({
  "calendario-pagos": "Fechas de corte y de pago",
  "cortes-de-pago": "Lo que vence en cada corte",
  "estrategia-deuda:avalancha": "Orden de pago por interés",
  "estrategia-deuda:bola-de-nieve": "Orden de pago por saldo",
  "estrategia-deuda:utilizacion": "Cuánto usas de tus líneas",
  "deuda-total": "Deuda total",
  "tablero:deuda-tarjetas": "Deuda de tarjetas",
  "tablero:tabla-tarjetas": "Tabla de tarjetas",
  "tablero:patrimonio": "Lo que tienes en cuentas",
  "presupuesto:piso-caja": "Piso de caja del gasto diario",
  "tablero:vida": "Gastos fijos del mes",
  "tablero:prestamos": "Préstamos",
  "tablero:gestion-deuda": "Plan para salir de deudas",
  "pagos:veredicto": "¿Me alcanza este mes?",
  "pagos:ficha": "Ficha de cada tarjeta",
  "pagos:agenda": "Próximos pagos",
  "pagos:plan": "Plan de pagos",
  "seguros:cobertura": "Cobertura de tus seguros",
  "compromisos:seguros": "Primas de tus seguros",
  "(sin tablero)": "Ningún panel lo usa",
});

/** El nombre de un panel; uno que no está, por su forma (`tablero:algo-nuevo` → «Algo nuevo»). */
export function nombreDeTablero(id) {
  const s = String(id ?? "");
  if (Object.hasOwn(NOMBRES_DE_TABLERO, s)) return NOMBRES_DE_TABLERO[s];
  return capital(s.replace(/^[a-z-]+:/, "").replace(/[-_]/g, " "));
}

/** El nombre de un dato de una ficha (`prestamo`, `dia-pago` → «Día de pago»); uno que no está, por su forma. */
export function nombreDeCampo(entidad, bandera) {
  const n = NOMBRES_DE_CAMPO[entidad]?.[bandera];
  return n ?? capital(String(bandera ?? "").replace(/[_-]/g, " "));
}

/** Cada papel (la FUENTE de una marca), como lo dice una persona. `declarado` es lo de memoria. */
export const NOMBRES_DE_FUENTE = Object.freeze({
  "estado-de-cuenta": "Estado de cuenta",
  contrato: "Contrato",
  portal: "App o portal del banco",
  declarado: "De memoria",
  "recibo-nomina": "Recibo de nómina",
  "carta-oferta": "Carta oferta",
  poliza: "Póliza",
});

/** `estado-de-cuenta` → «Estado de cuenta» (o en minúscula, dentro de una frase). */
export function nombreDeFuente(fuente, { minuscula = false } = {}) {
  const n = NOMBRES_DE_FUENTE[fuente] ?? capital(String(fuente ?? "").replace(/-/g, " "));
  return minuscula ? n[0].toLowerCase() + n.slice(1) : n;
}

/** El cruce de la mensualidad del contrato contra la calculada (`cruceConContrato`). */
export const NOMBRES_DE_CRUCE = Object.freeze({
  coincide: "✓ coincide con la calculada",
  distinta: "⚠ no coincide con la calculada",
  "sin-contrato": "sin contrato: el tablero calcula la mensualidad",
  "sin-derivada": "sin mensualidad calculada con qué cruzarla",
});

/** El cruce dicho; uno que no está, tal cual. */
export function nombreDeCruce(estado) {
  return Object.hasOwn(NOMBRES_DE_CRUCE, estado) ? NOMBRES_DE_CRUCE[estado] : String(estado ?? "");
}

/**
 * POR QUÉ el tablero pide cada dato de una ficha (por su bandera), en una línea: lo que no puede
 * decirte sin él. Uno que no está se dice con la línea genérica.
 */
export const POR_QUE_SE_PIDE = Object.freeze({
  tarjeta: Object.freeze({
    saldo: "sin él, la tarjeta no entra a tu deuda total",
    limite: "sin él, no se mide cuánto usas de tu línea",
    tasa: "sin ella, el plan no sabe en qué lugar del orden de pago va",
    corte: "sin él, el tablero no sabe cuándo cierra su periodo",
    pago: "sin él, el tablero no te avisa cuándo vence",
    "pago-minimo": "sin él, el plan no sabe cuánto es lo menos que tienes que pagar este corte",
    cat: "sin él, no se compara con tus otras tarjetas",
  }),
  prestamo: Object.freeze({
    monto: "sin él, el préstamo no entra a tu deuda ni al orden de pago",
    tasa: "sin él, el plan no sabe en qué lugar del orden de pago va",
    plazo: "sin él, el tablero no puede calcular su mensualidad",
    "dia-pago": "sin día, va «sin fecha»: el tablero no te avisa cuándo toca",
    "pago-mensual": "sin ella, no hay contra qué cruzar la mensualidad que calculamos",
  }),
  cuenta: Object.freeze({
    saldo: "sin él, la meta que vive en esta cuenta no puede medir su avance",
  }),
});

/** Por qué se pide un dato; uno que no está, la línea genérica. */
export function porQueSePide(entidad, bandera) {
  return POR_QUE_SE_PIDE[entidad]?.[bandera] ?? "el tablero lo usa para calcular y no lo tiene";
}

/**
 * A DÓNDE SE MANDA un dato que falta de un préstamo, una tarjeta o una cuenta (Altas PR 4, recibo
 * 0313): a «Tu registro», jamás a un `set-*` de la terminal. El teléfono es de sólo lectura (D-4):
 * ahí no hay botón y la frase dice dónde.
 */
export const COMPLETALO = "complétalo en Tu registro";
export const COMPLETALO_EN_LA_MAC = `${COMPLETALO}, en la Mac`;
/** El botón que abre la ficha con el dato marcado. */
export const BOTON_COMPLETAR = "Completar";

// ── «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`, PR 6) ─────────────────────────
// Los catálogos cerrados del detector (`CONFIANZAS`), de las decisiones (`DECISIONES`,
// `ESTADOS_DE_DECISION`), de las comisiones (`CLASES_DE_COMISION`) y de la evidencia (`CUMPLE`),
// dichos como persona. Un test los cruza con sus módulos: un id nuevo sin nombre es rojo.

/** La confianza: punto + palabra (no es un semáforo: un solo color, la palabra manda). */
export const NOMBRES_DE_CONFIANZA = Object.freeze({ segura: "Segura", probable: "Probable", posible: "Posible" });
/** Qué dice cada nivel, en una línea («Cómo leer la confianza»). */
export const LECTURA_DE_CONFIANZA = Object.freeze({
  segura: "3 meses seguidos o más, un cobro por mes, mismo importe y día, y su categoría lo dice.",
  probable: "El patrón se cumple, pero la categoría no lo dice o apenas van 2 cobros.",
  posible: "Sin nombre legible o con importe que varía. No entra a las sumas: revísalo primero.",
});
/** Los tres radios de cada cargo: una suscripción se cancela; una comisión se quita. */
export const NOMBRES_DE_DECISION = Object.freeze({
  suscripcion: Object.freeze({ conservar: "Conservar", cancelar: "Cancelar", revisar: "Revisar" }),
  comision: Object.freeze({ conservar: "La acepto", cancelar: "La voy a quitar", revisar: "Revisar después" }),
});
/** El estado DERIVADO de una decisión, como se lee en su tarjeta. */
export const NOMBRES_DE_ESTADO_DE_DECISION = Object.freeze({
  "sin-decidir": "Sin decidir",
  conservar: "La conservas",
  "conservar-subio": "La conservas y subió de precio",
  "cancelar-esperando": "Cancelada · esperando tu próximo estado",
  "cancelar-confirmada": "Cancelada ✓ ya no cobra",
  "cancelar-sigue-cobrando": "La cancelaste y sigue cobrando",
  revisar: "La revisas después",
  huerfana: "Su cargo ya no está en tus estados",
});
/** Las clases de comisión del banco (`CLASES_DE_COMISION`). */
export const NOMBRES_DE_COMISION = Object.freeze({
  anualidad: "Anualidad", "pago-tardio": "Pago tardío", "manejo-de-cuenta": "Manejo de cuenta", cajero: "Cajero",
  "disposicion-de-efectivo": "Disposición de efectivo", sobregiro: "Sobregiro", otra: "Otra comisión",
});
/** El glifo de un criterio de la evidencia (`CUMPLE`): se dibuja con su palabra al lado. */
export const GLIFO_DE_CUMPLE = Object.freeze({ si: "✓", no: "✗", "sin-observar": "⊘" });

// ── «Bandeja y carga» (recibo 0429, pedido del capitán 2026-12-02) ───────────────────────────────
//
// Cada estado de cuenta en UN renglón con UNO de cuatro estados, y lo que le pasó en palabras: sin
// «ingesta», «bytes», «juez», «cuadre» como sustantivo, comandos ni rutas. El kebab del motivo queda
// en `data-` del renglón para quien lo busque; la pantalla dice POR QUÉ y QUÉ HACER.

export const NOMBRES_DE_ESTADO_DE_CARGA = Object.freeze({
  cargado: "Cargado", listo: "Listo para cargar", cargando: "Cargando…", "no-se-pudo": "No se pudo",
});

const SE_CARGARA_SOLO = "No tienes que hacer nada: queda guardado y se cargará cuando finco aprenda a leer este formato.";
const REVISALO = "Revísalo renglón por renglón contra tu estado.";

/**
 * Por qué no se pudo cargar un estado y qué hacer, por motivo (los del plan y los de la carga).
 * `corregir: true` = la salida es «Corregir un mes» (la pantalla pone el enlace con su cuenta y mes).
 */
export const POR_QUE_NO_SE_PUDO = Object.freeze({
  // Los del plan: lo detienen antes de intentarlo.
  "sin-periodo-en-el-nombre": { porque: "El nombre del archivo no dice de qué mes es.", haz: "Renómbralo con el mes (por ejemplo, 2026-03.pdf) y vuelve a esta página." },
  "legibilidad-desconocida": { porque: "No pudimos revisar si el PDF trae texto: a la Mac le falta una herramienta para leer PDF.", haz: "Avísale a quien mantiene finco." },
  "perfil-sin-lector-de-movimientos": { porque: "Todavía no sabemos leer los movimientos de este banco.", haz: SE_CARGARA_SOLO },
  "perfil-sin-asercion": { porque: "Todavía no sabemos leer el total de este estado, y sin él no podemos comprobar los movimientos.", haz: SE_CARGARA_SOLO },
  "dos-archivos-mismo-mes": { porque: "Hay dos archivos de este mes y no sabemos cuál es el bueno.", haz: "Quita de su carpeta el que sobra y vuelve a esta página." },
  "ya-hay-uno-con-capa-de-texto": { porque: "Ya hay otra versión de este mes que se lee mejor.", haz: "No tienes que hacer nada con este archivo." },
  "alias-ambiguo-al-acortar": { porque: "Dos carpetas tienen un nombre casi igual y podría cargarse en la cuenta equivocada.", haz: "Renombra una de las dos carpetas." },
  "alias-no-cabe-en-la-terminal": { porque: "El nombre de la carpeta es demasiado largo.", haz: "Renómbrala más corta." },
  // Los de la carga: se intentó y no entró (nada se guardó).
  "descuadre-contra-totales": { porque: "Los movimientos que leímos no suman el total que dice el estado, así que no guardamos nada.", haz: REVISALO, corregir: true },
  "anterior-no-encadena": { porque: "El saldo con el que empieza no coincide con el del mes anterior, así que no guardamos nada.", haz: REVISALO, corregir: true },
  "sin-asercion-posible": { porque: "No pudimos leer el total del estado, así que no guardamos nada.", haz: REVISALO, corregir: true },
  "estado-ya-ingerido": { porque: "Este estado ya estaba cargado.", haz: "No tienes que hacer nada." },
  "mes-congelado": { porque: "Ese mes ya está cerrado en tus cuentas, así que no lo cambiamos.", haz: "Si el estado anterior estaba mal, revísalo.", corregir: true },
  "ocr-demasiadas-paginas": { porque: "Este PDF de imagen tiene más páginas de las que un estado de cuenta suele tener, así que no lo leímos.", haz: "Revisa que sea el archivo correcto; si lo es, avísale a quien mantiene finco." },
  "ocr-pagina-demasiado-grande": { porque: "Una página de este PDF de imagen es mucho más grande que una hoja, así que no la leímos.", haz: "Revisa que sea el archivo correcto; si lo es, avísale a quien mantiene finco." },
  "ocr-dpi-excesivo": { porque: "La resolución pedida para leer la imagen es mayor de la que finco admite.", haz: "Inténtalo con una resolución menor." },
  "ocr-demasiado-disco": { porque: "Leer este PDF de imagen ocupaba demasiado espacio en el disco, así que se detuvo.", haz: "Revisa que sea el archivo correcto; si lo es, avísale a quien mantiene finco." },
  "ocr-sin-medidas": { porque: "No pudimos medir el tamaño de este PDF de imagen, así que no lo leímos.", haz: "Revisa que el archivo abra bien y vuelve a intentarlo." },
  // El texto del PDF trae palabras que la página no dibuja: no se carga solo. `ocr: true` = la pantalla ofrece «Leer por OCR».
  "texto-que-no-se-ve": { porque: "El texto de este PDF trae palabras que la página no muestra, así que no guardamos nada.", haz: "Léelo por OCR: lee lo que se ve en la página y el cuadre decide.", ocr: true },
  "tiempo-agotado": { porque: "Tardó demasiado y se detuvo; no guardamos nada.", haz: "Inténtalo otra vez con «Cargar sólo este»." },
  "carga-interrumpida": { porque: "La carga se interrumpió antes de terminar (¿se apagó finco?); no guardamos nada.", haz: "Inténtalo otra vez." },
});
const NO_SE_PUDO_POR_DEFECTO = Object.freeze({ porque: "No pudimos leerlo bien, así que no guardamos nada.", haz: REVISALO, corregir: true });

/** El porqué y el qué hacer de un motivo; uno que la tabla no conoce se dice con la salida general. */
export function porQueNoSePudo(motivo) {
  return POR_QUE_NO_SE_PUDO[motivo] ?? NO_SE_PUDO_POR_DEFECTO;
}

const movimientos = (n) => `${n} movimiento${n === 1 ? "" : "s"}`;

/** A load that entered typed (`verificacion: "explicable"`) is told in these same words by the load list and by the Estados result. */
export const DIFERENCIA_EXPLICADA = "No cuadran exacto con el total del estado, pero la diferencia es de un tipo conocido (como compras a meses) y queda marcada para revisarla.";

/**
 * Lo que salió de una carga que entró, en una frase: cuántos movimientos y si cuadran con el total del
 * propio estado (`verificacion` del acuse). Lo leído de una IMAGEN que cuadra confirma lo que lee igual
 * que un PDF de texto, así que no pide nada; uno que no cuadra del todo se dice y su saldo se pide confirmar.
 */
export function fraseDeResultado({ filas_nuevas: n = null, verificacion = null, via = null } = {}) {
  const leimos = n == null ? "Se cargó." : n === 0 ? "Se cargó, sin movimientos nuevos." : `Leímos ${movimientos(n)}`;
  const cierre = n == null || n === 0 ? "" : ".";
  const comparacion = {
    cuadra: n ? `Leímos ${movimientos(n)} y ${n === 1 ? "cuadra" : "cuadran"} con el total del estado.` : `${leimos} Cuadra con el total del estado.`,
    explicable: `${leimos}${cierre} ${DIFERENCIA_EXPLICADA}`,
    "sin-verificar": `${leimos}${cierre} Todavía no podemos compararlos con el total de este estado: revísalos.`,
  }[verificacion] ?? `${leimos}${cierre}`;
  return via === "ocr" && verificacion !== "cuadra" ? `${comparacion} Lo leímos de una imagen: confirma el saldo con tu estado.` : comparacion;
}

/** Lo que la pantalla de carga dice cuando un acto se niega (el kebab va en `data-hueco`). */
export const AVISOS_DE_CARGA = Object.freeze({
  "simulacion-caducada": "Algo cambió desde que abriste esta página (un archivo o tus cuentas), así que no se cargó nada. Revisa la lista y vuelve a pulsar el botón.",
  "escritura-en-curso": "Ya se está guardando otro cambio. Espera a que termine y vuelve a intentarlo.",
  "carga-en-curso": "Ya se está cargando algo. Espera a que termine y vuelve a intentarlo.",
  "cargar-no-esta": "Ese estado de cuenta ya no está listo para cargar (quizá ya se cargó o cambió). Revisa la lista.",
  "nada-que-cargar": "No hay ningún estado de cuenta listo para cargar.",
  "plan-ilegible": "No pudimos revisar tus estados de cuenta en este momento. Vuelve a abrir esta página.",
  "tiempo-agotado": "Revisar tus estados de cuenta tardó demasiado. Vuelve a abrir esta página.",
  "acuse-ilegible": "No pudimos confirmar qué pasó. Vuelve a abrir esta página antes de intentarlo otra vez.",
  "nada-que-mover": "Ningún PDF de tu bandeja se pudo acomodar con certeza; abajo dice por qué.",
  "ordenar-rechazo": "No se pudieron acomodar los PDF en su carpeta; no se movió nada.",
  "corte-invalido": "El día de corte es un número del 1 al 31.",
  "archivo-fuera-de-la-carpeta": "Ese archivo no está en la carpeta de tus estados de cuenta, así que no se cargó.",
  "libro-mas-nuevo-que-el-codigo": "Tus cuentas se guardaron con una versión más nueva de finco. Actualiza finco antes de cargar.",
  "peticion-incompleta": "Faltó un dato al pulsar el botón. Vuelve a abrir esta página e inténtalo otra vez.",
});
const AVISO_DE_CARGA_POR_DEFECTO = "Algo no salió bien y no se cargó nada. Vuelve a abrir esta página.";

/** El aviso de una negativa de la pantalla de carga; una que la tabla no conoce, con el general. */
export const avisoDeCarga = (motivo) => AVISOS_DE_CARGA[motivo] ?? AVISO_DE_CARGA_POR_DEFECTO;
