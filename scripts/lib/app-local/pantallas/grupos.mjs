// app-local/pantallas/grupos — P1, la SESIÓN DE GRUPOS en pantalla. Vista PURA (SPEC-app-local§11).
//
// Es la terminal de `sh ops/categorias.sh grupos` con las MISMAS tres respuestas —una categoría ·
// saltar · partir— y la MISMA simulación, dibujada al lado de la pregunta. La FORMA es la dirección A
// «La mesa» que el capitán eligió (2026-10-08, recibo 0307), con la cara del tablero del hogar:
//
//   · LA RESPUESTA PRIMERO: la cifra grande es la cobertura por DINERO del lado del grupo; con una
//     simulación pasa a «antes → después» y la barra gana el segmento nuevo, rayado. Contesta «¿qué
//     pasa si guardo?».
//   · LA MESA: el grupo y la pregunta a la izquierda; «Antes de guardar» a la derecha, FIJO a la
//     vista desde 900 px. Por debajo, una columna y, con simulación, el efecto va PRIMERO (tocar una
//     categoría recarga la página arriba, y el efecto no puede quedar debajo de 25 botones).
//   · LAS CATEGORÍAS SON BOTONES y, si la MEMORIA sugiere una (D1), esa viene PRIMERO y MARCADA con
//     su línea de evidencia; el resto, agrupado por TIPO (recibo 0369), cada tipo en el orden del
//     menú y con su número. Sin sugerencia, se DICE por qué no.
//     Ninguna viene preseleccionada: tocar una NO guarda, SIMULA (el ledger entero recompuesto con la
//     regla). La elegida se marca DESPUÉS de simular, sin `checked` ni `selected`.
//   · UN BOTÓN DE GUARDAR SIN SIMULACIÓN PREVIA NO EXISTE. El de la regla aparece recién con la
//     simulación y lleva su TOKEN; saltar y partir llevan el token del plan que se simuló al dibujar
//     esta página (son planes baratos: sólo tocan el archivo de la sesión).
//   · EL ROBO ES UN HUECO QUE PIDE UN SEGUNDO «SÍ»: con robo, el único botón de guardar es el del
//     segundo sí («Sí, quitárselo a X y guardar»), y el hueco se dibuja con glifo y palabra DENTRO de
//     su bloque, con las filas que se llevaría y su procedencia (categoría de hoy · origen).
//   · «CUANDO TERMINES» va al pie: aplicar al libro (su pantalla, PR 3) y, plegados, los
//     conteos de la sesión y las colas. Arriba no va una lista por vaciar.
//
// Cada fila de ejemplo trae fecha, HORA (o «sin hora», dicho), importe, descripción completa y su
// procedencia. Nada de esto se calcula acá: viene en el estado.

import { esc } from "../../pagina-local.mjs";
import { RUTAS, glifoDeHueco } from "../contrato.mjs";
import { pagina, pesos, pesosRedondos, pct, carpeta, listaDeFilas, bloqueHueco, rotuloDeHueco, oculto, categoria, nombreDeCategoria } from "./marco.mjs";
import { TIPOS_DE_CATEGORIA, tipoDeCategoria } from "../../nombres-del-hogar.mjs";

