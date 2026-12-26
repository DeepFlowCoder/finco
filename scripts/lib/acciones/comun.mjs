// acciones/comun — lo que comparten las acciones de la categorización (SPEC-app-local§2 y §5).
//
// UN ACTO = `{ver, simular, aplicar}`, y la terminal y la pantalla llaman a las MISMAS tres
// funciones en el mismo orden: el CLI conserva sólo su pregunta y la pantalla sólo su `<form>`.
// Este módulo tiene las tres piezas que todas las acciones repiten y que, escritas dos veces,
// terminarían diciendo dos cosas del mismo hecho:
//
// 1. LOS INSUMOS (`armarInsumos`, `leerLedger`): qué leyó la acción y la HUELLA de cada archivo
//    del capitán en el momento de leerlo. Cada CLI los arma con sus propios mensajes de error (son
//    su contrato con la terminal); la acción sólo recibe lo ya validado.
// 2. LA COMPOSICIÓN (`componer`): la MISMA de `categorizar` (`categorizarLedger`, cuatro capas), con
//    la fila entera al lado de su categoría y su ORIGEN. Una acción que simulara con otra
//    composición mostraría un efecto que la escritura no produce.
// 3. EL PLAN Y SU TOKEN (`armarPlan`, `aplicarPlan`). `simular` no escribe: devuelve un PLAN con lo
//    que escribiría (`escrituras`: ruta, huella de lo que había, valor nuevo), lo que exige una
//    respuesta más del capitán (`huecos`, p. ej. el robo que pide un segundo «sí») y su TOKEN, el
//    sha256 de todo eso más el efecto medido. `aplicar` NO DECIDE NADA: compara el token que el
//    capitán vio con el del plan recién simulado (distinto ⇒ `simulacion-caducada`, nada escrito),
//    exige la respuesta de cada hueco (`falta-segundo-si`), vuelve a medir la huella de cada
//    archivo (si alguien lo escribió en el medio ⇒ `simulacion-caducada`) y recién entonces escribe
//    por `json-privado`. Es el token de revisión del recibo 0112 y la huella del documento de
//    0171/0172 aplicados al PLAN: un hecho, un guard.
//
// PURO salvo `aplicarPlan` (escribe por el `io` que recibe; por default, el disco) y `leerLedger`
// (lee un ledger ya abierto, jamás escribe). Nada de acá imprime.

import { createHash } from "node:crypto";
import { leerTransacciones, leerMovimientosParaEstructura, convencionesPorInstitucion, leerDetallesDeTransferencia, leerTerminaciones, leerParticipantes } from "../ledger.mjs";
import { categorizarLedger } from "../categorizacion-ledger.mjs";
import { textoDeJson, shaDeTexto, shaDeArchivo, escribirJsonPrivado } from "./json-privado.mjs";
import { conEscritura, ultimoAutor, textoDeConflicto } from "../escritura-real.mjs";
import { MOTIVO_ESQUEMA, GLOSA_ESQUEMA } from "../guardia-esquema.mjs";
import { GLOSAS_DE_FORMULARIO } from "../recepcion-pdf.mjs";

/** El disco de verdad. Las pruebas pueden pasar otro `io` con la misma forma. */
export const IO_DISCO = Object.freeze({ shaDeArchivo, escribirJsonPrivado });

