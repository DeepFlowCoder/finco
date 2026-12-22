// hooks-ruta — does this clone run the repository's git hooks? Git runs `.githooks/pre-push` (the
// privacy guard of what leaves) only where `core.hooksPath` names that folder, and a fresh clone has
// no such setting. The server judges every commit on its own, so this is no longer the only guard,
// but a clone that skips the local one learns about a finding only after pushing it.
//
// The path has to be ABSOLUTE: a relative one resolves inside each worktree's own tree, so a branch
// without the hook folder runs no guard at all (AGENTS.md, «This is the public home»).
//
// PURE: it judges the facts the caller observes; the `git config` read lives in `self-audit.mjs`.

/**
 * @param {{hooksPath: string|null, enCI: boolean, hayGit: boolean}} hechos
 *   `hooksPath` is the value of `core.hooksPath` as git reports it (`null` when unset); `hayGit` is
 *   whether the folder is a git clone at all (an installed copy of the app is not).
 * @returns {{estado: "ok"|"alarma"|"omitido", rompe: boolean, motivo: string}}
 */
export function veredictoHooksPath({ hooksPath, enCI, hayGit }) {
  if (!hayGit) return { estado: "omitido", rompe: false, motivo: "no es un clon de git" };
  if (enCI) return { estado: "omitido", rompe: false, motivo: "en el servidor; el trabajo privacidad juzga cada commit" };
  const valor = (hooksPath ?? "").trim();
  if (!valor) return { estado: "alarma", rompe: true, motivo: "core.hooksPath no está definido" };
  if (!valor.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(valor)) return { estado: "alarma", rompe: true, motivo: "core.hooksPath es relativo" };
  return { estado: "ok", rompe: false, motivo: "ruta absoluta" };
}
