// Servidor SINTÉTICO para el arnés de la ventana de finco (falsar-ventana-mac.sh): sirve las páginas
// mínimas con que se prueban enlaces, descarga y subida, sin ledger ni app real. Imprime su enlace de
// entrada por la salida estándar, como `ops/app.sh abrir` con FC_ABRIR=echo.
import http from "node:http";

const puerto = Number(process.argv[2]);
const pagina = (titulo, cuerpo) => `<!doctype html><meta charset="utf-8"><title>${titulo}</title><body>${cuerpo}</body>`;
// `/` and `/segunda` say how many times each was served, so the «atras» scenarios can tell a page asked for again from
// the copy WebKit kept for Back and Forward; `envios` counts the POSTs to `/mandar`, so they can tell a form sent again.
// The result of `/mandar` carries an in-page link, like Estados' «ver la lista de la bandeja», that adds a history entry.
const visitas = new Map();
const visita = (ruta) => { visitas.set(ruta, (visitas.get(ruta) ?? 0) + 1); return `<p id="visitas">${visitas.get(ruta)}</p>`; };
let envios = 0;
const inicio = () => pagina("Inicio", `
  ${visita("/")}
  <p id="envios">${envios}</p>
  <form id="formulario" method="post" action="/mandar"><input type="hidden" name="dato" value="1"><button>mandar</button></form>
  <a id="ext" href="https://example.com/fuera">fuera</a>
  <a id="mail" href="mailto:alguien@example.com">correo</a>
  <a id="script" href="javascript:alert(1)">script</a>
  <a id="interno" href="/segunda">segunda</a>
  <a id="adj" href="/descarga.pdf">descarga</a>
  <form method="post" action="/subir" enctype="multipart/form-data">
    <input type="file" id="arch" name="f"><button id="enviar">enviar</button></form>`);

// «Novedades» con los enlaces que sólo la ventana atiende; `/atacar` intenta el mismo pedido sin un clic de la persona.
const NOVEDADES = pagina("Novedades", `
  <a id="inst" href="finco-ventana:instalar">instalar</a>
  <a id="inst-v" href="finco-ventana:instalar?v=v1.1">instalar la que se ve</a>
  <a id="inst-viejo" href="finco-ventana:instalar?v=v9.9">instalar una oferta que cambió</a>
  <a id="volv" href="finco-ventana:volver">volver</a>
  <a id="busc" href="finco-ventana:buscar">buscar</a>
  <a id="otro" href="finco-ventana:formatear">otro</a>
  <iframe id="marco" srcdoc="&lt;a id=&quot;dentro&quot; href=&quot;finco-ventana:instalar&quot;&gt;x&lt;/a&gt;"></iframe>`);

// «Aparatos» con «Copiar enlace»: la dirección del QR del atajo, y las que la ventana NO debe copiar.
const APARATOS = pagina("Aparatos", `
  <a id="ok" href="finco-ventana:copiar?u=${encodeURIComponent("http://maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefgh")}">copiar</a>
  <a id="otra-ruta" href="finco-ventana:copiar?u=${encodeURIComponent("http://maquina-sint.tail0000.ts.net:8094/otra?codigo=x")}">otra ruta</a>
  <a id="esquema" href="finco-ventana:copiar?u=${encodeURIComponent("javascript:alert(1)")}">esquema</a>
  <iframe id="marco" src="/marco-copiar"></iframe>`);

// «Tus hogares» with «Abrir» for a household that opens (row 2) and one still being made (row 1), and a row out of range.
const HOGARES = pagina("Hogares", `
  <a id="abrir-2" href="finco-ventana:cambiarhogar?fila=2">abrir Casa padres sint</a>
  <a id="abrir-1" href="finco-ventana:cambiarhogar?fila=1">abrir un hogar sin terminar</a>
  <a id="abrir-x" href="finco-ventana:cambiarhogar?fila=12">abrir una fila que no existe</a>`);

