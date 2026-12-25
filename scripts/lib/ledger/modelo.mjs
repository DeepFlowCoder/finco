// @ts-check
// ledger/modelo — the household model: its tables, its materialization with the emptying guard, and a
// datum observed from two sources and resolved into it.

import { totalEntidades, evaluarMaterializacion } from "../onboarding-proyeccion.mjs";
import { etiquetasEquivalentes } from "../identidad-entidad.mjs";
import { vaciamientosDelModelo, ErrorDeVaciamiento, MOTIVO_VACIAMIENTO } from "../vaciamiento-modelo.mjs";
import { resolverTodo, cortesDeFichas, proyeccionConResoluciones, marcaDeDato, claveDeAlcance, validarObservacion, observacionHistorica, canalDeFuente, evidenciaDeNota, CAMPOS_MIGRADOS, ACTOS_DE_RESOLUCION, LISTA_DE_ENTIDAD } from "../dato-resolucion.mjs";
import { tablaExiste } from "./comun.mjs";
import { filaDeEntidad, leerVerificaciones, marcarVerificacion, borrarVerificacion } from "./entidades.mjs";

// --- Modelo del hogar / onboarding (SPEC-onboarding§modelo, cierra SPEC-finanzas§2) ---

// Tablas del modelo del hogar (materialización reconstruible de estadoVigente). El ORDEN es el
// del DELETE: toda tabla con FK a `participante` (tarjeta, prestamo, seguro) va ANTES que él.
export const TABLAS_MODELO = ["tarjeta", "prestamo", "meta", "cuenta", "gasto_fijo", "evento", "seguro", "participante", "perfil", "ingreso", "prestacion"];

/**
 * MATERIALIZA el modelo del hogar desde una proyección de entidades (SPEC-onboarding§proyeccion-
 * derivada). RECONSTRUYE en TRANSACCIÓN: delete + re-insert de todas las tablas del modelo →
 * idempotente por construcción (re-proyectar el mismo vigente no duplica). La ETIQUETA es la
 * clave natural; los ids de fila NO son estables. `titular` (etiqueta de participante o
 * "mancomunada"/desconocido → NULL) se resuelve DENTRO de la transacción. Devuelve conteos.
 *
 * NO VACÍA UN VALOR EN SILENCIO (recibo 0260). Antes del primer DELETE compara el modelo que hay
 * contra la proyección (`vaciamientosDelModelo`): si una columna con valor quedaría vacía, LANZA
 * `ErrorDeVaciamiento` sin tocar un byte. Así se perdió el ingreso del hogar el 2026-09-06: el
 * slot se retiró en el código y la siguiente re-proyección —de otra entidad— lo dejó en NULL con
 * exit 0. La guarda vive ACÁ, en la única puerta que escribe el modelo, y no en cada llamador:
 * un llamador nuevo que la olvide no puede existir. `opts.aceptarVaciado` es la salida
 * INTENCIONAL y la usa un solo sitio (`materializarConGuarda` con `--force`).
 */
