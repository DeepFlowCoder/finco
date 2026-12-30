// app-local/tarjetas-cliente — the BOUNDED JavaScript of «Tus tarjetas»: it adds the destination line under the message
// box, sends a chosen PDF at once and reloads a page that waits for the CFO's answer. The page works without it through plain forms.
//
// Served as its own file (`GET /tarjetas.js`, `script-src 'self'`): nothing inline, nothing from outside, no `on*=` handler.
// Its only request is that reload and it keeps no state; the classifier it runs is the server's own source text
// (`mensaje.mjs`), so the line it shows is the answer the server will give.
import { clasificarMensaje, describirDestino } from "./mensaje.mjs";

export const JS_TARJETAS_CLIENTE = `(() => {
  "use strict";
  const clasificarMensaje = ${clasificarMensaje.toString()};
  const describirDestino = ${describirDestino.toString()};
  const caja = document.querySelector("[data-caja]");
  if (caja) {
    const form = caja.querySelector("form.tj-texto");
    const texto = caja.querySelector("[data-caja-texto]");
    const destino = document.querySelector("[data-caja-destino]");
    const enviar = caja.querySelector("[data-caja-enviar]");
    const preguntar = caja.querySelector("[data-caja-preguntar]");
    const funciones = JSON.parse(caja.dataset.funciones || "[]");
    const pintar = () => {
      const c = clasificarMensaje(texto.value, funciones);
      const f = funciones.find((x) => x.clave === c.clave);
      destino.textContent = describirDestino(c, f ? f.nombre : "", caja.dataset.hogar, caja.dataset.cfo || null);
      form.action = c.tipo === "gasto" ? caja.dataset.gasto : caja.dataset.mensaje;
      if (enviar) enviar.textContent = c.tipo === "gasto" ? "Anotar" : "Enviar";
      if (preguntar) preguntar.formAction = caja.dataset.mensaje;
      if (preguntar) preguntar.hidden = !((c.tipo === "nada" && caja.dataset.sinCfo === undefined) || (caja.dataset.cfo && (c.tipo === "funcion" || c.tipo === "guia")));
    };
    texto.addEventListener("input", pintar);
    form.addEventListener("submit", (e) => {
      if (e.submitter && e.submitter === preguntar) return;
      const c = clasificarMensaje(texto.value, funciones).tipo;
      if (c === "vacio" || c === "nada") e.preventDefault();
    });
    pintar();
  }
  // A question still being answered reloads the page, but never over a draft: only a page read by GET with an empty box, no chosen file and no PDF note.
  if (document.querySelector("[data-actualizar]") && typeof setInterval === "function") {
    setInterval(() => {
      const t = document.querySelector("[data-caja-texto]");
      const hayArchivo = [...document.querySelectorAll("input[data-subir-pdf]")].some((i) => i.files && i.files.length);
      const hayNota = [...document.querySelectorAll("input[name=nota]")].some((i) => i.value);
      if (t && !t.value && !hayArchivo && !hayNota) location.reload();
    }, 2000);
  }
  for (const pdf of document.querySelectorAll("input[data-subir-pdf]")) {
    pdf.addEventListener("change", () => {
      if (!pdf.files || !pdf.files.length) return;
      const nota = pdf.form.querySelector("[name=nota]");
      const texto = document.querySelector("[data-caja-texto]");
      if (nota && texto && pdf.hasAttribute("data-con-nota") && texto.value.trim()) nota.value = texto.value;
      pdf.form.requestSubmit();
    });
  }
})();
`;