// Lo propio de esta pantalla, DESPUÉS de la hoja de la app (`pagina({ css })`). Todo cuelga de
// `.categorizar` o lleva el prefijo `cat-`: las clases del tablero (`.panel`, `.hoy`, `.barra`,
// `.chip`…) viven bajo `.tablero` y no se tocan, y la hoja base trae `button{width:100%}`,
// `details` con borde y `.op`/`.volver`/`.pie` de otras superficies.
const CSS_GRUPOS = `
.cat-ceja{font-size:var(--t-xs);letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:var(--suave);line-height:1.3;margin:0 0 4px}
.categorizar{display:flex;flex-direction:column;gap:20px;margin:0 0 20px}
.categorizar p{margin:0}
.categorizar h2,.categorizar h3{margin:0;font-size:18px;line-height:1.3}
.categorizar button{width:auto;min-height:44px;margin:0;padding:10px 18px;font-size:15px;font-weight:600;line-height:1.25}
.categorizar form{margin:0}
.categorizar .vacio,.categorizar .marca-hueco{margin:0}
.cat-panel{background:var(--caja);border:1px solid var(--linea);border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:12px;min-width:0;overflow-wrap:anywhere}
.cat-cab{display:flex;justify-content:space-between;align-items:baseline;gap:4px 12px;flex-wrap:wrap}
.cat-glosa{font-size:var(--t-xs);line-height:1.4;color:var(--suave)}
.cat-value{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
.cat-tag{display:inline-block;font-size:var(--t-xs);font-weight:600;padding:1px 7px;border-radius:5px;line-height:1.5;white-space:nowrap;color:var(--tinta);background:var(--t-acento-suave)}
.cat-hoy{padding:22px}
.cat-hoy-fila{display:flex;align-items:center;gap:12px 28px;flex-wrap:wrap}
.cat-cifra{font-family:var(--t-display);font-size:var(--t-2xl);font-weight:600;line-height:1.05;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.cat-cifra .flecha{color:var(--suave);font-weight:400}
.cat-cifra .despues{color:var(--acento)}
.cat-hoy-barra{display:flex;flex-direction:column;gap:8px;flex:1 1 300px;min-width:0}
.cat-barra{display:flex;width:100%;height:10px;border-radius:5px;background:var(--linea);overflow:hidden}
.cat-barra i{display:block;height:100%;background:var(--acento)}
.cat-barra i.delta{background:repeating-linear-gradient(135deg,var(--acento) 0 3px,color-mix(in srgb,var(--acento) 35%,transparent) 3px 6px)}
.cat-mesa{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:20px;align-items:start}
/* La barra común ocupa 56 px; la simulación conserva 20 px de aire al desplazarse. */
.cat-efecto{position:sticky;top:76px}
.cat-nombre{font-family:var(--t-display);font-size:var(--t-xl);font-weight:700;line-height:1.15;letter-spacing:-.01em}
.cat-regla{background:var(--papel);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:6px;font-size:14px}
.cat-roba{font-weight:700}
.cat-roba .g{color:var(--t-ojo-texto)}
.cat-pregunta{display:flex;flex-direction:column;gap:4px;margin:6px 0 0}
.cat-menu{display:flex;flex-direction:column;gap:14px;margin-top:12px}
.cat-tipo{display:flex;flex-direction:column;gap:6px}
.cat-tipo .cat-ceja{display:flex;align-items:center;gap:6px;margin:0}
.cat-punto{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none}
.categorizar .menu{grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:6px;margin:0}
.categorizar .menu button{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:6px 12px;font-size:14px;font-weight:500;text-align:left;background:var(--caja);border-radius:10px}
.categorizar .menu button:hover{border-color:var(--acento)}
.categorizar .menu button small{margin:0;font-size:var(--t-xs);flex:none;white-space:nowrap}
.categorizar .menu button.sugerida{font-weight:700}
.categorizar .menu button.elegida{background:var(--t-acento-suave);border-color:var(--acento);box-shadow:inset 0 0 0 1px var(--acento);color:var(--tinta);font-weight:700}
.categorizar .menu button.elegida small{color:var(--tinta)}
.cat-evidencia{border-left:3px solid var(--acento);background:var(--papel);border-radius:0 8px 8px 0;padding:8px 12px;font-size:13px}
.cat-acciones{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.cat-cifras{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;border-top:1px solid var(--linea);padding-top:12px;margin:0}
.cat-cifras>div{display:flex;flex-direction:column;gap:2px;min-width:0}
.cat-cifras dt{font-size:var(--t-xs);color:var(--suave)}
.cat-cifras dd{margin:0}
.cat-dato{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-lg);font-weight:600;line-height:1.3}
.cat-dato b{font-weight:700}
.cat-titulo-regla{font-family:var(--t-display);font-size:var(--t-lg);font-weight:700;line-height:1.25}
.categorizar .marca-hueco{display:flex;flex-direction:column;gap:6px;font-size:13px}
.cat-efecto form button{width:100%}
.cat-no-guardar{display:flex;flex-wrap:wrap;align-items:center;gap:0 12px}
.cat-no-guardar a{display:inline-flex;align-items:center;min-height:44px;font-weight:600;font-size:14px;text-decoration:none}
.cat-termina{display:flex;justify-content:space-between;align-items:center;gap:10px 16px;flex-wrap:wrap}
.cat-termina h2{font-size:var(--t-md)}
.categorizar details.cat-mas{border:0;border-top:1px solid var(--linea);border-radius:0;margin:0;background:transparent;overflow:visible}
.categorizar details.cat-mas[open]{padding-bottom:0}
.categorizar details.cat-mas>summary{min-height:44px;padding:0;font-size:13px;font-weight:600;color:var(--acento);gap:8px}
.cat-chips{display:flex;flex-wrap:wrap;gap:8px;padding:4px 0 8px}
.cat-chip{display:inline-flex;align-items:center;gap:6px;min-height:44px;border:1px solid var(--linea);border-radius:999px;padding:6px 14px;font-size:13px;background:var(--papel);color:var(--tinta);text-decoration:none}
.cat-chip b{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
a.cat-chip:hover{border-color:var(--acento)}
@media (max-width:899px){.cat-mesa{grid-template-columns:minmax(0,1fr)}.cat-efecto{position:static}.cat-mesa.con-sim .cat-efecto{order:-1}}
@media (max-width:520px){.cat-panel{padding:16px}.cat-hoy{padding:18px}.categorizar .menu{grid-template-columns:repeat(2,minmax(0,1fr))}.cat-cifras{grid-template-columns:minmax(0,1fr)}.cat-acciones form{flex:1 1 auto}.cat-acciones button{width:100%}}
`.trim();

