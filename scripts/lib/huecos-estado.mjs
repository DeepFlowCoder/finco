// huecos-estado — LO MISMO QUE `verificar listar` YA CALCULA, en crudo, para que otro
// programa lo lea. PURO: ni `fs`, ni `ledger`, ni reloj.
//
// POR QUÉ EXISTE. `verificar listar` contesta las tres preguntas del capitán —¿en qué puedo
// confiar hoy? ¿qué huecos quedan? ¿cómo cierro éste?— y las contesta MAQUETADAS para una
// terminal de ~56 columnas. Una pantalla necesita las mismas respuestas sin la maqueta, y la
// forma de conseguirlas hasta hoy era volver a calcularlas. Dos cálculos del mismo hecho se
// separan, y el que se queda atrás pinta en verde un campo que la terminal declara vencido.
//
// CERO LÓGICA NUEVA, Y ES LA REGLA DEL MÓDULO: acá no se decide nada. Cada número sale de una
// función que ya existía —`resumen`, `confianzaDeSalida`, `planDeHuecos`, `slotsVerificables`,
// `estadoDeCampo`, `acompananteDeCampo`— y lo único que se hace es COMPONER sus salidas en un
// objeto. Si alguna vez hace falta un `if` sobre un campo acá adentro, la decisión está mal
// puesta: va en el módulo que ya responde esa pregunta.
//
// LEAK-SAFE POR CONSTRUCCIÓN. Lo que entra son las salidas de `estadoDeEntidad`, que llevan
// CATEGORÍAS (estado, motivo, fuente, fecha de la marca) y ninguna cifra del modelo. Este
// módulo no recibe las filas del ledger, así que no tiene de dónde sacar un monto aunque
// alguien se lo pida: los valores del capitán viajan por otro carril (`textoDeValor` hacia su
// pantalla), jamás por acá. Un test con centinelas lo mide contra el CLI real.

import {
  CAMPOS, DEPENDENCIAS, ENTIDADES_VERIFICABLES, ESTADOS_DE_CAMPO, SIMBOLO_DE_ESTADO,
  confianzaDeSalida, estadoDeCampo, estadoDeConfianza, resumen, GLOSA_DE_SIN_VALOR,
} from "./verificacion.mjs";
import { acompananteDeCampo, claveDeHueco, planDeHuecos, slotsVerificables } from "./plan-verificacion.mjs";

/**
 * La versión del CONTRATO, no la del repo. Sube cuando un consumidor que hoy funciona dejaría
 * de funcionar (un campo que se va, uno que cambia de significado). Agregar una clave nueva no
 * la mueve. Existe para que el servidor y la pantalla puedan negarse ruidosamente en vez de
 * leer mal un objeto que cambió de forma debajo de ellos.
 *
 * 1 → 2 (2026-09-21, recibo 0185): `contador.restantes` y `contador.verificado` DEJAN de viajar
 * cuando los montos están apagados — o sea, un campo que se va. Ningún consumidor los leía
 * (medido: `contadorHoy` se consume directo desde `compromisos.mjs`, jamás por el contrato), así
 * que el número no compra compatibilidad de nadie; sube igual porque es exactamente el caso que
 * esta constante existe para nombrar, y callarlo sería decidir por el próximo consumidor.
 */
export const VERSION_ESTADO = 2;

/** Lo que se escribe cuando la fila no dice de qué entidad era. Fail-closed: no se adivina. */
export const RETIRO_SIN_ENTIDAD = "(entidad no declarada)";

/**
 * CÓMO SE LEE UNA RETIRADA — las tres cosas que la fila DECLARA y que ninguna superficie decía.
 *
 * Un retiro es el ÚNICO acto que SACA campos del denominador: «una retirada deja de exigir
 * verificación — por eso el tablero puede llegar a verde» (`verificacion.test.mjs`). O sea que
 * parte de lo que la zona 1 pinta como `confiable` descansa sobre estas filas, y hasta el
 * 2026-09-21 las dos superficies las imprimían con la etiqueta SOLA:
 *
 *   pantalla: «Hay 2 entidad(es) RETIRADA(s): … — Santander, Santander.»
 *   terminal: «retiradas (fuera de los tableros, no borradas): Santander, Santander»
 *
 * MEDIDO sobre un ledger con una `tarjeta` y un `prestamo` llamados los dos `Santander`,
 * retirados con motivos y fechas DISTINTAS: 2 de 2 renglones sin una palabra de su entidad, su
 * motivo ni su fecha, aunque el contrato del paso 1 ya emite las tres (`estado.retiradas`). Es
 * el defecto de identidad del recibo 0180 y el de rastro del 0182, juntos, en el renglón que
 * explica por qué el denominador encogió.
 *
 * LA PALABRA DE LA ENTIDAD ES LA DE LA TERMINAL, sin maquillar (`gasto_fijo`, no «gasto fijo»),
 * la misma regla que `entidadYCampo`. El orden es el de `sujetoDeHueco` —etiqueta primero,
 * entidad después— porque es el mismo sujeto sin campo.
 *
 * FAIL-CLOSED HACIA LO DECLARADO, no hacia el silencio: acá el renglón EXISTE (alguien retiró
 * algo), así que un `motivo` nulo se dice —«sin motivo declarado»— en vez de omitirse. Es la
 * distinción `ciego`/`vacía` de siempre; omitirlo dejaría un retiro sin razón indistinguible de
 * uno con razón. (Al revés que `marcaDeHueco`, que ante la ausencia de fila no dibuja nada: ahí
 * la pastilla del estado ya lo dice.)
 *
 * El `motivo` es prosa del capitán, de la misma clase que la `etiqueta`, y NO es un valor del
 * modelo: `onboarding-mantenimiento retirar` ya lo imprime en la terminal al escribirlo, y el
 * contrato del paso 1 ya lo emite por `/api/estado` con los montos apagados. Dibujarlo no
 * estrena ningún canal.
 */
export function rastroDeRetirada({ entidad = null, etiqueta = null, motivo = null, retirada_en = null } = {}) {
  const sujeto = `${String(etiqueta ?? "")} · ${entidad ? String(entidad) : RETIRO_SIN_ENTIDAD}`;
  const cuando = retirada_en ? `retirada el ${retirada_en}` : "fecha de retiro no declarada";
  const porque = motivo ? `motivo: ${motivo}` : "sin motivo declarado";
  return `${sujeto} — ${cuando} · ${porque}`;
}

/**
 * EL CONTADOR, SIN EL VALOR QUE LLEVA ADENTRO — la máscara que este contrato le debía.
 *
 * `contadorHoy` (verificacion.mjs) devuelve, para un campo de cuenta regresiva
 * (`CAMPOS_CONTADOR`, hoy `prestamo.plazo`), un objeto con CUATRO clases de dato mezcladas:
 *
 *   ok · motivo                  → CATEGORÍAS (`agotado`, `sin-ancla`, `verificado-en-el-futuro`)
 *   meses_transcurridos          → una DIFERENCIA DE FECHAS, de la misma clase que `dias_desde`
 *   verificado                   → EL VALOR GUARDADO DEL CAMPO, verbatim
 *   restantes                    → `verificado − meses_transcurridos`, o sea el valor otra vez
 *
 * Y este módulo lo copiaba ENTERO a la salida. MEDIDO el 2026-09-21 con un plazo centinela de
 * 77 meses, en UNA sola respuesta de `/api/estado` con los montos APAGADOS:
 *
 *   prestamo|SinMarca|plazo  →  valores: {"valor_visible":false}          ← 88 OMITIDO
 *   prestamo|Marcado|plazo   →  contador: {"restantes":65,…,"verificado":77}  ← 77 ENTERO
 *
 * El MISMO campo, de la misma entidad, en la misma petición, con dos políticas opuestas: la app
 * enmascara el `plazo` del que todavía es un hueco y publica el del que ya está marcado. Y por
 * el otro lado, `verificar listar --json` —cuyo hermano de texto cierra imprimiendo «este script
 * no lee un solo valor»— también lo llevaba.
 *
 * NO ALCANZA CON TAPAR `verificado`: `restantes + meses_transcurridos` lo reconstruye EXACTO.
 * Los dos se van juntos o no se va ninguno; media máscara es la forma de no tener máscara.
 *
 * LO QUE SOBREVIVE ES, A PROPÓSITO, LA MITAD CATEGÓRICA: `ok`, `motivo` y los meses corridos.
 * Es justo lo que una cara necesita para decir que un contador está `agotado` —el estado que hoy
 * NINGUNA superficie dibuja, ver el hueco declarado del recibo 0185— sin pedir los dos permisos.
 *
 * SE OMITE LA CLAVE, no se rellena con asteriscos, y viaja `valor_visible` — el MISMO vocabulario
 * que `leerEstado` ya usa para los atestiguables, porque es la misma pregunta: «hay valor y no lo
 * estás viendo» no es «no hay valor».
 *
 * RESIDUO DECLARADO: `agotado` implica `verificado ≤ meses_transcurridos`, o sea una COTA. Es de
 * la misma clase que `presente`/`sin_valor`, que ya contestan sobre un valor sin entregarlo.
 *
 * FAIL-CLOSED: el default es `montos:false`. Un llamador que se olvide del permiso enmascara.
 */