// Los motivos con que una acción se NIEGA, con su glosa (huecos como DATO: el kebab viaja y la
// glosa es la de esta tabla, la misma para la terminal y para la pantalla).
export const GLOSAS_DE_ACCION = Object.freeze({
  [MOTIVO_ESQUEMA]: GLOSA_ESQUEMA,
  "semana-ilegible": "no se pudo componer tu revisión semanal; no se guardó nada",
  "revision-no-esta": "esa revisión ya no existe en tu bitácora; vuelve a Tu semana",
  "respuesta-invalida": "elige hecho, después o no y escribe una sola línea de por qué",
  "semana-rechazo": "no se pudo guardar la revisión; vuelve a abrir Tu semana",
  "cfo-no-deshecho": "no se pudo deshacer: lo que hizo tu CFO ya cambió o su historial no verifica; no se tocó nada",
  "export-invalido": "pega el CSV completo, incluida su cabecera; admite hasta un megabyte",
  "actividad-rechazo": "el export no pudo cargarse: revisa que las tarjetas se reconozcan con sus estados ya cargados",

  "csv-no-resuelve": "el CSV del banco no resuelve la diferencia de este mes: no se corrigió ni se ingirió nada",
  "sin-cuadrar-sin-motivo": "para cargarlo sin cuadrar escribe tu razón (al menos 10 caracteres): es lo que deja la decisión auditable",
  "sin-cuadrar-no-aplica": "este mes no tiene una diferencia que cargar sin cuadrar: o ya cuadra, o su cuadre no se puede medir",
  "simulacion-caducada": "lo simulado ya no es lo que hay: el archivo o tus movimientos cambiaron después de simular, y no se escribió nada; vuelve a simular",
  "escritura-en-curso": "otra sesión está guardando un cambio; espera a que termine y vuelve a simular",
  "falta-segundo-si": "esta regla le quita movimientos a otra categoría o deja alguno sin categoría: guardarla pide un segundo «sí» explícito",
  "plan-invalido": "no hay un plan simulado que aplicar",
  "ingreso-rechazado": "el ingreso no cumple lo que el plan necesita: nada se escribió",
  "ingreso-rechazado-por-la-puerta": "el registro se negó a guardar el ingreso (la misma puerta que usa la app en todas partes): nada se escribió; revisa los datos",
  "grupo-cambio": "ese grupo ya no está entre los pendientes (otra respuesta o la pantalla lo cambiaron)",
  "fila-no-esta": "esa fila ya no está en la cola (ya se marcó, o tus movimientos cambiaron)",
  "no-partible": "ninguno de sus movimientos trae otra palabra después de la cabeza: no se puede partir",
  "sin-regla": "sus movimientos no comparten un texto: no hay regla posible, sólo se puede saltar",
  "regla-invalida": "la regla no entra (ver los motivos)",
  "no-guardada": "no le daría categoría a ningún movimiento (otra capa decide esas filas): no se guarda",
  "no-resuelve": "la elección no resuelve el mes: no se escribe nada",
  "sin-vivienda": "no hay una regla de vivienda mensual declarada",
  "mes-ya-no-ambiguo": "ese mes no es un mes AMBIGUO de vivienda",
  "mes-no-solo-transferencia": "el mes difiere también en los retiros: elegir una transferencia no lo resuelve",
  "regla-fuera-de-rango": "no hay una regla con ese número",
  "nada-que-quitar": "no hay nada que quitar",
  // lo TECLEADO de una regla o de la vivienda (recibo 0335): la terminal y la pantalla lo leen igual
  "total-invalido": "el total al mes es un monto en pesos, positivo (p. ej. 1234.50)",
  "tolerancia-invalida": "la tolerancia es un monto en pesos, 0 o más (vacía = la de siempre)",
  "importe-invalido": "un importe no es un monto en pesos positivo (p. ej. 1234.50)",
  "sin-debito": "el libro no tiene ninguna cuenta de débito: elige las carpetas a mano",
  "sin-carpetas": "elige al menos una carpeta",
  // el NOMBRE PROPIO (recibo 0329): se ata a un participante del modelo
  "sin-participantes": "el modelo no tiene participantes (la entrevista los registra): no hay de quién sea el nombre",
  "participante-requerido": "el modelo tiene varios participantes: di de quién es el nombre",
  "participante-inexistente": "esa etiqueta no es un participante del modelo",
  // la PREGUNTA de una cola (qué filas se pidieron), juzgada por `reclasificar.validarFiltros`
  "categoria-desconocida": "el filtro nombra categorías que no existen: una lista vacía se leería como «no hay nada que revisar»",
  "lado-invalido": "el lado es `cargo` o `abono`",
  "convencion-invalida": "la convención es `deuda` (tarjetas y préstamos) o `activo` (cuentas)",
  "mes-invalido": "un mes se escribe AAAA-MM",
  "ventana-al-reves": "la ventana empieza después de terminar",
  "acota-sin-marcar": "desde, hasta y el texto acotan la cola de MARCAR, no otra",
  "marcar-y-vivienda": "marcar en lote y marcar la vivienda de un mes son dos colas distintas: una por vez",
  "marcar-destino-invalido": "marcar necesita una categoría de la taxonomía (no la de «sin categoría»)",
  "marcar-rechazado": "la cola de marcar se negó (ver el detalle)",
  // las ETIQUETAS (beneficiario · atribución, acto `etiquetas`): la pregunta y la respuesta
  "etiqueta-invalida": "las etiquetas son: beneficiario `padres`; atribución `propia` o `hermano` (sin asignar = quitarla). Otra palabra no entra",
  "limite-invalido": "el límite es un entero mayor que cero",
  "propuesta-cambio": "esa propuesta ya no está (tus movimientos o tus archivos cambiaron): vuelve a ver las propuestas",
  // las propuestas del asesor: el sobre firmado y la puerta declarada son parte del acto
  "sin-clave": "esta app no puede comprobar que la propuesta viene de tu asesor, así que no se simula ni se aplica; pide a quien mantiene la app que revise la clave del asesor",
  "propuesta-alterada": "esta propuesta cambió después de que tu asesor la mandó, así que no se simula ni se aplica; pídele que la mande de nuevo",
  "cifra-vacia": "la propuesta pide una cifra, pero no se capturó un valor para ese campo",
  "sin-puerta": "la propuesta no declara una puerta de mantenimiento que pueda ejecutar la app",
  "puerta-rechazo": "la puerta de mantenimiento se negó (ver su acuse)",
  // el HIJO (`categorizar`) de la acción `aplicar`
  "tiempo-agotado": "el proceso hijo pasó su techo de tiempo y se mató: no se sabe si terminó de escribir; vuelve a simular",
  "acuse-ilegible": "el proceso hijo no dejó un acuse legible: no se afirma nada de lo que hizo",
  "categorizar-rechazo": "categorizar se negó (ver su motivo)",
  "ingesta-rechazo": "ingesta-pdf se negó (ver su motivo): no se afirma nada escrito",
  "recorte-fallido": "no se pudo rasterizar ese renglón del PDF; la imagen no se guardó en ningún lado",
  // P4 «Bandeja y carga» (PR 6): `ordenar-estados` y `cargar`/`ingesta-pdf` como hijos
  "ordenar-rechazo": "ordenar-estados se negó (ver su motivo): no se movió nada",
  // I4 «Tus estados de cuenta» (recibo 0392): el formulario de archivos y el lote.
  ...GLOSAS_DE_FORMULARIO,
  "nada-que-incorporar": "ningún documento de este lote se puede llevar a su carpeta: mira abajo por qué se queda cada uno",
  "nada-que-mover": "ningún PDF de la bandeja se puede clasificar con certeza: no hay nada que mover",
  "plan-ilegible": "el plan de carga no se pudo leer (ver su código): no se cargó nada",
  "nada-que-cargar": "el plan no ofrece ningún documento de capa de texto para cargar hoy",
  "cargar-no-esta": "ese documento ya no está en el plan por esa vía (se cargó, cambió debajo o es de la otra vía): vuelve a ver el plan",
  "carga-en-curso": "ya hay una carga corriendo (una ingesta a la vez): espera su acuse y vuelve a intentar",
  "corte-invalido": "el día de corte es un número del 1 al 31 (vacío = sin día de corte)",
  // P2 «Corregir un mes» (recibo 0338)
  "peticion-incompleta": "a la petición le falta un dato que el formulario siempre manda: recarga la página",
  "modo-desconocido": "esa causa no es una de las cinco cerradas del carril manual: no se agregó nada",
  "fila-sin-huella": "ese renglón llegó sin la huella de su documento: vuelve a abrir el mes desde la pantalla",
  "csv-vacio": "no llegó el contenido del CSV: pega el CSV que el banco publica del mismo mes",
  "csv-no-resuelve": "con ese CSV el mes no cuadra exacto contra los totales impresos (ver su motivo): nada se escribió",
  // I3 «espera durable» (recibo 0389): la revisión de un documento, guardada y retomable
  "revision-cambio": "otra pestaña cambió esta revisión después de que la abriste: no se guardó nada. Lo que ves ya es lo que hay ahora",
  "revision-de-otra-lectura": "esta revisión se hizo sobre otra lectura del documento (cambió el lector o la base): sus correcciones no se aplican. Descártala para empezar con la de hoy",
  "revision-documento-no-esta": "esa revisión ya no está en espera (se descartó o el mes ya entró)",
  "revisiones-ilegibles": "el archivo de revisiones en espera no se puede leer: no se escribió nada para no perder lo que guarda",
  // «ya lo pagué» (SPEC-finanzas§pago-hecho, acto `pagos-hechos`)
  "modelo-ilegible": "no se pudo armar el modelo de pagos desde tus movimientos: no se puede simular ni marcar",
  "deuda-cambio": "esa deuda ya no está entre lo por pagar (el modelo cambió): vuelve a la lista",
  "pago-rechazado": "la marca no entra (ver los motivos): nada se escribió",
  "monto-sin-dato": "el modelo no tiene ese monto: elige el tipo «otro» y tecléalo",
  "marca-duplicada": "ya hay una marca viva idéntica (misma deuda, fecha y monto): el pago no se cuenta dos veces",
  "marca-cambio": "esa marca ya no está viva (se retiró, o tus movimientos cambiaron): vuelve a la lista",
  // las SUSCRIPCIONES y comisiones (acto `recurrentes`, SPEC-app-local§suscripciones PR 5)
  "recurrente-cambio": "ese cargo ya no es el que viste (llegó otro cobro, o el libro cambió): no se guardó nada; vuelve a ver la lista",
  "recurrentes-ilegibles": "el archivo de tus decisiones sobre suscripciones no se puede leer: no se escribió nada para no perder lo que guarda",
  "etiquetas-ilegibles": "el archivo de etiquetas no se puede leer: no se compone nada sobre él",
  // «Tu registro» (Altas PR 2, acto `registro`): las categorías de cada error, en `GLOSAS_DE_REGISTRO`
  "registro-rechazado": "la ficha no se guarda (ver los motivos de cada dato): nada se escribió",
  "marca-no-escrita": "el valor se guardó pero alguna marca de su papel no: ese dato queda SIN ✓ (vuelve a confirmarlo)",
  // La ficha que se pidió ya no está (la usan el despacho y el acto `dato`).
  "ficha-no-esta": "esa ficha ya no está en tu registro (se retiró o cambió debajo): vuelve a Tu registro",
  // I5 (acciones/dato.mjs): un dato entre dos fuentes.
  "resolucion-caducada": "ese dato ya no está en la diferencia que viste (otro papel o respuesta llegó en medio): nada se escribió; vuelve a mirarlo",
  "solicitud-ya-pedida": "ya pediste que este dato se lea de un documento: sigue esperando, no se pide dos veces",
  "dato-no-resoluble": "ese dato no se resuelve entre fuentes desde aquí",
  "acto-invalido": "eso no es algo que se pueda hacer con un dato (usar el documento, mantener tu respuesta o pedir que se lea)",
  // dar de baja desde la ficha (Altas PR 5, acto `baja`): las categorías, en `GLOSAS_DE_BAJA`
  "baja-rechazada": "la baja no se hace (ver el motivo): nada se escribió",
  "baja-rechazo": "la terminal se negó a darla de baja (volvió a juzgarla y no pasó): no se afirma nada escrito; vuelve a simular",
  // registrar un refinanciamiento (acto `refinanciar`, recibo 0402): las categorías, en `GLOSAS_DE_REFINANCIAMIENTO`
  "refinanciamiento-rechazado": "el refinanciamiento no se registra (ver los motivos): nada se escribió",
  "refinanciamiento-incompleto": "el préstamo quedó dado de alta, pero no todas las tarjetas se marcaron como liquidadas: deshazlo desde esta pantalla y vuelve a registrarlo",
  "deshacer-incompleto": "no todo se deshizo (ver cuáles): lo que sí se retiró queda como historia; vuelve a simular",
  "quitar-borra": "quitarla la saca de tu registro y borra sus filas y sus marcas de papel: no se deshace con un clic. Guardarlo pide un segundo «sí» explícito",
  // «Los Huecos» de la app (D-8, acto `huecos`, recibo 0319): cerrar un dato por su identidad
  "sin-modelo": "tu registro todavía no tiene el modelo del hogar: no hay ningún dato que verificar",
  "huecos-ilegible": "no se pudieron leer los datos por verificar desde tus movimientos (sólo lectura; nada se escribió)",
  "hueco-no-esta-abierto": "ese dato ya no está por verificar: se cerró, o la cosa cambió debajo. La lista que ves ya es la de ahora",
  "via-cambio": "ese dato ya no se cierra por ese camino (algo cambió debajo de la pantalla): vuelve a la lista",
  "identidad-incompleta": "a la petición le falta qué cosa, qué nombre, qué dato o por qué camino: un dato se nombra entero",
  "via-desconocida": "ese camino no existe (confirmar · escribir · leer del documento)",
  "senalar-sin-documento": "para leerlo del documento hace falta el archivo y el renglón que elegiste",
  "senalar-sin-huella": "falta la huella del documento: no se escribe un renglón sin saber de qué archivo salió. Vuelve a abrirlo y elige otra vez",
  "documento-cambio": "el documento cambió desde que elegiste: ese renglón ya no es el mismo y no se escribió nada. Vuelve a abrirlo y elige otra vez",
  "documento-ilegible": "no se pudo leer ese archivo para medir su huella (¿se movió o se borró?)",
  "documento-sin-lectura": "no se pudo leer ese documento (ver el motivo): nada se escribió",
  "archivo-fuera-de-la-carpeta": "ese archivo no es de la carpeta de esta cosa: sólo se leen los que la pantalla ofrece",
  "cierre-rechazado": "ese dato no se guarda así (ver el motivo): nada se escribió",
  "cierre-fallido": "el carril de escritura rechazó el paso: no se afirma nada escrito; vuelve a la lista y mira el dato",
  // «Búscalo en tu estado» (D4, acto `buscar-en-estado`, recibo 0427)
  "campo-no-buscable": "ese dato no se busca en tu estado desde aquí: sólo el pago mínimo",
  "sin-estado-cargado": "no encuentro en su carpeta ningún estado de cuenta ya cargado de esta tarjeta: primero trae y carga su estado",
  "sin-ancla": "ese renglón no sirve para aprender dónde imprime tu banco el pago mínimo (no lo identifica de forma única): elige otro, o anótalo desde la app de tu banco. No se escribió nada",
  "lectura-dudosa-no-confirmada": "ese valor se leyó por OCR con poca confianza: confirma que coincide con lo impreso antes de guardarlo",
  // fijar el nivel del plan desde el tablero (D-9, acto `nivel`): las categorías, en `GLOSAS_DE_NIVEL`
  "nivel-rechazado": "el nivel no se fija (ver el motivo): nada se escribió",
  "nivel-rechazo": "la terminal se negó a guardar el nivel (volvió a juzgarlo y no pasó): no se afirma nada escrito; vuelve a simular",
  // «Usar este escenario» (acto `escenario`, recibo 0331): las categorías, en `GLOSAS_DE_ESCENARIO`
  "escenario-rechazado": "el escenario no se guarda (ver el motivo): nada se escribió",
  "escenario-rechazo": "la terminal se negó a guardar una declaración del escenario (volvió a juzgarla y no pasó): sólo quedó escrito lo que dice el acuse; vuelve a simular",
  // los LÍMITES por categoría desde «Tu presupuesto» (acto `limites`): las categorías, en `GLOSAS_DE_LIMITES`
  "limite-rechazado": "el límite no se guarda (ver el motivo): nada se escribió",
  "limite-rechazo": "la terminal se negó a guardar un límite (volvió a juzgarlo y no pasó): sólo quedó escrito lo que dice el acuse; vuelve a simular",
});