/** «1 movimiento» · «3 movimientos». */
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Una lista de nombres en prosa: «Hogar», «Hogar y Compras», «Hogar, Compras y Salud». */
const enProsa = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);

/** Los nombres (HTML, con su id en `title=`) de las categorías a las que una regla les quitaría. */
const aQuienes = (robadas) => enProsa(robadas.map((r) => categoria(r.categoria)));

const LADO = { cargo: "cargos", abono: "abonos" };
const OTRO_LADO = { cargo: "abono", abono: "cargo" };

/** El lado que se mira: el del grupo en pantalla (los cargos si no hay grupo). */
const ladoDe = (e) => e.tarjeta?.grupo.lado ?? "cargo";

/** Un ancho de barra en %, acotado a [0, 100]. */
const ancho = (x) => Math.min(100, Math.max(0, x)).toFixed(1);

/** EL PANEL DE LA CIFRA: la cobertura por dinero; con simulación, «antes → después». */
function panelDeLaCifra(e) {
  const lado = ladoDe(e);
  const s = e.tarjeta?.simulacion;
  const sim = s?.ok ? s : null;
  const ceja = `<p class="cat-ceja" id="cat-cifra-t">Tus ${LADO[lado]} con categoría, por dinero <span class="cat-tag">${sim ? "simulado" : "calculado"}</span></p>`;
  if (sim) {
    const { antes, despues } = sim.efecto[LADO[lado]];
    const otro = sim.efecto[LADO[OTRO_LADO[lado]]];
    const otroDicho = otro.antes === otro.despues ? `${pct(otro.antes)}, igual` : `${pct(otro.antes)} → ${pct(otro.despues)}`;
    const medibles = typeof antes === "number" && typeof despues === "number";
    const barra = medibles
      ? `<span class="cat-barra" role="img" aria-label="${esc(`De ${pct(antes)} a ${pct(despues)}`)}"><i style="width:${ancho(antes)}%"></i><i class="delta" style="width:${ancho(despues - antes)}%"></i></span>`
      : `<span class="cat-barra"></span>`;
    return `<section class="cat-panel cat-hoy" aria-labelledby="cat-cifra-t">
${ceja}
<div class="cat-hoy-fila"><span class="cat-cifra">${pct(antes)} <span class="flecha">→</span> <span class="despues">${pct(despues)}</span></span><div class="cat-hoy-barra">${barra}<span class="cat-glosa">Si guardas ${e.tarjeta.marcar ? `sus ${cuantos(e.tarjeta.marcar.filas, "movimiento", "movimientos")}` : `«${esc(e.tarjeta.propuesta?.texto ?? "")}»`} → ${categoria(sim.categoria)}. ${LADO[OTRO_LADO[lado]].replace(/^./, (c) => c.toUpperCase())}: ${otroDicho}.</span></div></div>
</section>`;
  }
  const hoy = e.cobertura[LADO[lado]];
  const otro = e.cobertura[LADO[OTRO_LADO[lado]]];
  const barra = typeof hoy === "number" ? `<span class="cat-barra"><i style="width:${ancho(hoy)}%"></i></span>` : `<span class="cat-barra"></span>`;
  return `<section class="cat-panel cat-hoy" aria-labelledby="cat-cifra-t">
${ceja}
<div class="cat-hoy-fila"><span class="cat-cifra">${pct(hoy)}</span><div class="cat-hoy-barra">${barra}<span class="cat-glosa">${LADO[OTRO_LADO[lado]].replace(/^./, (c) => c.toUpperCase())}: ${pct(otro)}. Lo que falta se reparte en grupos y sueltos, el que más dinero mueve primero.</span></div></div>
</section>`;
}