export function contadorPublicable(contador, { montos = false } = {}) {
  if (contador == null) return null;
  if (montos) return { ...contador, valor_visible: true };
  const { restantes, verificado, ...categorico } = contador;
  return { ...categorico, valor_visible: false };
}

/** Cómo se nombra la clase de campo. Una sola vez: la terminal y la pantalla la comparten. */
export const ROTULO_CONTADOR = "cuenta regresiva";

/**
 * Qué significa cada negativa de `contadorHoy`, en palabras. Vocabulario CERRADO, hermano de
 * `GLOSAS_DE_MOTIVO`: un kebab sin glosa enseña a ignorar la línea, y un motivo nuevo sin
 * entrada acá sale igual (con su kebab) en vez de desaparecer.
 */
export const GLOSA_DE_CONTADOR = {
  agotado: "el plazo verificado ya se consumió entero: o el préstamo terminó, o la marca quedó vieja",
  "sin-ancla": "la marca no tiene fecha, así que no se puede descontar el tiempo corrido",
  "valor-invalido": "lo guardado no es un número de meses",
  "fecha-invalida": "la fecha de la marca no se pudo leer",
  "verificado-en-el-futuro": "la marca está fechada adelante de hoy",
};

/**
 * UN CAMPO CONTADOR NO ENVEJECE: DECRECE — y ninguna cara lo decía (hueco declarado del 0185).
 *
 * `CAMPOS_CONTADOR` (hoy `prestamo.plazo`) es la única clase de campo cuyo valor cambia SOLO,
 * sin que nadie lo toque: «36 meses restantes verificados hoy son 30 dentro de seis»
 * (`verificacion.mjs`). Por eso NO está en `CADUCA_DIAS` — no hay nada que ir a re-mirar— y por
 * eso `caduca_dias` vale `null`, que `frescuraDeMarca` rinde, correctamente, como `no caduca`.
 *
 * MEDIDO el 2026-09-21 sobre un ledger con DOS préstamos de `plazo` 36 marcados hace 12 y hace
 * 52 meses:
 *
 *   terminal  →  `Reciente  prestamo  monto· tasa· plazo✓`
 *                `Viejo     prestamo  monto· tasa· plazo✓`          ← idénticos
 *   zona 2b   →  `✓ verificado · fuente: contrato · marcado el … · no caduca`  ×2
 *   contrato  →  `{ok:true, meses_transcurridos:12}`
 *                `{ok:false, motivo:"agotado", meses_transcurridos:52}`
 *
 * O sea: las dos superficies dicen `✓ verificado` y `no caduca` de un campo que el contrato
 * declara **AGOTADO**, y `compromisos.mjs` —que pide `contadorHoy` directo— le TIRA el horizonte
 * a ese préstamo. `no caduca` es cierto de la MARCA y es lo contrario de lo que
 * `verificacion.mjs` declara del CAMPO, y las dos frases salían pegadas sin nada que las separe.
 *
 * `frescuraDeMarca` NO SE TOCA, y es la decisión: habla de la MARCA y dice la verdad sobre ella
 * en las dos pantallas. Lo que faltaba es el hecho de al lado —de qué CLASE es el campo—, dicho
 * ahí mismo para que `no caduca` deje de leerse solo. Es el rótulo-afuera del recibo 0183: el
 * alcance se dice al lado, la frase de la marca sigue siendo UNA.
 *
 * LEAK-SAFE POR CONSTRUCCIÓN, y por eso vive acá y no donde se dibuja: lee SÓLO las tres claves
 * CATEGÓRICAS que `contadorPublicable` deja pasar con los montos apagados (`ok`, `motivo`,
 * `meses_transcurridos`) y NUNCA `restantes` ni `verificado`. La terminal le entrega el objeto
 * CRUDO de `estadoDeEntidad` —con el plazo guardado adentro— así que la garantía no puede
 * descansar en quién llama: descansa en que estas líneas no nombran esas dos claves.
 *
 * NO SE IMPRIME UNA CUENTA REGRESIVA, y es la misma negativa del recibo 0176 con el
 * `caduca_dias`: se dicen los hechos DECLARADOS —de qué clase es el campo, cuántos meses
 * corrieron desde la marca, y la categoría cuando el contador ya no camina— y la resta la hace
 * quien mira. «Le quedan 24 meses» sería el valor enmascarado, calculado en la cara.
 *
 * FAIL-CLOSED HACIA EL SILENCIO: un campo que no es contador no dibuja nada. No se le inventa
 * un «este campo no decrece» — es la misma decisión que `marcaDeHueco` (0182) y la opuesta a la
 * de `rastroDeRetirada`, y el criterio es el mismo: acá el renglón de un campo normal no afirma
 * nada sobre decrecimiento, así que no hay nada que corregir.
 */
export function rastroDeContador({ es_contador = false, contador = null } = {}) {
  if (!es_contador) return "";
  if (contador == null) return `${ROTULO_CONTADOR} — no se pudo medir`;
  const m = Number(contador.meses_transcurridos);
  const corridos = Number.isFinite(m)
    ? `han corrido ${m} mes(es) desde la marca`
    : "no se sabe cuánto tiempo corrió";
  if (contador.ok === true) return `${ROTULO_CONTADOR} — ${corridos}`;
  const motivo = contador.motivo ? String(contador.motivo) : "sin motivo declarado";
  const glosa = GLOSA_DE_CONTADOR[motivo];
  return `${ROTULO_CONTADOR} — ${motivo.toUpperCase()}${glosa ? ` (${glosa})` : ""} · ${corridos}`;
}

/** Cómo se nombra el hecho. Una sola vez: la terminal, las dos pantallas y el guion lo comparten. */
export const ROTULO_SIN_VALOR = "lo que hay guardado";

/**
 * «EL MODELO TODAVÍA NO LO TIENE» NO ES CIERTO DE TODOS LOS HUECOS QUE LO AFIRMAN (recibo 0199).
 *
 * El carril de TECLEAR lo decide `motivoSinValor` (`verificacion.mjs`), que devuelve DOS
 * categorías: `campo-vacio` —no hay nada guardado— y `limite-en-cero` —hay un número guardado y
 * NO sirve como línea de crédito—. La partición viajaba entera en el contrato (`sin_valor`, con
 * los montos apagados) y **no la leía ni una superficie**, mientras TRES literales afirmaban lo
 * contrario de una de las dos: `C · TECLEANDO EL VALOR (el modelo todavía no lo tiene…)` en el
 * plan, `falta el valor: escribilo` en «Los Huecos» y `falta el valor: el modelo todavía no lo
 * tiene y sólo vos lo sabés` en la pantalla hermana.
 *
 * MEDIDO el 2026-09-21 sobre un ledger con DOS tarjetas idénticas salvo su `limite` (una en
 * CERO, la otra en NULL): los dos bloques del plan, los dos renglones de «Los Huecos» y los dos
 * de la hermana salían BYTE A BYTE iguales quitando la etiqueta y el ordinal, y `limite-en-cero`
 * aparecía **0 veces** en `listar`, **0** en el plan, **0** en los bytes de las dos pantallas —y
 * **2** en el JSON del paso 1, que es de donde salen las tres caras.
 *
 * NO ES COSMÉTICO, Y EL LAZO LO PRUEBA: el capitán lee «falta el valor», teclea el valor que la
 * página dice que falta —y si su línea de crédito de verdad está en cero, teclea `0`—, y
 * `verificar marcar` lo RECHAZA con `[limite-en-cero]` … «Tecleálo con `sh ops/verificar.sh <n>
 * <valor>`», o sea le manda a hacer exactamente lo que acaba de hacer. Medido en vivo, exit 1.
 * La regla que produce el rechazo es la MISMA que decide el carril, y ninguna lista la decía.
 *
 * SE HABLA SÓLO CUANDO HAY ALGO GUARDADO, y es la decisión (misma asimetría que `rastroDeOrigen`
 * con `no-declarado`): `campo-vacio` es la inmensa mayoría de los huecos de este carril **y es
 * exactamente lo que la frase de al lado ya dice**, así que ahí la frase no es falsa y repetirla
 * en cada renglón es el aviso que enseña a ignorar los avisos. El silencio acá no es la celda en
 * blanco del 0178: la frase de la vía sale COMPLETA en los dos casos y esto es un calificativo
 * que se AÑADE.
 *
 * FAIL-CLOSED HACIA LO DICHO para una categoría desconocida —sale con su kebab, como
 * `rastroDeContador`—: la frase de al lado AFIRMA que no hay nada guardado, así que una
 * categoría que no sabemos clasificar se surfacea en vez de tragarse. Es la decisión opuesta a
 * la de `marcaDeHueco`, y por el mismo criterio de siempre: ahí el renglón no afirmaba nada.
 *
 * LEAK-SAFE, y no ensancha el contrato: lee SÓLO `sin_valor`, que es una CATEGORÍA y que el paso
 * 1 ya publica con los montos APAGADOS (`contadorPublicable` la nombra como la clase de residuo
 * que «contesta sobre un valor sin entregarlo»). No sale de acá un número; sale el hecho, ya
 * declarado, de que el que hay no sirve.
 */
