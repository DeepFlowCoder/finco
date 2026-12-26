// formulario-nomina-paginas — the two surfaces of the payroll form, both drawn from `SECCIONES`:
// the printable template and the phone page, with its receipt and rejection pages. Pure: it only
// builds text.

import {
  SECCIONES, EXCLUIDOS, HORIZONTE_INDEFINIDO, SUFIJOS_HORIZONTE, bloquesDeSeccion, nombreDeCasilla, nombreDeControl, vacio,
} from "./formulario-nomina.mjs";
// El CSS y el escape viven en `pagina-local.mjs`, no acá: el repo sirve DOS superficies web y
// la promesa "la página no trae nada de afuera" no se sostiene con dos hojas de estilo. La que
// se queda atrás es la que un día estrena un `url(...)` que nadie miró.
import { esc, envolver, REFERENTE_DE_PORTERO } from "./pagina-local.mjs";

/**
 * La HORA de un instante, `HH:MM`, para imprimirla en la página. 24 horas y sin locale a
 * propósito: `toLocaleTimeString` depende de la configuración de la máquina que sirve, y una
 * hora que se lee distinto según quién la generó es peor que ninguna. PURA (Date → string).
 */
export function horaDeReloj(fecha) {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Día y hora de un instante, `DD/MM a las HH:MM`. Es lo que se imprime de un borrador: "lo
 * que escribiste" sin fecha no se distingue de lo que se escribió hace una semana, y la
 * diferencia importa cuando el número pudo cambiar. Mismo criterio que `horaDeReloj`: 24 h y
 * sin locale, porque la máquina que sirve no decide qué se lee. PURA.
 */
export function selloDeReloj(fecha) {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} a las ${horaDeReloj(d)}`;
}

/**
 * Plantilla IMPRIMIBLE (§N1(a)). Sobrevive junto a la pantalla porque sirve para lo que la
 * pantalla no puede: preguntarle sin ningún dispositivo delante — en la mesa, con un lápiz,
 * sin encender un receptor ni publicar nada en la tailnet. Sale de la MISMA tabla que la
 * página, así que no se puede desincronizar.
 *
 * SIN DATOS, por contrato: nombres de campo y líneas en blanco. Es trackeable justamente
 * porque no lleva un solo número.
 */
export function plantillaMarkdown({ recordatorio = [] } = {}) {
  const L = [
    "# Formulario de nómina — plantilla imprimible",
    "",
    "<!-- GENERADO por scripts/lib/formulario-nomina.mjs. No se edita a mano:",
    "     `node scripts/onboarding-formulario.mjs --plantilla docs/form-nomina.md`. -->",
    "",
    "Espejo en papel del formulario de teléfono (SPEC-PL§N1). Las dos superficies salen de la",
    "misma tabla de preguntas, así que preguntan lo mismo. Esta existe para el caso en que la",
    "pantalla estorba: preguntar en la mesa, con un lápiz, sin encender ningún receptor.",
    "",
    "Lo capturado acá lo transcribe el capitán con `ops/perfil.sh` (o `ops/formulario.sh`). La",
    "fuente es `declarado`: es la palabra de una persona, se REGISTRA y **no** verifica. Con el",
    "recibo de nómina al lado, el mismo campo se repite con `--fuente recibo-nomina`, que sí",
    "verifica.",
    "",
    "**Vacío = “no lo dijo”.** Un campo en blanco queda AUSENTE en el modelo, nunca en cero.",
    "",
  ];
  for (const s of SECCIONES) {
    L.push(`## ${s.titulo}`, "", s.intro, "");
    // El papel lleva el MISMO recordatorio que la pantalla: es la mitad del encargo ("ayúdame
    // a que no se me olvide") y una plantilla sin él preguntaría lo mismo sin ayudar a nada.
    if (s.recordatorio && recordatorio.length) {
      L.push("**¿Se te olvida alguno? Suele haber:**", "");
      for (const r of recordatorio) L.push(`- ${r.texto}`);
      L.push("");
    }
    // Los bloques salen de la MISMA cuenta que la pantalla (`bloquesDeSeccion`): si el papel
    // imprimiera tres y la página cuatro, una respuesta capturada en la mesa no tendría dónde
    // aterrizar — que es la desincronización entera que las dos superficies existen para evitar.
    const n = bloquesDeSeccion(s);
    const bloques = s.repetible
      ? Array.from({ length: n }, (_, i) => `${s.nombreBloque} ${i + 1}`)
      : [""];
    for (const b of bloques) {
      if (b) L.push(`### ${b}`, "");
      for (const c of s.campos) {
        // En un bloque repetible NADA es obligatorio: un bloque vacío es un bloque que no se usó.
        const req = c.requerido && !s.repetible ? " **(obligatorio)**" : "";
        L.push(`- ${c.etiqueta}${req}`);
        if (c.ayuda) L.push(`  - _${c.ayuda}_`);
        if (c.opciones) for (const o of c.opciones) L.push(`  - [ ] ${o.texto}`);
        // El horizonte tiene DOS respuestas de formas distintas, y en papel también: la casilla
        // primero (quien tiene una renta contesta ahí) y el mes después. Escribir sólo la raya
        // dejaría que "no se acaba" cayera al texto libre, donde el dato con forma se muere.
        else if (c.control === "horizonte") L.push("  - [ ] No se acaba: lo voy a seguir pagando siempre", "  - o el mes en que termina: `______ / 20__`");
        else L.push("  - `____________________`");
      }
      L.push("");
    }
  }
  L.push("## Lo que este formulario NO pregunta, y por qué", "");
  for (const [entidad, campos] of Object.entries(EXCLUIDOS)) {
    for (const [campo, motivo] of Object.entries(campos)) L.push(`- \`${entidad}.${campo}\` — ${motivo}`);
  }
  L.push("");
  return `${L.join("\n")}\n`;
}

