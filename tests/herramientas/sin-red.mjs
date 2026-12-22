// sin-red — a `--import` preload that refuses every outbound connection that is not loopback and writes each
// attempt (one line, the host only) to the file in FC_SIN_RED_REGISTRO. The household journey preloads it in the app
// and in every Node child the app starts (NODE_OPTIONS travels to children), so «nothing leaves the machine» is a
// measurement and not a promise. It judges names and addresses before any socket opens; a Unix socket is local.
import dns from "node:dns";
import net from "node:net";
import { appendFileSync } from "node:fs";

const REGISTRO = process.env.FC_SIN_RED_REGISTRO;
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|localhost|::ffff:127\.\d+\.\d+\.\d+)$/i;

function negar(host, via) {
  if (REGISTRO) appendFileSync(REGISTRO, `${via} ${host}\n`);
  const e = new Error(`sin-red: ${via} a ${host} negado`);
  e.code = "ECONNREFUSED";
  return e;
}

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...llamada) {
  // `net.connect(port, host)` reaches here as ONE array of already-normalised arguments; reading it as options would skip the check.
  const args = Array.isArray(llamada[0]) ? llamada[0] : llamada;
  const o = args[0];
  if (o && typeof o === "object" && !Array.isArray(o) && o.path === undefined) {
    const host = String(o.host ?? "localhost");
    if (!LOOPBACK.test(host)) { queueMicrotask(() => this.destroy(negar(host, "connect"))); return this; }
  } else if (typeof o === "number" || typeof o === "string" && args.length > 1) {
    const host = typeof args[1] === "string" ? args[1] : "localhost";
    if (!LOOPBACK.test(host)) { queueMicrotask(() => this.destroy(negar(host, "connect"))); return this; }
  }
  return connect.apply(this, llamada);
};

const lookup = dns.lookup;
dns.lookup = function (host, ...resto) {
  if (host && !LOOPBACK.test(String(host))) {
    const cb = resto.at(-1);
    const e = negar(host, "dns");
    if (typeof cb === "function") return queueMicrotask(() => cb(e));
    throw e;
  }
  return lookup.call(this, host, ...resto);
};
for (const f of ["resolve", "resolve4", "resolve6"]) {
  const real = dns[f];
  dns[f] = function (host, ...resto) {
    const cb = resto.at(-1);
    const e = negar(host, "dns");
    if (typeof cb === "function") return queueMicrotask(() => cb(e));
    return real.call(this, host, ...resto);
  };
}
