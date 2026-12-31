// app-local/app — EL DESPACHO de la app local (SPEC-app-local§5). Sin socket.
//
// `manejar({metodo, ruta, consulta, cuerpo, ctx})` → `{codigo, cuerpo, tipo, despues?}`. El socket,
// el portero (Host · Origin · cookie), el reloj y el apagado viven en el receptor
// (`scripts/onboarding-formulario.mjs --app`); acá llega una petición YA admitida y ya parseada, así
// que la app entera se prueba sin abrir un puerto.
//
// ACÁ NO SE DECIDE NADA (§3). Este módulo ENRUTA, lee los insumos (`insumos.mjs`), llama a las
// MISMAS acciones que la terminal (`lib/acciones/`: `grupos`, `reclasificar`, `vivienda`, `reglas`, `aplicar`)
// y arma el ESTADO de la página (`contrato.mjs`) para que la vista lo dibuje. Qué grupo va primero,
// qué captura una regla, si roba, si una respuesta entra, si un mes queda resuelto y si el token
// coincide: todo eso lo contestan las acciones. Un `if` sobre una categoría o un importe en este
// archivo significa que la decisión está mal puesta.
//
// UN POST ES UN ACTO CON SU ACUSE (§1). `…/simular` NO escribe: devuelve la página con el plan y su
// TOKEN. `…/guardar` vuelve a leer TODO del disco, vuelve a simular la MISMA respuesta y le pasa el
// token que trajo el formulario a `aplicar`, que compara: si el ledger o un archivo del capitán
// cambiaron desde que se dibujó el plan, el token no coincide y se contesta 409
// `simulacion-caducada` sin escribir nada. El acuse se arma releyendo el disco después de escribir.
//
// Financial plans are recomputed from disk. Unlike those plans, the CFO conversation belongs
// to one visit and intentionally disappears when the local server stops.
//
// LEAK-SAFE HACIA LA TERMINAL POR CONSTRUCCIÓN: este módulo no imprime. Lo que devuelve es la
// página del capitán, con sus montos (D2), y el receptor sólo escribe `método ruta → código`.