// Un `<input>` por control. 16px de tamaño de letra NO es estético: por debajo de eso iOS
// hace zoom al enfocar el campo y la persona pierde de vista el formulario.
//
// `valores` es el BORRADOR: lo que ella misma tecleó antes, devuelto a su propio teléfono. No
// es pre-llenado desde el modelo (eso sigue prohibido: la página nace vacía), y por eso el
// único camino por el que un valor llega acá es haber salido de este mismo formulario.
function control(c, nombre, cuentas, valores = {}) {
  const id = nombre.replace(/\./g, "_");
  const req = c.requerido ? " required" : "";
  const previo = valores[nombre];
  if (c.control === "radio") {
    return c.opciones
      .map((o, i) => `<label class="op"><input type="radio" name="${esc(nombre)}" value="${esc(o.valor)}" id="${esc(id)}_${i}"${req}${previo === o.valor ? " checked" : ""}><span>${esc(o.texto)}</span></label>`)
      .join("\n");
  }
  // Los MESES son casillas: cualquier combinación, no una lista de casos anticipados. Dos
  // columnas para que los doce quepan sin volverse una pared de scroll en 360 px; siguen
  // midiendo 48 px de alto, que es lo que importa para el dedo.
  if (c.control === "meses") {
    return `<div class="meses">${c.opciones.map((o) => {
      const n = nombreDeCasilla(nombre, o.valor);
      const idc = n.replace(/\./g, "_");
      const marcado = vacio(valores[n]) ? "" : " checked";
      return `<label class="op mes"><input type="checkbox" name="${esc(n)}" value="${esc(o.valor)}" id="${esc(idc)}"${marcado}><span>${esc(o.texto)}</span></label>`;
    }).join("")}</div>`;
  }
  // EL HORIZONTE: un mes, o la palabra que dice que no hay fin. Dos controles para UNA
  // pregunta, porque las dos respuestas tienen formas distintas y ninguno de HTML acepta las
  // dos. La casilla va PRIMERO: quien tiene una renta contesta ahí y ya no mira el mes.
  if (c.control === "horizonte") {
    const nMes = nombreDeCasilla(nombre, SUFIJOS_HORIZONTE.mes);
    const nNunca = nombreDeCasilla(nombre, SUFIJOS_HORIZONTE.indefinido);
    const vMes = vacio(valores[nMes]) ? "" : ` value="${esc(valores[nMes])}"`;
    const marcado = vacio(valores[nNunca]) ? "" : " checked";
    return [
      `<label class="op"><input type="checkbox" name="${esc(nNunca)}" value="${esc(HORIZONTE_INDEFINIDO)}" id="${esc(nNunca.replace(/\./g, "_"))}"${marcado}><span>No se acaba: lo voy a seguir pagando siempre</span></label>`,
      `<input type="month" name="${esc(nMes)}" id="${esc(nMes.replace(/\./g, "_"))}"${vMes}>`,
    ].join("\n");
  }
  if (c.control === "opciones" || c.control === "cuentas") {
    const ops = c.control === "cuentas"
      ? cuentas.map((v) => ({ valor: v, texto: v }))
      : c.opciones;
    const items = ops.map((o) => `<option value="${esc(o.valor)}"${previo === o.valor ? " selected" : ""}>${esc(o.texto)}</option>`).join("");
    return `<select name="${esc(nombre)}" id="${esc(id)}"${req}><option value="">— sin respuesta —</option>${items}</select>`;
  }
  const attrs = {
    monto: 'type="text" inputmode="decimal" autocomplete="off"',
    pct: 'type="text" inputmode="decimal" autocomplete="off"',
    dia: 'type="number" inputmode="numeric" min="1" max="31"',
    entero: 'type="number" inputmode="numeric" min="1"',
    fecha: 'type="date"',
    mes: 'type="month"',
    texto: 'type="text" autocomplete="off"',
  }[c.control] || 'type="text" autocomplete="off"';
  const value = vacio(previo) ? "" : ` value="${esc(previo)}"`;
  return `<input ${attrs} name="${esc(nombre)}" id="${esc(id)}"${req}${value}>`;
}

