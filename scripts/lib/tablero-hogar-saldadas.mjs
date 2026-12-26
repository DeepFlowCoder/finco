// tablero-hogar-saldadas — la línea de avance de «Deuda por cuenta»: cuántas deudas ya quedaron
// saldadas y cuánto va pagado de la siguiente. PURA: el dato lo cuenta `deudas-saldadas.mjs`.
import { esc } from "./pagina-local.mjs";
import { MOTIVOS_DE_AVANCE } from "./deudas-saldadas.mjs";

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Sin deudas saldadas ni siguiente no dibuja nada. El porcentaje se calcula de montos: sin montos
 * (el teléfono) sólo viaja el conteo y el nombre de la siguiente.
 */
export function avanceDeDeuda(p, { montos = true } = {}) {
  if (!p || (!p.n_saldadas && !p.siguiente)) return "";
  const partes = [];
  if (p.n_saldadas) {
    partes.push(`<b>${plural(p.n_saldadas, "deuda saldada", "deudas saldadas")}</b> de ${p.n_saldadas + p.n_quedan}: ${esc(p.saldadas.map((x) => x.etiqueta).join(" · "))}`);
  }
  const s = p.siguiente;
  if (s && montos) {
    partes.push(s.pagado_pct != null
      ? `De la siguiente, ${esc(s.etiqueta)}, ya pagaste el <b>${esc(s.pagado_pct)} %</b> de lo más alto que registraste`
      : `De la siguiente, ${esc(s.etiqueta)}: ${esc(MOTIVOS_DE_AVANCE[s.motivo] ?? s.motivo)}`);
  }
  return partes.length ? `<p class="apunte avance-deuda" data-avance="deuda">${partes.join(". ")}.</p>` : "";
}
