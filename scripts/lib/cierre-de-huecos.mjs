// cierre-de-huecos — el JUEZ del cierre de un hueco y lo que la pantalla necesita saber de él. PURO:
// sin `fs`, sin ledger, sin red, sin reloj. Arma PLANES; quien los ejecuta es `ejecutarCierre`
// (`verificar-receptor.mjs`) y quien los pide es el acto `acciones/huecos.mjs` de la app.
//
// Nació como `verificar-pantalla.mjs`, la página del modo `--verificar` del receptor (2026-09-06),
// que el recibo 0319 retiró junto con «Los Huecos» de su puerto: hoy hay UNA superficie, la pantalla
// `/huecos` de la app local. De aquella página quedan el JUEZ (`planDeCierre`), sus glosas y las tres
// derivaciones que la pantalla nueva sigue consultando.
//
// ═══ NO SE ABRE UNA SEGUNDA PUERTA DE ESCRITURA ═════════════════════════════════════════
//
// Los tres caminos escriben por donde ya se escribía, y el plan lo dice paso por paso:
//   atestiguar → `verificar marcar`            (SÓLO la marca; el valor no se toca)
//   teclear    → `onboarding-mantenimiento set-*`
//   señalar    → `señalar --elegir <n>`        (aprende la regla y escribe, como siempre)
// La decisión de atestiguar la toma `planAtestiguar` (lib/atestiguar.mjs), el MISMO juez que
// usa `ops/verificar.sh`. Acá no se reimplementa ningún guard.

import {
  DEPENDENCIAS, FUENTES, FUENTES_QUE_VERIFICAN, estadoDeCampo, GLOSA_DE_SIN_VALOR,
} from "./verificacion.mjs";
import { planAtestiguar } from "./atestiguar.mjs";
import { acompananteDeCampo, fuentesDeCampo, SUBCOMANDO } from "./plan-verificacion.mjs";
import { banderaDeCampo } from "./perfil-laboral.mjs";
import { TABLERO_SIN_TABLERO } from "./huecos-estado.mjs";

/** La fuente de un valor que salió de un PDF. No se elige: la decide el documento. */
export const FUENTE_DEL_DOCUMENTO = "estado-de-cuenta";

/** El nombre de un control del cuerpo que `planDeCierre` lee. `n` es el número ESTABLE del slot. */
export function control(n, sufijo) {
  return `hueco.${n}.${sufijo}`;
}

/**
 * Qué SALIDAS del sistema dependen de este campo. Sale de `DEPENDENCIAS`, que es donde el repo
 * declara "qué necesita cada salida para no estar mintiendo" — no de una tabla nueva. Una
 * segunda tabla acá sería una lista que envejece mientras la vista se sigue dibujando.
 */
export function vistasDeSlot(entidad, campo) {
  return Object.entries(DEPENDENCIAS)
    .filter(([, dep]) => (dep[entidad] || []).includes(campo))
    .map(([nombre]) => nombre);
}

/**
 * EL ACOMPAÑANTE DE UN HUECO, resuelto contra el modelo (SPEC-finanzas§CAT).
 *
 * Una pantalla no lo puede derivar sola: `acompananteDeCampo` dice QUÉ campo lo exige, pero si
 * la fila YA lo tiene registrado es un hecho del LEDGER. Se resuelve donde ya se leyó el modelo
 * y viaja pegado al hueco, para que el render siga sin hacer un `if` sobre el ledger.
 *
 * `registrado` es un BOOLEANO, jamás el texto: el supuesto de un CAT puede llevar una cifra
 * («con saldo supuesto de …»), y además dibujarlo para que se vuelva a teclear sería el retecleo
 * que este carril entero existe para no pedir. Lo que hace falta saber es SI está, no CUÁL es.
 *
 * Nació en el servidor de «Los Huecos» (recibo 0173); hoy lo consulta el acto de la pantalla nueva.
 */
