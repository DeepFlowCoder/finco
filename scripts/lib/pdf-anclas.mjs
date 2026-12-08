// pdf-anclas — aprender DÓNDE está un dato a partir de un señalamiento del titular.
//
// IDEA (del titular): en vez de que el agente adivine el vocabulario de cada banco, el
// documento se le muestra a QUIEN SÍ PUEDE LEERLO, él señala una vez, y el sistema
// aprende la regla. El agente nunca ve ni el candidato ni la elección ni el valor.
//
// LO QUE SE APRENDE NO ES UNA COORDENADA. Una coordenada se rompe el mes que viene
// cuando el banco mueva la tabla medio centímetro. Se aprende ANCLA + RELACIÓN:
//
//   { campo: "tasa_ordinaria",
//     ancla: "tasa de interes anual ordinaria",   ← texto que el banco imprime siempre
//     relacion: "misma-fila-derecha",
//     tipo: "PORCENTAJE" }
//
// Esa regla se vuelve a resolver sola cada mes, y es lo que hace que el segundo estado
// de cuenta salga gratis.
//
// LEAK RULE: el ancla viaja a `perfiles.json`, que SÍ se trackea. Por eso `anclaEsSegura`
// rechaza cualquier ancla con corridas de 4+ dígitos o que dispare los recognizers del
// gate — leak-safe por construcción, no porque alguien se acuerde de revisar.
//
// LA ÚNICA COSA QUE NO CUENTA COMO CORRIDA DE DÍGITOS ES UN AÑO, y se DEMUESTRA que lo es
// (`anioDeFecha`): tercer componente de una fecha entera, con día y mes reales y valor en el
// calendario. No es una excepción por emisor ni un umbral más bajo — el umbral sigue en 4.
// Ver `anclaEsSegura` abajo y SPEC-finanzas§señalar-A4.
//
// Y EL LÍMITE DE ESE «leak-safe», MEDIDO Y DECLARADO (§señalar-A5): los recognizers del gate
// atajan CLABE / RFC / CURP / tarjeta / cuenta / credenciales. **NO tienen clase de NOMBRE DE
// PERSONA.** Sobre los 9 estados de amex, 10 de las 11 anclas de tipo FECHA traen el nombre
// del titular, porque esas filas son la cabecera que el banco repite en cada hoja. Así que
// «un ancla es publicable por construcción» vale para identificadores NUMÉRICOS y no para un
// nombre: hoy lo único que impide que uno entre a `perfiles.json` es que esas anclas caen en
// varias filas y `resolverRegla` las rechaza por ambiguas — y eso es una propiedad de ESTE
// corpus, no un guard. Agregar la clase es decisión del capitán (FC decisión 6).

import { agruparFilas, formaToken, parsePorcentaje, parseImporteACentavos } from "./pdf-estado.mjs";
import { scanLine } from "./finance-recognizers.mjs";

/** Fecha completa en las formas que imprimen los estados MX. */
const RE_FECHA = /^(\d{1,2})[/\-.](\d{1,2}|[A-Za-z]{3,})[/\-.](\d{2,4})$/;

const MESES = {
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
  jan: 1, apr: 4, aug: 8, dec: 12,
};

/** Token → tipo reconocido para señalamiento, o null. */
export function tipoDeToken(t) {
  if (RE_FECHA.test(t)) return "FECHA";
  const f = formaToken(t);
  return f === "PORCENTAJE" || f === "IMPORTE" ? f : null;
}

/** `15/JUL/2026` → {dia, mes, anio}. Devuelve null si no parsea. */
export function parseFecha(t) {
  const m = RE_FECHA.exec(String(t).trim());
  if (!m) return null;
  const dia = Number(m[1]);
  let mes = Number(m[2]);
  if (Number.isNaN(mes)) mes = MESES[String(m[2]).slice(0, 3).toLowerCase()] ?? NaN;
  let anio = Number(m[3]);
  if (anio < 100) anio += 2000;
  if (!Number.isInteger(dia) || dia < 1 || dia > 31 || !Number.isInteger(mes) || mes < 1 || mes > 12) return null;
  return { dia, mes, anio };
}

