// puente-beancount — el libro de este repo, RENDIDO en formato beancount para que Fava sirva
// de superficie de consulta local (SPEC-finanzas§reporting, SPEC-finanzas§tablero-familiar).
//
// QUÉ ES Y QUÉ NO ES. Es un PUENTE DE SOLO LECTURA, de UNA sola dirección: del ledger HACIA
// fuera. beancount NO es el modelo, NO es fuente de verdad, y nada de lo exportado se vuelve a
// leer para decidir nada. Adoptar beancount como MODELO se midió y se DESCARTÓ: al cruzar, cada
// garantía cara de este repo se afloja — la compuerta del cuadre se vuelve un aviso (el libro
// carga y reporta con la aserción rota), el juez exacto se vuelve tolerante por default
// (`tolerance_multiplier` = 0.5 ⇒ un centavo entero pasa en silencio), `pad` puede tapar una
// aserción imposible dejando exit 0, y su deduplicación retrocede al defecto exacto del recibo
// 0152 con una segunda dimensión ensanchada encima (5% en el MONTO, y sin unicidad mutua).
//
// Por eso acá NO se juzga nada. `verificarContraTotales` sigue siendo el juez, el dedup difuso
// sigue siendo el de §B2, y este módulo se limita a COMPONER un texto con lo que el ledger ya
// declara. Un número que no esté declarado no se emite: se OMITE y se CUENTA.
//
// PURO: sin `fs`, sin `node:sqlite`, sin reloj. Recibe filas planas y devuelve `{texto, censo}`.
// El impuro (abrir el ledger en READ-ONLY y escribir a `output/`) vive en
// `scripts/exportar-beancount.mjs`.
//
// LAS DOS GUARDAS QUE ESTE MÓDULO EXISTE PARA TENER:
//
//   1. SIN CONVENCIÓN DE SIGNO, LA INSTITUCIÓN SE OMITE Y SE CUENTA — jamás se adivina.
//      El TIPO de cuenta de beancount (`Assets` vs `Liabilities`) no está en `transaccion`: sale
//      de `asercion_saldo.convencion`, que es la MISMA fuente que usa `deltaSaldo`. Elegir un
//      default («si no dice, es deuda») sería una SEGUNDA definición del tipo de cuenta, que se
//      separaría de la primera el día que alguien cambie una — y del lado equivocado un activo
//      se rinde como pasivo, con el signo invertido y cara de normal.
//
//   2. SIN SALDO ANTERIOR NO SE INVENTA UNA APERTURA — y por eso la institución tampoco sale.
//      beancount asierta un ABSOLUTO acumulado desde el principio del libro; este repo asierta un
//      Δ contra un anterior DECLARADO. El puente materializa `saldo_anterior_centavos` como una
//      transacción de apertura; sin ella, emitir los movimientos igual NO es «omitir la apertura»:
//      es AFIRMAR que la apertura vale cero, que es inventarla en el peor valor posible. Toda
//      cifra absoluta que Fava rendiría para esa cuenta sería falsa, y falsa en la dirección
//      tranquilizadora. Ciego no es verde.
//
// LEAK-SAFE: el CENSO que se devuelve lleva nombres de cuenta, motivos y CONTEOS — jamás un
// importe ni una descripción. El TEXTO sí lleva las cifras (es el libro), y por eso nace fuera
// del árbol, en `output/`, que está gitignored.

/** El tipo de cuenta de beancount sale de la convención de signo, y de ningún otro lado. */
export const TIPO_POR_CONVENCION = { activo: "Assets", deuda: "Liabilities" };

/**
 * La contraparte de cada movimiento. El ledger de este repo guarda UN SOLO lado (el de la
 * cuenta); beancount exige dos. Se declara desconocida en vez de repartirla entre
 * `Expenses:*`/`Income:*`: eso sería el PUENTE clasificando, y clasificar es un acto del repo
 * (`categorizacion`, la taxonomía), no de la superficie que lo mira. Consecuencia DICHA en voz
 * alta: el estado de resultados de Fava sale vacío — porque este ledger no modela el otro lado.
 */
export const CUENTA_CONTRAPARTE = "Equity:SinContraparte";
export const CUENTA_APERTURA = "Equity:Apertura";

/** Motivos de omisión. Vocabulario CERRADO: un caso nuevo se nombra acá o no existe. */
export const MOTIVOS_OMISION = [
  "sin-convencion",                 // la institución no tiene ni una aserción que la declare
  "convencion-desconocida",         // la declara, pero con un valor que no está en TIPO_POR_CONVENCION
  "convencion-en-conflicto",        // dos periodos de la misma cuenta declaran convenciones distintas
  "sin-saldo-anterior",             // el documento más antiguo no declara apertura ⇒ no se inventa
  "sin-movimientos",                // hay aserción pero ni una fila: no hay libro que escribir
  "nombre-de-cuenta-no-formable",   // la etiqueta no produce un nombre legal de beancount
];