export function conAcompanante(hueco, filas = {}) {
  const comp = acompananteDeCampo(hueco.entidad, hueco.campo);
  if (!comp) return hueco;
  const fila = filas[`${hueco.entidad}|${hueco.etiqueta}`];
  return {
    ...hueco,
    acompanante: comp,
    acompanante_registrado: String(fila?.[comp.campo] ?? "").trim() !== "",
  };
}

/**
 * EL PLAN DE CIERRE: de lo pedido en la pantalla a las invocaciones del carril auditado.
 *
 * TODO O NADA sobre lo marcado: si a un hueco le falta la fuente, no se escribe ninguno y se dice
 * cuál falta. La pantalla de la app marca UNO por acto (recibo 0319), así que hoy es «ése o nada».
 *
 * FAIL-CLOSED EN LOS MISMOS TRES BORDES QUE `ops/verificar.sh`, porque es el MISMO juez:
 * atestiguar pasa por `planAtestiguar` (sin valor guardado, sin fuente o sin confirmación
 * explícita ⇒ rechazo nombrado). Acá no se afloja ninguno por ser una pantalla.
 *
 * EL ACOMPAÑANTE (SPEC-finanzas§CAT) viaja en `cuerpo[hueco.<n>.acompanante]`. QUÉ campo lo
 * necesita sale de `acompananteDeCampo`, la MISMA declaración que consultan `ops/verificar.sh`
 * y `señalar.mjs`: acá no se escribe una segunda lista ni un `if` sobre el nombre `cat`.
 * Atestiguar no lo mira porque no escribe un valor — pedirlo ahí sería aceptar un texto que el
 * paso va a descartar.
 *
 * @param cuerpo    `{control: valor}` — el pedido, con los nombres de `control`.
 * @param huecos    las filas de `planDeHuecos(...).huecos`.
 * @param senalados `{[n]: {archivo, indice, emisor, ocr, dudoso, acepto}}` — lo elegido en el
 *                  documento, que viaja en la petición.
 * @param filas     `{[entidad|etiqueta]: fila del ledger}` — lo que `planAtestiguar` mide.
 * @param opts      `{db, store, perfiles, fecha}` — `fecha` es ISO; el reloj lo pone el llamador.
 * @returns {{ok:boolean, errores:string[], pasos:Array, marcados:number[]}}
 */
