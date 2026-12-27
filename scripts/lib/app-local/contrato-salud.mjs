// Part of `contrato.mjs`: the state of «Novedades» and of the blocks that were «Salud de tus datos».
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { ESTADOS_DE_ORIGEN, esMes, esConteo } from "./contrato-comun.mjs";

/** «Novedades» (P3): versiones con texto ya leído; la instalada se DICE con su estado, jamás se supone. */
export function erroresDeNovedades(n) {
  if (!n || typeof n !== "object" || !Array.isArray(n.versiones) || !esConteo(n.ilegibles)) return ["novedades:sin-forma"];
  const e = [];
  const version = (v) => /^v\d+\.\d+(?:\.\d+)?$/.test(v ?? "");
  const textos = (xs) => Array.isArray(xs) && xs.every((x) => typeof x === "string" && x.length > 0);
  if (!["instalada", "adelantada", "sin-comparar", "a-medias", "sin-registro", "ilegible"].includes(n.instalada?.estado)
    || (n.instalada.version !== null && !version(n.instalada.version))) e.push("novedades:instalada-sin-forma");
  n.versiones.forEach((v, i) => {
    if (!version(v?.version) || !/^\d{4}-\d{2}-\d{2}$/.test(v.fecha ?? "") || !textos(v.nuevos) || !textos(v.arreglos) || !esConteo(v.por_dentro)) e.push(`novedades:version#${i}:sin-forma`);
  });
  // La oferta de versión (FIC-38) sólo existe en la app de la Mac y sólo la deja la ventana.
  const o = n.oferta;
  if (o !== undefined && o !== null) {
    const lista = o.estado === "lista";
    if (!["lista", "al-dia", "fuente-no-local", "sin-fuente", "no-leida", "sin-registro", "a-medias", "sin-consultar"].includes(o.estado) || typeof o.puede_volver !== "boolean"
      || !Array.isArray(o.omitidas) || o.omitidas.some((x) => !version(x?.version) || typeof x.motivo !== "string")
      || (lista && (!version(o.version) || o.notas?.version !== o.version || !textos(o.notas.nuevos) || !textos(o.notas.arreglos) || !esConteo(o.notas.por_dentro)))) e.push("novedades:oferta-sin-forma");
  }
  return e;
}

