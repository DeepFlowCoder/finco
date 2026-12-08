// filas-sospechosas — QUÉ FILAS DEL DETALLE explican que el mes no cuadre, dichas por su
// nombre y ubicadas al renglón.
//
// POR QUÉ EXISTE, y cuál es la clase de defecto que persigue. Hay DOS formas de que la lectura
// de un estado salga mal, y tienen consecuencias OPUESTAS:
//
//   · fila PERDIDA entera — el importe no se pudo parsear, la fila se descartó CON MOTIVO
//     (`importe-no-parseable`) y no está. Es una AUSENCIA: se ve como un hueco, y el conteo la
//     delata.
//   · fila CAPTURADA con el importe MAL LEÍDO — la fila está, con su fecha y su descripción,
//     pero su monto no es el que el banco imprime. Es una MENTIRA PLAUSIBLE: NO se ve. Medido
//     el 2026-09-08 sobre un mes real: tres importes mal leídos y CERO huecos. Si ese mes
//     entrara, no daría ningún síntoma.
//
// Este módulo existe para la SEGUNDA. Y lo que le da el poder de nombrarla es que una cuenta de
// captación imprime, en cada renglón, el SALDO CORRIDO: el mismo hecho contado por otra columna
// de píxeles. `saldo[i] − saldo[i−1]` tiene que ser `monto[i]`; donde no lo es, ese renglón está
// acusado. No es una heurística sobre el texto: es la aritmética del propio documento.
//
// LA PARTICIÓN QUE NO SE PUEDE CONFUNDIR (y que ya costó un diagnóstico equivocado): una fila
// cuya celda de saldo corrido NO se leyó es MUDA, no sospechosa. La cadena no puede hablar de
// ella; decir "sospechosa" sería inventar una acusación con la evidencia que falta. `mudas` y
// `acusadas` son listas distintas, igual que `ciego`/`vacia` en `cobertura-declarada`.
//
// UN PASO ROTO ACUSA UNA FILA; DOS PASOS ROTOS CONSECUTIVOS ACUSAN UN SALDO. Si sólo el paso
// que ENTRA a la fila `i` está roto, lo que no cuadra es el MONTO de `i`. Si están rotos el que
// entra Y el que sale, lo que no cuadra es el SALDO de `i` —el nodo, no la arista— y su monto
// probablemente esté bien. Mandar un `saldo-sospechoso` a que un segundo lector confirme su
// MONTO devolvería "los dos coinciden" mientras el mes sigue sin cuadrar.
//
// LOS DOS EXTREMOS SE CIERRAN CON EL BLOQUE. La primera fila no tiene antecesor y la última no
// tiene sucesor: sin más, son dos puntos ciegos por construcción. El bloque de totales los
// cierra — `saldo_inicial` es el antecesor de la primera y `saldo_final` el sucesor de la
// última. Si el llamador no los pasa, el punto ciego se DECLARA (`extremos`), jamás se calla.
//
// LA CADENA NO SÓLO ACUSA: IMPLICA UN IMPORTE, y hasta hoy se tiraba. Si el paso que entra a la
// fila `i` está roto y los DOS saldos que lo forman están corroborados por otro paso que SÍ
// cierra, entonces `saldo[i] − saldo[i−1]` no es sólo la prueba de que el monto leído está mal:
// es el monto que el documento AFIRMA. Eso viaja en `implicaciones`, que es la materia prima del
// TERCER LECTOR (`tercer-lector.mjs`). Acusar y proponer siguen siendo dos actos distintos —por
// eso son dos listas— y `acusadas` conserva su forma exacta: ref y motivo, nada más.
//
// `implicaciones` SÓLO trae el número cuando el `fundamento` es `corroborado`. Un importe que
// nadie va a poder usar no se emite: la lista dice por qué la cadena se aparta, no cuánto habría
// dicho si hubiera podido.
//
// ─── Y LA FILA PERDIDA TAMBIÉN ES UN NODO, CUANDO CONSERVÓ SU SALDO (§DL-R) ──────────────────
// Una fila que se descartó por `importe-no-parseable` perdió su IMPORTE, no su renglón: su saldo
// corrido lo lee OTRA columna de píxeles y sobrevive (medido). Si el llamador lo pasa en
// `perdidas`, esa fila entra a la cadena como un NODO más y el paso que la separa del renglón de
// arriba deja de ser un hueco ciego: pasa a ser una INCÓGNITA con un solo desconocido, y
// `saldo[perdida] − saldo[anterior]` es el importe que el documento afirma para ella. Eso viaja
// en `reconstrucciones`, hermana de `implicaciones` (acusar, proponer y reconstruir son tres
// actos, y por eso son tres listas).
//
// EL PERMISO ES EL MISMO, SIN AFLOJAR NADA: los dos saldos del paso tienen que estar sostenidos
// cada uno por otro paso que SÍ cierra. Y un paso INCÓGNITA no sostiene: no tiene importe leído
// contra el cual contrastarse, así que confirmar con él sería confirmar con nada. De ahí sale
// solo, sin una regla nueva, la negativa de DOS FILAS PERDIDAS SEGUIDAS — el saldo del medio
// queda apoyado únicamente en dos incógnitas y la cadena no puede repartir el hueco entre ellas.
//
// UN PASO QUE ADEMÁS ABARCA OTRA PERDIDA (una que no conservó su saldo) tiene DOS desconocidos y
// una sola ecuación: se aparta con motivo. Ahí sigue siendo un `hueco`, como siempre.
//
// PURO: sin disco, sin PDF, sin base. LEAK-SAFE EN EL TEXTO: `lineasDeAcusacion` emite
// REFERENCIAS de fila (`p2:3`), motivos y conteos — ni un monto, ni una descripción, ni una
// fecha. El importe implicado vive DENTRO de la estructura que va al árbitro y al ledger, jamás
// en una línea que este módulo imprima. Es la misma frontera que `compararLecturas`
// (`doble-lectura.mjs`) ya sostiene con los importes de sus dos lectores.

