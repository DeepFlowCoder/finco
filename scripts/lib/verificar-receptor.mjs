// verificar-receptor — lo IMPURO de «Los Huecos» (la pantalla `/huecos` de la app, recibo 0319):
// leer el modelo, encontrar los documentos, y ejecutar el plan por el carril de siempre.
//
// QUÉ NO HAY ACÁ: red (el único archivo del repo que escucha sigue siendo
// `scripts/onboarding-formulario.mjs`), decisiones (viven en `lib/cierre-de-huecos.mjs` y en
// `lib/atestiguar.mjs`, puras) y escrituras a mano (todo sale por un CLI existente).
//
// LEAK-SAFE HACIA EL AGENTE: nada de lo que este módulo IMPRIME lleva un valor. Lo que
// devuelve sí los lleva —`valores` y `candidatos` son para la pantalla del capitán— y por eso
// ninguna de esas dos cosas pasa nunca por un `console.log`. El falsador lo mide con
// centinelas: `tests/herramientas/falsar-ops-huecos.sh`.

import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "./custodia.mjs";
import {
  abrirLedgerLectura, leerTarjetas, leerPrestamos, leerCuentas, leerGastosFijos, leerEventos,
  leerIngresos, leerPrestaciones, leerVerificaciones, leerRetiradas, tablaExiste,
} from "./ledger.mjs";
import { indexar, estadoDeEntidad, resumen } from "./verificacion.mjs";
import { planDeHuecos } from "./plan-verificacion.mjs";
import { textoDeValor } from "./atestiguar.mjs";
import { UMBRAL_DUDA } from "./ocr-tsv.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { entornoDeEscritura } from "./escritura-real.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
export const CLI_VERIFICAR = join(RAIZ, "scripts", "verificar.mjs");
export const CLI_MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
export const CLI_SENALAR = join(RAIZ, "scripts", "señalar.mjs");

/** Donde viven los estados de cuenta. Se puede apuntar a otro lado para falsarlo. */
/** Resolved when asked, not on import: revoking phone access loads this module and must work while a migration is pending. */
export const raizEstados = () => rutaHogar("data/estados_cuenta");

const LECTOR = {
  tarjeta: leerTarjetas, prestamo: leerPrestamos, cuenta: leerCuentas,
  gasto_fijo: leerGastosFijos, evento: leerEventos,
  ingreso: leerIngresos, prestacion: leerPrestaciones,
};

/**
 * TODO lo que la página necesita del modelo, leído SIN migrar y sin escribir una fila.
 *
 * `valores` es el único lugar del repo, además de `verificar mostrar-valor`, donde un valor del
 * modelo se convierte en texto — y lo hace con la MISMA función (`textoDeValor`), que es la que
 * sabe que un `_centavos` no entero está roto y no se muestra redondeado. Su destino es la
 * pantalla del capitán; el llamador no lo imprime.
 *
 * @returns {{porEntidad, todos, huecos, resumen, filas, valores}}
 */
export function estadoDelModelo(dbPath) {
  const db = abrirLedgerLectura(dbPath);
  try {
    if (!tablaExiste(db, "tarjeta")) {
      const e = new Error("el ledger no tiene el modelo del hogar todavía (corre onboarding-modelo)");
      e.codigo = "sin-modelo";
      throw e;
    }
    const hoy = hoyLocal();
    const idx = indexar(leerVerificaciones(db));
    const porEntidad = {};
    const filas = {};
    for (const [entidad, leer] of Object.entries(LECTOR)) {
      const fs_ = leer(db);
      porEntidad[entidad] = estadoDeEntidad(entidad, fs_, idx, hoy);
      for (const f of fs_) filas[`${entidad}|${f.etiqueta}`] = f;
    }
    const todos = Object.values(porEntidad).flat();
    const plan = planDeHuecos(todos);
    // El TEXTO del valor guardado, sólo para los huecos que se atestiguan: son los que hay que
    // MIRAR para confirmar. Un señalable todavía no tiene valor elegido y un tecleable no tiene
    // valor guardado, así que pedirlo ahí no significaría nada.
    const valores = {};
    for (const h of plan.huecos) {
      if (h.via !== "atestiguar") continue;
      const t = textoDeValor(h.entidad, h.campo, filas[`${h.entidad}|${h.etiqueta}`]);
      if (t.ok) valores[h.n] = t.texto;
    }
    // Una entidad RETIRADA no desaparece en silencio: viaja para que toda superficie la pueda
    // declarar, igual que hace la terminal en su propio renglón. Llevan etiqueta y motivo —
    // categorías, no cifras.
    const retiradas = [
      ...leerRetiradas(db, "tarjeta").map((x) => ({ ...x, entidad: "tarjeta" })),
      ...leerRetiradas(db, "prestamo").map((x) => ({ ...x, entidad: "prestamo" })),
    ];
    return { porEntidad, todos, huecos: plan.huecos, resumen: resumen(todos), filas, valores, retiradas };
  } finally {
    // Esta función se llama en CADA petición. Dejar la conexión a merced del GC acumula
    // lectores durante toda la sesión y hace que un proceso vivo deje de ser un receptor sano.
    db.close();
  }
}

