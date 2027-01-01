// app-local/insumos — lo que la pantalla LEE antes de cada acto, con la HUELLA de cada archivo
// (SPEC-app-local§1 y §2). IMPURO: lee disco y abre el ledger en el árbol que corre.
//
// CERO ESTADO EN RAM. Cada petición relee el ledger y los tres JSON del capitán, como «Los Huecos»:
// apagar y volver a encender no pierde nada. La huella (sha256) de cada archivo se toma AL LEER y
// viaja en los insumos, así que `aplicar` se niega si alguien lo escribió en el medio (la terminal,
// otra pestaña): `simulacion-caducada`, nada escrito.
//
// LOS JUECES SON LOS DE SIEMPRE: `validarTaxonomia`, `validarLocal`, `normalizarStore`,
// `validarSesion` — los mismos que corren los tres CLI. Lo que cambia es la PALABRA de la negativa:
// la terminal imprime su mensaje y sale; acá vuelve un motivo NOMBRADO que la pantalla dibuja.
//
// El ledger se abre por `openLedger` (confinado al árbol, `SPEC-privacy-finanzas§4`), se lee una vez
// (`leerLedger`) y se CIERRA en el mismo acto: ni un `DatabaseSync` propio, ni una conexión viva
// entre peticiones. Nada de acá imprime.

import { readFileSync, existsSync } from "node:fs";
import { abrirLedgerLectura, tablaExiste, leerIngresos, leerTarjetas, leerPrestamos, leerCuentas } from "../ledger.mjs";
import { RUTAS, RUTAS_DE_ENTRADA, RUTA_DE_ENTRADA, RUTA_DE_ENTRADA_TELEFONO } from "./contrato.mjs";
import { validarTaxonomia } from "../categorizar.mjs";
import { localVacio, validarLocal } from "../categorizacion-local.mjs";
import { normalizarStore } from "../reclasificacion.mjs";
import { normalizarStore as normalizarEtiquetas } from "../etiquetas.mjs";
import { sesionVacia, validarSesion } from "../grupos-residuo.mjs";
import { leerJsonPrivado, shaDeTexto } from "../acciones/json-privado.mjs";
import { pendienteDeAplicar } from "../categorizacion-aplicado.mjs";
import { armarInsumos, leerLedger } from "../acciones/comun.mjs";
import { leerTableroHogar } from "../tablero-hogar-disco.mjs";
import { estadoPorBajar } from "../tablero-hogar-modelo.mjs";

/** Las negativas de la lectura, con su glosa (huecos como dato). */
export const GLOSAS_DE_INSUMOS = Object.freeze({
  "taxonomia-ilegible": "no se pudo leer la taxonomía",
  "taxonomia-invalida": "la taxonomía no pasa su validador",
  "local-ilegible": "el archivo de reglas locales no es JSON válido",
  "local-invalido": "el archivo de reglas locales no pasa su validador (pídele a quien mantiene la app que lo revise)",
  "store-ilegible": "el archivo de correcciones a mano no es JSON válido",
  "etiquetas-ilegible": "el archivo de etiquetas (para quién · quién la hizo) no es JSON válido",
  "sesion-ilegible": "el archivo de la sesión de grupos no es JSON válido",
  "sesion-invalida": "el archivo de la sesión de grupos no pasa su validador (es sólo la memoria de lo saltado y lo partido: borrarlo vuelve a mostrar todo)",
  "sin-ledger": "no hay libro de movimientos en esa ruta",
  "ledger-sin-transacciones": "el libro de movimientos no tiene transacciones",
});

/**
 * A dónde lleva `/entrar`: el destino pedido si es de la lista cerrada (si no, el tablero; en un teléfono, «Tus tarjetas»), salvo que el
 * libro esté recién creado: el tablero no tendría qué mostrar y se entra por «Tu registro».
 */
export function destinoDeEntrada(destino, rutaDb, { telefono = false } = {}) {
  const entra = RUTAS_DE_ENTRADA.includes(destino) ? destino : telefono ? RUTA_DE_ENTRADA_TELEFONO : RUTA_DE_ENTRADA;
  return [RUTAS.tablero, RUTAS.portada, RUTAS.tarjetas].includes(entra) && libroSinMovimientos(rutaDb) ? RUTAS.registro : entra;
}

/**
 * ¿El libro existe y aún no tiene un solo movimiento? Es lo que decide que la app ENTRE en «Tu
 * registro» (la bienvenida) y no en un tablero sin dato. Cualquier fallo de lectura es «no»: ante la
 * duda la entrada sigue siendo la de siempre.
 */
