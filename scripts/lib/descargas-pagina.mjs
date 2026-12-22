// descargas-pagina — la vista de descargas, como página que se lee del teléfono. PURO.
//
// QUÉ PIDIÓ, textual: «quiero esa vista de cobertura de descargas. ver que meses hay que
// descargar y cuando se espera el proximo estado de cuenta». Esa pregunta la contesta la
// vista de `lib/descargas.mjs` (el join de cobertura + calendario, más lo VENCIDO). Lo que
// faltaba no era el cálculo: era la SUPERFICIE. Acá no nace un segundo join; nace la otra
// forma de mirar el mismo.
//
// POR QUÉ NO ES UN SEGUNDO MODELO. Todo lo que esta página dibuja entra por parámetro, ya
// derivado por `vistaDeDescargas`. Acá adentro no se calcula ni un conteo ni una fecha: se
// AGRUPA y se dibuja. Un "próximo corte" recalculado de este lado sería el segundo número del
// mismo hecho, y el que se quede atrás es el que un día dice otra cosa que la terminal.
//
// LAS TRES COSAS QUE LA PÁGINA TIENE QUE DEJAR OBVIAS, en este orden:
//   1. lo VENCIDO primero y a la vista — el corte pasó hace ≥ el margen y el estado sigue sin
//      bajar; es la señal que la vista existe para dar, y el color no alcanza (el glifo y la
//      palabra van dentro).
//   2. por cuenta, qué meses faltan bajar, y cuándo se espera el próximo estado.
//   3. que una cuenta SIN día de corte se DICE y no se le predice fecha: ciego no es verde, y
//      una fecha adivinada es un verde falso.
//
// PRIVACIDAD: la unidad es (cuenta, mes, fecha, día, conteo). Ni un monto, ni un número de
// cuenta, ni una fila de un documento. Sin red, sin `<script>`, sin nada externo: una
// tipografía remota delataría la visita, y el único JS con sentido (copiar) deja el comando
// en el portapapeles del teléfono, no en la terminal del Mac donde se va a pegar.

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** El margen de gracia, para imprimirlo en la banda: visible, no enterrado. */
function graciaTexto(vista) {
  const g = Number(vista?.graciaDias);
  if (!Number.isInteger(g) || g < 0) return "";
  return g === 0
    ? "sin margen de gracia: vencido desde el mismo día del corte."
    : `margen de gracia: <b>${g}</b> día${g === 1 ? "" : "s"}. Vencido = el corte pasó hace ${g} día${g === 1 ? "" : "s"} o más y el estado sigue sin bajar.`;
}

function fechaTexto(iso) {
  // "2026-09-19" → "19-sep-2026", para que se lea como fecha sin depender del locale.
  const MESES = { "01": "ene", "02": "feb", "03": "mar", "04": "abr", "05": "may", "06": "jun", "07": "jul", "08": "ago", "09": "sep", "10": "oct", "11": "nov", "12": "dic" };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!m) return String(iso || "");
  return `${Number(m[3])}-${MESES[m[2]]}-${m[1]}`;
}

function mesesTexto(meses) {
  if (!meses || !meses.length) return "";
  return meses.map((p) => esc(p)).join(" · ");
}

function proximoTexto(f) {
  if (f.proximo == null) return "no se puede predecir — día de corte no establecido.";
  const d = f.diasAProximo;
  const rel = d === 0 ? "hoy" : d < 0 ? `hace ${-d} día${-d === 1 ? "" : "s"}` : `en ${d} día${d === 1 ? "" : "s"}`;
  return `<b>${esc(fechaTexto(f.proximo))}</b> (${esc(rel)})`;
}