/**
 * El BANCO sugerido para la bolsa de la regla, derivado de la carpeta del estado.
 *
 * MISMA REGLA que `ops/dev/senalar-ocr.sh`, y la razón por la que no es trivial está anotada allá:
 * la carpeta de una cuenta de débito es `_cuentas/<banco>`, y su primer segmento (`_cuentas`)
 * sale `-cuentas` como emisor — que `RE_EMISOR` rechaza por empezar con guión, así que señalar
 * abortaba antes de preguntar nada. El banco es el SEGUNDO segmento en ese caso.
 *
 * Es una SUGERENCIA, no una decisión: la página la pone en un campo editable, igual que el
 * `[%s]` del guion. Quien decide la bolsa es el capitán, porque dos tarjetas del mismo banco
 * comparten regla y sólo él sabe cuáles.
 */
export function emisorSugerido(rel) {
  const partes = String(rel ?? "").split("/").filter(Boolean);
  const seg = partes[0] === "_cuentas" ? (partes[1] ?? "") : (partes[0] ?? "");
  return seg.toLowerCase().replace(/[ _]/g, "-");
}

/**
 * Los PDFs donde puede estar el dato de este hueco, en la carpeta EXACTA que declara la entidad
 * o en su subcarpeta de tarjeta. Ordenados: el último es el más reciente por nombre, que es el
 * que la página marca.
 *
 * La coincidencia por subcadena quedó prohibida: una carpeta auxiliar que contiene el nombre
 * del banco no es evidencia de que guarde sus estados. La institución se resuelve por segmentos
 * exactos (sin distinguir mayúsculas) y la etiqueta por nombre exacto de la subcarpeta. Si hay
 * documentos debajo pero la etiqueta no decide cuál bolsa es la suya, se falla cerrado.
 *
 * Fail-closed con MOTIVO en vez de una lista vacía muda: banco ausente, carpeta vacía y varias
 * tarjetas candidatas son problemas distintos con arreglos distintos.
 */
export function documentosDe(raizEstados, institucion, etiqueta = "") {
  const inst = String(institucion ?? "").trim();
  if (!inst) return { ok: false, motivo: "sin-institucion", archivos: [] };
  if (!existsSync(raizEstados)) return { ok: false, motivo: "sin-carpeta", archivos: [] };

  const igual = (a, b) => String(a).normalize("NFC").toLocaleLowerCase("es-MX")
    === String(b).normalize("NFC").toLocaleLowerCase("es-MX");
  const partes = inst.split(/[\\/]+/).filter(Boolean);
  if (!partes.length || partes.some((p) => p === "." || p === "..")) {
    return { ok: false, motivo: "sin-carpeta", archivos: [] };
  }
  const subdirectorios = (dir) => readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ nombre: e.name, ruta: join(dir, e.name) }));
  const pdfsDe = (dir) => readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".pdf"))
    .map((e) => e.name)
    .sort()
    .map((nombre) => ({ ruta: join(dir, nombre), nombre }));

  let carpetas = [raizEstados];
  for (const parte of partes) {
    carpetas = carpetas.flatMap((dir) => subdirectorios(dir)
      .filter((d) => igual(d.nombre, parte))
      .map((d) => d.ruta));
  }
  if (!carpetas.length) return { ok: false, motivo: "sin-carpeta", archivos: [] };
  carpetas.sort();
  if (carpetas.length > 1) {
    return { ok: false, motivo: "varias-candidatas", carpetas, archivos: [] };
  }

  const banco = carpetas[0];
  const etq = String(etiqueta ?? "").trim();
  const hijas = subdirectorios(banco);
  const deTarjeta = etq ? hijas.filter((d) => igual(d.nombre, etq)) : [];
  if (deTarjeta.length > 1) {
    return { ok: false, motivo: "varias-candidatas", carpetas: deTarjeta.map((d) => d.ruta), archivos: [] };
  }

  // Una subcarpeta que nombra EXACTAMENTE a la tarjeta gana sobre el estilo plano: ésa es la
  // evidencia que impide entregarle a una tarjeta los documentos de su hermana.
  if (deTarjeta.length === 1) {
    const carpeta = deTarjeta[0].ruta;
    const archivos = pdfsDe(carpeta);
    if (!archivos.length) return { ok: false, motivo: "sin-pdfs", carpeta, archivos: [] };
    return {
      ok: true, carpeta, archivos,
      emisor: emisorSugerido(relative(raizEstados, carpeta)),
    };
  }

  const archivos = pdfsDe(banco);
  if (archivos.length) {
    return {
      ok: true, carpeta: banco, archivos,
      emisor: emisorSugerido(relative(raizEstados, banco)),
    };
  }

  const candidatas = hijas
    .filter((d) => pdfsDe(d.ruta).length > 0)
    .map((d) => d.ruta)
    .sort();
  if (candidatas.length > 1) {
    return { ok: false, motivo: "varias-candidatas", carpetas: candidatas, archivos: [] };
  }
  if (candidatas.length === 1) {
    return { ok: false, motivo: "sin-coincidencia-tarjeta", carpetas: candidatas, archivos: [] };
  }
  return { ok: false, motivo: "sin-pdfs", carpeta: banco, archivos: [] };
}