import { RUTAS, RUTAS_RETIRADAS } from "./contrato.mjs";
import { leerInsumos } from "./insumos.mjs";
import { GLOSAS_DE_ACCION } from "../acciones/comun.mjs";
import { conEscritura, textoDeConflicto, recursosDeApp } from "../escritura-real.mjs";
import { MARCA_DE_VERSION, MARCA_DE_HOGAR, conVersionEnCabeza, conHogarEnCabeza } from "./pantallas/marco.mjs";
import { nombreDelHogarEnLaMac } from "../hogares-mac.mjs";
import { nombreDelHogar, personasDelHogar } from "./hogar-de-tarjetas.mjs";
import { novedades as actoNovedades } from "../acciones/novedades.mjs";
import { hoyLocal } from "../fecha-local.mjs";
import { HTML, base, dibujar, glosa, hueco, rechazo } from "./rutas/comun.mjs";
import { RUTEO_ESTADOS, contextoEstados } from "./rutas/estados.mjs";
import { RUTEO_GRUPOS } from "./rutas/grupos.mjs";
import { RUTEO_COLAS } from "./rutas/colas.mjs";
import { RUTEO_ETIQUETAS } from "./rutas/etiquetas.mjs";
import { RUTEO_PROPUESTAS } from "./rutas/propuestas.mjs";
import { RUTEO_PROPUESTAS_ASESOR } from "./rutas/propuestas-asesor.mjs";
import { RUTEO_VIVIENDA } from "./rutas/vivienda.mjs";
import { RUTEO_REGLAS } from "./rutas/reglas.mjs";
import { RUTEO_APLICAR } from "./rutas/aplicar.mjs";
import { RUTEO_TABLERO } from "./rutas/tablero.mjs";
import { RUTEO_TARJETAS } from "./rutas/tarjetas.mjs";
import { RUTEO_LIBRO, despacharLibro, conBarraDelHogar, esLibroCompartido, inicioDelHogar } from "./rutas/libro.mjs";
import { tipoDelHogar } from "../acciones/libro.mjs";
import { RUTEO_HOGARES } from "./rutas/hogares-mac.mjs";
import { RUTEO_PREPARADOS } from "./rutas/preparados.mjs";
import { RUTEO_PUENTE } from "./rutas/puente.mjs";
import { RUTEO_PAGOS } from "./rutas/pagos.mjs";
import { RUTEO_REGISTRO } from "./rutas/registro.mjs";
import { RUTEO_INGRESO } from "./rutas/ingreso.mjs";
import { RUTEO_CONTADOR } from "./rutas/contador.mjs";
import { RUTEO_REFINANCIAR } from "./rutas/refinanciar.mjs";
import { RUTEO_BAJA } from "./rutas/baja.mjs";
import { RUTEO_HUECOS } from "./rutas/huecos.mjs";
import { RUTEO_BUSCAR } from "./rutas/buscar.mjs";
import { RUTEO_ESCENARIO } from "./rutas/escenario.mjs";
import { RUTEO_GASTO } from "./rutas/gasto.mjs";
import { RUTEO_SUSCRIPCIONES } from "./rutas/suscripciones.mjs";
import { RUTEO_LECTURAS } from "./rutas/lecturas.mjs";
import { RUTEO_PRESUPUESTO } from "./rutas/presupuesto.mjs";
import { RUTEO_CORREGIR } from "./rutas/corregir.mjs";
import { RUTEO_ACTIVIDAD } from "./rutas/actividad.mjs";
import { RUTEO_SALDO_HOY } from "./rutas/saldo-hoy.mjs";
import { RUTEO_ANOTAR } from "./rutas/anotar.mjs";
import { RUTEO_ANOTAR_LINEA } from "./rutas/anotar-linea.mjs";
import { CFO_ROUTES } from './rutas/cfo.mjs';
import { RUTEO_SEMANA } from "./rutas/semana.mjs";
import { RUTEO_APARATOS } from "./rutas/aparatos.mjs";
import { RUTEO_AGENTES } from "./rutas/agentes.mjs";
import { RUTEO_MONTOS } from "./rutas/montos.mjs";
import { montosOcultos } from "../acciones/montos.mjs";
import { conControlDeMontos, controlDeMontos } from "./montos-ocultos.mjs";
import { paginaDeMontosOcultos } from "./pantallas/montos-ocultos.mjs";
import { invalidarLecturasDeBandeja } from "./rutas/bandeja.mjs";

// Lo que otros módulos y pruebas importan de acá vive en su pantalla.
export { GLOSAS_DEL_DESPACHO, filaVista } from "./rutas/comun.mjs";
export { hrefNivel } from "./rutas/tablero.mjs";
export { pedidoDeCuerpo } from "./rutas/registro.mjs";
export { pedidoDeRefinanciar } from "./rutas/refinanciar.mjs";


const RUTAS_SIN_LIBRO = Object.freeze([RUTAS.aparatos, RUTAS.aparatosEmparejar, RUTAS.aparatosEmparejarAtajo, RUTAS.aparatosEncender, RUTAS.atajoEmparejar, RUTAS.aparatosRevocar,
  RUTAS.aparatosPersona, RUTAS.aparatosRol, RUTAS.hogares, RUTAS.hogaresCrear,
  RUTAS.manifiesto, RUTAS.icono32, RUTAS.icono180, RUTAS.icono192, RUTAS.icono512]);