function campoHTML(c, nombre, cuentas, valores = {}) {
  const id = nombre.replace(/\./g, "_");
  // Un campo de VARIAS casillas no tiene un control al que apuntar con `for=`: la pregunta es
  // del grupo, no de una casilla. Mismo caso que el radio.
  const suelto = c.control === "radio" || c.control === "meses" || c.control === "horizonte";
  const etiquetaTag = suelto ? "p" : "label";
  const attrFor = suelto ? "" : ` for="${esc(id)}"`;
  return [
    '<div class="campo">',
    `<${etiquetaTag} class="preg"${attrFor}>${esc(c.etiqueta)}${c.requerido ? ' <em class="ob">obligatorio</em>' : ""}</${etiquetaTag}>`,
    c.ayuda ? `<p class="ayuda">${esc(c.ayuda)}</p>` : "",
    control(c, nombre, cuentas, valores),
    "</div>",
  ].filter(Boolean).join("\n");
}

/**
 * La página de teléfono. **360 px de primera clase**: una columna, controles de 48 px de alto,
 * y cero JavaScript — las secciones opcionales se pliegan con `<details>`, que el navegador ya
 * sabe hacer. Sin JS no hay nada que pueda salir a buscar un recurso.
 *
 * @param opts `{etiqueta, cuentas, tarjetas, valores, borrador, recordatorio}`. `cuentas` son las etiquetas
 *   de las cuentas que EXISTEN en el modelo: `validarPrestacion` es fail-closed contra ellas,
 *   así que ofrecerlas como lista evita un callejón sin salida en su teléfono. Son ETIQUETAS,
 *   ni un peso. `valores` es el BORRADOR —lo que ella misma tecleó y no alcanzó a enviar—, y
 *   `borrador` es `{tipo:"guardado"|"recuperado", sello}` para el aviso de arriba.
 *   `recordatorio` es la lista de `recordatorioDeGastos(taxonomia).items` — la memoria contra
 *   el olvido, derivada de la taxonomía REAL. Vacía por default a propósito: si la taxonomía
 *   no se pudo leer, la sección va sin lista en vez de caer a un catálogo genérico inventado.
 */