/** El modelo de los bloques que fueron «Salud de tus datos»: cada destino trae sólo los que dibuja (FIC-101). */
export function erroresDeSalud(s) {
  if (!s || typeof s !== "object") return ["salud:sin-modelo"];
  const e = [];
  const texto = (x) => typeof x === "string" && x.length > 0;
  const cuenta = (x) => texto(x) && /^Cuenta \d+(?: · [^\d]+)?$/.test(x);
  const fecha = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x ?? "");
  const instante = (x) => typeof x === "string" && Number.isFinite(Date.parse(x));
  const porcentaje = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 100;
  const lista = (x, nombre, pred) => {
    if (!Array.isArray(x) || !x.every(pred)) e.push(`salud:${nombre}-sin-forma`);
  };
  const opcional = (x, nombre, pred) => { if (x !== null) lista(x, nombre, pred); };
  const trae = (k) => s[k] !== undefined;
  if (trae("ledger_leido") && typeof s.ledger_leido !== "boolean") e.push("salud:sin-lectura-del-libro");
  if (trae("cobertura")) {
    const c = s.cobertura;
    if (!c || typeof c.conocida !== "boolean" || !["ciego", "vacia", "parcial", "completa"].includes(c.nivel)
      || !texto(c.frase) || (c.pct !== null && !porcentaje(c.pct))) e.push("salud:cobertura-sin-forma");
    else lista(c.cuentas, "cuentas", (f) => cuenta(f?.cuenta) && Array.isArray(f.filas)
      && f.filas.every((m) => esMes(m?.periodo) && ["cargado", "en-disco", "falta"].includes(m.estado)));
    if (c?.conocida && (!["enDisco", "faltan", "exigibles", "sinPeriodo", "huerfanos"].every((k) => esConteo(c[k]))
      || (s.ledger_leido ? !esConteo(c.cargados) : c.cargados !== null || c.pct !== null))) e.push("salud:cobertura-sin-conteos");
  }
  if (trae("descargas") && s.descargas !== null) {
    const d = s.descargas;
    if (!d || !fecha(d.hoy) || !esConteo(d.graciaDias) || !d.total
      || !["nCuentas", "nFaltan", "nVencidos", "nCuentasVencidas", "nCuentasSinCorte"].every((k) => esConteo(d.total[k]))) e.push("salud:descargas-sin-forma");
    else lista(d.filas, "descargas", (f) => cuenta(f?.cuenta) && esConteo(f.nFaltan) && esConteo(f.nVencidos)
      && (f.proximo === null || fecha(f.proximo)) && (f.diasAProximo === null || esConteo(f.diasAProximo))
      && Array.isArray(f.faltan) && f.faltan.every(esMes) && Array.isArray(f.vencidos)
      && f.vencidos.every((v) => esMes(v?.periodo) && fecha(v.corte) && esConteo(v.diasDesdeCorte))
      && f.nFaltan === f.faltan.length && f.nVencidos === f.vencidos.length
      && (f.siguiente === null || (esMes(f.siguiente?.periodo) && fecha(f.siguiente.desde))));
  }
  if (trae("en_bandeja") && s.en_bandeja !== null && !esConteo(s.en_bandeja)) e.push("salud:sin-bandeja");
  if (trae("estados")) opcional(s.estados, "estados", (f) => cuenta(f?.cuenta) && esMes(f.mes)
    && [f.E1, f.E2, f.E3].every((v) => ["cuadra", "rota", "tipificado", "no-evaluable"].includes(v)));
  if (trae("campos")) {
    if (s.campos !== null && (!s.campos || !esConteo(s.campos.total) || !esConteo(s.campos.verificados)
      || s.campos.verificados > s.campos.total || !s.campos.por_motivo
      || !Object.entries(s.campos.por_motivo).every(([k, v]) => ESTADOS_DE_ORIGEN.includes(k) && esConteo(v)))) e.push("salud:campos-sin-forma");
    if (s.campos?.por_motivo && Object.values(s.campos.por_motivo).reduce((a, b) => a + b, s.campos.verificados) !== s.campos.total) e.push("salud:campos-sin-denominador");
  }
  if (trae("categorias")) opcional(s.categorias, "categorias", (m) => esMes(m?.mes) && esConteo(m.movimientos) && m.movimientos > 0
    && esConteo(m.sin_categoria) && m.sin_categoria <= m.movimientos && porcentaje(m.pct));
  if (trae("actividad")) opcional(s.actividad, "actividad", (a) => cuenta(a?.cuenta) && esConteo(a.movimientos) && fecha(a.hasta) && instante(a.cargada_en));
  if (trae("version") && s.version !== null && (!/^[a-f0-9]{7,40}$/.test(s.version?.revision ?? "")
    || (s.version.etiqueta !== null && !/^v\d+\.\d+(?:\.\d+)?$/.test(s.version.etiqueta)))) e.push("salud:version-sin-forma");
  if (trae("canary") && s.canary !== null && (!instante(s.canary?.fecha) || !["ok", "alarma"].includes(s.canary?.estado))) e.push("salud:canary-sin-forma");
  if (trae("respaldo") && s.respaldo !== null) e.push("salud:respaldo-sin-registro-local");
  // Ni un importe o detalle accidental viaja a esta superficie, tampoco oculto en el estado.
  const recorrer = (o) => {
    if (!o || typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) {
      if (/centavos|monto|descripcion|terminacion|clabe|rfc|archivo|sha256/i.test(k)) e.push(`salud:detalle-prohibido:${k}`);
      recorrer(v);
    }
  };
  recorrer(s);
  return e;
}