export function rastroDeSinValor({ sin_valor = null } = {}) {
  if (sin_valor == null || sin_valor === "campo-vacio") return "";
  const motivo = String(sin_valor);
  const glosa = GLOSA_DE_SIN_VALOR[motivo];
  return `${ROTULO_SIN_VALOR} — ${motivo.toUpperCase()}${glosa ? ` (${glosa})` : ""}`;
}

/**
 * ─── LA FAMILIA DE LA MARCA Y DEL CONTADOR DE UN HUECO ────────────────────────
 *
 * NACIERON en las pantallas (`rastroDeMarca` y su trío en «Los Huecos» 0182 → `verificar-pantalla`
 * 0183; el par de `contadorDeHueco` en `verificar-pantalla` 0192) y BAJAN acá con el recibo 0196,
 * porque la TERMINAL también las necesita: `listar --plan` es la sexta superficie del mismo motor
 * y la única donde el capitán ELIGE el número que va a pegar. UNDÉCIMA mudanza de esta clase
 * (`huellaDeArchivo` 0172, `conAcompanante` 0173, `hrefDeLista` 0175, el trío de `entidadYCampo`
 * 0181, el cuarteto de `marcaDeHueco` 0183, `bloqueRetiradas` 0190, `TABLERO_SIN_TABLERO` 0191,
 * `camposVerificados` 0193).
 *
 * BAJAN A ESTE MÓDULO Y NO SE QUEDAN ARRIBA, y el motivo es el mismo que ya declara
 * `rastroDeContador` doce líneas más arriba: éste es el módulo PURO que la terminal LEE. Un CLI
 * que importe `verificar-pantalla.mjs` para usar un join se lleva de paquete el módulo que dibuja
 * HTML y su CSS; `verificar.mjs` no importa ni una pantalla y eso se conserva. Las dos pantallas
 * las re-exportan (`verificar-pantalla.mjs` directo, «Los Huecos» a través de ella), con tests de
 * que son los MISMOS objetos función.
 * ─────────────────────────────────────────────────────────────────────────────
 */
/**
 * LA FRESCURA DE UNA MARCA, con los números que el modelo YA declara y ninguno derivado.
 *
 * No se imprime una cuenta regresiva («le quedan 3 días»): sería un número nuevo calculado acá,
 * y esta pantalla compone, no calcula. Se dicen los dos hechos —hace cuánto se marcó y a los
 * cuántos caduca— y la resta la hace quien mira. `caduca_dias: null` es la palabra del repo
 * (`CADUCA_DIAS`: «null = no caduca»), no una interpretación de esta página.
 */
export function frescuraDeMarca({ verificado_en = null, caduca_dias = null, dias_desde = null } = {}) {
  const partes = [];
  if (verificado_en) partes.push(`marcado el ${verificado_en}`);
  if (dias_desde != null) partes.push(`hace ${Number(dias_desde)} día(s)`);
  partes.push(caduca_dias == null ? "no caduca" : `caduca a los ${Number(caduca_dias)}`);
  return partes.join(" · ");
}

/**
 * EL RASTRO DE UNA MARCA: de qué fuente salió y cuándo. UNA sola redacción, hoy para TRES
 * superficies (la zona 2b y el renglón de «Los Huecos», y el renglón de esta pantalla).
 *
 * Lo escribía la zona 2b inline. Lo pidió después el renglón de un hueco (recibo 0182) y ahora
 * el de la pantalla hermana (recibo 0183), y dos copias de la misma frase son dos frases que un
 * día dicen dos cosas del mismo hecho — la misma mudanza que `huellaDeArchivo` (0172),
 * `conAcompanante` (0173) y `camposVerificados` (0179). Devuelve TEXTO, no HTML: quien lo dibuja
 * lo escapa.
 *
 * ⚠ LA PALABRA `fuente:` NO SIGNIFICA LO MISMO EN LAS DOS PANTALLAS, y por eso quien la dibuja
 * puede tener que ROTULAR su alcance sin tocar esta frase: en el renglón de `--verificar` ya hay
 * una línea `fuente: …` que nombra la fuente con la que se VA A ESCRIBIR (`selectorDeFuente`),
 * que es un hecho DISTINTO del de la marca vieja — medido: un `limite` marcado `declarado`
 * convive en el mismo renglón con `fuente: estado-de-cuenta`. El rótulo va afuera; la frase, una.
 *
 * ⚠ `fuente` DICE LA CLASE DE DOCUMENTO Y NO DICE QUIÉN LEYÓ (recibo 0198). Dos marcas de
 * `estado-de-cuenta` de la MISMA fecha salían byte a byte iguales en las SEIS superficies aunque
 * una la escribiera la INGESTA —capa de texto, cuadre exacto, saldo del modelo igual al del
 * documento al centavo— y la otra el capitán tecleando una `s`. El hecho que las separa lo
 * deriva `origenDeMarca` (`verificacion.mjs`) y llega acá ya categorizado.
 *
 * SE HABLA SÓLO CUANDO SE PUEDE PROBAR, y es la decisión: `no-declarado` es la inmensa mayoría
 * de las marcas del repo, así que imprimirle una frase a cada una es el aviso que enseña a
 * ignorar los avisos (lo que `CAMPOS_SOLO_SI_PRESENTES` ya declara en su cabecera). El silencio
 * acá no es una celda en blanco al lado de celdas que hablan (la trampa del 0178): la frase sale
 * COMPLETA en los dos casos y esto es un calificativo que se AÑADE.
 *
 * VA AL FINAL Y LA FRASE VIEJA NO SE TOCA NI UN BYTE: media docena de tests de las siete
 * superficies fijan el prefijo `fuente: X · marcado el Y`, y el período es un calificativo de la
 * FUENTE que se puede leer al final sin ambigüedad. Misma decisión que las columnas 11/12 del
 * `plan-item` (0197): lo que se añade va detrás de lo que ya se lee.
 */
export const ROTULO_ORIGEN_AUTOMATICO = "automática";
export const GLOSA_ORIGEN_AUTOMATICO = "nadie la tecleó";
/** La marca que nació de la LECTURA de un documento registrado (SPEC-finanzas§documentos-5). */
export const ROTULO_ORIGEN_DOCUMENTO = "de documento";

/**
 * P7 · LA PUERTA DE UN RECHAZO. Nombrar un bloqueo sin dar la puerta es media herramienta — la
 * regla que este repo YA se aplicó en `plan-de-carga` (recibo 0114) y que «Los Huecos» no cumplía.
 *
 * EL RECHAZO NO SE AFLOJA NI UN BYTE: `sin-carpeta` sigue negándose a elegir una carpeta en
 * silencio. Lo que se agrega es QUE lo destraba, para que el capitán —que llegó ahí apretando el
 * único botón de la tarjeta— no tenga como única salida volver a donde le espera el mismo botón.
 *
 * VOCABULARIO CERRADO. Un motivo sin puerta declarada devuelve `null` y la página no inventa
 * ninguna: fail-closed hacia el silencio, que es lo que hay hoy.
 */
export const PUERTA_DE_MOTIVO = {
  "sin-carpeta": {
    porque: "Esta entidad no dice de qué institución es, y la carpeta del documento se deriva de ahí.",
    comando: (h) => `node scripts/onboarding-mantenimiento.mjs set-${String(h?.entidad ?? "tarjeta").replace(/_/g, "-")} --etiqueta ${h?.etiqueta ?? "<etiqueta>"} --institucion <carpeta>`,
  },
  "no-hay-documentos": {
    porque: "La carpeta existe y no tiene ni un estado de cuenta todavía.",
    comando: () => "sh ops/cargar.sh plan",
  },
};

/** La puerta de un motivo, ya resuelta para ESTE hueco. `null` si el motivo no declara ninguna. */
export function puertaDeRechazo(motivo, hueco = null) {
  const d = PUERTA_DE_MOTIVO[motivo];
  if (!d) return null;
  return { porque: d.porque, comando: d.comando(hueco) };
}

/**
 * P4a · LA EDAD DE UNA MARCA, EN PROPORCIÓN — no un número nuevo.
 *
 * `frescuraDeMarca` ya publica los DOS hechos: `hace N día(s)` y `caduca a los N`. Lo que esta
 * función devuelve es la RAZÓN entre esos dos, para que quien dibuja pueda ponerlos en un riel.
 * NO se publica ninguna cifra derivada: los recibos 0176 y 0182 se negaron a imprimir «le quedan
 * N días» porque eso es un número nuevo calculado en la cara, que se queda atrás cuando
 * `CADUCA_DIAS` cambie, y esa negativa SIGUE EN PIE — quien llame a esto tiene que imprimir los
 * dos numeros declarados al lado, tal cual.
 *
 * `null` cuando no hay con qué medir: sin edad, o sin caducidad (un campo que NO caduca no tiene
 * riel contra el que compararse, y dibujarle uno afirmaría un plazo que no existe).
 */
