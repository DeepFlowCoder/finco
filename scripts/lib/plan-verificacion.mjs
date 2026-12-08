// plan-verificacion — el PLAN para cerrar los huecos del verificador. Puro.
//
// POR QUÉ EXISTE. El plan que había entregaba comandos de 125 a 188 caracteres (medido el
// 2026-09-05 contra un ledger sintético). La terminal del capitán mide ~56 columnas: al
// pegarlos, zsh recibe un salto de línea DE VERDAD y corre DOS comandos — el primero
// truncado y el segundo basura. Un plan que no se puede pegar no es un plan; por eso los
// 16 huecos llevaban meses abiertos. Acá cada hueco sale como UNA línea corta
// (`LIMITE_COLUMNAS`), y la línea larga la arma `ops/verificar.sh` por él.
//
// Y LA GRAVE: aquel plan proponía `--fuente estado-de-cuenta` para TODOS los huecos,
// incluido el monto de un gasto fijo y el deadline de un evento — cosas que ningún estado
// de cuenta puede confirmar. El sistema que existe para distinguir VERIFICADO de SÓLO
// DECLARADO estaba invitando a sellar una declaración como si un documento la respaldara.
// `FUENTES_POR_CAMPO` dice qué documento puede confirmar cada campo, y donde hay más de
// uno el plan NO elige: obliga a elegir.
//
// LEAK-SAFE: etiquetas, nombres de campo y fuentes. Ni un valor pasa por acá. `presente` es
// un BOOLEANO ("¿el modelo ya tiene este número?"), que es lo que hace falta para partir el
// plan honestamente sin que el número tenga que viajar.

import { CAMPOS, ENTIDADES_VERIFICABLES, estadoDeCampo } from "./verificacion.mjs";
import { senalablesPorEntidad } from "./campos-senalables.mjs";

/**
 * El ancho útil de la terminal del capitán es ~56 columnas. 40 deja margen para el prompt
 * y para que la línea siga entera aunque el prompt crezca. Es un TECHO sobre lo que el
 * plan emite: `lineasQueExceden` lo hace verificable, y el CLI se niega a imprimir una
 * línea que lo pase (una línea impegable es peor que ninguna: se pega igual y se parte).
 */
export const LIMITE_COLUMNAS = 40;

/**
 * El prefijo de toda línea corta. Está acá y no interpolado en cada sitio para que el
 * sabotaje del guard sea UN token: alargá esta cadena y los tests de longitud caen.
 */
export const INVOCACION = "sh ops/verificar.sh";

/**
 * entidad → subcomando REAL de `onboarding-mantenimiento`.
 *
 * No es `set-${entidad}`: la entidad se llama `gasto_fijo` (guion BAJO, como la tabla) y su
 * subcomando es `set-gasto-fijo` (guion MEDIO). El plan anterior interpolaba la entidad y
 * emitía `set-gasto_fijo`, que no existe ⇒ exit 2 "subcomando no reconocido". Ese hueco no
 * se podía cerrar desde el plan ni sustituyendo bien todos los valores.
 */
export const SUBCOMANDO = {
  tarjeta: "set-tarjeta",
  prestamo: "set-prestamo",
  cuenta: "set-cuenta",
  gasto_fijo: "set-gasto-fijo",
  evento: "set-evento",
  ingreso: "set-ingreso",
  prestacion: "set-prestacion",
  seguro: "set-seguro",
};

/**
 * Los campos que se cierran SEÑALANDO el dato en un PDF (`scripts/señalar.mjs`), sin
 * teclear un número.
 *
 * SE DERIVA, ya no se escribe. Acá vivía una lista a mano con el comentario «es exactamente
 * la lista `CAMPOS` de ese CLI — si allá se agrega uno, acá también»: una regla que depende
 * de que alguien se acuerde, sobre dos archivos que nada obligaba a mirar juntos. El día que
 * se agrega un campo al lector y no acá, el plan manda a TECLEAR un dato que el documento
 * podía dar solo — y un valor tecleado nace, como mucho, como lo que el capitán recuerda
 * haber leído. Ahora la lista es una consecuencia de `LECTURA_POR_CAMPO`.
 *
 * Sigue declarada por ENTIDAD a propósito: `tarjeta.saldo` (que se teclea) y `cuenta.saldo`
 * (que se señala) son campos distintos con el mismo nombre, y una lista de nombres sueltos
 * los confundiría.
 *
 * Señalar es MEJOR que teclear y no por comodidad: el valor sale del documento, así que la
 * marca que nace es `estado-de-cuenta` con derecho.
 */
export const CAMPOS_SENALABLES = senalablesPorEntidad();

