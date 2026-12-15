// Los bloques de lo que fue «Salud de tus datos» (hoy repartidos donde se actúa): sólo lectura. Cada bloque compone su juez existente; lo que no se
// pudo observar queda null. La salida contiene sólo cuentas sin números, fechas y conteos.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkCode, MANIFEST_IN_FOLDER, parseManifest } from "../app-code-manifest.mjs";
import { abrirLedgerLectura, tablaExiste, leerAserciones, movimientosPorEstado } from "../ledger.mjs";
import { mapaDesdeDisco } from "../cobertura-disco.mjs";
import { declararCobertura } from "../cobertura-declarada.mjs";
import { vistaDeDescargas } from "../descargas.mjs";
import { evaluarAserciones } from "../aserciones.mjs";
import { leerPendientesDatos, clasificacionDelLibro } from "../pendientes-datos-disco.mjs";
import { nombreDeCuentaDeCobertura } from "../nombres-del-hogar.mjs";

const CODIGO = fileURLToPath(new URL("../../../", import.meta.url));
const intentar = (fn) => { try { return fn(); } catch { return null; } };

/** Del log del canary sólo sale su último cierre reconocido; nunca prosa libre. */
export function ultimoCanary(texto) {
  const cierres = [...String(texto).matchAll(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)  self-audit (OK|ALARMA \(exit \d+\))$/gm)];
  const m = cierres.at(-1);
  return m ? { fecha: m[1], estado: m[2] === "OK" ? "ok" : "alarma" } : null;
}

// Sin git (la copia que instala finco.app): el manifiesto del código, probado archivo por archivo contra sí mismo.
export function versionDeManifiesto(codigo) {
  const texto = readFileSync(join(codigo, MANIFEST_IN_FOLDER), "utf8");
  const m = parseManifest(texto);
  if (!m?.tag || !checkCode({ codeRoot: codigo, manifestText: texto, version: m.tag, commit: m.commit }).ok) return null;
  return { revision: m.commit.slice(0, 7), etiqueta: m.tag };
}

