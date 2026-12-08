// version-verde — una versión `v*` sólo se etiqueta desde un commit cuyo `suite` de main terminó verde.
// Puro: recibe las corridas que devolvió la API de Actions; no toca red ni disco.
//
// POR QUÉ EXISTE. v1.0.5, v1.1 y v1.2 se etiquetaron sobre commits rojos: «CI verde» antes de
// cortar era la memoria de quien cortaba. La tanda lenta corre sólo en main (FIC-4), así que el
// veredicto que cuenta para una versión es el de la corrida de PUSH A MAIN de ese commit exacto,
// con todas sus tandas; la corrida del PR no basta y la de otro commit tampoco.
//
// LEAK-SAFE: sólo SHA, estados y conteos.

/**
 * @param {{head_sha?:string, head_branch?:string, event?:string, status?:string, conclusion?:string|null}[]} corridas
 * @param {string} sha  el commit que se quiere etiquetar (40 hex).
 * @returns {{ok:boolean, motivo:string}}
 */
export function veredictoDeVerde(corridas, sha) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) return { ok: false, motivo: "sha-invalido" };
  const deMain = (corridas ?? []).filter(
    (c) => c.head_sha === sha && c.head_branch === "main" && c.event === "push",
  );
  if (deMain.length === 0) return { ok: false, motivo: "sin-corrida-de-main" };
  // Un re-run reemplaza al intento anterior en la API: si alguna corrida de main de este commit
  // terminó verde, el commit tiene su suite verde; si no, el motivo es el del último intento.
  if (deMain.some((c) => c.status === "completed" && c.conclusion === "success")) {
    return { ok: true, motivo: "verde" };
  }
  if (deMain.some((c) => c.status !== "completed")) return { ok: false, motivo: "suite-sin-terminar" };
  return { ok: false, motivo: "suite-roja" };
}