export function proporcionDeVida({ caduca_dias = null, dias_desde = null } = {}) {
  if (dias_desde == null || caduca_dias == null) return null;
  const vida = Number(caduca_dias);
  const edad = Number(dias_desde);
  if (!Number.isFinite(vida) || !Number.isFinite(edad) || vida <= 0 || edad < 0) return null;
  return { edad, vida, pasado: edad > vida, fraccion: Math.min(edad / vida, 1) };
}

/**
 * P4b · EL ORDEN DE UNA LISTA DE HUECOS: lo más viejo primero.
 *
 * UN ORDEN ES UNA AFIRMACIÓN, así que quien lo usa TIENE que declararlo (la regla de
 * `cobertura-declarada.mjs` aplicada al orden). Por eso esta función devuelve también el
 * `criterio` en palabras: ordenar y callarlo deja que la posición se lea como una importancia
 * que el sistema nunca declaró.
 *
 * FAIL-CLOSED HACIA EL FINAL: un hueco SIN marca no tiene edad, y ponerlo arriba afirmaría que es
 * el más urgente mientras que ponerlo entre los frescos afirmaría que es reciente. Va al final,
 * con su orden relativo INTACTO (sort estable), que es donde ya estaba.
 */
export const CRITERIO_POR_EDAD = "ordenados por la marca más vieja primero";

export function ordenarPorEdadDeMarca(huecos = [], marcas = {}) {
  const edad = (h) => {
    const m = marcas?.[claveDeHueco(h)];
    const d = m?.dias_desde;
    return d == null ? null : Number(d);
  };
  return huecos
    .map((h, i) => ({ h, i, e: edad(h) }))
    .sort((a, b) => {
      if (a.e == null && b.e == null) return a.i - b.i;
      if (a.e == null) return 1;
      if (b.e == null) return -1;
      return b.e - a.e || a.i - b.i;
    })
    .map((x) => x.h);
}

/**
 * P1 · EL ORDEN DE LA ZONA 1: lo que esta mas cerca del verde, primero.
 *
 * `n_faltan` ya se imprimía y era la cifra más chica y la última de la línea. MEDIDO: el tablero
 * a UN campo de ser confiable salía en la posición 9 de 12, con el mismo rojo que el que estaba
 * a ocho. Se ordena por esa cifra y SE DECLARA el criterio.
 *
 * Los `sin-datos` van al FINAL y no primero aunque su `n_faltan` sea 0: cero ahí no significa
 * «casi listo», significa que no hay NI UN campo que medir (recibo 0168), y meterlos arriba sería
 * exactamente el verde vacuo que ese recibo cerró. Los `confiable` van primero: son el único
 * estado que la página no premiaba con nada.
 */
export const CRITERIO_POR_FALTA = "ordenados por lo que falta";

export function ordenarPorDistanciaAlVerde(confianza = [], juez) {
  const rango = (c) => {
    const e = juez(c);
    if (e === "confiable") return 0;
    if (e === "sin-datos") return 2;
    return 1;
  };
  return confianza
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const ra = rango(a.c); const rb = rango(b.c);
      if (ra !== rb) return ra - rb;
      const fa = Number(a.c?.n_faltan ?? 0); const fb = Number(b.c?.n_faltan ?? 0);
      return fa - fb || a.i - b.i;
    })
    .map((x) => x.c);
}

/** El origen de una marca, dicho sólo cuando la marca lo DECLARA. `""` en cualquier otro caso. */
export function rastroDeOrigen({ origen = null, origen_periodo = null } = {}) {
  if (origen === "documento") return `${ROTULO_ORIGEN_DOCUMENTO} — salió de un documento registrado`;
  if (origen !== "automatica") return "";
  const doc = origen_periodo ? ` del estado ${origen_periodo}` : "";
  return `${ROTULO_ORIGEN_AUTOMATICO} — la escribió la ingesta${doc}, ${GLOSA_ORIGEN_AUTOMATICO}`;
}

export function rastroDeMarca({ fuente = null, verificado_en = null, caduca_dias = null, dias_desde = null, origen = null, origen_periodo = null } = {}) {
  const base = `fuente: ${fuente ?? "—"} · ${frescuraDeMarca({ verificado_en, caduca_dias, dias_desde })}`;
  const org = rastroDeOrigen({ origen, origen_periodo });
  return org ? `${base} · ${org}` : base;
}

/**
 * LA MARCA QUE UN HUECO YA TIENE — o `null` si nunca la tuvo.
 *
 * UN HUECO NO ES SIEMPRE UN CAMPO SIN HISTORIA. `vencido` significa literalmente «hubo marca y
 * ya caducó» y `solo-declarado` «alguien lo dijo»: los dos AFIRMAN que existe una marca, y hasta
 * el recibo 0182 el renglón la afirmaba sin decir NI de qué fuente NI de cuándo. MEDIDO sobre un
 * ledger con un `saldo` marcado hace 628 días y un `limite` declarado hoy: **2 de 2 renglones con
 * marca no decían una palabra de ella**, mientras la zona 2b —que sólo contiene marcas FRESCAS,
 * donde la edad importa menos— imprimía `fuente: … · marcado el … · hace N día(s)` y cerraba
 * prometiendo «para que se note cuándo una marca se está poniendo vieja».
 *
 * NACIÓ EN `huecos-pantalla.mjs` Y BAJÓ ACÁ (recibo 0183), cuando esta pantalla cerró el mismo
 * hueco: es el módulo PURO que las dos comparten, y «Los Huecos» la re-exporta. El JOIN no cambia
 * porque la lista de entidades es la MISMA forma en las dos —`estadoDeEntidad` la produce y el
 * paso 1 sólo la reenvía—, así que no hay una segunda definición de dónde vive una marca.
 *
 * NO SE CALCULA NADA: `estado.entidades` ya trae `marcado`, `fuente`, `verificado_en`,
 * `caduca_dias` y `dias_desde` por campo desde el paso 1. Acá sólo se busca la fila del hueco.
 *
 * EL JOIN ES POR LAS TRES PARTES de la identidad (`entidad|etiqueta|campo`), la misma con la que
 * el hueco viaja en todo formulario: con dos de las tres, una `tarjeta Santander · saldo` y una
 * `cuenta Santander · saldo` se intercambian la marca, que es el defecto del recibo 0180 puesto
 * en los datos en vez de en la cara.
 *
 * FAIL-CLOSED: sin fila, o con `marcado` que no es exactamente `true`, devuelve `null` y el
 * renglón no dibuja nada. Inventarle un «sin marca» a un `nunca-verificado` sería repetir con
 * otras palabras lo que su pastilla ya dice. Esa compuerta vive en `marcaDeCampo` (ver abajo):
 * acá queda sólo el JOIN.
 */
export function marcaDeHueco(h, entidades = []) {
  if (!h) return null;
  for (const e of entidades ?? []) {
    if (e?.entidad !== h.entidad || e?.etiqueta !== h.etiqueta) continue;
    for (const c of e?.campos ?? []) {
      if (c?.campo !== h.campo) continue;
      return marcaDeCampo(c);
    }
  }
  return null;
}

/**
 * LA MARCA DE UN CAMPO DEL PASO 1 — o `null` si nunca la tuvo.
 *
 * Es la mitad de `marcaDeHueco` que NO es el join: la COMPUERTA (`marcado === true`) más la
 * proyección de las seis claves que `rastroDeMarca` lee. Se extrae porque hay una superficie
 * que llega al campo SIN pasar por un hueco —el bucle por campo de `verificar listar`, que
 * recorre los CUATRO estados— y escribir ahí un segundo `c.marcado !== true` es la forma de
 * que un día una superficie afirme una marca que la otra calla. El join sigue viviendo UNA
 * vez, arriba; el gate, UNA vez, acá.
 */
export function marcaDeCampo(c) {
  if (!c || c.marcado !== true) return null;
  return {
    fuente: c.fuente ?? null, verificado_en: c.verificado_en ?? null,
    caduca_dias: c.caduca_dias ?? null, dias_desde: c.dias_desde ?? null,
    origen: c.origen ?? null, origen_periodo: c.origen_periodo ?? null,
  };
}

/**
 * EL RASTRO DE LA MARCA DE UN CAMPO, o `""` cuando no hay ninguna. Hermana exacta de
 * `rastroDeContador`/`rastroDeOrigen`/`rastroDeSinValor`: recibe el objeto por CAMPO que
 * `estadoDeEntidad` emite y devuelve la frase ya terminada, para que la terminal IMPRIMA en
 * vez de redactar.
 *
 * ⚠ ACÁ LA FRASE VA SIN RÓTULO, y es una MEDICIÓN, no un descuido. Las otras tres superficies
 * la rotulan (`marca actual — `) porque en ellas la palabra `fuente:` ya está tomada por la
 * fuente con la que se VA A ESCRIBIR —la colisión del recibo 0183, medida de nuevo en 0196 y
 * 0197—. En `verificar listar` esa colisión NO existe: `fuente:` aparece CERO veces en toda su
 * salida, y el renglón ya abre con `<campo>: `, que es el alcance. Un rótulo acá sería un
 * cuarto literal del mismo texto sin un hecho que lo pida.
 */
