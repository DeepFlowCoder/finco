// app-local/tarjetas-cliente — the BOUNDED JavaScript of «Tus tarjetas»: it only adds the destination line under the message
// box and sends a chosen PDF at once. The page works without it through plain forms.
//
// Served as its own file (`GET /tarjetas.js`, `script-src 'self'`): nothing inline, nothing from outside, no `on*=` handler.
// It makes no request of its own and keeps no state; the classifier it runs is the server's own source text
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
      if (preguntar) preguntar.hidden = c.tipo !== "nada";
    };
    texto.addEventListener("input", pintar);
    form.addEventListener("submit", (e) => {
      const c = clasificarMensaje(texto.value, funciones).tipo;
      if (c === "vacio" || c === "nada") e.preventDefault();
    });
    pintar();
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
