#!/usr/bin/env node
// onboarding-mantenimiento v2 — carril de actualización EDITABLE (SPEC-onboarding§mantenimiento/
// §fallback-manual/§reconciliación-declarado/§proyeccion-derivada).
//
// v2: set-tarjeta y set-prestamo son AZÚCAR sobre slot-set — escriben una sesión manual con slots
// de ENTIDAD keyed (`entidad[etiqueta].campo`) y RE-PROYECTAN el modelo (delete+re-insert desde el
// vigente → idempotente, editable por etiqueta). `meta-update` se RETIRA (su reemplazo es slot-set
// de un subcampo, que no pisa los demás). `drift` gana --etiqueta para atar declarado↔observado por
// tarjeta. Reporte LEAK-SAFE (nunca montos).
//
// Subcomandos:
//   set-tarjeta   --etiqueta <id> [--saldo <MXN>|-] [--limite <MXN>|-] [--tasa <x>] [--corte <1-31>] [--pago <1-31>] [--msi <x>] [--titular <etiqueta|mancomunada>] [--institucion <carpeta>] [--cat <x>] [--cat-supuesto "<texto>"] [--pago-minimo <MXN>|-] [--json] [--db <ruta>] [--store <ruta>]
//   set-prestamo  --etiqueta <id> [--monto <MXN>|-] [--plazo <x>] [--tasa <x>] [--titular <etiqueta|mancomunada>] [--institucion <carpeta>] [--prioritaria si|no] [--dia-pago <1-31>] [--pago-mensual -] [--json] [--db <ruta>] [--store <ruta>]
//                 (`--pago-mensual -`: la mensualidad del CONTRATO llega por STDIN, SPEC-finanzas§documentos-6)
//                 UN ALTA ENTERA (recibo 0310): en tarjeta, préstamo y cuenta todo importe con `-` llega por
//                 STDIN —con uno, el STDIN es el importe; con varios, un renglón `bandera=importe` por cada
//                 uno—, «$» y comas valen, y `--json` contesta un acuse de UNA línea sin cifras.
//   set-evento    --etiqueta <id> [--descripcion <txt>] [--deadline <YYYY-MM|YYYY-MM-DD|indefinido>] [--db <ruta>] [--store <ruta>]
//   set-meta      --etiqueta <id> [--descripcion <txt>] [--deadline <YYYY-MM|YYYY-MM-DD|indefinido>] [--orden <n≥1>]
//                 [--depende-de <etiqueta-de-meta>] [--estado activa|pausada|cerrada] [--cuenta <etiqueta-de-cuenta>]
//                 [--json] [--db <ruta>] [--store <ruta>]   (SPEC-finanzas§horizontes-H2: el OBJETIVO por STDIN, nunca por argv)
//   set-gasto-fijo --etiqueta <id> [--monto <MXN>] [--clase-flujo gasto-real|transferencia-interna]
//                 [--cuenta-destino <etiqueta-de-cuenta>] [--dia-pago <1-31>] [--db <ruta>] [--store <ruta>]
//   set-cuenta    --etiqueta <id> [--saldo <MXN>|-] [--institucion <carpeta>] [--titular <etiqueta|mancomunada>] [--fuente <f>] [--json] [--db <ruta>] [--store <ruta>]
//   set-ingreso   --etiqueta <id> [--modalidad modelo|observado] [--bruto <MXN>] [--neto <MXN>]
//                 [--periodicidad-pago mensual|quincenal] [--dia-pago <1-31>] [--dia-pago-2 <1-31>]
//                 [--inicio <YYYY-MM-DD>] [--aguinaldo-dias <n>] [--dias-vacaciones <n>] [--prima-pct <n>]
//                 [--pct-destinado-aguinaldo <0-100>] [--fuente <f>] [--db <ruta>] [--store <ruta>]
//   set-prestacion --etiqueta <id> --titular <etiqueta-ingreso> --tipo <t> --clase-flujo <c> [--monto <MXN>]
//                 [--pct-propia <n>] [--pct-patronal <n>] [--cadencia <c>] [--desde YYYY-MM] [--cuenta-destino <et>]
//                 [--base-neto <b>] [--dispone-en MM[,MM…]] [--disponibilidad <txt>] [--fuente <f>]
//                 [--db <ruta>] [--store <ruta>]
//   vincular-emisores [--emisores <ruta>] [--confirmar] [--db <ruta>] [--store <ruta>]
//   quitar-tarjeta --etiqueta <id> [--confirmar] [--db <ruta>] [--store <ruta>]   (SIMULA sin --confirmar)
//   reparar-metas-incompletas   (RETIRADO por la migración 0039: una meta sin descripción ya es válida)
//   presupuesto-set --categoria <id> --monto <MXN> [--store <ruta>]
//   slot-set      --slot <id> --valor <v|-> [--json] [--store <ruta>] [--db <ruta>]        (§fallback-manual)
//   drift         --etiqueta <id> --declarado <MXN> [--db <ruta>]  |  --declarado <MXN> --observado <MXN>
//   set-declaracion --clase disponible-mes|abono-extra-mes|diferido|parcialidad|nivel-de-ajuste|
//                   pct-mixto-necesario|pct-sincat-necesario|limite-categoria --fecha <AAAA-MM-DD>
//                 [--mes <AAAA-MM>] [--sujeto <etiqueta-de-tarjeta | id-de-categoría>] [--json] [--db <ruta>]
//                 (el MONTO —o el PORCENTAJE 0..100 de las tres clases del modo ahorro— por STDIN)
//                 [--retirar]  (sólo limite-categoria: vuelve a la propuesta desde --mes; sin monto)
//   marcar-pago   --entidad tarjeta|prestamo|gasto_fijo --etiqueta <id> --fecha <AAAA-MM-DD>
//                 --tipo minimo|pngi|previsto|otro [--del-modelo] [--json] [--db <ruta>]
//                 («ya lo pagué», SPEC-finanzas§pago-hecho: el MONTO por STDIN, o —con --del-modelo y
//                 un tipo que el modelo prevé— el que el modelo ya tiene, sin reteclearlo)
//                 [--traspaso-de <etiqueta-de-préstamo>]  (recibo 0402, §pago-hecho-6: la tarjeta la liquidó un
//                 préstamo NUEVO —un refinanciamiento—; tipo otro; baja la tarjeta y NO sale de lo disponible)
//   retirar-pago  --id <n> --motivo error-de-captura|duplicado|no-se-hizo [--json] [--db <ruta>]

import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validarPresupuesto, validarSlotFill, validarMetaUpdate, montoACentavos, conteoReportado, filaResultante } from "./lib/onboarding-mantenimiento.mjs";
import { crearSesion, estadoVigente } from "./lib/onboarding-sesion.mjs";
import { planDeQuitarTarjeta, GLOSA_DE_QUITAR } from "./lib/quitar-entidad.mjs";
import { proyectarEntidades, parseSlotEntidad } from "./lib/onboarding-proyeccion.mjs";
import { abrirLedgerLectura, openLedger, migrate, persistirModelo, leerModeloMaterializado, contarEntidad, marcarVerificacion, borrarVerificacion, exigirEscrituraSegura, leerIngresos, leerPrestaciones, leerCuentas, leerGastosFijos, leerSeguros, leerParticipantes, leerMetasModelo } from "./lib/ledger.mjs";
import { CAMPOS_GASTO_FIJO, CAMPOS_EVENTO, efectoDeGastoFijo } from "./lib/gasto-fijo.mjs";
import { CAMPOS_META, BANDERAS_META, CAMPOS_META_SOLO_POR_PUERTA, referenciasDeMeta, targetDeMeta, esLibreDeDeudas, LIBRE_DE_DEUDAS } from "./lib/meta.mjs";
import {
  CAMPOS_INGRESO, CAMPOS_PRESTACION, campoDeBandera,
  estadoDeIngreso, efectoDePrestacion, notaDeCalendario,
} from "./lib/perfil-laboral.mjs";
import { CAMPOS, FUENTES_QUE_VERIFICAN, motivoSinValor, GLOSA_DE_SIN_VALOR } from "./lib/verificacion.mjs";
import { retirarEntidad, reactivarEntidad, leerRetiradas, leerTarjetas, leerPrestamos, filaDeEntidad, tablaExiste, insumosDeQuitarTarjeta, borrarRestosDeEntidad, desfaseDelModelo } from "./lib/ledger.mjs";
import { vaciamientosDelModelo, lineasDeVaciamiento, MOTIVO_VACIAMIENTO } from "./lib/vaciamiento-modelo.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { mapaDeEmisores, planDeInstituciones } from "./lib/puente-emisores.mjs";
import { etiquetasEquivalentes, normalizarEtiqueta } from "./lib/identidad-entidad.mjs";
import { ejecutarSetDeclaracion } from "./lib/set-declaracion-cli.mjs";
import { leerPagosHechos, guardarPagoHecho, pagoHechoVivoIdentico, retirarPagoHecho, evidenciaDePagosHechos } from "./lib/ledger.mjs";
import { erroresDePagoHecho, evaluarPagosHechos, montoDelModelo, GLOSA_DE_ERROR_DE_PAGO, GLOSA_DE_ESTADO, MOTIVOS_DE_RETIRO, MOTIVOS_DE_PAGO_HECHO } from "./lib/pago-hecho.mjs";
import { leerModeloPagos } from "./lib/pagos-disco.mjs";
import { exigirDbStoreParejos, registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { parseAmountToCentavos } from "./lib/ingesta.mjs";
import { CAMPOS_SEGURO, TIPOS_SEGURO, ESTADOS_SEGURO, PERIODICIDADES } from "./lib/seguros.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { esCampoMigrado, camposMigrados, canalDeFuente, evidenciaDeNota, observacionHistorica, textoDeColumna, claveDeAlcance, solicitudAbierta, FUENTES_CON_FECHA, ACTOS_DE_RESOLUCION, NOMBRES_DE_ESTADO } from "./lib/dato-resolucion.mjs";
import { datosDeResolucion, proyeccionResuelta, leerSolicitudesDato, leerVerificaciones } from "./lib/ledger.mjs";
import { autorDeEscritura } from "./lib/escritura-real.mjs";
import { convertirCampo } from "./lib/onboarding-proyeccion.mjs";
import { formaDeSet, juzgarSet, ENTIDADES_CON_LIBRO, BANDERAS_DE_SET, IMPORTES_POR_STDIN, SET_CON_JSON, importesDeStdin, normalizarImportesDeSet } from "./lib/juzgar-set.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");
const dbDefault = () => rutaHogar("data/base_datos/ledger.sqlite");
const STORE_SES = () => rutaHogar("data/onboarding/sesiones.jsonl");
const STORE_PRES = () => rutaHogar("data/presupuesto.json");
const EMISORES_DEFAULT = () => rutaHogar("data/estados_cuenta/emisores.json");

