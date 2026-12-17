// juez-flujos — las reglas de la publicación que viven en los archivos de `.github/workflows/`, leídas como
// estructura (qué dispara, qué necesita qué, quién puede publicar) y no como texto suelto. Puro: recibe el texto.
// No es un intérprete de YAML: lee la forma que usan estos flujos (claves de dos espacios bajo `jobs:`), y cualquier
// forma que no entienda la deja en rojo en vez de darla por buena.
// Lo corre `publicacion-flujos.test.mjs` sobre los archivos del repositorio; ahí cada regla se prueba saboteando el texto.

const RE_PIN = /^uses:\s+([\w.-]+\/[\w./-]+)@([0-9a-f]{40})\s+#\s+v\d+(?:\.\d+)*\s*$/;

/** Los trabajos de un flujo: `{ nombre: { texto, needs[], runsOn, permisos, usa[] } }`. */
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
  // ¿`a` es un requisito (directo o no) de `b`?
  if (visto.has(b)) return false;
  visto.add(b);
  const necesita = js[b]?.needs ?? [];
  return necesita.includes(a) || necesita.some((n) => precede(js, a, n, visto));
}

/** Toda acción de cada flujo va fijada por su commit completo, con la versión en el comentario. */
export function accionesSinFijar(texto) {
  return [...texto.matchAll(/^\s*(?:- )?(uses:\s+\S.*)$/gm)].map((m) => m[1].trim())
    .filter((u) => !u.startsWith("uses: ./") && !RE_PIN.test(u));
}

/** @returns {string[]} las reglas de `release.yml` que no se cumplen; vacío si todas. */
export function juzgarPublicacion(texto) {
  const f = [];
  const js = trabajos(texto);
  const bloque = (n) => js[n]?.texto ?? "";
  for (const n of ["decidir", "armar", "borrador", "ensayo", "publicar", "verificar"]) if (!js[n]) f.push(`falta-el-trabajo-${n}`);
  if (f.length) return f;

  const en = texto.slice(0, texto.search(/^jobs:\s*$/m));
  // Disparo: sólo el fin de la suite de main y la repetición a mano. Un push de etiqueta (o de nada) NO publica.
  if (/^\s*push:/m.test(en) || /^\s*tags:/m.test(en)) f.push("dispara-con-push-o-etiqueta");
  if (!/^\s*workflow_run:[\s\S]*?workflows:\s*\[suite\][\s\S]*?branches:\s*\[main\]/m.test(en)) f.push("no-espera-la-suite-de-main");
  if (!/^permissions:\s*\{\}\s*$/m.test(en)) f.push("permisos-de-arriba-no-vacios");
  for (const [n, j] of Object.entries(js)) if (!j.permisos) f.push(`${n}-sin-permisos-propios`);

  // La puerta: sólo corre sobre el fin VERDE de un push a main de este repositorio, y es el primer trabajo.
  const puerta = bloque("decidir");
  for (const necesario of ["conclusion == 'success'", "event == 'push'", "head_branch == 'main'", "head_repository.full_name == github.repository"]) {
    if (!puerta.includes(necesario)) f.push(`la-puerta-no-exige-${necesario.split(" ")[0].replace(/[.']/g, "-")}`);
  }
  if (!puerta.includes("ops/dev/publicacion/decidir.mjs")) f.push("la-puerta-no-corre-decidir");
  if (js.decidir.needs.length) f.push("decidir-no-es-el-primero");

  // La cadena: armar → borrador → ensayo → publicar → verificar, todo detrás de la puerta.
  for (const [antes, despues] of [["decidir", "armar"], ["armar", "borrador"], ["borrador", "ensayo"], ["ensayo", "publicar"], ["publicar", "verificar"]]) {
    if (!precede(js, antes, despues)) f.push(`${despues}-no-espera-a-${antes}`);
  }
  if (!js.publicar.needs.includes("ensayo")) f.push("publicar-no-necesita-el-ensayo");
  for (const n of ["armar", "borrador", "ensayo", "publicar", "verificar"]) {
    if (!bloque(n).includes("needs.decidir.outputs.publicar == 'true'") && !precede(js, "armar", n) && n !== "armar") continue;
  }
  if (!bloque("armar").includes("needs.decidir.outputs.publicar == 'true'")) f.push("armar-no-pregunta-a-la-puerta");

  // Borrador primero; sólo `publicar` lo publica y sólo `publicar` crea la etiqueta.
  if (!/gh release create\b[^\n]*\\?\n?[^\n]*--draft/.test(bloque("borrador"))) f.push("el-borrador-no-es-borrador");
  for (const [n, j] of Object.entries(js)) {
    if (n !== "publicar" && /draft=false/.test(j.texto)) f.push(`${n}-publica`);
    if (n !== "publicar" && /git push\b/.test(j.texto)) f.push(`${n}-empuja`);
    if (n !== "borrador" && /gh release create\b/.test(j.texto)) f.push(`${n}-crea-la-version`);
  }
  if (!/draft=false/.test(bloque("publicar"))) f.push("publicar-no-publica");
  if (!bloque("publicar").includes("cmp ")) f.push("publicar-no-compara-los-bytes-ensayados");

  // Un chip, con constancia de procedencia.
  if (/macos-15-intel|x86_64\.dmg|--chip "?\$\{\{ matrix/.test(texto) || /matrix:/.test(texto)) f.push("sigue-armando-intel");
  if (js.armar.runsOn !== "macos-15") f.push("armar-no-corre-en-macos-15");
  if (!/actions\/attest-build-provenance@[0-9a-f]{40}/.test(bloque("armar"))) f.push("sin-constancia-de-procedencia");
  if (!/^\s+id-token:\s*write\s*$/m.test(bloque("armar")) || !/^\s+attestations:\s*write\s*$/m.test(bloque("armar"))) f.push("armar-sin-permiso-de-constancia");

  // El ensayo corre en una Mac con el dmg anterior publicado; lo de después se comprueba en vivo.
  if (js.ensayo.runsOn !== "macos-15") f.push("el-ensayo-no-corre-en-macos");
  if (!bloque("ensayo").includes("ops/dev/publicacion/ensayar.mjs")) f.push("el-ensayo-no-corre-ensayar");
  if (!bloque("verificar").includes("ops/dev/publicacion/comprobar-publicada.mjs")) f.push("verificar-no-comprueba-en-vivo");
  if (!bloque("verificar").includes("gh attestation verify")) f.push("verificar-no-comprueba-la-procedencia");
  return [...new Set(f)];
}