/**
 * Campos que NO SE PUEDEN ESCRIBIR SOLOS: llevan un ACOMPAÑANTE obligatorio.
 *
 * `tarjeta.cat` es el primero (SPEC-finanzas§CAT). Un CAT sin su supuesto lo rechaza
 * `erroresDeCat`, así que un plan que emitiera la línea de siempre —un número y nada más—
 * ofrecería una cura que SIEMPRE falla. Un checklist que manda a correr algo que se rechaza
 * se deja de leer: es peor que no ofrecer nada.
 *
 * La declaración vive ACÁ y no dentro de `ops/verificar.sh` a propósito: el guion tiene que
 * seguir siendo genérico. Un `if [ "$CAMPO" = cat ]` en el shell sería la regla escrita por
 * segunda vez, en el idioma que menos se testea, y el día que otro campo necesite compañía
 * nadie se acordaría de que ese `if` existe. El guion pregunta lo que el plan le DICE que
 * pregunte.
 *
 * `pregunta` es lo que se le muestra al capitán; `bandera` es cómo se teclea (el campo NO es
 * la bandera: `cat_supuesto` se escribe `--cat-supuesto`).
 */
export const ACOMPANANTE_DE_CAMPO = {
  tarjeta: {
    cat: {
      campo: "cat_supuesto",
      bandera: "cat-supuesto",
      pregunta: "letra chica del CAT (¿sin IVA? ¿a qué fecha? ¿con qué saldo supuesto?)",
    },
  },
};

/** El acompañante obligatorio de un campo, o null. */
export function acompananteDeCampo(entidad, campo) {
  return ACOMPANANTE_DE_CAMPO[entidad]?.[campo] ?? null;
}

/**
 * Qué fuentes PUEDEN confirmar cada campo. Una sola ⇒ el plan la sugiere; varias ⇒ el plan
 * NO elige y `ops/verificar.sh` pregunta. El orden es el de autoridad, no el de comodidad.
 *
 * La regla que gobierna la tabla: se lista una fuente sólo si ese documento REALMENTE trae
 * ese dato.
 *  - `tarjeta.*` — las cinco están impresas en el estado de cuenta de la tarjeta.
 *  - `prestamo.monto` — es el saldo RESTANTE (ver CAMPOS): un contrato no lo sabe, lo saben
 *    el estado del préstamo y el portal.
 *  - `prestamo.tasa|plazo` — los fija el contrato; el estado y el portal los reimprimen.
 *  - `cuenta.saldo` — cuánto HAY: estado o portal. Ningún contrato dice cuánto hay hoy.
 *  - `gasto_fijo.monto` — la renta o el terreno NO salen de ningún estado de cuenta: sale
 *    del contrato, o es una declaración (que se registra y NO verifica).
 *  - `evento.deadline` — ningún documento bancario verifica una fecha pactada.
 */