export function planDeCierre({ cuerpo = {}, huecos = [], senalados = {}, filas = {}, opts = {} } = {}) {
  const { db = null, store = null, perfiles = null, fecha } = opts;
  const errores = [];
  const pasos = [];
  const marcados = [];
  const comunesDB = db ? ["--db", db] : [];
  // `--store` viaja SIEMPRE con `--db` en los pasos que re-proyectan el modelo (`set-*` y el
  // `señalar` que lo invoca): apuntar la base a un lado y el registro de sesiones al default
  // materializa en esa base un modelo armado desde otra memoria, y borra lo que no está ahí.
  const comunesStore = store ? ["--store", store] : [];

  for (const h of huecos) {
    if (cuerpo[control(h.n, "confirmo")] == null) continue;   // no lo marcó
    marcados.push(h.n);
    const fuenteElegida = String(cuerpo[control(h.n, "fuente")] ?? "").trim();
    // EL ACOMPAÑANTE. `comp` es null para casi todos los campos; cuando existe, `yaLoTiene`
    // dice si la fila del ledger ya trae ese dato — es la diferencia entre EXIGIRLO y
    // OFRECERLO, y no se decide acá: se mide contra el modelo, igual que `planAtestiguar`.
    const comp = acompananteDeCampo(h.entidad, h.campo);
    const compValor = String(cuerpo[control(h.n, "acompanante")] ?? "").trim();
    const yaLoTiene = comp
      ? String(filas[`${h.entidad}|${h.etiqueta}`]?.[comp.campo] ?? "").trim() !== ""
      : false;

    if (h.via === "señalar") {
      const s = senalados[h.n];
      if (!s) { errores.push(`sin-documento:${h.n}`); continue; }
      // El emisor es la BOLSA donde vive la regla aprendida, y dos tarjetas del mismo banco la
      // comparten. Sin él `señalar` rechaza; acá se caza antes de gastar una extracción.
      if (!s.emisor) { errores.push(`sin-emisor:${h.n}`); continue; }
      const args = ["--file", s.archivo, "--etiqueta", h.etiqueta, "--campo", h.campo,
        "--emisor", s.emisor, "--elegir", String(s.indice)];
      if (s.ocr) args.push("--ocr");
      // Una lectura por OCR con confianza baja NO entra sola, ni acá ni en la terminal: la
      // bandera viaja sólo si el capitán marcó la casilla que la afirma.
      if (s.dudoso) {
        if (s.acepto !== true) { errores.push(`lectura-dudosa-no-confirmada:${h.n}`); continue; }
        args.push("--acepto-dudoso");
      }
      // SEÑALAR LO DEJA VACÍO CUANDO LA FILA YA LO TIENE, y eso no es laxitud: exigirlo de
      // nuevo obligaría a reteclear un texto correcto, el defecto que el carril de atestiguar
      // existe para no cometer. Cuando la fila NO lo tiene se rechaza ACÁ, antes de correr
      // `señalar`: sin esto la regla se aprende, se escribe `perfiles.json` y recién entonces
      // `set-tarjeta` muere con `[cat-sin-supuesto]` — media escritura hecha. Es la misma
      // anticipación que ya hacen `sin-emisor` y `valor-negativo`.
      if (comp && compValor === "" && !yaLoTiene) { errores.push(`sin-acompanante:${h.n}`); continue; }
      if (comp && compValor !== "") args.push("--acompanante", compValor);
      if (perfiles) args.push("--perfiles", perfiles);
      pasos.push({
        tipo: "senalar", n: h.n, entidad: h.entidad, etiqueta: h.etiqueta, campo: h.campo,
        fuente: FUENTE_DEL_DOCUMENTO, verifica: true, args: [...args, ...comunesDB, ...comunesStore],
      });
      continue;
    }

    if (fuenteElegida === "") { errores.push(`sin-fuente:${h.n}`); continue; }
    if (!FUENTES.has(fuenteElegida)) { errores.push(`fuente-invalida:${h.n}`); continue; }
    // La fuente tiene que estar en la tabla DE ESE CAMPO. Sin este cruce, un POST a mano podría
    // sellar el monto de un gasto fijo con `estado-de-cuenta` —el lavado de procedencia que
    // `FUENTES_POR_CAMPO` existe para impedir— entrando por la ventana que abre la pantalla.
    const posibles = fuentesDeCampo(h.entidad, h.campo);
    if (!posibles || !posibles.includes(fuenteElegida)) { errores.push(`fuente-fuera-de-tabla:${h.n}`); continue; }

    if (h.via === "atestiguar") {
      // EL MISMO JUEZ QUE LA TERMINAL. `planAtestiguar` mide contra la fila real: un campo
      // vacío o un límite en cero no se sella ni acá ni allá.
      const p = planAtestiguar({
        entidad: h.entidad, etiqueta: h.etiqueta, campo: h.campo,
        fila: filas[`${h.entidad}|${h.etiqueta}`], fuente: fuenteElegida, confirmado: true, fecha,
      });
      if (!p.ok) { errores.push(`${p.motivo}:${h.n}`); continue; }
      pasos.push({
        tipo: "marcar", n: h.n, entidad: h.entidad, etiqueta: h.etiqueta, campo: h.campo,
        fuente: fuenteElegida, verifica: p.verifica,
        args: ["marcar", "--entidad", h.entidad, "--etiqueta", h.etiqueta, "--campo", h.campo,
          "--fuente", fuenteElegida, "--fecha", fecha, ...comunesDB],
      });
      continue;
    }

    // teclear
    const valor = String(cuerpo[control(h.n, "valor")] ?? "").trim();
    if (valor === "") { errores.push(`sin-valor:${h.n}`); continue; }
    const sub = SUBCOMANDO[h.entidad];
    if (!sub) { errores.push(`entidad-sin-subcomando:${h.n}`); continue; }
    // LA BANDERA NO ES EL NOMBRE DEL CAMPO: `dia_pago` se escribe `--dia-pago`, y la lista
    // blanca de `onboarding-mantenimiento` rechaza `--dia_pago` con exit 2. La traducción vive
    // en `banderaDeCampo`, una sola vez, igual que en `plan-item`.
    const args = [sub, "--etiqueta", h.etiqueta, `--${banderaDeCampo(h.campo)}`, valor,
      "--fuente", fuenteElegida, ...comunesDB, ...comunesStore];
    // TECLEAR LO EXIGE SIEMPRE, incluso si la fila ya lo tiene, y ésa es la regla de
    // `ops/verificar.sh` (que pregunta y sale con 2 si lo dejás vacío), no una inventada acá:
    // el valor que se está escribiendo es NUEVO, y el supuesto viejo puede no ser el suyo.
    // Las dos puertas bendecidas difieren, y cada una se espeja tal cual en vez de promediarlas.
    if (comp) {
      if (compValor === "") { errores.push(`sin-acompanante:${h.n}`); continue; }
      args.push(`--${comp.bandera}`, compValor);
    }
    // Un monto negativo significa que TE DEBEN, y el CLI lo rechaza sin la marca explícita.
    // Acá se caza antes: desde la página no habría forma de agregarla a mitad de la ejecución.
    if (/^-/.test(valor)) { errores.push(`valor-negativo:${h.n}`); continue; }
    pasos.push({
      tipo: "escribir", n: h.n, entidad: h.entidad, etiqueta: h.etiqueta, campo: h.campo,
      fuente: fuenteElegida, verifica: FUENTES_QUE_VERIFICAN.has(fuenteElegida), args,
    });
  }

  if (marcados.length === 0) errores.push("nada-seleccionado");
  return { ok: errores.length === 0, errores, pasos: errores.length ? [] : pasos, marcados };
}

