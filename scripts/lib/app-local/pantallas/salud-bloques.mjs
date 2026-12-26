// Vista pura: fechas, conteos y veredictos ya decididos. Sin cifras de dinero ni números de cuenta.
import { esc, panel } from "../../pagina-local.mjs";
import { fechaCorta, mesCorto, nombreDeCategoria } from "../../nombres-del-hogar.mjs";
import { horaLocal } from "../../fecha-local.mjs";
import { fechaYHora } from "../../fecha-palabras.mjs";
import { aniosDeCuenta } from "../../cobertura-pagina.mjs";
import { SIMBOLO_ESTADO, GLOSA_ESTADO, pctTexto } from "../../cobertura-declarada.mjs";


export const CSS_SALUD = `
.sal-hoja{min-width:0}
.sal-hoja p,.sal-hoja ul{margin:0}
.sal-hoja .k-glosa,.sal-hoja .k-ceja{font-size:13px}
.sal-nota{font-size:13px;color:var(--t-suave)}
.sal-aviso{padding:12px 16px;border:1px solid var(--t-ojo);border-radius:10px;background:var(--t-bg)}
.sal-cuentas{list-style:none;padding:0;display:flex;flex-direction:column;gap:0}
.sal-cuentas>li{padding:16px 0;border-top:1px solid var(--t-linea);display:flex;flex-direction:column;gap:6px}
.sal-cuentas>li:first-child{border-top:0;padding-top:0}
.sal-cuentas>li:last-child{padding-bottom:0}
.sal-cuenta{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:4px 12px}
.sal-cuenta h4{margin:0;font-size:var(--t-md)}
.sal-pendiente{font-weight:600;color:var(--t-tinta)}
.sal-tabla{overflow-x:auto;max-width:100%;min-width:0}
.sal-hoja table{width:100%;border-collapse:collapse;font-size:14px;margin:0}
.sal-hoja caption{text-align:left;padding:8px 0;font-size:15px;font-weight:600;color:var(--t-tinta)}
.sal-hoja th,.sal-hoja td{padding:10px 12px;text-align:left;border-bottom:1px solid var(--t-linea);color:var(--t-tinta)}
.sal-hoja th{font-size:13px;font-weight:600;background:var(--t-bg)}
.sal-mapa{min-width:620px;table-layout:fixed}
.sal-mapa th,.sal-mapa td{text-align:center;padding:10px 4px}
.sal-mapa th:first-child{width:60px}
.sal-hoja .sal-pliego{margin:0;border:0;border-top:1px solid var(--t-linea);border-radius:0;background:transparent}
.sal-pliego summary{display:flex;align-items:center;min-height:44px;padding:8px 0;color:var(--t-acento);font-weight:600;cursor:pointer}
.sal-leyenda{display:flex;flex-wrap:wrap;gap:4px 16px;list-style:none;padding:0;font-size:13px;color:var(--t-suave)}
.sal-sistema{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:10px 16px;margin:0;font-size:14px}
.sal-sistema dt{font-weight:600}.sal-sistema dd{margin:0}
@media(max-width:760px){.sal-sistema{grid-template-columns:minmax(0,1fr);gap:4px}.sal-sistema dd{margin-bottom:12px}}
`.trim();

const falta = (s) => `<p class="sal-aviso">⊘ ${esc(s)}</p>`;
const meses = (xs) => xs.map((m) => esc(mesCorto(m))).join(" · ");

