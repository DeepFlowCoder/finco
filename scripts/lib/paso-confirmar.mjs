// PP7 · SPEC-onboarding§puesta-a-punto. PURO: las TARJETAS del paso «confirmar» de UNA cuenta,
// compuestas de los pendientes del paso (PP3) y los campos de la ficha (el acto `registro`).
// No crea pendientes, no resuelve datos, no formatea valores: la pantalla nombra y dibuja.
//
// UNA tarjeta por pendiente del paso (la partición de PP3 se conserva: Σ tarjetas = Σ pendientes):
//   · diferencia  el documento y tu respuesta no coinciden (C05/C08): los dos valores lado a lado
//                 con los actos de `ACTOS_DE_RESOLUCION` (los decide `acciones/dato.mjs`).
//   · vacia       el dato falta: una pregunta con su entrada y —si el dato se confirma con papeles—
//                 los botones de fuente que admite `FUENTES_POR_CAMPO` (`fuentes` del campo).
//   · valor       tiene valor: «Sí, es ese» o «Cambió». La fuente se elige con botones SÓLO al
//                 cambiar. «Sí» se ofrece sólo cuando el dato admite `declarado` y NINGÚN papel lo
//                 respalda hoy (re-declararlo no fabrica un ✓ ni pisa un papel).
//   · tarea       lo que no es un dato de una pregunta (titular, vínculo, documento, compra por
//                 confirmar): conserva su acto de siempre (la ficha, anotar, la terminal).
import { FUENTES_QUE_VERIFICAN } from "./verificacion.mjs";
import { FUENTES_CON_FECHA, esSaldoAUnaFecha } from "./dato-resolucion.mjs";
import { fuentesDeCampo } from "./plan-verificacion.mjs";

export const TIPOS_DE_TARJETA = Object.freeze(["diferencia", "vacia", "valor", "tarea"]);

/**
 * «¿CUÁNTO DEBES HOY?» (D1 del capitán, 2026-12-01; recibo 0423): el dato de cada deuda que se puede
 * decir sin esperar el próximo estado. Cuenta desde ya (es la cifra del modelo), jamás da ✓, y el
 * papel que lo cubre lo valida o abre la diferencia (`resolverDato`, `SALDOS_A_UNA_FECHA`).
 */
export const DEUDA_DE_HOY = Object.freeze({ tarjeta: "saldo", prestamo: "monto" });

/**
 * EL PAPEL QUE CONFIRMARÍA un dato contestado (P5): las fuentes que lo verifican (sin lo de memoria)
 * y, en un saldo (`SALDOS_A_UNA_FECHA`) con día de corte conocido, el mes del PRIMER estado que cubre
 * `desde` (la fecha de tu respuesta): ese corte si aún no pasa, el del mes siguiente si ya pasó.
 */
export function papelQueConfirma(entidad, campo, { desde = null, corte = null } = {}) {
  const fuentes = (fuentesDeCampo(entidad, campo) ?? []).filter((f) => FUENTES_QUE_VERIFICAN.has(f));
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(desde ?? "")) ? String(desde) : null;
  // El mes sólo importa en un saldo (un hecho de su fecha); un límite o una tasa los confirma cualquier estado.
  if (!d || !esSaldoAUnaFecha(entidad, campo) || !fuentes.includes("estado-de-cuenta") || !Number.isInteger(corte) || corte < 1 || corte > 31) return { fuentes, periodo: null };
  const [a, m, dia] = d.split("-").map(Number);
  const siguiente = dia > corte ? (m === 12 ? [a + 1, 1] : [a, m + 1]) : [a, m];
  return { fuentes, periodo: `${siguiente[0]}-${String(siguiente[1]).padStart(2, "0")}` };
}

/**
 * La tarjeta «¿cuánto debes hoy?» de una tarjeta o préstamo, compuesta de su campo de la ficha; `null`
 * en otra entidad o si ese dato ya es una tarjeta del paso (ahí se contesta, sin duplicarla).
 */
export function tarjetaDeDeudaHoy(entidad, campos = [], tarjetas = [], { corte = null, hoy = null } = {}) {
  const campo = DEUDA_DE_HOY[entidad];
  const c = campo ? campos.find((x) => x.campo === campo) : null;
  if (!c || tarjetas.some((t) => t.campo === campo)) return null;
  const tuya = c.dato?.seleccion?.canal === "usuario" && c.dato.seleccion.fuente === "declarado" ? c.dato.seleccion.fecha ?? null : null;
  return {
    tipo: "deuda-hoy", bandera: c.bandera, campo, valor: c.valor ?? null, importe: true, forma: "importe",
    origen: c.origen ? { estado: c.origen.estado, fuente: c.origen.fuente, fecha: c.origen.fecha } : null,
    // Lo que dijiste que debes hoy y aún espera su papel: su fecha y el papel que lo validará.
    tuya: tuya ? { fecha: tuya, papel: papelQueConfirma(entidad, campo, { desde: tuya, corte }) } : null,
    papel: papelQueConfirma(entidad, campo, { desde: hoy, corte }),
  };
}

