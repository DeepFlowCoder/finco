// abrir-hogar — opens the household the way the window does: it enters through the single-use link `servidor` prints
// and asks for screens with the cookie `/entrar` leaves. It says WHICH version runs (the header's chip) and whether the
// household ledger opened with its rows. It is the proof that a version «opened the ledger», which is what makes it installed.
//
// The cookie is sent by hand, without the Secure attribute: the server is http://127.0.0.1 and there is no other way
// for a client without a browser to send it back.
const RE_ENLACE = /http:\/\/127\.0\.0\.1:\d+\/entrar\?[^\s"']*t=[A-Za-z0-9_-]+/;

/** The entry link inside what `servidor` printed, or null. */
export const enlaceDe = (salida) => RE_ENLACE.exec(salida)?.[0] ?? null;

const cookieDe = (res) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");

/**
 * @returns {Promise<{version:string|null, etiquetas:string[]}>}  what the header says and which of `esperadas` appear in «Tu registro».
 */
export async function abrirHogar({ enlace, esperadas = [], fetchFn = fetch }) {
  if (!RE_ENLACE.test(enlace ?? "")) throw new Error("enlace-invalido");
  const origen = new URL(enlace).origin;
  const entrada = await fetchFn(enlace, { redirect: "manual", signal: AbortSignal.timeout(30000) });
  const cookie = cookieDe(entrada);
  if (!cookie) throw new Error("entrada-sin-cookie");
  const pedir = async (ruta) => {
    const r = await fetchFn(`${origen}${ruta}`, { headers: { cookie }, redirect: "manual", signal: AbortSignal.timeout(30000) });
    if (r.status !== 200) throw new Error(`pantalla-${ruta.slice(1)}-http-${r.status}`);
    return r.text();
  };
  const registro = await pedir("/registro");
  const version = /<a class="version"[^>]*><span>(v\d+\.\d+(?:\.\d+)?)/.exec(registro)?.[1] ?? null;
  return { version, etiquetas: esperadas.filter((e) => registro.includes(e)) };
}