// Banderas SIN valor. Sin esta lista, `--saldo-a-favor` se comería el siguiente token
// como si fuera su valor y el argumento de atrás desaparecía en silencio.
const BOOLEANAS = new Set(["confirmar", "saldo-a-favor", "del-modelo", "json", "retirar"]);
// Importes de `set-seguro` que pueden llegar por STDIN con el valor `-` (SPEC-finanzas§documentos-5:
// el atajo `ops/seguro.sh` jamás los pone en argv). La puerta sigue aceptando argv, como todo `set-*`,
// porque `ops/verificar.sh` (el camino de teclear del plan) escribe por ahí.
const BANDERAS_MONTO_SEGURO = ["prima", "suma-asegurada", "deducible"];
// La mensualidad del CONTRATO de un préstamo (SPEC-finanzas§documentos-6, migración 0042): mismo
// criterio, el valor `-` la lee de STDIN (la lectura de documentos y el atajo la mandan por ahí).
// La de `set-prestamo` (y los importes de tarjeta y cuenta) entra por `IMPORTES_POR_STDIN`
// (`juzgar-set.mjs`, recibo 0310), que admite VARIOS en un acto; el seguro sigue con uno por acto.
const BANDERAS_MONTO_POR_STDIN = { "set-seguro": BANDERAS_MONTO_SEGURO };
// LISTA BLANCA. Los campos por entidad (saldo, limite, tasa…) son los mismos que leen los
// set-*; una bandera fuera de esta lista se guardaba y NADIE la leía, así que `--limitee 3`
// escribía la entidad SIN el límite y decía SET igual. Ahora se RECHAZA nombrada (exit 2).
const BANDERAS = new Set([
  // comunes
  "db", "store", "emisores", "etiqueta", "entidad", "fuente", "nota", "participante", "motivo",
  // resolver-dato / solicitar-dato (I5, recibo 0400)
  "campo", "acto", "observacion",
  // campos de las entidades set-*
  "saldo", "limite", "tasa", "corte", "pago", "msi", "titular", "institucion", "cat", "cat-supuesto", "pago-minimo", "de-gasto",
  "monto", "plazo", "descripcion", "deadline", "prioritaria", "pago-mensual",
  // presupuesto-set / slot-set / drift
  "categoria", "slot", "valor", "declarado", "observado",
  // set-declaracion (D2) — el MONTO no tiene bandera: llega por stdin
  "clase", "sujeto", "mes", "fecha",
  // marcar-pago / retirar-pago (SPEC-finanzas§pago-hecho) — tampoco: el monto llega por stdin
  "id",
  // marcar-pago de un refinanciamiento (recibo 0402): el préstamo que liquidó la tarjeta
  "traspaso-de",
  // SPEC-PL§E3 — las banderas del lado del ingreso salen de la MISMA tabla que el MAPEO y el
  // plan de `verificar` (perfil-laboral.mjs): un campo nuevo no puede quedar a medio cablear,
  // con slot pero sin bandera (o al revés).
  ...Object.values(CAMPOS_INGRESO).map((d) => d.bandera),
  ...Object.values(CAMPOS_PRESTACION).map((d) => d.bandera),
  // SPEC-FINANZAS§2 — mismo criterio para el lado del gasto fijo y del evento: las banderas
  // salen de sus tablas (gasto-fijo.mjs), no de una lista escrita a mano acá.
  ...Object.values(CAMPOS_GASTO_FIJO).map((d) => d.bandera),
  ...Object.values(CAMPOS_EVENTO).map((d) => d.bandera),
  ...Object.values(CAMPOS_SEGURO).map((d) => d.bandera),
  // SPEC-finanzas§horizontes-H2 — las de `set-meta`, de su tabla (meta.mjs). El objetivo NO tiene
  // bandera: llega por STDIN y `--target` se niega por su nombre (ver `OBJETIVO_POR_ARGV`).
  ...BANDERAS_META,
  ...BOOLEANAS,
]);
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (!x.startsWith("--")) continue;
    const k = x.slice(2);
    if (!BANDERAS.has(k)) { console.error(`onboarding-mantenimiento: ${mensajeBanderaDesconocida(x, BANDERAS)}`); process.exit(2); }
    out[k] = BOOLEANAS.has(k) ? true : argv[++i];
  }
  return out;
}
function ensureDir(p) { const d = dirname(p); if (d && !existsSync(d)) mkdirSync(d, { recursive: true }); }
// Imprime el ARREGLO de las categorías que lo tengan. Estrictamente aditivo: una categoría sin
// entrada sale exactamente como antes. Existe porque una compuerta que no nombra la salida se
// termina esquivando — y desde 2026-09-06 hay dos entidades con un campo `clase_flujo` de
// vocabularios distintos, así que el rechazo por FORMA ("valor-invalido-para-clase_flujo") no
// puede listar el bueno sin ayuda.
// `--json` de un alta entera (`SET_CON_JSON`, recibo 0310): el acuse —y el rechazo— salen en UNA
// línea JSON por stdout, sin cifras: categorías, nombres de campo y la etiqueta. Se fija tras leer
// las banderas; antes vale `false` y todo rechazo se dice con el texto de siempre.
let ACUSE_JSON = false;
function acusarRechazo(cats, extra = {}) {
  console.log(JSON.stringify({ version: 1, ok: false, accion: process.argv[2], motivo: cats[0], errores: cats, ...extra }));
  process.exit(1);
}
function fail(cats) {
  if (ACUSE_JSON) acusarRechazo(cats);
  console.error(`onboarding-mantenimiento: RECHAZADO — [${cats.join(",")}] (leak-safe: categorías, nunca el valor)`);
  for (const c of cats) if (ARREGLO[c]) console.error(`  ${c}: ${ARREGLO[c]}`);
  process.exit(1);
}

// El arreglo CONCRETO de cada rechazo del perfil laboral. Una categoría sola ("[modelo-sin-
// bruto]") le dice al usuario que algo está mal pero no qué tecla apretar, y una compuerta que
// no nombra la salida se termina esquivando. Leak-safe: nombres de bandera y ETIQUETAS del
// modelo (las mismas que el usuario escribió), jamás un monto.
const ARREGLO = {
  "tipo-seguro-requerido":   `--tipo acepta: ${[...TIPOS_SEGURO].join(" | ")}.`,
  "tipo-seguro-invalido":    `--tipo acepta: ${[...TIPOS_SEGURO].join(" | ")}.`,
  "estado-seguro-requerido": `--estado acepta: ${[...ESTADOS_SEGURO].join(" | ")}.`,
  "estado-seguro-invalido":  `--estado acepta: ${[...ESTADOS_SEGURO].join(" | ")}.`,
  "periodicidad-seguro-invalida": `--periodicidad-pago acepta: ${[...PERIODICIDADES].join(" | ")}.`,
  "estado-con-prima":        "un seguro no-contratado o cancelado es una AUSENCIA: sin prima, periodicidad, vigencia, suma, deducible ni coaseguro.",
  "titular-seguro-inexistente": "--titular es el nombre de un participante del modelo; sin --titular el seguro es del hogar.",
  "modalidad-requerida":     "decláralo con --modalidad modelo (tienes el bruto) o --modalidad observado (tienes el neto de un recibo).",
  "modalidad-invalida":      "--modalidad acepta exactamente: modelo | observado.",
  "modelo-sin-bruto":        "modalidad=modelo se sostiene en el BRUTO: agrega --bruto <MXN> (o pasa a --modalidad observado si lo que tienes es el neto).",
  "observado-sin-neto":      "modalidad=observado se sostiene en el NETO del recibo: agrega --neto <MXN>.",
  "titular-requerido":       "--titular <etiqueta-de-ingreso>: una prestación cuelga de un ingreso.",
  "tipo-requerido":          "--tipo acepta: fondo_ahorro | vales | prima_vacacional | bono.",
  "tipo-invalido":           "--tipo acepta: fondo_ahorro | vales | prima_vacacional | bono.",
  "clase-flujo-requerida":   "--clase-flujo acepta: entrada-real | transferencia-interna | reduce-vida | latente.",
  "clase-flujo-invalida":    "--clase-flujo acepta: entrada-real | transferencia-interna | reduce-vida | latente.",
  "cuenta-destino-requerida": "una transferencia interna tiene que decir A DÓNDE acumula: --cuenta-destino <etiqueta-de-cuenta>.",
  "desde-requerido":         "una prestación que reduce la vida tiene que decir DESDE CUÁNDO: --desde YYYY-MM.",
  "base-neto-invalida":      "--base-neto acepta: neto-ya-descuenta-aporte | neto-incluye-aporte.",
  // Enmienda 2026-09-05 — el calendario de entradas. Cada categoría nombra la tecla, porque una
  // compuerta que no dice por dónde se sale se termina esquivando.
  "periodicidad-pago-invalida":  "--periodicidad-pago acepta: mensual | quincenal. (catorcenal y semanal NO son días del mes: piden otra forma, no otro valor acá.)",
  "quincenal-sin-primer-dia":    "un pago quincenal son DOS entradas al mes: agrega --dia-pago <1-31> (el primero de los dos).",
  "quincenal-sin-segundo-dia":   "un pago quincenal son DOS entradas al mes: agrega --dia-pago-2 <1-31> (el segundo). Con uno solo, la mitad de las entradas no existiría.",
  "quincena-con-dias-iguales":   "los dos días de la quincena tienen que ser DISTINTOS: dos entradas el mismo día no es una quincena, es el mismo dato capturado dos veces.",
  "segundo-dia-en-pago-mensual": "--dia-pago-2 sólo tiene sentido con --periodicidad-pago quincenal. Bajo pago mensual nadie lo leería.",
  "segundo-dia-sin-periodicidad": "--dia-pago-2 necesita que digas cada cuándo te pagan: agrega --periodicidad-pago quincenal.",
  // SPEC-FINANZAS§2 (enmienda 2026-09-06) — el lado del gasto fijo. Cada categoría nombra la
  // tecla, por el mismo motivo: una compuerta que no dice por dónde se sale se termina esquivando.
  "clase-gasto-invalida":
    "--clase-flujo de un gasto fijo acepta: gasto-real | transferencia-interna. (las clases del ingreso —entrada-real, reduce-vida, latente— NO aplican a un gasto.)",
  "periodicidad-gasto-invalida": "--periodicidad acepta mensual | anual.",
  "valor-invalido-para-de_gasto": "--de-gasto acepta si | no; sólo tú declaras qué cuenta usas para gastar.",
  "valor-invalido-para-periodicidad": "--periodicidad acepta mensual | anual.",
  "mes-de-pago-requerido": "Un gasto anual exige --mes-de-pago de 1 a 12.",
  "valor-invalido-para-mes_de_pago": "--mes-de-pago acepta un mes de 1 a 12.",
  "mes-de-pago-sin-anual": "--mes-de-pago exige --periodicidad anual.",
  "valor-invalido-para-pago_minimo":
    "--pago-minimo es un importe en pesos, cero o positivo (cero es un hecho: una tarjeta sin saldo no tiene mínimo). No lleva signo.",
  "valor-invalido-para-pago_mensual":
    "--pago-mensual es la mensualidad que imprime el CONTRATO, un importe en pesos mayor que cero, sin signo (por STDIN: --pago-mensual -).",
  "valor-invalido-para-prioritaria":
    "--prioritaria acepta exactamente: si | no. (marca UNA deuda concreta para la excepción del orden de payoff; la desmarcas con --prioritaria no.)",
  // Recibo 0310 — un alta entera: varios importes por STDIN en un acto. (`monto-stdin-ausente` no
  // lleva arreglo a propósito: ya existía, y el camino de un importe dice lo mismo que siempre.)
  "monto-stdin-sin-nombre":
    "con varios importes por STDIN cada renglón dice de quién es: `bandera=importe` (p. ej. limite=40,000). Un importe suelto no se adivina.",
  "monto-stdin-no-pedido":
    "un renglón de STDIN nombra una bandera que no pediste con `-`: pídela en la línea de comandos (--<bandera> -) o quita el renglón.",
  "monto-stdin-repetido":
    "dos renglones de STDIN para la misma bandera: deja uno solo.",
  "institucion-requerida-para-alta":
    "una tarjeta nueva necesita --institucion <carpeta>. Es el vínculo exacto con sus estados; no se deriva del parecido de su etiqueta.",
  "cuenta-destino-sin-transferencia":
    "--cuenta-destino sólo tiene sentido con --clase-flujo transferencia-interna. Bajo gasto-real nadie lo leería: el dinero se consume y no acumula en ningún lado.",
  "cuenta-destino-sin-clase":
    "--cuenta-destino necesita que digas qué le pasa al dinero: agrega --clase-flujo transferencia-interna (o quita el destino).",
  // SPEC-finanzas§horizontes-H2 — la puerta de `meta`. Mismo criterio: cada rechazo nombra la tecla.
  "objetivo-por-argv":
    "el OBJETIVO de una meta llega por STDIN (una línea, en pesos), nunca por argumento: así no queda en el historial ni en ps. Usa sh ops/metas.sh nueva.",
  "valor-invalido-para-target": "el objetivo es un importe en pesos, cero o positivo, sin signo (por STDIN).",
  "target-invalido": "el objetivo es un importe en pesos, cero o positivo, sin signo (por STDIN).",
  "valor-invalido-para-deadline": "--deadline acepta AAAA-MM, AAAA-MM-DD o indefinido (la misma regla que un evento).",
  "deadline-invalido": "--deadline acepta AAAA-MM, AAAA-MM-DD o indefinido (la misma regla que un evento).",
  "valor-invalido-para-orden": "--orden es un entero ≥ 1: el lugar de la meta en la cadena.",
  "orden-invalido": "--orden es un entero ≥ 1: el lugar de la meta en la cadena.",
  "valor-invalido-para-estado": "--estado acepta exactamente: activa | pausada | cerrada.",
  "estado-invalido": "--estado acepta exactamente: activa | pausada | cerrada.",
  "depende-de-si-misma": "una meta no puede depender de sí misma: --depende-de nombra OTRA meta.",
  "depende-de-ciclo": "esa dependencia cierra un círculo (A espera a B y B espera a A): una cadena así no tiene primer paso.",
  "orden-repetido": "ese --orden ya lo tiene otra meta: dos metas en el mismo lugar no dicen cuál va primero. Mueve la otra antes, o elige otro número.",
  "fuente-no-aplica-a-meta": "una meta es una decisión del hogar, no un dato de un documento: no lleva --fuente.",
  "campo-solo-por-set-meta": "ese campo de una meta entra SÓLO por set-meta (sh ops/metas.sh nueva): sus referencias se juzgan contra el modelo y su objetivo llega por STDIN.",
  "etiqueta-reservada": `«${LIBRE_DE_DEUDAS}» no es el nombre de una meta: es el valor reservado de --depende-de (el mes en que el camino te deja libre de deudas). Elige otro nombre.`,
  "libre-de-deudas-ambiguo": `el modelo ya tiene una meta llamada «${LIBRE_DE_DEUDAS}», y depender de ese nombre diría dos cosas: renombra o cierra esa meta antes.`,
};
function failConArreglo(cats, { ingresos = [], cuentas = [], metas = [] } = {}) {
  if (ACUSE_JSON) acusarRechazo(cats);
  console.error(`onboarding-mantenimiento: RECHAZADO — [${cats.join(",")}] (nada se escribió)`);
  for (const c of cats) {
    if (ARREGLO[c]) console.error(`  ${c}: ${ARREGLO[c]}`);
    else if (c === "titular-inexistente") {
      console.error(`  titular-inexistente: no se inventa el titular. ingresos en el modelo: ${ingresos.length ? ingresos.join(", ") : "(ninguno — corre set-ingreso primero)"}`);
    } else if (c === "cuenta-destino-inexistente") {
      console.error(`  cuenta-destino-inexistente: acumular en una cuenta que no existe crea un activo paralelo que ninguna otra salida suma.`);
      console.error(`     cuentas en el modelo: ${cuentas.length ? cuentas.join(", ") : "(ninguna — agrégala primero en Tu registro)"}`);
    } else if (c === "depende-de-inexistente") {
      console.error(`  depende-de-inexistente: una meta sólo puede esperar a OTRA que exista; no se inventa.`);
      console.error(`     metas en el modelo: ${metas.length ? metas.join(", ") : "(ninguna — crea primero la meta de la que depende)"}`);
      console.error(`     o «${LIBRE_DE_DEUDAS}»: la meta empieza cuando el camino deja la deuda en cero.`);
    } else if (c === "cuenta-inexistente") {
      console.error(`  cuenta-inexistente: el avance de una meta de ahorro es el saldo de su cuenta, y una cuenta que no existe nadie la mide.`);
      console.error(`     cuentas en el modelo: ${cuentas.length ? cuentas.join(", ") : "(ninguna — agrégala primero en Tu registro)"}`);
    }
  }
  process.exit(1);
}