/** La FORMA de la entrada de cada dato (presentación, no juicio): teclado y modo de leerlo. */
const FORMA_DE_BANDERA = Object.freeze({
  tasa: "pct", cat: "pct", corte: "dia", pago: "dia", "dia-pago": "dia", plazo: "num",
});
const formaDe = (c) => (c.importe ? "importe" : FORMA_DE_BANDERA[c.bandera] ?? "texto");

/** ¿Un papel vigente o vencido respalda hoy este dato? Entonces «Sí» no se ofrece: se confirma con papel. */
const papelRespalda = (origen) => origen?.fuente != null && FUENTES_QUE_VERIFICAN.has(origen.fuente);

/** Lo que una tarjeta «tarea» conserva del pendiente: su acto de siempre, sin redecidirlo. */
const tareaDe = (p) => ({
  clase: p.clase, causa: p.causa, via: p.via, entidad: p.entidad, etiqueta: p.etiqueta,
  campo: p.campo ?? null, bandera: p.bandera ?? null, motivo: p.motivo, alcance: p.alcance,
});
const comoTarea = (p) => ({ tipo: "tarea", clave: p.clave, bandera: p.bandera ?? null, campo: p.campo ?? null, tarea: tareaDe(p), espera_papel: p.espera_papel === true });

const BASE_DE_DATO = { si: false, origen: null, diferencia: null, tarea: null };

/**
 * La tarjeta de un pendiente `dato` (por confirmar o en diferencia). `c` es su campo de la ficha.
 * P5 (recibo 0425): `espera_papel` —ya contestado, sólo espera el papel (PP3)— y `papel`, el que lo
 * confirmaría desde la fecha de tu respuesta (`papelQueConfirma`; `corte` es el día de la ficha).
 */
function tarjetaDeDato(p, c, corte = null) {
  if (!c) return comoTarea(p);
  const base = {
    ...BASE_DE_DATO, clave: p.clave, bandera: c.bandera, campo: c.campo,
    espera_papel: p.espera_papel === true,
    papel: p.espera_papel === true ? papelQueConfirma(p.entidad ?? p.objeto?.entidad, c.campo, { desde: c.origen?.fecha ?? null, corte }) : null,
    valor: c.valor ?? null, importe: c.importe === true, forma: formaDe(c), verificable: c.verificable === true,
    fuentes: (c.fuentes ?? []).map((id) => ({ id, con_fecha: FUENTES_CON_FECHA.includes(id) })),
  };
  if (p.causa === "diferencia-de-fuentes") {
    const d = c.dato;
    // La pregunta la conserva la ficha si el resolvedor ya no la muestra (defecto visible, jamás callado).
    if (d?.estado !== "diferencia" || !d.contra || !d.seleccion) return comoTarea(p);
    return { ...base, tipo: "diferencia", diferencia: { documento: d.contra, respuesta: d.seleccion } };
  }
  if (base.valor == null || String(base.valor).trim() === "") return { ...base, tipo: "vacia" };
  // «Sí, es ese» = re-declarar: sólo donde `declarado` es admisible y ningún papel respalda el dato.
  const si = base.verificable && (c.fuentes ?? []).includes("declarado") && !papelRespalda(c.origen);
  return { ...base, tipo: "valor", si, origen: c.origen ? { estado: c.origen.estado, fuente: c.origen.fuente, fecha: c.origen.fecha } : null };
}

/**
 * LAS TARJETAS del paso «confirmar». `paso` es el paso del modelo de PP3 (null si la cuenta no lo
 * tiene) y `campos` los de la ficha (con valor, origen y `dato` del resolvedor). UNA por dato: si un
 * campo está en DIFERENCIA, su tarjeta es la de la elección lado a lado y su «por confirmar» no se
 * duplica (la elección es la respuesta); lo que no se puede encaminar queda «tarea», nunca se pierde.
 */
export function tarjetasDeConfirmar(paso, campos = []) {
  if (!paso) return [];
  const dia = Number(campos.find((x) => x.bandera === "corte")?.valor ?? NaN);
  const corte = Number.isInteger(dia) ? dia : null;
  const enDiferencia = new Set((paso.pendientes ?? []).filter((p) => p.causa === "diferencia-de-fuentes").map((p) => p.alcance));
  return (paso.pendientes ?? [])
    .filter((p) => !(p.causa === "dato-por-confirmar" && enDiferencia.has(p.alcance)))
    .map((p) => {
      if (p.clase === "dato" && ["dato-por-confirmar", "diferencia-de-fuentes"].includes(p.causa)) {
        return tarjetaDeDato(p, campos.find((x) => x.campo === (p.campo ?? p.alcance)) ?? null, corte);
      }
      return comoTarea(p);
    });
}
