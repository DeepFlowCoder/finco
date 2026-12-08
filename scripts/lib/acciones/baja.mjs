// acciones/baja — DAR DE BAJA desde la ficha como ACTO de la app local (Altas PR 5, recibo 0314;
// dirección A «La ficha» del informe `finanzas-ux-diseno-altas`, §6 fila 5).
//
// TRES BAJAS, y no son la misma cosa (las dos puertas de siempre, `onboarding-mantenimiento`):
//   · RETIRAR (tarjeta y préstamo): la deja en el modelo y la esconde — deja de contar en el tablero y
//     de pedir datos; su historia se queda. Reversible: REACTIVAR la devuelve.
//   · QUITAR (sólo tarjeta, `quitar-tarjeta --confirmar`): la SACA del modelo, para lo que nunca debió
//     entrar. Borra filas (la tarjeta, sus marcas de papel, su baja de «retirar») y escribe una sesión de
//     baja en el store: por eso pide el SEGUNDO «sí», como el robo de categorizar (hueco
//     `quitar-borra`, `exige: "segundo-si"`). El juicio entero es `planDeQuitarTarjeta` (PURO).
//   · No existe quitar un préstamo ni dar de baja una cuenta: el acto lo NIEGA por su nombre
//     (`quitar-solo-tarjeta`, `entidad-sin-baja`) y la ficha lo DICE; no se inventa una puerta.
//
// UN ACTO = `{leer, simular, aplicar}` (+ `opciones`, lo que la ficha ofrece), como `registro`:
//   · `leer(rutas, {hoy})` — el estado de `registro.leer` (sólo lectura) MÁS el store de sesiones y,
//     por cada tarjeta activa, el plan de quitarla (sólo lectura: `insumosDeQuitarTarjeta` y
//     `desfaseDelModelo` no escriben). Su HUELLA (`huellaBaja`) suma el store: si cambia entre
//     simular y aplicar, el token cambia.
//   · `opciones(est, entidad, etiqueta)` — PURO. Qué bajas tiene ESA cosa y, la que no, por qué.
//   · `simular(est, pedido)` — PURO. Juzga, arma el `ModeloPagos` EN MEMORIA sin la cosa (o con ella,
//     al reactivar) y enseña el antes/después (`fotoDelRegistro`, la MISMA foto de la ficha). Devuelve
//     el acto de escritura y su TOKEN. No escribe.
//   · `aplicar(plan, {token, segundoSi})` — compara el token, exige el segundo «sí» de quitar y escribe
//     por el CLI HIJO de siempre (`retirar` · `reactivar` · `quitar-tarjeta --confirmar`), que vuelve a
//     juzgar todo. La acción no abre el libro para escribir.
//
// CERO ESTADO EN RAM: cada petición relee. LEAK-SAFE: etiquetas, nombres de campo y CONTEOS. Nada de
// acá imprime.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerDeLectura, msiDesdeDisco } from "../pagos-disco.mjs";
import { insumosDeQuitarTarjeta, desfaseDelModelo } from "../ledger.mjs";
import { estadoVigente } from "../onboarding-sesion.mjs";
import { proyectarEntidades } from "../onboarding-proyeccion.mjs";
import { planDeQuitarTarjeta, GLOSA_DE_QUITAR } from "../quitar-entidad.mjs";
import { construirModeloPagos } from "../pagos-modelo.mjs";
import { validarModeloPagos } from "../pagos-contrato.mjs";
import { normalizarEtiqueta, etiquetasEquivalentes } from "../identidad-entidad.mjs";
import { correr } from "../verificar-receptor.mjs";
import { estable, negativa } from "./comun.mjs";
import { registro, fotoDelRegistro, filaResultanteDeInsumo, insumosConFicha, CLI_MANTENIMIENTO, ESPERA_REGISTRO_MS } from "./registro.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");