const RUTEO = Object.freeze({
  ...RUTEO_GRUPOS,
  ...RUTEO_COLAS,
  ...RUTEO_ETIQUETAS,
  ...RUTEO_PROPUESTAS,
  ...RUTEO_PROPUESTAS_ASESOR,
  ...RUTEO_VIVIENDA,
  ...RUTEO_REGLAS,
  ...RUTEO_APLICAR,
  ...RUTEO_TABLERO,
  ...RUTEO_TARJETAS,
  ...RUTEO_LIBRO,
  ...RUTEO_HOGARES,
  ...RUTEO_PREPARADOS,
  ...RUTEO_PUENTE,
  ...RUTEO_PAGOS,
  ...RUTEO_REGISTRO,
  ...RUTEO_INGRESO,
  ...RUTEO_CONTADOR,
  ...RUTEO_REFINANCIAR,
  ...RUTEO_BAJA,
  ...RUTEO_HUECOS,
  ...RUTEO_BUSCAR,
  ...RUTEO_ESCENARIO,
  ...RUTEO_GASTO,
  ...RUTEO_SUSCRIPCIONES,
  ...RUTEO_LECTURAS,
  ...RUTEO_PRESUPUESTO,
  ...RUTEO_CORREGIR,
  ...RUTEO_ESTADOS,
  ...RUTEO_ACTIVIDAD,
  ...RUTEO_SALDO_HOY,
  ...RUTEO_ANOTAR,
  ...RUTEO_ANOTAR_LINEA,
  ...RUTEO_SEMANA,
  ...CFO_ROUTES,
  ...RUTEO_APARATOS,
  ...RUTEO_AGENTES,
  ...RUTEO_MONTOS,
});

// «Ocultar montos»: with the Mac window's amounts hidden only these routes of the table answer as usual. The board draws
// the phones' projection without amounts; the switch and the app's icons carry no figure. Every other page and form of
// the table answers the notice instead and runs nothing, so no page has a second drawing to keep. What the table does not
// hold (shutting the app down, a retired address that only redirects, 404 and 405) carries no figure either.
const CON_MONTOS_OCULTOS = new Set([`GET ${RUTAS.tablero}`, `POST ${RUTAS.montos}`,
  ...[RUTAS.manifiesto, RUTAS.icono32, RUTAS.icono180, RUTAS.icono192, RUTAS.icono512].map((r) => `GET ${r}`)]);

/** Las rutas que existen, con cualquier método (para distinguir 404 de 405); las retiradas también. */
export const RUTAS_CONOCIDAS = Object.freeze([...new Set([...Object.keys(RUTEO).map((k) => k.split(" ")[1]), RUTAS.apagar, ...Object.keys(RUTAS_RETIRADAS)])]);

/** Inventario del despacho real para H6: la prueba exige clase por método y ruta. */
export const RUTAS_HTTP_APP = Object.freeze([
  ...Object.keys(RUTEO), `POST ${RUTAS.apagar}`,
  ...Object.keys(RUTAS_RETIRADAS).map((ruta) => `GET ${ruta}`),
]);

/**
 * EL DESPACHO. `ctx` = {rutas:{db, local, store, sesion, taxonomia, sesiones?, aplicado?, etiquetas?}, raiz?, hoy?, apagar(motivo), ejecutar?}.
 * `sesiones` es el store de sesiones del MODELO (el par de `--db` de los `set-*`): sin él, la ficha se
 * lee y se simula, pero no se guarda (`registro-sin-store`).
 * `hoy` existe para las pruebas; sin él, el día del calendario LOCAL (`hoyLocal`, el mismo de los
 * CLI y con el que el escritor fecha una marca de «ya lo pagué»). `ejecutar` (sólo para las
 * pruebas) sustituye al hijo. Las rutas de GUARDAR de P6, de la ficha y del nivel devuelven una PROMESA.
 */
export function manejar(entrante) {
  // An act (anything but a GET) closes the shared reads of the statements page at its start and at its end.
  if (entrante.metodo === "GET") return atender(entrante);
  invalidarLecturasDeBandeja(entrante.ctx);
  const r = atender(entrante);
  if (typeof r?.then === "function") return r.finally(() => invalidarLecturasDeBandeja(entrante.ctx));
  invalidarLecturasDeBandeja(entrante.ctx);
  return r;
}

function atender(entrante) {
  // «Ocultar montos» and the household's kind are read ONCE per request, so the page, the bar's control and its sections agree.
  const ctx = { ...entrante.ctx, ocultarMontos: montosOcultos(entrante.ctx), tipoDeHogar: tipoDelHogar(entrante.ctx.raiz) };
  const peticion = { ...entrante, ctx };
  const r = ctx.ocultarMontos ? manejarConMontosOcultos(peticion) : manejarConCandado(peticion);
  const final = (y) => conMontos(conVersion(conHogar(conBarraDelHogar(y, ctx), ctx), ctx), peticion);
  // A page that needs launchd answers `{deferred}` from inside the write lock; it is awaited here, once the lock is released.
  const withVersion = (x) => (typeof x?.deferred === "function" ? x.deferred() : Promise.resolve(x)).then(final);
  if (typeof r?.then === "function" || typeof r?.deferred === "function") return typeof r.then === "function" ? r.then(withVersion) : withVersion(r);
  return final(r);
}

