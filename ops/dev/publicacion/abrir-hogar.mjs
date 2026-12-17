// abrir-hogar — abre el hogar como lo hace la ventana: entra por el enlace de un solo uso que imprime `servidor`
// y pide pantallas con la cookie que deja `/entrar`. Dice QUÉ versión corre (el chip de la cabecera) y si el libro
// del hogar abrió con sus filas. Es la prueba de que una versión «abrió el libro», que es lo que la hace instalada.
//
// La cookie se manda a mano, sin el atributo Secure: el servidor es http://127.0.0.1 y no hay otro modo de que un
// cliente sin navegador la devuelva.
const RE_ENLACE = /http:\/\/127\.0\.0\.1:\d+\/entrar\?[^\s"']*t=[A-Za-z0-9_-]+/;

/** El enlace de entrada dentro de lo que `servidor` imprimió, o null. */
export const enlaceDe = (salida) => RE_ENLACE.exec(salida)?.[0] ?? null;

const cookieDe = (res) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");

/**
 * @returns {Promise<{version:string|null, etiquetas:string[]}>}  lo que dice la cabecera y cuáles de `esperadas` aparecen en «Tu registro».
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
  if (process.env.FC_DEPURAR) console.error(registro.match(/<a class="version"[^\n]*/)?.[0]);
  const version = /<a class="version"[^>]*><span>(v\d+\.\d+(?:\.\d+)?)/.exec(registro)?.[1] ?? null;
  return { version, etiquetas: esperadas.filter((e) => registro.includes(e)) };
}
