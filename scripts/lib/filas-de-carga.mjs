// filas-de-carga — UN renglón por estado de cuenta (cuenta y mes), con UN solo estado. PURO.
//
// La pantalla «Bandeja y carga» (recibo 0429, pedido del capitán 2026-12-02: «dime si una lista de
// cargado, pendiente es suficiente») deja de mostrar el plan de la terminal en tres listas y muestra
// cada estado de cuenta en un renglón con uno de CUATRO estados, en palabras:
//
//   · `cargado`     — su documento ya está en el libro (o el libro lo tiene aunque el PDF ya no esté);
//   · `listo`       — el plan lo ofrece, por capa de texto o por OCR (`via`);
//   · `cargando`    — es parte de la carga EN CURSO (el de ahora o uno que espera su turno);
//   · `no-se-pudo`  — el plan lo detiene (`origen: "plan"`, con su motivo) o la última carga lo intentó
//     y la ingesta lo negó (`origen: "carga"`, con el motivo de la ingesta).
//
// Nada se decide acá: QUÉ se ofrece lo dice el plan (`cargar.mjs plan --json`) y SI entró lo dijo la
// ingesta (el acuse de la corrida). Esto sólo AGRUPA por (cuenta, mes) y elige el estado que manda,
// en este orden: lo que se está cargando, lo que la ingesta acaba de aceptar, lo que se puede cargar
// (o se intentó y no entró), lo que el plan detiene, y lo cargado. Un mes con un documento ya cargado y OTRO sin cargar no se dice
// «cargado»: se dice lo que le pasa al pendiente, con `otro_cargado` para no esconder el primero.
//
// Leak-safe: carpetas, meses, nombres de archivo, conteos y kebabs.

/** Los cuatro estados de un renglón, en el orden en que se muestran (lo pendiente arriba). */
export const ESTADOS_DE_FILA = Object.freeze(["cargando", "no-se-pudo", "listo", "cargado"]);

const clave = (cuenta, periodo) => `${cuenta}|${periodo ?? ""}`;

/**
 * El motivo que de verdad detiene a un documento: tras el OCR, si lo tiene. `null` si el único motivo
 * es ser de imagen y el OCR sí le abre la puerta (ése está LISTO por OCR, no detenido).
 */
export function motivoQueDetiene(d) {
  if (d.motivo === "de-imagen" && !d.motivo_tras_el_ocr) return null;
  return d.motivo_tras_el_ocr ?? d.motivo;
}

/**
 * @param {object} plan     lo que dijo `cargar.mjs plan --json` (archivos, listos, detenidos, cargados_sin_archivo)
 * @param {object|null} corrida  la carga en curso o la última (`items` con `fase` y, al terminar, su acuse)
 * @returns {Array<object>} los renglones, ya ordenados
 */
export function filasDeCarga(plan, corrida = null) {
  const grupos = new Map();
  const grupo = (cuenta, periodo) => {
    const k = clave(cuenta, periodo);
    if (!grupos.has(k)) grupos.set(k, { cuenta, periodo: periodo ?? null, archivos: [], cargado: false, listos: [], detenidos: [] });
    return grupos.get(k);
  };
  for (const a of plan.archivos ?? []) {
    const g = grupo(a.cuenta, a.periodo);
    if (!g.archivos.includes(a.archivo)) g.archivos.push(a.archivo);
    if (a.cargado) g.cargado = true;
  }
  // Lo que el libro tiene sin su PDF en disco: cargado igual. Su cuenta es la carpeta de la ingesta.
  for (const c of plan.cargados_sin_archivo ?? []) grupo(c.institucion, c.periodo).cargado = true;
  for (const l of plan.listos ?? []) grupo(l.cuenta, l.periodo).listos.push(l);
  for (const d of plan.detenidos ?? []) {
    const m = motivoQueDetiene(d);
    if (m) grupo(d.cuenta, d.periodo).detenidos.push(m);
  }

  // La corrida, por (cuenta, mes): el turno de cada uno y, al terminar, lo que dijo su ingesta.
  const items = corrida?.items ?? [];
  const deCorrida = new Map(items.map((it, n) => [clave(it.cuenta, it.periodo), { ...it, turno: n + 1 }]));
  const enCurso = corrida?.estado === "en-curso";

  const filas = [];
  for (const [k, g] of grupos) {
    const base = { clave: k, cuenta: g.cuenta, periodo: g.periodo, archivos: g.archivos, via: null, alias: null, turno: null, resultado: null, motivo: null, origen: null, otro_cargado: false };
    const it = deCorrida.get(k) ?? null;
    const listo = g.listos[0] ?? null;
    const conListo = listo ? { via: listo.via, alias: listo.alias } : {};
    const entro = it && it.fase === "hecho" && it.ok === true;
    if (enCurso && it && it.fase !== "hecho") {
      filas.push({ ...base, ...conListo, via: it.via, alias: it.alias, estado: "cargando", turno: { n: it.turno, de: items.length, ahora: it.fase === "cargando" }, otro_cargado: g.cargado });
    } else if (entro) {
      // La ingesta dijo que entró: es «cargado» aunque el plan que se lee DURANTE la carga (el de antes
      // de empezar, para no releer el árbol con un OCR corriendo) todavía lo ofrezca.
      filas.push({ ...base, estado: "cargado", via: it.via, resultado: { filas_nuevas: it.filas_nuevas ?? null, verificacion: it.verificacion ?? null } });
    } else if (listo) {
      // Se intentó en la última carga y la ingesta lo negó: sigue en el plan, pero NO se dice «listo».
      const fallo = it && it.fase === "hecho" && it.ok === false && it.via === listo.via;
      filas.push(fallo
        ? { ...base, ...conListo, estado: "no-se-pudo", origen: "carga", motivo: it.motivo ?? "rechazado", otro_cargado: g.cargado }
        : { ...base, ...conListo, estado: "listo", otro_cargado: g.cargado });
    } else if (g.detenidos.length) {
      filas.push({ ...base, estado: "no-se-pudo", origen: "plan", motivo: g.detenidos[0], otro_cargado: g.cargado });
    } else if (g.cargado) {
      filas.push({ ...base, estado: "cargado" });
    }
  }

  const rango = (f) => ESTADOS_DE_FILA.indexOf(f.estado);
  return filas.sort((x, y) => rango(x) - rango(y)
    || (x.estado === "cargando" ? x.turno.n - y.turno.n : 0)
    || x.cuenta.localeCompare(y.cuenta)
    // Lo cargado, el mes más reciente primero; lo pendiente, en orden de calendario.
    || (x.estado === "cargado" ? String(y.periodo ?? "").localeCompare(String(x.periodo ?? "")) : String(x.periodo ?? "").localeCompare(String(y.periodo ?? ""))));
}

/** Cuántos renglones hay en cada estado (la línea de arriba de la pantalla). */
export function conteoDeFilas(filas) {
  return Object.fromEntries(ESTADOS_DE_FILA.map((e) => [e, filas.filter((f) => f.estado === e).length]));
}