/**
 * Convenciones de saldo que imprimen un saldo corrido POR MOVIMIENTO, y por lo tanto tienen
 * cadena que auditar. Vocabulario CERRADO y del tamaño de la evidencia: hoy sólo la cuenta de
 * captación (`activo`). Ninguna tarjeta de crédito de este repo imprime saldo por renglón —
 * medido en amex, bbva y santander-crédito— así que para `deuda` NO hay cadena, y decirlo es
 * el resultado correcto, no una carencia a rodear.
 */
export const CONVENCIONES_CON_CADENA = new Set(["activo"]);

/** El paso que la cadena espera entre dos saldos consecutivos, según la convención. */
function deltaEsperado(convencion, saldoPrevio, saldoActual) {
  // `activo`: el saldo SUBE con un depósito (+) y BAJA con un retiro (−), y `monto_centavos`
  // ya viene con ese signo (la COLUMNA lo decidió, `leerCentavos` de santander-débito). Así que
  // el delta del saldo ES el monto, sin voltear nada.
  return saldoActual - saldoPrevio;
}

/** `p12:34` → `{pagina:12, fila:34}`; cualquier otra cosa → null. */
export function parseRef(ref) {
  const m = /^p(\d+):(\d+)$/.exec(String(ref ?? ""));
  return m ? { pagina: Number(m[1]), fila: Number(m[2]) } : null;
}

/** Orden de DOCUMENTO entre dos referencias. Las que no parsean van al final, estables. */
export function compararRefs(a, b) {
  const pa = parseRef(a), pb = parseRef(b);
  if (!pa && !pb) return 0;
  if (!pa) return 1;
  if (!pb) return -1;
  return pa.pagina - pb.pagina || pa.fila - pb.fila;
}

/**
 * ¿Cae `ref` estrictamente entre `antes` y `despues`, en orden de documento?
 * Es lo que separa "el monto de esta fila está mal leído" de "entre estas dos filas se PERDIÓ
 * una": en el segundo caso el salto del saldo se come el movimiento ausente y el paso sale
 * roto, pero la fila que lo sigue NO tiene nada malo.
 */
function entre(ref, antes, despues) {
  return compararRefs(antes, ref) < 0 && compararRefs(ref, despues) < 0;
}