/** Las tres bajas. Vocabulario CERRADO (el contrato de la app lo repite). */
export const ACCIONES_DE_BAJA = Object.freeze(["retirar", "reactivar", "quitar"]);
/** Lo que se retira (la puerta `retirar` sólo admite estas dos). */
export const ENTIDADES_CON_BAJA = Object.freeze(["tarjeta", "prestamo"]);
/** El motivo que viaja a `retirar --motivo`: el de la opción que la ficha ofrece, uno por cosa. */
export const MOTIVO_DE_RETIRO = Object.freeze({ tarjeta: "la cancelé en el banco", prestamo: "lo terminé de pagar" });

/**
 * Las categorías con que la baja se NIEGA, con su glosa en «tú». Las de `planDeQuitarTarjeta` que una
 * pantalla puede ver llevan la suya (la de `GLOSA_DE_QUITAR` nombra banderas de la terminal); una que
 * no está acá cae a la de la terminal (nunca un blanco).
 */
export const GLOSAS_DE_BAJA = Object.freeze({
  "accion-invalida": "una baja es retirar, reactivar o quitar",
  "entidad-invalida": "se dan de baja tarjetas y préstamos",
  "entidad-sin-baja": "una cuenta no tiene baja: no hay forma de retirarla ni de quitarla de tu registro",
  "quitar-solo-tarjeta": "quitar del registro sólo existe para una tarjeta: un préstamo que ya no tienes se retira",
  "etiqueta-requerida": "falta el nombre de lo que das de baja",
  "entidad-inexistente": "no hay una tarjeta o un préstamo con ese nombre en tu registro",
  "ya-retirada": "ya está retirada: no cuenta en tu tablero (se reactiva desde «Retiradas»)",
  "no-esta-retirada": "no está retirada: ya cuenta en tu tablero",
  "registro-sin-store": "la app se abrió sin el archivo de sesiones del modelo: sin él no se puede simular quitarla",
  "store-ilegible": "el archivo de sesiones del modelo no se pudo leer: sin él no se puede simular quitarla",
  "tiene-documentos-ligados": "ya tiene estados de cuenta en su carpeta: no es un registro de prueba. Si la cancelaste, retírala",
  "tiene-declaraciones": "hay declaraciones tuyas sobre ella (diferido o parcialidad): quitarla las dejaría hablando de nada. Si la cancelaste, retírala",
  "modelo-desincronizado": "tu registro tiene cambios que el tablero todavía no refleja, y quitarla los aplicaría también: pídele a quien mantiene la app que los aplique primero",
  "no-sale-del-store": "está en tu libro pero el archivo de sesiones no la produce: quitarla por ahí no la tocaría",
  "reloj-anterior-al-store": "la baja se fecharía antes de la última sesión guardada: revisa la hora de la Mac",
  "baja-tocaria-otras-entidades": "simulada, quitarla cambiaría algo más que esta tarjeta: no se escribe (es un defecto, no una decisión)",
  "desfase-no-medido": "no se pudo medir si tu libro es lo que el archivo de sesiones proyecta: sin esa medición no se escribe",
});

/** La glosa de una categoría de la baja: la de acá (con el conteo de estados, si lo hay) o la de la terminal. */
export function glosaDeBaja(cat, detalle = null) {
  if (cat === "tiene-documentos-ligados" && Number.isInteger(detalle?.estados) && detalle.estados > 0) {
    const n = detalle.estados;
    return `ya tiene ${n} ${n === 1 ? "estado" : "estados"} de cuenta en su carpeta: no es un registro de prueba. Si la cancelaste, retírala`;
  }
  return GLOSAS_DE_BAJA[cat] ?? GLOSA_DE_QUITAR[cat] ?? cat;
}

const mismo = (a, b) => normalizarEtiqueta(a) === normalizarEtiqueta(b);
const sha = (t) => createHash("sha256").update(t).digest("hex");

// ── LEER ─────────────────────────────────────────────────────────────────────────────────────

/**
 * El estado de la baja, leído UNA vez y en sólo lectura. `rutas` = {db, store, raiz?} (las de
 * `registro`). `ahora` es la fecha con que se simula la sesión de baja de quitar (ISO; la escritura
 * usa la suya: la del hijo).
 */
