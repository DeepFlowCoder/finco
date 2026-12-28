// self-audit — harness de auto-auditoría (SPEC-finanzas§self-audit = SPEC-privacy-finanzas§3).
//
// Es el "CI" de un repo local-only. Dos partes:
//   (a) CANARY: confirma que el gate SIGUE atajando (no se degradó en silencio).
//   (b) VALIDADOR DE RECIBOS: confirma que el `green` citado corrió VERDE, no solo que
//       la forma existe — cierra por código el modo "status-desde-git".
//
// Este módulo es PURO (parsing + clasificación + batería canary). La RE-EJECUCIÓN de
// comandos vive en el CLI `scripts/self-audit.mjs` (usa execFileSync), no acá — los
// unit-tests siguen puros.
//
// LEAK-SAFE: toda salida = categoría/estado + conteo, nunca el valor. Los tokens
// sintéticos del canary se construyen por CONCATENACIÓN para que este archivo trackeado
// no auto-dispare el gate (ningún run de dígitos sensible existe como literal contiguo).

import { scanLine } from "./finance-recognizers.mjs";
import { conRedEnvenenada } from "./onboarding-privacy.mjs";
import { validarNovedad, validarNovedadEs } from "./novedad-recibo.mjs";

// --- (b) Validador de recibos: parsing puro -----------------------------------

/**
 * Parsea un recibo: frontmatter YAML mínimo (entre `---`) + secciones por `## `.
 * Tolera un blockquote `>` tras el frontmatter (recibo 0008/0011).
 * @returns {{frontmatter:Object, secciones:Object}}
 */
export function parseReceipt(text) {
  const lines = String(text).split(/\r?\n/);
  const frontmatter = {};
  const errores = [];
  let i = 0;
  if (lines[0] !== undefined && lines[0].trim() === "---") {
    i = 1;
    for (; i < lines.length && lines[i].trim() !== "---"; i++) {
      const m = /^([A-Za-z_]+):\s*(.*)$/.exec(lines[i]);
      if (m) {
        if (m[1] === "novedad" && Object.hasOwn(frontmatter, "novedad")) errores.push("novedad-repetida");
        frontmatter[m[1]] = m[2].trim();
      } else if (/^\s+\S/.test(lines[i]) && Object.hasOwn(frontmatter, "novedad")) {
        errores.push("novedad-multilinea");
      }
    }
    i++; // salta el `---` de cierre
  }
  const secciones = {};
  let cur = null;
  let buf = [];
  for (; i < lines.length; i++) {
    const h = /^##\s+(.+)$/.exec(lines[i]);
    if (h) {
      if (cur) secciones[cur] = buf.join("\n").trim();
      cur = h[1].trim().toLowerCase().split(/\s+/)[0]; // 'red' | 'green' | 'note' | 'decisiones' | 'redacción' | ...
      buf = [];
    } else if (cur) {
      buf.push(lines[i]);
    }
  }
  if (cur) secciones[cur] = buf.join("\n").trim();
  return { frontmatter, secciones, errores };
}

