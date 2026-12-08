import { RUTAS } from "../contrato.mjs";
import { agregar as agregarRegla, quitar as quitarRegla, importesDeTexto, GLOSAS_DE_REGLA } from "../../acciones/reglas.mjs";
import { nombreDeCategoria } from "../pantallas/marco.mjs";
import { base, codigoDe, dibujar, hueco, ordenarConteo, rechazo } from "./comun.mjs";
import { PARA_QUE_SURTA, carpetasDeEntrada, carpetasDelLibro, carpetasTecleadas, negadaConErrores, negativaDeDespacho, textoODefault } from "./compartido.mjs";

const TECLEADO_DE_REGLA = ["texto", "categoria", "lado", "importes", "nota"];

function tecleadoDeRegla(c) {
  return { ...Object.fromEntries(TECLEADO_DE_REGLA.map((k) => [k, typeof c[k] === "string" ? c[k] : ""])), ...carpetasTecleadas(c) };
}

/** EL FORMULARIO → LA ENTRADA de `reglas.agregar` (la que la terminal arma de sus banderas). */
function entradaDeRegla(insumos, t) {
  // Un importe por renglón; el formulario de GUARDAR los trae separados por «;» (un campo oculto no
  // garantiza conservar los saltos de línea, y un importe pegado a otro sería OTRO importe).
  const imp = importesDeTexto(t.importes.split(/\r?\n|;/).map((x) => x.trim()).filter(Boolean));
  if (!imp.ok) return imp;
  const c = carpetasDeEntrada(insumos, t);
  if (!c.ok) return c;
  return { ok: true, entrada: { texto: t.texto, categoria: t.categoria, lado: t.lado, instituciones: c.instituciones, importes_centavos: imp.importes, nota: textoODefault(t.nota) } };
}

function planDeRegla(est, tecleado) {
  const e = entradaDeRegla(est.insumos, tecleado);
  if (!e.ok) return negativaDeDespacho(e.motivo);
  return agregarRegla.simular(est, e.entrada);
}

/** La simulación de una regla nueva, como la dibuja la página: cuánto captura, a quién se lo quita, por mes. */
function simulacionDeRegla(plan, tecleado) {
  if (!plan.ok) return negadaConErrores(plan, GLOSAS_DE_REGLA);
  const m = plan.simulacion;
  return {
    ok: true, token: plan.token, numero: plan.numero, entrada: tecleado,
    medida: m ? {
      capturadas: m.capturadas,
      roba: ordenarConteo(m.roba),
      por_mes: Object.keys(m.porMes).sort().map((mes) => ({ mes, n: m.porMes[mes] })),
      sin_movimiento: plan.sinMovimiento,
    } : null,
  };
}

/** Las categorías que una regla local puede llevar: las de la taxonomía, salvo las de fila por fila. */
const categoriasDeRegla = (tax) => tax.categorias.filter((c) => c.solo_override !== true).map((c) => c.id);

function estadoDeReglas(insumos, { simulacion = null, quitar = null, tecleado = null, acuse = null, huecos = [] } = {}) {
  const v = agregarRegla.ver(insumos);
  return {
    est: v,
    estado: base("reglas", {
      reglas: v.reglas.map((r, i) => ({
        n: i + 1, texto: r.texto, categoria: r.categoria, lado: r.lado, instituciones: r.instituciones,
        importes: Array.isArray(r.importes_centavos) ? r.importes_centavos.length : 0, nota: r.nota ?? null,
        declarada_en: r.declarada_en ?? null, capturas: v.capturas ? v.capturas[i] : null,
      })),
      vivienda: { declarada: Boolean(v.vivienda) },
      categorias: categoriasDeRegla(insumos.tax), carpetas: carpetasDelLibro(insumos),
      simulacion, quitar, tecleado, acuse, huecos,
    }),
  };
}

function verReglas(insumos) {
  return dibujar(estadoDeReglas(insumos).estado);
}