function encabezadoDelGrupo(t, e) {
  const g = t.grupo;
  const signo = (c) => (g.lado === "cargo" ? -c : c);
  // Un destinatario (recibo 0328) se nombra AQUÍ y en ninguna terminal: es el nombre que el estado
  // imprime debajo de la transferencia, y es lo que te deja decidir.
  const nombre = g.via === "cabeza" ? esc(g.clave) : g.via === "destinatario" ? `A: ${esc(g.clave)}` : "Sin nombre: se repite el importe";
  const carpetas = enProsa(g.instituciones.map((i) => `<span title="${esc(i)}">${esc(carpeta(i))}</span>`));
  const cuanto = g.via !== "importe"
    ? cuantos(g.filas, "movimiento", "movimientos")
    : `${cuantos(g.filas, "movimiento", "movimientos")} de ${pesos(signo(g.importe_centavos))} cada uno`;
  return `<div class="cat-cab"><h2>Grupo ${g.indice} de ${e.pendientes}</h2><span class="cat-glosa">${esc(g.lado)} · ${pct(g.pct_de_lo_que_falta)} de lo que falta · +${g.pts_del_lado.toFixed(2)} pts de ${LADO[g.lado]}</span></div>
<p class="cat-nombre">${nombre}</p>
<p class="cat-glosa">${cuanto} · ${cuantos(g.meses, "mes", "meses")} · ${pesosRedondos(g.peso_centavos)} en total · en ${carpetas}</p>`;
}

/** La caja «La regla que se escribiría»: lo que tomaría HOY, con lo de fuera del grupo plegado. */
function laRegla(t) {
  const p = t.propuesta;
  const v = t.vista;
  const nRoba = v.roba.reduce((s, r) => s + r.n, 0);
  const partes = [`${v.delGrupo} de este grupo`];
  if (v.deOtrosGrupos) partes.push(`${v.deOtrosGrupos} de otros grupos sin categoría`);
  if (nRoba) partes.push(`<span class="cat-roba"><span class="g">${glifoDeHueco("robo")}</span> ${nRoba} que hoy ${nRoba === 1 ? "es" : "son"} de ${aQuienes(v.roba)}</span>`);
  const fuera = [...v.otros, ...v.robo];
  return `<div class="cat-regla">
<p class="cat-ceja">La regla que se escribiría</p>
<p>Texto <b class="cat-value">«${esc(p.texto)}»</b> · sólo ${LADO[p.lado] ?? esc(p.lado)} · en ${cuantos(p.carpetas, "carpeta", "carpetas")} · ${p.con_importe ? "con su importe" : "sin importe"}</p>
<p>Hoy tomaría <b>${v.capturadas}</b> ${v.capturadas === 1 ? "movimiento" : "movimientos"}: ${enProsa(partes)}.</p>
${v.fueraDelTexto ? `<p class="cat-glosa">${cuantos(v.fueraDelTexto, "movimiento", "movimientos")} del grupo no ${v.fueraDelTexto === 1 ? "lleva" : "llevan"} ese texto: ${v.fueraDelTexto === 1 ? "seguiría" : "seguirían"} sin categoría.</p>` : ""}
${fuera.length ? `<details class="cat-mas"><summary>Ver ${fuera.length === 1 ? "el que no es" : `los ${fuera.length} que no son`} de este grupo</summary>
${listaDeFilas(fuera)}
</details>` : ""}
</div>`;
}

