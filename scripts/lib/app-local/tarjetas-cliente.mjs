// app-local/tarjetas-cliente — the BOUNDED JavaScript of «Tus tarjetas»: it adds the destination line under the message
// box, sends a chosen PDF at once and reloads a page that waits for the CFO's answer. In a shared book it does the same for
// the book's box (the line it reads and the receipt it carries) and copies «Resumen del mes». The page works without it.
//
// Served as its own file (`GET /tarjetas.js`, `script-src 'self'`): nothing inline, nothing from outside, no `on*=` handler.
// Its only request is that reload and it keeps no state; the classifier it runs is the server's own source text
// (`mensaje.mjs`, `libro-linea.mjs`), so the line it shows is the answer the server will give.
import { clasificarMensaje, describirDestino } from "./mensaje.mjs";
import { leerLineaDelLibro, destinoDelLibro } from "./libro-linea.mjs";
import { PESOS_PARA_EL_NAVEGADOR } from "../pesos.mjs";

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
  const libro = document.querySelector("[data-libro-caja]");
  if (libro) {
    ${PESOS_PARA_EL_NAVEGADOR}
    const leerLineaDelLibro = ${leerLineaDelLibro.toString()};
    const destinoDelLibro = ${destinoDelLibro.toString()};
    const personas = JSON.parse(libro.dataset.personas || "[]");
    const yo = libro.dataset.yo ? Number(libro.dataset.yo) : null;
    const fondo = libro.dataset.fondo ? JSON.parse(libro.dataset.fondo) : null;
    const texto = libro.querySelector("[data-libro-texto]");
    const recibo = libro.querySelector("[data-libro-recibo]");
    const fila = libro.querySelector("[data-libro-archivo]");
    const nombre = libro.querySelector("[data-libro-archivo-nombre]");
    const destino = libro.querySelector("[data-libro-destino]");
    const tope = Number(libro.dataset.tope);
    let aviso = "";
    const pintar = () => {
      const conRecibo = Boolean(recibo.files && recibo.files.length);
      fila.hidden = !conRecibo;
      nombre.textContent = conRecibo ? recibo.files[0].name : "";
      destino.textContent = aviso || destinoDelLibro(leerLineaDelLibro(texto.value, personas, yo, fondo), { hogar: libro.dataset.hogar, personas, conRecibo, fondo }, pesos);
    };
    texto.addEventListener("input", () => { aviso = ""; pintar(); });
    recibo.addEventListener("change", () => {
      // The door keeps no byte past its cap: a receipt too big is said here, before anything is sent.
      aviso = recibo.files && recibo.files.length && recibo.files[0].size > tope ? "El recibo pasa de 10 MB: elige una foto o un PDF más chico." : "";
      if (aviso) recibo.value = "";
      pintar();
    });
    libro.querySelector("[data-libro-quitar]").addEventListener("click", () => { recibo.value = ""; aviso = ""; pintar(); });
    libro.querySelector("form").addEventListener("submit", (e) => {
      if (leerLineaDelLibro(texto.value, personas, yo, fondo).tipo !== "gasto") e.preventDefault();
    });
    pintar();
  }
  // «Adjuntar recibo» on a card: choosing the file sends it, so its «Guardar recibo» is only for a page with no script.
  for (const archivo of document.querySelectorAll("[data-libro-adjuntar]")) {
    const enviar = archivo.form.querySelector("[data-libro-adjuntar-enviar]");
    if (enviar) enviar.hidden = true;
    archivo.addEventListener("change", () => { if (archivo.files && archivo.files.length) archivo.form.requestSubmit(); });
  }
  // «Copiar» exists only where the browser lets a page write the clipboard; without it the text stays there to select.
  const copiar = document.querySelector("[data-libro-copiar]");
  if (copiar && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    const dicho = document.querySelector("[data-libro-copiado]");
    copiar.hidden = false;
    copiar.addEventListener("click", () => {
      navigator.clipboard.writeText(document.querySelector("[data-libro-resumen]").textContent)
        .then(() => { dicho.textContent = "Copiado: pégalo donde quieras mandarlo."; }, () => { dicho.textContent = "No se pudo copiar: selecciona el texto y cópialo."; });
    });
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