export function rastroDeMarcaDeCampo(c) {
  const m = marcaDeCampo(c);
  return m ? rastroDeMarca(m) : "";
}

/**
 * Las marcas de una lista de huecos, indexadas por la IDENTIDAD (`entidad|etiqueta|campo`).
 *
 * La clave es la identidad y no el `#n` aunque esta pantalla numere: el número es un ordinal del
 * plan de HOY y la marca es un hecho de la fila. Las dos pantallas piden lo mismo con la misma
 * llave, que es lo que deja que el join se escriba una sola vez.
 */
export function marcasDeHuecos(huecos = [], entidades = []) {
  const out = {};
  for (const h of huecos ?? []) {
    const m = marcaDeHueco(h, entidades);
    if (m) out[claveDeHueco(h)] = m;
  }
  return out;
}

/**
 * LA CLASE DE CAMPO DE UN HUECO, cuando su valor DECRECE SOLO — o `null` si no es un contador.
 *
 * Hermana exacta de `marcaDeHueco`: mismo join por las TRES partes de la identidad, misma lista
 * de entidades, misma llave. Lo que cambia es QUÉ hecho se busca.
 *
 * EL RECIBO 0186 LO DECLARÓ COMO HUECO Y SU RAZÓN CUBRÍA UN CASO DE CUATRO. Escribió que «la
 * zona 2 (huecos abiertos) no lo dibuja — un contador sin marcar es `sin-ancla` y su pastilla ya
 * dice esa razón», y eso es cierto de `nunca-verificado`, que es el único estado en el que no hay
 * marca. Los otros dos estados de hueco —`⏰ vencido` y `~ sólo declarado`— AFIRMAN que existe una
 * marca (recibo 0182), así que el contador SÍ tiene desde dónde contar y `contadorHoy` puede
 * decir `agotado`, que no es lo que dice ninguna pastilla.
 *
 * MEDIDO el 2026-09-21 sobre un ledger con DOS `prestamo` de `plazo` 36, los dos `~ sólo
 * declarado`, marcados hace 12 y hace 64 meses:
 *
 *   terminal          →  `plazo: cuenta regresiva — AGOTADO (…) · han corrido 64 mes(es)…`
 *                        `plazo: cuenta regresiva — han corrido 12 mes(es) desde la marca`
 *   esta pantalla     →  `plazo · sólo declarado · marca actual — … · no caduca · plazo restante 36`  ×2
 *   «Los Huecos»      →  `plazo ~ sólo declarado · … · no caduca · el valor ya está: confirmalo`  ×2
 *
 * Los dos renglones difieren SÓLO en la fecha, los dos dicen `no caduca` —cierto de la MARCA y
 * falso del CAMPO— y los dos ofrecen ATESTIGUAR, que escribe sólo la marca sobre el valor
 * guardado. O sea que la página le pide al capitán que vuelva a sellar un plazo que el propio
 * repo declara consumido, y del que `compromisos.mjs` ya TIRA el horizonte.
 *
 * NO SE CALCULA NADA: `es_contador` y `contador` los emite `estadoDeEntidad` (y el paso 1 los
 * reenvía) por campo. Acá sólo se busca la fila del hueco, igual que en `marcaDeHueco`.
 *
 * FAIL-CLOSED HACIA EL SILENCIO: un campo que no es contador devuelve `null` y no dibuja nada. No
 * se inventa un «este campo no decrece» — es la misma decisión de `rastroDeContador`, que es
 * quien redacta, y la opuesta a la de `rastroDeRetirada`.
 *
 * EL OBJETO VIAJA COMO VIENE, sin re-enmascarar, igual que en la zona 2b de «Los Huecos»:
 * `rastroDeContador` no nombra `restantes` ni `verificado`, así que la política de montos no
 * depende de por dónde entró el objeto ni de quién llama.
 */
export function contadorDeHueco(h, entidades = []) {
  if (!h) return null;
  for (const e of entidades ?? []) {
    if (e?.entidad !== h.entidad || e?.etiqueta !== h.etiqueta) continue;
    for (const c of e?.campos ?? []) {
      if (c?.campo !== h.campo) continue;
      if (c.es_contador !== true) return null;
      return { es_contador: true, contador: c.contador ?? null };
    }
  }
  return null;
}

/** Los contadores de una lista de huecos, indexados por la IDENTIDAD, como `marcasDeHuecos`. */
export function contadoresDeHuecos(huecos = [], entidades = []) {
  const out = {};
  for (const h of huecos ?? []) {
    const c = contadorDeHueco(h, entidades);
    if (c) out[claveDeHueco(h)] = c;
  }
  return out;
}

/**
 * LOS DOS RASTROS DE CADA HUECO, YA REDACTADOS — para la superficie que no puede importar una
 * pantalla: `verificar listar --plan` (recibo 0196).
 *
 * EL DEFECTO, MEDIDO el 2026-09-21 con el cableado real sobre un ledger con DOS `tarjeta.saldo`
 * `⏰ vencido` marcados hace **51** y hace **630** días y DOS `prestamo.plazo` de 36 meses
 * `~ sólo declarado` marcados hace **12** y hace **64** (o sea uno AGOTADO):
 *
 *   bloques del plan con marca que dicen su FECHA  →  **0 de 4**
 *   `cuenta regresiva` en los 3 244 bytes del plan →  **0 veces** (la terminal la imprime arriba)
 *   caras distintas de esos 4 bloques, quitando el ORDINAL y la ETIQUETA  →  **2 de 4**
 *
 * O sea: un `vencido` de hace siete semanas y uno de hace veinte meses salían byte a byte
 * IGUALES, y los dos plazos también —uno de ellos consumido, con `compromisos.mjs` ya tirándole
 * el horizonte—, los cuatro ofreciendo el MISMO `sh ops/verificar.sh <n>`. Es el defecto que el
 * recibo 0182 midió en «Los Huecos» y el 0183 en la pantalla hermana, y el que el 0192 cerró para
 * el contador en las dos, sobreviviendo en la SEXTA superficie: la única donde el capitán ELIGE el
 * número, y donde la sección B ATESTIGUA (escribe SÓLO la marca sobre el valor guardado).
 *
 * ACÁ NO SE REDACTA NADA: las dos frases son `rastroDeMarca` y `rastroDeContador`, las MISMAS que
 * dibujan las dos pantallas y —la segunda— la terminal en su renglón por campo. Séptima y sexta
 * superficie de esas dos redacciones, y ninguna de las dos se muda por esto.
 *
 * LA LLAVE ES LA IDENTIDAD y sale de `claveDeHueco`, la MISMA que consulta el renglón del plan:
 * el productor del mapa y su consumidor no pueden escribir dos plantillas.
 *
 * ⚠ Y EL BLOQUE TAMPOCO DECÍA PARA QUÉ SIRVE EL CAMPO QUE ESTÁ PIDIENDO (recibo 0203). `CAMPOS`
 * es la única prosa del repo que contesta «¿por qué me estás pidiendo esto?» —cada entrada es la
 * CONSECUENCIA de que el campo sea falso— y la dibujan las DOS pantallas en cada renglón (0191) y
 * el contrato del paso 1 en su clave `porque`. `verificar listar` la imprime ENTERA al final… y
 * `--plan` sale por `process.exit(0)` ANTES de ese catálogo, así que la lista ACTIONABLE —la que
 * el propio `listar` señala con «para verlos con su comando corto»— es **estrictamente menos
 * informativa** que la que manda a usarla. MEDIDO sobre una tarjeta con sus seis campos: **0 de
 * 24** frases de `CAMPOS` en la sección del plan contra **24 de 24** en `listar` a secas.
 *
 * LA CUARTA FRASE TAMPOCO SE REDACTA ACÁ: es `sostenDeCampo`, la ÚNICA lectura escrita a mano de
 * `CAMPOS` —la misma que consume el contrato y la que dibuja la pantalla hermana—, y sale del
 * HUECO mismo (entidad + campo), sin join. Octava superficie de esa declaración.
 *
 * FAIL-CLOSED HACIA EL SILENCIO en las CUATRO mitades: un hueco sin marca no estrena la clave
 * `marca` (a un `nunca-verificado` no se le inventa un «sin marca»: su `[motivo]` ya lo dice), un
 * campo que no es contador no estrena `contador`, y un campo sin entrada en `CAMPOS` no estrena
 * `porque` — aunque eso último es INALCANZABLE hoy y está medido así: `slotsVerificables` enumera
 * justamente las claves de `CAMPOS`, así que todo hueco real trae su frase y el mapa deja de tener
 * huecos ausentes. Lo que el plan sigue dibujando igual byte a byte es el bloque SIN el renglón
 * nuevo; el segundo argumento sigue siendo ADITIVO (sin `rastros`, el plan es el de siempre).
 *
 * LEAK-SAFE POR CONSTRUCCIÓN: `rastroDeMarca` nombra fuente y fechas, `rastroDeContador` nombra
 * sólo `ok`/`motivo`/`meses_transcurridos`, y `sostenDeCampo` devuelve un LITERAL del código —no
 * lee ni una fila. Ninguna de las cuatro nombra un valor del modelo, así que la promesa de
 * `verificar.mjs` («este script no imprime saldos ni tasas») no depende de quién llama.
 */