/** La caja de un grupo POR DESTINATARIO: no es una regla, se marca cada movimiento (recibo 0328). */
function elMarcado(t) {
  return `<div class="cat-regla">
<p class="cat-ceja">Lo que se escribiría</p>
<p>Cada uno de sus <b>${cuantos(t.marcar.filas, "movimiento", "movimientos")}</b> queda con la categoría que elijas: una corrección por movimiento, no una regla.</p>
<p class="cat-glosa">El nombre no está en el texto del banco, así que no hay regla que lo reconozca: lo que le mandes después a este destinatario vuelve a aparecer aquí.</p>
</div>`;
}

/** Por qué no sugiere (la abstención de la memoria, más «fuera-del-menu» del despacho). */
const MOTIVOS_DE_ABSTENCION = {
  "sin-texto": "no hay una palabra que nombre algo",
  "nuevo": "nadie lo confirmó antes",
  "desacuerdo": "lo ya confirmado apunta a varias categorías",
  "lado": "lo confirmado no admite este lado",
  "fuera-del-menu": "la que sugiere no se puede elegir para una regla",
  "destinatario": "el banco dice a quién fue, pero qué fue lo decides tú",
};

/** La línea de evidencia de una sugerencia (HTML): cuántos, de qué categoría, cuántos tuyos y la similitud. */
function evidenciaDe(s) {
  const tu = s.delCapitan ? ` (${esc(s.delCapitan)} ${s.delCapitan === 1 ? "tuyo" : "tuyos"})` : "";
  return `≈ ${esc(s.vecinos)} movimiento${s.vecinos === 1 ? "" : "s"} que ya confirmaste como ${categoria(s.categoria)}${tu} · similitud ${esc(s.similitud)}`;
}

function pregunta(t, e) {
  const g = t.grupo;
  const comun = `${oculto("grupo", g.id)}${e.todos ? oculto("todos", "1") : ""}`;
  const sugerida = t.sugerencia ?? null;
  const elegida = t.simulacion?.categoria ?? null;
  const boton = (m) => {
    const clases = [sugerida && m.id === sugerida.categoria ? "sugerida" : "", m.id === elegida ? "elegida" : ""].filter(Boolean).join(" ");
    const marca = clases.includes("sugerida") ? "✓ " : "";
    return `<button type="submit" name="categoria" value="${esc(m.id)}"${clases ? ` class="${clases}"` : ""}><span>${marca}${categoria(m.id)}</span><small>${m.n}</small></button>`;
  };
  const porque = elegida
    ? `Elegiste <b>${categoria(elegida)}</b>: su efecto está en «Antes de guardar». Toca otra para comparar.`
    : sugerida
      ? "La marcada ✓ la sugiere la memoria: va primero, pero no está elegida. Toca otra si prefieres; tocar una también sólo simula."
      : `El sistema no sugiere ninguna: ${MOTIVOS_DE_ABSTENCION[t.sugerenciaMotivo] ?? "sin suficiente evidencia"}. Sólo categorías de ${esc(g.lado)}. Tocar una simula; no guarda nada.`;
  const evidencia = sugerida ? `<p class="cat-evidencia">${evidenciaDe(sugerida)}</p>` : "";
  return `<form method="post" action="${RUTAS.gruposSimular}">${comun}
<div class="cat-pregunta"><h3>¿A qué categoría va?</h3><p class="cat-glosa">${porque}</p></div>
${evidencia}
<div class="cat-menu">
${menuPorTipo(t.menu, sugerida?.categoria ?? null).map((g) => `<div class="cat-tipo"><p class="cat-ceja"><span class="cat-punto" style="background:${PUNTO_DE_TIPO[g.id] ?? "var(--t-unk)"}"></span>${esc(g.nombre)}</p>
<div class="menu">
${g.opciones.map(boton).join("\n")}
</div></div>`).join("\n")}
</div>
</form>`;
}

/** El color del punto de cada tipo del menú: el de su cubeta en las gráficas (tokens del diseño). */
const PUNTO_DE_TIPO = Object.freeze({
  sugerida: "var(--t-acento)", necesario: "var(--t-nec)", recortable: "var(--t-cut)", mixto: "var(--t-mix)",
  dinero: "var(--t-unk)", ingreso: "var(--t-acento)", otras: "var(--t-unk)",
});

/**
 * EL MENÚ POR TIPO (mockup «Categorizar», recibo 0369): las categorías agrupadas por su `clase`
 * (necesario · recortable · mixto · movimientos de dinero · ingresos), cada grupo con el MISMO orden
 * de uso y su número. La sugerida VA PRIMERO y marcada, en su renglón propio (D1, recibo 0307); el
 * resto, por tipo. Un tipo sin categorías no se dibuja. Formato, no juicio: nada se quita ni se suma.
 */