/** Motivos por los que una cuenta SÍ sale pero SIN su aserción de saldo. */
export const MOTIVOS_SIN_ASERCION = [
  "periodos-con-hueco",         // los periodos asertados no son meses consecutivos: el acumulado no cierra
  "estado-sin-asercion",        // hay movimientos de un periodo que ninguna aserción cubre
  "saldo-a-meses-sin-modelo",   // el cierre incluye deuda a meses (0017) y el diferimiento MSI no cruza
  "moneda-mixta",               // la cuenta mezcla monedas: la aserción sería sobre un total que no existe
];

/**
 * ¿Se puede escribir el libro AQUÍ? El archivo exportado lleva descripciones y montos REALES:
 * es clase raw-data, y un `git add` que lo alcance lo publica para siempre. La regla es la del
 * `.gitignore` del repo, no una lista de carpetas escrita acá — dos definiciones de «esto no se
 * trackea» se separan, y la que se queda atrás es la que un día deja pasar el ledger.
 *
 * `rutaResuelta` SE LLAMA ASÍ A PROPÓSITO: el juicio es sobre el archivo que REALMENTE se va a
 * escribir, jamás sobre la ruta que se pidió. La primera versión juzgaba la ruta pedida y tenía
 * un agujero MEDIDO: con `output/libro.beancount` siendo un SYMLINK a `../docs/algo.beancount`,
 * `git check-ignore` contesta «ignorada» —porque evalúa `output/libro.beancount`, que la regla
 * `output/` cubre— la guarda PERMITÍA, y `writeFileSync` seguía el enlace y dejaba el libro
 * ENTERO en `docs/`, que sí se trackea. Medido: 886 bytes, 7 renglones fechados, y un
 * `git add -A .` se lo llevaba al índice. Quien resuelve la ruta es el llamador (es I/O); lo que
 * esta función garantiza es que no hay forma de contestarle con la ruta sin resolver y que el
 * parámetro lo diga por su nombre.
 *
 * FAIL-CLOSED EN LOS TRES CIEGOS, y ninguno es silencioso: sin raíz de git (no se sabe qué árbol
 * es), con `ignoradaPorGit` en `null` (no se pudo medir), y con `hojaEsSymlink` en `null` (no se
 * pudo mirar la hoja). «No se pudo comprobar» no es «está ignorado»: es la distinción
 * `ciego`/`vacía` de `cobertura-declarada.mjs`, aplicada a un archivo que no se puede
 * des-publicar.
 *
 * UNA HOJA QUE ES SYMLINK SE NIEGA POR SU NOMBRE, aunque su destino fuera aceptable. Seguirla
 * significaría que la ruta juzgada y la escrita son dos, y dos definiciones del mismo hecho se
 * separan. El libro se escribe en un archivo de verdad, en una ruta de verdad.
 */
export function permisoDeSalida({ rutaResuelta, raizGit, ignoradaPorGit, hojaEsSymlink = false }) {
  if (hojaEsSymlink === null) return { ok: false, motivo: "hoja-no-medible" };
  if (hojaEsSymlink) return { ok: false, motivo: "salida-es-symlink" };
  if (!raizGit) return { ok: false, motivo: "sin-raiz-git" };
  if (!rutaResuelta) return { ok: false, motivo: "salida-no-resoluble" };
  const raiz = raizGit.endsWith("/") ? raizGit : `${raizGit}/`;
  if (!rutaResuelta.startsWith(raiz)) return { ok: true, donde: "fuera-del-arbol" };
  if (ignoradaPorGit === true) return { ok: true, donde: "ignorada-por-git" };
  if (ignoradaPorGit === null) return { ok: false, motivo: "ignorado-no-medible" };
  return { ok: false, motivo: "salida-rastreable" };
}

/** Motivos por los que el libro NO se escribe. Vocabulario CERRADO, como los de omisión. */
export const MOTIVOS_SALIDA = [
  "hoja-no-medible",       // no se pudo mirar la hoja con lstat: ciego no es verde
  "salida-es-symlink",     // la hoja es un enlace ⇒ juzgar y escribir serían dos rutas distintas
  "sin-raiz-git",          // no se sabe qué árbol es, así que no se sabe qué rastrea
  "salida-no-resoluble",   // ni un ancestro de la ruta existe: no hay ruta real que juzgar
  "ignorado-no-medible",   // `git check-ignore` no contestó ni sí ni no
  "salida-rastreable",     // git la rastrearía: es la negativa que este guard existe para dar
];