export const FUENTES_POR_CAMPO = {
  tarjeta: {
    // `declarado` al final (D1 del capitán, 2026-12-01; recibo 0423): «lo que debes hoy» se dice sin
    // esperar el próximo estado (tras consolidar deudas, por ejemplo). Cuenta desde ya, jamás da ✓, y
    // el estado del corte que la cubre la valida o abre la diferencia (`resolverDato`).
    saldo: ["estado-de-cuenta", "portal", "declarado"],
    // `declarado` al final por la misma razón que el préstamo (§asesor-A8.5): la línea que el
    // capitán dice en la entrevista se REGISTRA, y el estado de cuenta la sigue verificando.
    limite: ["estado-de-cuenta", "portal", "declarado"],
    tasa: ["estado-de-cuenta", "portal"],
    corte: ["estado-de-cuenta", "portal"],
    pago: ["estado-de-cuenta", "portal"],
    // SPEC-finanzas§CAT — el CAT lo PUBLICA el emisor, así que sus fuentes son las suyas: el
    // estado y el contrato lo imprimen. `declarado` no está, y no por olvido: el CAT es
    // exactamente la clase de cifra que nadie recuerda bien, y registrarlo de memoria
    // produce un porcentaje plausible que después se compara contra otro banco.
    cat: ["estado-de-cuenta", "contrato", "portal"],
    // El mínimo es el de ese corte, leído del estado o de la app/portal (0408).
    // Ningún contrato sabe el de este mes; de memoria se confunde con el anterior.
    pago_minimo: ["estado-de-cuenta", "portal"],
  },
  // `declarado` al FINAL (SPEC-finanzas§asesor-A8.5, PR 2): la respuesta de la entrevista es
  // palabra del capitán y se aplica con `--fuente declarado`. Registra y NO verifica: medido en
  // los jueces (`estadoDeEntidad` ⇒ `solo-declarado`, `normalizarCompromisos` ⇒
  // `derivado-de-declarado`), ninguno la cuenta como verificada. El plazo además gana su ANCLA
  // (la fecha de la marca), sin la cual el contador sale `sin-ancla`.
  prestamo: {
    monto: ["estado-de-cuenta", "portal", "declarado"],
    tasa: ["contrato", "estado-de-cuenta", "portal", "declarado"],
    plazo: ["contrato", "estado-de-cuenta", "portal", "declarado"],
    // SPEC-finanzas§documentos-6 — la mensualidad del contrato sale del CONTRATO y de nadie más:
    // su único uso es cruzarse contra la derivada, y un cruce contra un recuerdo no prueba nada.
    pago_mensual: ["contrato"],
  },
  cuenta: {
    saldo: ["estado-de-cuenta", "portal"],
  },
  gasto_fijo: {
    monto: ["contrato", "declarado"],
  },
  evento: {
    deadline: ["contrato", "declarado"],
  },
  // SPEC-PL§E3 — el lado del INGRESO. Su papel es el de NÓMINA, no el del banco:
  // proponerle un "estado de cuenta" a un sueldo es proponerle un papel que no existe, y un
  // plan que sugiere lo imposible se contesta con cualquier cosa. Un depósito en el estado
  // del banco tampoco confirma un BRUTO, ni un porcentaje, ni una cuenta de días: sólo dice
  // que entró dinero. Por eso `estado-de-cuenta` y `portal` (que acá siempre significó el del
  // banco) quedan FUERA de las dos entidades nuevas, enteras.
  //
  // `declarado` está a propósito en casi todas: SPEC-PL§N1 declara que el form de nómina se
  // transcribe con `--fuente declarado` (es la palabra de una persona, no un documento). Es la
  // vía honesta para el ingreso de la pareja ANTES de tener su primer recibo — se registra y
  // no verifica, que es exactamente lo que corresponde.
  ingreso: {
    // "el bruto de la carta/recibo" (CAMPOS.ingreso.bruto): los dos papeles lo imprimen.
    bruto: ["recibo-nomina", "carta-oferta", "declarado"],
    // "el neto OBSERVADO del recibo": una carta de oferta promete un bruto, no observa un
    // neto. La única fuente documental es el recibo — SPEC-PL§N2 usa justo esa (`--neto
    // <observado> --fuente recibo-nomina`).
    neto: ["recibo-nomina", "declarado"],
    // El recibo de nómina imprime el PERÍODO que cubre y las fechas; la carta de oferta pacta
    // la periodicidad. Ningún papel del banco confirma ninguna de las dos, igual que el resto.
    periodicidad_pago: ["recibo-nomina", "carta-oferta", "contrato", "declarado"],
    dia_pago: ["recibo-nomina", "carta-oferta", "declarado"],
    dia_pago_2: ["recibo-nomina", "carta-oferta", "declarado"],
    inicio: ["carta-oferta", "contrato", "recibo-nomina", "declarado"],
    // Días de aguinaldo, días de vacaciones y prima son TÉRMINOS pactados, así que el contrato
    // y la carta van PRIMERO: el orden es el de autoridad. El recibo sigue en la lista porque
    // muchos los imprimen, y sacarlo obligaría a elegir una fuente peor cuando el papel que el
    // capitán tiene en la mano es justamente ése. Quitar de más también miente.
    aguinaldo_dias: ["contrato", "carta-oferta", "recibo-nomina", "declarado"],
    dias_vacaciones: ["contrato", "carta-oferta", "recibo-nomina", "declarado"],
    prima_vacacional_pct: ["contrato", "carta-oferta", "recibo-nomina", "declarado"],
  },
  prestacion: {
    monto: ["recibo-nomina", "contrato", "carta-oferta", "declarado"],
    pct_propia: ["recibo-nomina", "contrato", "declarado"],
    // El aporte PATRONAL lo fija el plan (contrato/carta); el recibo lo reimprime cuando lo
    // desglosa. Mismo criterio de orden que arriba.
    pct_patronal: ["contrato", "carta-oferta", "recibo-nomina", "declarado"],
  },
  seguro: {
    prima: ["poliza", "declarado"],
    periodicidad_pago: ["poliza", "declarado"],
    vigencia_hasta: ["poliza", "declarado"],
    suma_asegurada: ["poliza"],
    deducible: ["poliza"],
    coaseguro: ["poliza"],
  },
};

/** Las fuentes posibles de un campo, o `null` si el par no existe. Fail-closed: sin entrada
 *  no se inventa una sugerencia — un default acá sería justo el sello que miente. */
