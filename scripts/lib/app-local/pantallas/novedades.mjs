// P3 · «Novedades» (SPEC-app-local§hogar H13): qué versión corre y qué trajo. Vista PURA con el kit
// común; recibe el modelo de `novedades.mjs` ya compuesto y no juzga ni lee nada.
import { esc, franja, panel } from "../../pagina-local.mjs";
import { fechaCorta } from "../../nombres-del-hogar.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina } from "./marco.mjs";
import { CSS_SALUD, bloqueInstalacion, enHoja } from "./salud-bloques.mjs";

const CSS_NOVEDADES = `
.nov-lista{margin:0;padding-left:1.2em}
.nov-lista li{padding:4px 0}
.nov-nota{font-size:13px;color:var(--t-suave);margin:0}
.nov-version h4{font-size:14px;margin:12px 0 4px}
html:not([data-ventana]) .nov-mac,html[data-ventana] .nov-web{display:none}
.nov-acciones{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}
.nov-acciones a{min-height:44px;display:inline-flex;align-items:center;padding:0 16px;border:1px solid var(--t-acento);border-radius:8px;font-weight:600;color:var(--t-acento);text-decoration:none}
.nov-acciones a.nov-principal{background:var(--t-acento);color:var(--t-sobre-acento)}
.nov-version details>summary{min-height:44px;display:flex;align-items:center;font-weight:600;color:var(--t-acento);cursor:pointer}
`.trim();

const ANIO = (f) => String(f).slice(0, 4);

// A package copied over the installed one never went through «Buscar versión nueva», the only place its signature is checked.
const FUERA_DEL_MOTOR = " ⊘ Esta versión no llegó por «Buscar versión nueva»: se copió a mano sobre la app y finco no comprobó su firma.";

/** Lo que dice la versión instalada: el número y desde cuándo, o por qué no se sabe. */
function queCorre(i) {
  if (i?.estado === "instalada" && i.version) return `Tienes <b>${esc(i.version)}</b>, instalada el ${esc(fechaCorta(i.desde))} de ${esc(ANIO(i.desde))}.`;
  const nombre = i?.version ? `<b>${esc(i.version)}</b>` : "un código sin etiqueta";
  if (i?.estado === "adelantada") {
    const lleva = i.cambios === null ? "El código no coincide con el registro de la versión"
      : i.cambios === 0 ? `El código tiene ediciones sin guardar sobre ${nombre}`
        : `Lleva ${i.cambios === 1 ? "1 cambio" : `${i.cambios} cambios`}${i.sucio ? " y ediciones sin guardar" : ""} después de ${nombre}`;
    return `⊘ Corre código sin versión. ${lleva}, que el registro dice instalada el ${esc(fechaCorta(i.desde))} de ${esc(ANIO(i.desde))}: esos cambios no tienen notas ni punto de restauración.`;
  }
  if (i?.estado === "sin-comparar") return `⊘ No se pudo comparar el código que corre con ${nombre}, el que dice el registro: no se sabe si corre esa versión.`;
  if (i?.estado === "instalada") return "Corre un código anterior a las versiones con nombre.";
  if (i?.estado === "a-medias") return "⊘ El cambio de versión quedó a medias.";
  if (i?.estado === "ilegible") return "⊘ El registro de la versión instalada no se pudo leer.";
  return "⊘ Esta copia no es la app instalada: no se sabe qué versión corre.";
}