export function rastrosDeHuecos(huecos = [], entidades = []) {
  const out = {};
  for (const h of huecos ?? []) {
    const marca = marcaDeHueco(h, entidades);
    const contador = rastroDeContador(contadorDeHueco(h, entidades) ?? {});
    // LA TERCERA FRASE SALE DEL HUECO MISMO, no de un join: `sin_valor` ya viaja en el slot
    // (`slotsVerificables` lo copia de `estadoDeEntidad`) y en el hueco del plan, así que
    // preguntarle a `entidades` sería una segunda lectura del mismo hecho.
    const sinValor = rastroDeSinValor(h);
    // Y LA CUARTA TAMBIÉN: `sostenDeCampo` sólo necesita la entidad y el campo, que son dos de
    // las tres partes de la identidad que el hueco ya lleva.
    const porque = sostenDeCampo(h);
    // Y LA QUINTA IGUAL: `rastroDeAcompanante` sólo necesita la entidad y el campo. Es el hecho
    // que dice CUÁNTO CUESTA cerrar este hueco —si lleva un segundo dato obligatorio— y por eso
    // va con los otros cuatro y no en un join: sale de `ACOMPANANTE_DE_CAMPO`, una declaración.
    const acompanante = rastroDeAcompanante(h);
    if (!marca && !contador && !sinValor && !porque && !acompanante) continue;
    out[claveDeHueco(h)] = {
      ...(marca ? { marca: rastroDeMarca(marca) } : {}),
      ...(contador ? { contador } : {}),
      ...(sinValor ? { sin_valor: sinValor } : {}),
      ...(porque ? { porque } : {}),
      ...(acompanante ? { acompanante } : {}),
    };
  }
  return out;
}

/**
 * La PALABRA de cada estado, al lado de su glifo. Cubre los cuatro de `ESTADOS_DE_CAMPO`: los
 * tres que el capitán pidió distinguir más `solo-declarado`, que existe en el modelo y colapsarlo
 * dentro de otro sería pintarle a un campo un estado que no tiene.
 *
 * VIVE ACÁ desde el recibo 0187, no en `huecos-pantalla.mjs` donde nació: la zona 1 y la TERMINAL
 * comparten la redacción de `rastroDeFaltantes`, y una palabra escrita dos veces se separa. Es la
 * misma mudanza que `rastroDeRetirada` (0184) y `rastroDeContador` (0186). «Los Huecos» la
 * re-exporta, con test de que es el MISMO objeto.
 */
export const ROTULO_DE_ESTADO = {
  "verificado": "verificado",
  "vencido": "vencido",
  "solo-declarado": "sólo declarado",
  "nunca-verificado": "nunca verificado",
};

/** Qué significa cada estado, en una línea. Es la leyenda; sin ella los glifos son decoración. */
export const GLOSA_DE_ESTADO = {
  "verificado": "hay marca y todavía vale",
  "vencido": "hubo marca y ya caducó: el dato pudo cambiar",
  "solo-declarado": "alguien lo dijo; ningún documento lo confirma",
  "nunca-verificado": "no hay ninguna marca (así empieza todo campo)",
};

/** Lo que se dice cuando el `conf` no declara de qué clase son sus faltantes. */
export const FALTANTES_SIN_CLASE = "no se midió de qué clase son";

/**
 * «NO CONFIABLE» NO ES UNA SOLA COSA — y la zona 1 lo decía como si lo fuera (recibo 0187).
 *
 * El panel que contesta «¿en qué puedo confiar hoy?» rendía `⚠ no confiable — faltan N`, y esa
 * N mezcla los TRES estados negativos que la MISMA página distingue con glifo y palabra una
 * pulgada más abajo (`ESTADOS_DE_CAMPO`, leyenda de la zona 2):
 *
 *   ⏰ vencido          hubo marca y caducó          → el dato PUDO cambiar
 *   ~ sólo declarado    alguien lo dijo              → ningún documento lo respalda
 *   · nunca verificado  no hay ninguna marca         → NADIE lo miró jamás
 *
 * MEDIDO el 2026-09-21 sobre un ledger con una `cuenta` cuyo saldo caducó, un `gasto_fijo` con
 * el monto sólo declarado y un `prestamo` con el monto nunca verificado: `tablero:patrimonio`,
 * `tablero:vida` y `tablero:prestamos` dibujaban la MISMA celda —`⚠ no confiable — faltan 1`—
 * en la pantalla y `NO — faltan 1 campo(s)` en la terminal. Seis tableros compartían cara.
 *
 * NO ES COSMÉTICO: «esto caducó» y «nadie lo miró nunca» son dos cantidades de duda distintas y
 * dos trabajos distintos (re-confirmar lo que casi seguro sigue valiendo, contra ir a buscar un
 * dato que no existe). Al colapsarlos, el tablero PEOR se lee igual de cerca del verde que el
 * mejor — la dirección que tranquiliza.
 *
 * ACÁ NO SE CALCULA NADA: los conteos salen de `por_motivo`, que `confianzaDeSalida` arma en una
 * pasada sobre el MISMO `faltan` del que ya derivaba `n_vencidos` y `n_solo_declarados`.
 *
 * EL ORDEN ES EL DE `ESTADOS_DE_CAMPO` (vocabulario cerrado, `verificado` excluido: no puede
 * estar en `faltan`), y lo que no esté ahí sale DESPUÉS con su kebab — el vocabulario de
 * `por_motivo` es abierto, y un motivo sin palabra (`no-acordado`, el del acuerdo de §5 del
 * tablero) tiene que salir igual en vez de desaparecer en un resto mudo.
 *
 * FAIL-CLOSED HACIA LO DECLARADO, como `rastroDeRetirada` y al revés que `marcaDeHueco`: acá el
 * renglón EXISTE y ya AFIRMA que faltan N, así que un `conf` sin `por_motivo` dice que no se
 * midió la clase en vez de callarse. Y si los conteos no suman `n_faltan` se DICE el resto: un
 * desglose que no cubre su propio total se lee como el total entero.
 */
export function rastroDeFaltantes(conf) {
  if (!conf || estadoDeConfianza(conf) !== "no-confiable") return "";
  return desgloseDeClases(conf);
}

/**
 * LA REDACCIÓN SOLA, SIN LA COMPUERTA — para que el resumen de la CABECERA la pueda reusar.
 *
 * `rastroDeFaltantes` es esta frase más UNA pregunta: «¿este tablero es `no-confiable`?». Esa
 * pregunta es de `estadoDeConfianza` y sólo tiene sentido sobre un `conf` de `confianzaDeSalida`;
 * el resumen de la página (`resumen()`, verificacion.mjs) no es un tablero y su compuerta es
 * otra («¿queda algún hueco?»). Dos compuertas distintas sobre UNA redacción — separarlas es lo
 * que impide que la cabecera estrene una segunda forma de decir el mismo desglose.
 *
 * Acá no se calcula nada: los conteos salen de `por_motivo`, que `confianzaDeSalida` y `resumen`
 * arman los dos en UNA pasada sobre las filas que ya recorren.
 */
export function desgloseDeClases(conf) {
  const porMotivo = conf?.por_motivo;
  if (!porMotivo || typeof porMotivo !== "object") return FALTANTES_SIN_CLASE;
  const partes = [];
  let contados = 0;
  const decir = (n, palabra, glifo) => {
    contados += n;
    partes.push(`${n} ${glifo ? `${glifo} ` : ""}${palabra}`);
  };
  // `verificado` se SALTA en los dos bucles: no puede estar en `faltan` (`confianzaDeSalida`
  // sólo empuja lo NO verificado), así que un mapa que lo trajera está mal armado y dibujarlo
  // como faltante sería pintar un estado que ese tablero no tiene.
  for (const e of ESTADOS_DE_CAMPO) {
    if (e === "verificado") continue;
    const n = Number(porMotivo[e] ?? 0);
    if (n > 0) decir(n, ROTULO_DE_ESTADO[e], SIMBOLO_DE_ESTADO[e]);
  }
  for (const [motivo, bruto] of Object.entries(porMotivo)) {
    if (ESTADOS_DE_CAMPO.includes(motivo)) continue;
    const n = Number(bruto ?? 0);
    if (n > 0) decir(n, motivo, null);
  }
  // NADA clasificado no es «clasificado en cero»: es que no se midió la clase (`ciego`/`vacía`).
  if (contados === 0) return FALTANTES_SIN_CLASE;
  const total = Number(conf.n_faltan);
  if (Number.isFinite(total) && total > contados) partes.push(`${total - contados} sin clase declarada`);
  return partes.join(" · ");
}

/** Cómo se presenta el desglose cuando lo que se está componiendo es el resumen de la página. */
export const ROTULO_DESGLOSE_RESUMEN = "de lo que falta";