export function paginaFormulario(opts = {}) {
  const { etiqueta, cuentas = [], titulo = "Tus ingresos y tus gastos fijos", limite = null,
    valores = {}, borrador = null, recordatorio = [] } = opts;
  const secciones = SECCIONES.map((s) => {
    const bloques = [];
    if (s.repetible) {
      // En un bloque repetible NADA es obligatorio: un bloque vacío es un bloque que no se usó,
      // y `required` en el bloque 4 le impediría enviar el formulario por no tener 4 tarjetas.
      const n = bloquesDeSeccion(s, opts);
      for (let i = 1; i <= n; i++) {
        bloques.push(
          `<div class="bloque"><h3>${esc(s.nombreBloque)} ${i}</h3>${s.campos.map((c) => campoHTML({ ...c, requerido: false }, nombreDeControl(s.id, c.nombre, i), cuentas, valores)).join("\n")}</div>`,
        );
      }
    } else {
      bloques.push(s.campos.map((c) => campoHTML(c, nombreDeControl(s.id, c.nombre), cuentas, valores)).join("\n"));
    }
    // EL RECORDATORIO va ARRIBA de los bloques y se IMPRIME, no se dibuja como casillas: el
    // encargo era "ayúdame a que no se me olvide", y 25 casillas no ayudan a recordar — cansan
    // hasta que el formulario se abandona. Ocho renglones se leen de un vistazo y dejan la
    // decisión (y el teclado) del lado de quien contesta. Sale de SU taxonomía; ver
    // `lib/recordatorio-gastos.mjs`.
    const lista = s.recordatorio && recordatorio.length
      ? `<div class="recuerdo"><p class="rtit">¿Se te olvida alguno? Suele haber:</p><ul>${
        recordatorio.map((r) => `<li>${esc(r.texto)}</li>`).join("")}</ul></div>`
      : "";
    const cuerpo = `<div class="cuerpo"><p class="intro">${esc(s.intro)}</p>${lista}${bloques.join("\n")}</div>`;
    // Una sección opcional que YA trae algo escrito se abre sola: plegada, el borrador
    // recuperado estaría ahí pero invisible, y ella lo daría por perdido otra vez. Todo control
    // lleva su sección de prefijo (`nombreDeControl`), así que el prefijo es la pregunta entera.
    const conAlgo = Object.keys(valores).some((k) => k.startsWith(`${s.id}.`));
    return `<details${s.abierta || conAlgo ? " open" : ""}><summary>${esc(s.titulo)}</summary>${cuerpo}</details>`;
  }).join("\n");

  // EL RELOJ, EN LA PANTALLA. El receptor se apaga solo, y hasta hoy ella no tenía forma de
  // saberlo: el capitán llenó el formulario, envió, y del otro lado ya no había nadie. Se
  // imprime la HORA LÍMITE (no una cuenta regresiva) porque la página no lleva un solo byte de
  // JavaScript, y una hora fija es cierta sin necesidad de correr nada. El reloj se reinicia
  // cuando esta página se carga, así que el límite impreso es el de ESTA visita.
  const aviso = limite
    ? `<p class="nota reloj">Tienes hasta las <strong>${esc(limite)}</strong> para enviarlo. Después, esta página deja de recibir y hay que pedirle al titular que la vuelva a abrir — <strong>lo que hayas guardado no se pierde</strong>.</p>`
    : "";

  // EL AVISO DEL BORRADOR. Se dice CUÁNDO se guardó, no sólo que se guardó: "lo que escribiste"
  // sin fecha no se distingue de lo de hace una semana, y un sueldo pudo cambiar en medio.
  const avisoBorrador = borrador
    ? (borrador.tipo === "no-guardado" ? `<p class="nota"><strong>No se pudo guardar lo que escribiste:</strong> la carpeta de datos está ocupada o cambió de lugar. Lo que tecleaste sigue aquí abajo; espera un momento y vuelve a presionar el botón.</p>` : borrador.tipo === "guardado" ? `<p class="nota">Guardado el <strong>${esc(borrador.sello)}</strong>. Puedes cerrar esta página y seguir después: lo que escribiste te va a estar esperando. <strong>Todavía no se ha enviado nada.</strong></p>` : `<p class="nota">Esto es lo que dejaste escrito el <strong>${esc(borrador.sello)}</strong>. Revísalo, complétalo y envíalo cuando lo tengas.</p>`)
    : "";

  return envolver({
    referente: REFERENTE_DE_PORTERO,
    titulo, encabezado: titulo,
    subtitulo: "Se guarda en la computadora de la casa. No sale de ahí.",
    cuerpo: `<p class="nota">Sólo las dos primeras preguntas son obligatorias. Lo que dejes en blanco queda como <strong>“no lo dijo”</strong>, nunca como cero. Y no hace falta terminarlo de un tirón: con <strong>“Guardar y seguir después”</strong> se queda lo que llevas escrito, aunque falten respuestas.</p>
${avisoBorrador}
${aviso}
<form method="post" action="/enviar">
<input type="hidden" name="etiqueta" value="${esc(etiqueta)}">
${secciones}
<button type="submit">Enviar</button>
<!-- GUARDAR SIN ENVIAR. formaction y formnovalidate son HTML de siempre, no JavaScript:
     el segundo es el que importa, porque sin él el navegador se negaría a guardar mientras
     falten las dos preguntas obligatorias — que es exactamente el momento en que ella se
     interrumpe y necesita guardar. Nada de esto entra al modelo: sólo al borrador. -->
<button type="submit" class="otra" formaction="/borrador" formnovalidate>Guardar y seguir después</button>
</form>
<p class="pie">Al enviar, esta página deja de funcionar: el receptor se apaga solo. Guardar no la apaga.</p>`,
  });
}