// Arma una sesión manual con `respuestas` (slots keyed). NO la escribe: la escribe `reproyectar`,
// DESPUÉS de comprobar que materializarla no vaciaría nada (recibo 0260).
function armarSesion(respuestas, participante) {
  const hash = `manual-${createHash("sha256").update(JSON.stringify(respuestas) + new Date().toISOString()).digest("hex").slice(0, 16)}`;
  return { ...crearSesion(hash, respuestas, new Date().toISOString(), participante ?? null), manual: true };
}
function anexarSesion(store, sesion) {
  ensureDir(store);
  appendFileSync(store, `${JSON.stringify(sesion)}\n`);
}
// Re-proyecta el modelo desde TODAS las sesiones (idempotente). Devuelve conteos.
//
// `nueva` es la sesión que este comando agrega. Se proyecta EN MEMORIA junto con las del store y
// sólo se ANEXA después de que la materialización completa pasa, incluido el DDL de SQLite
// (recibo 0260 + H-1): anexarla primero podía dejar una sesión que toda re-proyección posterior
// rechazaba. El DDL sigue siendo la autoridad; no se duplican acá sus restricciones.
// `nuevasDe(db)` (I5, recibo 0400): lo que esta escritura agrega a los datos entre fuentes, armado con
// el libro ya abierto; entra en la MISMA transacción que el modelo (`persistirModelo`).
function reproyectar(store, dbPath, nueva = null, { nuevasDe = null } = {}) {
  const previas = existsSync(store) ? readFileSync(store, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)) : [];
  const sesiones = nueva ? [...previas, nueva] : previas;
  const vigente = estadoVigente(sesiones);
  const proy = proyectarEntidades(vigente);
  // IDENTIDAD (recibo 2026-09-21): dos etiquetas que normalizan a la MISMA clave y declaran el
  // MISMO campo con valores DISTINTOS quedan SIN fusionar y se NOMBRAN acá (leak-safe: etiqueta
  // y campo, jamás el valor). Elegir entre los dos valores es del capitán, no de esta re-proyección.
  // Con `--json` el stdout es UNA línea: las colisiones viajan DENTRO del acuse (`colisiones`).
  if (proy.conflictos?.length && !ACUSE_JSON) {
    console.log(`onboarding-mantenimiento: ⚠ COLISIONES de identidad (no se fusionaron):`);
    for (const c of proy.conflictos) console.log(`  ${c.entidad}/${c.etiqueta}.${c.campo} ← [${c.etiquetas.join(", ")}]`);
  }
  const db = openLedger(dbPath); exigirEscrituraSegura(db, "onboarding-mantenimiento"), migrate(db, MIGRATIONS);
  const nuevas = nuevasDe ? nuevasDe(db) : null;
  const vaciamientos = vaciamientosDelModelo(leerModeloMaterializado(db), proyeccionResuelta(db, proy, nuevas));
  if (vaciamientos.length) {
    if (ACUSE_JSON) acusarRechazo([MOTIVO_VACIAMIENTO]);
    console.error(`onboarding-mantenimiento: RECHAZADO — [${MOTIVO_VACIAMIENTO}] (nada se escribió: ni el store ni el modelo)`);
    for (const l of lineasDeVaciamiento(vaciamientos)) console.error(l);
    process.exit(1);
  }
  const ultima = [...sesiones].filter((s) => !s.revocada).sort((a, b) => String(a.generado_en).localeCompare(String(b.generado_en))).at(-1);
  try {
    persistirModelo(db, proy, ultima ? ultima.sesion_id : "sin-sesion", { nuevas });
  } catch (e) {
    // La unicidad de `meta.orden` vive SÓLO en el DDL (índice `ux_meta_orden`, migración 0039): la
    // base es la autoridad y no se copia la regla. Acá sólo se NOMBRA, para que el rechazo diga la
    // tecla; la sesión no se anexó (va después de esta línea) y el modelo quedó como estaba.
    if (/UNIQUE constraint failed: meta\.orden/.test(String(e?.message))) {
      failConArreglo(["orden-repetido"]);
    }
    throw e;
  }
  if (nueva) anexarSesion(store, nueva);
  // SPEC-F2§A2 — conteos de TODAS las entidades set-ables, para que el recibo reporte la que
  // se tocó (no un ternario tarjeta?tarjetas:prestamos que mentía con cuenta/evento/gasto_fijo).
  const conteos = {};
  for (const t of ["tarjeta", "prestamo", "cuenta", "gasto_fijo", "evento", "meta", "ingreso", "prestacion", "seguro"]) conteos[t] = contarEntidad(db, t);
  return { db, conteos, conflictos: proy.conflictos ?? [] };
}
// Lo que el juicio de `juzgarSet` necesita del libro, leído con las MISMAS lecturas de siempre.
function libroDeSet(entidad, a) {
  // I1: estas fichas sólo necesitan el libro cuando declaran titular; una negativa no lo crea.
  if (["prestamo", "cuenta"].includes(entidad)) {
    if (a.titular == null || !existsSync(a.db || dbDefault())) return { titulares: [] };
    const lectura = abrirLedgerLectura(a.db || dbDefault());
    try { return { titulares: leerParticipantes(lectura).map((p) => p.nombre) }; }
    finally { lectura.close(); }
  }
  const db = openLedger(a.db || dbDefault());
  const etiqueta = a.etiqueta;
  const deEtiqueta = (filas) => filas.find((x) => etiquetasEquivalentes(x.etiqueta, etiqueta)) || {};
  if (entidad === "gasto_fijo") return { cuentas: leerCuentas(db).map((x) => x.etiqueta), previa: deEtiqueta(leerGastosFijos(db)) };
  if (entidad === "seguro") {
    const libro = { previa: deEtiqueta(leerSeguros(db)) };
    if (a.titular != null) libro.titulares = leerParticipantes(db).map((x) => x.nombre);
    return libro;
  }
  // `tablaExiste` porque la PRIMERA tarjeta de una base nueva se escribe antes de que la proyección
  // cree la tabla: sin el guard, `leerTarjetas` revienta con `no such table`.
  if (["tarjeta", "prestamo", "cuenta"].includes(entidad)) {
    const lector = { tarjeta: leerTarjetas, prestamo: leerPrestamos, cuenta: leerCuentas }[entidad];
    return { previa: tablaExiste(db, entidad) ? deEtiqueta(lector(db)) : {}, titulares: leerParticipantes(db).map((p) => p.nombre) };
  }
  const ingresos = leerIngresos(db);
  if (entidad === "ingreso") return { ingresos: ingresos.map((x) => x.etiqueta), previa: deEtiqueta(ingresos) };
  return { ingresos: ingresos.map((x) => x.etiqueta), previa: deEtiqueta(leerPrestaciones(db)), cuentas: leerCuentas(db).map((x) => x.etiqueta) };
}
// El rechazo de `juzgarSet`, dicho con el texto de siempre según su FORMA (o en JSON con `--json`).
function rechazarJuicio(j) {
  if (j.forma === "con-arreglo") failConArreglo(j.errores, j.referencias);
  if (j.forma === "saldo-negativo") {
    if (ACUSE_JSON) acusarRechazo(j.errores, { campo: j.campo });
    console.error(`onboarding-mantenimiento: RECHAZADO — [saldo-negativo-sin-marca]`);
    console.error(`  Un ${j.campo} negativo significa que TE DEBEN a ti (saldo a favor), no que debes.`);
    console.error(`  Si es correcto, repite el comando agregando --saldo-a-favor.`);
    console.error(`  Si querías registrar una deuda, quita el signo menos.`);
    process.exit(1);
  }
  fail(j.errores);
}
const fechaReal = (f) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(f ?? ""));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
// Las observaciones que deja un `set-*` sobre campos migrados (I5). Para un alcance que todavía no
// tiene ninguna, primero lo de antes (`observacionHistorica`: la fila y su marca, procedencia real).
function nuevasDeSet(db, { entidad, etiqueta, respuestas, migrados, fuente, fecha, nota, autor, capturado }) {
  const datos = datosDeResolucion(db);
  const fila = filaDeEntidad(db, entidad, etiqueta);
  const marcas = leerVerificaciones(db);
  const canal = canalDeFuente(fuente);
  const observaciones = [];
  for (const campo of migrados) {
    const k = claveDeAlcance(entidad, etiqueta, campo);
    if (fila && !datos.porAlcance.has(k)) {
      const col = convertirCampo(entidad, campo, "").columna;
      const marca = marcas.find((m) => m.entidad === entidad && m.campo === campo && etiquetasEquivalentes(m.etiqueta, fila.etiqueta)) ?? null;
      const h = observacionHistorica({ entidad, etiqueta: fila.etiqueta, campo, valor: fila[col], marca, capturado_en: capturado });
      if (h) observaciones.push(h);
    }
    const crudo = respuestas[`${entidad}[${etiqueta}].${campo}`];
    const evidencia = canal === "documento" ? evidenciaDeNota(nota) : null;
    observaciones.push({
      entidad, etiqueta: fila?.etiqueta ?? etiqueta, clave: k.split("|")[1], campo,
      valor: textoDeColumna(convertirCampo(entidad, campo, crudo).valor), canal, fuente,
      efectivo_en: fecha,
      evidencia, autor, capturado_en: capturado, origen: evidencia ? "lectura" : "respuesta",
    });
  }
  return { observaciones };
}
// El estado resuelto de cada campo migrado de una entidad, leído DESPUÉS de escribir.
function estadosDeDatos(db, entidad, etiqueta, campos) {
  const datos = datosDeResolucion(db);
  return campos.map((campo) => ({ campo, estado: datos.porAlcance.get(claveDeAlcance(entidad, etiqueta, campo))?.estado ?? "sin-observaciones" }));
}

// I6: la glosa del único motivo de `sin_marca` que no es de `motivoSinValor`.
const GLOSA_SIN_MARCA = {
  "documento-discrepa": "el papel dice otra cosa que el dato que usas: se guardó como observación, el dato NO cambió y queda sin ✓ hasta que elijas en la ficha (usar el documento o mantener tu respuesta)",
};