// --- Los mensajes de rechazo, en la lengua del capitán --------------------------

const MOTIVOS = {
  "modelo-cambio": "Esta página estaba CADUCADA: el modelo cambió después de que la abriste. No se escribió nada; la lista que ves ahora ya es la nueva.",
  "nada-seleccionado": "No marcaste ningún hueco. Marca los que quieras cerrar y vuelve a intentarlo.",
  "sin-fuente": "falta decir de dónde salió el valor (ninguna fuente es el default, a propósito)",
  "fuente-invalida": "esa fuente no está en el vocabulario del sistema",
  "fuente-fuera-de-tabla": "esa fuente no puede confirmar ese campo: sellarlo así sería lavarle la procedencia",
  "sin-valor": "falta el valor: el modelo todavía no lo tiene y sólo tú lo sabes",
  "valor-negativo": "un monto negativo significa que TE DEBEN, y eso se declara aparte: ciérralo desde la terminal con `sh ops/verificar.sh <n> <valor>`",
  "sin-acompanante": "este campo no se puede escribir solo: falta el dato que lo acompaña, y sin él el valor no significa nada",
  "sin-documento": "todavía no elegiste el dato en el documento",
  // La foto CADUCADA del documento. Hermana exacta de `modelo-cambio`: allá cambió el modelo
  // debajo de la lista, acá cambiaron los BYTES debajo del número que elegiste. El índice de un
  // candidato sólo significa algo dentro de la lista que esos bytes producen.
  "documento-cambio": "el documento cambió desde que elegiste ahí: ese número ya no nombra la misma fila, así que no se escribió. Vuelve a abrirlo y elige otra vez",
  "senalar-sin-huella": "falta la huella del documento: no se puede escribir un candidato sin saber de qué archivo salió. Vuelve a abrir el documento y elige otra vez",
  "documento-ilegible": "no se pudo leer ese archivo para medir su huella (¿se movió, se borró?)",
  "sin-emisor": "falta el banco (la bolsa donde vive la regla aprendida)",
  "lectura-dudosa-no-confirmada": "el OCR leyó ese valor con poca confianza y no confirmaste que coincide con el papel",
  // Los dos de `motivoSinValor` COMPONEN su significado desde `GLOSA_DE_SIN_VALOR`: la misma
  // explicación la dicen también el arreglo de `atestiguar.mjs` y el renglón (`rastroDeSinValor`).
  "campo-vacio": `${GLOSA_DE_SIN_VALOR["campo-vacio"]}: no hay nada que atestiguar`,
  "limite-en-cero": GLOSA_DE_SIN_VALOR["limite-en-cero"],
  "centavos-no-entero": "el valor guardado está roto (no es un entero de centavos): arregla el dato antes de sellarlo",
  "entidad-inexistente": "no hay una fila con esa etiqueta en el modelo",
  "campo-invalido": "esa entidad o ese campo no están en el modelo verificable",
};