function tarjetaDeCuenta(f) {
  const filas = [];

  // 1 · lo vencido primero, unmissable. Cada mes vencido es un renglón con su propia línea:
  //    el capitán tiene que ver CUÁL y CUÁNTO tardó, no un "alguno".
  for (const v of f.vencidos) {
    filas.push(`<p class="vencido"><span class="glifo" aria-hidden="true">⚠</span> VENCIDO: <b>${esc(v.periodo)}</b>` +
      ` — cortó el <b>${esc(fechaTexto(v.corte))}</b>, hace <b>${v.diasDesdeCorte}</b> día${v.diasDesdeCorte === 1 ? "" : "s"}, y sigue sin bajar.</p>`);
  }

  // 2 · qué falta bajar (lo no vencido, si quedó alguno, va como lista normal).
  const noVencidos = f.faltan.filter((p) => !f.vencidos.some((v) => v.periodo === p));
  if (noVencidos.length) {
    filas.push(`<p class="falta">falta bajar: <b>${mesesTexto(noVencidos)}</b></p>`);
  }

  // 3 · cuándo se espera el próximo, con la honestidad del corte sin establecer.
  //     `corte` ya trae el `<b>` armado y su número escapado: no se vuelve a escapar.
  const corte = f.corte != null
    ? `corte el día <b>${esc(f.corte)}</b>${f.desfase === 1 ? " del mes siguiente a la etiqueta" : ""}`
    : `día de corte <b>no establecido</b>`;
  filas.push(`<p class="proximo">${corte} · próximo: ${proximoTexto(f)}</p>`);

  // 4 · lo que AÚN NO se exige (la misma regla que la cobertura): no es «falta», y se dice.
  if (f.siguiente && f.siguiente.periodo) {
    filas.push(f.siguiente.exacta
      ? `<p class="proximo">aún no publicado: <b>${esc(f.siguiente.periodo)}</b> — corta el ${esc(fechaTexto(f.siguiente.corte))}, se espera ~<b>${esc(fechaTexto(f.siguiente.desde))}</b></p>`
      : `<p class="proximo">aún no exigible: <b>${esc(f.siguiente.periodo)}</b> — se exige desde <b>${esc(fechaTexto(f.siguiente.desde))}</b></p>`);
  }

  if (!f.nFaltan) {
    filas.push(`<p class="aldia">nada por bajar en esta cuenta.</p>`);
  }

  return `<section class="cuenta${f.nVencidos ? " con-vencidos" : ""}">
  <h3>${esc(f.cuenta)}</h3>
  ${filas.join("\n")}
</section>`;
}

// ── el CSS ───────────────────────────────────────────────────────────────────────────────
// 360 px DE PRIMERA CLASE, igual que cobertura-pagina: la página se lee desde el teléfono.
// Lo vencido lleva su propia banda roja con borde y el glifo ⚠ DENTRO del texto — el color
// solo no sobrevive al gris, al daltonismo ni al sol. Sin `url(`, sin `://`, sin `@import`:
// la promesa se audita sobre esta hoja entera.
export const CSS_PAGINA = `
:root{--tinta:#1a1a1a;--papel:#fdfdfb;--suave:#5c5c5c;--linea:#ddd9d0;--caja:#fff;--ok:#1a7a2e;--aviso:#8a6d00;--alarma:#9b1c1c;--fondo-alarma:#fdecec;--borde-alarma:#9b1c1c}
@media (prefers-color-scheme:dark){:root{--tinta:#ececec;--papel:#141414;--suave:#a6a6a6;--linea:#3a3a3a;--caja:#1d1d1d;--ok:#5fd39b;--aviso:#d8b23a;--alarma:#ff9b8a;--fondo-alarma:#3a2020;--borde-alarma:#ff9b8a}}
*{box-sizing:border-box}
body{margin:0;padding:14px;background:var(--papel);color:var(--tinta);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:720px;margin:0 auto}
h1{font-size:1.3rem;line-height:1.25;margin:0 0 .2em}
p{margin:0 0 .7em}
.sub{color:var(--suave);font-size:.9rem;margin:0 0 1.1em}
.banda{border:1px solid var(--linea);border-left-width:4px;border-radius:8px;padding:.6rem .8rem;margin:0 0 1rem;font-size:.86rem;background:var(--caja)}
.banda b{font-variant-numeric:tabular-nums}
.banda.foto{border-left-color:var(--ok)}
.banda.alarma{border-left-color:var(--alarma);background:var(--fondo-alarma)}
.cuenta{border:1px solid var(--linea);border-radius:10px;background:var(--caja);padding:12px;margin:0 0 14px}
.cuenta.con-vencidos{border-left:4px solid var(--borde-alarma)}
.cuenta h3{font-size:1rem;margin:0 0 .4em;overflow-wrap:anywhere}
.vencido{border:1px solid var(--borde-alarma);border-radius:7px;background:var(--fondo-alarma);padding:.5rem .6rem;font-size:.9rem;color:var(--alarma)}
.vencido b{font-variant-numeric:tabular-nums}
.vencido .glifo{font-weight:700}
.falta{font-size:.9rem}
.falta b{font-variant-numeric:tabular-nums}
.proximo{font-size:.85rem;color:var(--suave)}
.proximo b{color:var(--tinta);font-variant-numeric:tabular-nums}
.aldia{font-size:.85rem;color:var(--ok);font-weight:600}
.nada{color:var(--suave);font-style:italic;font-size:.85rem;margin:.5em 0 0}
.pie{font-size:.8rem;color:var(--suave);border-top:1px solid var(--linea);margin-top:1.6rem;padding-top:.7rem}
@media (max-width:400px){body{padding:10px}.cuenta{padding:10px}.vencido{font-size:.85rem}}
`.trim();