export function menuPorTipo(menu, sugerida = null) {
  const primero = sugerida ? menu.filter((m) => m.id === sugerida) : [];
  const grupos = primero.length ? [{ id: "sugerida", nombre: "Sugerida", opciones: primero }] : [];
  for (const tipo of TIPOS_DE_CATEGORIA) {
    const opciones = menu.filter((m) => m.id !== sugerida && tipoDeCategoria(m.clase).id === tipo.id);
    if (opciones.length) grupos.push({ id: tipo.id, nombre: tipo.nombre, opciones });
  }
  return grupos;
}

/** Saltar y partir: planes baratos, simulados al dibujar, con su token. */
function saltarOPartir(t, e) {
  const comun = `${oculto("grupo", t.grupo.id)}${e.todos ? oculto("todos", "1") : ""}`;
  const saltar = `<form method="post" action="${RUTAS.gruposGuardar}">${comun}${oculto("accion", "saltar")}${oculto("token", t.saltar.token)}<button class="otra" type="submit">Saltar</button></form>`;
  const partir = t.partir
    ? `<form method="post" action="${RUTAS.gruposGuardar}">${comun}${oculto("accion", "partir")}${oculto("token", t.partir.token)}<button class="otra" type="submit">Partir</button></form>`
    : "";
  const glosa = t.partir
    ? "Saltar: vuelve cuando abras lo saltado. Partir: la clave crece una palabra y salen grupos más chicos."
    : "Saltar: vuelve cuando abras lo saltado. No se puede partir: ninguno de sus movimientos trae otra palabra después de la primera.";
  return `<div class="cat-acciones">${saltar}${partir}</div>
<p class="cat-glosa">${glosa}</p>`;
}

function panelDelGrupo(t, e) {
  return `<section class="cat-panel" aria-label="El grupo">
${encabezadoDelGrupo(t, e)}
${listaDeFilas(t.ejemplos)}
${t.mas ? `<p class="cat-glosa">+${cuantos(t.mas, "movimiento", "movimientos")} más del grupo. Aquí van los que más pesan, sin repetir descripción.</p>` : ""}
${t.propuesta ? `${laRegla(t)}\n${pregunta(t, e)}` : t.marcar ? `${elMarcado(t)}\n${pregunta(t, e)}` : `${bloqueHueco({ clase: "sin-regla", glosa: t.glosa_sin_regla, detalle: t.motivo_sin_regla })}
<p class="cat-glosa">Lo que lo cerraría: clasificarlos de a uno en la <a href="${RUTAS.cola}?c=sueltas">cola de sueltos</a>.</p>`}
${saltarOPartir(t, e)}
</section>`;
}

/**
 * El hueco del ROBO, dentro de SU bloque: glifo y palabra, la glosa de la acción, a quién le quita y
 * las filas que se llevaría con su procedencia. También lo abre una regla que deja filas SIN
 * categoría (el mismo segundo «sí»).
 */
function huecoDelRobo(h, t, ef) {
  const nRoba = ef.robadas.reduce((s, r) => s + r.n, 0);
  const de = new Set(ef.robadas.map((r) => r.categoria));
  const filas = (t.vista?.robo ?? []).filter((f) => de.has(f.categoria));
  const lineas = [];
  if (nRoba) lineas.push(`Le quita ${cuantos(nRoba, "movimiento", "movimientos")} a ${aQuienes(ef.robadas)}: tu regla nueva se ${nRoba === 1 ? "lo" : "los"} llevaría a ${categoria(t.simulacion.categoria)}.`);
  if (ef.perdidas) lineas.push(`Deja ${cuantos(ef.perdidas, "movimiento", "movimientos")} sin categoría.`);
  const unaSola = ef.robadas.length === 1 && !ef.perdidas;
  return `<div class="marca-hueco" data-hueco="${esc(h.clase)}"><p><span class="clase">${rotuloDeHueco(h.clase)}</span>: ${esc(h.glosa)}</p>
${lineas.map((l) => `<p>${l}</p>`).join("\n")}
${filas.length ? listaDeFilas(filas) : ""}
${unaSola ? `<p class="cat-glosa">Si ${nRoba === 1 ? "es" : "son"} de ${categoria(ef.robadas[0].categoria)}, elige ${categoria(ef.robadas[0].categoria)}: así no le quita nada.</p>` : ""}
</div>`;
}