/**
 * LA CIFRA MÁS GRANDE DE LAS DOS PANTALLAS NO DECÍA DE QUÉ CLASE ERA LO QUE FALTA.
 *
 * Es el defecto que el recibo 0187 midió en la zona 1, el 0188 en el mapa de la pantalla
 * hermana y el 0189 en la compuerta del tablero — los tres sobre `confianzaDeSalida`. Éste es el
 * OTRO contador de la misma página: `resumen()` (verificacion.mjs), el que escribe la CABECERA.
 *
 * MEDIDO el 2026-09-21 sobre el cableado real, con TRES ledgers idénticos salvo POR QUÉ su único
 * campo no está verificado (marca caducada · sólo declarada · ninguna):
 *
 *   «Los Huecos»      `0 de 1 campos verificados · 1 hueco(s) abierto(s)`   → 1 cara de 3
 *   pantalla hermana  `0 de 1 campos ya están verificados`                  → 1 cara de 3
 *   terminal          nombra `vencido` y CALLA las otras dos                → 2 caras de 3
 *
 * Y `resumen.declarados` —computado desde siempre— no lo leía NINGUNA de las tres caras: la
 * tercera vez que un conteo calculado y jamás dibujado señala el defecto (0184 con el `motivo`
 * de la retirada, 0187 con `n_vencidos`/`n_solo_declarados`).
 *
 * ⚠ NO SE PUEDE COMPONER RESTANDO, y eso está MEDIDO: `vencidos` y `declarados` son propiedades
 * que SE SUPERPONEN (una marca `declarado` que caducó es las dos), así que sobre un ledger con UN
 * campo `huecos − vencidos − declarados` da **−1**. `por_motivo` cuenta CLASES y es la única
 * fuente honesta; ver la cabecera de `resumen` en `verificacion.mjs`.
 *
 * LEE LAS DOS FORMAS DEL MISMO NÚMERO, que es la lección del recibo 0193: el contrato del paso 1
 * resuelve `huecos` y la lectura cruda de `resumen()` trae `faltantes`, y `huecos` ES
 * `faltantes.length`. Preguntar por las dos no es tener dos definiciones: es leer el mismo hecho
 * por donde venga.
 *
 * FAIL-CLOSED HACIA LO DECLARADO, como `rastroDeFaltantes` y al revés que `marcaDeHueco`: la
 * cabecera ya AFIRMA que faltan N, así que un resumen sin `por_motivo` dice que no se midió la
 * clase en vez de callarse. Con CERO huecos se calla: no hay nada que componer, y la frase de
 * arriba ya lo dice.
 */
export function desgloseDeResumen(r) {
  if (!r || typeof r !== "object") return "";
  const bruto = Number.isFinite(Number(r.huecos))
    ? Number(r.huecos)
    : (Array.isArray(r.faltantes) ? r.faltantes.length : null);
  if (bruto === 0) return "";
  const cuerpo = desgloseDeClases({ por_motivo: r.por_motivo, n_faltan: bruto });
  if (!cuerpo) return "";
  return `${ROTULO_DESGLOSE_RESUMEN}${bruto == null ? "" : ` (${bruto})`}: ${cuerpo}`;
}

/** Lo que se dice cuando `CAMPOS` no declara qué sostiene ese campo. */
export const SOSTEN_NO_DECLARADO = "";

/**
 * QUÉ SOSTIENE ESTE CAMPO — la única prosa del repo que contesta «¿por qué me estás pidiendo
 * esto?», y la ÚNICA lectura de `CAMPOS[entidad][campo]` que se escribe a mano.
 *
 * `CAMPOS` no es un catálogo de nombres: cada entrada es la CONSECUENCIA de que ese campo sea
 * falso («el interés — sostiene TODO el orden por avalancha»). La terminal la imprime entera al
 * final de `verificar listar` y «Los Huecos» la pone en el renglón de cada hueco; la pantalla
 * hermana (0112) —la ÚLTIMA página antes de ESCRIBIR— no la decía en ningún renglón.
 *
 * NO ES LA LISTA DE TABLEROS, y la diferencia está declarada en el propio dato: `tarjeta.cat`
 * dice «sostiene la comparación entre tarjetas, **y nada más**» mientras `vistasDeSlot` devuelve
 * `[]` a propósito (SPEC-finanzas§CAT-3: ningún cálculo lo consume). `DEPENDENCIAS` nombra al
 * CONSUMIDOR y `CAMPOS` nombra la CONSECUENCIA: una fila que dibuja sólo la primera deja al
 * único campo sin consumidores sin una sola palabra de para qué sirve.
 *
 * FAIL-CLOSED HACIA EL SILENCIO, como `rastroDeContador` y al revés que `rastroDeRetirada`: un
 * campo sin entrada en `CAMPOS` no puede ser un hueco (`slotsVerificables` enumera justamente
 * las claves de `CAMPOS`), así que inventarle un «no se declaró qué sostiene» afirmaría algo
 * sobre una fila que el modelo no produce. El renglón simplemente no lleva la frase.
 */
export function sostenDeCampo({ entidad = null, campo = null } = {}) {
  return CAMPOS[entidad]?.[campo] ?? SOSTEN_NO_DECLARADO;
}

/** Cómo se nombra el hecho. Una sola vez: el plan y el guion que escribe lo comparten. */
export const ROTULO_ACOMPANANTE = "no se escribe solo";

/**
 * ESTE CAMPO NO SE PUEDE ESCRIBIR SOLO (SPEC-finanzas§CAT, recibo 0204).
 *
 * `ACOMPANANTE_DE_CAMPO` declara los campos que llevan un ACOMPAÑANTE obligatorio: hoy
 * `tarjeta.cat`, cuyo supuesto («¿sin IVA? ¿a qué fecha?») es lo que vuelve el número un DATO y
 * no una impresión. Ese hecho lo publica el contrato del paso 1 (`acompanante`), lo ANUNCIA el
 * renglón de «Los Huecos», lo PREGUNTA la pantalla hermana en su renglón y su página de
 * candidatos, y lo pide `ops/verificar.sh` en su carril de TECLEAR.
 *
 * Y NO LO DECÍA NI LA LISTA DONDE SE ELIGE NI EL CARRIL POR EL QUE ESE CAMPO SE CIERRA. MEDIDO
 * el 2026-09-21 sobre una tarjeta con sus seis campos: bloques del plan que nombran su
 * acompañante **0 de 1**, y el bloque del `cat` sale **byte a byte igual** al de `tasa` quitando
 * el ordinal, el nombre del campo y su sostén — o sea que el ÚNICO campo del repo que necesita
 * DOS hechos dibuja la misma cara que uno que necesita uno.
 *
 * Y LA SEGUNDA MITAD ES PEOR: `viaDeSlot` devuelve `señalar` para todo campo señalable ANTES de
 * mirar `presente`, y `cat` es señalable ⇒ su vía es SIEMPRE `señalar`. El carril de teclear de
 * `ops/verificar.sh` —el único que lee las columnas del acompañante— es INALCANZABLE para el
 * único campo que hoy lo tiene, y la rama que SÍ corre (`exec sh ops/dev/senalar-ocr.sh`) no decía
 * una palabra: medido, `sh ops/verificar.sh <n>` sobre el hueco del CAT imprime su campo, su
 * sostén y su vía, y entrega el proceso sin nombrar el supuesto.
 *
 * NO ES COSMÉTICO, y el motivo ya estaba escrito en «Los Huecos» doce líneas arriba de su propio
 * aviso: «anunciarlo antes evita el camino que arranca y muere al final, que es el que hace
 * abandonar la tarea». Acá ese camino es literal: `señalar.mjs` pregunta el supuesto DESPUÉS de
 * rasterizar el PDF, correr el OCR y hacer elegir el candidato; si el capitán no lo tiene a mano,
 * lo que queda es la regla aprendida en `perfiles.json` y el valor sin escribir — la media
 * escritura que §CAT-4 existe para impedir.
 *
 * SE NOMBRA EL CAMPO, NO SE HACE LA PREGUNTA, y es la misma partición anunciar/pedir de «Los
 * Huecos»: acá se ELIGE (¿cuánto cuesta cerrar este hueco?) y la pregunta entera —que mide 62
 * columnas— va donde se escribe. Y se nombra el CAMPO (`cat_supuesto`), jamás la BANDERA
 * (`cat-supuesto`): el repo es explícito en que no son lo mismo.
 *
 * NO SE DICE SI LA FILA YA LO TIENE, y es deliberado: `acompanante_registrado` sale de la FILA y
 * pedirlo acá sería un join nuevo para atenuar un requisito. Declarar el requisito siempre es lo
 * conservador; quien lo AFLOJA sigue siendo `señalar.mjs`, que admite vacío cuando la fila ya lo
 * tiene, y eso se dice donde se pregunta.
 *
 * FAIL-CLOSED HACIA EL SILENCIO, como `sostenDeCampo` y `rastroDeContador`: un campo sin entrada
 * en la tabla no estrena un «éste sí se escribe solo». LEAK-SAFE por construcción: `campo` es un
 * literal de `ACOMPANANTE_DE_CAMPO`, no una lectura de ninguna fila.
 */
export function rastroDeAcompanante({ entidad = null, campo = null } = {}) {
  const comp = acompananteDeCampo(entidad, campo);
  return comp ? `${ROTULO_ACOMPANANTE} — va también ${comp.campo}` : "";
}