/** «Qué estados te faltan» (FIC-101: arriba de Tus estados de cuenta; faltantes y vencidos primero, recibo 0375). */
export function bloqueFaltantes(s) {
  const d = s.descargas;
  const ciego = !s.ledger_leido ? falta("No se pudo leer el libro. Puedes ver qué falta bajar en disco, pero no confirmar lo cargado ni predecir cortes sin registrar.") : "";
  let cuerpo;
  if (!d) cuerpo = falta("No se pudo leer la carpeta de estados. No se puede decir cuáles faltan.");
  else if (!d.filas.length) cuerpo = falta("Todavía no hay cuentas con estados reconocibles ni tarjetas o cuentas con carpeta en tu registro.");
  else cuerpo = `<p><b>${d.total.nFaltan || d.total.nVencidos ? `${d.total.nFaltan} estados por bajar · ${d.total.nVencidos} vencidos` : "Nada por bajar"}</b></p>`
    + `<p class="sal-nota">Vencido: el corte pasó hace ${d.graciaDias} días o más y el estado sigue sin bajar. Una tarjeta o cuenta de tu registro sin ningún estado aparece con el primero que se le pide: el más reciente que ya publicó su banco.</p>`
    + `<ul class="sal-cuentas">${d.filas.map((f) => {
      const pendientes = f.faltan.filter((m) => !f.vencidos.some((v) => v.periodo === m));
      // D3 (recibo 0426): sin ningún estado, su único mes es el PRIMERO, y se dice así (0421).
      // Sin día de corte el mes sale de la COTA del cierre de mes: se admite que el siguiente pudo llegar.
      const primero = f.sin_estados && f.faltan.length ? `Falta su primer estado (${esc(mesCorto(f.faltan[0]))}${!f.corteConocido && f.siguiente ? `, o ${esc(mesCorto(f.siguiente.periodo))} si ya te llegó` : ""}).` : null;
      return `<li data-sin-estados="${f.sin_estados ? "si" : "no"}"><div class="sal-cuenta"><h4>${esc(f.cuenta)}</h4><span class="sal-pendiente">${f.nVencidos ? `⚠ ${f.nVencidos} vencidos` : primero ? "Sin ningún estado" : f.nFaltan ? "Falta descargar" : "Nada por bajar"}</span></div>`
        + (primero ? `<p>${primero}</p>` : "")
        + (f.vencidos.length ? `<p><b>Vencidos:</b> ${f.vencidos.map((v) => `${esc(mesCorto(v.periodo))} (cortó el ${esc(fechaCorta(v.corte))})`).join(" · ")}</p>` : "")
        + (pendientes.length && !primero ? `<p><b>Falta bajar:</b> ${meses(pendientes)}</p>` : "")
        + `<p>Próximo estado: ${f.proximo ? `<b>${esc(fechaCorta(f.proximo))}</b>${f.diasAProximo === 0 ? " · hoy" : ` · en ${f.diasAProximo} días`}` : "⊘ sin fecha: día de corte no establecido"}.</p>`
        + (f.siguiente ? `<p class="sal-nota">${esc(mesCorto(f.siguiente.periodo))} aún no es exigible; se espera desde ${esc(fechaCorta(f.siguiente.desde))}.</p>` : "") + `</li>`;
    }).join("")}</ul>`;
  return panel("Qué estados te faltan", "Descarga los pendientes en el portal de tu banco", ciego + cuerpo
    + (s.en_bandeja == null ? "" : `<p class="sal-nota">${s.en_bandeja} documentos en la bandeja, todavía sin asignar a una cuenta.</p>`));
}

/** «Cuenta por mes»: el mapa de cobertura, el mismo juez de `cobertura-declarada`. */
export function bloqueCobertura(s) {
  const d = s.cobertura;
  if (!d.conocida) return panel("Cuenta por mes", "Cobertura", falta("No se pudo observar la cobertura. Un hueco no es un mes sin movimientos."));
  const vacias = d.nSinEstados ? ` · ${d.nSinEstados} ${d.nSinEstados === 1 ? "cuenta" : "cuentas"} sin ningún estado` : "";
  const resumen = s.ledger_leido ? `<p>${d.cargados} de ${d.exigibles} meses exigibles cargados · ${pctTexto(d)} · ${d.enDisco} en disco sin cargar${vacias}.</p>`
    : falta("Sin libro: porcentaje de carga sin decir. En disco no significa sin cargar.");
  const mapas = d.cuentas.map((c) => `<details class="sal-pliego"><summary>${esc(c.cuenta)}</summary><div class="tabla sal-tabla">`
    + `<table class="sal-mapa"><caption>${esc(c.cuenta)} · meses exigibles</caption><thead><tr><th scope="col">Año</th>${Array.from({ length: 12 }, (_, i) => `<th scope="col">${esc(mesCorto(`2000-${String(i + 1).padStart(2, "0")}`).split(" ")[0])}</th>`).join("")}</tr></thead><tbody>`
    + aniosDeCuenta(c.filas).map((a) => `<tr><th scope="row">${esc(a.anio)}</th>${a.celdas.map((f) => `<td${f.estado ? ` aria-label="${esc(s.ledger_leido ? GLOSA_ESTADO[f.estado] : f.estado === "falta" ? GLOSA_ESTADO.falta : "En disco; carga sin comprobar")}"` : ""}>${f.estado ? s.ledger_leido ? SIMBOLO_ESTADO[f.estado] : f.estado === "falta" ? "?" : "◌" : ""}</td>`).join("")}</tr>`).join("")
    + `</tbody></table></div></details>`).join("");
  return panel("Cuenta por mes", "Abre una cuenta para ver su mapa", resumen
    + `<ul class="sal-leyenda"><li>✓ Cargado</li><li>⚠ En disco sin cargar</li><li>? Falta bajar</li><li>◌ Carga sin comprobar</li><li>En blanco: fuera del periodo exigible</li></ul>`
    + mapas + `<p class="sal-nota">${d.sinPeriodo} archivos sin mes reconocido · ${d.huerfanos} estados cargados sin archivo en disco. La legibilidad de los PDF no se mide aquí.</p>`);
}

const VEREDICTOS = { cuadra: "✓ Cuadra", rota: "⚠ No cuadra", tipificado: "◌ Diferencia explicada", "no-evaluable": "⊘ No evaluable" };