export function fuentesDeCampo(entidad, campo) {
  const f = FUENTES_POR_CAMPO[entidad]?.[campo];
  return Array.isArray(f) && f.length ? f : null;
}

/** ¿Este campo se cierra apuntando a un documento (`señalar`) en vez de tecleando? */
export function esSenalable(entidad, campo) {
  return (CAMPOS_SENALABLES[entidad] || []).includes(campo);
}

/**
 * Por dónde se cierra un hueco. Son TRES caminos, no dos, y la diferencia entre los dos
 * últimos no es de comodidad: es qué se escribe.
 *
 *   señalar    — el valor está en un PDF; sale del documento y la marca nace con derecho.
 *   atestiguar — el valor YA está en el modelo y es correcto: falta declarar de DÓNDE salió.
 *                Se escribe SÓLO la marca. El valor no se toca.
 *   teclear    — el modelo no tiene el valor todavía: hay que escribirlo.
 *
 * `atestiguar` faltaba, y su ausencia costaba caro en las dos direcciones. Hacia afuera, la
 * etiqueta "hay que teclear" describía mal el trabajo que quedaba y hacía parecer la lista más
 * cara de lo que era. Hacia adentro, la ÚNICA forma de sellar la procedencia de un número
 * correcto era volver a escribirlo — un dedazo mientras se hace el gesto de darle más
 * confianza, que es la peor forma de un fallo: el acto de verificar corrompiendo lo verificado.
 *
 * `presente` lo trae el slot (`estadoDeEntidad` → `motivoSinValor`), MEDIDO contra el ledger.
 * No se declara acá ni se supone: un campo que se atestigua sin tener valor sella un vacío.
 */
export function viaDeSlot(slot) {
  if (esSenalable(slot.entidad, slot.campo)) return "señalar";
  return slot.presente ? "atestiguar" : "teclear";
}

/**
 * TODOS los slots verificables del modelo, numerados de forma ESTABLE.
 *
 * El número no indexa la lista de huecos, indexa la lista COMPLETA de campos: si indexara
 * los huecos, cerrar el #1 renumeraría los quince restantes y la línea que el capitán tenía
 * pegada en su terminal escribiría en el campo equivocado. Acá cerrar un hueco lo saca de
 * la lista impresa y NO mueve a los demás.
 *
 * Orden: entidad (según ENTIDADES_VERIFICABLES) → etiqueta → campo (según CAMPOS). No el
 * orden de filas del ledger, que cambia con una re-proyección.
 *
 * @param estados salidas de `estadoDeEntidad` concatenadas (las cinco entidades).
 */
export function slotsVerificables(estados = []) {
  const orden = new Map(ENTIDADES_VERIFICABLES.map((e, i) => [e, i]));
  const filas = [...estados].sort((a, b) => {
    const d = (orden.get(a.entidad) ?? 99) - (orden.get(b.entidad) ?? 99);
    return d !== 0 ? d : String(a.etiqueta).localeCompare(String(b.etiqueta));
  });
  const slots = [];
  for (const e of filas) {
    const campos = Object.keys(CAMPOS[e.entidad] || {});
    for (const nombre of campos) {
      const c = e.campos.find((x) => x.campo === nombre);
      if (!c) continue;
      slots.push({
        n: slots.length + 1,
        entidad: e.entidad,
        etiqueta: e.etiqueta,
        campo: nombre,
        hueco: !c.verificado,
        // MEDIDO, no supuesto: ¿el modelo ya tiene este número? Es lo que decide si el hueco
        // se cierra atestiguando (sólo la procedencia) o tecleando (el valor todavía falta).
        presente: c.presente === true,
        sin_valor: c.sin_valor ?? null,
        // La cascada vive UNA vez (`estadoDeCampo`, verificacion.mjs). Acá el campo se llama
        // `motivo` y es null cuando está verificado: un slot verificado no es un hueco, así que
        // no tiene motivo por el que cerrarse.
        motivo: c.verificado ? null : estadoDeCampo(c),
        // El ESTADO sin el `null`: los cuatro valores, siempre presente. Es lo que una pantalla
        // necesita para pintar (no puede dibujar un `null`), y lo que deja que `verificado` sea
        // un estado más en vez de la ausencia de los otros tres.
        estado: estadoDeCampo(c),
      });
    }
  }
  return slots;
}

/** El slot número `n`, o `null`. Es la resolución que usa `ops/verificar.sh`. */
export function slotPorNumero(estados, n) {
  const i = Number(n);
  if (!Number.isInteger(i) || i < 1) return null;
  return slotsVerificables(estados)[i - 1] ?? null;
}