/** Normaliza texto para usarlo como ancla estable: sin acentos, minúsculas, sin dígitos. */
export function normalizarAncla(s) {
  return String(s)
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[0-9$%,.:()/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Años que se aceptan COMO AÑO. No es un rango calibrado contra los documentos de hoy
 * (2026 no está ni cerca de ninguno de los dos bordes, que es la prueba de que no lo es):
 * es un hecho del CALENDARIO, y existe para que `15/07/8347` —una fecha por su forma, un
 * folio por su contenido— siga cayendo del lado del folio.
 */
export const RANGO_ANIO_PLAUSIBLE = [1900, 2199];

/**
 * EL AÑO DE UNA FECHA COMPLETA, o null. **La pregunta que contesta esta función es la que
 * separa un año de un folio**, y la contesta por ESTRUCTURA, no por longitud.
 *
 * Un año no es «cuatro dígitos»: es el TERCER COMPONENTE de un token que ya es una fecha
 * entera —día 1-31, mes 1-12 (eso lo valida `parseFecha`, donde ya vivía), con los dos
 * separadores que el banco imprime— y cuyo valor cae en el calendario. Un folio no tiene
 * nada de eso: es una corrida de dígitos suelta.
 *
 * Se usa la MISMA `RE_FECHA` que `tipoDeToken`: una etiqueta, dos preguntas. Un token con
 * basura pegada (`15/JUL/2026,`) no es FECHA para el lector, así que tampoco lo es acá —
 * ensanchar la forma de la fecha SÓLO para este guard sería la segunda definición del mismo
 * hecho, y la que se quede atrás es la que un día acepta un folio.
 */
export function anioDeFecha(token) {
  const t = String(token ?? "");
  const m = RE_FECHA.exec(t);
  if (!m) return null;
  if (!parseFecha(t)) return null;                   // día y mes reales, no sólo con forma
  if (m[3].length !== 4) return null;                // un año de 2 dígitos no es una corrida de 4
  const anio = Number(m[3]);
  if (anio < RANGO_ANIO_PLAUSIBLE[0] || anio > RANGO_ANIO_PLAUSIBLE[1]) return null;
  return m[3];
}

/**
 * El mismo texto, sin los AÑOS de sus fechas completas. TOKEN POR TOKEN.
 *
 * Se borra por token entero y se reemplaza por nada dentro de ese token, así que **no puede
 * pegar dos corridas de dígitos vecinas** y convertir dos folios cortos en uno largo. Todo
 * lo que no es una fecha completa vuelve INTACTO — incluidos el día y el mes de la propia
 * fecha, que siguen bajo el guard (son 1-2 dígitos: no lo disparan, y no se los exime).
 */
export function sinAniosDeFecha(texto) {
  return String(texto ?? "").split(/(\s+)/).map((t) => {
    const anio = anioDeFecha(t);
    // `RE_FECHA` está anclada con `$`: el año son los últimos caracteres del token.
    return anio ? t.slice(0, t.length - anio.length) : t;
  }).join("");
}

/**
 * ¿Es seguro trackear este ancla?
 * Fail-closed: ante cualquier duda, NO. El ancla va a un archivo del repo.
 *
 * EL AÑO DE UNA FECHA NO ES UN FOLIO (decisión del titular, 2026-09-16; §señalar-A4). La corrida
 * de dígitos se juzga sobre el texto SIN los años de las fechas completas, y eso NO es aflojar
 * el guard: el umbral sigue en 4, no hay excepción por emisor, y lo único que deja de contar
 * como identificador es un año DEMOSTRADO como tal por `anioDeFecha`. Un `1234` suelto, un
 * folio de 8 dígitos, o un `15/13/2026` (que no es una fecha) siguen rechazados — y un folio en
 * la MISMA fila que una fecha también, que es el caso que importa.
 *
 * LOS RECOGNIZERS CORREN SOBRE EL TEXTO ORIGINAL, sin excisión. Nada se le quita al gate antes
 * de que mire: si se le pasara el texto ya recortado, la excisión se volvería una vía para
 * partir una CLABE o un número de cuenta en pedazos que ya no matchean.
 */
export function anclaEsSegura(ancla) {
  const motivos = [];
  const a = String(ancla || "");
  if (a.trim().length < 4) motivos.push("ancla-demasiado-corta");
  if (/\d{4,}/.test(sinAniosDeFecha(a))) motivos.push("corrida-de-digitos");
  const cats = scanLine(a);
  if (cats.length) motivos.push(...new Set(cats));
  return { ok: motivos.length === 0, motivos: [...new Set(motivos)] };
}

/**
 * Candidatos de un tipo, con el texto de su fila como contexto.
 * Esto es lo que se le MUESTRA AL TITULAR numerado. Nunca sale del repo ni llega al agente.
 */
export function candidatos(paginas, tipo) {
  const out = [];
  for (const pg of paginas) {
    agruparFilas(pg.palabras).forEach((fila, idx) => {
      const toks = fila.map((w) => w.texto);
      toks.forEach((t, i) => {
        if (tipoDeToken(t) !== tipo) return;
        const contexto = toks.filter((_, j) => j !== i).join(" ").trim();
        out.push({
          pagina: pg.numero,
          fila: idx + 1,
          valor: t,
          i,
          // Confianza de la palabra QUE VA A SER EL VALOR (sólo la trae el camino OCR).
          // Acá es donde una lectura se convierte en un número del modelo: si el dato de
          // cuánto dudó la máquina no viaja hasta este punto, no viaja a ninguna parte.
          conf: fila[i]?.conf ?? null,
          contexto,
          ancla: normalizarAncla(contexto),
          // ¿el valor está a la derecha del grueso del texto, o a la izquierda?
          relacion: i > toks.findIndex((x) => formaToken(x) === "TXT") ? "misma-fila-derecha" : "misma-fila-izquierda",
        });
      });
    });
  }
  return out;
}

/** Un candidato elegido → la regla reusable que se guarda en el perfil. */
export function derivarRegla(campo, candidato) {
  // La revisión corre sobre la FILA CRUDA, no sobre el ancla normalizada.
  // `normalizarAncla` borra los dígitos, así que revisar el ancla ya normalizada era un
  // guard que no podía fallar nunca. Lo que hay que decidir es si esa FILA es un lugar
  // seguro donde anclar — si contiene un identificador, se elige otra fila.
  const crudo = anclaEsSegura(candidato.contexto);
  if (!crudo.ok) return { ok: false, motivos: crudo.motivos };

  // Y además el ancla normalizada, como defensa en profundidad (nombres no llevan dígitos).
  const ancla = candidato.ancla;
  const seg = anclaEsSegura(ancla);
  if (!seg.ok) return { ok: false, motivos: seg.motivos };
  return {
    ok: true,
    regla: {
      campo,
      ancla,
      relacion: candidato.relacion,
      tipo: tipoDeToken(candidato.valor),
      aprendida_de: { pagina: candidato.pagina },   // sólo la página: diagnóstico, no coordenada
    },
  };
}

/**
 * Re-aplica una regla a un documento (el del mes que viene, o el de otro periodo).
 * Devuelve TODAS las coincidencias: si hay más de una, es AMBIGUO y no se elige al azar.
 */
export function resolverRegla(paginas, regla) {
  const hits = [];
  for (const pg of paginas) {
    for (const fila of agruparFilas(pg.palabras)) {
      const toks = fila.map((w) => w.texto);
      const ancla = normalizarAncla(toks.filter((t) => formaToken(t) === "TXT").join(" "));
      // La comparación es EN UNA SOLA DIRECCIÓN: la fila tiene que CONTENER el ancla.
      // Bidireccional era un error: un ancla larga ("tasa de interes anual por credito")
      // encajaba dentro de sí misma Y contenía las cortas ("por credito") de las filas
      // vecinas, así que un señalamiento correcto se declaraba ambiguo y se rechazaba.
      if (!ancla.includes(regla.ancla)) continue;
      const idxs = toks.map((t, i) => [t, i]).filter(([t]) => tipoDeToken(t) === regla.tipo);
      if (idxs.length === 0) continue;
      const elegido = regla.relacion === "misma-fila-izquierda" ? idxs[0] : idxs[idxs.length - 1];
      hits.push({ pagina: pg.numero, valor: elegido[0] });
    }
  }
  if (hits.length === 0) return { ok: false, motivo: "ancla-no-encontrada" };
  if (hits.length > 1) return { ok: false, motivo: "ancla-ambigua", n: hits.length };
  return { ok: true, valor: hits[0].valor, pagina: hits[0].pagina };
}

/** Valor textual → el número que se guarda en el modelo, según el campo. */
export function valorParaModelo(campo, valorTexto) {
  const tipo = tipoDeToken(valorTexto);
  if (tipo === "PORCENTAJE") return parsePorcentaje(valorTexto);
  if (tipo === "FECHA") return parseFecha(valorTexto)?.dia ?? null;
  // IMPORTE — el saldo de una CUENTA CORRIENTE (SPEC-F1§A2). Devuelve PESOS, no centavos:
  // es lo que consume `set-cuenta --saldo <MXN>` aguas abajo. El redondeo va por
  // `parseImporteACentavos` (entero de centavos) y recién ahí se divide, así que
  // "1,234.56" → 123456 → 1234.56 sin pasar nunca por un float intermedio.
  if (tipo === "IMPORTE") {
    const c = parseImporteACentavos(valorTexto);
    return c == null ? null : c / 100;
  }
  return null;
}

/** Un id de emisor válido: minúsculas, dígitos y guiones. Sin espacios ni acentos. */
export const RE_EMISOR = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * Guarda la regla de un campo bajo su emisor, y DICE qué reemplazó.
 *
 * EL BUG QUE ARREGLA (2026-08-08): esto vivía inline en el CLI y hacía
 *
 *     const emisor = args.emisor || "sin-emisor";
 *     reglas = reglas.filter((x) => x.campo !== campo);   // ← pisa, sin avisar
 *
 * Con `--emisor` omitido, TODO caía en la bolsa `"sin-emisor"` y cada regla nueva de
 * `tasa` borraba la del emisor anterior: señalabas Santander, después BBVA, y la de
 * Santander desaparecía en silencio. El mes siguiente el sistema leía el estado de
 * Santander con el ancla de BBVA — un valor equivocado, con sello de verificado.
 *
 * Dos cambios: el emisor es OBLIGATORIO y validado (no hay bolsa default donde
 * mezclar), y el reemplazo se REPORTA. Reemplazar está bien —así se corrige un ancla
 * mal elegida—; hacerlo callado no.
 *
 * Función pura: devuelve un perfil nuevo, no muta el que recibe.
 */
/**
 * LOS CUATRO GUARDS DE UN SEÑALAMIENTO, EN ORDEN, COMO UNA SOLA FUNCIÓN PURA.
 *
 * POR QUÉ EXISTE. Esta secuencia vivía escrita a mano en el cuerpo de `scripts/señalar.mjs`, y
 * mientras hubo una sola superficie eso alcanzaba. Desde que el capitán puede señalar TAMBIÉN
 * desde la página local (`--verificar`), la secuencia tendría que existir dos veces — y dos
 * jueces del mismo hecho terminan discrepando. El que se quede atrás es el que un día acepta
 * una regla que no se re-resuelve, y esa regla lee el estado del mes que viene en el lugar
 * equivocado: un valor falso con sello de "salió del documento".
 *
 * El orden NO es cosmético, y cada paso rechaza por su cuenta:
 *   1. `derivarRegla` — ¿esa FILA es un lugar seguro donde anclar? (fila cruda Y ancla
 *      normalizada; el ancla viaja a `perfiles.json`, que SÍ se trackea);
 *   2. `resolverRegla` sobre el MISMO documento — aprender algo que no se puede re-resolver es
 *      peor que no aprender nada, y un ancla ambigua no se desempata al azar;
 *   3. el valor re-resuelto tiene que ser EL MISMO que el elegido — si la regla cae en otro
 *      número del documento, no describe lo que el capitán señaló;
 *   4. `valorParaModelo` + `upsertRegla` — el valor tiene que ser convertible y el emisor
 *      válido (sin bolsa default donde una regla pise la de otro banco).
 *
 * LEAK-SAFE HACIA EL AGENTE, no hacia el capitán: `valor` y `regla.ancla` viajan en la salida
 * porque quien llama los necesita para escribir. Lo que NO puede pasar es que el llamador los
 * imprima por su stdout; eso es contrato del llamador, y los dos que existen lo cumplen.
 *
 * PURA: sin `fs`, sin red, sin reloj. `perfiles` no se muta (`upsertRegla` devuelve otro).
 */
export function planDeSenalamiento({ campo, elegido, paginas, perfiles, emisor } = {}) {
  const d = derivarRegla(campo, elegido);
  if (!d.ok) return { ok: false, motivo: "ancla-no-trackeable", motivos: d.motivos };
  const r = resolverRegla(paginas, d.regla);
  if (!r.ok) return { ok: false, motivo: r.motivo, n: r.n ?? null, regla: d.regla };
  if (r.valor !== elegido.valor) return { ok: false, motivo: "regla-cae-en-otro-valor", regla: d.regla };
  const valor = valorParaModelo(campo, elegido.valor);
  if (valor == null) return { ok: false, motivo: "valor-no-convertible", regla: d.regla };
  const up = upsertRegla(perfiles, emisor, d.regla);
  if (!up.ok) return { ok: false, motivo: up.motivo, regla: d.regla };
  return {
    ok: true,
    regla: d.regla,
    valor,
    perfiles: up.perfiles,
    reemplazada: up.reemplazada,
    otros_emisores_con_el_campo: up.otros_emisores_con_el_campo,
  };
}

export function upsertRegla(perfiles, emisor, regla) {
  if (typeof emisor !== "string" || !RE_EMISOR.test(emisor)) {
    return { ok: false, motivo: "emisor-invalido" };
  }
  if (!regla || typeof regla.campo !== "string" || !regla.campo) {
    return { ok: false, motivo: "regla-invalida" };
  }
  const base = perfiles && typeof perfiles === "object" ? perfiles : {};
  const emisores = { ...(base.emisores || {}) };
  const previas = emisores[emisor]?.reglas || [];
  const reemplazada = previas.find((x) => x.campo === regla.campo) || null;
  emisores[emisor] = {
    ...(emisores[emisor] || {}),
    reglas: [...previas.filter((x) => x.campo !== regla.campo), regla],
  };
  return {
    ok: true,
    perfiles: { ...base, version: base.version ?? 1, emisores },
    reemplazada,
    // cuántos OTROS emisores ya tienen regla para este mismo campo: si es > 0 y el
    // usuario creía estar sobrescribiendo, la señal de que son bolsas separadas
    otros_emisores_con_el_campo: Object.entries(emisores)
      .filter(([k, v]) => k !== emisor && (v.reglas || []).some((x) => x.campo === regla.campo))
      .map(([k]) => k),
  };
}
