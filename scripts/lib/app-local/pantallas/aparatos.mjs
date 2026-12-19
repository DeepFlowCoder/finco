// «Aparatos» (FIC-38, telefono-instalable): quién entró al hogar con qué aparato, y cómo emparejar uno.
// Vista PURA con el kit común; recibe el estado ya armado por `acciones/aparatos.mjs`.
//
// Esta pantalla vive sólo en la Mac y es del capitán (`solo-mac`): el único lugar donde se nombra el
// comando que enciende la puerta. Las páginas del teléfono nunca nombran un comando.
import { esc, franja, panel } from "../../pagina-local.mjs";
import { fechaCorta } from "../../nombres-del-hogar.mjs";
import { horaLocal } from "../../fecha-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina } from "./marco.mjs";
import { MARCA_MANTENIMIENTO } from "../../lenguaje-claro.mjs";

const CSS_APARATOS = `
.ap-nota{font-size:14px;color:var(--t-suave);margin:0 0 10px}
.ap-qr{display:flex;flex-wrap:wrap;gap:20px;align-items:center;margin:12px 0 0}
.ap-qr svg{width:min(240px,100%);height:auto;border-radius:10px;border:1px solid var(--t-linea);background:#fff}
.ap-codigo{font-family:var(--t-mono);font-size:var(--t-xl);font-weight:700;letter-spacing:.12em;margin:4px 0}
.ap-estado{font-weight:600}
.ap-vivo::before{content:"";display:inline-block;width:.6em;height:.6em;border-radius:50%;margin-right:.5em;background:var(--t-bien)}
.ap-fuera{color:var(--t-suave)}
.ap-tabla form{margin:0}
.ap-tabla button{min-height:44px}
.ap-pers{display:flex;flex-wrap:wrap;gap:10px}
.ap-pers form{margin:0;max-width:100%}
.ap-pers button{white-space:normal;max-width:100%}
.ap-nota[data-mantenimiento]>:not(summary){margin:8px 16px 12px}
.ap-enlace{margin:10px 0 0}
.ap-copiar{display:inline-block;padding:11px 16px;border:1px solid var(--t-linea);border-radius:10px;font-weight:600;color:var(--acento)}
.ap-enlace code{display:block;overflow-wrap:anywhere;margin:4px 0 8px}
.ap-acciones{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0 0}
.ap-acciones form{margin:0}
`.trim();

const COMANDO_DE_PERSONA = "sh ops/hogar.sh persona <titular|pareja>";
const COMANDO_DEL_ICONO = "sh ops/instalar-icono.sh";
const HORA = (iso) => { const h = horaLocal(iso); return h === "?" ? "?" : `${fechaCorta(h)}, ${h.slice(11)}`; };
// Why there is no QR (`nombreDeLaTailnet`). With the door on, Tailscale is on this Mac. The app installed from the .dmg
// looks for it where Tailscale installs it (instalador/tailscale.sh), so there a missing program means Tailscale was
// removed. Only the development icon depends on the PATH it baked when installed: the maintainer's step names that icon.
const SIN_QR = Object.freeze({
  "sin-programa": "finco no encuentra el programa de Tailscale, así que no hay código QR. Revisa que Tailscale siga instalado en esta Mac.",
  "sin-nombre": "No encontré el nombre de esta Mac en Tailscale, así que no hay código QR. Revisa que Tailscale esté abierto y conectado.",
});
const ESTADOS = Object.freeze({ viva: ["Activo", "ap-vivo"], caducada: ["Vencido", "ap-fuera"], revocada: ["Revocado", "ap-fuera"] });

// Un comando sólo se nombra plegado y marcado (lenguaje-claro.mjs): los pasos de mantenimiento que la pantalla no hace por la persona (agregar personas, reinstalar el icono) y el comando a mano para encender la puerta.
const plegado = (paso, comando) => `<details class="ap-nota" ${MARCA_MANTENIMIENTO}><summary>Para quien mantiene la app</summary><p>${paso}: <code>${esc(comando)}</code></p></details>`;

// Se enciende desde esta pantalla, tras una confirmación: es lo mismo que `sh ops/hogar.sh instalar`, con sus guardias.
const botonEncender = () => `<form method="post" action="${RUTAS.aparatosEncender}"><button class="k-boton is-preview" type="submit">Encender la puerta</button></form>`;