/**
 * Acusa filas por la cadena de saldo corrido.
 *
 * @param {Array<{ref:string, monto_centavos:number, saldo_centavos:number|null}>} filas
 *        EN ORDEN DE DOCUMENTO (como las emite `extraerMovimientos`).
 * @param {object} opts
 * @param {string} opts.convencion   `perfil.convencionSaldo`. OBLIGATORIA, sin default: elegirle
 *        una al llamador es el defecto que el recibo 0121 cerró en `identidadInterna`.
 * @param {Array<{fila:string, motivo:string}>} [opts.omitidas]  las que `extraerMovimientos`
 *        descartó. Las de motivo `importe-no-parseable` son la OTRA clase de defecto (fila
 *        perdida) y cambian cómo se lee un paso roto.
 * @param {object} [opts.totales]  el BLOQUE del documento (`extraerTotales`), tal cual. Es lo
 *        que cierra los dos extremos: `saldo_anterior` es el antecesor de la primera fila y
 *        `saldo_cierre` el sucesor de la última. Se recibe ENTERO y no desarmado por el
 *        llamador: qué campo del bloque cierra qué extremo es un hecho de la CONVENCIÓN, y vive
 *        acá — un CLI que lo desarmara sería una segunda copia de esa correspondencia.
 * @param {Array<{ref:string, saldo_centavos:number|null}>} [opts.perdidas]  §DL-R — lo que
 *        `extraerMovimientos` conservó de las filas que descartó por `importe-no-parseable`.
 *        Las que traen saldo corrido entran a la cadena como NODOS; las que no, siguen siendo
 *        un `hueco` como siempre. Es OPCIONAL: sin ella el comportamiento es idéntico al de
 *        antes, y `omitidas` sigue siendo la única fuente de las refs perdidas.
 * @param {{juzgarPaso:Function}} [opts.geometria]  §DL, recibo 0216 — el juez de la PÁGINA
 *        (`geometriaDelDetalle`, `renglon-ausente.mjs`): ¿cabe otro renglón entre las dos filas
 *        del paso? Sin él la geometría es CIEGA, y una implicación que podría ser la suma de dos
 *        movimientos de la misma columna NO se emite (ver más abajo). Es opcional para que esta
 *        función siga siendo pura sobre filas; quien la llama con el documento delante la pasa.
 * @returns {{puede:boolean, motivo?:string, acusadas:Array<{ref,motivo}>, mudas:Array<{ref,motivo}>,
 *           huecos:Array<{entre:[string,string], refs:string[]}>, pasos:{n:number, rotos:number},
 *           extremos:{arriba:string, abajo:string},
 *           implicaciones:Array<{ref:string, centavos:number|null, fundamento:string}>,
 *           reconstrucciones:Array<{ref:string, centavos:number|null, fundamento:string}>}}
 */
