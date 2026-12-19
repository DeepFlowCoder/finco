// fecha-palabras — la ÚNICA forma de decirle una fecha a una persona: «9 oct», «octubre 2026».
//
// PURA. Lo que sale de acá es lo que se LEE; un nombre de archivo, una clave o una marca de tiempo
// interna conservan su forma `AAAA-MM-DD` y no pasan por aquí. Lo que no tiene forma de fecha vuelve
// tal cual: nunca un blanco ni un día inventado.

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const DIA = /^(\d{4})-(\d{2})-(\d{2})/;
const MES = /^(\d{4})-(\d{2})$/;
const mesValido = (n) => n >= 1 && n <= 12;

/** `2026-10-09` → «9 oct». */
export function fechaCorta(f) {
  const m = DIA.exec(String(f ?? ""));
  if (!m || !mesValido(Number(m[2]))) return String(f ?? "");
  return `${Number(m[3])} ${MESES_CORTOS[Number(m[2]) - 1]}`;
}

/** `2026-10-09` → «9 de octubre de 2026» (el texto de ayuda de una fecha: su `title=`). */
export function fechaLarga(f) {
  const m = DIA.exec(String(f ?? ""));
  if (!m || !mesValido(Number(m[2]))) return String(f ?? "");
  return `${Number(m[3])} de ${MESES[Number(m[2]) - 1]} de ${m[1]}`;
}

/** `2026-10` → «oct 2026». */
export function mesCorto(mes) {
  const m = MES.exec(String(mes ?? ""));
  if (!m || !mesValido(Number(m[2]))) return String(mes ?? "");
  return `${MESES_CORTOS[Number(m[2]) - 1]} ${m[1]}`;
}

/** `2026-10` → «octubre 2026». */
export function mesLargo(mes) {
  const m = MES.exec(String(mes ?? ""));
  if (!m || !mesValido(Number(m[2]))) return String(mes ?? "");
  return `${MESES[Number(m[2]) - 1]} ${m[1]}`;
}

/** `2026-10` → «octubre»: el mes cuando el año ya se sabe por el contexto. */
export function nombreDelMes(mes) {
  const m = MES.exec(String(mes ?? ""));
  if (!m || !mesValido(Number(m[2]))) return String(mes ?? "");
  return MESES[Number(m[2]) - 1];
}