/**
 * La línea corta que cierra un slot. SÓLO el camino de teclear lleva `<valor>`.
 *
 * Señalar no lo lleva porque el valor está en el PDF; atestiguar tampoco, y ahí está el punto
 * entero: el valor ya está guardado y el comando NO debe invitar a volver a escribirlo. Un
 * `<valor>` de más en esa línea es la trampa de retecleo puesta por la propia herramienta.
 *
 * El placeholder es `<valor>` y NO el nombre del campo, aunque nombrarlo se leería mejor: con
 * `prima_vacacional_pct` (20 caracteres) la línea se iba a 46 columnas y dejaba de entrar en la
 * terminal — el defecto entero que este módulo existe para evitar. El campo ya está impreso en
 * el renglón de arriba, así que nombrarlo dos veces costaba la única propiedad que importa.
 */
export function comandoDeSlot(slot) {
  return viaDeSlot(slot) === "teclear"
    ? `${INVOCACION} ${slot.n} <valor>`
    : `${INVOCACION} ${slot.n}`;
}

/**
 * El plan partido en las TRES mitades que el capitán necesita distinguir: lo que cierra
 * apuntando a un documento (y queda verificado POR el documento), lo que ya tiene su número y
 * sólo espera que se declare de dónde salió, y lo que todavía hay que escribir.
 *
 * Eran dos, y la partición mentía sobre el trabajo que quedaba. El 2026-09-06 los ocho huecos
 * de la mitad "teclear" ya tenían su valor: la etiqueta describía mal lo que faltaba y hacía
 * parecer la lista más cara de lo que era. La partición NO se declara: se MIDE con `presente`,
 * que sale del ledger campo por campo. Un conteo declarado a mano volvería a envejecer igual.
 */
export function planDeHuecos(estados = []) {
  const slots = slotsVerificables(estados);
  const item = (s) => {
    const fuentes = fuentesDeCampo(s.entidad, s.campo);
    return {
      ...s,
      via: viaDeSlot(s),
      fuentes,                                  // null ⇒ par sin tabla: no se sugiere nada
      elegir: !fuentes || fuentes.length !== 1, // más de una (o ninguna) ⇒ elige el capitán
      subcomando: SUBCOMANDO[s.entidad] ?? null,
      comando: comandoDeSlot(s),
    };
  };
  const huecos = slots.filter((s) => s.hueco).map(item);
  return {
    total_slots: slots.length,
    senalables: huecos.filter((h) => h.via === "señalar"),
    atestiguables: huecos.filter((h) => h.via === "atestiguar"),
    tecleables: huecos.filter((h) => h.via === "teclear"),
    huecos,
  };
}

/** Las líneas PEGABLES del plan — sobre estas manda `LIMITE_COLUMNAS`. */
export function comandosDePlan(plan) {
  return plan.huecos.map((h) => h.comando);
}

/**
 * El guard. Devuelve las líneas que NO entran en la terminal, con su largo. Vacío = el plan
 * se puede pegar. Lo usan el test (con su sabotaje) y el CLI, que se niega a imprimir un
 * plan impegable en vez de entregar algo que se parte al pegarse.
 */
export function lineasQueExceden(lineas = [], limite = LIMITE_COLUMNAS) {
  return lineas.filter((l) => String(l).length > limite).map((l) => ({ linea: l, largo: String(l).length }));
}

const etq = (s, n = 16) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

/** El renglón de una fuente. Compartido por las dos secciones que la piden. */
const lineaFuente = (h) =>
  `       fuente: ${h.fuentes ? (h.elegir ? `eliges (${h.fuentes.join("|")})` : h.fuentes[0]) : "SIN TABLA — no se sugiere"}`;

/**
 * LA IDENTIDAD DE UN HUECO, EN UNA CADENA — `entidad|etiqueta|campo`, las TRES partes.
 *
 * Vive ACÁ porque acá nacen los slots (`slotsVerificables`) y porque es el módulo más BAJO que
 * todos los consumidores ya importan: el productor de un mapa indexado por la identidad y el que
 * lo consulta TIENEN que escribir la misma llave, y dos plantillas idénticas se separan el día que
 * una gana un cuarto componente. Lo piden `marcasDeHuecos`/`contadoresDeHuecos` y
 * `rastrosDeHuecos` (`huecos-estado.mjs`), el renglón del plan y las dos pantallas.
 *
 * NO ES EL `n`, y eso es la decisión de siempre: el número es un ORDINAL del plan de HOY y lo que
 * se indexa son hechos de la FILA (recibos 0182/0183).
 *
 * HUECO DECLARADO Y CONTADO: esta plantilla sigue escrita a mano en otros sitios que indexan por
 * la identidad o por su prefijo de dos partes (`verificar-receptor.mjs`, `huecos-app.mjs`,
 * `huecos-estado.mjs` en su cruce slot↔campo). Consolidarlas es un acto aparte con su propia
 * medición; lo que acá queda con UNA definición es el par productor/consumidor de los rastros.
 */