/**
 * LOS CANDIDATOS, PEDIDOS AL MISMO SCRIPT QUE LOS ESCRIBE.
 *
 * No se calculan acá a propósito: `señalar --listar` produce la lista con su filtro de
 * anclabilidad y su orden, y después `señalar --elegir <n>` escribe usando ESA misma lista. Si
 * la página armara su propia lista, el índice n significaría una fila acá y otra allá — y
 * escribiría el valor de la fila equivocada con sello de "salió del documento".
 *
 * EL CAMINO (capa de texto vs OCR) NO SE DECLARA: se MIDE. Se intenta por texto; si
 * `extraerPaginas` dice que el PDF no trae capa de texto (`sin-capa-de-texto`, exit 3), se
 * repite con `--ocr`. El juez del camino sigue siendo `extraerPaginas`, uno solo.
 *
 * @returns {{ok:boolean, motivo?:string, candidatos:Array, ocr:boolean, detalle?:string}}
 */
export async function listarCandidatos({ archivo, campo, etiqueta, ejecutar = correr } = {}) {
  const base = [CLI_SENALAR, "--file", archivo, "--etiqueta", etiqueta, "--campo", campo, "--listar"];
  let r = await ejecutar(base, { esperaMs: 120000 });
  let ocr = false;
  if (!r.ok && /sin-capa-de-texto/.test(r.salida)) {
    ocr = true;
    r = await ejecutar([...base, "--ocr"], { esperaMs: 120000 });
  }
  if (!r.ok) {
    // La salida del hijo puede traer texto del documento: NO viaja como `detalle` para que el
    // llamador no la imprima por accidente. Sólo la CATEGORÍA, que es decible en voz alta.
    const codigo = r.motivo === "tiempo-agotado" ? "extraccion-agotada"
      : /ocr-idioma-ausente/.test(r.salida) ? "ocr-idioma-ausente"
      : /ocr-ausente|pdftotext-ausente/.test(r.salida) ? "extractor-ausente"
        : /no encontré ningún|ninguno está en una fila anclable/.test(r.salida) ? "sin-candidatos"
          : "extraccion-fallida";
    return { ok: false, motivo: codigo, candidatos: [], ocr };
  }
  const candidatos = r.salida.split("\n").filter(Boolean).map((l) => {
    const [i, valor, conf, ...resto] = l.split("\t");
    const c = conf === "-" ? null : Number(conf);
    return {
      indice: Number(i), valor, conf: c, contexto: resto.join("\t"),
      dudoso: c != null && c < UMBRAL_DUDA,
    };
  }).filter((c) => Number.isInteger(c.indice));
  return { ok: true, candidatos, ocr };
}

