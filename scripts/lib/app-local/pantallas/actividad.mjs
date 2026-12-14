// Vista pura: el CSV viaja sólo por POST. El resultado del hijo llega sin movimientos ni montos.
import { esc } from '../../pagina-local.mjs';
import { RUTAS } from '../contrato.mjs';
import { pagina, oculto } from './marco.mjs';
import { listaDeAvisos } from '../../avisos-de-limite.mjs';
import { CSS_SALUD, bloqueActividad, enHoja } from './salud-bloques.mjs';
export function paginaActividad(e) {
  const s = e.simulacion;
  const form = `<section class="caja"><h2>El export de actividad</h2><p>Abre el CSV que descargaste, copia su contenido completo y pégalo aquí, incluida la cabecera. Admite hasta un megabyte.</p>
<p>La carga actualiza la actividad provisional de las tarjetas que se puedan reconocer. El estado de cuenta sigue siendo la fuente del libro.</p>
<form method="post" action="${RUTAS.actividadCsvSimular}"><label>Contenido del CSV<textarea name="csv" required autocomplete="off" spellcheck="false">${esc(e.csv ?? '')}</textarea></label><button class="k-boton is-preview" type="submit">Preparar la carga</button></form></section>`;
  const sim = s?.ok ? `<section class="caja sim"><h2>Antes de cargar</h2><p>Se cargarán ${s.acuse.filas} movimientos de ${s.acuse.tarjetas} tarjetas. Reemplaza la foto provisional anterior de esas tarjetas.</p>
<form method="post" action="${RUTAS.actividadCsvGuardar}">${oculto('token', s.token)}<textarea name="csv" hidden>${esc(e.csv)}</textarea><button class="k-boton is-filled" type="submit">Cargar actividad</button></form></section>` : '';
  // El alto de toque (44 px) va en línea y no en la hoja compartida: sin avisos, la página sale byte a byte igual.
  const avisos = e.avisos_de_limite ? `<section class="caja" data-avisos-limite><h2>Tus límites este mes</h2>${listaDeAvisos(e.avisos_de_limite)}<p><a href="${RUTAS.presupuesto}" style="display:inline-flex;align-items:center;min-height:44px">Ver tu presupuesto →</a></p></section>` : '';
  return pagina({ titulo: 'finco · cargar actividad', encabezado: 'Cargar actividad', ceja: "Tu registro · Actualizar hoy", actual: 'registro',
    css: CSS_SALUD,
    // FIC-101: la frescura de la última foto (antes en Salud) va donde se carga una nueva.
    cuerpo: `<p><a class="k-volver" href="${RUTAS.anotar}">Anotar una compra →</a> · <a class="k-volver" href="${RUTAS.registro}">Volver a Poner al día →</a></p>${avisos}${sim}${form}${e.salud ? enHoja(bloqueActividad(e.salud)) : ''}`, acuse: e.acuse, huecos: e.huecos });
}