export function acusarPorCadena(filas, { convencion, omitidas = [], totales = null, perdidas = [], geometria = null } = {}) {
  // La correspondencia extremo↔campo del bloque, para la única convención que tiene cadena.
  // Es la MISMA que `ECUACIONES.activo` (`veredicto-explicable.mjs`) usa para la identidad
  // interna: `saldo_inicial + depósitos − retiros = saldo_final`.
  const saldoInicial = totales && totales.verificable !== false ? totales.saldo_anterior : null;
  const saldoFinal = totales && totales.verificable !== false ? totales.saldo_cierre : null;
  const vacio = { acusadas: [], mudas: [], huecos: [], implicaciones: [], reconstrucciones: [], pasos: { n: 0, rotos: 0 }, extremos: { arriba: "no-evaluado", abajo: "no-evaluado" } };
  if (convencion == null) return { puede: false, motivo: "convencion-ausente", ...vacio };
  if (!CONVENCIONES_CON_CADENA.has(convencion)) {
    return { puede: false, motivo: "convencion-sin-cadena-de-saldo", ...vacio };
  }
  const lista = Array.isArray(filas) ? filas : [];
  const mudas = lista.filter((f) => !Number.isFinite(f.saldo_centavos)).map((f) => ({ ref: f.ref, motivo: "sin-saldo-corrido" }));
  const conSaldo = lista.filter((f) => Number.isFinite(f.saldo_centavos));
  if (conSaldo.length < 2) {
    return { puede: false, motivo: "cadena-insuficiente", ...vacio, mudas };
  }

  const refsPerdidas = (omitidas || []).filter((o) => o.motivo === "importe-no-parseable").map((o) => o.fila);

  // §DL-R — LAS PERDIDAS QUE CONSERVARON SU SALDO SON NODOS. Las demás siguen siendo huecos.
  // Una perdida cuya ref ya está entre las filas buenas se IGNORA como nodo: el mismo renglón no
  // puede estar leído y descartado a la vez, y meterlo dos veces partiría un paso en falso.
  const refsBuenas = new Set(lista.map((f) => f.ref));
  const nodosPerdidos = (perdidas || [])
    .filter((p) => p && Number.isFinite(p.saldo_centavos) && !refsBuenas.has(p.ref))
    .map((p) => ({ ref: p.ref, saldo_centavos: p.saldo_centavos, perdida: true }));
  const refsNodoPerdido = new Set(nodosPerdidos.map((p) => p.ref));
  // Las que quedan sueltas: sin saldo no hay nodo, así que el paso las abarca y sigue siendo
  // ciego. Es el comportamiento de siempre, intacto.
  const huecosSueltos = refsPerdidas.filter((ref) => !refsNodoPerdido.has(ref));

  // La SECUENCIA del documento = las filas buenas (en el orden en que llegaron, que ya es el del
  // documento) con las perdidas-nodo insertadas en su lugar por REFERENCIA. Las mudas siguen
  // dentro, con su saldo en null, porque son ellas las que CORTAN la cadena.
  const secuencia = lista.slice();
  for (const np of nodosPerdidos) {
    let i = secuencia.length;
    for (let k = 0; k < secuencia.length; k++) {
      if (compararRefs(np.ref, secuencia[k].ref) < 0) { i = k; break; }
    }
    secuencia.splice(i, 0, np);
  }

  // Los PASOS. Sólo entre filas ADYACENTES en la secuencia que ambas traen saldo: una fila muda
  // en el medio NO se salta —saltarla encadenaría dos renglones que el documento no encadena—
  // así que ahí la cadena se CORTA, y eso ya lo dice `mudas`.
  // Un paso va DE una fila A la siguiente. Los extremos se modelan como pasos con un lado
  // `null`: el de arriba viene del `saldo_inicial` del bloque y el de abajo va a su
  // `saldo_final`. Tratarlos igual que a los internos es lo que cierra los dos puntos ciegos
  // sin un caso especial que después se olvida.
  const pasos = [];
  const extremos = { arriba: "abierto-sin-saldo-inicial", abajo: "abierto-sin-saldo-final" };
  // `esperado` es EL IMPORTE QUE EL DOCUMENTO IMPLICA para la fila de la derecha del paso. Se
  // conserva —antes se calculaba y se tiraba— porque es lo que el TERCER LECTOR propone. En el
  // paso de abajo no hay fila a la derecha (el sucesor es el cierre del bloque), así que ahí no
  // hay importe que implicar y va `null`.
  //
  // `incognita`: el nodo de la derecha es una fila PERDIDA, así que no hay importe leído contra
  // el cual contrastar el salto. Un paso así NO puede estar `roto` (no hay nada que contradiga)
  // y —lo que más importa— NO SOSTIENE NINGÚN SALDO: confirmar con él sería confirmar con nada.
  const primero = secuencia[0];
  if (Number.isFinite(saldoInicial) && Number.isFinite(primero?.saldo_centavos)) {
    const esperado = deltaEsperado(convencion, saldoInicial, primero.saldo_centavos);
    const incognita = !!primero.perdida;
    const roto = !incognita && esperado !== primero.monto_centavos;
    pasos.push({ izq: null, der: primero.ref, roto, incognita, hueco: [], esperado });
    extremos.arriba = incognita ? "incognita" : roto ? "roto" : "cierra";
  }
  for (let i = 1; i < secuencia.length; i++) {
    const a = secuencia[i - 1], b = secuencia[i];
    if (!Number.isFinite(a.saldo_centavos) || !Number.isFinite(b.saldo_centavos)) continue;
    const esperado = deltaEsperado(convencion, a.saldo_centavos, b.saldo_centavos);
    const incognita = !!b.perdida;
    pasos.push({
      izq: a.ref, der: b.ref, incognita,
      roto: !incognita && esperado !== b.monto_centavos,
      hueco: huecosSueltos.filter((p) => entre(p, a.ref, b.ref)),
      esperado,
    });
  }
  const ultima = secuencia[secuencia.length - 1];
  if (Number.isFinite(saldoFinal) && Number.isFinite(ultima?.saldo_centavos)) {
    // El sucesor de la última fila no es un movimiento: es el CIERRE que declara el bloque. Lo
    // que dice este paso es si su saldo llegó adonde el documento afirma. Vale igual si la
    // última es una perdida: lo que se compara es su SALDO, que sí se leyó.
    const roto = saldoFinal !== ultima.saldo_centavos;
    pasos.push({ izq: ultima.ref, der: null, roto, incognita: false, hueco: [], esperado: null });
    extremos.abajo = roto ? "roto" : "cierra";
  }

  // Un paso roto que abarca una fila PERDIDA queda explicado por la ausencia: el salto del
  // saldo se comió un movimiento que no está. No acusa a la fila que sigue — acusar al inocente
  // manda a corregir un número que está bien.
  const huecos = [];
  const rotosReales = [];
  for (const p of pasos) {
    // Un paso INCÓGNITA que además abarca otra perdida SUELTA se reporta como hueco igual. Sin
    // esta rama esa suelta desaparecía del reporte: el paso ya no es `roto` (no hay importe leído
    // que contradiga), así que caía por el `continue` de abajo y nadie la nombraba. Es la clase
    // de silencio que este módulo existe para no producir.
    if (p.hueco.length && (p.roto || p.incognita)) { huecos.push({ entre: [p.izq, p.der], refs: p.hueco }); continue; }
    if (!p.roto) continue;
    rotosReales.push(p);
  }
  const entranteRoto = new Set(rotosReales.map((p) => p.der).filter(Boolean));
  const salienteRoto = new Set(rotosReales.map((p) => p.izq).filter(Boolean));

  // PRIMERO los saldos: una fila con los DOS pasos rotos es un NODO malo, y los dos pasos que
  // toca quedan explicados por ELLA. Recién después se buscan los montos, y se descuenta el
  // paso que ya tiene dueño — si no, el vecino de abajo de un saldo mal leído se llevaría un
  // `monto-sospechoso` que no le corresponde, y el segundo lector volvería confirmando que su
  // monto está bien mientras el mes sigue sin cuadrar.
  const saldoSospechosas = new Set(
    lista.filter((f) => Number.isFinite(f.saldo_centavos) && entranteRoto.has(f.ref) && salienteRoto.has(f.ref)).map((f) => f.ref),
  );
  const acusadas = [];
  for (const f of lista) {
    if (!Number.isFinite(f.saldo_centavos)) continue;
    if (saldoSospechosas.has(f.ref)) { acusadas.push({ ref: f.ref, motivo: "saldo-sospechoso" }); continue; }
    const pasoEntrante = rotosReales.find((p) => p.der === f.ref);
    if (!pasoEntrante) continue;
    if (pasoEntrante.izq && saldoSospechosas.has(pasoEntrante.izq)) continue; // ya tiene dueño
    acusadas.push({ ref: f.ref, motivo: "monto-sospechoso" });
  }

  // ─── LO QUE LA CADENA IMPLICA, y CUÁNDO tiene derecho a implicarlo ────────────────────────
  // La aritmética es la misma con la que se acusó; lo que se agrega es el permiso. Un paso roto
  // dice "estos tres números no son consistentes" — nada más. Para que además diga QUÉ vale el
  // monto hace falta que los DOS saldos que forman el paso estén sostenidos por OTRO paso que sí
  // cierra: el de la izquierda por el que entra a ella, el de la derecha por el que sale de ella.
  // Un saldo sostenido por un único paso, y encima el roto, no sostiene nada: exactamente ahí es
  // donde la cadena propondría basura con cara de autoridad.
  const porRefPaso = { entra: new Map(), sale: new Map() };
  for (const p of pasos) {
    if (p.der) porRefPaso.entra.set(p.der, p);
    if (p.izq) porRefPaso.sale.set(p.izq, p);
  }
  // QUÉ CUENTA COMO SOSTÉN. Un paso sostiene los saldos de sus dos extremos sólo si CIERRA: el
  // importe que se leyó a la derecha coincide con el salto. Un paso INCÓGNITA no tiene importe
  // leído, así que no cierra nada — y decir que sostiene sería tratar una ausencia de
  // contradicción como una confirmación, que es el error de siempre.
  const sostiene = (paso) => !!paso && !paso.roto && !paso.incognita;
  const implicaciones = [];
  for (const acu of acusadas) {
    if (acu.motivo === "saldo-sospechoso") {
      // Lo acusado ES el saldo. El importe que implicaría sale de ese mismo saldo: pedirle el
      // monto a la cifra que está bajo sospecha es circular.
      implicaciones.push({ ref: acu.ref, centavos: null, fundamento: "el-saldo-es-lo-acusado" });
      continue;
    }
    const entra = porRefPaso.entra.get(acu.ref);
    const sale = porRefPaso.sale.get(acu.ref);
    if (!entra) { implicaciones.push({ ref: acu.ref, centavos: null, fundamento: "sin-paso-entrante" }); continue; }
    // El saldo de la IZQUIERDA. `izq === null` es el extremo de arriba: ahí el antecesor no es
    // otra fila sino el `saldo_inicial` que el propio bloque imprime, que es un testigo del
    // documento y no una lectura del renglón de al lado.
    const izqSostenido = entra.izq === null ? true : sostiene(porRefPaso.entra.get(entra.izq));
    // El saldo de la fila ACUSADA. Su otro apoyo es el paso que SALE de ella — que puede ser el
    // extremo de abajo, o sea el `saldo_final` del bloque.
    const derSostenido = sostiene(sale);
    if (!izqSostenido) { implicaciones.push({ ref: acu.ref, centavos: null, fundamento: "saldo-previo-sin-corroborar" }); continue; }
    if (!derSostenido) { implicaciones.push({ ref: acu.ref, centavos: null, fundamento: "saldo-de-la-fila-sin-corroborar" }); continue; }
    const implicado = entra.esperado;
    // Un salto de saldo de CERO no es la lectura de un importe: es la afirmación de que ahí no
    // hubo movimiento. Proponerlo no sería corregir un número, sería neutralizar una fila.
    if (implicado === 0) { implicaciones.push({ ref: acu.ref, centavos: null, fundamento: "implicado-cero" }); continue; }
    // Y si el sentido contradice al que la fila trae, lo que se estaría proponiendo no es "este
    // importe se leyó mal" sino "esta fila está en la OTRA COLUMNA" — otra afirmación, con otra
    // evidencia (la posición del importe, `columnasSantanderDebito`) que esta cadena no mira. Es
    // la misma frontera que `--corregir` traza al rechazar un importe con signo.
    if (Math.sign(implicado) !== Math.sign(f0(lista, acu.ref))) {
      implicaciones.push({ ref: acu.ref, centavos: null, fundamento: "implicado-cambia-de-columna" });
      continue;
    }
    // ─── §DL, recibo 0216 — ¿Y SI EL SALTO ES LA SUMA DE DOS MOVIMIENTOS? ─────────────────
    // La cadena no distingue «el importe de esta fila se leyó mal» de «entre esta fila y la de
    // arriba había un renglón que el extractor ni vio». Si ese renglón está en la MISMA columna,
    // el salto es `leído + ausente`, pasa el guard de columna, cuadra EXACTO por los DOS lados y
    // la fila queda con el importe de dos movimientos. La aritmética no lo puede separar; la
    // PÁGINA sí, porque un renglón ocupa lugar.
    //   · indicio (tinta de movimiento o renglón vacío entre las dos) ⇒ NO se implica nada, en
    //     ninguna dirección: hay evidencia de que falta un renglón.
    //   · geometría CIEGA (extremo, salto de página, sin paso típico, sin geometría) ⇒ se aplica
    //     la condición NECESARIA de la fusión: un renglón ausente de la misma columna siempre
    //     AGRANDA el importe. Si el implicado es mayor que el leído, no se puede descartar y no se
    //     implica; si es menor, una fusión de la misma columna es imposible, y la de la otra
    //     columna ya la niega el árbitro por los dos lados.
    const g = geometria && typeof geometria.juzgarPaso === "function"
      ? geometria.juzgarPaso(entra.izq, entra.der)
      : { veredicto: "ciega", motivo: "sin-geometria" };
    if (g.veredicto === "indicio") {
      implicaciones.push({ ref: acu.ref, centavos: null, fundamento: "posible-renglon-ausente", evidencia: g.evidencia, entre: [entra.izq, entra.der] });
      continue;
    }
    if (g.veredicto !== "limpia" && Math.abs(implicado) > Math.abs(f0(lista, acu.ref))) {
      implicaciones.push({ ref: acu.ref, centavos: null, fundamento: "renglon-ausente-no-descartable", ceguera: g.motivo || "sin-geometria" });
      continue;
    }
    implicaciones.push({ ref: acu.ref, centavos: implicado, fundamento: "corroborado" });
  }

  // ─── §DL-R — LO QUE LA CADENA IMPLICA PARA UNA FILA QUE NO ESTÁ ───────────────────────────
  // La misma aritmética y EXACTAMENTE EL MISMO PERMISO que arriba. Lo único distinto es qué se
  // acusó: allá una fila con un monto que se contradice, acá una fila entera que falta y cuyo
  // saldo sobrevivió. No hay monto leído contra el que contrastar el sentido, así que tampoco
  // hay guard de COLUMNA que aplicar: la columna la decide el signo del salto, que es lo único
  // que el documento dice sobre esa fila. Se declara acá y no se disimula.
  const reconstrucciones = [];
  for (const np of nodosPerdidos) {
    const entra = porRefPaso.entra.get(np.ref);
    const sale = porRefPaso.sale.get(np.ref);
    if (!entra) { reconstrucciones.push({ ref: np.ref, centavos: null, fundamento: "sin-paso-entrante" }); continue; }
    // El paso trae ADEMÁS otra perdida sin saldo: dos desconocidos y una sola ecuación. No se
    // reparte un hueco entre dos filas eligiendo en silencio cuánto le toca a cada una.
    if (entra.hueco.length) { reconstrucciones.push({ ref: np.ref, centavos: null, fundamento: "hueco-con-varias-perdidas" }); continue; }
    const izqSostenido = entra.izq === null ? true : sostiene(porRefPaso.entra.get(entra.izq));
    const derSostenido = sostiene(sale);
    if (!izqSostenido) { reconstrucciones.push({ ref: np.ref, centavos: null, fundamento: "saldo-previo-sin-corroborar" }); continue; }
    if (!derSostenido) { reconstrucciones.push({ ref: np.ref, centavos: null, fundamento: "saldo-de-la-fila-sin-corroborar" }); continue; }
    if (entra.esperado === 0) { reconstrucciones.push({ ref: np.ref, centavos: null, fundamento: "implicado-cero" }); continue; }
    // §DL, recibo 0216 — la misma fusión, del lado de §DL-R: si entre la perdida y la fila de
    // arriba hay OTRO renglón que nadie reportó, el salto es la suma de los dos. Acá sólo veta el
    // INDICIO positivo: una perdida no trae importe leído contra el cual acotar el salto, así que
    // la condición necesaria de arriba no tiene con qué medirse (hueco declarado en el recibo).
    const gr = geometria && typeof geometria.juzgarPaso === "function" ? geometria.juzgarPaso(entra.izq, entra.der) : null;
    if (gr?.veredicto === "indicio") {
      reconstrucciones.push({ ref: np.ref, centavos: null, fundamento: "posible-renglon-ausente", evidencia: gr.evidencia, entre: [entra.izq, entra.der] });
      continue;
    }
    reconstrucciones.push({ ref: np.ref, centavos: entra.esperado, fundamento: "corroborado" });
  }

  return { puede: true, acusadas, mudas, huecos, implicaciones, reconstrucciones, pasos: { n: pasos.length, rotos: pasos.filter((p) => p.roto).length }, extremos };
}

