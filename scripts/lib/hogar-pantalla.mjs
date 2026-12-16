// La cara de --hogar: la entrada de P2 y la cara de P3 (SPEC-app-local§hogar H13).
import { pagina, caraDeCabeza } from "./app-local/pantallas/marco.mjs";
import { esc, panel } from "./pagina-local.mjs";

// El código que el QR trae en la dirección: sólo el alfabeto del código; cualquier otra cosa se ignora.
const CODIGO_DEL_QR = /^[A-Za-z0-9-]{1,32}$/;

/** `codigo` (opcional) llega del QR de «Aparatos»: se pone en el campo, y entrar sigue siendo enviar el formulario. */
export function paginaEntradaHogar(motivo = null, codigo = null) {
  const puesto = typeof codigo === "string" && CODIGO_DEL_QR.test(codigo) ? ` value="${esc(codigo)}"` : "";
  return pagina({ titulo: "Entrar al hogar", encabezado: "Entrar al hogar", sinCabeza: true,
    css: `#codigo{min-height:44px;box-sizing:border-box;width:100%;max-width:32ch;font:inherit;font-size:16px;padding:8px;color:var(--tinta);background:var(--caja);border:1px solid var(--t-linea-fuerte);border-radius:8px}
#codigo+button{width:100%;margin:var(--sp-2) 0 var(--sp-3)}`,
    cuerpo: panel("Vincula este dispositivo", "El código se abre en la Mac", `${motivo ? `<p role="alert">No se pudo entrar (${esc(motivo)}).</p>` : ""}
<p>Pide el código en la Mac, o escanea el código QR que allí se muestra. Vale una sola vez, durante dos minutos, para este dispositivo.</p>
<form method="post" action="/entrar">
<label for="codigo">Código para vincular</label>
<input id="codigo" name="codigo" type="password" autocomplete="one-time-code" required maxlength="32"${puesto}>
<button class="k-boton is-filled" type="submit">Entrar</button>
</form>`) });
}

// ── P3 · la cara ────────────────────────────────────────────────────────────────────────────────
//
// Las pantallas son las MISMAS de la app (H13): esta función no dibuja otra app, compone la página
// ya dibujada con la persona que mira. PURA: recibe el HTML, la persona y `clase(metodo, ruta,
// cuerpo)`, el juez del SERVIDOR para su rol (`juzgarPermisoHogar` sobre la lista vigente, armado en
// `hogar-receptor.mjs`). Así un botón se ve si y sólo si el servidor lo dejaría pasar: esconder es
// cortesía y la cerradura sigue siendo el 403 (H6).
//
// · Todo `<form>` se juzga por su método, su `action` y lo que enviaría (los ocultos; un radio por
//   valor). Lo que el rol no permite se quita: el radio solo, o el formulario entero. Un `<form>` con
//   otra forma que la exacta de la app (`<form method="post" action="…">`, AGENTS.md) no se puede
//   juzgar y se quita (fail-closed).
// · Todo enlace a una ruta propia que el rol no puede abrir se quita (hoy: lo que se hace en la Mac). Un
//   enlace con `data-guarda` (la ruta POST del acto al que lleva) se ve sólo si el rol puede guardarlo,
//   aunque pueda abrir la página: esconderlo es cortesía, la cerradura sigue siendo el 403 del servidor.
// · La cabeza gana «Estás como: <nombre> · Novedades · Salir»; arriba del contenido, un aviso dice
//   POR QUÉ falta lo que falta (modo lectura, sólo el capitán, en la Mac). Sin cabeza (la entrada), la
//   página pasa intacta.

const ATRIBUTO = (tag, nombre) => new RegExp(`\\s${nombre}="([^"]*)"`).exec(tag)?.[1] ?? null;
const desescapar = (t) => t.replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const RE_FORM = /<form\b[^>]*>[\s\S]*?<\/form>/g;
// `enctype` multipart sólo lo lleva el selector de PDF de «Tus estados de cuenta»; con otra forma, el formulario se quita.
const RE_FORM_EXACTO = /^<form(?: class="[^"]*")? method="(post|get)" action="([^"]+)"(?: enctype="multipart\/form-data")?>/;

/** Lo que un formulario enviaría sin tocarlo: sus campos ocultos. */
function ocultosDe(form) {
  const cuerpo = {};
  for (const [tag] of form.matchAll(/<input\b[^>]*>/g)) {
    if (ATRIBUTO(tag, "type") !== "hidden") continue;
    const nombre = ATRIBUTO(tag, "name");
    if (nombre !== null) cuerpo[desescapar(nombre)] = desescapar(ATRIBUTO(tag, "value") ?? "");
  }
  return cuerpo;
}

const RE_TARJETA_POR_DECIDIR = /<article class="pd-tarjeta" data-por-decidir-tarjeta\b[\s\S]*?<\/article>/g;
const RE_ENLACE_PROPIO = /<a\b[^>]*\shref="(\/[^"]*)"[^>]*>[\s\S]*?<\/a>/g;

/**
 * ¿Deja pasar el servidor este enlace a una ruta propia? `data-guarda` = la ruta POST del acto al que lleva: abrir la
 * página es lectura, pero un botón de «guardar» que el rol no puede usar no se ofrece (un acto cotidiano, no una lectura).
 */