/** The address of a page as the person asked for it, query included, so «Mostrar montos» opens it again with its filter. */
function direccionDe(ruta, consulta) {
  const q = new URLSearchParams(consulta ?? {}).toString();
  return q ? `${ruta}?${q}` : ruta;
}

/**
 * Hidden amounts: the routes of `CON_MONTOS_OCULTOS`, and those the table does not hold (404, 405, retired), answer as usual; the rest
 * answer the notice. A shared book has no board, so its notice offers no way to one, and a form's notice goes back to its cards.
 */
function manejarConMontosOcultos(peticion) {
  const { metodo, ruta, consulta, ctx } = peticion;
  const clave = `${metodo} ${ruta}`;
  if (CON_MONTOS_OCULTOS.has(clave) || !RUTEO[clave]) return manejarConCandado(peticion);
  const libro = esLibroCompartido(ctx);
  if (metodo === "GET") return { codigo: 200, tipo: HTML, cuerpo: paginaDeMontosOcultos({ volver: direccionDe(ruta, consulta), libro }) };
  return { codigo: 409, tipo: HTML, cuerpo: paginaDeMontosOcultos({ volver: inicioDelHogar(ctx), noHecho: true, libro }) };
}

/** The bar's control goes where `pagina()` left its placeholder: never on a phone, never where the Mac has no place to keep the mode. */
function conMontos(r, { metodo, ruta, consulta, ctx }) {
  if (typeof r?.cuerpo !== "string") return r;
  const tieneLugar = ctx.via !== "hogar" && typeof ctx.rutas?.ocultarMontos === "string";
  const volver = metodo === "GET" && RUTEO[`GET ${ruta}`] ? direccionDe(ruta, consulta) : inicioDelHogar(ctx);
  return { ...r, cuerpo: conControlDeMontos(r.cuerpo, tieneLugar ? controlDeMontos({ oculto: ctx.ocultarMontos, volver, enBarra: true }) : null) };
}

/**
 * V4 (SPEC-app-local§version-en-la-cabeza): la barra de `--app` dice qué versión corre, del registro
 * de V3 en `ctx.raiz`, el MISMO lector de «Novedades». Sin `ctx.raiz` (no hay de dónde leer) o en
 * `--hogar` (su cara ya lleva «Novedades», P3) la marca se quita sin rastro.
 */
function conVersion(r, ctx) {
  if (typeof r?.cuerpo !== "string" || !r.cuerpo.includes(MARCA_DE_VERSION)) return r;
  const instalada = ctx?.raiz && ctx.via !== "hogar" ? actoNovedades.instalada({ raiz: ctx.raiz, adelanto: ctx.adelanto }) : null;
  // Reading the cached offer never contacts the release source.
  return { ...r, cuerpo: conVersionEnCabeza(r.cuerpo, instalada, instalada ? actoNovedades.oferta({ raiz: ctx.raiz }) : null) };
}

/**
 * The household's name in the Mac window's bar, the way to «Tus hogares»: the name the Mac-level list gives it, or, before it
 * is listed, the one «Tus tarjetas» says. On the phone (`--hogar`) and with no household folder the mark goes without a trace.
 */
function conHogar(r, ctx) {
  if (typeof r?.cuerpo !== "string" || !r.cuerpo.includes(MARCA_DE_HOGAR)) return r;
  const nombre = ctx?.raiz && ctx.via !== "hogar" ? (nombreDelHogarEnLaMac(ctx.raiz) ?? nombreDelHogar(personasDelHogar(ctx).personas)) : null;
  return { ...r, cuerpo: conHogarEnCabeza(r.cuerpo, nombre) };
}