function puerta(p, comando) {
  const mantenedor = plegado("Para encenderla a mano, en la terminal de la Mac", comando);
  if (p.estado === "encendida") return `<p class="ap-estado ap-vivo">Encendida: los teléfonos del hogar pueden entrar.</p>`;
  if (p.estado === "ocupada") return `<p class="ap-estado">Otro programa ocupa el puerto de la puerta${p.programa ? `: ${esc(p.programa)}` : ""}. No se enciende mientras siga ahí.</p>${mantenedor}`;
  if (p.estado === "desconocida") return `<p class="ap-estado">⊘ No pude mirar si la puerta está encendida.</p>${mantenedor}`;
  return `<p class="ap-estado">Apagada: ningún teléfono puede entrar todavía.</p><div class="ap-acciones">${botonEncender()}</div>${mantenedor}`;
}

/** Lo que se confirma antes de tocar nada: encender la puerta, sola o para emparejar. */
function confirmacion(a) {
  const c = a.confirmar;
  if (!c) return "";
  const nombre = a.personas.find((p) => p.persona === c.persona)?.nombre ?? "";
  const para = c.tipo === "encender" ? "" : c.tipo === "atajo" ? ` Después abre el código del atajo «Gasto» de ${esc(nombre)}.` : ` Después abre el código para el aparato de ${esc(nombre)}.`;
  const accion = c.tipo === "encender" ? RUTAS.aparatosEncender : c.tipo === "atajo" ? RUTAS.aparatosEmparejarAtajo : RUTAS.aparatosEmparejar;
  const persona = c.persona ? `<input type="hidden" name="persona" value="${esc(c.persona)}">` : "";
  return panel("¿Encender la puerta del hogar?", "hace falta una confirmación", `<p class="ap-nota">La puerta es lo que deja entrar a los teléfonos del hogar por tu red privada de Tailscale. Se enciende en el puerto 8094, sin abrirla a internet, y sólo la usan los aparatos que emparejes.${para}</p>
<p class="ap-nota">Si otro programa ocupa el puerto o Tailscale ya publica algo distinto, no se toca y te digo por qué.</p>
<div class="ap-acciones"><form method="post" action="${accion}">${persona}<input type="hidden" name="confirmar" value="1"><button class="k-boton is-filled" type="submit">Sí, encender la puerta</button></form>
<form method="get" action="${RUTAS.aparatos}"><button class="otra" type="submit">Ahora no</button></form></div>`);
}

// «Copiar enlace» es un enlace que sólo la ventana de la Mac atiende (copia la misma dirección del QR); un navegador
// no sabe abrirlo (Safari y Firefox muestran un error), y por eso la dirección queda escrita debajo para copiarla a mano. Sin JavaScript (D6).
function enlaceDelAtajo(url) {
  return `<div class="ap-enlace"><a class="ap-copiar" href="finco-ventana:copiar?u=${encodeURIComponent(url)}">Copiar enlace</a><p class="ap-nota">O copia la dirección a mano:</p><code>${esc(url)}</code></div>`;
}

