// A household's phone door for journey tests: the REAL request handler of the door (identity page, enrolment, sessions, cookie name,
// household name in the manifest) behind a real HTTP server. Only the port (an ephemeral one instead of the row's) and Tailscale's
// whois (answered with a fixed synthetic node) are stand-ins. Usage: node puerta-real.mjs <folder> <tailnet host> <login>; it prints its port.
import { createServer } from "node:http";
import { configuracionHogar, crearManejadorHogar, leerCuerpoHogar } from "../../scripts/lib/hogar-receptor.mjs";

const [raiz, host, login] = process.argv.slice(2);
const config = configuracionHogar({ hogar: true, "tailnet-host": host, raiz });
const manejar = crearManejadorHogar({ config, apagar() {}, quienEs: () => ({ id: "nodo-sint", login }), version() {} });
createServer((req, res) => {
  const trozos = [];
  req.on("data", (t) => trozos.push(t));
  req.on("end", async () => {
    const [ruta, consulta = ""] = (req.url ?? "/").split("?");
    const c = leerCuerpoHogar({ metodo: req.method, ruta, tipo: req.headers["content-type"], crudo: Buffer.concat(trozos).toString("utf8") });
    const r = await manejar({ metodo: req.method, ruta, consulta: Object.fromEntries(new URLSearchParams(consulta)), cuerpo: c.cuerpo ?? {}, formato: c.formato,
      cabeceras: req.headers, remoto: req.socket.remoteAddress });
    res.writeHead(r.codigo, { "content-type": r.tipo ?? "text/html; charset=utf-8", ...r.cabeceras });
    res.end(r.cuerpo);
  });
}).listen(0, "127.0.0.1", function escuchando() { console.log(this.address().port); });