function manejarConCandado(peticion) {
  const { metodo, ruta, ctx } = peticion;
  // Toma ANTES de releer y re-simular; cubre también los actos que delegan en un hijo.
  const guarda = metodo === "POST" && Object.entries(RUTAS).some(([k, v]) => /Guardar$|Aplicar$/.test(k) && v === ruta);
  if (!guarda) return manejarSinCandado(peticion);
  const rutas = recursosDeApp(ctx, { documentos: [RUTAS.bandejaOrdenarGuardar, RUTAS.estadosRecibirGuardar, RUTAS.estadosGuardar].includes(ruta) });
  // «Ya lo pagué» has no «simular» button: its refusals say which button to press again.
  const enPalabras = ruta === RUTAS.pagosGuardar || ruta === RUTAS.pagosRetirarGuardar;
  const conflicto = (autor, opciones) => rechazo(enPalabras ? "No se guardó nada" : "Vuelve a simular", [{ clase: opciones?.enCurso ? "escritura-en-curso" : "simulacion-caducada", glosa: textoDeConflicto(autor, { ...opciones, enPalabras }) }], 409);
  const datos = { db: ctx.rutas.db, quien: ctx.quien ?? "titular:mac", via: ctx.via ?? "app-local", acto: ruta.slice(1).replaceAll("/", ".") };
  try {
    if (ruta === RUTAS.bandejaCargarGuardar) return conCandadoHastaElFin(rutas, datos, () => manejarSinCandado(peticion));
    return conEscritura(rutas, datos, () => manejarSinCandado(peticion));
  } catch (e) {
    if (e.codigo === "libro-mas-nuevo-que-el-codigo") return rechazo("Actualiza la versión", [{ clase: e.codigo, glosa: GLOSAS_DE_ACCION[e.codigo] }], 409);
    if (e.codigo !== "escritura-en-curso") throw e;
    return conflicto(e.autor, { enCurso: true, huerfano: e.huerfano });
  }
}

/**
 * La carga en segundo plano (recibo 0429): el acto devuelve `{respuesta, fin}`; la respuesta sale en
 * cuanto la carga arranca y el candado sigue tomado hasta que `fin` se cumple. Una respuesta sin `fin`
 * (una negativa) suelta el candado al responder, como cualquier guardar. El candado se toma igual que
 * siempre: si no se puede, `conEscritura` lanza aquí mismo y `manejarConCandado` responde 409.
 */
function conCandadoHastaElFin(rutas, datos, manejarlo) {
  let responder;
  let fallar;
  let respondida = false;
  const respuesta = new Promise((ok, no) => { responder = (v) => { respondida = true; ok(v); }; fallar = no; });
  const trabajo = conEscritura(rutas, datos, () => Promise.resolve(manejarlo()).then((v) => {
    if (!v?.fin) { responder(v); return v; }
    responder(v.respuesta);
    return v.fin;
  }));
  // Un fallo ANTES de responder llega a quien pidió; uno DESPUÉS ya lo dice la corrida de cada documento.
  trabajo.then(() => {}, (e) => { if (!respondida) fallar(e); });
  return respuesta;
}