/** Página de acuse. Repite lo que se guardó en NOMBRES de campo, jamás en valores. */
export function paginaAcuse(plan, { borradorBorrado = false } = {}) {
  const items = plan.pasos
    .map((p) => `<li><strong>${esc(p.etiqueta)}</strong> — ${p.campos.length} dato(s) guardados</li>`)
    .join("\n");
  // Se DICE que el borrador se borró. Es el otro extremo de la promesa "esto se queda
  // esperándote": si nadie dice cuándo deja de estar en el disco, la promesa suena a que se
  // queda ahí para siempre — y con el sueldo de alguien adentro, eso no puede quedar implícito.
  const limpieza = borradorBorrado
    ? '<p class="pie">Lo que habías guardado a medias ya se borró de la computadora: ahora vive en el sistema.</p>'
    : "";
  return pagina("Listo", "Listo, ya quedó",
    "Se guardó en la computadora de la casa y el receptor ya se apagó. Esta página ya no responde.",
    `<p class="ok">✓</p><ul>${items}</ul>
${limpieza}<p class="pie">Si algo quedó mal, avísale a quien te pasó este enlace y lo vuelve a encender.</p>`);
}

const MENSAJES_RECHAZO = {
  "modalidad-ausente": "Falta decir si el monto es lo que te depositan o lo del contrato.",
  "modalidad-invalida": "La respuesta sobre el monto no se entendió. Escoge una de las dos opciones.",
  "monto-ausente": "Falta el monto mensual del sueldo.",
  "etiqueta-de-ingreso-ausente": "El formulario se abrió mal. Avísale a quien te pasó este enlace.",
};

/**
 * Los rechazos que llevan un DATO adentro (qué nombre se repitió, qué bloque se contradijo).
 * Van aparte porque no se pueden escribir de antemano: el mensaje sin el nombre —"hay dos
 * bloques repetidos"— obliga a leer los seis para encontrarlos.
 *
 * Leak-safe: lo que se devuelve es la ETIQUETA que ella misma tecleó y el número de bloque.
 * Ni un peso, la misma frontera que `resumenDePlan`.
 */