/** Centavos enteros → el texto con punto decimal. La aritmética NUNCA sale de los enteros. */
export function importeDeCentavos(centavos) {
  const negativo = centavos < 0;
  const abs = Math.abs(centavos);
  return `${negativo ? "-" : ""}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * `santander/corriente` → `Santander:Corriente`. beancount exige componentes que empiecen por
 * letra y sin espacios ni acentos. Determinista y fail-closed: lo que no produce un nombre legal
 * devuelve `null` y la cuenta se OMITE con motivo — nunca se sustituye por un nombre inventado,
 * que archivaría los movimientos de una cuenta bajo otra etiqueta.
 */
export function nombreDeCuenta(institucion, convencion) {
  const raiz = TIPO_POR_CONVENCION[convencion];
  if (!raiz) return null;
  const segmentos = [];
  for (const crudo of String(institucion).split("/")) {
    const limpio = crudo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9-]/g, "");
    if (!limpio || !/^[A-Za-z]/.test(limpio)) return null;
    segmentos.push(limpio[0].toUpperCase() + limpio.slice(1));
  }
  return segmentos.length ? [raiz, ...segmentos].join(":") : null;
}

/** `YYYY-MM` → índice de mes absoluto, para medir si dos periodos son consecutivos. */
function indiceDeMes(periodo) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(periodo || ""));
  return m ? Number(m[1]) * 12 + (Number(m[2]) - 1) : null;
}

/** Corre una fecha ISO N días. Puro (aritmética UTC), sin tocar el reloj. */
function correrFecha(iso, dias) {
  const [a, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d + dias));
  return t.toISOString().slice(0, 10);
}

/** Texto → literal de beancount. Escapa lo que rompería la sintaxis; jamás pierde caracteres. */
function comillas(texto) {
  return `"${String(texto ?? "").replace(/[\\"]/g, (c) => `\\${c}`).replace(/[\r\n\t]+/g, " ")}"`;
}

/** ¿La cadena de periodos soporta una aserción de saldo acumulada? Fail-closed, con motivo. */
function soporteDeAsercion(aserciones, movimientos) {
  const periodos = aserciones.map((a) => indiceDeMes(a.periodo));
  if (periodos.some((p) => p == null)) return "periodos-con-hueco";
  for (let i = 1; i < periodos.length; i++) if (periodos[i] !== periodos[i - 1] + 1) return "periodos-con-hueco";
  const cubiertos = new Set(aserciones.map((a) => a.periodo));
  if (movimientos.some((m) => !cubiertos.has(m.periodo))) return "estado-sin-asercion";
  if (movimientos.some((m) => (m.moneda || "MXN") !== "MXN")) return "moneda-mixta";
  const ultima = aserciones[aserciones.length - 1];
  // El cierre de un emisor con deuda a meses (migración 0017) es regular + a_meses, y el
  // diferimiento MSI no tiene equivalente en beancount (§3.5 del informe). Restarlo produciría
  // una cifra que el documento NO imprimió, rotulada como «lo que el documento declara».
  if (Number.isFinite(ultima.saldo_a_meses_centavos) && ultima.saldo_a_meses_centavos !== 0) return "saldo-a-meses-sin-modelo";
  return null;
}

function agruparPor(filas, clave) {
  const m = new Map();
  for (const f of filas) {
    const k = f[clave];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(f);
  }
  return m;
}

/**
 * Compone el libro. `movimientos` y `aserciones` son filas planas del ledger; `fueraDeDetalle`
 * es el CONTEO del cajón de §D1 — renglones que el propio banco excluyó de su total, que NO
 * entran al libro (entrarían a todos los reportes de Fava, que es justo lo que la migración
 * 0022 existe para impedir) y que se CUENTAN para que su ausencia no sea silenciosa.
 */