export function leer(rutas, { hoy, ahora = new Date().toISOString() } = {}) {
  const est = registro.leer(rutas, { hoy });
  if (!est.ok) return est;
  const texto = rutas.store && existsSync(rutas.store) ? readFileSync(rutas.store, "utf8") : null;
  const quitar = {};
  const negar = (motivo) => { for (const t of est.filas.activas.tarjeta) quitar[t.etiqueta] = { ok: false, motivo }; };
  let sesiones = null;
  if (texto == null) negar("registro-sin-store");
  else {
    try { sesiones = texto.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)); } catch { sesiones = null; }
    if (!sesiones) negar("store-ilegible");
  }
  if (sesiones && est.filas.activas.tarjeta.length) {
    const db = abrirLedgerDeLectura(rutas.db, "app-local");
    if (!db) return negativa("modelo-ilegible", { detalle: "libro-ausente" });
    try {
      const desfase = desfaseDelModelo(db, proyectarEntidades(estadoVigente(sesiones)), MIGRATIONS);
      for (const t of est.filas.activas.tarjeta) {
        quitar[t.etiqueta] = planDeQuitarTarjeta({ etiqueta: t.etiqueta, sesiones, ledger: insumosDeQuitarTarjeta(db, t.etiqueta), desfase, generadoEn: ahora, hash: "quitar-simulado" });
      }
    } finally { db.close(); }
  }
  // Las compras a meses de las tarjetas RETIRADAS: el armado de pagos sólo lee las de las activas, y
  // reactivar una sin las suyas simularía otro tablero que el que queda.
  const retiradas = est.filas.tarjeta.filter((t) => !est.filas.activas.tarjeta.some((a) => mismo(a.etiqueta, t.etiqueta)));
  const msiRetiradas = retiradas.length ? msiDesdeDisco({ raiz: rutas.raiz ?? null, tarjetas: retiradas }) : {};
  // La huella de la baja suma el store a la de `registro` (que sigue siendo la de la ficha: este estado
  // también sirve para editarla, y su token no cambia por leerlo desde acá).
  return { ...est, quitar, msiRetiradas, huellaBaja: sha(estable({ registro: est.huella, store: texto == null ? null : sha(texto) })) };
}

// ── OPCIONES ─────────────────────────────────────────────────────────────────────────────────

/** Lo que el plan de quitar dice, sin la sesión simulada (que lleva la hora): lo que se borra. */
function borradoDe(plan) {
  return {
    marcas: plan.verificaciones.map((v) => v.campo).sort(),
    retiradas: plan.retiradas.length,
    slots: plan.slots.n,
    sesiones: plan.slots.sesiones.length,
    snapshots: plan.snapshots,
  };
}

/** El juicio de quitar ESA tarjeta, en la forma de la ficha: ok, o el motivo y su glosa. */
function juicioDeQuitar(est, entidad, etiqueta) {
  if (entidad !== "tarjeta") return { ok: false, motivo: "quitar-solo-tarjeta", glosa: glosaDeBaja("quitar-solo-tarjeta") };
  const plan = est.quitar?.[etiqueta] ?? { ok: false, motivo: "registro-sin-store" };
  if (!plan.ok) return { ok: false, motivo: plan.motivo, glosa: glosaDeBaja(plan.motivo, plan.detalle) };
  return { ok: true, borra: borradoDe(plan) };
}

/**
 * OPCIONES: qué bajas tiene una cosa. Una cuenta no tiene ninguna (`baja: false`); una activa se
 * retira y —sólo una tarjeta, sin papeles colgados— se quita; una retirada se reactiva.
 */
export function opciones(est, entidad, etiqueta) {
  if (!ENTIDADES_CON_BAJA.includes(entidad)) {
    const fila = (est.filas[entidad] ?? []).find((x) => mismo(x.etiqueta, etiqueta)) ?? null;
    return { baja: false, motivo: "entidad-sin-baja", glosa: glosaDeBaja("entidad-sin-baja"), ...(fila ? { etiqueta: fila.etiqueta } : {}) };
  }
  const activa = est.filas.activas[entidad].find((x) => mismo(x.etiqueta, etiqueta)) ?? null;
  if (!activa) {
    const retirada = est.filas[entidad].find((x) => mismo(x.etiqueta, etiqueta)) ?? null;
    if (!retirada) return { baja: false, motivo: "entidad-inexistente", glosa: glosaDeBaja("entidad-inexistente") };
    return { baja: true, retirada: true, etiqueta: retirada.etiqueta, reactivar: { ok: true } };
  }
  return { baja: true, retirada: false, etiqueta: activa.etiqueta, retirar: { ok: true }, quitar: juicioDeQuitar(est, entidad, activa.etiqueta) };
}

