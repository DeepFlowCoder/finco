// juez-flujos — the publication rules that live in the files of `.github/workflows/`, read as structure (what
// triggers, what needs what, who may publish) and not as loose text. Pure: it takes the text.
// It is not a YAML interpreter: it reads the shape these workflows use (two-space keys under `jobs:`), and any shape it
// does not understand it leaves red instead of passing it.
// `publicacion-flujos.test.mjs` runs it on the repository's files; there each rule is tested by sabotaging the text.

/** The jobs of a workflow: `{ nombre: { texto, needs[], runsOn, permisos, usa[] } }`. */
export function trabajos(texto) {
  const i = texto.search(/^jobs:\s*$/m);
  if (i < 0) throw new Error("flujo-sin-jobs");
  const cuerpo = texto.slice(i).split("\n").slice(1);
  const out = {};
  let actual = null;
  for (const linea of cuerpo) {
    const m = /^  ([A-Za-z][\w-]*):\s*$/.exec(linea);
    if (m) { actual = { texto: "" }; out[m[1]] = actual; continue; }
    if (actual) actual.texto += `${linea}\n`;
  }
  for (const t of Object.values(out)) {
    const lista = /^    needs:\s*\[([^\]]*)\]\s*$/m.exec(t.texto)?.[1] ?? /^    needs:\s*([\w-]+)\s*$/m.exec(t.texto)?.[1] ?? "";
    t.needs = lista.split(",").map((s) => s.trim()).filter(Boolean);
    t.runsOn = /^    runs-on:\s*(.+?)\s*$/m.exec(t.texto)?.[1] ?? null;
    t.permisos = /^    permissions:/m.test(t.texto);
    t.usa = [...t.texto.matchAll(/^\s*(?:- )?(uses:\s+\S.*)$/gm)].map((m) => m[1].trim());
  }
  return out;
}

function precede(js, a, b, visto = new Set()) {
  // is `a` a requirement (direct or not) of `b`?
  if (visto.has(b)) return false;
  visto.add(b);
  const necesita = js[b]?.needs ?? [];
  return necesita.includes(a) || necesita.some((n) => precede(js, a, n, visto));
}

