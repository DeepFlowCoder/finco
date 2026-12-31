// A save of the shared book that dies for real between its commit and its receipt's name: a child process runs `aplicar` and is
// killed by SIGKILL at the rename, so the expense is committed, the receipt stays staged and the child's lock is left behind.
import { spawnSync } from "node:child_process";
import { raizDeCandados } from "../../scripts/lib/candado-escritura.mjs";

export function guardarYMorir(raiz, actor, acto, token) {
  const { recibo_bytes: bytes, ...resto } = acto;
  const libro = new URL("../../scripts/lib/libro-disco.mjs", import.meta.url).href;
  const guion = `import { aplicar, contextoDelHogar } from ${JSON.stringify(libro)};
const e = JSON.parse(process.argv[1]); const acto = { ...e.resto, recibo_bytes: Buffer.from(e.bytes, "base64") };
aplicar(contextoDelHogar(e.raiz), e.actor, acto, e.token, undefined, { nombrar: () => process.kill(process.pid, "SIGKILL") });`;
  return spawnSync(process.execPath, ["--input-type=module", "-e", guion, JSON.stringify({ raiz, actor, resto, bytes: bytes.toString("base64"), token })],
    { encoding: "utf8", env: { ...process.env, FC_CANDADOS_RAIZ: raizDeCandados() } });
}