/** JSON con las claves ORDENADAS, a cualquier profundidad: dos objetos iguales firman igual. */
export function estable(valor) {
  if (Array.isArray(valor)) return `[${valor.map(estable).join(",")}]`;
  if (valor && typeof valor === "object") {
    return `{${Object.keys(valor).sort().map((k) => `${JSON.stringify(k)}:${estable(valor[k])}`).join(",")}}`;
  }
  return JSON.stringify(valor ?? null);
}

const sha = (t) => createHash("sha256").update(t).digest("hex");

/**
 * Lo que una acción necesita del ledger, leído UNA vez: las dos vistas de cada fila (`texto` sin
 * montos, `movimientos` sin descripción), las convenciones, el DESTINO de las transferencias de
 * salida (`detalles` y las `tarjetas` que imprimen tus estados, recibo 0328), y la UNIÓN (`base`)
 * para lo que compara importes o muestra la fila entera. Una fila de SALIDA con destinatario lleva su
 * `beneficiario` en `base` (la sesión de grupos lo agrupa; sólo la PANTALLA lo dibuja); una ENTRADA
 * lleva a quien la mandó como `remitente` (recibo 0332): no es un destinatario y no se agrupa.
 * `participantes`
 * son las ETIQUETAS del modelo (el nombre del hogar, recibo 0329): en memoria, jamás a una salida.
 */
