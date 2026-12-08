// checklist-html — el checklist como página local donde el titular TRABAJA la lista.
//
// LO QUE NO ES: un lugar donde "completar" cambia la realidad. Marcar una casilla
// acá no corre comandos ni edita Sheets — es una NOTA PERSONAL (localStorage).
// El estado real es el DERIVADO al momento de generar, y solo cambia regenerando.
//
// LO QUE SÍ ES: cada item pendiente trae su comando con botón de copiar, una
// casilla "lo hice" para tu control, y — la parte que importa — CONFRONTACIÓN:
// si marcaste algo como hecho y al regenerar el sistema TODAVÍA lo ve pendiente,
// la página te lo dice con tu fecha. (El bug del Sheet de la boda, vuelto feature:
// POBLADO ≠ REAL aplica también a las palomitas.)
//
// Las notas se anclan al `id` semántico estable de cada item (lib/checklist.mjs);
// un item resuelto desaparece al regenerar y su nota se limpia sola.
//
// Contrato: HTML local en output/ (gitignored), CON <script> (notas y copiar),
// SIN RED — verificado por test, misma clase de garantía que escenarios-html.

import { CSS_COBERTURA, bannerCobertura, declararCobertura } from "./cobertura-declarada.mjs";
import { hoyLocal } from "./fecha-local.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Implements: SPEC-ux-arreglos§A4 — el arreglo tipado en el HTML.
//   cura/diagnostico → <code> + botón copiar, con ETIQUETA VISIBLE distinta y clase en el
//     DOM (a-cura / a-diagnostico): el color solo no sobrevive a un vistazo rápido.
//   manual → los pasos como <ol> numerada (cada paso pasa por esc()); si trae comando,
//     debajo el <code> + copiar con etiqueta "detalle:".
// Las casillas siguen siendo NOTAS: ningún tipo agrega un botón que EJECUTE nada.
function bloqueCodigo(clase, etiqueta, comando) {
  return `<div class="arreglo ${clase}"><span class="etiqueta">${esc(etiqueta)}</span> ` +
    `<code>${esc(comando)}</code>` +
    `<button type="button" class="copiar" data-cmd="${esc(comando)}">copiar</button></div>`;
}

function arregloHtml(a) {
  if (!a) return "";
  if (a.tipo === "cura") return bloqueCodigo("a-cura", "corre y queda:", a.comando);
  if (a.tipo === "diagnostico") return bloqueCodigo("a-diagnostico", "solo diagnóstico:", a.comando);
  if (a.tipo === "manual") {
    const pasos = `<ol class="pasos">${a.pasos.map((p) => `<li>${esc(p)}</li>`).join("")}</ol>`;
    const detalle = a.comando ? bloqueCodigo("a-detalle", "detalle:", a.comando) : "";
    return `<div class="manual"><span class="etiqueta">a mano:</span>${pasos}</div>${detalle}`;
  }
  return "";
}

/**
 * @param {object} p
 * @param {object} p.check      salida de `armarChecklist`
 * @param {string} p.generadoEn ISO `YYYY-MM-DD`
 * @param {object} [p.cobertura] declaración de `declararCobertura`. AUSENTE no significa
 *        "sin tira": significa tira de CEGUERA. La página no puede quedarse callada sobre su
 *        denominador — que es justo lo que hacía.
 */