// ── SIMULAR ──────────────────────────────────────────────────────────────────────────────────

/** Los insumos de pagos SIN la cosa (retirar, quitar) o CON ella (reactivar), en memoria. */
function insumosConBaja(est, { entidad, accion, etiqueta, fila }) {
  if (accion === "reactivar") {
    const ins = insumosConFicha(est, { entidad, etiqueta, fila: filaResultanteDeInsumo(est, entidad, fila, etiqueta, {}), tocados: [], marcas: [] });
    const inst = entidad === "tarjeta" ? String(fila.institucion ?? "").trim() : "";
    if (inst && !(inst in (ins.msi_por_institucion ?? {})) && est.msiRetiradas?.[inst]) {
      ins.msi_por_institucion = { ...ins.msi_por_institucion, [inst]: est.msiRetiradas[inst] };
    }
    return ins;
  }
  const ins = { ...est.insumos };
  if (entidad === "tarjeta") ins.tarjetas = est.insumos.tarjetas.filter((t) => !mismo(t.etiqueta, etiqueta));
  else ins.prestamos = est.insumos.prestamos.filter((p) => !mismo(p.etiqueta, etiqueta));
  // Quitar también borra sus marcas (`borrarRestosDeEntidad`); retirar las deja (vuelven al reactivar).
  if (accion === "quitar") ins.verificaciones = est.insumos.verificaciones.filter((v) => !(v.entidad === entidad && etiquetasEquivalentes(v.etiqueta, etiqueta)));
  return ins;
}

/** Los argumentos del hijo: la MISMA puerta que la terminal (sin `--db`/`--store`: los pone `aplicar`). */
function actoDe(accion, entidad, etiqueta) {
  if (accion === "retirar") return ["retirar", "--entidad", entidad, "--etiqueta", etiqueta, "--motivo", MOTIVO_DE_RETIRO[entidad]];
  if (accion === "reactivar") return ["reactivar", "--entidad", entidad, "--etiqueta", etiqueta];
  return ["quitar-tarjeta", "--etiqueta", etiqueta, "--confirmar"];
}

/**
 * SIMULAR una baja. `pedido` = {entidad, etiqueta, accion: retirar|reactivar|quitar}. Niega con
 * `baja-rechazada` y la categoría (`errores`, con su glosa en `glosas`). No escribe.
 */
