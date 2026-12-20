// The ONE way to tell a person a date: «9 oct», «octubre 2026». Pure.
// What comes out here is read; a file name, a key or an internal timestamp keeps its `YYYY-MM-DD` form and
// does not pass through. Anything that is not exactly a date (or a date with a time) comes back as it was,
// so «2026-03-01.pdf» is never cut to «1 mar» and an impossible day is never invented.

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const DIA = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const MES = /^(\d{4})-(\d{2})$/;
const mesValido = (n) => n >= 1 && n <= 12;
const diaValido = (a, m, d) => mesValido(m) && d >= 1 && d <= new Date(Date.UTC(a, m, 0)).getUTCDate();

function partes(f) {
  const m = DIA.exec(String(f ?? ""));
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return diaValido(a, mes, d) ? { a: m[1], mes, d } : null;
}

/** `2026-10-09` → «9 oct». */
export function fechaCorta(f) {
  const p = partes(f);
  return p ? `${p.d} ${MESES_CORTOS[p.mes - 1]}` : String(f ?? "");
}

/** `2026-10-09` → «9 oct 2026»: where the year identifies the date (history, confirmations). */
export function fechaConAnio(f) {
  const p = partes(f);
  return p ? `${p.d} ${MESES_CORTOS[p.mes - 1]} ${p.a}` : String(f ?? "");
}

/** `2026-10-09 14:05` (a local time already) → «9 oct 2026, 14:05»; a bare day has no hour. */
export function fechaYHora(f) {
  const p = partes(f);
  if (!p) return String(f ?? "");
  const hora = /[T ](\d{2}:\d{2})/.exec(String(f))?.[1];
  return `${p.d} ${MESES_CORTOS[p.mes - 1]} ${p.a}${hora ? `, ${hora}` : ""}`;
}

/** A value that may be a day or a month (a field's current value): the date in words, anything else as it was. */
export function fechaOMes(v) {
  return partes(v) ? fechaConAnio(v) : MES.test(String(v ?? "")) ? mesLargo(v) : String(v ?? "");
}

/** `2026-10-09` → «9 de octubre de 2026»: the `title=` help text of a date. */
export function fechaLarga(f) {
  const p = partes(f);
  return p ? `${p.d} de ${MESES[p.mes - 1]} de ${p.a}` : String(f ?? "");
}

function parteDeMes(mes) {
  const m = MES.exec(String(mes ?? ""));
  return m && mesValido(Number(m[2])) ? { a: m[1], i: Number(m[2]) - 1 } : null;
}

/** `2026-10` → «oct 2026». */
export function mesCorto(mes) {
  const p = parteDeMes(mes);
  return p ? `${MESES_CORTOS[p.i]} ${p.a}` : String(mes ?? "");
}

/** `2026-10` → «octubre 2026». */
export function mesLargo(mes) {
  const p = parteDeMes(mes);
  return p ? `${MESES[p.i]} ${p.a}` : String(mes ?? "");
}

/** `2026-10` → «oct»: the axis label of a chart, where the year is clear from the context. */
export function nombreCortoDelMes(mes) {
  const p = parteDeMes(mes);
  return p ? MESES_CORTOS[p.i] : String(mes ?? "");
}

/** `2026-10` → «octubre»: the month alone, when the year is clear from the context. */
export function nombreDelMes(mes) {
  const p = parteDeMes(mes);
  return p ? MESES[p.i] : String(mes ?? "");
}