// set-<entidad> genérico: escribe slots keyed de los campos provistos + re-proyecta.
// `banderas` son los nombres de bandera; el CAMPO del slot sale de `campoDeBandera`
// (`--dia-pago` → `dia_pago`), porque un slot no puede llevar guiones.
function setEntidad(entidad, banderas, a) {
  // D3 (a) — el par `--db`/`--store` viaja junto (recibo 0277). Un `set-*` re-proyecta el modelo
  // ENTERO y escribe en los DOS: apuntar uno solo a una copia deja el otro en el archivo REAL.
  exigirDbStoreParejos(a, { quien: "onboarding-mantenimiento" });
  // EL JUICIO es PURO y compartido (`juzgarSet`, recibo 0310): la CLI sólo lee del libro lo que el
  // juicio necesita y dice el rechazo con el texto de siempre. La FORMA se juzga ANTES de abrir el
  // libro, así un rechazo de forma no toca el disco. Los guards y su orden, comentados, viven allá:
  // coherencia del perfil laboral y del gasto fijo, el seguro, la tarjeta (carpeta en el alta, el par
  // CAT+supuesto), el SIGNO del saldo y la FUENTE conocida.
  const forma = formaDeSet(entidad, banderas, a);
  if (!forma.ok) rechazarJuicio(forma);
  const libro = ENTIDADES_CON_LIBRO.has(entidad) ? libroDeSet(entidad, a) : {};
  const juicio = juzgarSet(entidad, banderas, a, libro);
  if (!juicio.ok) rechazarJuicio(juicio);
  const etiqueta = a.etiqueta;
  const respuestas = juicio.respuestas;
  const hoy = hoyLocal();
  // LA FECHA DEL PAPEL (I5): sólo un estado de cuenta o un contrato traen la suya; el portal y lo de
  // memoria son de hoy. Sin `--fecha` la marca se fecha con hoy, como siempre.
  if (a.fecha != null) {
    if (!camposMigrados(entidad).length || !FUENTES_CON_FECHA.includes(a.fuente)) fail(["fecha-no-aplica"]);
    if (!fechaReal(a.fecha)) fail(["fecha-de-papel-invalida"]);
    if (a.fecha > hoy) fail(["fecha-de-papel-futura"]);
  }
  const fechaDeMarca = a.fecha ?? hoy;
  // LOS CAMPOS MIGRADOS (I5) no se sellan acá: cada uno deja una OBSERVACIÓN (canal por su fuente,
  // fecha del hecho, huella si la nota cita un documento, autor de la sesión) y su valor y su ✓ los
  // decide la resolución, en la misma transacción. Lo de antes entra primero con su procedencia real.
  const migrados = Object.keys(respuestas).map((slot) => slot.split(".").pop()).filter((c) => esCampoMigrado(entidad, c));
  const capturado = new Date().toISOString();
  const autor = autorDeEscritura({ acto: `set-${entidad}` });
  const nuevasDe = migrados.length ? (db) => nuevasDeSet(db, { entidad, etiqueta, respuestas, migrados, fuente: a.fuente ?? null,
    fecha: fechaDeMarca, nota: a.nota ?? null, autor: `${autor.quien}:${autor.dispositivo}`, capturado }) : null;

  const store = a.store || STORE_SES();
  const r = reproyectar(store, a.db || dbDefault(), armarSesion(respuestas, a.participante), { nuevasDe });

  // LA VERIFICACIÓN VA ATADA AL VALOR, NO AL CAMPO.
  // Con --fuente: el valor nuevo queda verificado por esa fuente, en un solo acto.
  // Sin --fuente: se BORRA la verificación previa — una marca vieja no puede quedar
  // pegada a un valor nuevo. Ese era el agujero: actualizar y verificar eran dos
  // comandos separados, y olvidarse del segundo dejaba un sello mintiendo.
  //
  // NO SE CERTIFICA UN CAMPO SIN VALOR — y ÉSTA ES LA CUARTA PUERTA (recibo 0200).
  // La regla vive UNA vez (`motivoSinValor`) y la corrían `verificar marcar`,
  // `verificar marcar-lote` y `planAtestiguar`. Ésta —`set-*` con `--fuente`, que es por donde
  // el carril de TECLEAR de `ops/verificar.sh` escribe de verdad— no la corría, así que
  // `set-tarjeta --limite 0 --fuente estado-de-cuenta` sellaba `limite✓ VERIFICADO` sobre el
  // valor que el propio repo declara «el hueco sin llenar», con exit 0: el hueco DESAPARECÍA
  // de la lista. Es exactamente «la ausencia pintada de verde», en la dirección que tranquiliza.
  //
  // La fila que se juzga es la RESULTANTE leída del ledger DESPUÉS de re-proyectar: es la fila
  // de verdad, no un modelo de ella (`filaResultante` indexa por campo y no cubre `tarjeta`).
  // Por eso el VALOR ya está escrito cuando esto corre, y la respuesta no puede ser «nada se
  // escribió»: se escribe el valor, NO la marca, se INVALIDA la vieja —una marca no puede
  // quedar pegada a un valor que no sirve, la misma doctrina de la rama sin `--fuente`— y se
  // sale ≠ 0 para que el carril que lo invocó no reporte el hueco como cerrado.
  // `seguro.estado` no entra al denominador documental (es una declaración sobre la fila),
  // pero `no-contratado`/`cancelado` necesitan conservar fuente+fecha y caducar al año.
  const verificables = [...Object.keys(CAMPOS[entidad] || {}), ...(entidad === "seguro" ? ["estado"] : [])];
  const tocados = Object.keys(respuestas).map((slot) => slot.split(".").pop()).filter((c) => verificables.includes(c) && !esCampoMigrado(entidad, c));
  const filaFinal = filaDeEntidad(r.db, entidad, etiqueta);
  let marcados = 0, invalidados = 0;
  const sinMarca = [];
  for (const campo of tocados) {
    const sinValor = filaFinal == null ? "entidad-inexistente" : motivoSinValor(entidad, campo, filaFinal);
    if (a.fuente && !sinValor) { marcarVerificacion(r.db, { entidad, etiqueta, campo, fuente: a.fuente, verificado_en: fechaDeMarca, nota: a.nota ?? null }); marcados++; }
    else {
      invalidados += borrarVerificacion(r.db, { entidad, etiqueta, campo }) ? 1 : 0;
      if (a.fuente) sinMarca.push({ campo, motivo: sinValor });
    }
  }

  // Cómo quedó cada dato migrado, en vocabulario cerrado (sin valores).
  const datos = migrados.length ? estadosDeDatos(r.db, entidad, etiqueta, migrados) : [];
  // I6: el ✓ de un dato migrado ya lo escribió su resolución (`persistirModelo`); acá sólo se CUENTA
  // y se dice la CUARTA PUERTA con la fila resultante: un papel sobre un valor sin nada que
  // atestiguar deja el valor y NO la marca (`marcaDeDato` la niega con el mismo `motivoSinValor`).
  if (a.fuente && migrados.length) {
    const marcas = leerVerificaciones(r.db);
    for (const campo of migrados) {
      const sinValor = filaFinal == null ? "entidad-inexistente" : motivoSinValor(entidad, campo, filaFinal);
      if (sinValor) { sinMarca.push({ campo, motivo: sinValor }); continue; }
      // Un papel que verifica y NO dice lo que se usa: se guardó, el dato no cambió y queda sin ✓.
      // Se dice ≠ 0 por la misma razón que la cuarta puerta: el carril que lo invocó no puede dar por
      // cerrado el hueco. Se contesta en la ficha (usar el documento o mantener tu respuesta).
      if (FUENTES_QUE_VERIFICAN.has(a.fuente) && Object.hasOwn(CAMPOS[entidad] ?? {}, campo)
        && datos.find((d) => d.campo === campo)?.estado === "diferencia") { sinMarca.push({ campo, motivo: "documento-discrepa" }); continue; }
      if (marcas.some((m) => m.entidad === entidad && m.campo === campo && etiquetasEquivalentes(m.etiqueta, etiqueta) && m.fuente === a.fuente)) marcados++;
    }
  }

  // EL ACUSE de `--json` (recibo 0310): lo mismo que dicen las líneas de abajo, en UNA línea y SIN
  // cifras — campos por NOMBRE, conteos de marcas y la etiqueta; jamás un valor. Un sello que no se
  // escribió deja `ok:false` con `escrito:true`: el valor sí quedó (no es un RECHAZADO).
  if (ACUSE_JSON) {
    console.log(JSON.stringify({
      version: 1, ok: sinMarca.length === 0, accion: `set-${entidad}`, escrito: true, entidad, etiqueta,
      campos: Object.keys(respuestas).map((s) => s.split(".").pop()), conteo: conteoReportado(r.conteos, entidad),
      fuente: a.fuente ?? null, verifica: a.fuente ? FUENTES_QUE_VERIFICAN.has(a.fuente) : false, verificado_en: a.fuente ? fechaDeMarca : null,
      marcados, invalidados, sin_marca: sinMarca, datos,
      colisiones: r.conflictos.map((c) => ({ entidad: c.entidad, etiqueta: c.etiqueta, campo: c.campo, etiquetas: c.etiquetas })),
      ...(sinMarca.length ? { motivo: "marca-no-escrita", errores: [...new Set(sinMarca.map((x) => x.motivo))] } : {}),
    }));
    process.exit(sinMarca.length ? 1 : 0);
  }
  console.log(`onboarding-mantenimiento: ${entidad} SET — etiqueta=${etiqueta} campos=[${Object.keys(respuestas).map((s) => s.split(".").pop()).join(",")}] → re-proyectado (${entidad}=${conteoReportado(r.conteos, entidad)}; idempotente; montos gitignored)`);
  for (const d of datos) console.log(`  dato ${d.campo}: ${NOMBRES_DE_ESTADO[d.estado]}${d.estado === "diferencia" ? " — se resuelve en la ficha (usar el documento o mantener tu respuesta)" : ""}`);

  // LO QUE FALTA SE DICE, NO SE RELLENA (SPEC-PL§E1). Un ingreso a medio declarar no es un
  // ingreso con ceros: es un ingreso con huecos, y los huecos se nombran acá para que el
  // consumidor no tenga que adivinarlos después. Y una prestación imprime el EFECTO de su
  // clase: si registrarla no cambiara ninguna salida sería un número que no se queja.
  if (entidad === "ingreso") {
    const fila = leerIngresos(r.db).find((x) => etiquetasEquivalentes(x.etiqueta, etiqueta));
    const e = estadoDeIngreso(fila);
    console.log(`  modalidad=${e.modalidad ?? "no declarada"} · declarados: [${e.declarados.join(", ")}]`);
    console.log(`  AUSENTES (no son cero, son huecos): [${e.ausentes.length ? e.ausentes.join(", ") : "ninguno"}]`);
    // EL CALENDARIO SE IMPRIME SIEMPRE, incluida su negativa. Un ingreso que no dice cada
    // cuándo le pagan no se proyecta "por default mensual": se dice que no se puede armar.
    console.log(`  ${notaDeCalendario(fila)}`);
  } else if (entidad === "prestacion") {
    const fila = leerPrestaciones(r.db).find((x) => etiquetasEquivalentes(x.etiqueta, etiqueta));
    const ef = efectoDePrestacion(fila);
    console.log(`  efecto declarado (${ef.clase}): ${ef.efecto}${ef.contada ? "" : ` — NO se cuenta [${ef.motivo}]`}`);
    console.log(`  ${ef.nota}`);
  } else if (entidad === "gasto_fijo") {
    // MISMA regla que la prestación: si registrarlo no cambiara ninguna salida sería un número
    // que no se queja. Acá el efecto es la diferencia entre gastar y ahorrar, así que la línea
    // se imprime SIEMPRE — incluida la negativa de la fila que no declaró su clase.
    const fila = leerGastosFijos(r.db).find((x) => etiquetasEquivalentes(x.etiqueta, etiqueta));
    const ef = efectoDeGastoFijo(fila);
    console.log(`  efecto declarado (${ef.clase ?? "sin clase"}): ${ef.efecto}${ef.consume === false ? " — NO es gasto" : ""}`);
    console.log(`  ${ef.nota}`);
  } else if (entidad === "meta") {
    // LO QUE FALTA SE DICE (§horizontes-H3): sin objetivo NADA acerca a nada, y eso se imprime en vez
    // de rellenarse. Leak-safe: si hay objetivo se dice que lo hay, jamás cuánto.
    const m = leerMetasModelo(r.db).find((x) => etiquetasEquivalentes(x.etiqueta, etiqueta)) ?? {};
    const t = targetDeMeta(m);
    console.log(`  estado=${m.estado ?? "no declarado"} · orden=${m.orden ?? "sin lugar"} · depende de=${m.depende_de ?? "ninguna"} · cuenta=${m.cuenta ?? "ninguna"} · plazo=${m.deadline ?? "sin plazo"}`);
    console.log(t.ok ? "  objetivo: declarado (valor gitignored)" : `  objetivo: NO declarado [${t.motivo}] — sin objetivo nada la acerca; se teclea por STDIN (sh ops/metas.sh nueva)`);
  }
  // `declarado` se REGISTRA y no verifica (FUENTES_QUE_VERIFICAN). Decir "verificado" acá era
  // el mismo lavado de procedencia que el plan hacía al sugerir la fuente: la marca queda
  // igual de débil y el mensaje la vestía de fuerte. Importa todavía más desde SPEC-PL§N1,
  // donde el form de nómina entra a propósito con `--fuente declarado` (es la palabra de una
  // persona, no un documento): ahí el mensaje viejo habría anunciado "verificado" en el caso
  // que la spec eligió NO verificar.
  if (a.fuente && tocados.length) {
    console.log(FUENTES_QUE_VERIFICAN.has(a.fuente)
      ? `  verificado: ${marcados} campo(s) con fuente=${a.fuente} (${fechaDeMarca})`
      : `  registrado (NO verifica): ${marcados} campo(s) con fuente=${a.fuente} (${fechaDeMarca})`);
  }
  else if (invalidados) console.log(`  ⚠ verificación INVALIDADA en ${invalidados} campo(s): cambiaste el valor sin declarar de dónde salió.\n     Vuelve a correrlo con --fuente ${[...FUENTES_QUE_VERIFICAN].join("|")} para dejarlo verificado.`);
  else if (tocados.length) console.log("  (sin --fuente: estos campos quedan SIN verificar. Usa --fuente para atar el valor a su origen)");
  // LA MARCA QUE NO SE ESCRIBIÓ SE DICE, Y CON EL MOTIVO. El VALOR sí quedó guardado, así que
  // la palabra `RECHAZADO` —que en este repo significa «nada se escribió»— sería falsa acá. Lo
  // que se rechazó es el SELLO. El significado sale de `GLOSA_DE_SIN_VALOR` (`verificacion.mjs`,
  // UNA sola definición desde el 0199); lo propio de esta puerta es su marco y su arreglo, que
  // NO puede ser «tecléalo» —el capitán acaba de teclearlo: sería el lazo del 0199 otra vez—.
  if (sinMarca.length) {
    for (const { campo, motivo } of sinMarca) {
      console.error(`onboarding-mantenimiento: MARCA NO ESCRITA — [${motivo}] ${entidad}/${etiqueta}.${campo}`);
      console.error(`  ${GLOSA_SIN_MARCA[motivo] ?? GLOSA_DE_SIN_VALOR[motivo] ?? "no hay una fila con esa etiqueta en el modelo"}.`);
    }
    if (sinMarca.some((x) => x.motivo !== "documento-discrepa")) {
      console.error("  el VALOR se guardó; la marca de verificado NO: sellar un campo sin valor es certificar la nada.");
      console.error("  el hueco SIGUE ABIERTO — se cierra con el valor real, y volver a escribir el mismo vuelve a caer acá.");
    } else console.error("  el hueco SIGUE ABIERTO — se cierra en la ficha eligiendo cuál usar; volver a escribir el mismo papel no lo cambia.");
    process.exit(1);
  }
  process.exit(0);
}