function manejarSinCandado({ metodo, ruta, consulta = {}, cuerpo = {}, archivos = null, ctx }) {
  // Una ruta RETIRADA lleva a la que la reemplaza (303, sin leer nada): un marcador viejo no da 404.
  if (Object.hasOwn(RUTAS_RETIRADAS, ruta)) {
    if (metodo !== "GET") return rechazo("No se pide así", [hueco("metodo-no-admitido")], 405);
    // `/huecos?tablero=` conserva el panel: ahora es el filtro del paso «Confirmar un dato» de Tu registro.
    const filtro = ruta === RUTAS.huecos && typeof consulta.tablero === "string" && consulta.tablero ? `?tablero=${encodeURIComponent(consulta.tablero)}` : "";
    return { codigo: 303, tipo: HTML, cuerpo: "", cabeceras: { location: RUTAS_RETIRADAS[ruta].replace(/(#|$)/, `${filtro}$1`) } };
  }
  if (ruta === RUTAS.apagar) {
    if (metodo !== "POST") return rechazo("No se apaga así", [hueco("metodo-no-admitido")], 405);
    return { ...dibujar(base("apagada")), despues: () => ctx.apagar("botón de la pantalla") };
  }
  const f = RUTEO[`${metodo} ${ruta}`];
  if (f && ruta === RUTAS.montos) return f(null, { cuerpo: cuerpo ?? {}, ctx, conocidas: RUTAS_CONOCIDAS });
  if (!f) {
    return RUTAS_CONOCIDAS.includes(ruta)
      ? rechazo("No se pide así", [hueco("metodo-no-admitido")], 405)
      : rechazo("No hay nada acá", [hueco("ruta-inexistente")], 404);
  }
  // UN «hoy» para toda la petición, el del calendario del capitán (recibo 0309): antes el tablero
  // usaba el de UTC y «ya lo pagué» el local, y de noche no coincidían.
  const hoy = ctx.hoy ?? hoyLocal();
  // A household of kind «Libro compartido» answers its cards, its sheets and its acts from its book, and has no CFO and no
  // finance pages; every other household goes on below as before.
  const delLibro = despacharLibro({ metodo, ruta, consulta, cuerpo, archivos, ctx, hoy });
  if (delLibro) return delLibro;
  if (Object.hasOwn(CFO_ROUTES, `${metodo} ${ruta}`)) return f(null, { ctx, hoy, consulta, cuerpo });
  // PP1: la lectura del registro/ficha compone sus propios insumos; las categorías
  // ilegibles no pueden impedir consultar los datos ni su puesta a punto. The accountant's package reads its own
  // year read-only and says so itself when the ledger or the categories are missing.
  if ([RUTAS.registro, RUTAS.registroFicha, RUTAS.registroContador, RUTAS.agentesEncender, RUTAS.agentesApagar].includes(ruta)) return f(null, { metodo, ruta, consulta, cuerpo, ctx, hoy });
  // El historial sólo necesita su log: sigue disponible aunque el libro no se pueda abrir.
  if (ruta === RUTAS.historial) return f(null, { ctx, consulta: consulta ?? {} });
  // Novedades lee el registro de la versión, las notas trackeadas, el git de la raíz y el log de self-audit (su «Tu instalación»): no abre el libro.
  if (ruta === RUTAS.novedades) return f(null, { ctx, hoy });
  // «Aparatos» y la identidad de la app sólo leen el disco del hogar o bytes fijos: tampoco abren el libro.
  if (RUTAS_SIN_LIBRO.includes(ruta)) return f(null, { ctx, cuerpo: cuerpo ?? {}, consulta: consulta ?? {} });
  // El atajo «Gasto» escribe por el acto de la línea, que abre el libro por su cuenta: no necesita los insumos de una página.
  if (ctx.atajo?.llave && metodo === "POST" && ruta === RUTAS.anotarLinea) return f(null, { ctx, cuerpo: cuerpo ?? {}, hoy });
  const rutasEstados = [RUTAS.estados, RUTAS.estadosRecibirGuardar, RUTAS.estadosSimular, RUTAS.estadosGuardar, RUTAS.estadosOcrSimular, RUTAS.estadosOcrGuardar,
    RUTAS.bandejaOrdenarSimular, RUTAS.bandejaOrdenarGuardar, RUTAS.bandejaCargarSimular, RUTAS.bandejaCargarGuardar];
  if (rutasEstados.includes(ruta)) {
    const c = contextoEstados(ctx, hoy, consulta);
    if (c.negativa) return c.negativa;
    return f(null, { cuerpo, consulta, ctx, hoy, archivos, ejecutar: ctx.ejecutar, cuentaEstados: c.cuenta, destinoEstados: c.destino });
  }
  const releer = () => leerInsumos(ctx.rutas, { hoy });
  const li = releer();
  if (!li.ok && ruta === RUTAS.ordenarCompras) return f(null, { consulta, hoy, ctx });
  if (!li.ok) return rechazo("No se pudieron leer los insumos", [hueco("insumos-invalidos", [li.motivo, ...(li.errores ?? [])].join(", "))], 500);
  return f(li.insumos, { metodo, ruta, consulta: consulta ?? {}, cuerpo: cuerpo ?? {}, archivos, releer, ctx, hoy, ejecutar: ctx.ejecutar });
}