// «Tu registro» with the «Tus datos» links, the accountant's package (and one link the window must not read); the frame
// tries the same request without being the main page.
const REGISTRO = pagina("Registro", `
  <a id="exp" href="finco-ventana:exportar">exportar</a>
  <a id="imp" href="finco-ventana:importar">importar</a>
  <a id="borrar" data-borrar-copia href="finco-ventana:borrarcopia">borrar la copia anterior</a>
  <a id="cont" href="finco-ventana:contador?a=2025&amp;p=Ana">paquete para tu contador</a>
  <a id="cont-malo" href="finco-ventana:contador?a=20x5&amp;p=Ana">paquete con un año mal escrito</a>
  <iframe id="marco" srcdoc="&lt;a id=&quot;dentro&quot; href=&quot;finco-ventana:exportar&quot;&gt;x&lt;/a&gt;"></iframe>`);

// A shared book's pages and a finance household's board, each saying its household's kind as finco's pages do
// (`x-finco-hogar`, `scripts/lib/app-local/rutas/libro.mjs`): the «libro» scenario watches the Go menu follow it.
const TIPO_DE_LA_PAGINA = Object.freeze({ "/tarjetas": "libro-compartido", "/libro/saldos": "libro-compartido", "/libro/resumen": "libro-compartido", "/tablero": "finanzas" });

http.createServer((req, res) => {
  const ruta = new URL(req.url, "http://x").pathname;
  // `no-store` as finco's own pages send it (CABECERAS_APP_LOCAL): over http WebKit still keeps such a page for Back.
  const html = (c) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); res.end(c); };
  if (ruta === "/entrar") { res.writeHead(303, { location: "/", "set-cookie": "s=1; Path=/" }); return res.end(); }
  if (ruta === "/") return html(inicio());
  if (ruta === "/novedades") return html(NOVEDADES);
  if (ruta === "/aparatos") return html(APARATOS);
  if (ruta === "/registro") return html(REGISTRO);
  if (ruta === "/hogares") return html(HOGARES);
  if (Object.hasOwn(TIPO_DE_LA_PAGINA, ruta)) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-finco-hogar": TIPO_DE_LA_PAGINA[ruta] });
    return res.end(pagina(ruta, `<p>${ruta}</p>`));
  }
  // Un marco del MISMO origen: el origen no lo frena, sólo el que el clic sea de la página principal.
  if (ruta === "/marco-copiar") return html(pagina("Marco", `<a id="dentro" href="finco-ventana:copiar?u=${encodeURIComponent("http://maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=zzzzzzzz")}">x</a>`));
  if (ruta === "/segunda") return html(pagina("Segunda", `${visita(ruta)}<p>dos</p>`));
  if (ruta === "/mandar" && req.method === "POST") {
    req.resume();
    return req.on("end", () => html(pagina("Resultado", `<p id="envios">${++envios}</p><a id="ancla" href="#abajo">abajo</a>
      <a id="interno" href="/segunda">segunda</a><p id="abajo">abajo</p>`)));
  }
  if (ruta === "/descarga.pdf") {
    res.writeHead(200, { "content-type": "application/pdf", "content-disposition": 'attachment; filename="estado.pdf"' });
    return res.end("%PDF-1.4 sintetico");
  }
  if (ruta === "/subir" && req.method === "POST") {
    const partes = [];
    req.on("data", (d) => partes.push(d));
    return req.on("end", () => {
      const cuerpo = Buffer.concat(partes).toString("latin1");
      const nombre = /filename="([^"]*)"/.exec(cuerpo)?.[1] ?? "";
      html(pagina("Subido", `<p id="out">${nombre}:${cuerpo.includes("%PDF-1.4 subido") ? "contenido-ok" : "sin-contenido"}</p>`));
    });
  }
  res.writeHead(404); res.end();
}).listen(puerto, "127.0.0.1", () => console.log(`http://127.0.0.1:${puerto}/entrar?t=sintetico`));