export const claveDeHueco = ({ entidad, etiqueta, campo } = {}) => `${entidad}|${etiqueta}|${campo}`;

/**
 * EL RENGLÓN DE UN HUECO — y DE QUÉ ES (recibo 0195, el gemelo de 0180/0181 en la TERCERA
 * superficie del mismo plan).
 *
 * La identidad de un hueco tiene TRES partes (`entidad|etiqueta|campo`): es la llave con la que
 * `plan-item` lo resuelve y la que `ops/verificar.sh` imprime en su primer renglón. Esta lista
 * dibujaba DOS y callaba la ENTIDAD. MEDIDO el 2026-09-21 sobre un modelo con una `tarjeta` y una
 * `cuenta` llamadas las dos `Santander` y un `prestamo` y un `gasto_fijo` llamados los dos
 * `Coche`: de los ONCE renglones, quitando el `n` —que es un ORDINAL del plan, no un nombre—
 * quedaban **DOS PARES** con la cara IDÉNTICA byte a byte, y la palabra de una entidad aparecía
 * **0 veces** en los once.
 *
 * Y ACÁ ES DONDE SE ELIGE, que es lo que lo hace distinto de una omisión cosmética: el `n` que el
 * capitán pega lo decide MIRANDO esta lista. `ops/verificar.sh` sí dice `hueco N: <entidad> /
 * <etiqueta>` y sigue diciéndolo — pero eso confirma lo que él cree que pidió, y la sección B
 * ATESTIGUA: escribe SÓLO la marca sobre el valor guardado. Una marca de `verificado` en el campo
 * de al lado, con la fuente que él eligió y sin un solo error.
 *
 * LA ENTIDAD VA EN SU PROPIO RENGLÓN, ROTULADA, y el motivo es la ANCHURA: su terminal mide ~56
 * columnas y el renglón de arriba ya gasta 56 en el peor caso (`nunca-verificado` + un campo
 * largo). Pegarle ` · gasto_fijo` lo parte, y un renglón partido es la forma de no decir nada.
 * Misma decisión (y misma sangría corta) que `rastroDeContador` y `rastroDeFaltantes` en la otra
 * mitad de esta página, y el mismo rótulo-afuera que `lineaFuente`.
 *
 * LA PALABRA ES LA DE LA TERMINAL, SIN MAQUILLAR: `gasto_fijo`, no «gasto fijo». Es la misma que
 * imprime `verificar listar` en su columna de entidad, la misma que se teclea en `--entidad`, la
 * misma que emite `plan-item` y la misma con la que el acuse nombra lo escrito.
 *
 * Y EL RENGLÓN SE ESCRIBE UNA VEZ: estaba copiado en las TRES secciones de `lineasPlan`, así que
 * la cura tenía que aplicarse tres veces o quedar a medias en la que se olvidara (la lección del
 * recibo 0188, aplicada por adelantado). Lo cobró el recibo 0196 de inmediato: sus dos renglones
 * nuevos entraron UNA vez.
 *
 * ⚠ Y TAMPOCO DECÍA DE CUÁNDO ERA LA MARCA QUE SU `[motivo]` AFIRMA (recibo 0196). `vencido` y
 * `solo-declarado` AFIRMAN que existe una marca; el bloque lo afirmaba y se callaba su fuente, su
 * fecha y —para `prestamo.plazo`, el único campo cuyo valor DECRECE SOLO— su cuenta regresiva.
 * MEDIDO con DOS `tarjeta.saldo` vencidos de 51 y 629 días y DOS `prestamo.plazo` `~ sólo declarado`
 * de 12 y 64 meses (uno AGOTADO): **0 de 4** bloques decían la fecha de su marca, `cuenta regresiva`
 * salía **0 veces** en los 3 244 bytes del plan, y quitando el ordinal y la etiqueta quedaban
 * **2 caras de 4** — dos PARES byte a byte, los cuatro ofreciendo el MISMO comando.
 *
 * LAS DOS FRASES LAS ESCRIBE `rastrosDeHuecos` (`huecos-estado.mjs`) con `rastroDeMarca` y
 * `rastroDeContador`, las MISMAS de las dos pantallas y de `listar`: acá no se redacta nada, y el
 * segundo argumento es ADITIVO (sin rastros el plan es el de siempre, byte a byte). Este módulo NO
 * puede importarlas —`huecos-estado.mjs` importa a éste— así que llegan YA redactadas, indexadas por
 * `claveDeHueco`, que es la llave que el productor y el consumidor comparten.
 */