function versionDe(raiz) {
  const git = (args) => execFileSync("git", ["-C", raiz, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const revision = intentar(() => git(["rev-parse", "--short=7", "HEAD"]));
  if (!/^[a-f0-9]{7,40}$/.test(revision ?? "")) return intentar(() => versionDeManifiesto(CODIGO));
  const tag = intentar(() => git(["describe", "--tags", "--exact-match", "--match", "v[0-9]*", "HEAD"]));
  return { revision, etiqueta: /^v\d+\.\d+(?:\.\d+)?$/.test(tag ?? "") ? tag : null };
}

/** Los bloques que antes eran «Salud de tus datos»: cada destino pide los suyos (FIC-101). */
export const BLOQUES = Object.freeze(["faltantes", "cuadre", "cobertura", "campos", "categorias", "actividad", "instalacion"]);

/**
 * Lo que dibuja un destino cuando ni siquiera pudo leer sus bloques: cada uno dice su ⊘ de ceguera declarada
 * (hueco ≠ cero) y la página, que no es de Salud, sigue viva.
 */
export function modeloCiego(hoy, bloques = BLOQUES) {
  const quiere = new Set(bloques);
  const m = { hoy, ledger_leido: false };
  if (quiere.has("cobertura")) m.cobertura = { ...declararCobertura({}), pct: null, cargados: null };
  if (quiere.has("faltantes")) { m.descargas = null; m.en_bandeja = null; }
  if (quiere.has("cuadre")) m.estados = null;
  if (quiere.has("campos")) m.campos = null;
  if (quiere.has("categorias")) m.categorias = null;
  if (quiere.has("actividad")) m.actividad = null;
  if (quiere.has("instalacion")) { m.version = null; m.canary = null; m.respaldo = null; }
  return m;
}

/**
 * No usa defaults a los datos del capitán: raíz y libro vienen del contexto de la app. Sólo se leen
 * (y sólo salen en el modelo) los `bloques` pedidos: la vista de un destino no paga lo que no dibuja.
 */
export function leer(rutas, { hoy, bloques = BLOQUES } = {}) {
  const quiere = new Set(bloques);
  const raiz = rutas.raiz ?? null;
  // El «Cuenta N» de una cuenta sale del orden de TODAS las identidades que lee Salud; para que sea el mismo
  // en cada destino, un bloque que nombra cuentas lee las tres fuentes aunque sólo dibuje una.
  const nombra = ["faltantes", "cuadre", "cobertura", "actividad"].some((b) => quiere.has(b));
  // «campos» sale de la verificación del registro, no de la cobertura: no paga el hasheo de cada PDF.
  const mapa = nombra && raiz ? mapaDesdeDisco({ raiz, dbPath: rutas.db, hoy, medirLegibilidad: false }) : null;
  const pendientes = quiere.has("campos") ? leerPendientesDatos({ ...rutas, reclasificaciones: rutas.store }, { hoy, mapa }) : null;
  const leeLibro = nombra || quiere.has("categorias");
  let estados = null, actividad = null, categorias = null, ledgerLeido = false;
  if (leeLibro) intentar(() => {
    const db = abrirLedgerLectura(rutas.db);
    try {
      if (quiere.has("categorias")) categorias = clasificacionDelLibro(db, { ...rutas, reclasificaciones: rutas.store }, hoy)?.meses ?? null;
      ledgerLeido = tablaExiste(db, "estado_cuenta");
      if (nombra && ledgerLeido && tablaExiste(db, "transaccion") && tablaExiste(db, "asercion_saldo")) {
        const evaluadas = evaluarAserciones(leerAserciones(db), movimientosPorEstado(db));
        const porClave = new Map(evaluadas.map((e) => [`${e.institucion}|${e.periodo}`, e]));
        const documentos = db.prepare("SELECT institucion, periodo FROM estado_cuenta ORDER BY institucion, periodo").all();
        // Incluye las aserciones huérfanas: borrarlas del informe escondería una revisión pendiente.
        const claves = new Map([...documentos, ...evaluadas].map((e) => [`${e.institucion}|${e.periodo}`, e]));
        estados = [...claves.values()].map((e) => {
          const a = porClave.get(`${e.institucion}|${e.periodo}`);
          return { cuenta: e.institucion, mes: e.periodo,
            E1: a?.E1.estado ?? "no-evaluable", E2: a?.E2.estado ?? "no-evaluable", E3: a?.E3.estado ?? "no-evaluable" };
        });
      }
      if (nombra && tablaExiste(db, "actividad_provisional")) {
        actividad = db.prepare(`SELECT institucion AS cuenta, COUNT(*) AS movimientos,
          MAX(fecha) AS hasta, MAX(ingerido_en) AS cargada_en
          FROM actividad_provisional GROUP BY institucion ORDER BY institucion`).all();
      }
    } finally { db.close(); }
  });
  const modelo = { hoy };
  // La identidad nunca llega a la vista: incluso una carpeta con terminación queda sin ella.
  let nombrar = (f) => f;
  let decl = null;
  if (nombra) {
    decl = declararCobertura(mapa ?? {});
    // Una cuenta del registro SIN ningún estado (D3, recibo 0426) se nombra por su etiqueta —como la
    // conoces—, con la MISMA regla que borra todo token con dígitos (una terminación no sale).
    const vacias = new Map(decl.cuentas.filter((c) => c.sin_estados && c.etiquetas.length).map((c) => [c.cuenta, c.etiquetas.join("/")]));
    const identidades = [...new Set([...decl.cuentas.map((c) => c.cuenta), ...(estados ?? []).map((c) => c.cuenta),
      ...(actividad ?? []).map((c) => c.cuenta)])].sort();
    nombrar = (f) => ({ ...f, cuenta: nombreDeCuentaDeCobertura(vacias.get(f.cuenta) ?? f.cuenta, identidades.indexOf(f.cuenta) + 1) });
  }
  if (leeLibro) modelo.ledger_leido = ledgerLeido;
  if (quiere.has("cobertura")) {
    const cobertura = { ...decl, cuentas: decl.cuentas.map(nombrar) };
    // Sin libro no se afirma porcentaje ni «cargado»: el mapa del disco sí permite decir qué falta bajar.
    if (!ledgerLeido) { cobertura.pct = null; cobertura.cargados = null; }
    modelo.cobertura = cobertura;
  }
  if (quiere.has("faltantes")) {
    const descargas = mapa?.cobertura ? vistaDeDescargas({ cuentas: mapa.cobertura.cuentas, cortes: mapa.insumos.cortes, hoy }) : null;
    modelo.descargas = descargas ? { ...descargas, filas: descargas.filas.map(nombrar) } : null;
    modelo.en_bandeja = mapa?.insumos?.enBandeja ?? null;
  }
  if (quiere.has("cuadre")) modelo.estados = estados?.map(nombrar) ?? null;
  if (quiere.has("campos")) modelo.campos = pendientes.campos;
  if (quiere.has("categorias")) modelo.categorias = categorias;
  if (quiere.has("actividad")) modelo.actividad = actividad?.map(nombrar) ?? null;
  if (quiere.has("instalacion")) {
    modelo.version = raiz ? versionDe(raiz) : null;
    modelo.canary = raiz ? intentar(() => ultimoCanary(readFileSync(join(raiz, "_audit", "self-audit.log"), "utf8"))) : null;
    // El respaldo actual sólo deja manifiesto en el disco externo. No se busca fuera de la raíz,
    // ni se invoca su script (lee el llavero).
    modelo.respaldo = null;
  }
  return { hoy, salud: modelo };
}

export const salud = Object.freeze({ leer, ver: (est) => est });