/**
 * LA HUELLA DE UN DOCUMENTO: su sha256.
 *
 * Vive acá —y no en una de las dos pantallas— porque LAS DOS la necesitan y una segunda
 * definición del mismo hecho es la que un día mide otra cosa. Un digest NO es un valor del
 * capitán (`custodia.mjs` lo declara así, y el ledger ya guarda `origen_sha256`), así que puede
 * viajar por el canal enmascarado sin permiso de montos.
 *
 * Se lee el archivo ENTERO a propósito: medir por tamaño y fecha deja pasar una edición del
 * mismo largo, que es exactamente el cambio que nadie nota.
 */
export function huellaDeArchivo(ruta) {
  try {
    return { ok: true, huella: sha256(readFileSync(ruta)) };
  } catch {
    return { ok: false, motivo: "documento-ilegible" };
  }
}

/**
 * LOS CANDIDATOS Y LA HUELLA DE LOS BYTES DE LOS QUE SALIERON, en un solo acto.
 *
 * La huella se mide ANTES y DESPUÉS de leer el documento, y las dos tienen que coincidir. Con
 * una sola medición quedaría la duda de si la lista salió de esos bytes; con las dos, un archivo
 * que cambia MIENTRAS se lo lee se niega (`documento-cambio`) en vez de entregar una lista que no
 * corresponde a ninguna huella.
 *
 * Un índice sin su huella es una referencia a una lista que otro programa vuelve a calcular: eso
 * es el defecto del recibo 0171, y las DOS pantallas entran por acá para no tenerlo cada una a su
 * manera.
 */
export async function listarCandidatosConHuella({ archivo, campo, etiqueta, ejecutar = correr } = {}) {
  const antes = huellaDeArchivo(archivo);
  if (!antes.ok) return { ok: false, motivo: antes.motivo, candidatos: [], ocr: false };
  const r = await listarCandidatos({ archivo, campo, etiqueta, ejecutar });
  if (!r.ok) return r;
  const despues = huellaDeArchivo(archivo);
  if (!despues.ok) return { ok: false, motivo: despues.motivo, candidatos: [], ocr: r.ocr };
  if (despues.huella !== antes.huella) {
    return { ok: false, motivo: "documento-cambio", candidatos: [], ocr: r.ocr };
  }
  return { ...r, huella: antes.huella };
}

/**
 * ¿EL DOCUMENTO SIGUE SIENDO EL MISMO? Se le pregunta a los BYTES, justo antes de escribir.
 *
 * Un `señalar --elegir <n>` vuelve a leer el archivo y vuelve a calcular la lista: si el
 * documento cambió desde que el capitán eligió, ese número nombra otra fila y el valor que entra
 * al ledger —con marca de verificado y exit 0— no es el que se miró. No da ningún síntoma.
 *
 * FAIL-CLOSED: un señalado SIN huella se niega igual (`senalar-sin-huella`). Una huella que sólo
 * se mira «si viene» es la forma de no tener guard.
 *
 * Los errores salen en la forma `motivo:n` que ya usa el resto de esta pantalla, para que la
 * página marque la fila exacta que falla en vez de dar un aviso general.
 *
 * @param pasos     los `plan.pasos` de `planDeCierre` (sólo miran los de tipo `senalar`).
 * @param senalados `{[n]: {archivo, huella, …}}` — lo elegido, con la huella de su documento.
 * @param medir     inyectable SÓLO para el test; el default es la medición de verdad.
 */
export function documentosSinCambiar(pasos = [], senalados = {}, medir = huellaDeArchivo) {
  const errores = [];
  for (const paso of pasos) {
    if (paso.tipo !== "senalar") continue;
    const s = senalados[paso.n];
    if (!s?.huella) { errores.push(`senalar-sin-huella:${paso.n}`); continue; }
    const hoy = medir(s.archivo);
    if (!hoy.ok) { errores.push(`${hoy.motivo}:${paso.n}`); continue; }
    if (hoy.huella !== s.huella) errores.push(`documento-cambio:${paso.n}`);
  }
  return { ok: errores.length === 0, errores };
}

const HIJOS = new Set();

/**
 * Corre un CLI sin bloquear el hilo del receptor. Cada hijo tiene techo: un extractor trabado
 * no puede conservar el puerto mientras todas las peticiones nuevas esperan detrás de él.
 */