export function generarChecklistHtml({ check, generadoEn, cobertura = null }) {
  if (!check || check.ok !== true || !Array.isArray(check.secciones)) {
    throw new Error("generarChecklistHtml: esperaba un checklist válido (armarChecklist)");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(generadoEn))) throw new Error("generarChecklistHtml: generadoEn inválido");
  const decl = cobertura || declararCobertura({});

  const SIM = { ok: "✓", atencion: "⚠", falta: "✗", "sin-datos": "?" };

  const cuerpo = check.secciones.map((s) => {
    const filas = s.items.map((i) => {
      const pendiente = i.nivel !== "ok";
      const casilla = pendiente
        ? `<label class="hecho"><input type="checkbox" class="nota" data-id="${esc(i.id)}"> lo hice</label>`
        : "";
      const arreglo = arregloHtml(i.arreglo);
      return `<div class="item n-${i.nivel}" data-id="${esc(i.id)}">
        <div class="linea"><span class="sim">${SIM[i.nivel]}</span> ${esc(i.linea)} ${casilla}</div>
        <div class="confronta" hidden></div>
        ${arreglo}
      </div>`;
    }).join("\n");
    return `<h2>${esc(s.nombre)}</h2>\n${filas}`;
  }).join("\n");

  const SCRIPT = [
    // El día de la nota es el del calendario del capitán, con LA función de la lib (recibo 0309).
    hoyLocal.toString(),
    "var CLAVE = 'checklist-notas-v1';",
    "function leerNotas() { try { return JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch (e) { return {}; } }",
    "function guardarNotas(n) { try { localStorage.setItem(CLAVE, JSON.stringify(n)); } catch (e) {} }",
    "var notas = leerNotas();",
    "var presentes = {};",
    "document.querySelectorAll('.item').forEach(function (el) { presentes[el.getAttribute('data-id')] = true; });",
    "// limpieza: una nota cuyo item ya no existe es un pendiente RESUELTO — se va sola",
    "Object.keys(notas).forEach(function (id) { if (!presentes[id]) delete notas[id]; });",
    "guardarNotas(notas);",
    "document.querySelectorAll('input.nota').forEach(function (chk) {",
    "  var id = chk.getAttribute('data-id');",
    "  var caja = chk.closest('.item');",
    "  var aviso = caja.querySelector('.confronta');",
    "  function pintar() {",
    "    if (notas[id]) {",
    "      chk.checked = true;",
    "      aviso.hidden = false;",
    "      aviso.textContent = 'Lo marcaste hecho el ' + notas[id] + ' — pero el sistema TODAVÍA lo ve pendiente. ' +",
    "        'Marcar no cambia la realidad: corre el comando y regenera. Si de verdad se arregló, esta línea desaparece sola.';",
    "    } else { chk.checked = false; aviso.hidden = true; aviso.textContent = ''; }",
    "  }",
    "  chk.addEventListener('change', function () {",
    "    if (chk.checked) notas[id] = hoyLocal(); else delete notas[id];",
    "    guardarNotas(notas); pintar();",
    "  });",
    "  pintar();",
    "});",
    "document.querySelectorAll('button.copiar').forEach(function (b) {",
    "  b.addEventListener('click', function () {",
    "    var t = document.createElement('textarea');",
    "    t.value = b.getAttribute('data-cmd');",
    "    document.body.appendChild(t); t.select();",
    "    try { document.execCommand('copy'); b.textContent = 'copiado ✓'; } catch (e) { b.textContent = 'selecciona y copia'; }",
    "    document.body.removeChild(t);",
    "    setTimeout(function () { b.textContent = 'copiar'; }, 1500);",
    "  });",
    "});",
  ].join("\n");

  const c = check.conteos;
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>checklist — qué está considerado y qué no</title>
<style>
  /* Sin la meta de viewport de arriba, Safari en el teléfono maqueta a 980 px y ENCOGE la
     página: 15 px de letra terminan viéndose como 9. Esta hoja se lee desde el móvil por la
     red privada, así que eso no era un detalle de estilo — era la página ilegible. */
  body { font: 16px/1.55 -apple-system, sans-serif; max-width: 760px; margin: 1.2rem auto; padding: 0 1rem; color: #1a1a1a; }
  h1 { font-size: 1.25rem; } h2 { font-size: .85rem; letter-spacing: .06em; text-transform: uppercase; color: #667; margin: 1.6rem 0 .5rem; }
  .banner { background: #fff3cd; border: 1px solid #e0c060; padding: .6rem .9rem; border-radius: 6px; font-size: .85rem; }
  .item { border: 1px solid #e4e4ea; border-left-width: 4px; border-radius: 8px; padding: .5rem .8rem; margin-bottom: .5rem; }
  .n-ok { border-left-color: #1a7a2e; } .n-atencion { border-left-color: #b7791f; }
  .n-falta { border-left-color: #c53030; background: #fff8f8; } .n-sin-datos { border-left-color: #667; background: #f6f6f8; }
  .sim { display: inline-block; width: 1.2em; font-weight: 700; }
  .hecho { float: right; font-size: .8rem; color: #556; user-select: none; }
  .confronta { margin: .35rem 0 0 1.4em; font-size: .8rem; color: #9b1c1c; background: #fde8e8; border-radius: 6px; padding: .3rem .6rem; }
  .arreglo { margin: .35rem 0 0 1.4em; display: flex; gap: .5rem; align-items: center; }
  .arreglo code { background: #eef; padding: .15rem .45rem; border-radius: 4px; font-size: .8rem; }
  .etiqueta { font-size: .75rem; font-weight: 700; letter-spacing: .02em; }
  .a-cura .etiqueta { color: #1a7a2e; } .a-diagnostico .etiqueta { color: #667; } .a-detalle .etiqueta { color: #667; }
  .manual { margin: .35rem 0 0 1.4em; font-size: .8rem; }
  .manual .etiqueta { color: #b7791f; }
  .manual .pasos { margin: .25rem 0 0; padding-left: 1.4em; }
  .manual .pasos li { margin: .1rem 0; }
  button.copiar { font: inherit; font-size: .75rem; padding: .1rem .6rem; }
  .resumen { margin-top: 1.4rem; font-size: .9rem; color: #445; }
  .pie { font-size: .8rem; color: #666; margin-top: 1.6rem; border-top: 1px solid #e4e4ea; padding-top: .6rem; }
  /* En 360 px el comando y su botón no caben en una línea: apilarlos evita que el <code> se
     salga de la caja y obligue a hacer scroll horizontal en toda la página. */
  @media (max-width: 480px) {
    .hecho { float: none; display: block; margin-top: .3rem; }
    .arreglo { flex-wrap: wrap; margin-left: .6rem; }
    .arreglo code { overflow-wrap: anywhere; }
    .manual, .confronta { margin-left: .6rem; }
    button.copiar { min-height: 2rem; }
  }
${CSS_COBERTURA}
</style></head><body>
<h1>Checklist — qué está considerado y qué no</h1>
<div class="banner">Foto DERIVADA al ${esc(check.hoy)} (generada ${esc(generadoEn)}). Las casillas son <b>tus notas</b>
(quedan en tu navegador): marcar no cambia la realidad — el estado real solo cambia corriendo el comando
y regenerando con <code>node scripts/checklist.mjs --html</code>. Archivo local, sin red; no lo compartas.</div>
${bannerCobertura(decl)}
${cuerpo}
<p class="resumen">resumen: ${c.ok} ✓ · ${c.atencion} ⚠ · ${c.falta} ✗ · ${c["sin-datos"]} ?</p>
<p class="pie">FUERA DEL CHECKLIST (aún no es fuente): recibos de nómina — diseño elegido: CFDI XML
(estructurado, calibra el neto solo); PDF como plan B. · ? = esa fuente no pudo mirarse: ciego ≠ verde.</p>
<script>
${SCRIPT}
</script>
</body></html>
`;
}