export function libroSinMovimientos(rutaDb) {
  if (!existsSync(rutaDb)) return false;
  let db;
  try {
    db = abrirLedgerLectura(rutaDb);
    return tablaExiste(db, "transaccion") && db.prepare("SELECT COUNT(*) AS n FROM transaccion").get().n === 0;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

/**
 * The three facts the guided start is made of, as counts: income rows, accounts + cards + loans (the retired
 * ones do not count), and movements (a statement that was read leaves them). A read that fails is «none of
 * the three» only for that fact: the guided start then asks for it again, which costs a click and never shows
 * a figure that is not there.
 */
export function leerInicio(rutaDb) {
  const cero = { ingresos: 0, cosas: 0, movimientos: 0 };
  if (!existsSync(rutaDb)) return cero;
  let db;
  try {
    db = abrirLedgerLectura(rutaDb);
    return {
      ingresos: leerIngresos(db).length,
      cosas: leerTarjetas(db).length + leerPrestamos(db).length + leerCuentas(db).length,
      movimientos: tablaExiste(db, "transaccion") ? db.prepare("SELECT COUNT(*) AS n FROM transaccion").get().n : 0,
    };
  } catch {
    return cero;
  } finally {
    db?.close();
  }
}

/**
 * Lee los insumos. `rutas` = {db, local, store, sesion, taxonomia, aplicado?, etiquetas?}; `hoy` = AAAA-MM-DD.
 * `insumos.aplicado` dice si hay algo PENDIENTE DE APLICAR (D9): la huella de los tres JSON de ahora
 * contra la del registro que deja `categorizar --aplicado` (`lib/categorizacion-aplicado.mjs`). Sin
 * `rutas.aplicado` no se sabe dónde está el registro y se dice `sin-registro`, jamás «al día».
 * @returns {{ok:true, insumos} | {ok:false, motivo:string, errores?:string[]}}
 */
export function leerInsumos(rutas, { hoy } = {}) {
  let tax;
  let shaTax;
  try {
    const bytes = readFileSync(rutas.taxonomia);
    shaTax = shaDeTexto(bytes);
    tax = JSON.parse(bytes.toString("utf8"));
  } catch { return { ok: false, motivo: "taxonomia-ilegible" }; }
  const vt = validarTaxonomia(tax);
  if (!vt.ok) return { ok: false, motivo: "taxonomia-invalida", errores: vt.errores };

  const l = leerJsonPrivado(rutas.local);
  if (l.existe && !l.ok) return { ok: false, motivo: "local-ilegible" };
  const local = l.existe ? l.valor : localVacio();
  if (l.existe) {
    const v = validarLocal(local, tax);
    if (!v.ok) return { ok: false, motivo: "local-invalido", errores: v.errores };
  }
  const s = leerJsonPrivado(rutas.store);
  if (s.existe && !s.ok) return { ok: false, motivo: "store-ilegible" };
  const et = rutas.etiquetas ? leerJsonPrivado(rutas.etiquetas) : { existe: false, sha: null };
  if (et.existe && !et.ok) return { ok: false, motivo: "etiquetas-ilegible" };
  const ses = leerJsonPrivado(rutas.sesion);
  if (ses.existe && !ses.ok) return { ok: false, motivo: "sesion-ilegible" };
  const sesion = ses.existe ? ses.valor : sesionVacia();
  if (ses.existe) {
    const v = validarSesion(sesion);
    if (!v.ok) return { ok: false, motivo: "sesion-invalida", errores: v.errores };
  }

  if (!existsSync(rutas.db)) return { ok: false, motivo: "sin-ledger" };
  const db = abrirLedgerLectura(rutas.db);
  let ledger;
  try {
    if (!tablaExiste(db, "transaccion")) return { ok: false, motivo: "ledger-sin-transacciones" };
    ledger = leerLedger(db);
  } finally {
    db.close();
  }
  const insumos = armarInsumos({
    tax, local, store: s.existe ? normalizarStore(s.valor) : null, sesion, ledger,
    etiquetas: et.existe ? normalizarEtiquetas(et.valor) : null,
    rutas: { local: rutas.local, store: rutas.store, sesion: rutas.sesion, etiquetas: rutas.etiquetas ?? null },
    shas: { local: l.sha, store: s.sha, sesion: ses.sha, etiquetas: et.sha },
    hoy,
  });
  const aplicado = pendienteDeAplicar(rutas.aplicado ? leerJsonPrivado(rutas.aplicado) : null, { local: l.sha, store: s.sha, taxonomia: shaTax });
  return {
    ok: true,
    insumos: { ...insumos, aplicado },
  };
}

/**
 * EL TABLERO DEL HOGAR (`/tablero`), leído por su armado único (`lib/tablero-hogar-disco.mjs`): el
 * MISMO `ModeloPagos` que la puerta del teléfono, en SÓLO LECTURA, con la categorización VIVA de
 * esta app (las rutas de `rutas`, no las de siempre) y la cobertura bajo `raiz`. El `nivel` es el
 * `?nivel=` de la pantalla: elige qué se dibuja, no escribe nada. `puente` is the parents' shared book already read for
 * the administrator (FC-Entry 153), or null for a board that does not read it.
 * @returns {{ok:true, tablero:object} | {ok:false, motivo:string}}
 */
export function leerTablero(rutas, { hoy, nivel = null, raiz = null, bitacora, extra = null, tambienVentanas = [], puente = null } = {}) {
  if (!existsSync(rutas.db)) return { ok: false, motivo: "sin-ledger" };
  try {
    const r = leerTableroHogar({
      dbPath: rutas.db, raiz, hoy, nivel, quien: "app-local /tablero",
      categorizacion: { taxonomyPath: rutas.taxonomia, localPath: rutas.local, storePath: rutas.store },
      ...(bitacora ? { bitacora } : {}), extra, tambienVentanas, puente,
    });
    if (!r.ok) return { ok: false, motivo: r.motivo };
    // El chip «estados por bajar» lleva al PRIMER pendiente que cuenta, con el MISMO juez (recibo 0426).
    return r.tablero ? { ok: true, tablero: r.tablero, pendientes: r.pendientes, modelo: r.modelo, adicional: r.adicional, porVentana: r.porVentana ?? {}, estado_por_bajar: r.pendientes?.lista.find(estadoPorBajar) ?? null }
      : { ok: false, motivo: r.tablero_motivo };
  } catch (e) {
    return { ok: false, motivo: e?.codigo ?? e?.code ?? "tablero-ilegible" };
  }
}
