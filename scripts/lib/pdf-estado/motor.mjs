// pdf-estado/motor — extraerMovimientos, el motor que despacha por perfil.

// SPEC-F2§D1 — el cajón aparte: la fila que el pie NO totaliza, conservada SIN clasificar. El
// juicio vive allá (PURO); acá sólo se le pasan los hechos de la fila con el vocabulario de
// tokens de `tokens.mjs`, que es el único que define qué es un IMPORTE.
import { NOMBRE_COLUMNA_MONTO, capturaFueraDelDetalle } from "../fuera-del-detalle.mjs";
import { componer } from "../movimientos-composicion.mjs";
import { caeEnLaColumna, columnaLlamada, seccionDeLaFila } from "./columnas.mjs";
import { esCreditoSinDia, resolverFechas, resolverFechasExplicitas, resolverFechasPorCorte } from "./fechas.mjs";
import { GENERICO } from "./generico.mjs";
import { agruparFilas } from "./paginas.mjs";
import { formaToken, normalizarTexto, parseImporteACentavos } from "./tokens.mjs";

/**
 * Páginas → movimientos canónicos del ledger.
 *
 * INVARIANTE DE CONTEO (espeja `ingesta-adaptador`): toda fila candidata cae en
 * `filas` o en `omitidas`, y el total reconcilia. Si no reconcilia ⇒ ok:false.
 * Un fix parcial fallaría ABIERTO (ingiere fragmentos y reporta éxito), peor que rechazar.
 *
 * @returns {{ok, filas, errores, omitidas, perdidas, fueraDelDetalle, meta}} — `filas` lleva
 *   descripcion/monto hacia el ledger gitignored; el CLI JAMÁS los imprime.
 *
 * `fueraDelDetalle` (§D1) es la otra HERMANA de `omitidas`, para la clase de descarte
 * `fuera-del-detalle-cuadrable`: el renglón que el documento imprime DESPUÉS del pie que cierra
 * su tabla, y que el pie por tanto no totaliza. Acotar el alcance hacía cuadrar el mes pero TIRABA
 * el renglón; acá se conserva entero y SIN CLASIFICAR (ver `fuera-del-detalle.mjs`). Viaja hacia
 * el ledger, igual que `filas`, y NO hacia stdout.
 *
 * `perdidas` (§DL-R) es la HERMANA de `omitidas` para UNA sola clase de descarte:
 * `importe-no-parseable`. `omitidas` conserva su forma EXACTA —fila + motivo, leak-safe, es lo
 * que se imprime— y `perdidas` lleva lo que de esa fila SÍ se leyó: su fecha, su descripción, su
 * banda y su saldo corrido. Hasta hoy esos cuatro se calculaban y se TIRABAN una línea después,
 * y con ellos se iba la única forma de reinstalar la fila sin inventarla. Viaja hacia el ledger,
 * igual que `filas`, y NO hacia stdout: la LEAK RULE de la cabecera sigue intacta.
 *
 * @param {Array} paginas the pages read, with their words
 * @param {{periodo?:string, perfil?:object, mesInicio?:string, corte?:number}} [opciones] `periodo` and
 *   `mesInicio` are `YYYY-MM`; `corte` is the cut-off day
 */