export function leerLedger(db) {
  const texto = leerTransacciones(db);
  const movimientos = leerMovimientosParaEstructura(db);
  const convenciones = convencionesPorInstitucion(db);
  const detalles = leerDetallesDeTransferencia(db);
  const tarjetas = leerTerminaciones(db);
  const participantes = leerParticipantes(db).map((p) => p.nombre);
  const porId = new Map(movimientos.map((m) => [m.id, m]));
  const benef = new Map(detalles.filter((d) => d.beneficiario && d.lado !== "entrada").map((d) => [d.id, d.beneficiario]));
  const remit = new Map(detalles.filter((d) => d.beneficiario && d.lado === "entrada").map((d) => [d.id, d.beneficiario]));
  const base = texto.map((t) => ({
    ...porId.get(t.id), ...t,
    ...(benef.has(t.id) ? { beneficiario: benef.get(t.id) } : {}),
    ...(remit.has(t.id) ? { remitente: remit.get(t.id) } : {}),
  }));
  return { texto, movimientos, convenciones, detalles, tarjetas, participantes, base };
}

/**
 * Los insumos de una acción. `local` es el archivo de reglas YA validado (o `localVacio()`),
 * `store` los overrides (o null), `sesion` la de grupos (o null), `etiquetas` el store de
 * etiquetas manuales (o null). `rutas` y `shas` son las de los
 * archivos que la acción puede escribir: la huella es la de lo que se leyó.
 */