/** El monto que el PRIMER lector leyó en esa fila. Interno de `acusarPorCadena`. */
function f0(lista, ref) {
  const f = lista.find((x) => x.ref === ref);
  return f ? f.monto_centavos : NaN;
}

/** Motivo → qué significa EN PALABRAS. Un motivo sin glosa se imprime solo. */
export const GLOSAS_DE_ACUSACION = {
  "convencion-ausente": "el llamador no dijo qué ecuación afirma el documento",
  "convencion-sin-cadena-de-saldo": "este producto no imprime saldo corrido por movimiento: no hay cadena que auditar",
  "cadena-insuficiente": "hacen falta al menos dos filas con saldo corrido para formar un paso",
  "monto-sospechoso": "el salto del saldo corrido NO es el monto que se leyó en esta fila",
  "saldo-sospechoso": "los dos pasos que tocan esta fila están rotos: lo que no cuadra es SU SALDO, no su monto",
  "sin-saldo-corrido": "la celda de saldo de esta fila no se leyó: la cadena no puede hablar de ella (MUDA, no sospechosa)",
  // Los fundamentos: por qué la cadena puede —o no— decir además CUÁNTO vale la fila que acusó.
  corroborado: "los dos saldos que forman el paso roto están sostenidos cada uno por otro paso que SÍ cierra: la cadena puede decir cuánto vale esta fila",
  "el-saldo-es-lo-acusado": "lo acusado es el SALDO de esta fila, y el importe saldría de ese mismo saldo: pedírselo sería circular",
  "saldo-previo-sin-corroborar": "el saldo del renglón anterior no está sostenido por ningún paso que cierre: no se puede restar desde él",
  "saldo-de-la-fila-sin-corroborar": "el saldo de esta fila no está sostenido por ningún paso que cierre (es la última y el bloque no cerró el extremo de abajo, o el paso que sale de ella está roto, o el de abajo es otra fila PERDIDA y por lo tanto una incógnita que no confirma nada)",
  "implicado-cero": "el saldo no se movió en este paso: eso no es un importe mal leído, es la afirmación de que no hubo movimiento",
  "implicado-cambia-de-columna": "el salto del saldo va en el sentido CONTRARIO al que trae la fila: eso no es 'el importe se leyó mal', es 'esta fila está en la otra columna', y esa evidencia es otra",
  "sin-paso-entrante": "no hay paso que entre a esta fila: no hay de dónde derivar su importe",
  // §DL-R — los fundamentos propios de una fila PERDIDA. Los otros cuatro los comparte con las
  // implicaciones a propósito: es el mismo permiso, aplicado a otra clase de acusado.
  "hueco-con-varias-perdidas": "el paso abarca otra fila perdida además de ésta: dos desconocidos y una sola ecuación. La cadena no reparte un hueco entre dos filas",
  // §DL, recibo 0216 — la fusión de dos movimientos en una fila.
  "posible-renglon-ausente": "la PÁGINA tiene lugar para OTRO renglón entre esta fila y la de arriba, y el lector no lo capturó: el salto del saldo puede ser la SUMA de dos movimientos, y la cadena no puede separarlos. Se corrige contra el papel (sh ops/dev/corregir.sh manual, causa fila-ausente)",
  "renglon-ausente-no-descartable": "el importe que implica la cadena es MAYOR que el leído y en la misma columna —podría ser la suma de dos movimientos— y la geometría de la página no puede descartar un renglón ausente acá. Se corrige contra el papel (sh ops/dev/corregir.sh manual)",
};