const [cmd, ...rest] = process.argv.slice(2);
// D3 del diseño de metas (GO 2026-10-08) — el OBJETIVO de una meta NUNCA viaja por argv. Se niega
// por su NOMBRE y ANTES de la lista blanca: `--target` caería igual (no está en ella), pero con un
// mensaje que no dice por dónde se sale; `--monto`/`--valor` sí están (son de otras puertas) y
// `set-meta` los ignoraría callado. Exit 2, como toda bandera que no se acepta.
const OBJETIVO_POR_ARGV = new Set(["--target", "--monto", "--valor", "--objetivo"]);
if (cmd === "set-meta" && rest.some((x) => OBJETIVO_POR_ARGV.has(x.split("=")[0]))) {
  console.error("onboarding-mantenimiento: RECHAZADO — [objetivo-por-argv] (nada se escribió)");
  console.error(`  objetivo-por-argv: ${ARREGLO["objetivo-por-argv"]}`);
  process.exit(2);
}
let a = parseArgs(rest);

// Acuse de las puertas que puede correr la app. Una línea, sin cifras; el modo de siempre no cambia.
const COMANDOS_CON_JSON = new Set([...SET_CON_JSON, "set-seguro", "set-meta", "set-declaracion", "slot-set", "resolver-dato", "solicitar-dato"]);
if (a.json && !COMANDOS_CON_JSON.has(cmd) && !["marcar-pago", "retirar-pago"].includes(cmd)) {
  console.error(`onboarding-mantenimiento: RECHAZADO — [json-no-aplica] --json sólo vale en ${[...COMANDOS_CON_JSON].join(" | ")} (nada se escribió)`);
  process.exit(2);
}
ACUSE_JSON = Boolean(a.json) && COMANDOS_CON_JSON.has(cmd);

// UN ALTA ENTERA en un acto (recibo 0310): tarjeta, préstamo y cuenta reciben VARIOS importes por
// STDIN (`--saldo - --limite -` + un renglón `bandera=valor` por cada uno; con UNO, el STDIN es el
// valor tal cual, como siempre) y aceptan «$» y comas. La regla vive PURA en `juzgar-set.mjs`.
if (IMPORTES_POR_STDIN[cmd]) {
  const pedidas = IMPORTES_POR_STDIN[cmd].filter((b) => a[b] === "-");
  if (pedidas.length) {
    const r = importesDeStdin(pedidas, readFileSync(0, "utf8"));
    if (!r.ok) fail(r.errores);
    Object.assign(a, r.valores);
  }
  a = normalizarImportesDeSet(cmd, a);
} else if (BANDERAS_MONTO_POR_STDIN[cmd]) {
  const montos = BANDERAS_MONTO_POR_STDIN[cmd].filter((b) => a[b] === "-");
  if (montos.length > 1) fail(["un-monto-por-acto"]);
  if (montos.length === 1) {
    const bruto = readFileSync(0, "utf8").trim();
    if (bruto === "") fail(["monto-stdin-ausente"]);
    a[montos[0]] = bruto;
  }
}
if (cmd === "slot-set" && a.valor === "-") {
  const bruto = readFileSync(0, "utf8").trim();
  if (bruto === "") fail(["valor-stdin-ausente"]);
  a.valor = bruto;
}

// D3 (c) — el registro de invocaciones de escritura (recibo 0277). Cada subcomando que ESCRIBE
// anota un renglón con su nombre, cuándo y el exit; sin banderas ni montos. `drift` no escribe
// y no entra. Un subcomando NUEVO que escriba el ledger o el store se agrega acá, o su escritura
// no deja rastro — el agujero exacto del recibo 0252 («quién tecleó X no se puede saber»).
const COMANDOS_DE_ESCRITURA = new Set([
  "set-tarjeta", "set-prestamo", "set-evento", "set-meta", "set-gasto-fijo", "set-cuenta", "set-ingreso", "set-prestacion", "set-seguro",
  "slot-set", "set-declaracion", "presupuesto-set", "retirar", "reactivar", "marcar-pago", "retirar-pago",
  "resolver-dato", "solicitar-dato",
]);
function recursosDeEscritura() {
  if (cmd === "presupuesto-set") return [a.store || STORE_PRES()];
  if (cmd === "slot-set" && !a.db) return [a.store || STORE_SES()];
  const recursos = [a.db || dbDefault()];
  if (!["set-declaracion", "retirar", "reactivar", "marcar-pago", "retirar-pago", "solicitar-dato"].includes(cmd)) recursos.push(a.store || STORE_SES());
  return recursos;
}
if (COMANDOS_DE_ESCRITURA.has(cmd)) registrarInvocacionEscritura(`onboarding-mantenimiento ${cmd}`, { entidad: a.entidad, recursos: recursosDeEscritura() });

if (cmd === "vincular-emisores") {
  const rutaMapa = a.emisores || EMISORES_DEFAULT();
  if (!existsSync(rutaMapa)) {
    console.error(`onboarding-mantenimiento: RECHAZADO — [mapa-ausente] no existe ${rutaMapa} (cero cambios)`);
    process.exit(1);
  }
  const lectura = mapaDeEmisores(readFileSync(rutaMapa, "utf8"));
  if (!lectura.ok) {
    console.error(`onboarding-mantenimiento: RECHAZADO — [${lectura.motivo}] ${rutaMapa} (cero cambios)`);
    process.exit(1);
  }

  const dbPath = a.db || dbDefault();
  if (!existsSync(dbPath)) {
    console.error(`onboarding-mantenimiento: RECHAZADO — [modelo-ausente] no existe ${dbPath} (cero cambios)`);
    process.exit(1);
  }
  const db = openLedger(dbPath);
  if (!tablaExiste(db, "tarjeta")) {
    console.error("onboarding-mantenimiento: RECHAZADO — [modelo-sin-tarjetas] cero cambios");
    process.exit(1);
  }

  const plan = planDeInstituciones(leerTarjetas(db), lectura.mapa);
  console.log("onboarding-mantenimiento: propuesta para tarjeta.institucion");
  for (const p of plan.propuestas) console.log(`  ESCRIBIRÍA  ${p.etiqueta} → ${p.institucion}`);
  for (const p of plan.sinCobertura) console.log(`  SIN CUBRIR  ${p.etiqueta} [${p.motivo}] (no se adivina)`);
  for (const p of plan.yaDeclaradas) console.log(`  INTACTA     ${p.etiqueta} (ya tiene institucion=${p.institucion})`);
  console.log(`  resumen: escribiría=${plan.propuestas.length} · sin cubrir=${plan.sinCobertura.length} · intactas=${plan.yaDeclaradas.length}`);

  if (!a.confirmar) {
    console.log("  DRY-RUN — no se escribió nada. Revisa la propuesta y re-corre con --confirmar.");
    process.exit(0);
  }
  if (plan.propuestas.length === 0) {
    console.log("  CONFIRMADO — nada que escribir.");
    process.exit(0);
  }

  // D3 (a) — el par viaja junto cuando se ESCRIBE (recibo 0277). El dry-run de arriba no escribe
  // y no se juzga acá: sólo el acto de escribir exige `--db` y `--store` parejos.
  registrarInvocacionEscritura("onboarding-mantenimiento vincular-emisores", { entidad: "tarjeta", recursos: recursosDeEscritura() });
  exigirDbStoreParejos(a, { quien: "onboarding-mantenimiento" });

  const respuestas = Object.fromEntries(plan.propuestas.map((p) => [`tarjeta[${p.etiqueta}].institucion`, p.institucion]));
  const store = a.store || STORE_SES();
  const r = reproyectar(store, dbPath, armarSesion(respuestas, a.participante));
  const despues = new Map(leerTarjetas(r.db).map((t) => [t.etiqueta, t.institucion]));
  const fallidas = plan.propuestas.filter((p) => despues.get(p.etiqueta) !== p.institucion);
  if (fallidas.length) {
    console.error(`onboarding-mantenimiento: ERROR — [verificacion-post-escritura] ${fallidas.length} tarjeta(s) no conservaron la institución`);
    process.exit(1);
  }
  console.log(`  CONFIRMADO — ${plan.propuestas.length} institución(es) escritas por sesión append-only y verificadas tras re-proyectar.`);
  process.exit(0);
}