/** «Antes de guardar»: vacío, negado, o el efecto con su ÚNICO botón de guardar. */
function antesDeGuardar(t, e) {
  const s = t?.simulacion;
  const cab = (tag) => `<div class="cat-cab"><h2>Antes de guardar</h2>${tag ? `<span class="cat-tag">${tag}</span>` : ""}</div>`;
  if (!s) {
    const vacio = t?.propuesta || t?.marcar
      ? `<div class="vacio"><b>Elige una categoría.</b> Aquí verás qué le hace ${t.marcar ? "marcarlos" : "la regla"} a todo el libro, antes de escribir nada.</div>`
      : `<div class="vacio"><b>No hay regla que simular.</b> Este grupo sólo se puede saltar.</div>`;
    return `<aside class="cat-panel cat-efecto" aria-label="Antes de guardar">\n${cab("")}\n${vacio}\n</aside>`;
  }
  if (!s.ok) {
    return `<aside class="cat-panel cat-efecto" aria-label="Antes de guardar">
${cab("")}
${s.categoria ? `<p class="cat-titulo-regla">→ ${categoria(s.categoria)}</p>` : ""}
${s.huecos.map(bloqueHueco).join("\n")}
<p class="cat-glosa">No se escribió nada.</p>
</aside>`;
  }
  const ef = s.efecto;
  const lado = t.grupo.lado;
  const nRoba = ef.robadas.reduce((x, r) => x + r.n, 0);
  const otro = ef[LADO[OTRO_LADO[lado]]];
  const conRobo = s.huecos.some((h) => h.clase === "robo");
  const nombres = enProsa(ef.robadas.map((r) => esc(nombreDeCategoria(r.categoria))));
  const boton = conRobo
    ? `<button type="submit" name="segundo_si" value="1">${nRoba ? `Sí, quitárselo a ${nombres} y guardar` : "Sí, dejarlos sin categoría y guardar"}</button>`
    : `<button type="submit">${t.marcar ? "Guardar" : "Guardar la regla"}</button>`;
  const huecos = s.huecos.map((h) => (h.clase === "robo" ? huecoDelRobo(h, t, ef) : bloqueHueco(h))).join("\n");
  return `<aside class="cat-panel cat-efecto is-filled" aria-label="Antes de guardar">
${cab("simulado")}
${t.marcar
    ? `<p class="cat-titulo-regla">${cuantos(t.marcar.filas, "movimiento", "movimientos")} → ${categoria(s.categoria)}</p>
<p class="cat-glosa">Una corrección por movimiento · recompone todo el libro con ellas; todavía no escribe nada.</p>`
    : `<p class="cat-titulo-regla">«${esc(t.propuesta?.texto ?? "")}» → ${categoria(s.categoria)}</p>
<p class="cat-glosa">Regla #${s.numero} · recompone todo el libro con ella; todavía no escribe nada.</p>`}
<dl class="cat-cifras">
<div><dt>${LADO[lado].replace(/^./, (c) => c.toUpperCase())} con categoría</dt><dd class="cat-dato">${pct(ef[LADO[lado]].antes)} → <b>${pct(ef[LADO[lado]].despues)}</b></dd></div>
<div><dt>Movimientos que gana</dt><dd class="cat-dato">${ef.ganadas}</dd></div>
<div><dt>Le quita a otra categoría</dt><dd class="cat-dato">${nRoba}</dd>${nRoba ? `<dd class="cat-glosa">a ${aQuienes(ef.robadas)}</dd>` : ""}</div>
${ef.perdidas
    ? `<div><dt>Deja sin categoría</dt><dd class="cat-dato">${ef.perdidas}</dd></div>`
    : `<div><dt>${LADO[OTRO_LADO[lado]].replace(/^./, (c) => c.toUpperCase())}</dt><dd class="cat-dato">${otro.antes === otro.despues ? pct(otro.antes) : `${pct(otro.antes)} → <b>${pct(otro.despues)}</b>`}</dd>${otro.antes === otro.despues ? `<dd class="cat-glosa">sin cambio</dd>` : ""}</div>`}
</dl>
${huecos}
<form method="post" action="${RUTAS.gruposGuardar}">${oculto("grupo", t.grupo.id)}${e.todos ? oculto("todos", "1") : ""}${oculto("accion", "categoria")}${oculto("categoria", s.categoria)}${oculto("token", s.token)}
${boton}
</form>
<div class="cat-no-guardar"><a href="${RUTAS.grupos}${e.todos ? "?todos=1" : ""}">No guardar</a><span class="cat-glosa">el grupo sigue primero: puedes elegir otra categoría, saltarlo o partirlo</span></div>
<p class="cat-glosa">El botón está atado a lo que ves: si el libro o tus archivos cambian antes de apretarlo, se niega y no escribe nada.</p>
</aside>`;
}

const COLA_EN_PASTILLA = {
  sueltas: "sueltos, de a uno",
  liquidacion: "entradas a tus cuentas",
  finiquito: "entradas a tus tarjetas",
  boda: "por marcar de la boda",
};

/** «Cuando termines»: aplicar al libro (su pantalla) y, plegados, la sesión y las colas. */
function cuandoTermines(e) {
  const saltados = e.saltados
    ? (e.todos
      ? `<a class="cat-chip" href="${RUTAS.grupos}"><b>${e.saltados}</b> saltados, a la vista (ocultarlos)</a>`
      : `<a class="cat-chip" href="${RUTAS.grupos}?todos=1"><b>${e.saltados}</b> saltados, para retomar</a>`)
    : "";
  const colas = e.colas.map((c) => `<a class="cat-chip" href="${RUTAS.cola}?c=${esc(c.nombre)}"><b>${c.n}</b> ${esc(COLA_EN_PASTILLA[c.nombre] ?? c.nombre)}</a>`).join("");
  const vivienda = e.vivienda.declarada && e.vivienda.ambiguos != null
    ? `<a class="cat-chip" href="${RUTAS.vivienda}"><b>${e.vivienda.ambiguos}</b> meses de vivienda por resolver</a>`
    : "";
  return `<section class="cat-panel" aria-labelledby="cat-termina-t">
<div class="cat-termina"><div><h2 id="cat-termina-t">Cuando termines</h2><p class="cat-glosa">Las reglas que guardas aquí llegan al tablero y al presupuesto cuando las aplicas al libro.</p></div><a class="cat-chip" href="${RUTAS.aplicar}">Aplicar al libro →</a></div>
<details class="cat-mas"><summary>La sesión y otras colas · ${cuantos(e.pendientes, "grupo", "grupos")} · ${e.saltados} saltados · ${e.sueltas} sueltos</summary>
<div class="cat-chips">${saltados}${colas}${vivienda}</div>
</details>
</section>`;
}

function sinGrupos(e) {
  const verSaltados = e.saltados && !e.todos ? `<a class="cat-chip" href="${RUTAS.grupos}?todos=1">Ver lo saltado (<b>${e.saltados}</b>)</a>` : "";
  return `<section class="cat-panel">
<div class="cat-cab"><h2>Grupos</h2><span class="cat-glosa">el que más pesa primero</span></div>
<div class="vacio"><b>No quedan grupos por revisar.</b> Lo que sigue sin categoría son movimientos sueltos, sin un texto que se repita: van de a uno en su cola.${e.saltados ? ` Hay ${cuantos(e.saltados, "grupo que saltaste", "grupos que saltaste")}.` : ""}</div>
<div class="cat-acciones"><a class="cat-chip" href="${RUTAS.cola}?c=sueltas">Ir a los <b>${e.sueltas}</b> sueltos</a>${verSaltados}</div>
</section>`;
}

export function paginaGrupos(e) {
  const t = e.tarjeta;
  const mesa = t
    ? `<div class="cat-mesa${t.simulacion ? " con-sim" : ""}">
${panelDelGrupo(t, e)}
${antesDeGuardar(t, e)}
</div>`
    : sinGrupos(e);
  const cuerpo = `<div class="categorizar">
${panelDeLaCifra(e)}
${mesa}
${cuandoTermines(e)}
</div>`;
  return pagina({
    titulo: "finco · categorizar",
    encabezado: "Categorizar por grupos",
    ceja: "Categorizar",
    actual: "categorizar", volver: { href: RUTAS.gasto, texto: "Volver a Tu gasto" },
    css: CSS_GRUPOS,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