/** @returns {string[]} the rules of `release.yml` that do not hold; empty if all do. */
export function juzgarPublicacion(texto) {
  const f = [];
  const js = trabajos(texto);
  const bloque = (n) => js[n]?.texto ?? "";
  for (const n of ["decidir", "armar", "borrador", "firma", "ensayo", "publicar", "verificar"]) if (!js[n]) f.push(`falta-el-trabajo-${n}`);
  if (f.length) return f;

  const en = texto.slice(0, texto.search(/^jobs:\s*$/m));
  // Trigger: only the end of the main suite and a manual repeat. A tag push (or nothing) does NOT publish.
  if (/^\s*push:/m.test(en) || /^\s*tags:/m.test(en)) f.push("dispara-con-push-o-etiqueta");
  if (!/^\s*workflow_run:[\s\S]*?workflows:\s*\[suite\][\s\S]*?branches:\s*\[main\]/m.test(en)) f.push("no-espera-la-suite-de-main");
  if (!/^permissions:\s*\{\}\s*$/m.test(en)) f.push("permisos-de-arriba-no-vacios");
  for (const [n, j] of Object.entries(js)) if (!j.permisos) f.push(`${n}-sin-permisos-propios`);

  // The gate: it runs only on the GREEN end of a push to main of this repository, and it is the first job.
  const puerta = bloque("decidir");
  for (const necesario of ["conclusion == 'success'", "event == 'push'", "head_branch == 'main'", "head_repository.full_name == github.repository"]) {
    if (!puerta.includes(necesario)) f.push(`la-puerta-no-exige-${necesario.split(" ")[0].replace(/[.']/g, "-")}`);
  }
  if (!puerta.includes("ops/dev/publicacion/decidir.mjs")) f.push("la-puerta-no-corre-decidir");
  if (js.decidir.needs.length) f.push("decidir-no-es-el-primero");

  // The chain: armar → borrador → firma → ensayo → publicar → verificar, all behind the gate.
  for (const [antes, despues] of [["decidir", "armar"], ["armar", "borrador"], ["borrador", "firma"], ["firma", "ensayo"], ["ensayo", "publicar"], ["publicar", "verificar"]]) {
    if (!precede(js, antes, despues)) f.push(`${despues}-no-espera-a-${antes}`);
  }
  if (!js.publicar.needs.includes("ensayo")) f.push("publicar-no-necesita-el-ensayo");
  // The maintainer's signature gates both the rehearsal and the publication, and publication compares the .sig it published.
  if (!js.ensayo.needs.includes("firma")) f.push("el-ensayo-no-necesita-la-firma");
  if (!js.publicar.needs.includes("firma")) f.push("publicar-no-necesita-la-firma");
  if (!bloque("firma").includes("ops/dev/firma/verificar-borrador.mjs")) f.push("la-firma-no-corre-verificar-borrador");
  if (!bloque("publicar").includes(".dmg.sig")) f.push("publicar-no-compara-la-firma");
  if (!bloque("armar").includes("needs.decidir.outputs.publicar == 'true'")) f.push("armar-no-pregunta-a-la-puerta");

  // Draft first; only `publicar` publishes it and only `publicar` pushes the tag.
  if (!/gh release create\b[^\n]*\\?\n?[^\n]*--draft/.test(bloque("borrador"))) f.push("el-borrador-no-es-borrador");
  // The notes name the PDF readers the dmg carries, from the pin that armar's packaging held them to.
  if (!/^\s+node ops\/dev\/pin-readers\.mjs notes\s*$/m.test(bloque("borrador"))) f.push("notes-do-not-name-the-readers");
  for (const [n, j] of Object.entries(js)) {
    if (n !== "publicar" && /draft=false/.test(j.texto)) f.push(`${n}-publica`);
    if (n !== "publicar" && /git push\b/.test(j.texto)) f.push(`${n}-empuja`);
    if (n !== "borrador" && /gh release create\b/.test(j.texto)) f.push(`${n}-crea-la-version`);
  }
  if (!/draft=false/.test(bloque("publicar"))) f.push("publicar-no-publica");
  if (!bloque("publicar").includes("cmp ")) f.push("publicar-no-compara-los-bytes-ensayados");
  // A tag the ruleset forbids deleting may already be on the commit after a failed run: publishing must resume from it.
  if (!bloque("publicar").includes("git ls-remote origin")) f.push("publicar-no-reanuda");

  // One chip, with a provenance attestation.
  if (/macos-15-intel|x86_64\.dmg|--chip "?\$\{\{ matrix/.test(texto) || /matrix:/.test(texto)) f.push("sigue-armando-intel");
  if (!/^macos-\d+$/.test(js.armar.runsOn ?? "")) f.push("armar-no-corre-en-macos");
  if (!/actions\/attest-build-provenance@[0-9a-f]{40}/.test(bloque("armar"))) f.push("sin-constancia-de-procedencia");
  if (!/^\s+id-token:\s*write\s*$/m.test(bloque("armar")) || !/^\s+attestations:\s*write\s*$/m.test(bloque("armar"))) f.push("armar-sin-permiso-de-constancia");

  // The rehearsal runs on a Mac with the previously published dmg; what comes after is checked live.
  if (!/^macos-\d+$/.test(js.ensayo.runsOn ?? "")) f.push("el-ensayo-no-corre-en-macos");
  if (!bloque("ensayo").includes("ops/dev/publicacion/ensayar.mjs")) f.push("el-ensayo-no-corre-ensayar");
  if (!bloque("verificar").includes("ops/dev/publicacion/comprobar-publicada.mjs")) f.push("verificar-no-comprueba-en-vivo");
  if (!bloque("verificar").includes("gh attestation verify")) f.push("verificar-no-comprueba-la-procedencia");

  // The household journey on the installed dmg (FINC-132): a version that requires it is published only if it was green.
  if (!js.recorrido) f.push("falta-el-trabajo-recorrido");
  else {
    if (!/uses:\s*\.\/\.github\/workflows\/recorrido-mac\.yml\s*$/m.test(bloque("recorrido"))) f.push("recorrido-no-llama-al-flujo");
    if (!js.publicar.needs.includes("recorrido")) f.push("publicar-no-necesita-el-recorrido");
    if (!bloque("decidir").includes("ops/dev/publicacion/puerta-recorrido.mjs")) f.push("la-puerta-no-decide-el-recorrido");
    // A skipped need skips its dependants unless `if` says otherwise; a red one must still stop the publication.
    const si = /^    if:\s*(.+)$/m.exec(bloque("publicar"))?.[1] ?? "";
    if (!si.includes("needs.recorrido.result == 'success'") || !si.includes("needs.decidir.outputs.exige != 'true'")) f.push("publicar-no-exige-el-recorrido-verde");
    const siVerificar = /^    if:\s*(.+)$/m.exec(bloque("verificar"))?.[1] ?? "";
    if (!siVerificar.includes("needs.publicar.result == 'success'")) f.push("verificar-no-sale-con-el-recorrido-saltado");
    if (!bloque("decidir").includes("case \"$exige\" in true|false)")) f.push("la-puerta-del-recorrido-falla-abierta");
    if (!si.includes("needs.ensayo.result == 'success'")) f.push("publicar-no-exige-el-ensayo-verde");
  }
  return [...new Set(f)];
}

/**
 * @returns {string[]} the rules of `recorrido-mac.yml`: it runs on a Mac, daily and by hand, keeps the screenshots even when
 * red, takes no secret and has no `paths:` filter (a filtered check does not run and reads as green).
 */
export function juzgarRecorrido(texto) {
  const f = [];
  if (texto.search(/^jobs:\s*$/m) < 0) return ["flujo-sin-jobs"];
  const en = texto.slice(0, texto.search(/^jobs:\s*$/m));
  for (const disparo of ["workflow_call", "schedule", "workflow_dispatch"]) if (!new RegExp(`^  ${disparo}:`, "m").test(en)) f.push(`sin-disparo-${disparo}`);
  if (/^\s*paths(-ignore)?:/m.test(texto)) f.push("filtra-por-paths");
  if (/secrets\./.test(texto) || /^\s*secrets:/m.test(texto)) f.push("usa-secretos");
  if (!/^permissions:\s*\{\}\s*$/m.test(en)) f.push("permisos-de-arriba-no-vacios");
  const js = trabajos(texto);
  if (!js.recorrer) return [...f, "falta-el-trabajo-recorrer"];
  if (!/^macos-\d+$/.test(js.recorrer.runsOn ?? "")) f.push("el-recorrido-no-corre-en-macos");
  if (!js.recorrer.texto.includes("ops/dev/publicacion/recorrido-mac.mjs")) f.push("no-corre-recorrido-mac");
  if (!/upload-artifact@[^\n]*\n\s+if:\s*(\$\{\{\s*)?always\(\)/.test(js.recorrer.texto)) f.push("las-capturas-no-se-suben-siempre");
  if (!/node-version:\s*["']?26["']?\s*$/m.test(texto)) f.push("node-no-es-26");
  for (const [n, j] of Object.entries(js)) if (!j.permisos) f.push(`${n}-sin-permisos-propios`);
  return [...new Set(f)];
}

/**
 * @returns {string[]} the rules of `suite.yml` that publication depends on: a push to main is never cancelled by a later
 * one, because `release.yml` starts from that run and a cancelled run publishes nothing, silently.
 */
export function juzgarSuite(texto) {
  const f = [];
  const en = texto.slice(0, texto.search(/^jobs:\s*$/m));
  const c = /^concurrency:\s*\n((?:[ \t]+.*\n)+)/m.exec(en)?.[1] ?? "";
  const cancela = /^\s+cancel-in-progress:\s*(.+?)\s*$/m.exec(c)?.[1] ?? "";
  if (cancela === "true" || !/pull_request/.test(cancela)) f.push("suite-cancela-pushes-a-main");
  if (!/github\.sha/.test(c)) f.push("suite-sin-grupo-por-commit");
  return f;
}