export function armarInsumos({ tax, local, store = null, sesion = null, ledger = null, rutas = {}, shas = {}, hoy, etiquetas = null }) {
  return {
    tax, local, store, sesion, ledger, hoy, etiquetas,
    reglasLocales: Array.isArray(local?.reglas) ? local.reglas : [],
    viviendaMensual: local?.vivienda_mensual ?? null,
    cuentasPropias: Array.isArray(local?.cuentas_propias) ? local.cuentas_propias : [],
    nombresPropios: Array.isArray(local?.nombres_propios) ? local.nombres_propios : [],
    rutas: { local: null, store: null, sesion: null, ...rutas },
    shas: { local: null, store: null, sesion: null, ...shas },
  };
}

/**
 * LA composición del ledger (la de `categorizar`), con lo que se le cambie encima. Devuelve el
 * resultado de `categorizarLedger` y las filas enteras con su `categoria`, su `origen` y su `regla`.
 */
export function componer(insumos, { reglasLocales, viviendaMensual, store, cuentasPropias, nombresPropios, detalleVivienda = false } = {}) {
  const L = insumos.ledger;
  const comp = categorizarLedger({
    texto: L.texto,
    movimientos: L.movimientos,
    tax: insumos.tax,
    reglasLocales: reglasLocales ?? insumos.reglasLocales,
    viviendaMensual: viviendaMensual === undefined ? insumos.viviendaMensual : viviendaMensual,
    convenciones: L.convenciones,
    store: store === undefined ? insumos.store : store,
    detalles: L.detalles ?? [],
    tarjetas: L.tarjetas ?? [],
    cuentasPropias: cuentasPropias ?? insumos.cuentasPropias ?? [],
    nombresPropios: nombresPropios ?? insumos.nombresPropios ?? [],
    participantes: L.participantes ?? [],
    detalleVivienda,
  });
  const porId = new Map(comp.asignaciones.map((a) => [a.id, a]));
  const filas = L.base.map((f) => ({ ...f, categoria: porId.get(f.id).categoria, origen: porId.get(f.id).origen ?? null, regla: porId.get(f.id).regla ?? null }));
  return { comp, filas };
}