function bloque(v) {
  const lista = (xs) => `<ul class="nov-lista">${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const dentro = v.por_dentro === 1 ? "Por dentro: 1 cambio que no se ve." : `Por dentro: ${v.por_dentro} cambios que no se ven.`;
  return `${v.nuevos.length ? `<h4>Lo nuevo</h4>${lista(v.nuevos)}` : ""}${v.arreglos.length ? `<h4>Arreglos</h4>${lista(v.arreglos)}` : ""}`
    + `${!v.nuevos.length && !v.arreglos.length ? `<p class="nov-nota">Sin cambios visibles declarados.</p>` : ""}<p class="nov-nota">${esc(dentro)}</p>`;
}

// Only the Mac window handles this scheme and asks for confirmation. A browser cannot run those actions.
const ENLACE = (accion) => `finco-ventana:${accion}`;

// Lo que la ventana no puede hacer sola se dice en palabras y manda al bloque plegado de «Tu registro», donde viven los comandos.
const EnLaMac = (paso) => `<p class="nov-nota">${paso}, el paso se hace en la Mac y está al final de <a href="${RUTAS.registro}#mantenimiento">Tu registro</a>, en «Para quien mantiene la app».</p>`;

const MOTIVOS = new Map([
  ["sin-paquete", "falta el instalador para esta Mac o el archivo que permite comprobarlo"],
  ["sin-firma", "no trae la firma del autor de finco"],
  ["firma-invalida", "su firma no es la del autor de finco o no corresponde al paquete publicado"],
  ["sin-llaves", "esta copia no conoce las llaves del autor y no puede comprobar firmas"],
  ["sin-notas", "no se pudieron verificar las notas de esa versión"],
  ["sin-commit", "no se pudo identificar la revisión del código"],
]);

function ofertaDeVersion(o, instalada) {
  if (!o) return "";
  const acciones = [];
  let titulo = "Consulta de versiones", detalle = "", cuerpo = "";
  if (o.estado === "lista") {
    titulo = `${o.version} está lista`;
    detalle = "paquete firmado";
    cuerpo = `<p><b>${esc(o.version)} está lista.</b> Su paquete está firmado por el autor de finco y se vuelve a comprobar al instalar. La firma cubre el paquete, no las notas: éstas vienen de la página de la versión.</p>`
      + `<p>Estas son sus notas.</p><div class="nov-version">${bloque(o.notas)}</div>`
      + `<p class="nov-nota nov-mac">Al instalar, finco se apaga unos minutos: guarda un punto de restauración y la versión que tienes, instala la nueva y se vuelve a abrir. Si algo falla, te quedas con la que tienes. Tus datos no se tocan.</p>`;
    acciones.push(`<a class="nov-principal" href="${ENLACE("instalar")}?v=${esc(o.version)}">Instalar ${esc(o.version)}</a>`);
  } else if (o.estado === "al-dia") {
    cuerpo = instalada?.estado === "instalada" && instalada.version ? `<p>Ya tienes <b>${esc(instalada.version)}</b>. No hay una versión más nueva lista.</p>` : "<p>No hay una versión más nueva lista.</p>";
  } else if (o.estado === "fuente-no-local") {
    cuerpo = `<p>La fuente de versiones no es una carpeta de esta Mac, así que finco no la lee desde aquí.</p>`
      + EnLaMac("Para instalar una versión firmada");
  } else if (o.estado === "sin-fuente") {
    cuerpo = `<p>Esta carpeta no tiene una fuente de versiones configurada.</p>`
      + EnLaMac("Para instalar una versión firmada");
  } else if (o.estado === "sin-consultar") {
    cuerpo = `<p>finco no busca versiones por su cuenta.<span class="nov-mac"> Consulta GitHub solo cuando presionas «Buscar versión nueva».</span></p>`;
  } else if (o.estado === "no-leida") {
    cuerpo = `<p>No pude leer la fuente de versiones. No se cambió nada.</p>`;
  } else if (o.estado === "a-medias") {
    titulo = "Cambio de versión pendiente";
    const noDisponible = "finco no puede terminar el cambio por su cuenta. La vuelta no está disponible en esta vista.";
    cuerpo = o.puede_volver
      ? `<p class="nov-mac">Puedes volver a la versión anterior con la copia guardada. Si quedó un candado, primero confirma su limpieza como indica la guía de mantenimiento.</p><p class="nov-web">${noDisponible}</p>`
      : `<p>${noDisponible}</p>`;
  } else {
    cuerpo = `<p>Esta copia no es la app instalada: no sé cuál es la siguiente versión.</p>`;
  }
  const sinAnterior = !o.puede_volver && ["lista", "al-dia", "sin-consultar", "no-leida"].includes(o.estado)
    ? `<p class="nov-nota nov-mac">No hay una versión anterior guardada. finco la guarda cuando instalas una versión nueva desde aquí, y se usa al volver.</p>` : "";
  const omitidas = o.omitidas.map(({ version, motivo }) => `<p class="nov-nota">${esc(version)} no se ofrece: ${MOTIVOS.get(motivo) ?? "no se pudo verificar esa versión"}.</p>`).join("");
  acciones.push(`<a href="${ENLACE("buscar")}">Buscar versión nueva</a>`);
  if (o.puede_volver) acciones.push(`<a href="${ENLACE("volver")}">Volver a la versión anterior</a>`);
  return franja("nov-version-nueva", "Versión nueva", o.estado === "lista" ? o.version : "", panel(titulo, detalle, `${cuerpo}${sinAnterior}${omitidas}<p class="nov-acciones nov-mac">${acciones.join("")}</p>`));
}

export function paginaNovedades(e) {
  const n = e.novedades;
  const [ultima, ...previas] = n.versiones;
  const titulo = (v) => `${v.version} · ${fechaCorta(v.fecha)} ${ANIO(v.fecha)}`;
  const reciente = ultima ? panel(titulo(ultima), ultima.version !== n.instalada?.version ? "la más reciente de este código" : n.instalada.estado === "instalada" ? "la que tienes" : "la del registro", `<div class="nov-version">${bloque(ultima)}</div>`)
    : panel("Sin notas", "", `<p class="nov-nota">Este código no trae notas de versión.</p>`);
  const antes = previas.length ? panel("Versiones anteriores", `${previas.length}`, previas.map((v) => `<div class="nov-version"><details><summary>${esc(titulo(v))}</summary>${bloque(v)}</details></div>`).join("")) : "";
  const ilegibles = n.ilegibles ? `<p class="nov-nota">⊘ ${n.ilegibles === 1 ? "Una nota de versión no se pudo leer" : `${n.ilegibles} notas de versión no se pudieron leer`} y no se muestra.</p>` : "";
  return pagina({ titulo: "finco · novedades", encabezado: "Novedades", ceja: "Finanzas del hogar",
    actual: "registro", volver: { href: RUTAS.registro, texto: "Volver a Tu registro" }, css: `${CSS_NOVEDADES}\n${CSS_SALUD}`,
    debajo: `<p class="nov-nota">${queCorre(n.instalada)}${n.instalada?.fuera_del_motor ? FUERA_DEL_MOTOR : ""}</p>`,
    cuerpo: ofertaDeVersion(n.oferta, n.instalada) + (e.salud ? enHoja(bloqueInstalacion(e.salud)) : "") + franja("nov-lo-nuevo", "Lo que trajo", "de la más nueva a la más vieja", `${reciente}${antes}${ilegibles}`),
    huecos: e.huecos ?? [], acuse: e.acuse ?? null });
}