/** La glosa de un motivo de cierre, sin el número (la pantalla de la app cierra UN dato por acto). */
export function glosaDeMotivoDeCierre(motivo) {
  return MOTIVOS[motivo] || String(motivo ?? "");
}

/**
 * LOS CAMPOS QUE YA ESTÁN VERIFICADOS — los únicos que la lista de huecos NO PUEDE mostrar.
 *
 * ACEPTA LAS DOS FORMAS DE UN CAMPO, y eso no es laxitud: son la MISMA fila leída por dos
 * carriles. El contrato del paso 1 (`estadoEstructurado`) ya trae `estado` calculado; la lectura
 * cruda de `estadoDeEntidad` —la que el receptor de la pantalla hermana tiene en la mano, la
 * misma con la que arma `marcas` y `contadores`— trae los booleanos. El estado se pide a
 * `estadoDeCampo`, el MISMO juez con el que el paso 1 lo calcula: preguntar dos veces a un juez
 * compartido no es tener dos jueces, pero escribir la cascada acá sí lo sería.
 *
 * Leak-safe por construcción: categorías y fechas, jamás un valor. El `contador` viaja TAL CUAL
 * venga —`rastroDeContador` no nombra `restantes` ni `verificado`, la garantía del recibo 0192—,
 * así que la política de montos no depende de por cuál de los dos carriles entró la fila.
 *
 * ⚠ `sin_valor` VIAJA, y es la clave que se caía en ESTA derivación (recibo 0201). Un campo puede
 * estar `verificado` Y tener `sin_valor` no nulo —el residuo que el recibo 0200 dejó declarado al
 * cerrar la cuarta puerta—, y el objeto del contrato se contradice a sí mismo en dos claves
 * adyacentes: `estado:"verificado"` junto a `presente:false`. Las once claves de arriba no lo
 * llevaban, así que las dos zonas 2b no podían decirlo ni queriendo. Es una CATEGORÍA, la misma
 * que el paso 1 publica con los montos APAGADOS.
 */
export function camposVerificados(entidades = [], tablero = "") {
  const out = [];
  for (const e of entidades ?? []) {
    for (const c of e?.campos ?? []) {
      if ((c?.estado ?? estadoDeCampo(c)) !== "verificado") continue;
      const vs = vistasDeSlot(e.entidad, c.campo);
      // EL MISMO EJE QUE LA LISTA, cajón incluido: un campo verificado que no sostiene ningún
      // tablero desaparecía de los 11 filtros igual que su hueco (recibo 0178). La pantalla
      // hermana no tiene filtro, así que entra por el camino `tablero === ""`.
      if (tablero === TABLERO_SIN_TABLERO) { if (vs.length) continue; }
      else if (tablero && !vs.includes(tablero)) continue;
      out.push({
        entidad: e.entidad, etiqueta: e.etiqueta, campo: c.campo, estado: "verificado",
        fuente: c.fuente ?? null, verificado_en: c.verificado_en ?? null,
        caduca_dias: c.caduca_dias ?? null, dias_desde: c.dias_desde ?? null,
        origen: c.origen ?? null, origen_periodo: c.origen_periodo ?? null,
        es_contador: Boolean(c.es_contador), contador: c.contador ?? null,
        sin_valor: c.sin_valor ?? null,
      });
    }
  }
  return out;
}
