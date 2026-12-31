import { fileURLToPath } from "node:url";
// Stand-ins for the three programs the «Lo que sale de esta Mac» panel asks (`lsof`, `ps`, `tailscale serve status --json`), so a test follows the
// readers to every row on synthetic answers and this Mac's processes and network are never asked. Used through `ctx.aparatos.correr`.
// A household door is recognised by the script of its installation's folder, as `ps` prints it. By default the receiver runs from this copy.
const guion = fileURLToPath(new URL("../../scripts/onboarding-formulario.mjs", import.meta.url));
const fallo = (code) => Object.assign(new Error(`utilería: salida ${code}`), { code, stdout: "" });

/**
 * `escuchaTablero`: `nadie` (lsof exits 1), `receptor` (our `--tablero` receiver), `otro` (another program) or `error` (lsof fails).
 * `carpetas`: by door port, the installation folder whose script that door's receiver runs (default: this copy's).
 * `serve`: the text `tailscale serve status --json` prints, `""` for no rules, or `null` when the program fails.
 */
export function redDeUtileria({ escuchaHogar = "nadie", escuchaTablero = "nadie", escuchaHogar2 = "nadie", serve = "", carpetas = {} } = {}) {
  const listeners = [["8094", "4241", escuchaHogar, "--hogar"], ["8095", "4242", escuchaTablero, "--tablero"], ["8194", "4243", escuchaHogar2, "--hogar"]];
  return async (program, args) => {
    const command = [program, ...args].join(" ");
    for (const [port, pid, listener, mode] of listeners) {
      if (command === `lsof -nP -t -iTCP:${port} -sTCP:LISTEN`) {
        if (listener === "nadie") throw fallo(1);
        if (listener === "error") throw fallo(2);
        return { stdout: `${pid}\n` };
      }
      if (command === `ps -o command= -p ${pid}`) return { stdout: listener === "receptor" ? `node ${mode !== "--hogar" ? "scripts/onboarding-formulario.mjs" : carpetas[port] ? `${carpetas[port]}/scripts/onboarding-formulario.mjs` : guion} ${mode} --puerto ${port}\n` : `python3 -m http.server ${port}\n` };
    }
    if (command === "tailscale serve status --json" && serve !== null) return { stdout: serve };
    throw fallo(2);
  };
}

/** What Serve prints for the published doors; `destino*` is where each forwards and `funnel` marks an entry that allows Funnel. */
export function serveDeUtileria({ tablero = false, hogar = false, hogar2 = false, destinoTablero = "127.0.0.1:8095", destinoHogar = "127.0.0.1:8094", funnel = false } = {}) {
  const TCP = {};
  if (tablero) TCP["8095"] = { TCPForward: destinoTablero };
  if (hogar) TCP["8094"] = { TCPForward: destinoHogar };
  if (hogar2) TCP["8194"] = { TCPForward: "127.0.0.1:8194" };
  return JSON.stringify({ TCP, ...(funnel ? { AllowFunnel: { "mac-sint.ejemplo.invalid:443": true } } : {}) });
}