export function extraerMovimientos(paginas, { periodo, perfil = GENERICO, mesInicio, corte } = {}) {
  // FAIL-CLOSED — un perfil sin silueta de fila calibrada (hoy: `santander-débito`) NO
  // captura nada. Sin este guard había DOS finales posibles y los dos malos: si
  // `esMovimiento` es null, un TypeError crudo a mitad del recorrido; si alguien lo
  // "arreglara" con un `() => false`, CERO filas capturadas, conteo consistente y
  // exit 0 — el instrumento mintiendo en la dirección que tranquiliza. Se rechaza
  // NOMBRADO, antes de tocar una sola página.
  if (typeof perfil.esMovimiento !== "function") {
    return {
      ok: false,
      filas: [],
      errores: [`perfil-sin-lector-de-movimientos: '${perfil.id}' no declara una silueta de fila calibrada`],
      omitidas: [],
      perdidas: [],
      fueraDelDetalle: [],
      meta: { perfil: perfil.id, paginas: paginas.length, filas_visuales: 0, candidatas: 0, conteo_consistente: false, cruces_de_mes: 0 },
    };
  }
  const meta = {
    perfil: perfil.id,
    paginas: paginas.length,
    filas_visuales: 0,
    candidatas: 0,
    // SPEC-F2§B3b — `conteo_consistente` (ex `reconciliado`): invariante de FONTANERÍA (toda
    // candidata cae en incluida/excluida/omitida), NO semántico. Se renombró porque el nombre
    // viejo afirmaba más que su medición: probó convivir con sobre-captura sin quejarse.
    conteo_consistente: false,
    cruces_de_mes: 0,
  };
  // CALIBRACIÓN POR DOCUMENTO (hook opcional; hoy sólo `santander-débito`). Corre UNA vez,
  // antes de la primera fila, y su resultado viaja a los lectores de fila. Existe porque hay
  // hechos que son del DOCUMENTO y no de la fila —dónde caen las columnas— y leerlos de una
  // constante los congelaría: sería la medición de hoy disfrazada de regla.
  // FAIL-CLOSED: si la calibración no sale, se rechaza NOMBRADO antes de tocar una página.
  // Un lector que sigue sin saber dónde está la columna del retiro no lee "un poco peor":
  // lee todo con el signo equivocado, en silencio.
  let ctx = null;
  if (typeof perfil.calibrar === "function") {
    const cal = perfil.calibrar(paginas);
    if (!cal || cal.ok !== true) {
      return {
        ok: false,
        filas: [],
        errores: [{ fila: 0, motivo: cal?.motivo || "calibracion-de-perfil-fallida" }],
        omitidas: [],
        perdidas: [],
        fueraDelDetalle: [],
        meta: { perfil: perfil.id, paginas: paginas.length, filas_visuales: 0, candidatas: 0, conteo_consistente: false, cruces_de_mes: 0 },
      };
    }
    ctx = cal;
  }
  const errores = [];
  const omitidas = [];
  // §DL-R — lo que se leyó de una fila que se descartó por `importe-no-parseable`. NO es una
  // segunda `omitidas`: es la MITAD DE LA FILA QUE SÍ SE LEYÓ, que hasta hoy se tiraba.
  const perdidasCrudas = [];
  const crudas = [];
  const creditosSinDia = []; // SPEC-F2§B8 — créditos sin día rescatados fuera del camino esMovimiento
  // Hooks por perfil (defaults = comportamiento genérico/amex intacto). El perfil `bbva` los usa
  // para leer la fila a su manera (fecha explícita, signo separado, descripción entre fechas).
  // Los lectores reciben `(tokens, palabras, ctx)`. Los perfiles viejos declaran `(tokens)` y
  // JS ignora los argumentos de más: bbva/amex/generico no cambian de comportamiento.
  const leerFecha = typeof perfil.leerFecha === "function" ? perfil.leerFecha : null;
  const leerCentavos = typeof perfil.leerCentavos === "function" ? perfil.leerCentavos : null;
  const leerDescripcion = typeof perfil.leerDescripcion === "function" ? perfil.leerDescripcion : null;
  const leerSaldo = typeof perfil.leerSaldo === "function" ? perfil.leerSaldo : null;
  const leerImportePerdido = typeof perfil.leerImportePerdido === "function" ? perfil.leerImportePerdido : null;

  // ALCANCE DEL DETALLE (hook opcional; hoy sólo `santander-crédito`). Hay documentos en los
  // que el pie de totales NO cierra el archivo: cierra UNA SECCIÓN, y después viene otra con
  // filas de la misma forma que ese pie NO totaliza. Capturarlas todas no da "un poco de más":
  // rompe el CUADRE, que es el único juez que caza un dígito mal leído — y lo rompe en la
  // dirección que parece un error de lectura, mandando a curar lo que no está roto.
  // El límite lo DECLARA el documento (dónde imprimió su pie), no una constante.
  // Las filas de más NO desaparecen: se cuentan como candidatas y se OMITEN CON MOTIVO.
  const limite = typeof perfil.limiteDeDetalle === "function" ? perfil.limiteDeDetalle(paginas) : null;
  const fueraDeAlcance = (pagina, idx) => limite != null
    && (pagina > limite.pagina || (pagina === limite.pagina && idx >= limite.fila));
  // EL DETALLE TAMBIÉN EMPIEZA EN ALGÚN LADO (hook opcional; hoy sólo `hsbc`). Hermano exacto
  // de `limiteDeDetalle` y por el mismo motivo, del otro lado: hay documentos donde ARRIBA del
  // encabezado del desglose hay filas de la MISMA forma (fecha al frente, un importe) que el
  // pie tampoco totaliza. Sin este borde entrarían al cuadre y lo romperían por sobre-captura,
  // que es la dirección que parece daño de lectura.
  //
  // NO van al cajón de §D1, y es una frontera de ALCANCE, no un olvido: el cajón modela «lo que
  // el banco imprime DESPUÉS de cerrar su tabla» —con su título y sus columnas propias, que es
  // lo único que puede clasificarlo— y una fila de ARRIBA no es eso. Se OMITE con su motivo,
  // que dice exactamente lo que pasó.
  const inicio = typeof perfil.inicioDeDetalle === "function" ? perfil.inicioDeDetalle(paginas) : null;
  const antesDelAlcance = (pagina, idx) => inicio != null
    && (pagina < inicio.pagina || (pagina === inicio.pagina && idx <= inicio.fila));
  // EL CAJÓN APARTE. Hermana de `omitidas` (que conserva su forma EXACTA: fila + motivo,
  // leak-safe, es lo que se imprime) y con la misma relación que `perdidas` tiene con ella:
  // lleva lo que de esa fila SÍ se leyó. Omitir con motivo dice QUE había un renglón; el cajón
  // dice CUÁL. Viaja hacia el ledger, igual que `filas`, y NUNCA hacia stdout.
  // ACÁ NO SE CLASIFICA NADA: lo único que se hace es LEER lo que el documento declaró —el
  // título de la sección y los nombres de sus columnas— y pasárselo al juez
  // (`fuera-del-detalle.mjs`). Quien decide qué es el renglón es el documento, no este bucle.
  const fueraDelDetalle = [];

  // EL RENGLÓN IMPRESO VS. LA BANDA DE TINTA (hook opcional; hoy `santander-débito` y, con otra
  // regla y su propia medición, `santander-crédito` — §B11-PARTIDA).
  // Ver `reunirFilaPartida`: una fila de alto no uniforme se parte en bandas y NINGUNA mitad
  // sobrevive al predicado, así que el renglón se perdía sin caer en `omitidas` ni `perdidas`.
  // Se consulta SÓLO cuando `esMovimiento` ya dijo NO, así que no puede tocar una fila que hoy
  // se captura: la reparación únicamente convierte un no-candidato en candidato.
  const reunirPartidas = typeof perfil.reunirPartidas === "function" ? perfil.reunirPartidas.bind(perfil) : null;
  // EL INSTRUMENTO, y es parte del arreglo: `reunidas_hacia` dice en qué DIRECCIÓN estaba la pieza
  // que faltaba. Sin ese número, un documento que vuelve con cero reuniones no distingue "no tiene
  // filas partidas" de "las tiene y mi barrido mira para el lado equivocado" — que es exactamente
  // la ambigüedad que costó una iteración entera (recibo 0214 §red, segunda medición).
  if (reunirPartidas) {
    meta.filas_reunidas = 0;
    meta.filas_partidas_sin_reunir = 0;
    meta.reunidas_hacia = { abajo: 0, arriba: 0 };
  }
  // EL BORDE DE LA TABLA PEGADO AL IMPORTE (hook opcional; hoy sólo `santander-crédito`). Ver
  // `cierreSobreRaya`: la raya vertical que la capa vectorial declara, leída como un glifo al final
  // del importe, deja la fila fuera sin rastro. Misma garantía que la reunión: sólo se consulta lo
  // que el predicado ya rechazó, así que no puede tocar una fila que hoy se captura. Y se CUENTA
  // (`cierres_sobre_raya`): una reparación que no se dice es indistinguible de una lectura limpia.
  const repararCierre = typeof perfil.repararCierre === "function" ? perfil.repararCierre.bind(perfil) : null;
  if (repararCierre) meta.cierres_sobre_raya = 0;
  // EL SIGNO QUE EL BANCO IMPRIME EN SU CELDA (hook opcional; hoy sólo `santander-crédito`,
  // SPEC-F2§B11-SIGNO). Se lee de la capa estructural del archivo —los sellos que el productor coloca
  // en la celda de signo de cada renglón—, no del OCR. Acá sólo se LEE y se CUENTA: quien decide qué
  // hace el signo con la clase es la composición (`componer`), con la precedencia que declara.
  // El instrumento viaja siempre que el perfil lo declara: `+`/`-` leídos y, por motivo, los
  // renglones que se quedaron sin signo (que se componen como siempre).
  const leerSigno = typeof perfil.leerSigno === "function" ? perfil.leerSigno.bind(perfil) : null;
  if (leerSigno) meta.signos = { "+": 0, "-": 0, sin_signo: {} };

  paginas.forEach((pg) => {
    const filas = agruparFilas(pg.palabras);
    meta.filas_visuales += filas.length;
    filas.forEach((filaVisual, idx) => {
      let fila = filaVisual;
      let tokens = fila.map((w) => w.texto);
      if (reunirPartidas) {
        // LA GARANTÍA DE NO-REGRESIÓN VIVE UNA SOLA VEZ, dentro de `reunirFilaPartida`: se niega
        // sobre una banda que YA pasa el predicado. NO se repite acá, aunque un `!esMovimiento`
        // en este `if` se leyera más claro: dos copias del mismo guard dejan abierta la pregunta
        // de cuál carga el peso, y la que se quede atrás es la que un día reescribe una fila que
        // hoy se lee bien. Se llama siempre y la función contesta.
        // La PÁGINA viaja en cuarto lugar (aditivo): sus rayas son la evidencia de la reunión de
        // `santander-crédito` (§B11-PARTIDA). `santander-débito` no la lee.
        const r = reunirPartidas(filas, idx, ctx, pg);
        if (r?.ok === true) {
          // El renglón REUNIDO *es* la fila, desde acá hacia abajo: alcance, lectores, banda y
          // ref salen de él igual que de cualquier otra. La `ref` sigue siendo la del ANCLA
          // (`p2:5`), que es donde el renglón empieza en el papel — un localizador nuevo para
          // la misma fila dejaría a `doble-lectura` y a `filas-sospechosas` buscando otra cosa.
          fila = r.palabras;
          tokens = fila.map((w) => w.texto);
          meta.filas_reunidas += 1;
          if (r.hacia in meta.reunidas_hacia) meta.reunidas_hacia[r.hacia] += 1;
        } else if (r?.ok === false) {
          // Se completaba y el perfil la VETÓ. No es candidata (`esMovimiento` dijo NO sobre la
          // banda), así que NO puede ir a `omitidas` sin romper el invariante de conteo — pero
          // tampoco se calla: es un renglón del banco que sigue sin entrar, y el CLI lo dice.
          meta.filas_partidas_sin_reunir += 1;
          if (!meta.motivos_de_fila_partida) meta.motivos_de_fila_partida = {};
          meta.motivos_de_fila_partida[r.motivo] = (meta.motivos_de_fila_partida[r.motivo] || 0) + 1;
        }
      }
      if (repararCierre) {
        // El guard de no-regresión vive UNA vez, dentro de `cierreSobreRaya`; acá no se repite.
        // La `ref` y la banda siguen siendo las de esta fila: sólo cambió el texto de su último
        // token, no dónde está en el papel.
        const c = repararCierre(fila, pg);
        if (c?.ok === true) {
          fila = c.palabras;
          tokens = fila.map((w) => w.texto);
          meta.cierres_sobre_raya += 1;
        }
      }
      if (fueraDeAlcance(pg.numero, idx)) {
        if (perfil.esMovimiento(tokens)) {
          meta.candidatas += 1;
          const ref = `p${pg.numero}:${idx + 1}`;
          omitidas.push({ fila: ref, motivo: "fuera-del-detalle-cuadrable" });
          const ys = fila.map((w) => w.y).filter((y) => Number.isFinite(y));
          // LA SECCIÓN, LEÍDA DEL DOCUMENTO. Se le pasa el documento ENTERO y no las filas de
          // esta página: el título de la sección puede estar impreso del otro lado del salto de
          // página, y una sección cuyo título no se alcanza se lee como una sección que el banco
          // no declaró. El piso de la búsqueda sigue siendo el pie que cerró el detalle —hacia
          // arriba de ahí ya es otra tabla, y un título de allá no habla de ésta—, ahora en sus
          // dos coordenadas, que es lo que permite cruzar sin perder el suelo.
          const seccion = seccionDeLaFila(paginas, pg.numero, idx, limite);
          // LA COLUMNA `MONTO`, cuando el encabezado la declara. Lo que se mide es "¿cae este
          // token bajo la palabra que el banco imprimió como MONTO?" — el nombre es la
          // autoridad, y dónde cae esa palabra lo dice el documento en esta misma corrida.
          const colMonto = seccion ? columnaLlamada(seccion.columnas, NOMBRE_COLUMNA_MONTO) : null;
          fueraDelDetalle.push(capturaFueraDelDetalle({
            ref,
            pagina: pg.numero,
            y0: ys.length ? Math.min(...ys) : null,
            y1: ys.length ? Math.max(...ys) : null,
            tokens,
            // Los importes de la fila, con el vocabulario del extractor y NADA más: el cajón no
            // estrena una segunda definición de qué es un importe. Sin encabezado que declare
            // columnas, sigue sin elegir cuál es "el" de la fila.
            importes: tokens.filter((t) => formaToken(t) === "IMPORTE").map((t) => parseImporteACentavos(t)),
            seccion,
            // `null` (no hay columna que mirar) NO es `[]` (la hay y está vacía): la distinción
            // la usa el juez para no caer a la regla vieja teniendo la respuesta delante.
            montos: colMonto
              ? fila.filter((w) => formaToken(w.texto) === "IMPORTE" && caeEnLaColumna(colMonto, w))
                .map((w) => parseImporteACentavos(w.texto))
              : null,
          }));
        }
        return;
      }
      if (antesDelAlcance(pg.numero, idx)) {
        if (perfil.esMovimiento(tokens)) {
          meta.candidatas += 1;
          omitidas.push({ fila: `p${pg.numero}:${idx + 1}`, motivo: "antes-del-detalle-cuadrable" });
        }
        return;
      }
      if (!perfil.esMovimiento(tokens)) {
        // SPEC-F2§B8 — antes de descartar la fila, rescatar el crédito sin día (amex). El importe
        // está en el INTERIOR y el marcador CR cierra la fila; la firma es +1 (CR = crédito).
        if (perfil.capturaCreditoSinDia && esCreditoSinDia(tokens)) {
          const c = parseImporteACentavos(tokens.find((t) => formaToken(t) === "IMPORTE"));
          if (c !== null) creditosSinDia.push({
            ref: `p${pg.numero}:${idx + 1}`,
            centavos: Math.abs(c),
            descripcion: tokens.filter((t) => formaToken(t) !== "IMPORTE" && !/^cr$/i.test(t)).join(" ").trim(),
          });
        }
        // SPEC-F2§B11-FNL — una fila con forma de movimiento SALVO la fecha, que llegó dañada. Antes
        // se iba por este `return` sin dejar rastro; ahora es una candidata OMITIDA con el motivo que
        // ya existía para «la fecha no se pudo leer». No entra a `crudas`: ni clase, ni suma.
        if (typeof perfil.filaConFechaIlegible === "function" && perfil.filaConFechaIlegible(tokens)) {
          meta.candidatas += 1;
          omitidas.push({ fila: `p${pg.numero}:${idx + 1}`, motivo: "fecha-no-legible" });
        }
        return;
      }
      meta.candidatas += 1;
      const ref = `p${pg.numero}:${idx + 1}`;
      // DÓNDE cae esta fila en la página, para que OTRO lector del MISMO documento pueda
      // volver a encontrarla (`doble-lectura.mjs`). Es la banda vertical de sus palabras, en
      // los mismos puntos que usa todo el resto: no una coordenada nueva, la que ya existía y
      // se estaba tirando. Sin esto, la única forma de emparejar dos lecturas sería por el
      // TEXTO de la fila — y el texto es justamente lo que puede haberse leído mal.
      // Se calcula ACÁ ARRIBA, antes de cualquier descarte, porque la fila PERDIDA también la
      // necesita: es una fila del documento y hay que poder volver a ella.
      const ys = fila.map((w) => w.y).filter((y) => Number.isFinite(y));
      const banda = ys.length ? { y0: Math.min(...ys), y1: Math.max(...ys) } : { y0: null, y1: null };
      // DÓNDE está esta fila en el documento. Cuarto argumento de los lectores, ADITIVO: los
      // perfiles que declaran `(tokens)` o `(tokens, palabras, ctx)` no cambian de
      // comportamiento. Existe porque hay hechos que no están ni en la fila ni en el documento
      // entero sino en la RELACIÓN entre los dos — en hsbc, cuál de los encabezados de sección
      // gobierna esta fila, y con él cuál es su columna de monto.
      const pos = { pagina: pg.numero, fila: idx };
      let fecha = null;
      if (leerFecha) {
        fecha = leerFecha(tokens, fila, ctx, pos);
        if (!fecha) { omitidas.push({ fila: ref, motivo: "fecha-no-legible" }); return; }
      }
      const dia = fecha ? fecha.dia : Number(tokens[0]);
      const centavos = leerCentavos ? leerCentavos(tokens, fila, ctx, pos) : parseImporteACentavos(tokens[tokens.length - 1]);
      const descripcion = leerDescripcion ? leerDescripcion(tokens, fila, ctx, pos) : tokens.slice(1, -1).filter((t) => formaToken(t) !== "IMPORTE").join(" ").trim();
      const saldo = leerSaldo ? leerSaldo(tokens, fila, ctx) : null;
      if (centavos === null) {
        omitidas.push({ fila: ref, motivo: "importe-no-parseable" });
        // §DL-R — LO QUE SE PERDIÓ FUE EL IMPORTE, NO LA FILA. La fecha, la descripción, la
        // banda y —cuando el perfil sabe leerlo— el SALDO CORRIDO ya están leídos, cada uno
        // por su propia columna de píxeles. Tirarlos acá era lo que volvía irreparable un
        // hueco que el documento sabe explicar: `saldo[i] − saldo[i−1]` da el importe que
        // falta, y ESTA fila da todo lo demás. Se conserva CRUDO, sin juzgar todavía si
        // alcanza: quien decide eso es `fila-reconstruida.mjs`, con la cadena delante.
        const importePerdido = leerImportePerdido ? leerImportePerdido(fila, ctx, pos) : null;
        perdidasCrudas.push({
          ref, pagina: pg.numero, ...banda, fecha, descripcion, saldo,
          direccion: importePerdido?.direccion ?? null,
          importe_leido: importePerdido?.texto ?? null,
        });
        return;
      }
      if (descripcion === "") { omitidas.push({ fila: ref, motivo: "descripcion-vacia" }); return; }
      // ancla leak-safe de la fila (para el clasificador de composición, §B3b). Misma normalización
      // que `pdf-anclas.normalizarAncla` (sin acentos, minúsculas, SIN dígitos/$/%): así el día que
      // encabeza la fila no rompe los anclas anclados a inicio (p. ej. `^total`). No se importa de
      // pdf-anclas para no crear ciclo.
      const ancla = normalizarTexto(tokens.join(" ")).replace(/[0-9$%,.:()/-]+/g, " ").replace(/\s+/g, " ").trim();
      let signo = null;
      if (leerSigno) {
        const s = leerSigno(fila, pg);
        signo = s?.signo ?? null;
        if (signo === "+" || signo === "-") meta.signos[signo] += 1;
        else {
          const m = s?.motivo || "sin-motivo";
          meta.signos.sin_signo[m] = (meta.signos.sin_signo[m] || 0) + 1;
        }
      }
      crudas.push({ ref, pagina: pg.numero, ...banda, dia, centavos, descripcion, ancla, fecha, saldo, ...(leerSigno ? { signo } : {}) });
    });
  });

  if (crudas.length === 0) {
    // SPEC-F2§SD2 — «no supe leer ninguna fila» y «el documento declara que no hubo ninguna»
    // salían con el MISMO motivo. El hook (lista cerrada: `santander-débito`) se consulta SÓLO
    // acá, sin filas crudas, así que no puede tocar un mes que tiene filas: lo único que puede
    // hacer es convertir este rechazo en una ingesta de CERO filas cuando el documento lo DECLARA.
    // Su veredicto viaja en `meta.detalle_vacio` en los DOS desenlaces: el éxito con su motivo
    // propio, y la negativa con la suya — que es lo que le dice al capitán por qué no entró.
    if (typeof perfil.detalleDeclaradoVacio === "function") {
      const v = perfil.detalleDeclaradoVacio(paginas, { cols: ctx, limite, omitidas, perdidas: perdidasCrudas, meta });
      meta.detalle_vacio = v.ok
        ? { motivo: v.motivo, encabezado: v.encabezado, pie: v.pie, apertura: v.apertura, bloque_pagina: v.bloque_pagina }
        : { motivo: v.motivo, ...(v.bloque_motivo ? { bloque_motivo: v.bloque_motivo } : {}) };
      if (v.ok) {
        // Sin filas no hay fecha que resolver: se DICE en vez de dejar la clave sin valor.
        meta.regla_de_fecha = "sin-filas";
        // El invariante de fontanería se sigue exigiendo: toda candidata (las del cajón) cae en
        // una omitida, y ninguna queda sin destino.
        meta.conteo_consistente = omitidas.length === meta.candidatas;
        if (meta.conteo_consistente) return { ok: true, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
        errores.push({ fila: 0, motivo: "conteo-no-consistente" });
        return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
      }
    }
    errores.push({ fila: 0, motivo: "sin-movimientos-reconocidos" });
    return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
  }

  // SPEC-F2§B3b — con tabla de composición: clasificar por ancla, excluir con nombre, firmar por
  // clase. Una clase sin regla ⇒ NO-VERIFICABLE (anti-sobreajuste). Sin tabla: firma uniforme.
  let usadas = crudas;
  let firmarPorClase = null;
  const excluidasPorClase = {};
  if (perfil.composicionMovimientos) {
    const comp = componer(crudas, perfil.composicionMovimientos,
      { firmasDeSigno: leerSigno ? perfil.signoEnCelda?.firmas ?? null : null });
    meta.composicion = { porClase: comp.porClase };
    if (!comp.verificable) {
      // SPEC-F2§B11-SIGNO — un signo impreso que contradice el ancla se nombra FILA POR FILA: es
      // la única forma de que el rechazo diga dónde mirar en el papel.
      if (comp.conflictos) for (const ref of comp.conflictos) errores.push({ fila: ref, motivo: comp.motivo });
      else errores.push({ fila: 0, motivo: comp.motivo, clase: comp.claseSinRegla });
      return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
    }
    if (leerSigno) {
      meta.signos.decidieron = comp.incluidas.filter((c) => c.por_signo).map((c) => c.ref);
    }
    for (const e of comp.excluidas) excluidasPorClase[e.clase] = (excluidasPorClase[e.clase] || 0) + 1;
    meta.excluidas = comp.excluidas.length;
    meta.excluidas_por_clase = excluidasPorClase;
    usadas = comp.incluidas; // cada una ya trae `monto_centavos` firmado por su clase
    firmarPorClase = true;
  }

  const corteEfectivo = corte ?? perfil.corte;
  let res;
  if (leerFecha) {
    // Fechas explícitas en el documento (bbva): día, mes y año vienen en el token; no hay mes
    // que inferir ni cruce que derivar. El periodo no participa de la fecha.
    res = resolverFechasExplicitas(usadas.map((c) => c.fecha));
    meta.regla_de_fecha = "explicita";
  } else {
    const dias = usadas.map((c) => c.dia);
    // Con día de corte: regla por fila, inmune al seccionado. Sin él: derivación cronológica.
    res = corteEfectivo != null
      ? resolverFechasPorCorte(dias, periodo, corteEfectivo)
      : resolverFechas(dias, periodo, { mesInicio });
    meta.regla_de_fecha = corteEfectivo != null ? `corte=${corteEfectivo}` : "cronologica";
  }
  if (!res.ok) {
    errores.push({ fila: 0, motivo: res.motivo });
    return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
  }
  meta.cruces_de_mes = res.cruces;
  if (res.en_mes_anterior != null) meta.en_mes_anterior = res.en_mes_anterior;

  const filas = usadas.map((c, i) => ({
    fecha: res.fechas[i],
    descripcion: c.descripcion,
    // El LOCALIZADOR de la fila en el documento: su referencia (`p2:3`, la misma que usan
    // `omitidas` y los errores) y su banda vertical. Viaja con la fila y NO llega al ledger:
    // `insertTransacciones` lee campos por nombre y `lineHash` también, así que un campo de
    // más no cambia ni una columna ni un hash. Lo consumen `filas-sospechosas` (para nombrar
    // al renglón cuál explica el descuadre) y `doble-lectura` (para ir a buscarla).
    ref: c.ref,
    pagina: c.pagina,
    y0: c.y0,
    y1: c.y1,
    // con composición el signo lo puso la clase; sin ella, la firma uniforme del perfil.
    monto_centavos: firmarPorClase ? c.monto_centavos : c.centavos * perfil.signo,
    // ¿La CLASE de la fila salió de un ANCLA de la tabla de composición, o de su default? Sólo
    // existe con tabla; sin ella la fila no se clasificó (la dirección la dio la columna), y la
    // clave no va. La consume el carril manual para aprender la forma de una dirección mal leída.
    // Como `ref`/`pagina`, NO llega al ledger (`insertTransacciones` y `lineHash` leen por nombre).
    ...(firmarPorClase ? { ancla_de_clase: c.por_ancla === true } : {}),
    moneda: "MXN",
    // El saldo corrido de la fila, cuando el perfil sabe leerlo (`santander-débito`). La
    // columna existe en `transaccion` desde la migración 0001 y hasta hoy nadie la llenaba:
    // ninguna tarjeta imprime saldo por movimiento. Una cuenta de débito sí, y es el dato con
    // el que la cadena del recibo 0088 se vuelve auditable después de la ingesta.
    saldo_centavos: c.saldo ?? null,
    ...(c.clase ? { clase: c.clase } : {}),
  }));

  const excluidasTotal = firmarPorClase ? Object.values(excluidasPorClase).reduce((a, n) => a + n, 0) : 0;
  // El invariante de fontanería se computa sobre el camino esMovimiento (los créditos sin día NO
  // son `candidatas`: se contabilizan aparte, en `meta.creditos_sin_dia`, para no falsearlo).
  meta.conteo_consistente = filas.length + omitidas.length + excluidasTotal === meta.candidatas;
  if (!meta.conteo_consistente) {
    errores.push({ fila: 0, motivo: "conteo-no-consistente" });
    return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
  }

  // SPEC-F2§B8 — los créditos sin día se fechan al CORTE del periodo (regla adoptada, recibo 0070:
  // sin DD en ninguna posición ⇒ no hay fecha que leer ni heredar). Su firma es +1 (el marcador CR
  // declara la dirección — caso particular de §B7). GUARD DURO DE FECHA: la fecha se resuelve y
  // VALIDA con el MISMO camino del extractor (resolverFechasPorCorte); si cae fuera del ciclo o el
  // corte es inválido, la fila NO se captura y la alarma §B5 permanece — jamás una fecha inventada
  // calla una alarma.
  let filasCredito = [];
  if (creditosSinDia.length && corteEfectivo != null) {
    const rc = resolverFechasPorCorte([corteEfectivo], periodo, corteEfectivo);
    if (rc.ok) {
      const fechaCorte = rc.fechas[0];
      filasCredito = creditosSinDia.map((c) => ({
        fecha: fechaCorte,
        descripcion: c.descripcion,
        // Un crédito sin día se captura FUERA del camino `esMovimiento`, así que trae su `ref`
        // pero no banda: nunca fue una fila candidata con su renglón medido. `null` es la
        // respuesta honesta — la doble lectura no puede ir a buscar una banda que nadie midió,
        // y `banda-vacia` es mejor que una banda inventada.
        ref: c.ref,
        pagina: parseInt(String(c.ref).replace(/^p(\d+):.*$/, "$1"), 10) || null,
        y0: null,
        y1: null,
        monto_centavos: c.centavos, // +1 (CR = crédito)
        moneda: "MXN",
        saldo_centavos: null,
        clase: "credito-sin-dia",
      }));
    }
  }
  meta.creditos_sin_dia = filasCredito.length;

  // §DL-R — LAS FILAS PERDIDAS, con lo que de ellas SÍ se leyó.
  //
  // LA FECHA SE RESUELVE CON LA MISMA FUNCIÓN QUE LA DE LAS BUENAS, y sólo por el camino
  // EXPLÍCITO. `resolverFechasExplicitas` es por fila y sin estado: el año y el mes vienen en el
  // token, así que resolver una fila de más no puede mover la fecha de ninguna otra. Los otros
  // dos caminos (`resolverFechas` cronológica y `resolverFechasPorCorte`) DERIVAN el mes del
  // ORDEN del conjunto — meter en esa pasada una fila que no participó cambiaría la fecha de las
  // demás, y volver a correrla sólo para la perdida le daría una fecha derivada de un orden en el
  // que no estuvo. Por eso ahí va `null`, y quien la reciba NIEGA por su nombre. No es una
  // carencia a rodear: la única convención que TIENE cadena de saldo (`activo`) es también la que
  // trae la fecha explícita en el renglón, así que el alcance coincide exactamente.
  const perdidas = perdidasCrudas.map((c) => {
    const rf = leerFecha ? resolverFechasExplicitas([c.fecha]) : { ok: false };
    return {
      ref: c.ref,
      pagina: c.pagina,
      y0: c.y0,
      y1: c.y1,
      fecha: rf.ok ? rf.fechas[0] : null,
      descripcion: c.descripcion,
      saldo_centavos: Number.isFinite(c.saldo) ? c.saldo : null,
      direccion: c.direccion,
      importe_leido: c.importe_leido,
      // Con tabla de composición el SIGNO de una fila lo pone su CLASE, y una fila perdida nunca
      // pasó por `componer`. Se declara pendiente en vez de firmarla con el signo de nadie.
      ...(firmarPorClase ? { clase_pendiente: true } : {}),
    };
  });

  return { ok: true, filas: filas.concat(filasCredito), errores, omitidas, perdidas, fueraDelDetalle, meta };
}