const renglonesDeHueco = (h, rastros = {}) => {
  const r = rastros?.[claveDeHueco(h)] ?? {};
  return [
    `  ${String(h.n).padStart(3)}  ${etq(h.etiqueta)} · ${h.campo}  [${h.motivo}]`,
    `       entidad: ${h.entidad}`,
    // DE CUÁNDO ES LA MARCA QUE EL MOTIVO AFIRMA, y de qué CLASE es el campo. Las dos frases las
    // escriben `rastroDeMarca` y `rastroDeContador`, las MISMAS de las dos pantallas y de
    // `listar`; acá no se redacta nada. Van en su propio renglón por la misma anchura que la
    // entidad, y la de la marca va ROTULADA porque la palabra `fuente:` ya está tomada en este
    // bloque por `lineaFuente`, que habla de con qué se VA A ESCRIBIR (la colisión del 0183).
    ...(r.marca ? [`       marca actual — ${r.marca}`] : []),
    // El del contador NO se rotula: `rastroDeContador` ya abre con su propio rótulo. Y va PEGADO
    // al de la marca, en ese orden, porque `no caduca` es lo último que dice la línea de arriba
    // y es cierto de la MARCA y lo contrario de lo que el repo declara del CAMPO (recibo 0186).
    ...(r.contador ? [`       ${r.contador}`] : []),
    // QUÉ HAY GUARDADO, cuando lo que hay no sirve. La sección C AFIRMA «el modelo todavía no lo
    // tiene», y eso es FALSO de un `limite` en cero: hay un número, y es el que hace que
    // `verificar marcar` rechace `[limite-en-cero]` después de teclearlo (recibo 0199). La frase
    // la escribe `rastroDeSinValor`, la MISMA de `listar` y de las dos pantallas; tampoco se
    // rotula acá, porque ya abre con su propio rótulo.
    ...(r.sin_valor ? [`       ${r.sin_valor}`] : []),
    // PARA QUÉ SIRVE EL CAMPO QUE ESTE BLOQUE ESTÁ PIDIENDO (recibo 0203). La frase la escribe
    // `sostenDeCampo` sobre `CAMPOS` —la MISMA que dibujan las dos pantallas en cada renglón y la
    // que el contrato del paso 1 publica en su clave `porque`—, y acá no se redacta nada.
    //
    // ACÁ ES DONDE SE ELIGE, el argumento del 0195: el `n` que el capitán pega lo decide MIRANDO
    // esta lista, y la sección B ATESTIGUA. `verificar listar` imprime el catálogo de `CAMPOS`
    // ENTERO al final… y `--plan` sale antes de llegar a él, así que la lista que el propio
    // `listar` señala como la ACCIONABLE era la única que no decía por qué importa ningún campo.
    //
    // VA AL FINAL Y SIN RÓTULO, las dos cosas medidas: al final porque es el MISMO orden que las
    // dos pantallas (marca → contador → lo que hay guardado → para qué sirve) y porque las dos
    // líneas que deciden la ESCRITURA —`fuente:` y el comando— quedan después; sin rótulo porque
    // la frase ya abre nombrando el campo («el interés — sostiene…») y ninguna de las palabras
    // que este bloque ya usa (`entidad:`, `marca actual`, `cuenta regresiva`, `lo que hay
    // guardado`, `fuente:`) colisiona con ella — un cuarto literal sin un hecho que lo pida es
    // justo lo que el recibo 0202 se negó a escribir.
    ...(r.porque ? [`       ${r.porque}`] : []),
    // Y CUÁNTO CUESTA CERRARLO: hay campos que NO SE PUEDEN ESCRIBIR SOLOS (SPEC-finanzas§CAT).
    // La frase la escribe `rastroDeAcompanante` sobre `ACOMPANANTE_DE_CAMPO` —la MISMA tabla que
    // consultan `ops/verificar.sh`, `señalar.mjs`, `planDeCierre` y las dos pantallas—, y acá no
    // se redacta nada ni hay un `if` sobre el nombre `cat`.
    //
    // VA ÚLTIMA DE LAS FACTUALES y JUSTO ANTES de las dos que deciden la ESCRITURA (`fuente:` y
    // el comando), que es exactamente donde «Los Huecos» pone su `avisoComp`: entre la cabecera
    // del hueco y el formulario. Anunciarlo acá es lo que evita el camino que arranca y muere al
    // final — `señalar.mjs` pide el supuesto DESPUÉS del OCR y de elegir el candidato.
    ...(r.acompanante ? [`       ${r.acompanante}`] : []),
  ];
};