const MENSAJES_CON_DATO = [
  ["institucion-ausente:tarjeta:", (r) => `Falta el banco de “${r}”; sin él no se puede encontrar su estado de cuenta.`],
  ["etiqueta-repetida:", (r) => {
    const [queEs, ...resto] = r.split(":");
    return `Hay dos bloques de ${queEs} con el mismo nombre (“${resto.join(":")}”). Ponles nombres distintos: si se llaman igual, el segundo borra al primero.`;
  }],
  ["gasto-sin-clase:", (r) => `Falta decir qué pasa con el dinero de “${r}”: si se gasta o si se ahorra. Sin eso no se puede saber si ese dinero sigue siendo tuyo.`],
  ["horizonte-contradictorio:", (r) => `En “${r}” marcaste que no se acaba nunca y además pusiste un mes. Deja sólo una de las dos.`],
];

/** Traduce una categoría de rechazo a la frase que ella lee. */
export function mensajeDeRechazo(e) {
  if (MENSAJES_RECHAZO[e]) return MENSAJES_RECHAZO[e];
  for (const [prefijo, f] of MENSAJES_CON_DATO) if (e.startsWith(prefijo)) return f(e.slice(prefijo.length));
  return e;
}

function pagina(titulo, encabezado, subtitulo, cuerpo) {
  return envolver({
    referente: REFERENTE_DE_PORTERO,
    titulo, encabezado, subtitulo, cuerpo,
    css: `.ok{font-size:3rem;text-align:center;margin:.4em 0}
ul{padding-left:1.2em}li{margin:0 0 8px}
h2{font-size:1rem;margin:1.6em 0 .4em}`,
  });
}

// La vuelta al formulario. Es un enlace a este MISMO receptor, no el botón de atrás: el
// borrador ya guardó lo tecleado, así que volver por `/` lo re-dibuja entero y con certeza,
// mientras que "atrás" depende de que el navegador haya conservado el formulario — y cuando no
// lo conserva, se pierde justo lo que este arreglo existe para no perder.
const VOLVER = '<p><a class="volver" href="/">← Volver al formulario (está como lo dejaste)</a></p>';

/**
 * Rechazo ANTES de escribir: el plan ni se armó, así que "en el sistema no entró nada" es
 * cierto. Categorías traducidas, nunca valores. El receptor sigue encendido para que ella
 * corrija — y lo que tecleó quedó en el borrador, así que volver no le cuesta re-escribirlo.
 */
export function paginaRechazo(errores) {
  const items = errores.map((e) => `<li>${esc(mensajeDeRechazo(e))}</li>`).join("\n");
  return pagina("Falta algo", "Falta algo",
    "Al sistema no entró nada todavía, pero lo que escribiste quedó guardado: no lo tienes que teclear de nuevo.",
    `<ul>${items}</ul>\n${VOLVER}\n<p class="pie">El receptor sigue encendido, esperando.</p>`);
}

/**
 * ENVÍO A MEDIAS. Existe porque el caso apareció en la falsación (recibo 0104): el ingreso y
 * la tarjeta se escribieron y la prestación la rechazó un guard — y la página le decía "no se
 * guardó nada". Un instrumento que miente en la dirección que tranquiliza es peor que uno que
 * falla: ella habría vuelto a llenarlo todo creyendo que no había quedado nada.
 *
 * No se deshace lo escrito: `set-*` es incremental e idempotente, así que reenviar el
 * formulario corregido pisa lo mismo sin duplicar. Lo que hace falta es DECIRLO.
 */
export function paginaParcial(guardados, fallidos) {
  const li = (xs) => xs.map((x) => `<li>${esc(x)}</li>`).join("\n");
  return pagina(
    "Se guardó a medias", "Se guardó una parte",
    "Lo de abajo sí quedó. Lo otro no pasó las validaciones — vuelve al formulario, revísalo y envía otra vez (reenviar no duplica nada).",
    `<h2>Sí se guardó</h2><ul>${li(guardados)}</ul>
<h2>No se guardó</h2><ul>${li(fallidos)}</ul>
${VOLVER}
<p class="pie">El receptor sigue encendido, esperando.</p>`,
  );
}