/**
 * EL NOMBRE DE «NINGÚN TABLERO LO NECESITA». Vive acá, junto a `RETIRO_SIN_ENTIDAD` y
 * `FALTANTES_SIN_CLASE`, porque es el mismo tipo de token: la palabra con la que una superficie
 * declara una ausencia MEDIDA en vez de dejar un blanco.
 *
 * Nació en «Los Huecos» (recibo 0178) como la clave del CAJÓN de su filtro, y baja acá porque la
 * pantalla hermana lo necesita como DECLARACIÓN y no puede importarlo de allá (`huecos-pantalla`
 * ya importa a `verificar-pantalla`: sería un ciclo). Novena mudanza de esta clase. «Los Huecos»
 * los re-exporta, con test de que son los MISMOS objetos.
 *
 * Se escribe con paréntesis y espacio porque NINGUNA clave de `DEPENDENCIAS` puede tener esa
 * forma, y hay test de que no choca.
 */
export const TABLERO_SIN_TABLERO = "(sin tablero)";

/** Por qué ese renglón está vacío. Sin esta frase el blanco se lee como un cálculo no hecho. */
export const GLOSA_SIN_TABLERO = "ningún tablero lo necesita";

/** Las entidades aplanadas en el orden declarado. Una sola definición del orden. */
function aplanar(porEntidad) {
  return ENTIDADES_VERIFICABLES.flatMap((e) => porEntidad[e] || []);
}

/**
 * TODO lo que `verificar listar` sabe, en un objeto plano.
 *
 * @param porEntidad  entidad → salidas de `estadoDeEntidad` (lo que ya arma el CLI).
 * @param todos       opcional: las mismas filas aplanadas. Se acepta para que el CLI pase LA
 *                    SUYA — así el plan que imprime la terminal y el que emite el JSON no se
 *                    pueden numerar distinto. Sin ella se deriva del orden declarado.
 * @param retiradas   filas de `leerRetiradas` con su entidad. Sólo etiquetas y motivos.
 * @param hoy         ISO `YYYY-MM-DD`. La función es pura: el reloj lo pone el llamador.
 * @param montos      permiso para publicar el valor que lleva adentro un campo CONTADOR. Default
 *                    `false`: el objeto es de categorías y conteos, y el único sitio donde se le
 *                    colaba un valor del modelo era `contador` (ver `contadorPublicable`).
 */
export function estadoEstructurado({ porEntidad = {}, todos = null, retiradas = [], hoy = null, montos = false } = {}) {
  const filas = todos ?? aplanar(porEntidad);
  const r = resumen(filas);
  const plan = planDeHuecos(filas);

  // El NÚMERO de cada campo. Es el mismo que imprime el plan y el que resuelve `plan-item`,
  // porque sale de la MISMA función: una segunda numeración acá escribiría en el campo de al
  // lado. Indexa la lista COMPLETA de campos, no la de huecos — cerrar uno no renumera.
  const slotDe = new Map();
  for (const s of slotsVerificables(filas)) slotDe.set(claveDeHueco(s), s);

  const entidades = filas.map((e) => ({
    entidad: e.entidad,
    etiqueta: e.etiqueta,
    campos: e.campos.map((c) => {
      const slot = slotDe.get(claveDeHueco({ entidad: e.entidad, etiqueta: e.etiqueta, campo: c.campo })) ?? null;
      const estado = estadoDeCampo(c);
      return {
        n: slot?.n ?? null,
        campo: c.campo,
        estado,                                   // uno de ESTADOS_DE_CAMPO — el dato a pintar
        simbolo: SIMBOLO_DE_ESTADO[estado],       // el glifo, para que la pantalla no lo invente
        // `verificado` viaja además del estado porque es la pregunta que decide si actuar, y
        // un consumidor no debería tener que saberse la cascada para contestarla.
        verificado: c.verificado,
        hueco: !c.verificado,
        via: null,                                // lo pega el PLAN más abajo; null si no es hueco
        presente: c.presente,                     // ¿hay valor que atestiguar? MEDIDO, no supuesto
        sin_valor: c.sin_valor,
        marcado: c.marcado,
        fuente: c.fuente,
        verificado_en: c.verificado_en,
        caduca_dias: c.caduca_dias,
        dias_desde: c.dias_desde,
        // De dónde nació la marca. CATEGORÍA de vocabulario cerrado + el período con forma; la
        // `nota` de la que se deriva NO sale de `verificacion.mjs` (es prosa libre del capitán).
        origen: c.origen ?? null,
        origen_periodo: c.origen_periodo ?? null,
        es_contador: c.es_contador,
        // El valor de un contador NO es el guardado: es el guardado menos el tiempo corrido. Lo
        // categórico viaja siempre; el número, sólo con el permiso (`contadorPublicable`).
        contador: contadorPublicable(c.contador, { montos }),
        // Qué se rompe si este campo es falso. Sale de `sostenDeCampo`, la única lectura de
        // `CAMPOS` que se escribe: la pantalla hermana dibuja la MISMA frase sin pasar por acá.
        porque: sostenDeCampo({ entidad: e.entidad, campo: c.campo }) || null,
      };
    }),
  }));

  // La vía de cada hueco la dice el PLAN (es él quien parte en señalar/atestiguar/teclear). Se
  // pega acá para que la lista por entidad y la lista de huecos digan lo mismo del mismo campo.
  const viaDe = new Map(plan.huecos.map((h) => [claveDeHueco(h), h.via]));
  for (const e of entidades) {
    for (const c of e.campos) c.via = viaDe.get(claveDeHueco({ entidad: e.entidad, etiqueta: e.etiqueta, campo: c.campo })) ?? null;
  }

  return {
    version: VERSION_ESTADO,
    hoy,
    resumen: {
      total: r.total,
      verificados: r.verificados,
      vencidos: r.vencidos,
      declarados: r.declarados,
      huecos: r.faltantes.length,
      // DE QUÉ CLASE es cada hueco de la página entera. Viaja por el mismo motivo que el
      // `por_motivo` de `confianza`: `huecos` solo colapsa tres estados que esta misma app
      // distingue campo por campo, y no se puede reconstruir restando (los otros dos conteos
      // se superponen). Aditivo: `VERSION_ESTADO` no se mueve porque no se va ninguna clave.
      por_motivo: r.por_motivo,
      pct: r.pct,
    },
    // Una entidad retirada NO desaparece en silencio: se declara. El mismo criterio que la
    // terminal, que la imprime en su propio renglón.
    retiradas: retiradas.map((x) => ({
      entidad: x.entidad ?? null, etiqueta: x.etiqueta,
      motivo: x.motivo ?? null, retirada_en: x.retirada_en ?? null,
    })),
    entidades,
    // «¿EN QUÉ PUEDO CONFIAR HOY?» — el mismo panel que imprime la terminal, sobre las mismas
    // DEPENDENCIAS. El orden es el de declaración, no uno por mérito: esto no ordena nada.
    //
    // `estado` y `n_evaluados` viajan porque `confiable` SOLO se lee como un verde: una salida
    // cuyas entidades no existen sale `confiable:true` por VACUIDAD (ver `confianzaDeSalida`),
    // y un consumidor que sólo mire ese booleano concluye que puede actuar sobre un número que
    // nadie midió. Acá NO se decide nada nuevo: el juez es `estadoDeConfianza`.
    confianza: Object.keys(DEPENDENCIAS).map((nombre) => {
      const c = confianzaDeSalida(nombre, porEntidad);
      return {
        salida: nombre,
        confiable: c.confiable,
        estado: estadoDeConfianza(c),
        n_evaluados: c.n_evaluados,
        n_faltan: c.n_faltan,
        n_vencidos: c.n_vencidos,
        n_solo_declarados: c.n_solo_declarados,
        // DE QUÉ CLASE es cada faltante. Viaja porque `n_faltan` solo colapsa tres estados que
        // esta misma app distingue campo por campo (`rastroDeFaltantes`, recibo 0187).
        por_motivo: c.por_motivo,
        faltan: c.faltan,
      };
    }),
    plan: {
      total_slots: plan.total_slots,
      n_senalables: plan.senalables.length,
      n_atestiguables: plan.atestiguables.length,
      n_tecleables: plan.tecleables.length,
      huecos: plan.huecos.map((h) => ({
        n: h.n,
        entidad: h.entidad,
        etiqueta: h.etiqueta,
        campo: h.campo,
        via: h.via,
        estado: h.estado,
        motivo: h.motivo,
        presente: h.presente,
        sin_valor: h.sin_valor,
        fuentes: h.fuentes,          // null ⇒ el par no tiene tabla: no se sugiere ninguna
        elegir: h.elegir,            // true ⇒ la fuente la elige el capitán, SIN default
        subcomando: h.subcomando,
        comando: h.comando,          // la línea corta, la MISMA que el plan imprime
        // El campo que no se puede escribir solo (SPEC-finanzas§CAT). La pantalla pregunta lo
        // que el plan le DICE que pregunte, igual que `ops/verificar.sh`.
        acompanante: acompananteDeCampo(h.entidad, h.campo),
        porque: sostenDeCampo(h) || null,
      })),
    },
  };
}