export function simular(est, pedidoCrudo = {}) {
  const pedido = {
    entidad: pedidoCrudo?.entidad, accion: pedidoCrudo?.accion,
    etiqueta: String(pedidoCrudo?.etiqueta ?? "").trim(),
  };
  const { entidad, accion, etiqueta } = pedido;
  const niega = (cat, detalle = null) => negativa("baja-rechazada", { errores: [cat], glosas: [glosaDeBaja(cat, detalle)], ...(detalle ? { detalle } : {}) });

  // 1 · LA FORMA: qué baja, de qué cosa, con qué nombre.
  if (!ACCIONES_DE_BAJA.includes(accion)) return niega("accion-invalida");
  if (entidad === "cuenta") return niega("entidad-sin-baja");
  if (!ENTIDADES_CON_BAJA.includes(entidad)) return niega("entidad-invalida");
  if (accion === "quitar" && entidad !== "tarjeta") return niega("quitar-solo-tarjeta");
  if (etiqueta === "") return niega("etiqueta-requerida");

  // 2 · LA IDENTIDAD: la cosa existe (activa o retirada) y se escribe con SU etiqueta canónica (la
  // puerta `retirar` compara EXACTO).
  const fila = est.filas[entidad].find((x) => mismo(x.etiqueta, etiqueta)) ?? null;
  if (!fila) return niega("entidad-inexistente");
  const canonica = fila.etiqueta;
  const activa = est.filas.activas[entidad].some((x) => mismo(x.etiqueta, canonica));
  if (accion === "reactivar" && activa) return niega("no-esta-retirada");
  if (accion !== "reactivar" && !activa) return niega("ya-retirada");

  // 3 · QUITAR: el juicio entero es el plan (PURO) que `leer` armó; cualquier negativa suya pasa tal cual.
  let borra = null;
  if (accion === "quitar") {
    const j = juicioDeQuitar(est, entidad, canonica);
    if (!j.ok) return niega(j.motivo, est.quitar?.[canonica]?.detalle ?? null);
    borra = j.borra;
  }

  // 4 · EL HOGAR CON LA BAJA, en memoria: el mismo constructor, sin la cosa (o con ella).
  const insumosDespues = insumosConBaja(est, { entidad, accion, etiqueta: canonica, fila });
  const despues = construirModeloPagos(insumosDespues, { hoy: est.hoy });
  if (!validarModeloPagos(despues).ok) return negativa("modelo-ilegible", { detalle: "simulacion-invalida" });
  const cuentanAntes = est.filas.activas[entidad].length;
  const cuentan = { antes: cuentanAntes, despues: cuentanAntes + (accion === "reactivar" ? 1 : -1) };

  // 5 · EL ACTO DE ESCRITURA y lo que pide del capitán: quitar BORRA filas ⇒ el segundo «sí».
  const actos = { args: actoDe(accion, entidad, canonica) };
  const huecos = accion === "quitar" ? [{ clase: "quitar-borra", exige: "segundo-si" }] : [];
  const firma = { accion: "baja", pedido: { ...pedido, etiqueta: canonica }, actos, huecos, borra, base: est.huellaBaja };
  return {
    ok: true, accion: "baja", rutas: est.rutas, entidad, baja: accion, etiqueta: canonica,
    pedido: firma.pedido, huecos, borra, cuentan,
    antes: fotoDelRegistro(est.modelo, est.insumos, est.hoy), despues: fotoDelRegistro(despues, insumosDespues, est.hoy),
    actos, token: sha(estable(firma)),
  };
}

// ── APLICAR ──────────────────────────────────────────────────────────────────────────────────

/** Los argumentos del hijo: la puerta de la terminal con su libro (y, al quitar, su store). */
export function argumentosDeBaja(plan) {
  const store = plan.baja === "quitar" ? ["--store", plan.rutas.store] : [];
  return [CLI_MANTENIMIENTO, ...plan.actos.args, "--db", plan.rutas.db, ...store];
}

/** Lo que la puerta dice cuando hizo lo pedido (la última palabra la tiene su código de salida). */
const HECHO = Object.freeze({ retirar: /RETIRADA —/, reactivar: /REACTIVADA —/, quitar: /QUITADA —/ });

/**
 * APLICAR: con el token de lo simulado y —si quitar— el segundo «sí». No decide: compara, exige y
 * entrega al hijo, que vuelve a juzgar. Fail-closed: sin token, sin el segundo «sí» o con el hijo
 * negándose, la acción lo dice y no afirma nada escrito.
 */
export async function aplicar(plan, { token, segundoSi = false } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string" || plan.accion !== "baja") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  for (const h of plan.huecos) {
    if (h.exige === "segundo-si" && segundoSi !== true) return negativa("falta-segundo-si", { clase: h.clase });
  }
  const r = await ejecutar(argumentosDeBaja(plan), { esperaMs: ESPERA_REGISTRO_MS });
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  if (r?.codigo !== 0 || !HECHO[plan.baja].test(String(r?.stdout ?? ""))) return negativa("baja-rechazo", { codigo: r?.codigo ?? null });
  return { ok: true, escrito: true, baja: plan.baja, entidad: plan.entidad, etiqueta: plan.etiqueta };
}

export const baja = Object.freeze({ leer, opciones, simular, aplicar });