export function libroBeancount({ movimientos = [], aserciones = [], fueraDeDetalle = 0 } = {}) {
  const movPorInst = agruparPor(movimientos, "institucion");
  const asePorInst = agruparPor(aserciones, "institucion");
  const censo = { cuentas: [], omitidas: [], sinAsercion: [], movimientos: 0, fueraDeDetalle };
  const bloques = [];
  const aperturas = [];   // fechas de apertura, para abrir las cuentas de Equity a tiempo

  for (const institucion of [...new Set([...movPorInst.keys(), ...asePorInst.keys()])].sort()) {
    const ase = (asePorInst.get(institucion) || []).slice().sort((x, y) => String(x.periodo).localeCompare(String(y.periodo)));
    const mov = (movPorInst.get(institucion) || []).slice().sort((x, y) => String(x.fecha).localeCompare(String(y.fecha)));
    const omitir = (motivo) => censo.omitidas.push({ institucion, motivo });

    // GUARDA 1 — la convención de signo decide el TIPO de cuenta, y sin ella no se adivina.
    if (!ase.length) { omitir("sin-convencion"); continue; }
    const convenciones = new Set(ase.map((a) => a.convencion));
    if (convenciones.size > 1) { omitir("convencion-en-conflicto"); continue; }
    const convencion = ase[0].convencion;
    if (!TIPO_POR_CONVENCION[convencion]) { omitir("convencion-desconocida"); continue; }

    if (!mov.length) { omitir("sin-movimientos"); continue; }

    // GUARDA 2 — sin apertura declarada no se inventa ninguna, y sin apertura no hay cuenta.
    const anterior = ase[0].saldo_anterior_centavos;
    if (anterior == null || !Number.isFinite(anterior)) { omitir("sin-saldo-anterior"); continue; }

    const cuenta = nombreDeCuenta(institucion, convencion);
    if (!cuenta) { omitir("nombre-de-cuenta-no-formable"); continue; }

    // El signo de la POSTING es `monto_centavos` tal cual en las DOS convenciones. Lo que cambia
    // es el saldo: en beancount un pasivo se lleva NEGATIVO, y este repo guarda la deuda como
    // magnitud positiva (`deltaSaldo`: cierre = anterior − Σmonto). De ahí el `-` de `deuda`.
    const signo = convencion === "deuda" ? -1 : 1;
    const apertura = correrFecha(mov[0].fecha, -1);
    aperturas.push(apertura);

    const lineas = [`${apertura} open ${cuenta} MXN`, ""];
    lineas.push(`${apertura} * "Apertura declarada por el documento" "${institucion} ${ase[0].periodo}"`);
    lineas.push(`  ${cuenta}  ${importeDeCentavos(signo * anterior)} MXN`);
    lineas.push(`  ${CUENTA_APERTURA}`, "");

    for (const m of mov) {
      lineas.push(`${m.fecha} * ${comillas(m.descripcion)}`);
      if (m.origen_sha256) lineas.push(`  origen-sha256: ${comillas(m.origen_sha256)}`);
      if (m.reconstruida_importe_por) lineas.push(`  reconstruida-importe-por: ${comillas(m.reconstruida_importe_por)}`);
      if (m.reconstruida_resto_por) lineas.push(`  reconstruida-resto-por: ${comillas(m.reconstruida_resto_por)}`);
      if (m.adoptada_de) lineas.push(`  adoptada-de: ${comillas(m.adoptada_de)}`);
      lineas.push(`  ${cuenta}  ${importeDeCentavos(m.monto_centavos)} ${m.moneda || "MXN"}`);
      lineas.push(`  ${CUENTA_CONTRAPARTE}`, "");
    }
    censo.movimientos += mov.length;

    const motivo = soporteDeAsercion(ase, mov);
    if (motivo) censo.sinAsercion.push({ institucion, motivo });
    else {
      const ultima = ase[ase.length - 1];
      const corte = correrFecha(mov[mov.length - 1].fecha, 1);
      lineas.push(`${corte} balance ${cuenta}  ${importeDeCentavos(signo * ultima.saldo_cierre_centavos)} MXN`, "");
    }

    censo.cuentas.push({ institucion, cuenta, movimientos: mov.length, asercion: !motivo });
    bloques.push(lineas.join("\n"));
  }

  // `tolerance_multiplier "0"` NO es cosmético: sin él beancount se traga un desvío de un centavo
  // entero con exit 0 (medido). Un puente que hereda esa holgura rinde un verde de un centavo.
  const cabecera = [
    ';; GENERADO por scripts/exportar-beancount.mjs — NO se edita a mano, NO se lee de vuelta.',
    ';; Superficie de SOLO LECTURA. La fuente de verdad es el ledger sqlite de este repo.',
    'option "title" "finco — superficie de consulta"',
    'option "operating_currency" "MXN"',
    'option "tolerance_multiplier" "0"',
    "",
  ];
  if (aperturas.length) {
    const primera = aperturas.slice().sort()[0];
    cabecera.push(`${primera} open ${CUENTA_APERTURA} MXN`, `${primera} open ${CUENTA_CONTRAPARTE} MXN`, "");
  }
  return { texto: [...cabecera, ...bloques].join("\n").replace(/\n{3,}/g, "\n\n"), censo };
}