// La lista son NOMBRES DE BANDERA (así llegan en `a`), no nombres de campo: `campoDeBandera`
// los traduce. `cat-supuesto` con guión MEDIO, como se teclea. Vive en `BANDERAS_DE_SET`
// (`juzgar-set.mjs`), la MISMA que leerá el acto `registro`.
if (cmd === "set-tarjeta") setEntidad("tarjeta", BANDERAS_DE_SET.tarjeta, a);
if (cmd === "set-prestamo") {
  // `--prioritaria` es un VALOR de vocabulario cerrado si|no. Un valor AUSENTE (la bandera al
  // final de la línea) o comido por la bandera siguiente (`--prioritaria --db …`) NO puede
  // guardarse callado: parseArgs devolvería undefined o el token siguiente, y el comando diría
  // SET sin haber marcado nada — miente en vez de fallar. Se falla NOMBRADO antes de escribir.
  const iPri = rest.indexOf("--prioritaria");
  if (iPri !== -1) {
    const siguiente = rest[iPri + 1];
    if (siguiente === undefined || siguiente.startsWith("--")) {
      console.error("onboarding-mantenimiento: RECHAZADO — [prioritaria-sin-valor]");
      console.error("  --prioritaria acepta exactamente: si | no. (marca UNA deuda concreta para la excepción del orden de payoff; la desmarcas con --prioritaria no.)");
      process.exit(1);
    }
  }
  setEntidad("prestamo", BANDERAS_DE_SET.prestamo, a);
}
// `evento` existía en el esquema, en MAPEO y en la persistencia desde la migración 0006
// —el comentario del DDL dice literalmente "boda, compra de terreno…"— y NO había forma de
// escribirlo. Una tabla que se proyecta, se cuenta y nadie puede llenar es un campo muerto:
// el horizonte del terreno no tenía dónde vivir, y sin horizonte no hay calendario.
if (cmd === "set-evento") setEntidad("evento", Object.values(CAMPOS_EVENTO).map((d) => d.bandera), a);
// SPEC-finanzas§horizontes-H2 (GO 2026-10-08, D3 + D4 del diseño de metas) — la PUERTA de `meta`.
// Hasta acá `meta` vivía en el ledger sin forma de escribirse (sus siete hermanos sí la tenían) y
// la puerta lateral (`slot-set`) envenenaba el store (H-1, recibo 0282). Lo que la distingue:
//   · el OBJETIVO llega por STDIN (una línea, en pesos), jamás por argv (`OBJETIVO_POR_ARGV`). Si la
//     entrada es una terminal no se lee: sin tubería, el comando no toca el objetivo;
//   · el guard es `validarMetaUpdate` —el que H2 manda REUSAR— sobre la fila RESULTANTE, más
//     `referenciasDeMeta` (`depende_de` y `cuenta` FAIL-CLOSED contra lo que existe, sin ciclos);
//   · CREAR una meta es declararla `activa`: sin `--estado`, el alta lo escribe (y lo dice). Una
//     meta que ya existe no cambia de estado si no se pide;
//   · la meta y sus referencias se escriben con la etiqueta CANÓNICA del modelo (el lector cruza exacto);
//   · no hay `--fuente`: una meta es una decisión del hogar, no un dato de un documento.
// El resto —slots, re-proyección que no vacía, sesión anexada DESPUÉS del DDL, conteo— es `setEntidad`.
if (cmd === "set-meta") {
  const ADMITIDAS = new Set(["etiqueta", "db", "store", "participante", "json", ...BANDERAS_META]);
  const ajenas = Object.keys(a).filter((k) => !ADMITIDAS.has(k));
  if (ajenas.includes("fuente")) failConArreglo(["fuente-no-aplica-a-meta"]);
  if (ajenas.length) {
    console.error(`onboarding-mantenimiento: RECHAZADO — [bandera-no-aplica] set-meta no lee ${ajenas.map((k) => `--${k}`).join(", ")} (nada se escribió)`);
    console.error(`  banderas de set-meta: --etiqueta ${BANDERAS_META.map((b) => `--${b}`).join(" ")} (el objetivo por STDIN)`);
    process.exit(2);
  }
  if (!a.etiqueta || String(a.etiqueta).trim() === "") fail(["etiqueta-requerida"]);
  // El par `--db`/`--store` se juzga ANTES de abrir nada (recibo 0277): leer el modelo para juzgar
  // la meta no puede crear el libro real por una invocación que apuntaba a una copia.
  exigirDbStoreParejos(a, { quien: "onboarding-mantenimiento" });
  const b = { ...a };
  if (!process.stdin.isTTY) {
    let entrada = "";
    try { entrada = readFileSync(0, "utf8"); } catch { /* sin stdin */ }
    const linea = (entrada.split(/\r?\n/)[0] ?? "").trim().replace(/^\$/, "").replace(/\s+/g, "");
    if (linea !== "") b.target = linea;
  }
  const dbLectura = openLedger(a.db || dbDefault());
  const metas = leerMetasModelo(dbLectura);
  const cuentas = leerCuentas(dbLectura).map((x) => x.etiqueta);
  const previa = metas.find((m) => etiquetasEquivalentes(m.etiqueta, a.etiqueta)) ?? null;
  // La meta que ya existe se escribe con SU etiqueta (la canónica del modelo): `Viaje` sobre `viaje`
  // sería otra etiqueta cruda, y con un campo distinto la identidad la deja como una SEGUNDA meta.
  if (previa) b.etiqueta = previa.etiqueta;
  const alta = previa == null && b.estado == null;
  if (alta) b.estado = "activa";
  const fila = filaResultante(CAMPOS_META, b, previa ?? {});
  if (b.target != null) fila.target = parseAmountToCentavos(b.target);
  const forma = validarMetaUpdate({ ...fila, target_centavos: fila.target });
  const refs = referenciasDeMeta(fila, { etiqueta: a.etiqueta, metas, cuentas });
  const errores = [...forma.errores, ...refs.errores];
  if (errores.length) failConArreglo(errores, { cuentas, metas: metas.map((m) => m.etiqueta) });
  if (b["depende-de"] != null) b["depende-de"] = refs.canonicas.depende_de;
  if (b.cuenta != null) b.cuenta = refs.canonicas.cuenta;
  if (alta && !ACUSE_JSON) console.log("onboarding-mantenimiento: meta NUEVA — nace activa (páusala o ciérrala con --estado)");
  setEntidad("meta", [...BANDERAS_META, "target"], b);
}
// `gasto_fijo` tampoco tenía comando: sólo se poblaba desde la entrevista de onboarding, así
// que un gasto fijo nuevo (un terreno que se empieza a pagar en marzo) no tenía por dónde
// entrar sin rehacer la entrevista.
// Desde 2026-09-06 gana `--clase-flujo` y `--cuenta-destino` (SPEC-FINANZAS§2): sin ellas, una
// aportación a un plan personal de retiro se registraba idéntica a la manutención de un
// dependiente, y ese ahorro salía de la caja del mes sin llegar a ninguna cuenta.
if (cmd === "set-gasto-fijo") setEntidad("gasto_fijo", Object.values(CAMPOS_GASTO_FIJO).map((d) => d.bandera), a);
// `cuenta` gana el slot `saldo` (SPEC-F1§B1): el lado del ACTIVO de la proyección de caja.
// Hereda GRATIS la regla "la verificación va atada al valor": con --fuente queda verificado
// en el acto; sin --fuente, la marca previa se BORRA. El saldo entra por la proyección.
if (cmd === "set-cuenta") setEntidad("cuenta", BANDERAS_DE_SET.cuenta, a);
// SPEC-PL§E3 — el lado del INGRESO por el mismo carril auditado (slot-set + re-proyección
// idempotente + conteo veraz + verificación atada al valor). Hasta hoy no existía: el dueño
// preguntó "¿dónde declaro el aguinaldo de ella?" y la respuesta honesta era "en ningún lado".
// Las banderas salen de la tabla de campos, no de una lista escrita a mano acá.
if (cmd === "set-ingreso") setEntidad("ingreso", Object.values(CAMPOS_INGRESO).map((d) => d.bandera), a);
if (cmd === "set-prestacion") setEntidad("prestacion", Object.values(CAMPOS_PRESTACION).map((d) => d.bandera), a);
if (cmd === "set-seguro") setEntidad("seguro", Object.values(CAMPOS_SEGURO).map((d) => d.bandera), a);

if (cmd === "retirar" || cmd === "reactivar") {
  // Dar de baja NO borra: la entidad y su historia siguen en el modelo, pero deja de
  // aparecer en las herramientas y de exigir verificación. Sin esto, un registro a medio
  // llenar del onboarding impedía para siempre que el calendario llegara a CONFIABLE.
  const entidad = a.entidad;
  const etiqueta = a.etiqueta;
  if (!["tarjeta", "prestamo"].includes(entidad) || !etiqueta) {
    console.error("onboarding-mantenimiento: uso: retirar|reactivar --entidad tarjeta|prestamo --etiqueta \"<nombre>\" [--motivo \"...\"]");
    process.exit(2);
  }
  const dbPath = a.db || dbDefault();
  const db = openLedger(dbPath);
  exigirEscrituraSegura(dbPath, "onboarding-mantenimiento"), migrate(db, MIGRATIONS);

  // Fail-closed: no se retira algo que no existe (típicamente, una etiqueta mal escrita).
  const vivas = (entidad === "tarjeta" ? leerTarjetas(db, { incluirRetiradas: true }) : leerPrestamos(db, { incluirRetiradas: true }))
    .map((x) => x.etiqueta);
  if (!vivas.includes(etiqueta)) {
    console.error(`onboarding-mantenimiento: RECHAZADO — [etiqueta-inexistente] '${etiqueta}'`);
    console.error(`  ${entidad}s en el modelo: ${vivas.join(", ")}`);
    process.exit(1);
  }

  if (cmd === "retirar") {
    retirarEntidad(db, { entidad, etiqueta, motivo: a.motivo ?? null, retirada_en: hoyLocal() });
    console.log(`onboarding-mantenimiento: RETIRADA — ${entidad}/${etiqueta}${a.motivo ? ` (${a.motivo})` : ""}`);
    console.log("  no se borró nada: sigue en el modelo y su historia queda. Deja de aparecer en las herramientas");
    console.log("  y de exigir verificación. Reversible con: reactivar --entidad " + entidad + " --etiqueta \"" + etiqueta + "\"");
  } else {
    const n = reactivarEntidad(db, { entidad, etiqueta });
    console.log(`onboarding-mantenimiento: ${n ? "REACTIVADA" : "no estaba retirada"} — ${entidad}/${etiqueta}`);
  }
  const baja = leerRetiradas(db, entidad);
  console.log(`  ${entidad}s retiradas ahora: ${baja.length ? baja.map((x) => x.etiqueta).join(", ") : "(ninguna)"}`);
  process.exit(0);
}

// Reparación puntual de H-1 para un store escrito por una versión anterior. Una meta sin
// `descripcion` no puede materializarse por el DDL; se neutraliza con una baja append-only,
// conservando la sesión original para auditoría. No crea ni completa metas (`set-meta` sigue
// fuera de alcance). SIMULA por default y jamás imprime etiquetas ni valores.
// RETIRADO por la migración 0039 (SPEC-finanzas§horizontes-H2, D3: la descripción es OPCIONAL). La
// herramienta existía para neutralizar las metas SIN descripción que el `slot-set` de antes del
// recibo 0282 podía dejar en el store, porque el NOT NULL de la 0005 las volvía imposibles de
// materializar. Desde la 0039 una meta sin descripción es VÁLIDA —su nombre es su etiqueta—, así que
// ya no hay nada imposible que reparar, y darlas de baja borraría metas legítimas. Se niega con el
// porqué, sin leer ni escribir nada.
if (cmd === "reparar-metas-incompletas") {
  console.error("onboarding-mantenimiento: RETIRADO — [reparar-metas-incompletas] (nada se leyó ni se escribió)");
  console.error("  desde la migración 0039 una meta sin descripción es válida (su nombre es su etiqueta): ya no hay metas imposibles que neutralizar.");
  console.error("  para cambiar o cerrar una meta: sh ops/metas.sh nueva (o set-meta --estado cerrada).");
  process.exit(2);
}