export function correr(args, { esperaMs = 30000, entrada = null, cwd = RAIZ } = {}) {
  return new Promise((resolve) => {
    const hijo = execFile(process.execPath, args, {
      cwd, encoding: "utf8", timeout: esperaMs, killSignal: "SIGKILL",
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, ...entornoDeEscritura(), NODE_NO_WARNINGS: "1" },
    }, (e, stdout, stderr) => {
      HIJOS.delete(hijo);
      const agotado = Boolean(e?.killed) || e?.signal === "SIGKILL";
      // `stdout` y `stderr` viajan además APARTE: un contrato JSON por stdout (SPEC-app-local§4)
      // no se puede leer de la salida mezclada con los avisos que el CLI da por stderr.
      resolve({
        ok: !e,
        salida: `${stdout ?? ""}${stderr ?? ""}`,
        stdout: stdout ?? "",
        stderr: stderr ?? "",
        codigo: e ? (typeof e.code === "number" ? e.code : null) : 0,
        ...(agotado ? { motivo: "tiempo-agotado" } : {}),
      });
    });
    // Lo que el hijo lee por STDIN (un monto: SPEC-finanzas§pago-hecho, jamás en su argv). Sin
    // `entrada` no se toca: los hijos de siempre no leen stdin.
    if (entrada != null) hijo.stdin.end(entrada);
    HIJOS.add(hijo);
  });
}

/** Mata sólo los procesos que este receptor arrancó; nunca busca por nombre ni por puerto. */
export function cancelarEjecuciones() {
  for (const hijo of HIJOS) {
    try { hijo.kill("SIGKILL"); } catch { /* ya terminó */ }
  }
  HIJOS.clear();
}

/** El CLI que le toca a cada tipo de paso. Es la lista entera de puertas de escritura. */
const CLI_DE_PASO = { marcar: CLI_VERIFICAR, escribir: CLI_MANTENIMIENTO, senalar: CLI_SENALAR };

/**
 * Ejecuta el plan de cierre, un paso por invocación, POR EL CARRIL AUDITADO.
 *
 * Un paso que falla NO detiene a los demás y NO se deshace lo ya escrito: `set-*` y `marcar`
 * son idempotentes, y contestar "no se guardó nada" cuando sí se guardó parte es el
 * instrumento mintiendo en la dirección que tranquiliza (medido en el recibo 0104).
 *
 * NUNCA imprime `paso.args`: ahí van los valores tecleados. Lo que sale es lo que devuelve el
 * CLI, que ya es leak-safe por contrato... salvo `señalar`, que imprime el ancla aprendida y su
 * fila — por eso su salida se DESCARTA y sólo se reporta el veredicto.
 */
export async function ejecutarCierre(plan, ejecutar = correr) {
  const escritos = [];
  const fallidos = [];
  const cerrados = [];
  for (const paso of plan.pasos) {
    const r = await ejecutar([CLI_DE_PASO[paso.tipo], ...paso.args], { esperaMs: 30000 });
    // `declarado` se REGISTRA y NO verifica, y el acuse tiene que DECIRLO: el hueco sigue
    // abierto después de escribirlo, y un renglón que sólo dice "guardado" hace parecer cerrado
    // lo que no lo está. Es la misma advertencia que da `ops/verificar.sh` al elegir la fuente.
    const nombre = `${paso.entidad}/${paso.etiqueta}.${paso.campo} · ${paso.fuente}`
      + (paso.verifica === false ? " (se REGISTRA y no verifica: el hueco sigue abierto)" : "");
    if (r.ok) {
      escritos.push(nombre);
      cerrados.push({ entidad: paso.entidad, etiqueta: paso.etiqueta, campo: paso.campo });
      // La salida de `verificar marcar` y de `set-*` es leak-safe por contrato y se pasa. La de
      // `señalar` NO: imprime el ancla, que es una fila del documento. Se reemplaza por el
      // veredicto, que es lo único que el capitán (y el agente) necesitan de ahí.
      if (paso.tipo !== "senalar") process.stdout.write(r.salida);
      else console.log(`  ✓ señalado ${paso.entidad}/${paso.etiqueta}.${paso.campo} — regla aprendida y valor escrito (fuente: ${paso.fuente})`);
    } else {
      fallidos.push(nombre);
      // Igual que arriba: de un rechazo de `señalar` sale la categoría, no su salida cruda.
      if (paso.tipo !== "senalar") process.stderr.write(r.salida);
      else console.error(`  ✗ señalar RECHAZÓ ${paso.entidad}/${paso.etiqueta}.${paso.campo} (nada se escribió de ese hueco)`);
    }
  }
  return { escritos, fallidos, cerrados };
}

/** Nombre corto de un archivo, para dibujarlo. No vuelve a la terminal. */
export function nombreDeArchivo(p) {
  return basename(String(p ?? ""));
}