/** Extrae comandos (backtick-spans que contienen `=>`) de un texto de sección. */
export function extractGreenCommands(greenText) {
  const cmds = [];
  if (!greenText) return cmds;
  // Los spans se recorren par por par y el `=>` se busca DENTRO de cada uno. Un regex que exige
  // la flecha entre dos backticks cualesquiera casa también el tramo que va del que CIERRA un span
  // al que ABRE el siguiente: en «`cmd` => 4 pasan. `otro`» sacaba « => 4 pasan. » como comando,
  // el recibo salía válido y no se re-ejecutaba nada.
  const re = /`([^`]*)`/g;
  let m;
  while ((m = re.exec(greenText)) !== null) {
    if (m[1].includes("=>")) cmds.push(m[1].trim());
  }
  return cmds;
}

/** Separa `<comando> => <esperado>`. */
export function splitCmd(cmd) {
  const idx = cmd.indexOf("=>");
  if (idx < 0) return { comando: cmd.trim(), esperado: "" };
  return { comando: cmd.slice(0, idx).trim(), esperado: cmd.slice(idx + 2).trim() };
}

// Una prueba bajo `scripts/`, a cualquier profundidad. Ningún segmento empieza con punto, así que
// `..` no saca la ruta del árbol. El comodín sólo va en el NOMBRE del archivo: `scripts/**/*.test.mjs`
// es la suite entera, y re-ejecutarla le suma otra corrida completa a un canary que ya tarda horas
// (medido en los recibos 0483 y 0485); esos green siguen forma-solo.
const RUTA_DE_PRUEBA = /^scripts(?:\/[\w-][\w.-]*)*\/[\w*-][\w.*-]*\.test\.mjs$/;

// The `node --test` flags a re-run repeats, each with the shape its value must have. A closed list: any
// other flag leaves the command shape-only, since one can change what the run proves or never end
// (`--watch`). `--test-name-pattern` stays out: a pattern that matches no test still exits 0, so a
// renamed test would re-run green having run nothing.
const BANDERAS_DE_TEST = new Map([["--test-concurrency", /^\d+$/]]);

/**
 * What a `node --test [flag…] <path>…` re-runs: the flags that follow `--test`, each written
 * `--name=value`, then every path up to the first word that does not start with `scripts/`. Returns
 * null when a flag is not in `BANDERAS_DE_TEST`, no path follows, or one path is not an accepted
 * test: the whole command is re-run or nothing, never a part presented as the whole.
 * A wildcard is returned as written; expanding it is the CLI's job, since it knows the tree.
 * @returns {{banderas: string[], rutas: string[]} | null}
 */
export function argumentosDeTest(comando) {
  const m = /\bnode --test\s+(.+)$/s.exec(comando);
  if (!m) return null;
  const palabras = m[1].split(/\s+/);
  let i = 0;
  const banderas = [];
  for (; palabras[i]?.startsWith("-"); i++) {
    const [nombre, ...resto] = palabras[i].split("=");
    const valor = resto.length > 0 ? resto.join("=") : palabras[++i];
    const forma = BANDERAS_DE_TEST.get(nombre);
    if (!forma || valor === undefined || !forma.test(valor)) return null;
    banderas.push(`${nombre}=${valor}`);
  }
  const rutas = [];
  for (; i < palabras.length && palabras[i].startsWith("scripts/"); i++) {
    if (!RUTA_DE_PRUEBA.test(palabras[i])) return null;
    rutas.push(palabras[i]);
  }
  return rutas.length > 0 ? { banderas, rutas } : null;
}

/**
 * Reparte las rutas de un `node --test`, cada una con los archivos que casó en el árbol
 * (`[ruta, archivos]`): las que casaron se corren; la que no casó nada y está en `retiradas`
 * (`pruebas-retiradas.mjs`) se aparta; la que no casó nada y no está, falta.
 * @returns {{correr:string[], retiradas:string[], faltan:string[]}}
 */
export function repartirPruebas(encontradas, retiradas) {
  const lista = new Set(retiradas);
  const reparto = { correr: [], retiradas: [], faltan: [] };
  for (const [ruta, archivos] of encontradas) {
    if (archivos.length > 0) reparto.correr.push(...archivos);
    else if (lista.has(ruta)) reparto.retiradas.push(ruta);
    else reparto.faltan.push(ruta);
  }
  return reparto;
}

/**
 * Classifies the COMMAND (left of `=>`) by whether it can be re-run:
 *  - 'reejecutable-test'      → `node --test [flag…] scripts/…test.mjs …` (see `argumentosDeTest`)
 *  - 'reejecutable-gate-file' → `node scripts/privacy-gate.mjs <tracked file>`
 *  - 'forma-solo'             → demos with $vars/mktemp/SCRATCH/--staged/<placeholder>/pipes/git
 * Conservative: when in doubt, 'forma-solo' (nothing doubtful runs).
 */
export function classifyCommand(comando) {
  if (/\$\w|\$\{|mktemp|SCRATCH|--staged|<[^>]*>|\|\s|(?:^|\s)(?:printf|echo|git)\s/.test(comando)) {
    return "forma-solo";
  }
  if (argumentosDeTest(comando)) return "reejecutable-test";
  if (/\bnode\s+scripts\/privacy-gate\.mjs\s+[\w./-]+/.test(comando)) return "reejecutable-gate-file";
  return "forma-solo";
}

/**
 * Clasifica un recibo VÁLIDO/INVALID (SCHEMA: frontmatter completo + green con ≥1
 * comando parseable). Leak-safe: motivos = categorías.
 * @param {string} [recibo] the receipt's four-digit number, from its file name, as the notes name it.
 * @returns {{valido:boolean, motivos:string[], comandos:string[]}}
 */
export function classifyReceipt(parsed, recibo) {
  const motivos = [...(parsed.errores || [])];
  const fm = parsed.frontmatter || {};
  for (const k of ["receipt", "clauses", "code_sha", "verifier"]) {
    if (!fm[k]) motivos.push(`frontmatter-falta-${k}`);
  }
  const novedad = validarNovedad(fm.novedad, recibo);
  motivos.push(...novedad.motivos);
  // The Spanish line is optional on a receipt (the notes ask for it); when there, it is judged like the English.
  if (fm.novedad_es !== undefined) motivos.push(...validarNovedadEs(fm.novedad_es, novedad.clase, recibo).motivos);
  const comandos = extractGreenCommands((parsed.secciones || {}).green);
  if (comandos.length === 0) motivos.push("green-no-parseable");
  return { valido: motivos.length === 0, motivos, comandos };
}

/**
 * Aplica la HERENCIA (recibo 0386, `recibos-heredados.mjs`) a los resultados por recibo
 * (`{recibo:"NNNN", valido, motivos}`). Un recibo de la lista cuyo ÚNICO motivo es
 * `green-no-parseable` sale `heredado`: ni válido ni inválido, y no cuenta como verificado.
 * La lista se audita contra el árbol: un número que ya parsea (`sobrantes`) o sin archivo
 * (`ausentes`) es ALARMA, así la lista sólo puede achicarse. `completo:false` (un solo recibo
 * por `--receipt`) no puede decir que falte un archivo.
 * @returns {{resultados:Array, ok:boolean, heredados:number, sobrantes:string[], ausentes:string[]}}
 */
export function aplicarHerencia(resultados, heredados, { completo = true } = {}) {
  const lista = new Set(heredados);
  const vistos = new Set();
  const sobrantes = [];
  let n = 0;
  const salida = resultados.map((r) => {
    if (!lista.has(r.recibo)) return r;
    vistos.add(r.recibo);
    if (r.valido) { sobrantes.push(r.recibo); return r; }
    if (r.motivos.length !== 1 || r.motivos[0] !== "green-no-parseable") return r;
    n++;
    return { ...r, heredado: true };
  });
  const ausentes = completo ? [...lista].filter((x) => !vistos.has(x)) : [];
  return { resultados: salida, ok: sobrantes.length === 0 && ausentes.length === 0, heredados: n, sobrantes, ausentes };
}

/**
 * Agrega resultados por-recibo a totales. Un heredado no es válido ni inválido; un comando
 * «retirada» citó una prueba de `pruebas-retiradas.mjs` y no es verde ni rojo.
 */
export function summarize(resultados) {
  const s = { total: resultados.length, validos: 0, invalidos: 0, heredados: 0, reejec_pass: 0, reejec_fail: 0, reejec_retirada: 0, reejec_omitido: 0 };
  for (const r of resultados) {
    if (r.valido) s.validos++;
    else if (r.heredado) s.heredados++;
    else s.invalidos++;
    for (const c of r.comandos || []) {
      if (c.resultado === "pass") s.reejec_pass++;
      else if (c.resultado === "fail") s.reejec_fail++;
      else if (c.resultado === "retirada") s.reejec_retirada++;
      else s.reejec_omitido++;
    }
  }
  return s;
}

// --- (a) Canary del gate ------------------------------------------------------

// Constructores sintéticos por concatenación (gate-safe como literales; ningún run
// contiguo sensible). Réplica de los del test de recognizers.
function withLuhn(fifteen) {
  let sum = 0;
  let alt = true;
  for (let i = fifteen.length - 1; i >= 0; i--) {
    let d = fifteen.charCodeAt(i) - 48;
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    alt = !alt;
  }
  return fifteen + String((10 - (sum % 10)) % 10);
}
const SYNTH = {
  clabe: "146" + "18" + "0127" + "8901" + "23456", // 18 díg mezclados
  rfc: "GAR" + "C" + "850312" + "H" + "K9",
  curp: "GARC" + "850312" + "H" + "DFRMN" + "0" + "4",
  account: "30" + "5178" + "9024", // 10 díg
  card: withLuhn("453" + "9148" + "8034" + "6467"),
  akia: "AKIA" + "IOSFODNN7EXAMPL0",
};

/**
 * Corre el canary: los positivos DEBEN seguir disparando su categoría; los negativos
 * NO deben disparar. `scanFn` inyectable (default el real) para poder testear un gate
 * "roto" sin tocar el módulo real. Detecta degradación silenciosa.
 * @returns {{pass:boolean, fallas:Array, positivos:number, negativos:number}}
 */
export function runCanary(scanFn = scanLine) {
  const fallas = [];
  const positivos = [
    ["clabe", `clabe destino ${SYNTH.clabe}`],
    ["rfc", `rfc titular ${SYNTH.rfc}`],
    ["curp", `curp ${SYNTH.curp}`],
    ["account", `cuenta ${SYNTH.account} saldo`],
    ["clabe", `id=a${SYNTH.clabe}f`],
    ["card", `tarjeta ${SYNTH.card}`],
    ["aws-access-key-id", `aws ${SYNTH.akia}`],
  ];
  for (const [cat, linea] of positivos) {
    if (!scanFn(linea).includes(cat)) fallas.push({ canary: cat, tipo: "positivo-no-disparo" });
  }
  // Negativos: línea limpia + SHA git hex completo (regresión 0011).
  const negativos = [
    ["linea-limpia", "el ledger normaliza transacciones por categoria, sin cifras"],
    ["sha-git-hex", "62994936d4755773681bfdc92c6c80b2457d4881"],
  ];
  for (const [name, linea] of negativos) {
    if (scanFn(linea).length > 0) fallas.push({ canary: name, tipo: "negativo-disparo" });
  }
  return { pass: fallas.length === 0, fallas, positivos: positivos.length, negativos: negativos.length };
}

// --- (a') Canary de NO-RED (SPEC-privacy-onboarding§1d) ------------------------

/**
 * Corre un workload on-device (`fn`, p.ej. el intake determinista) bajo
 * `conRedEnvenenada`. Es el análogo del canary del gate para la garantía de
 * NO-TRANSMISIÓN: engancha la prueba positiva de no-red al harness periódico para que
 * NO pueda degradarse en silencio. VERDE = el workload NO tocó la red (tocoRed=false).
 * Si toca la red → pass=false (ALARMA). Un error AJENO a la red durante el workload
 * deja el canary NO-CONCLUYENTE = ALARMA (fail-closed: no se firma un pass dudoso).
 *
 * COBERTURA (FC-025 reserva 3): propaga `envenenadas`/`intentadas`. Si la cobertura es
 * INCOMPLETA (una superficie no se pudo envenenar, p.ej. volvió no-writable) → pass=false
 * (ALARMA): la garantía no puede degradarse en silencio con menos superficies. VERDE exige
 * `!tocoRed` Y cobertura completa. LEAK-SAFE: salida = estado + conteos, nunca el valor.
 * @returns {{pass:boolean, tocoRed:boolean, envenenadas:number, intentadas:number, coberturaCompleta:boolean, error:(string|null)}}
 */
export function runCanaryNoRed(fn) {
  try {
    const { tocoRed, envenenadas, intentadas } = conRedEnvenenada(fn);
    const coberturaCompleta = intentadas > 0 && envenenadas === intentadas;
    return { pass: !tocoRed && coberturaCompleta, tocoRed, envenenadas, intentadas, coberturaCompleta, error: null };
  } catch {
    return { pass: false, tocoRed: false, envenenadas: 0, intentadas: 0, coberturaCompleta: false, error: "workload-error" };
  }
}