/**
 * Lo que cambia entre dos composiciones, fila por fila. `conteo` = `antes→después` → n (leak-safe)
 * y `firma` = la huella de la lista entera por `linea_hash` (entra al token: dos efectos con los
 * mismos conteos sobre filas distintas firman distinto).
 */
export function cambiosDeComposicion(antes, despues) {
  const previo = new Map(antes.map((f) => [f.id, f.categoria]));
  const lineas = [];
  const conteo = {};
  for (const f of despues) {
    const a = previo.get(f.id);
    if (a === f.categoria) continue;
    const k = `${a}→${f.categoria}`;
    conteo[k] = (conteo[k] || 0) + 1;
    lineas.push(`${f.linea_hash ?? `id:${f.id}`}:${a}>${f.categoria}`);
  }
  lineas.sort();
  return { n: lineas.length, conteo, firma: sha(lineas.join("\n")) };
}

/**
 * Arma un plan y su TOKEN. `firma` es lo medido que el capitán vio (conteos, efecto, la huella de
 * los cambios): entra al token junto con cada escritura (ruta, huella de antes, huella de después).
 */
export function armarPlan({ accion, escrituras = [], huecos = [], firma = null, despues = {}, ...resto }) {
  const cuerpo = {
    accion,
    escrituras: escrituras.map((e) => ({ ruta: e.ruta, sha_antes: e.sha_antes ?? null, sha_despues: shaDeTexto(textoDeJson(e.valor)) })),
    huecos,
    firma,
  };
  return { ok: true, accion, escrituras, huecos, despues, ...resto, token: sha(estable(cuerpo)) };
}