/**
 * La página. PURA: entra la vista ya derivada (`vistaDeDescargas`), sale HTML.
 *
 * @param {ReturnType<import("./descargas.mjs").vistaDeDescargas>} vista
 * @param {object} [p]
 * @param {string|null} [p.hasta]  lo que exige una cuenta SIN corte ligado (el cierre de mes + el
 *        margen), para decir hasta dónde llega la exigencia en la banda de foto.
 * @param {boolean} [p.ledgerLeido]  ¿se pudo leer el ledger? En false no hay cortes que leer
 *        del modelo, así que TODA cuenta queda "sin corte" y la página lo dice arriba — un
 *        "próximo" inventado o un "al día" falso serían la mentira tranquilizadora de siempre.
 * @param {boolean} [p.sinMapa]  no se pudo armar el mapa de cobertura (⇒ ceguera).
 */
export function renderPaginaDescargas(vista, { hasta = null, ledgerLeido = true, sinMapa = false } = {}) {
  if (!vista || typeof vista !== "object" || !Array.isArray(vista.filas)) {
    throw new Error("renderPaginaDescargas: falta la vista de descargas");
  }

  const bandas = [];
  bandas.push(`<div class="banda foto">Foto tomada el <b>${esc(vista.hoy)}</b>` +
    `${hasta ? ` · se exige documento POR CUENTA: hasta su último corte + el margen de publicación; ` +
      `sin día de corte ligado, hasta <b>${esc(hasta)}</b> (el cierre de mes + el margen)` : ""}. ` +
    `${graciaTexto(vista)}</div>`);

  if (sinMapa) {
    bandas.push(`<div class="banda alarma"><b>No pude leer el mapa de cobertura.</b> Sin él no sé qué meses faltan, ` +
      `así que esta página no dibuja ninguna cuenta. Nada de lo que sigue dice cuántos documentos faltan.</div>`);
  } else if (!ledgerLeido) {
    bandas.push(`<div class="banda alarma"><b>No pude leer el ledger.</b> Sin él no hay ningún día de corte que leer ` +
      `del modelo, así que TODA cuenta aparece "sin corte" y nada se puede marcar vencido — eso NO significa que ` +
      `nada esté atrasado: significa que no lo pude medir.</div>`);
  }

  let cuerpo;
  if (sinMapa) {
    cuerpo = `<p class="nada">Sin mapa de cobertura no hay vista que dibujar. Mira por qué falló en la terminal.</p>`;
  } else if (!vista.filas.length) {
    cuerpo = `<p class="nada">No hay ninguna cuenta con meses reconocibles. Para que aparezca algo, los estados ` +
      `tienen que nombrar su mes (YYYY-MM) en el nombre del archivo.</p>`;
  } else {
    cuerpo = vista.filas.map(tarjetaDeCuenta).join("\n");
  }

  const t = vista.total || {};
  const resumen = sinMapa ? "" : `<div class="banda">` +
    `<b>${esc(String(t.nVencidos ?? 0))}</b> mes(es) vencido(s) en <b>${esc(String(t.nCuentasVencidas ?? 0))}</b> cuenta(s) · ` +
    `<b>${esc(String(t.nFaltan ?? 0))}</b> mes(es) por bajar en total` +
    `${(t.nCuentasSinCorte ?? 0) > 0 ? ` · <b>${esc(String(t.nCuentasSinCorte))}</b> cuenta(s) deben estados y no se pueden predecir (sin día de corte)` : ""}.` +
    `</div>`;

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>descargas por cuenta — qué falta bajar y cuándo llega el próximo</title>
<style>${CSS_PAGINA}</style>
</head>
<body>
<main>
<h1>Descargas por cuenta</h1>
<p class="sub">Qué meses faltan bajar de cada tarjeta y cuenta, cuándo se espera el próximo estado, y qué ya está vencido.</p>
${bandas.join("\n")}
${resumen}
${cuerpo}
<p class="pie">Archivo local, sin red, sin JavaScript. Acá no hay ni un monto, ni un número de cuenta,
ni una línea de ningún documento: sólo cuenta, mes, fecha, día de corte y conteos — lo mismo que
imprime la terminal.</p>
</main>
</body>
</html>
`;
}