function emparejar(a) {
  const apagada = a.puerta.estado === "apagada";
  // Con la puerta apagada el botón sigue: pide la confirmación de encenderla y sigue al código. Sólo se apaga si hay otro programa o no se sabe.
  const enciende = a.puerta.estado === "encendida" || apagada;
  const botones = a.personas.map((p) => `<form method="post" action="${RUTAS.aparatosEmparejar}"><input type="hidden" name="persona" value="${esc(p.persona)}"><button type="submit"${enciende ? "" : " disabled"}>Emparejar un aparato de ${esc(p.nombre)}</button></form>`).join("");
  // Una persona en lectura no puede emparejar el atajo: es el que escribe gastos. El botón no se ofrece.
  const atajos = a.personas.filter((p) => p.rol !== "lectura").map((p) => `<form method="post" action="${RUTAS.aparatosEmparejarAtajo}"><input type="hidden" name="persona" value="${esc(p.persona)}"><button class="otra" type="submit"${enciende ? "" : " disabled"}>Emparejar el atajo «Gasto» de ${esc(p.nombre)}</button></form>`).join("");
  const e = a.emparejamiento;
  const abierto = !e ? "" : `<div class="ap-qr">${e.svg ?? ""}<div>
<p class="ap-nota">${e.tipo === "atajo" ? "Código del atajo «Gasto» de" : "Código para el aparato de"} ${esc(e.nombre)}</p>
<p class="ap-codigo">${esc(e.codigo)}</p>
<p class="ap-nota">Vale una sola vez y hasta las ${esc(horaLocal(e.vence).slice(11))}. ${e.svg
    ? (e.tipo === "atajo" ? "En el iPhone, abre el atajo «Gasto emparejar» y escanea este código QR una sola vez." : "Apunta la cámara del teléfono al código QR: abre la entrada con el código ya puesto y sólo falta tocar «Entrar».")
    : (SIN_QR[e.sinQr] ?? "No pude dibujar el código QR.")}${e.entrada && e.tipo !== "atajo" ? ` También puedes abrir <code>${esc(e.entrada)}</code> en el teléfono y teclear el código.` : ""}</p>
${e.tipo === "atajo" && e.url ? enlaceDelAtajo(e.url) : ""}
${!e.svg && e.sinQr === "sin-programa" ? plegado("Si abres finco con el icono de una carpeta de desarrollo, en la terminal de la Mac y desde esa carpeta vuelve a instalar el icono", COMANDO_DEL_ICONO) : ""}</div></div>`;
  const hayAtajo = atajos ? `<div class="ap-pers">${atajos}</div>` : `<p class="ap-nota">Nadie con permiso de escritura puede emparejar el atajo «Gasto».</p>`;
  return `${a.personas.length ? `<div class="ap-pers">${botones}</div>` : `<p class="ap-nota">No hay personas en la lista del hogar: se agregan desde la Mac.</p>${plegado("En la terminal de la Mac", COMANDO_DE_PERSONA)}`}${a.personas.length ? hayAtajo : ""}${abierto}`;
}

function lista(a) {
  if (a.lista === "ilegible") return `<p class="ap-nota">⊘ La lista de aparatos no se pudo leer. No se cambió nada.</p>`;
  if (!a.dispositivos.length) return `<p class="ap-nota">Todavía no hay aparatos emparejados.</p>`;
  const filas = a.dispositivos.map((d) => {
    const [texto, clase] = ESTADOS[d.estado] ?? [d.estado, "ap-fuera"];
    const revocar = d.estado === "viva" ? `<form method="post" action="${RUTAS.aparatosRevocar}"><input type="hidden" name="persona" value="${esc(d.persona)}"><input type="hidden" name="id" value="${esc(d.id)}"><input type="hidden" name="tipo" value="${esc(d.tipo)}"><button class="otra" type="submit">Revocar</button></form>` : "";
    return `<tr><td>${esc(d.nombre)}</td><td>${d.tipo === "atajo" ? "Atajo «Gasto» · " : ""}${esc(d.dispositivo)}</td><td>${esc(HORA(d.creada))}</td><td>${esc(HORA(d.ultima_vez))}</td><td class="${clase} ap-estado">${esc(texto)}</td><td>${revocar}</td></tr>`;
  }).join("");
  return `<div class="tabla ap-tabla"><table><thead><tr><th>Persona</th><th>Aparato</th><th>Emparejado</th><th>Último uso</th><th>Estado</th><th></th></tr></thead><tbody>${filas}</tbody></table></div>`;
}

export function paginaAparatos(e) {
  const a = e.aparatos;
  return pagina({ titulo: "finco · aparatos", encabezado: "Aparatos", ceja: "Finanzas del hogar",
    actual: "registro", volver: { href: RUTAS.registro, texto: "Volver a Tu registro" }, css: CSS_APARATOS,
    cuerpo: franja("ap-puerta", "La puerta del hogar", "por dónde entran los teléfonos",
      `${confirmacion(a)}${panel("Estado de la puerta", "", puerta(a.puerta, a.comando))}${panel("Emparejar un aparato", "un código de un solo uso, dos minutos", emparejar(a))}${panel("Aparatos emparejados", `${a.dispositivos.length}`, lista(a))}`),
    huecos: e.huecos ?? [], acuse: e.acuse ?? null });
}