// QUITAR una tarjeta del modelo (recibo 0252). No es `retirar`: retirar la deja en el modelo y
// la esconde (reversible, para una tarjeta REAL que se canceló); quitar la SACA, para lo que
// nunca debió entrar. El store sigue append-only: la baja es una sesión NUEVA (`quitar`) y la
// historia queda legible. SIMULA por default —qué slots deja de leer, qué marcas y qué baja
// borra, qué historia conserva— y sólo escribe con `--confirmar`. El juicio entero es
// `planDeQuitarTarjeta` (PURO); acá sólo se lee, se imprime y se escribe lo que el plan diga.
if (cmd === "quitar-tarjeta") {
  // D3 (a) — el par viaja junto cuando se ESCRIBE (recibo 0277). La simulación no escribe y no
  // se juzga: sólo `--confirmar` exige `--db` y `--store` parejos, antes de abrir o migrar nada.
  if (a.confirmar) {
    registrarInvocacionEscritura("onboarding-mantenimiento quitar-tarjeta", { entidad: "tarjeta", recursos: recursosDeEscritura() });
    exigirDbStoreParejos(a, { quien: "onboarding-mantenimiento" });
  }
  const dbPath = a.db || dbDefault();
  const store = a.store || STORE_SES();
  for (const [ruta, motivo] of [[store, "store-ausente"], [dbPath, "modelo-ausente"]]) {
    if (!existsSync(ruta)) {
      console.error(`onboarding-mantenimiento: RECHAZADO — [${motivo}] no existe ${ruta} (nada se escribió)`);
      process.exit(1);
    }
  }
  const leerSesiones = () => readFileSync(store, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const db = openLedger(dbPath);
  const generadoEn = new Date().toISOString();
  const hash = `quitar-${createHash("sha256").update(`tarjeta|${a.etiqueta ?? ""}|${generadoEn}`).digest("hex").slice(0, 16)}`;
  const armarPlan = () => {
    const sesiones = leerSesiones();
    const desfase = desfaseDelModelo(db, proyectarEntidades(estadoVigente(sesiones)), MIGRATIONS);
    return planDeQuitarTarjeta({ etiqueta: a.etiqueta, sesiones, ledger: insumosDeQuitarTarjeta(db, a.etiqueta ?? ""), desfase, generadoEn, hash });
  };
  // El primer plan es de SÓLO LECTURA (no migra: tolera una base vieja), así que un rechazo no
  // toca un byte. Escribir sí migra, y con la base al día el plan se vuelve a armar sobre lo
  // que de verdad se va a tocar.
  let plan = armarPlan();
  if (plan.ok && a.confirmar) {
    exigirEscrituraSegura(dbPath, "onboarding-mantenimiento");
    migrate(db, MIGRATIONS);
    plan = armarPlan();
  }

  if (!plan.ok) {
    console.error(`onboarding-mantenimiento: RECHAZADO — [${plan.motivo}] (nada se escribió)`);
    console.error(`  ${GLOSA_DE_QUITAR[plan.motivo] ?? plan.motivo}`);
    const d = plan.detalle || {};
    if (d.tarjetas) console.error(`  tarjetas en el modelo: ${d.tarjetas.join(", ") || "(ninguna)"}`);
    if (d.instituciones) console.error(`  institución: ${d.instituciones.join(", ")} · estados=${d.estados} · aserciones=${d.aserciones} · movimientos=${d.transacciones}`);
    if (d.declaraciones) console.error(`  declaraciones sobre ella: ${d.declaraciones}`);
    for (const x of d.desfase || []) console.error(`  pendiente en el store: ${x.tabla}/${x.clave} ${x.tipo === "difiere" ? `[${x.columnas.join(",")}]` : `(${x.tipo} en el ledger)`}`);
    process.exit(1);
  }

  const verif = plan.verificaciones.map((v) => `${v.campo}(${v.fuente})`);
  console.log(`onboarding-mantenimiento: QUITAR tarjeta/${plan.etiquetas.join(" + ")} — ${a.confirmar ? "CONFIRMADO" : "SIMULACIÓN"}`);
  console.log(`  institución: ${plan.instituciones.length ? plan.instituciones.join(", ") : "(ninguna)"} · estados, aserciones y movimientos ligados: 0`);
  console.log(`  store: la baja deja de leer ${plan.slots.n} slot(s) [${plan.slots.campos.join(",")}] de ${plan.slots.sesiones.length} sesión(es): ${plan.slots.sesiones.join(", ")}`);
  console.log("         (append-only: esas sesiones NO se reescriben; la baja es una sesión nueva)");
  console.log(`  modelo: tarjetas ${plan.conteos.antes} → ${plan.conteos.despues}; ninguna otra entidad cambia (simulado)`);
  console.log(`  verificaciones que se borran: ${verif.length ? verif.join(", ") : "(ninguna)"}`);
  console.log(`  baja de 'retirar' que se borra: ${plan.retiradas.length ? plan.retiradas.join(", ") : "(ninguna)"}`);
  console.log(`  snapshots de deuda que la nombran: ${plan.snapshots} (historia: NO se tocan)`);

  if (!a.confirmar) {
    console.log("  SIMULACIÓN — no se escribió nada. Para quitarla, repite con --confirmar.");
    process.exit(0);
  }

  const r = reproyectar(store, dbPath, plan.baja);
  const borrados = borrarRestosDeEntidad(r.db, { entidad: "tarjeta", etiquetas: plan.etiquetas });
  // Se COMPRUEBA, no se supone: la tarjeta ya no sale del ledger (ni retirada) y el conteo es el
  // que la simulación predijo.
  const siguen = leerTarjetas(r.db, { incluirRetiradas: true }).filter((t) => plan.etiquetas.some((e) => etiquetasEquivalentes(e, t.etiqueta)));
  if (siguen.length || r.conteos.tarjeta !== plan.conteos.despues) {
    console.error(`onboarding-mantenimiento: ERROR — [verificacion-post-escritura] la tarjeta sigue en el modelo o el conteo no es el simulado (tarjetas=${r.conteos.tarjeta})`);
    process.exit(1);
  }
  console.log(`  QUITADA — baja ${plan.baja.sesion_id} en el store; re-proyectado (tarjeta=${r.conteos.tarjeta}); verificaciones borradas=${borrados.verificaciones} · bajas borradas=${borrados.retiradas}`);
  process.exit(0);
}

// SPEC-tablero§14-H, D2 — las DECLARACIONES se guardan, fechadas (migración 0031). No pasan por
// la sesión ni por la re-proyección: no son una entidad del hogar sino la palabra del capitán
// sobre un mes o un saldo, con su fecha. La fuente es SIEMPRE `declarado` (no hay bandera para
// cambiarla) y la fecha es OBLIGATORIA (sin ella no se puede envejecer).
// EL MONTO LLEGA POR STDIN, JAMÁS POR ARGV: una cifra en argv queda en el historial del shell y a
// la vista en `ps`. `--monto`/`--valor` acá se RECHAZAN por su nombre en vez de ignorarse.
if (cmd === "set-declaracion") {
  ejecutarSetDeclaracion({ a, cmd, json: ACUSE_JSON, acusarRechazo, dbDefault: dbDefault(), migrations: MIGRATIONS });
}

// SPEC-finanzas§pago-hecho — «YA LO PAGUÉ». La ÚNICA escritura de `pago_hecho` (migración 0037):
// la terminal (`sh ops/pagos.sh pague`) y la app local (acto `acciones/pagos-hechos.mjs`, por este
// CLI como hijo con `--json`) escriben por acá, así que la misma marca deja los MISMOS bytes.
//   · el MONTO llega por STDIN —jamás por argv: `--monto`/`--valor` se rechazan por su nombre— o,
//     con `--del-modelo`, es el que el modelo YA prevé para ese tipo (`montoDelModelo`): reteclear un
//     número que el modelo tiene es el dedazo que el carril de atestiguar existe para no cometer;
//   · la fuente es SIEMPRE `declarado` (no hay bandera para cambiarla);
//   · el ESTADO no se escribe: se DERIVA contra la evidencia, y se dice en el acto (una marca sobre
//     algo que un estado ya cubre nace resuelta: no resta nada).
// La salida no lleva montos. Con `--json`, UNA línea por stdout (el contrato hijo↔app).
if (cmd === "marcar-pago" || cmd === "retirar-pago") {
  const json = Boolean(a.json);
  const hoyReal = hoyLocal();
  const ARREGLO_PAGO = {
    "monto-por-argv": "el monto llega por STDIN (una línea, en pesos), nunca por argumento: así no queda en el historial. Usa sh ops/pagos.sh pague.",
    "fuente-no-aplica": "una marca de pago es SIEMPRE `declarado`: no hay fuente que elegir.",
    "del-modelo-sin-tipo": "--del-modelo sólo vale con un tipo que el modelo prevé: minimo o pngi (tarjeta), previsto (préstamo o gasto fijo).",
    "modelo-ilegible": "no se pudo armar el modelo de pagos para tomar el monto: tecléalo (tipo otro, o el mismo tipo sin --del-modelo).",
    "sin-ledger": "no hay ledger en esa ruta: una marca es de una deuda del modelo.",
    "entidad-desconocida": "--etiqueta tiene que ser una deuda VIVA del modelo (la lista va arriba).",
    "marca-duplicada": "ya hay una marca VIVA idéntica (misma deuda, fecha y monto): no se cuenta el pago dos veces.",
    "id-invalido": "--id <n>: el número de la marca (sh ops/pagos.sh pagos los lista).",
    "marca-inexistente": "no hay una marca con ese número.",
    "ya-retirada": "esa marca ya está retirada.",
    ...GLOSA_DE_ERROR_DE_PAGO,
    ...MOTIVOS_DE_PAGO_HECHO,
  };
  const fallar = (cats, extra = {}) => {
    if (json) console.log(JSON.stringify({ version: 1, ok: false, accion: cmd, motivo: cats[0], errores: cats, ...extra }));
    else {
      console.error(`onboarding-mantenimiento: RECHAZADO — [${cats.join(",")}] (leak-safe: categorías, nunca el monto; nada se escribió)`);
      for (const c of cats) if (ARREGLO_PAGO[c]) console.error(`  ${c}: ${ARREGLO_PAGO[c]}`);
    }
    process.exit(1);
  };
  if (a.monto != null || a.valor != null) fallar(["monto-por-argv"]);
  if (a.fuente != null) fallar(["fuente-no-aplica"]);
  const dbPath = a.db || dbDefault();
  if (!existsSync(dbPath)) fallar(["sin-ledger"]);

  if (cmd === "retirar-pago") {
    const id = /^\d+$/.test(String(a.id ?? "")) ? Number(a.id) : null;
    const errs = [];
    if (id == null) errs.push("id-invalido");
    if (!MOTIVOS_DE_RETIRO.includes(a.motivo)) errs.push("motivo-invalido");
    if (errs.length) fallar(errs);
    const db = openLedger(dbPath);
    exigirEscrituraSegura(dbPath, "onboarding-mantenimiento"), migrate(db, MIGRATIONS);
    const fila = leerPagosHechos(db).find((x) => x.id === id);
    if (!fila) fallar(["marca-inexistente"]);
    if (fila.retirado_en != null) fallar(["ya-retirada"]);
    retirarPagoHecho(db, { id, motivo: a.motivo, fecha: hoyReal });
    const despues = leerPagosHechos(db).find((x) => x.id === id);
    if (despues?.retirado_en !== hoyReal) fallar(["marca-inexistente"]);
    if (json) console.log(JSON.stringify({ version: 1, ok: true, accion: cmd, id, entidad: fila.entidad, etiqueta: fila.etiqueta, fecha: fila.fecha, estado: "retirado", motivo: a.motivo, retirado_en: hoyReal }));
    else {
      console.log(`onboarding-mantenimiento: RETIRADA — marca #${id} · ${fila.entidad} ${fila.etiqueta} · pagada el ${fila.fecha} · motivo ${a.motivo}`);
      console.log(`  ${GLOSA_DE_ESTADO.retirado}.`);
    }
    process.exit(0);
  }

  // ── marcar-pago ──
  const delModelo = Boolean(a["del-modelo"]);
  let centavos;
  if (delModelo) {
    if (!["minimo", "pngi", "previsto"].includes(a.tipo)) fallar(["del-modelo-sin-tipo"]);
    // La FORMA se juzga antes de tocar el modelo: un tipo que no aplica a la entidad no es un monto
    // que falte, es otra pregunta (y se dice con su nombre).
    const forma = erroresDePagoHecho({ entidad: a.entidad, etiqueta: a.etiqueta ?? null, fecha: a.fecha ?? null, tipo: a.tipo, centavos: 1 }, { hoy: hoyReal });
    if (forma.length) fallar(forma);
    const leido = leerModeloPagos({ dbPath, raiz: null, hoy: hoyReal, quien: "onboarding-mantenimiento" });
    if (!leido.ok) fallar(["modelo-ilegible"]);
    const r = montoDelModelo(leido.modelo, { entidad: a.entidad, etiqueta: a.etiqueta, tipo: a.tipo });
    if (!r.ok) fallar([r.motivo === "entidad-desconocida" ? "entidad-desconocida" : "modelo-ilegible"], { motivo_del_modelo: r.motivo });
    centavos = r.centavos;
  } else {
    let entrada = "";
    try { entrada = readFileSync(0, "utf8"); } catch { /* sin stdin */ }
    const linea = (entrada.split(/\r?\n/)[0] ?? "").trim().replace(/^\$/, "").replace(/\s+/g, "");
    centavos = parseAmountToCentavos(linea) ?? NaN;
  }
  const marca = { entidad: a.entidad, etiqueta: a.etiqueta ?? null, fecha: a.fecha ?? null, centavos, tipo: a.tipo, declarado_en: hoyReal, traspaso_de: a["traspaso-de"] ?? null };
  const errores = erroresDePagoHecho(marca, { hoy: hoyReal });
  if (errores.length) fallar(errores);

  const db = openLedger(dbPath);
  exigirEscrituraSegura(dbPath, "onboarding-mantenimiento"), migrate(db, MIGRATIONS);
  // La etiqueta se resuelve contra las deudas VIVAS por el cotejo de identidad y se guarda con la
  // CANÓNICA del modelo: el índice único y los mapas de efecto cruzan por ella.
  const vivas = (marca.entidad === "tarjeta" ? leerTarjetas(db) : marca.entidad === "prestamo" ? leerPrestamos(db) : leerGastosFijos(db)).map((x) => x.etiqueta);
  const canonica = vivas.find((e) => e === marca.etiqueta) ?? vivas.find((e) => etiquetasEquivalentes(e, marca.etiqueta));
  if (!canonica) {
    if (!json) console.error(`  ${marca.entidad} vivas en el modelo: ${vivas.join(", ") || "(ninguna)"}`);
    fallar(["entidad-desconocida"]);
  }
  marca.etiqueta = canonica;
  // §pago-hecho-6: el préstamo de un traspaso es uno VIVO del modelo y se guarda con su etiqueta
  // canónica; uno que no existe no se adivina (bajaría la tarjeta sin subir ninguna deuda).
  if (marca.traspaso_de != null) {
    const prestamos = leerPrestamos(db).map((x) => x.etiqueta);
    const de = prestamos.find((e) => e === marca.traspaso_de) ?? prestamos.find((e) => etiquetasEquivalentes(e, marca.traspaso_de));
    if (!de) {
      if (!json) console.error(`  préstamos vivos en el modelo: ${prestamos.join(", ") || "(ninguno)"}`);
      fallar(["traspaso-sin-prestamo"]);
    }
    marca.traspaso_de = de;
  }
  const previa = pagoHechoVivoIdentico(db, marca);
  if (previa != null) fallar(["marca-duplicada"], { id: previa });
  const id = guardarPagoHecho(db, marca);
  // EL ESTADO, DERIVADO EN EL ACTO contra la evidencia que el ledger ya tiene (la misma función del
  // modelo): una marca sobre algo que un estado ya cubre nace resuelta, y se dice.
  const ev = evaluarPagosHechos({
    marcas: leerPagosHechos(db), tarjetas: leerTarjetas(db), evidencia: evidenciaDePagosHechos(db),
    prestamos: leerPrestamos(db), gastosFijos: leerGastosFijos(db),
  }).find((x) => x.id === id);
  if (!ev) fallar(["marca-inexistente"]);
  if (json) {
    console.log(JSON.stringify({
      version: 1, ok: true, accion: cmd, id, entidad: ev.entidad, etiqueta: ev.etiqueta, fecha: ev.fecha, tipo: ev.tipo,
      declarado_en: ev.declarado_en, del_modelo: delModelo, estado: ev.estado, por: ev.por, aplica: ev.aplica, alerta: ev.alerta, motivo: ev.motivo,
      traspaso_de: ev.traspaso_de ?? null,
    }));
  } else {
    const por = ev.por ? ` por ${ev.por}` : "";
    console.log(`onboarding-mantenimiento: MARCADO — pago #${id} · ${ev.entidad} ${ev.etiqueta} · el ${ev.fecha} · ${ev.tipo}${delModelo ? " (monto del modelo)" : ""}`);
    console.log(`  estado: ${ev.estado}${por} — ${ev.glosa}.`);
    if (ev.glosa_motivo) console.log(`  ${ev.motivo}: ${ev.glosa_motivo}.`);
    if (!ev.aplica) console.log("  no resta nada: el documento ya decide esa cifra (manda el documento).");
    if (ev.traspaso_de) console.log(`  por traspaso del préstamo ${ev.traspaso_de}: ${MOTIVOS_DE_PAGO_HECHO["por-traspaso"]}.`);
    console.log("  fuente: declarado (registra, no verifica; el monto vive sólo en el ledger, gitignored).");
  }
  process.exit(0);
}

if (cmd === "presupuesto-set") {
  const p = { categoria: a.categoria, monto_centavos: montoACentavos(a.monto) };
  const v = validarPresupuesto(p);
  if (!v.ok) fail(v.errores);
  const store = a.store || STORE_PRES();
  const actual = existsSync(store) ? JSON.parse(readFileSync(store, "utf8")) : {};
  actual[p.categoria] = p.monto_centavos;
  ensureDir(store);
  writeFileSync(store, `${JSON.stringify(actual, null, 2)}\n`);
  console.log(`onboarding-mantenimiento: presupuesto SET — categoría=${p.categoria} (${Object.keys(actual).length} categorías con target; montos gitignored)`);
  process.exit(0);
}

// I5 (recibo 0400) — CONTESTAR UNA DIFERENCIA entre tu respuesta y un documento (C06): «usar el
// documento» o «mantener mi respuesta en revisión». Es un acto explícito, fechado y con autor; nombra
// la observación que se eligió (`--observacion`, la que la ficha mostró): si el dato ya no está en esa
// diferencia, se niega sin escribir (`resolucion-caducada`). Re-proyecta: el valor puede cambiar.
if (cmd === "resolver-dato") {
  const entidad = a.entidad ?? "prestamo";
  if (!esCampoMigrado(entidad, a.campo) || !a.etiqueta) fail(["dato-no-resoluble"]);
  if (!ACTOS_DE_RESOLUCION.includes(a.acto)) fail(["acto-invalido"]);
  exigirDbStoreParejos(a, { quien: "onboarding-mantenimiento" });
  const dbPath = a.db || dbDefault();
  if (!existsSync(dbPath)) fail(["modelo-ausente"]);
  const autor = autorDeEscritura({ acto: "resolver-dato" });
  const ahora = new Date().toISOString();
  let elegida = null;
  const nuevasDe = (db) => {
    const fila = filaDeEntidad(db, entidad, a.etiqueta);
    const r = fila ? datosDeResolucion(db).porAlcance.get(claveDeAlcance(entidad, fila.etiqueta, a.campo)) : null;
    if (!r || r.estado !== "diferencia") fail(["resolucion-caducada"]);
    elegida = a.acto === "usar-documento" ? r.contra : r.seleccion;
    if (String(elegida.id) !== String(a.observacion)) fail(["resolucion-caducada"]);
    return { resoluciones: [{ entidad, clave: r.clave, campo: a.campo, acto: a.acto, observacion_id: elegida.id, autor: `${autor.quien}:${autor.dispositivo}`, resuelto_en: ahora }] };
  };
  const r = reproyectar(a.store || STORE_SES(), dbPath, null, { nuevasDe });
  const [d] = estadosDeDatos(r.db, entidad, a.etiqueta, [a.campo]);
  if (ACUSE_JSON) console.log(JSON.stringify({ version: 1, ok: true, accion: cmd, escrito: true, entidad, etiqueta: a.etiqueta, campo: a.campo, acto: a.acto, estado: d.estado }));
  else console.log(`onboarding-mantenimiento: dato ${entidad}/${a.etiqueta}.${a.campo} — ${a.acto} → ${NOMBRES_DE_ESTADO[d.estado]} (re-proyectado; valores gitignored)`);
  process.exit(0);
}

// I5 — «BÚSCALO EN UN DOCUMENTO»: deja la pregunta esperando un papel. No lee nada ni promete un
// lector (los PDF se leen en la Mac, H8); se cumple sola cuando llega una observación documental.
// Pedir dos veces la misma no duplica. No toca el modelo: escribe sólo su fila append-only.
if (cmd === "solicitar-dato") {
  const entidad = a.entidad ?? "prestamo";
  if (!esCampoMigrado(entidad, a.campo) || !a.etiqueta) fail(["dato-no-resoluble"]);
  const dbPath = a.db || dbDefault();
  if (!existsSync(dbPath)) fail(["modelo-ausente"]);
  const db = openLedger(dbPath); exigirEscrituraSegura(db, "onboarding-mantenimiento"), migrate(db, MIGRATIONS);
  const fila = filaDeEntidad(db, entidad, a.etiqueta);
  if (!fila) fail(["entidad-inexistente"]);
  const clave = claveDeAlcance(entidad, fila.etiqueta, a.campo).split("|")[1];
  const delAlcance = (xs) => xs.filter((x) => x.entidad === entidad && x.clave === clave && x.campo === a.campo);
  const abierta = solicitudAbierta(delAlcance(leerSolicitudesDato(db)), delAlcance(datosDeResolucion(db).observaciones));
  if (!abierta) {
    const autor = autorDeEscritura({ acto: "solicitar-dato" });
    db.prepare("INSERT INTO solicitud_dato (entidad, clave, campo, autor, pedido_en) VALUES (?,?,?,?,?)")
      .run(entidad, clave, a.campo, `${autor.quien}:${autor.dispositivo}`, new Date().toISOString());
  }
  if (ACUSE_JSON) console.log(JSON.stringify({ version: 1, ok: true, accion: cmd, escrito: !abierta, entidad, etiqueta: fila.etiqueta, campo: a.campo, ya_pedida: Boolean(abierta) }));
  else console.log(`onboarding-mantenimiento: solicitud ${abierta ? "ya estaba pedida" : "anotada"} — ${entidad}/${fila.etiqueta}.${a.campo} espera un documento (se lee en la Mac)`);
  process.exit(0);
}

if (cmd === "slot-set") {
  const v = validarSlotFill(a.slot, a.valor);
  if (!v.ok) fail(v.errores);
  // I5 — un dato migrado se resuelve entre fuentes: por la puerta lateral su slot no ganaría nada
  // (la resolución manda) y la respuesta se perdería callada. Entra por `set-prestamo`.
  const slotMigrado = parseSlotEntidad(a.slot);
  if (slotMigrado && esCampoMigrado(slotMigrado.entidad, slotMigrado.campo)) fail(["campo-solo-por-set"]);
  // SPEC-finanzas§horizontes-H2 — la cadena y el objetivo de una meta entran SÓLO por `set-meta`:
  // acá `depende_de`/`cuenta` no se juzgarían contra el modelo y el objetivo viajaría por argv.
  const slotMeta = parseSlotEntidad(a.slot);
  if (slotMeta?.entidad === "meta" && CAMPOS_META_SOLO_POR_PUERTA.has(slotMeta.campo)) failConArreglo(["campo-solo-por-set-meta"]);
  // D7 = a: ninguna meta se llama como el valor reservado de `depende_de`, tampoco por la puerta lateral.
  if (slotMeta?.entidad === "meta" && esLibreDeDeudas(slotMeta.etiqueta)) failConArreglo(["etiqueta-reservada"]);
  const store = a.store || STORE_SES();
  const sesion = armarSesion({ [a.slot]: a.valor }, a.participante);
  // D3 (a) — slot-set SIN --db sólo anexa al store apuntado (no toca el ledger): eso es seguro
  // y no se juzga. CON --db re-proyecta en los DOS, así que ahí el par viaja junto (recibo 0277).
  if (a.db) exigirDbStoreParejos(a, { quien: "onboarding-mantenimiento" });
  if (a.db) reproyectar(store, a.db, sesion); // re-proyecta (y anexa) si se apunta a un db
  else anexarSesion(store, sesion);
  if (ACUSE_JSON) console.log(JSON.stringify({ version: 1, ok: true, accion: cmd, slot: a.slot, escrito: true }));
  else console.log(`onboarding-mantenimiento: slot LLENADO (§fallback-manual) — slot=${a.slot} (sesión manual append-only; valor gitignored)`);
  process.exit(0);
}

// DRIFT es una VISTA del resolvedor (I6, recibo 0401; SPEC-onboarding§reconciliación-declarado,
// enmienda I0): ya no compara dos montos por argv ni dice «el observado gana». Lee, sin escribir, el
// MISMO resultado que la ficha y Huecos y dice qué datos entre fuentes tienen un papel que no dice lo
// que se usa (diferencia), un ajuste tuyo sobre un papel (ajuste) o tu respuesta en revisión.
// LEAK-SAFE: entidad, etiqueta, campo y estado cerrado; jamás un valor. Exit 1 si hay alguno.
const LECTOR_DE_DRIFT = { tarjeta: leerTarjetas, prestamo: leerPrestamos, cuenta: leerCuentas };
if (cmd === "drift") {
  if (a.declarado != null || a.observado != null) fail(["drift-es-vista"]);
  const dbPath = a.db || dbDefault();
  if (!existsSync(dbPath)) fail(["modelo-ausente"]);
  const db = abrirLedgerLectura(dbPath);
  const vigentes = Object.fromEntries(["tarjeta", "prestamo", "cuenta"].map((e) => [e, LECTOR_DE_DRIFT[e](db)]));
  const resueltos = [...datosDeResolucion(db).porAlcance.values()];
  db.close();
  const ESTADOS_DE_DRIFT = ["diferencia", "ajuste", "en-revision"];
  const filas = resueltos.filter((r) => (!a.entidad || r.entidad === a.entidad) && (!a.campo || r.campo === a.campo)
    && (!a.etiqueta || r.clave === normalizarEtiqueta(a.etiqueta)))
    .map((r) => ({ r, fila: (vigentes[r.entidad] ?? []).find((f) => normalizarEtiqueta(f.etiqueta) === r.clave) }))
    .filter(({ fila }) => fila)
    .sort((x, y) => `${x.r.entidad}|${x.r.clave}|${x.r.campo}`.localeCompare(`${y.r.entidad}|${y.r.clave}|${y.r.campo}`));
  const conDrift = filas.filter(({ r }) => ESTADOS_DE_DRIFT.includes(r.estado));
  console.log(`onboarding-mantenimiento: drift — ${conDrift.length} de ${filas.length} dato(s) entre fuentes con un papel que no dice lo que se usa (vista del resolvedor; no escribe)`);
  for (const { r, fila } of filas) console.log(`  ${ESTADOS_DE_DRIFT.includes(r.estado) ? "≠" : "="} ${r.entidad}/${fila.etiqueta}.${r.campo} — ${NOMBRES_DE_ESTADO[r.estado]}`);
  if (conDrift.some(({ r }) => r.estado === "diferencia")) console.log("  una diferencia se contesta en la ficha (usar el documento o mantener tu respuesta), o con resolver-dato");
  console.log("  (leak-safe: estados, sin montos)");
  process.exit(conDrift.length ? 1 : 0);
}

console.error("onboarding-mantenimiento: subcomando no reconocido (set-tarjeta | set-prestamo | resolver-dato | solicitar-dato | set-evento | set-meta | set-gasto-fijo | set-cuenta | set-ingreso | set-prestacion | set-seguro | set-declaracion | marcar-pago | retirar-pago | vincular-emisores | retirar | reactivar | quitar-tarjeta | presupuesto-set | slot-set | drift)");
process.exit(2);