/** Las líneas de texto del plan, listas para imprimir. Display, no ejecución. */
export function lineasPlan(plan, { rastros = {}, documentosSinLeer = [] } = {}) {
  const L = [];
  const n = plan.senalables.length + plan.atestiguables.length + plan.tecleables.length;
  // El encabezado dice el trabajo MEDIDO, no el supuesto. "N hay que teclear" era la línea
  // que hacía parecer la lista cara: ocho de esos ocho ya tenían su número.
  L.push(`plan: ${n} hueco(s) — ${plan.senalables.length} señalando un`);
  L.push(`      documento, ${plan.atestiguables.length} sólo declarando de dónde`);
  L.push(`      salió el valor, ${plan.tecleables.length} tecleando el valor.`);

  L.push("");
  L.push("A · SEÑALANDO EL DATO EN TU PDF (queda verificado");
  L.push("    por el documento, no por tu memoria)");
  if (plan.senalables.length === 0) L.push("    (ninguno)");
  for (const h of plan.senalables) {
    L.push(...renglonesDeHueco(h, rastros));
    L.push(`       ${h.comando}`);
  }

  L.push("");
  L.push("B · ATESTIGUANDO EL VALOR QUE YA ESTÁ (el número");
  L.push("    ya está guardado: NO se re-teclea. Te lo muestra");
  L.push("    en pantalla y sólo se escribe la procedencia)");
  if (plan.atestiguables.length === 0) L.push("    (ninguno)");
  for (const h of plan.atestiguables) {
    L.push(...renglonesDeHueco(h, rastros));
    L.push(lineaFuente(h));
    L.push(`       ${h.comando}`);
  }

  L.push("");
  L.push("C · TECLEANDO EL VALOR (el modelo todavía no lo");
  L.push("    tiene: sólo tú lo sabes)");
  if (plan.tecleables.length === 0) L.push("    (ninguno)");
  for (const h of plan.tecleables) {
    L.push(...renglonesDeHueco(h, rastros));
    L.push(lineaFuente(h));
    L.push(`       ${h.comando}`);
  }

  // D · LOS PAPELES QUE YA ESTÁN Y NADIE LEYÓ (SPEC-finanzas§documentos-2, PR 3). Un documento
  // registrado sin lectura es un hueco con su respaldo en disco: el capitán lo nombra por su `#`
  // (el id del registro, que no se renumera). ADITIVO: sin documentos sin leer el plan sale byte a
  // byte como siempre. Desde el PR 4 la vía es LEERLO (`documentos.mjs leer`): propone cada campo
  // desde el papel, el capitán confirma en su terminal y la marca nace fechada con el documento.
  if (documentosSinLeer.length) {
    L.push("");
    L.push("D · DOCUMENTOS REGISTRADOS SIN LEER (el papel ya");
    L.push("    está en tu registro: leerlo propone cada");
    L.push("    campo y tú confirmas en tu terminal)");
    for (const d of documentosSinLeer) {
      L.push(`  #${d.id}  ${d.tipo}`);
      L.push(`       sujeto: ${d.sujeto_entidad}|${etq(d.sujeto_etiqueta)}`);
      L.push(`       sh ops/documentos.sh leer ${d.id}`);
    }
    L.push("  el registro: sh ops/documentos.sh");
  }

  L.push("");
  L.push("El número es del campo, no del renglón: cerrar uno");
  L.push("NO renumera los demás. El script te muestra qué va");
  L.push("a escribir y te pregunta antes de escribirlo.");
  L.push("Donde dice `eliges`, eliges tú: ningún estado de");
  L.push("cuenta confirma esos campos, y sellarlos como si lo");
  L.push("hiciera sería lavarle la procedencia al dato.");
  L.push("Atestiguar NO salta la fuente: confirmar un valor en");
  L.push("pantalla pesa lo mismo que teclearlo.");
  // LA MISMA LISTA, EN UNA PANTALLA. Este plan es correcto y se queda: es lo que funciona sin
  // encender nada. Pero cerrar los huecos DE A UNO, cada uno arrancando su propio comando, es
  // la tarea que se abandona — y se abandonó. Por eso el plan nombra la pantalla («Confirmar un dato»
  // de Tu registro, recibos 0319 y 0460) en vez de dejarla escondida en `ops/`.
  L.push("");
  L.push("¿EN PANTALLA? La misma lista en «Tu registro»");
  L.push("de la app: te MUESTRA el valor guardado, dice qué");
  L.push("paneles dejan de mentir al cerrarlos, y simula");
  L.push("cada cierre antes de guardarlo:");
  L.push("  sh ops/huecos.sh abrir");
  return L;
}