function simularRegla(insumos, { cuerpo }) {
  const tecleado = tecleadoDeRegla(cuerpo);
  const { est } = estadoDeReglas(insumos);
  const plan = planDeRegla(est, tecleado);
  return dibujar(estadoDeReglas(insumos, { tecleado, simulacion: simulacionDeRegla(plan, tecleado) }).estado, plan.ok ? 200 : 400);
}

function guardarRegla(insumos, { cuerpo, releer }) {
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const tecleado = tecleadoDeRegla(cuerpo);
  const { est } = estadoDeReglas(insumos);
  const plan = planDeRegla(est, tecleado);
  if (!plan.ok) return dibujar(estadoDeReglas(insumos, { tecleado, simulacion: simulacionDeRegla(plan, tecleado) }).estado, 400);
  const acuse = agregarRegla.aplicar(plan, { token: cuerpo.token });
  if (!acuse.ok) return dibujar(estadoDeReglas(insumos, { tecleado, huecos: [hueco(acuse.motivo)] }).estado, codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  return dibujar(estadoDeReglas(despues.insumos, { acuse: `✓ Guardaste tu regla #${plan.numero} → ${nombreDeCategoria(plan.regla.categoria)}. ${PARA_QUE_SURTA}` }).estado);
}

/** El número de una regla, del cuerpo: un entero positivo escrito como tal, o nada. */
const numeroDe = (x) => (typeof x === "string" && /^[1-9]\d*$/.test(x) ? Number(x) : null);

function simularQuitarRegla(insumos, { cuerpo }) {
  const n = numeroDe(cuerpo.n);
  if (n == null) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const { est } = estadoDeReglas(insumos);
  const plan = quitarRegla.simular(est, { n });
  const quitar = plan.ok ? { ok: true, token: plan.token, n } : { ok: false, huecos: [hueco(plan.motivo)] };
  return dibujar(estadoDeReglas(insumos, { quitar }).estado, plan.ok ? 200 : 409);
}

function guardarQuitarRegla(insumos, { cuerpo, releer }) {
  const n = numeroDe(cuerpo.n);
  if (n == null || !cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const { est } = estadoDeReglas(insumos);
  const plan = quitarRegla.simular(est, { n });
  const negar = (motivo) => dibujar(estadoDeReglas(insumos, { huecos: [hueco(motivo)] }).estado, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  if (!plan.ok) return negar(plan.motivo);
  const acuse = quitarRegla.aplicar(plan, { token: cuerpo.token });
  if (!acuse.ok) return negar(acuse.motivo);
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  return dibujar(estadoDeReglas(despues.insumos, { acuse: `✓ Quitaste la regla #${n} (→ ${nombreDeCategoria(plan.regla.categoria)}); las de abajo suben un número. ${PARA_QUE_SURTA}` }).estado);
}

// ── APLICAR AL LIBRO (PR 3, D9) ──────────────────────────────────────────────────────────────────────
//
// El MISMO acto que `sh ops/categorias.sh probar|aplicar` (`acciones/aplicar.mjs`): `categorizar` como
// HIJO, la única autoridad sobre la capa del libro. Probar es su `--dry-run`; aplicar vuelve a probar
// sobre lo que hay AHORA y compara el token (si el libro o tus archivos cambiaron en el medio, 409 y
// nada escrito). El hijo deja además el registro de lo aplicado (`--aplicado`, D9).

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_REGLAS = Object.freeze({
  [`GET ${RUTAS.reglas}`]: verReglas,
  [`POST ${RUTAS.reglasSimular}`]: simularRegla,
  [`POST ${RUTAS.reglasGuardar}`]: guardarRegla,
  [`POST ${RUTAS.reglasQuitarSimular}`]: simularQuitarRegla,
  [`POST ${RUTAS.reglasQuitarGuardar}`]: guardarQuitarRegla,
});