/**
 * §DL, recibo 0216 — las implicaciones y reconstrucciones que la PÁGINA vetó por un renglón
 * ausente. Es lo que el CLI consulta para rechazar el mes con su motivo: una sola definición de
 * «hay indicio», para que el reporte y el rechazo no puedan decir dos cosas.
 */
export function indiciosDeRenglonAusente(acusacion) {
  return [...(acusacion?.implicaciones || []), ...(acusacion?.reconstrucciones || [])]
    .filter((x) => x.fundamento === "posible-renglon-ausente");
}

export function glosaDeAcusacion(motivo) {
  return GLOSAS_DE_ACUSACION[motivo] || null;
}

/**
 * Las líneas del reporte de acusación. PURA: devuelve texto, no imprime. LEAK-SAFE por
 * construcción — sólo referencias, motivos y conteos.
 */
export function lineasDeAcusacion(a, { programa = "  cadena de saldo corrido" } = {}) {
  if (!a.puede) {
    const g = glosaDeAcusacion(a.motivo);
    return [`${programa}: NO SE PUDO MIRAR [${a.motivo}]${g ? ` — ${g}` : ""}`];
  }
  const out = [`${programa}: ${a.pasos.rotos}/${a.pasos.n} paso(s) roto(s) · extremos arriba=${a.extremos.arriba} abajo=${a.extremos.abajo}`];
  for (const x of a.acusadas) out.push(`    ACUSADA ${x.ref} [${x.motivo}] — ${glosaDeAcusacion(x.motivo)}`);
  for (const h of a.huecos) out.push(`    HUECO entre ${h.entre[0]} y ${h.entre[1]}: ${h.refs.length} fila(s) PERDIDA(s) — la ausencia explica el paso, no un monto mal leído`);
  for (const m of a.mudas) out.push(`    MUDA ${m.ref} [${m.motivo}] — no acusada: HUECO de la columna de saldo, no error de monto`);
  for (const x of indiciosDeRenglonAusente(a)) {
    out.push(`    RENGLÓN AUSENTE entre ${x.entre[0]} y ${x.entre[1]} [${x.evidencia}] — la página tiene lugar para un movimiento que el lector no capturó: el salto de ${x.ref} puede ser la suma de dos`);
  }
  for (const r of a.reconstrucciones || []) {
    out.push(r.fundamento === "corroborado"
      ? `    PERDIDA ${r.ref} — conservó su SALDO CORRIDO: es un nodo de la cadena, y el paso que entra a ella tiene un solo desconocido`
      : `    PERDIDA ${r.ref} [${r.fundamento}] — ${glosaDeAcusacion(r.fundamento) || "la cadena no puede decir cuánto valía"}`);
  }
  if (!a.acusadas.length && !a.huecos.length && !(a.reconstrucciones || []).length) out.push("    (la cadena cierra: el descuadre NO viene de una fila del detalle mal leída)");
  return out;
}