function enlacePermitido(a, href, clase, quitadas) {
  const guarda = ATRIBUTO(a.slice(0, a.indexOf(">") + 1), "data-guarda");
  const c = guarda ? clase("POST", desescapar(guarda).split(/[?#]/)[0], {}) : clase("GET", desescapar(href).split(/[?#]/)[0], {});
  if (c.ok) return true;
  quitadas.add(c.clase);
  return false;
}

/** Juzga un formulario: `{html, quitadas:[clase…]}` con lo que el rol no permite fuera. */
function juzgarFormulario(form, clase) {
  const m = RE_FORM_EXACTO.exec(form);
  if (!m) return { html: "", quitadas: ["sin-forma"] };
  const metodo = m[1].toUpperCase(), ruta = desescapar(m[2]).split("?")[0];
  const base = ocultosDe(form);
  const radios = [...form.matchAll(/<input\b[^>]*\stype="radio"[^>]*>/g)].map(([tag]) => tag);
  if (!radios.length) {
    const c = clase(metodo, ruta, base);
    return c.ok ? { html: form, quitadas: [] } : { html: "", quitadas: [c.clase] };
  }
  // Un radio por valor: cada opción es lo que el formulario enviaría si se elige.
  let html = form;
  const quitadas = [];
  let quedan = 0;
  for (const tag of radios) {
    const c = clase(metodo, ruta, { ...base, [desescapar(ATRIBUTO(tag, "name") ?? "")]: desescapar(ATRIBUTO(tag, "value") ?? "") });
    if (c.ok) { quedan++; continue; }
    quitadas.push(c.clase);
    const i = html.indexOf(tag);
    const ini = html.lastIndexOf("<label", i), fin = html.indexOf("</label>", i);
    // El radio vive en su <label> (la forma de la app); si no, se quita el formulario entero.
    if (ini < 0 || fin < 0 || html.lastIndexOf("</label>", i) > ini) return { html: "", quitadas };
    html = html.slice(0, ini) + html.slice(fin + "</label>".length);
  }
  if (!quedan) return { html: "", quitadas };
  // Si la opción elegida se quitó, queda elegida la primera que sí se permite.
  if (!/<input\b[^>]*\stype="radio"[^>]*\schecked/.test(html)) html = html.replace(/(<input\b[^>]*\stype="radio"(?![^>]*\sdisabled)[^>]*?)>/, "$1 checked>");
  return { html, quitadas };
}

/** El aviso de lo que falta, en palabras de persona. En la Mac, lo `solo-mac` también es del capitán. */
function avisoDeRol(rol, quitadas, enLaMac = false) {
  if (rol === "lectura") return enLaMac ? "Estás en modo lectura: ves todo, y los cambios los hace el capitán."
    : "Estás en modo lectura: ves todo lo que se ve en la Mac, y los cambios los hace el capitán.";
  const partes = [];
  if (quitadas.has("solo-capitan") || (enLaMac && quitadas.has("solo-mac"))) partes.push("lo que sólo hace el capitán");
  if (!enLaMac && quitadas.has("solo-mac")) partes.push("lo que se hace en la Mac");
  if (quitadas.has("sin-forma") || quitadas.has("cotidiana") || quitadas.has(null)) partes.push("lo que esta puerta no permite");
  return partes.length ? `Aquí no aparecen los botones de ${partes.join(" ni de ")}.` : "";
}

/** Pone la línea de identidad al final de la cabeza común; sin cabeza (una entrada), pasa intacta. */
export function conCara(html, cara) {
  if (typeof html !== "string" || !html.includes(`<div class="cabeza">`)) return html;
  return html.replace(/(<div class="cabeza">[\s\S]*?)(\n<\/div>)/, `$1\n${cara}$2`);
}

/**
 * La página ya dibujada, compuesta con quien mira. `persona` = `{nombre, rol}` de la lista vigente;
 * `clase(metodo, ruta, cuerpo)` ⇒ `{ok, clase}` (el juez del servidor). Devuelve el HTML compuesto.
 * La Mac (recibo 0396) la reusa para la pareja con su propia `cara` y `enLaMac`.
 */
export function caraDelHogar(html, { persona, clase, cara = caraDeCabeza({ nombre: persona.nombre }), enLaMac = false }) {
  if (typeof html !== "string" || !html.includes(`<div class="cabeza">`)) return html;
  const quitadas = new Set();
  // «Por decidir»: una tarjeta cuyo botón de acto el rol no puede usar no se entrega, ni una que se quedó sin ninguna acción.
  let compuesta = html.replace(RE_TARJETA_POR_DECIDIR, (tarjeta) => {
    const actos = (t) => (t.match(/<form class="pd-acto"/g) ?? []).length;
    const juzgada = tarjeta.replace(RE_FORM, (form) => { const r = juzgarFormulario(form, clase); r.quitadas.forEach((c) => quitadas.add(c)); return r.html; })
      .replace(RE_ENLACE_PROPIO, (a, href) => (enlacePermitido(a, href, clase, quitadas) ? a : ""));
    return actos(juzgada) < actos(tarjeta) || !/<(?:a|form)\b/.test(juzgada.replace(/<h3>[\s\S]*?<\/h3>/, "")) ? "" : juzgada;
  });
  compuesta = compuesta.replace(/<section class="caja pd-bloque" data-por-decidir\b[\s\S]*?<\/section>/, (b) => (b.includes("data-por-decidir-tarjeta") ? b : ""));
  compuesta = compuesta.replace(RE_FORM, (form) => {
    const r = juzgarFormulario(form, clase);
    r.quitadas.forEach((c) => quitadas.add(c));
    return r.html;
  });
  compuesta = compuesta.replace(RE_ENLACE_PROPIO, (a, href) => (enlacePermitido(a, href, clase, quitadas) ? a : ""));
  compuesta = conCara(compuesta, cara);
  const aviso = avisoDeRol(persona.rol, quitadas, enLaMac);
  return aviso ? compuesta.replace("<main>\n", `<main>\n<p class="cara-aviso" role="note">${esc(aviso)}</p>\n`) : compuesta;
}