export function persistirModelo(db, proy, proyectadoDesde, opts = {}) {
  // I5 (recibo 0400): los campos migrados salen de SU resolución, también al re-proyectar. Las
  // observaciones nuevas de esta escritura se resuelven junto a las del libro y entran en la MISMA
  // transacción que el modelo: o queda todo, o nada.
  const datos = datosDeResolucion(opts.fuenteDeDatos ?? db, opts.nuevas);
  proy = proyeccionConResoluciones(proy, datos.porAlcance);
  if (!opts.aceptarVaciado) {
    const vaciamientos = vaciamientosDelModelo(leerModeloMaterializado(db), proy);
    if (vaciamientos.length) throw new ErrorDeVaciamiento(vaciamientos);
  }
  db.exec("BEGIN");
  try {
    if (opts.nuevas) insertarDatosNuevos(db, opts.nuevas);
    for (const t of TABLAS_MODELO) db.exec(`DELETE FROM ${t}`);

    const pStmt = db.prepare("INSERT INTO participante (nombre, laboral, sesion_id) VALUES (?, ?, ?)");
    const idPorEtiqueta = {};
    for (const p of proy.participantes) {
      const info = pStmt.run(p.etiqueta, p.laboral ?? null, proyectadoDesde);
      idPorEtiqueta[p.etiqueta] = Number(info.lastInsertRowid);
    }
    const titId = (t) => (t != null && idPorEtiqueta[t] != null ? idPorEtiqueta[t] : null); // mancomunada/desconocido → NULL

    const tStmt = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, msi, institucion, cat, cat_supuesto, pago_minimo_centavos, titular, sesion_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    for (const t of proy.tarjetas) tStmt.run(t.etiqueta, titId(t.titular), t.saldo_centavos ?? null, t.limite_centavos ?? null, t.tasa ?? null, t.corte ?? null, t.pago ?? null, t.msi ?? null, t.institucion ?? null, t.cat ?? null, t.cat_supuesto ?? null, t.pago_minimo_centavos ?? null, t.titular ?? null, proyectadoDesde);

    const prStmt = db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, dia_pago, pago_mensual_centavos, titular, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    for (const p of proy.prestamos) prStmt.run(p.etiqueta, titId(p.titular), p.monto_centavos ?? null, p.plazo ?? null, p.tasa ?? null, p.prioritaria ?? null, p.dia_pago ?? null, p.pago_mensual_centavos ?? null, p.titular ?? null, p.institucion ?? null, proyectadoDesde);

    // SPEC-finanzas§horizontes-H2 (migración 0039) — la cadena entra por la PROYECCIÓN. `?? null`,
    // jamás un default: una meta que no declaró su estado no es `activa` por omisión.
    const mStmt = db.prepare("INSERT INTO meta (etiqueta, descripcion, target_centavos, deadline, orden, depende_de, estado, cuenta, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
    for (const m of proy.metas) {
      mStmt.run(m.etiqueta, m.descripcion ?? null, m.target_centavos ?? null, m.deadline ?? null,
        m.orden ?? null, m.depende_de ?? null, m.estado ?? null, m.cuenta ?? null, proyectadoDesde);
    }

    // SPEC-F1§B1: el saldo del activo entra POR LA PROYECCIÓN (este INSERT), no por UPDATE —
    // un UPDATE moriría en la próxima re-proyección (delete+re-insert de TABLAS_MODELO).
    const cStmt = db.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, de_gasto, titular, sesion_id) VALUES (?,?,?,?,?,?)");
    for (const c of proy.cuentas) cStmt.run(c.etiqueta, c.institucion ?? null, c.saldo_centavos ?? null, c.de_gasto ?? null, c.titular ?? null, proyectadoDesde);

    // `?? null` en las dos columnas nuevas, JAMÁS un default: una fila que no declaró su clase
    // se guarda SIN clase, y el lector la declara ausente. Un `?? "gasto-real"` acá afirmaría
    // "este dinero se consume" sobre una fila que no lo dijo (SPEC-FINANZAS§2, migración 0020).
    const gStmt = db.prepare(
      "INSERT INTO gasto_fijo (etiqueta, monto_centavos, clase_flujo, cuenta_destino, dia_pago, periodicidad, mes_de_pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)",
    );
    for (const g of proy.gastosFijos) {
      gStmt.run(g.etiqueta, g.monto_centavos ?? null, g.clase_flujo ?? null, g.cuenta_destino ?? null, g.dia_pago ?? null, g.periodicidad ?? null, g.mes_de_pago ?? null, proyectadoDesde);
    }

    const eStmt = db.prepare("INSERT INTO evento (etiqueta, descripcion, deadline, sesion_id) VALUES (?,?,?,?)");
    for (const ev of proy.eventos) eStmt.run(ev.etiqueta, ev.descripcion ?? null, ev.deadline ?? null, proyectadoDesde);

    // SPEC-PL§E1/§E2 — el lado del ingreso entra por la PROYECCIÓN, como todo lo demás.
    // `?? null` en cada campo, NUNCA `?? 0`: un insumo ausente se guarda ausente y el lector
    // lo declara (perfil-laboral.mjs). Un 0 acá se sumaría sin quejarse.
    const iStmt = db.prepare(
      `INSERT INTO ingreso (etiqueta, modalidad, bruto_centavos, neto_centavos, periodicidad_pago, dia_pago,
                            dia_pago_2, inicio, aguinaldo_dias, dias_vacaciones, prima_vacacional_pct,
                            pct_destinado_aguinaldo, sesion_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const g of proy.ingresos || []) {
      iStmt.run(g.etiqueta, g.modalidad ?? null, g.bruto_centavos ?? null, g.neto_centavos ?? null,
        g.periodicidad_pago ?? null, g.dia_pago ?? null, g.dia_pago_2 ?? null,
        g.inicio ?? null, g.aguinaldo_dias ?? null, g.dias_vacaciones ?? null, g.prima_vacacional_pct ?? null,
        g.pct_destinado_aguinaldo ?? null, proyectadoDesde);
    }

    const bStmt = db.prepare(
      `INSERT INTO prestacion (etiqueta, titular, tipo, clase_flujo, monto_centavos, pct_propia, pct_patronal,
                               cadencia, desde, cuenta_destino, base_neto, dispone_en, disponibilidad, sesion_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const b of proy.prestaciones || []) {
      bStmt.run(b.etiqueta, b.titular ?? null, b.tipo ?? null, b.clase_flujo ?? null, b.monto_centavos ?? null,
        b.pct_propia ?? null, b.pct_patronal ?? null, b.cadencia ?? null, b.desde ?? null, b.cuenta_destino ?? null,
        b.base_neto ?? null, b.dispone_en ?? null, b.disponibilidad ?? null, proyectadoDesde);
    }

    const sStmt = db.prepare(
      `INSERT INTO seguro (etiqueta, tipo, estado, aseguradora, participante_id, prima_centavos,
                           periodicidad_pago, vigencia_desde, vigencia_hasta,
                           suma_asegurada_centavos, deducible_centavos, coaseguro_pct, carpeta, sesion_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const s of proy.seguros || []) {
      sStmt.run(s.etiqueta, s.tipo ?? null, s.estado, s.aseguradora ?? null, titId(s.participante_id),
        s.prima_centavos ?? null, s.periodicidad_pago ?? null, s.vigencia_desde ?? null,
        s.vigencia_hasta ?? null, s.suma_asegurada_centavos ?? null, s.deducible_centavos ?? null,
        s.coaseguro_pct ?? null, s.carpeta ?? null, proyectadoDesde);
    }

    const pf = proy.perfil || {};
    db.prepare(
      `INSERT INTO perfil (sesion_id, dependientes, ingreso_fijo, ingreso_variable, ingreso_variable_cadencia, caja_chica)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(proyectadoDesde, pf.dependientes ?? null, pf.ingreso_fijo ?? null, pf.ingreso_variable ?? null, pf.ingreso_variable_cadencia ?? null, pf.caja_chica ?? null);

    // El ✓ de un campo migrado también es SALIDA de su resolución (no en la base de `desfase`).
    if (!opts.fuenteDeDatos) materializarMarcasDeDatos(db, proy, datos);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return {
    participantes: proy.participantes.length, tarjetas: proy.tarjetas.length, prestamos: proy.prestamos.length,
    metas: proy.metas.length, cuentas: proy.cuentas.length, gastos_fijos: proy.gastosFijos.length,
    eventos: proy.eventos.length, ingresos: (proy.ingresos || []).length,
    prestaciones: (proy.prestaciones || []).length, seguros: (proy.seguros || []).length,
    deprecados_ignorados: proy.deprecadosIgnorados,
  };
}

/** Conteo de una entidad del modelo. Nunca devuelve valores. */
export function contarEntidad(db, tabla) {
  const permitidas = new Set(["participante", "perfil", "meta", "tarjeta", "prestamo", "cuenta", "gasto_fijo", "evento", "ingreso", "prestacion", "seguro"]);
  if (!permitidas.has(tabla)) throw new Error(`tabla no permitida: ${tabla}`);
  return db.prepare(`SELECT COUNT(*) c FROM ${tabla}`).get().c;
}

/** Suma de instancias de entidad ya materializadas en la base (para la guarda). No cuenta perfil. */
export function totalEntidadesDB(db) {
  let n = 0;
  // Tiene que espejar EXACTAMENTE a `totalEntidades(proy)`: la guarda compara este número
  // contra aquél, y una entidad que cuente de un lado y no del otro convierte una caída real
  // en un crecimiento aparente — la guarda diría OK justo cuando iba a borrar.
  for (const t of ["participante", "tarjeta", "prestamo", "meta", "cuenta", "gasto_fijo", "evento", "ingreso", "prestacion", "seguro"]) n += contarEntidad(db, t);
  return n;
}

/**
 * MATERIALIZA con GUARDA (FC-029/Parte A): antes de reconstruir, compara el modelo ACTUAL con la
 * proyección NUEVA y ABORTA si materializar borraría datos en silencio (proyección vacía sobre
 * modelo poblado, caída ≥ umbral, o slots no-mapeados) — salvo `force`. Devuelve el veredicto sin
 * tocar la base cuando aborta. LEAK-SAFE: conteos + motivos, nunca valores.
 * @returns {{ok:boolean, motivo:(string|null), alarma?:boolean, actual:number, nuevo:number, noMapeados:string[], vaciamientos:object[], counts?:Object}}
 */
export function materializarConGuarda(db, proy, proyectadoDesde, opts = {}) {
  const actual = totalEntidadesDB(db);
  const nuevo = totalEntidades(proy);
  const noMapeados = proy.noMapeados || [];
  // La guarda de FILAS (conteo) y la de COLUMNAS (vaciamiento) son dos preguntas: la primera no
  // ve una columna que se vacía, y por eso el ingreso del hogar se fue sin mover ningún número.
  const vaciamientos = vaciamientosDelModelo(leerModeloMaterializado(db), proyeccionResuelta(db, proy));
  const g = evaluarMaterializacion({ actual, nuevo, noMapeados: noMapeados.length, force: !!opts.force });
  if (!g.ok) return { ok: false, motivo: g.motivo, alarma: g.alarma, actual, nuevo, noMapeados, vaciamientos };
  if (vaciamientos.length && !opts.force) {
    return { ok: false, motivo: MOTIVO_VACIAMIENTO, alarma: g.alarma, actual, nuevo, noMapeados, vaciamientos };
  }
  const counts = persistirModelo(db, proy, proyectadoDesde, { aceptarVaciado: !!opts.force });
  return { ok: true, motivo: null, alarma: g.alarma, actual, nuevo, noMapeados, vaciamientos, counts };
}

/**
 * Las filas del modelo materializado, por tabla (`SELECT *`), para `vaciamientosDelModelo`. Una
 * tabla que no existe (base sin migrar) se omite: no hay nada en ella que se pueda vaciar.
 */
export function leerModeloMaterializado(db) {
  const out = {};
  for (const t of TABLAS_MODELO) if (tablaExiste(db, t)) out[t] = db.prepare(`SELECT * FROM ${t}`).all();
  return out;
}

// --- Un dato entre dos fuentes (I5, recibo 0400; migración 0050) ---------------------------

const COLUMNAS_OBSERVACION = "id, entidad, etiqueta, clave, campo, valor, canal, fuente, efectivo_en, evidencia, autor, capturado_en, origen";
/** Las observaciones de datos, en orden de captura. Sin la tabla (libro sin migrar): []. */
export function leerObservacionesDato(db) {
  return tablaExiste(db, "observacion_dato") ? db.prepare(`SELECT ${COLUMNAS_OBSERVACION} FROM observacion_dato ORDER BY id`).all() : [];
}
export function leerResolucionesDato(db) {
  return tablaExiste(db, "resolucion_dato") ? db.prepare("SELECT id, entidad, clave, campo, acto, observacion_id, autor, resuelto_en FROM resolucion_dato ORDER BY id").all() : [];
}
export function leerSolicitudesDato(db) {
  return tablaExiste(db, "solicitud_dato") ? db.prepare("SELECT id, entidad, clave, campo, autor, pedido_en FROM solicitud_dato ORDER BY id").all() : [];
}

/**
 * Lo que el libro sabe de los datos migrados MÁS lo que esta escritura trae (`nuevas`), resuelto
 * por alcance. Las nuevas reciben el id que tendrán al insertarse en orden (la tabla es append-only:
 * ningún hueco por borrado), así una resolución nueva puede nombrar a una observación nueva.
 */
export function datosDeResolucion(db, nuevas = null) {
  const observaciones = leerObservacionesDato(db);
  const resoluciones = leerResolucionesDato(db);
  let siguiente = observaciones.reduce((m, o) => Math.max(m, o.id), 0);
  const obsNuevas = (nuevas?.observaciones ?? []).map((o) => ({ ...o, id: ++siguiente }));
  let sigRes = resoluciones.reduce((m, r) => Math.max(m, r.id), 0);
  const resNuevas = (nuevas?.resoluciones ?? []).map((r) => ({ ...r, id: ++sigRes }));
  const todas = [...observaciones, ...obsNuevas];
  const retirados = new Set(tablaExiste(db, "documento_retirado") ? db.prepare("SELECT origen_sha256 FROM documento_retirado").all().map((r) => String(r.origen_sha256).toLowerCase()) : []);
  // D1 (recibo 0423): la lectura de un estado se fecha con el corte de su tarjeta (`fechaDelHecho`).
  const cortes = cortesDeFichas(tablaExiste(db, "tarjeta") ? db.prepare("SELECT etiqueta, corte FROM tarjeta").all() : []);
  return { observaciones: todas, resoluciones: [...resoluciones, ...resNuevas], obsNuevas, resNuevas, retirados,
    porAlcance: resolverTodo({ observaciones: todas, resoluciones: [...resoluciones, ...resNuevas], cortes }) };
}

/** La proyección con los campos migrados resueltos (para la guarda de vaciamiento de un llamador). */
export function proyeccionResuelta(db, proy, nuevas = null) {
  return proyeccionConResoluciones(proy, datosDeResolucion(db, nuevas).porAlcance);
}

/** Inserta, en la transacción del llamador, lo nuevo de una escritura. Juzga la forma otra vez. */
function insertarDatosNuevos(db, nuevas) {
  const oStmt = db.prepare(`INSERT INTO observacion_dato (entidad, etiqueta, clave, campo, valor, canal, fuente, efectivo_en, evidencia, autor, capturado_en, origen)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const o of nuevas.observaciones ?? []) {
    const v = validarObservacion(o);
    if (!v.ok) throw new Error(`observacion-invalida: ${v.errores.join(",")}`);
    oStmt.run(o.entidad, o.etiqueta, o.clave, o.campo, String(o.valor), o.canal, o.fuente ?? null, o.efectivo_en ?? null, o.evidencia ?? null, o.autor ?? null, o.capturado_en, o.origen);
  }
  const rStmt = db.prepare("INSERT INTO resolucion_dato (entidad, clave, campo, acto, observacion_id, autor, resuelto_en) VALUES (?,?,?,?,?,?,?)");
  for (const r of nuevas.resoluciones ?? []) {
    if (!ACTOS_DE_RESOLUCION.includes(r.acto)) throw new Error("resolucion-invalida");
    rStmt.run(r.entidad, r.clave, r.campo, r.acto, r.observacion_id, r.autor ?? null, r.resuelto_en);
  }
  const sStmt = db.prepare("INSERT INTO solicitud_dato (entidad, clave, campo, autor, pedido_en) VALUES (?,?,?,?,?)");
  for (const x of nuevas.solicitudes ?? []) sStmt.run(x.entidad, x.clave, x.campo, x.autor ?? null, x.pedido_en);
}

/**
 * El ✓ de cada campo migrado con observaciones, como lo dice `marcaDeDato`: se escribe sólo si
 * cambia (fuente, fecha o documento citado) y se borra si la resolución no da marca. Las marcas
 * de campos sin observaciones no se tocan. La etiqueta es la de la fila del modelo.
 */
function materializarMarcasDeDatos(db, proy, datos) {
  if (!tablaExiste(db, "verificacion")) return;
  const marcas = leerVerificaciones(db);
  for (const r of datos.porAlcance.values()) {
    const fila = (proy[LISTA_DE_ENTIDAD[r.entidad]] ?? []).find((f) => claveDeAlcance(r.entidad, f.etiqueta, r.campo) === `${r.entidad}|${r.clave}|${r.campo}`);
    if (!fila) continue;
    const quiere = marcaDeDato(r, { retirados: datos.retirados });
    const hay = marcas.filter((m) => m.entidad === r.entidad && m.campo === r.campo && etiquetasEquivalentes(m.etiqueta, fila.etiqueta));
    const igual = quiere && hay.length === 1 && hay[0].etiqueta === fila.etiqueta && hay[0].fuente === quiere.fuente
      && hay[0].verificado_en === quiere.verificado_en && (quiere.nota == null || hay[0].nota === quiere.nota);
    if (igual) continue;
    for (const m of hay) borrarVerificacion(db, m);
    if (quiere) marcarVerificacion(db, { entidad: r.entidad, etiqueta: fila.etiqueta, campo: r.campo, ...quiere });
  }
}

/**
 * LA PUERTA DE UNA OBSERVACIÓN QUE NO RE-PROYECTA (I6, recibo 0401): atestiguar un valor (`verificar
 * marcar`) y la lectura que una ingesta de estado aceptó llegan por acá. No es un UPDATE suelto: se
 * insertan las observaciones (y, si su alcance no tenía ninguna, primero lo de antes con su
 * procedencia real), se resuelven con lo del libro y la fila se MATERIALIZA con el mismo
 * `proyeccionConResoluciones` que compone toda re-proyección —así la siguiente reconstrucción da lo
 * mismo— junto con su ✓, en UNA transacción. Cada observación nombra su fila por `entidad`+`etiqueta`
 * (tarjeta y préstamo homónimos son dos alcances). Devuelve el estado resuelto de cada una.
 */
export function aplicarObservaciones(db, observaciones) {
  const previos = datosDeResolucion(db);
  const marcas = leerVerificaciones(db);
  const nuevas = [];
  const filas = new Map();
  const alcances = [];
  for (const o of observaciones) {
    const fila = filaDeEntidad(db, o.entidad, o.etiqueta);
    if (!fila) return { ok: false, motivo: "entidad-inexistente" };
    const k = claveDeAlcance(o.entidad, fila.etiqueta, o.campo);
    if (!previos.porAlcance.has(k) && !alcances.includes(k)) {
      const marca = marcas.find((m) => m.entidad === o.entidad && m.campo === o.campo && etiquetasEquivalentes(m.etiqueta, fila.etiqueta)) ?? null;
      const h = observacionHistorica({ entidad: o.entidad, etiqueta: fila.etiqueta, campo: o.campo, valor: fila[CAMPOS_MIGRADOS_COLUMNA(o.entidad, o.campo)], marca, capturado_en: o.capturado_en });
      if (h) nuevas.push(h);
    }
    nuevas.push({ ...o, etiqueta: fila.etiqueta, clave: k.split("|")[1], valor: String(o.valor) });
    filas.set(`${o.entidad}|${k.split("|")[1]}`, { entidad: o.entidad, fila });
    if (!alcances.includes(k)) alcances.push(k);
  }
  const datos = datosDeResolucion(db, { observaciones: nuevas });
  const porAlcance = new Map(alcances.map((k) => [k, datos.porAlcance.get(k)]));
  const proy = {};
  for (const { entidad, fila } of filas.values()) (proy[LISTA_DE_ENTIDAD[entidad]] ??= []).push(fila);
  const resuelta = proyeccionConResoluciones(proy, porAlcance);
  db.exec("BEGIN");
  try {
    insertarDatosNuevos(db, { observaciones: nuevas });
    for (const [entidad, lista] of Object.entries(LISTA_DE_ENTIDAD)) {
      for (const fila of resuelta[lista] ?? []) {
        const antes = proy[lista].find((f) => f.etiqueta === fila.etiqueta);
        for (const def of Object.values(CAMPOS_MIGRADOS[entidad])) {
          if (fila[def.columna] === antes[def.columna]) continue;
          db.prepare(`UPDATE ${entidad} SET ${def.columna} = ? WHERE etiqueta = ?`).run(fila[def.columna], fila.etiqueta);
        }
      }
    }
    materializarMarcasDeDatos(db, resuelta, { ...datos, porAlcance });
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* ya abortó */ }
    throw e;
  }
  return { ok: true, estados: alcances.map((k) => ({ alcance: k, estado: porAlcance.get(k).estado })), estado: porAlcance.get(alcances.at(-1))?.estado };
}

/**
 * ATESTIGUAR un campo migrado (I5): «este valor lo dice este papel, de esta fecha». Ya no es un
 * sello suelto: es una observación del MISMO valor que el modelo tiene (documento si la fuente
 * verifica; respuesta si es `declarado`), y el ✓ sale de la resolución. El valor no cambia —se
 * atestigua lo que ya está—: entra por `aplicarObservaciones`.
 */
export function atestiguarDato(db, { entidad, etiqueta, campo, fuente, fecha, nota = null, autor = null, capturado_en }) {
  const fila = filaDeEntidad(db, entidad, etiqueta);
  if (!fila) return { ok: false, motivo: "entidad-inexistente" };
  const canal = canalDeFuente(fuente);
  const evidencia = canal === "documento" ? evidenciaDeNota(nota) : null;
  return aplicarObservaciones(db, [{ entidad, etiqueta: fila.etiqueta, campo, valor: String(fila[CAMPOS_MIGRADOS_COLUMNA(entidad, campo)]),
    canal, fuente, efectivo_en: fecha, evidencia, autor, capturado_en, origen: evidencia ? "lectura" : "respuesta" }]);
}
const CAMPOS_MIGRADOS_COLUMNA = (entidad, campo) => CAMPOS_MIGRADOS[entidad][campo].columna;