/** Una negativa nombrada, con su glosa. */
export function negativa(motivo, extra = {}) {
  return { ok: false, motivo, glosa: GLOSAS_DE_ACCION[motivo] ?? null, ...extra };
}

/**
 * APLICAR: la única escritura. No decide: compara, exige y escribe.
 *   1. `token` distinto del del plan ⇒ `simulacion-caducada` (lo que se vio no es lo que hay).
 *   2. un hueco que exige el segundo «sí» sin él ⇒ `falta-segundo-si`.
 *   3. la huella de un archivo cambió desde que se leyó ⇒ `simulacion-caducada`.
 * Fail-closed: ante cualquiera de las tres no se escribe NADA.
 * @returns {{ok:true, escritos:[{ruta, sha}]} | {ok:false, motivo, glosa}}
 */
export function aplicarPlan(plan, { token, segundoSi = false } = {}, io = IO_DISCO) {
  const aplicar = () => aplicarPlanSinCandado(plan, { token, segundoSi }, io);
  // Los io en memoria conservan el contrato puro de las pruebas; el disco siempre se protege.
  if (io !== IO_DISCO || !plan?.ok) return aplicar();
  const rutas = (plan.escrituras ?? []).map((e) => e.ruta);
  try { return conEscritura(rutas, { acto: plan.accion }, aplicar); }
  catch (e) {
    if (e.codigo === MOTIVO_ESQUEMA) return negativa(e.codigo);
    if (e.codigo !== "escritura-en-curso") throw e;
    return negativa(e.codigo, { autor: e.autor, glosa: textoDeConflicto(e.autor, { enCurso: true, huerfano: e.huerfano }) });
  }
}

function aplicarPlanSinCandado(plan, { token, segundoSi }, io) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string") return negativa("plan-invalido");
  const caducada = (extra = {}) => {
    const autor = io === IO_DISCO ? ultimoAutor(plan.escrituras.map((e) => e.ruta)) : null;
    return negativa("simulacion-caducada", { ...extra, ...(autor ? { autor, glosa: textoDeConflicto(autor) } : {}) });
  };
  if (token !== plan.token) return caducada();
  for (const h of plan.huecos || []) {
    if (h.exige === "segundo-si" && segundoSi !== true) return negativa("falta-segundo-si", { clase: h.clase });
  }
  for (const e of plan.escrituras) {
    if (io.shaDeArchivo(e.ruta) !== (e.sha_antes ?? null)) return caducada({ ruta: e.ruta });
  }
  const escritos = plan.escrituras.map((e) => ({ ruta: e.ruta, sha: io.escribirJsonPrivado(e.ruta, e.valor) }));
  return { ok: true, escritos };
}

/**
 * Los insumos DESPUÉS de un plan aplicado: lo que el plan dejó (`despues`) y la huella nueva de
 * cada archivo escrito. Así el bucle de la terminal sigue sobre lo que hay en disco, no sobre lo que
 * había al empezar.
 */
export function avanzar(insumos, plan, acuse) {
  const sig = { ...insumos, ...plan.despues, rutas: { ...insumos.rutas }, shas: { ...insumos.shas } };
  if (plan.despues?.local) {
    sig.reglasLocales = Array.isArray(plan.despues.local.reglas) ? plan.despues.local.reglas : [];
    sig.viviendaMensual = plan.despues.local.vivienda_mensual ?? null;
    sig.cuentasPropias = Array.isArray(plan.despues.local.cuentas_propias) ? plan.despues.local.cuentas_propias : [];
    sig.nombresPropios = Array.isArray(plan.despues.local.nombres_propios) ? plan.despues.local.nombres_propios : [];
  }
  for (const e of acuse?.escritos || []) {
    for (const k of Object.keys(sig.rutas)) if (sig.rutas[k] === e.ruta) sig.shas[k] = e.sha;
  }
  return sig;
}