/** «Cuadre y continuidad»: los mismos controles del libro (E1/E2/E3), arriba de Tus estados de cuenta. */
export function bloqueCuadre(s) {
  const tabla = s.estados === null ? falta("No se pudieron leer las revisiones de los estados.") : !s.estados.length ? falta("Todavía no hay estados cargados para revisar.")
    : `<div class="tabla sal-tabla"><table><caption>Revisión actual de cada estado</caption><thead><tr><th>Cuenta · mes</th><th title="E1">Cuadre del mes</th><th title="E2">Continuidad del saldo</th><th title="E3">Entre documentos</th></tr></thead><tbody>${s.estados.map((e) => `<tr><th scope="row">${esc(e.cuenta)} · ${esc(mesCorto(e.mes))}</th>${[e.E1, e.E2, e.E3].map((v) => `<td>${esc(VEREDICTOS[v])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  return panel("Cuadre y continuidad", "Los mismos controles del libro", tabla + `<p class="sal-nota">Se revisan los saldos guardados contra sus movimientos. No se releen los PDF. Sin saldo o mes anterior, una revisión puede ser no evaluable; una diferencia explicada conserva su aviso.</p>`);
}

/** «Campos verificados»: junto al resumen de confianza de la puesta a punto de Tu registro. */
export function bloqueCampos(s) {
  const c = s.campos;
  const campos = c === null ? falta("No se pudieron leer los campos verificados.") : c.total === 0 ? falta("Todavía no hay campos de tu registro que evaluar.")
    : `<p><b>${c.verificados} de ${c.total} campos verificados</b></p><p class="sal-nota">${c.por_motivo.vencido ?? 0} vencidos · ${c.por_motivo["solo-declarado"] ?? 0} sólo declarados · ${c.por_motivo["nunca-verificado"] ?? 0} nunca verificados.</p>`;
  return panel("Campos verificados", "El resumen de confianza por panel", campos);
}

/** «Movimientos sin categoría» por mes: en Ordenar compras, donde se ordenan. */
export function bloqueSinCategoria(s) {
  const cats = s.categorias === null ? falta("No se pudo leer la categorización actual.") : !s.categorias.length ? falta("Todavía no hay movimientos cargados.")
    : `<div class="tabla sal-tabla"><table><caption>${esc(nombreDeCategoria("sin-categoria"))} por mes de movimiento</caption><thead><tr><th>Mes</th><th>${esc(nombreDeCategoria("sin-categoria"))} / movimientos</th><th>Porcentaje</th></tr></thead><tbody>${s.categorias.map((m) => `<tr><th scope="row">${esc(mesCorto(m.mes))}</th><td>${m.sin_categoria} / ${m.movimientos}</td><td>${m.pct.toFixed(1)} %</td></tr>`).join("")}</tbody></table></div>`;
  return panel("Movimientos sin categoría", "Se cuentan movimientos, sin ponderar por importe", cats);
}

/** «Actividad provisional»: la frescura de la última foto, en Anota un gasto (vía CSV), donde se carga. */
export function bloqueActividad(s) {
  const act = s.actividad === null ? falta("No se pudo leer la actividad provisional.") : !s.actividad.length ? falta("Sin actividad provisional guardada. Eso no significa que no hayas gastado.")
    : `<ul class="sal-cuentas">${s.actividad.map((a) => `<li><b>${esc(a.cuenta)}</b><p>${a.movimientos} movimientos · última fecha observada: ${esc(fechaCorta(a.hasta))}.</p><p class="sal-nota">Cargada el ${esc(fechaYHora(horaLocal(a.cargada_en)))}. No confirma actividad posterior.</p></li>`).join("")}</ul>`;
  return panel("Actividad provisional", "Frescura de la última foto disponible", act);
}

/** «Tu instalación»: versión, auditoría diaria y respaldo, en Novedades. */
export function bloqueInstalacion(s) {
  const version = s.version ? `${s.version.etiqueta ?? "Sin versión etiquetada"} · revisión ${s.version.revision}` : "⊘ Sin información de versión";
  const canary = s.canary ? `${s.canary.estado === "ok" ? "✓ Completada" : "⚠ Alarma"} · ${fechaYHora(horaLocal(s.canary.fecha))}` : "⊘ Sin registro de una auditoría completada";
  return panel("Tu instalación", "Última evidencia disponible", `<dl class="sal-sistema"><dt>Código en uso</dt><dd>${esc(version)}</dd><dt>Última auditoría diaria</dt><dd>${esc(canary)}</dd><dt>Último respaldo</dt><dd>⊘ Sin registro local comprobable. El respaldo de tu Mac es de su propia herramienta; esta pantalla no lo consulta.</dd></dl>`);
}

/** Los bloques van dentro de `.sal-hoja`, que acota el CSS de `CSS_SALUD`. */
export const enHoja = (html) => (html ? `<div class="sal-hoja">${html}</div>` : "");

/** «Cuenta por mes» plegado: abrirlo muestra el mismo resumen y el mapa por cuenta. */
export const cuentaPorMesPlegada = (s) => enHoja(`<details class="sal-pliego" id="cuenta-por-mes"><summary>Cuenta por mes</summary>${bloqueCobertura(s)}</details>`);
