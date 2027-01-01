// app-local/libro-tarjetas — the shared book as «Tus tarjetas» shows it. PURE.
//
// One card for each thing that waits for the person asking, the sheets «Saldos», «Resumen del mes» and «Hechas», and the act
// each button would save. It decides no permission: every act a card offers is judged here by the book's own judge
// (`libro-juez.mjs`) on the same snapshot the page read, and only an act the judge accepts becomes a button, carrying that
// judge's token. Saving it (`rutas/libro.mjs`) rebuilds the act with `actoDeCampos`, and the book judges it again under the
// household's lock and saves only when the token is the same. Balances come from `libro-cuentas.mjs` and are never kept.
//
// The common fund (FC-Entry 150) is no person: it is left out of every list of people, gets its own line on the sheets and
// no card asks anyone to pay into it. What it holds and the steps that refill it come from `libro-cuentas.mjs`, as the Mac
// shows them; what someone says they put in reaches whoever administers as a card to confirm.
import { juzgar } from "../libro-juez.mjs";
import { saldos, pagosMinimos, repartir, esFondo, fondoDe, enElFondo } from "../libro-cuentas.mjs";
import { pesos } from "../pesos.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";
import { fechaCorta, mesLargo, nombreDelMes } from "../fecha-palabras.mjs";
import { hoyLocal } from "../fecha-local.mjs";

const ESCRIBEN = Object.freeze(["capitan", "escritura"]);
const MAX = BigInt(Number.MAX_SAFE_INTEGER);

/** An amount of whole cents (a Number or a BigInt) as a person reads it; past what a Number holds exactly, the cents with their unit. */
export const dinero = (c) => { const b = BigInt(c); return b >= -MAX && b <= MAX ? pesos(Number(b), { formato: "pago" }) : `${b} centavos`; };
const abs = (b) => (b < 0n ? -b : b);

/** The book's active people, the common fund left out: who can pay, owe or be named in the box. */
export const genteDelLibro = (estado) => estado.personas.filter((p) => !p.retirada_en && !esFondo(p)).map(({ id, nombre, peso }) => ({ id, nombre, peso }));
/** The common fund as the box names it, or null when the book has none. */
export const fondoDelLibro = (estado) => { const f = fondoDe(estado); return f ? { id: f.id, nombre: f.nombre } : null; };

/** The asker's own book person (linked to their identity in the household's list) and the signatures their acts carry. */
export function quienSoy(estado, persona) {
  const m = estado.listaHogar.find((x) => x.persona === persona);
  const identidad = m ? `${m.persona}:${m.login}` : null;
  const yo = identidad ? estado.personas.find((p) => p.persona_hogar === identidad && !p.retirada_en && !esFondo(p)) ?? null : null;
  return { yo, firmas: [...(yo ? [`p:${yo.id}`] : []), ...(identidad ? [`c:${identidad}`] : [])] };
}

/** How each signature and book id is said: a book person by their name; an account by its name on the household's list. */
function nombres(estado, lista) {
  const porId = new Map(estado.personas.map((p) => [p.id, esFondo(p) ? "el fondo común" : p.nombre]));
  // «a» + «el» is «al» and «de» + «el» is «del» in Spanish: a payment into the fund reads «al fondo común», one out of it «del fondo común».
  const contraido = (prep, id) => { const x = porId.get(id) ?? "alguien que ya no está"; return x.startsWith("el ") ? `${prep}l ${x.slice(3)}` : `${prep} ${x}`; };
  const deFirma = (f) => {
    const p = /^p:(\d+)$/.exec(f ?? ""); if (p) return porId.get(Number(p[1])) ?? "Alguien";
    const c = /^c:([^:]+):/.exec(f ?? ""); return (c && lista.find((x) => x.persona === c[1])?.nombre) || "Alguien";
  };
  return { id: (id) => porId.get(id) ?? "alguien que ya no está", a: (id) => contraido("a", id), de: (id) => contraido("de", id), firma: deFirma };
}

/**
 * The fields a card's button posts, per act: only ids, an amount and a date travel. `actoDeCampos` builds the act from them
 * and the book as it stands, so the page and the save build the same act and a template's concept, amount and split come
 * from the template itself. Null when the fields are not one of these acts or name a template or payment no longer there.
 */
const CAMPOS_DE_ACTO = Object.freeze({
  "gasto-anotar": ["plantilla", "pagador_id", "fecha"], "gasto-dudar": ["id"], "gasto-aclarar": ["id"], "gasto-retirar": ["id"],
  "pago-anotar": ["de_id", "a_id", "centavos", "fecha"], "pago-recibido": ["de_id", "a_id", "centavos", "fecha"],
  "pago-confirmar": ["id"], "pago-no-lo-ve": ["id"], "pago-retirar": ["id"], "pago-corregir": ["id"], "pago-dudar": ["id"], "pago-aclarar": ["id"],
});

export function actoDeCampos(campos, estado) {
  const nombresDeCampos = CAMPOS_DE_ACTO[campos?.acto];
  if (!nombresDeCampos) return null;
  const v = {};
  for (const n of nombresDeCampos) {
    const x = String(campos[n] ?? "");
    if (n === "fecha" ? !/^\d{4}-\d{2}-\d{2}$/.test(x) : !/^[1-9]\d{0,15}$/.test(x) || !Number.isSafeInteger(Number(x))) return null;
    v[n] = n === "fecha" ? x : Number(x);
  }
  if (campos.acto === "gasto-anotar") {
    const t = estado.plantillas.find((p) => p.id === v.plantilla && p.estado === "activa");
    return t ? { acto: "gasto-anotar", fecha: v.fecha, concepto: t.concepto, categoria: t.categoria, centavos: t.centavos, pagador_id: v.pagador_id, prueba: "dicho", reparto: t.partes.map((p) => p.persona_id) } : null;
  }
  if (campos.acto === "pago-corregir") {
    // «Lo vuelvo a decir»: the same payment, the same amount and day, said again.
    const p = estado.pagos.find((x) => x.id === v.id);
    return p ? { acto: "pago-corregir", id: p.id, centavos: p.centavos, fecha: p.fecha } : null;
  }
  return { acto: campos.acto, ...v };
}

const texto = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, String(x)]));

/**
 * The expense as it stands, said again: the correction a receipt turns into once its bytes arrive. Its token is what the
 * card's «Adjuntar recibo» carries, so the book saves the receipt only on the expense the person saw. It is no card act:
 * `actoDeCampos` never builds it, so no button can save this correction without a receipt. Null for an expense that is not
 * there, is withdrawn or already has proof.
 */
export function correccionSinRecibo(estado, id) {
  const g = estado.gastos.find((x) => x.id === id && x.estado !== "retirado" && x.prueba === "dicho");
  return g ? { acto: "gasto-corregir", id: g.id, fecha: g.fecha, concepto: g.concepto, categoria: g.categoria, centavos: g.centavos, pagador_id: g.pagador_id, prueba: "dicho" } : null;
}

/** `{desde, hasta, nombre}` of the period a template asks about today: the calendar month, its half, the week from Monday, or the year. */
function periodoDe(cadencia, hoy) {
  const [a, m, d] = hoy.split("-").map(Number);
  const dia = (y, mm, dd) => { const f = new Date(Date.UTC(y, mm - 1, dd)); return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, "0")}-${String(f.getUTCDate()).padStart(2, "0")}`; };
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate(), mes = nombreDelMes(hoy.slice(0, 7));
  if (cadencia === "anual") return { desde: `${a}-01-01`, hasta: `${a}-12-31`, nombre: `de ${a}` };
  if (cadencia === "quincenal") return d <= 15 ? { desde: dia(a, m, 1), hasta: dia(a, m, 15), nombre: `del 1 al 15 de ${mes}` } : { desde: dia(a, m, 16), hasta: dia(a, m, ultimo), nombre: `del 16 al ${ultimo} de ${mes}` };
  if (cadencia === "semanal") {
    const atras = (new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7, lunes = dia(a, m, d - atras);
    return { desde: lunes, hasta: dia(a, m, d - atras + 6), nombre: `de la semana del ${fechaCorta(lunes)}` };
  }
  return { desde: dia(a, m, 1), hasta: dia(a, m, ultimo), nombre: `de ${mes}` };
}
const CADA = Object.freeze({ semanal: "semana", quincenal: "quincena", mensual: "mes", anual: "año" });
const PRUEBA = Object.freeze({ dicho: "lo dijo quien pagó", "con-recibo": "con recibo", "visto-en-banco": "visto en el banco de quien pagó" });

/** «entre los 3» when it is everyone, else the names. */
function entreQuienes(estado, partes, n) {
  const gente = genteDelLibro(estado);
  if (partes.length === 1) return `le toca a ${n.id(partes[0].persona_id)}`;
  if (partes.length === gente.length && gente.every((p) => partes.some((x) => x.persona_id === p.id))) return `entre los ${partes.length}`;
  const dichos = partes.map((p) => n.id(p.persona_id));
  return `entre ${dichos.slice(0, -1).join(", ")} y ${dichos.at(-1)}`;
}

/** What the person asking owes and is owed, and the totals the notice and the sheets say: everything noted so far. */
function cuentas(estado) {
  const s = saldos(estado), puso = new Map(), toca = new Map();
  let total = 0n;
  for (const g of estado.gastos) {
    if (g.estado !== "anotado") continue;
    total += BigInt(g.centavos);
    puso.set(g.pagador_id, (puso.get(g.pagador_id) ?? 0n) + BigInt(g.centavos));
    for (const [id, c] of repartir(g.centavos, g.partes, g.pagador_id)) toca.set(id, (toca.get(id) ?? 0n) + c);
  }
  const fondo = fondoDe(estado);
  return { s, puso, toca, total, fondo, pasos: pagosMinimos(s, fondo?.id ?? null) };
}

/** The fund's line: what it holds, or what it spent past what it received. Empty when the book opened no fund. */
const lineaDelFondo = (c) => {
  if (!c.fondo) return [];
  const hay = enElFondo(c.s, c.fondo);
  return [{ nombre: c.fondo.nombre, frase: hay < 0n ? `le faltan ${dinero(-hay)}` : `tiene ${dinero(hay)}` }];
};
/** One settle-up step in words; a step into the fund refills it. */
const paso = (x, c, n) => (x.a === c.fondo?.id ? `${n.id(x.de)} pone ${dinero(x.centavos)} en el fondo común` : `${n.id(x.de)} paga ${dinero(x.centavos)} ${n.a(x.a)}`);

/** The `id` of each journal entry «Se ve bien» leaves: per book, expense and person, so one person's never hides another's. */
export const idDeVisto = (libroId, gastoId, persona) => `libro|${libroId}|${gastoId}|${persona}`;
export const vistosDe = (diario, libroId, persona) => new Set((diario?.ok ? diario.hechas : [])
  .filter((h) => h.tipo === "libro-visto" && h.persona === persona).map((h) => h.id.split("|")).filter((p) => p[1] === libroId).map((p) => Number(p[2])));

const ultimoQue = (historial, acto, id) => historial.find((h) => h.acto === acto && h.objeto_id === id);
const DIAS_DE_REVISION = 30, REVISIONES_A_LA_VEZ = 10;

/**
 * The cards, in the order the person meets them: a template that asks who paid, the payments that wait for them, the
 * payments only whoever administers can confirm, what they owe, a doubt on what they noted, what others noted for them to
 * review, and their position. `elegir` is the id of the template card whose «Otra persona» was pressed. Whoever only reads
 * gets what they owe and their position, with «Ver saldos».
 */
export function tarjetasDelLibro({ estado, historial = [], vistos = new Set(), persona, via, rol, hoy, elegir = null, lista = [] }) {
  const actor = { persona, via };
  const { yo, firmas } = quienSoy(estado, persona);
  const n = nombres(estado, lista), gente = genteDelLibro(estado), escribe = ESCRIBEN.includes(rol);
  const c = cuentas(estado);
  // A button exists only for an act the judge accepts now; `confirmar` acts show «Antes de guardar» first, so they carry no token.
  const boton = (textoDelBoton, campos, { lleno = false, confirmar = false } = {}) => {
    const acto = actoDeCampos(campos, estado);
    const j = acto && juzgar(estado, actor, acto);
    if (!j?.ok) return null;
    return { tipo: confirmar ? "confirmar" : "acto", texto: textoDelBoton, lleno, campos: texto(confirmar ? campos : { ...campos, token: j.token }) };
  };
  const enlace = (textoDelBoton, destino, lleno = false) => ({ tipo: "enlace", texto: textoDelBoton, destino, lleno });
  // «Adjuntar recibo» sends a file, so it carries the token of the correction the receipt would make, judged the same way.
  const recibo = (g) => {
    const acto = correccionSinRecibo(estado, g.id);
    const j = acto && juzgar(estado, actor, acto);
    return j?.ok ? { tipo: "recibo", texto: "Adjuntar recibo", lleno: false, campos: texto({ gasto: g.id, token: j.token }) } : null;
  };
  const con = (lista_) => lista_.filter(Boolean);
  const tarjetas = [];
  for (const t of escribe ? estado.plantillas.filter((p) => p.estado === "activa") : []) {
    const per = periodoDe(t.cadencia, hoy);
    if (estado.gastos.some((g) => g.estado !== "retirado" && normalizarEtiqueta(g.concepto) === normalizarEtiqueta(t.concepto) && g.fecha >= per.desde && g.fecha <= per.hasta)) continue;
    const id = `plantilla|${t.id}|${per.desde}`;
    const pagoUno = (p, texto_, lleno) => boton(texto_, { acto: "gasto-anotar", plantilla: t.id, pagador_id: p.id, fecha: hoy }, { lleno });
    const mio = yo ? pagoUno(yo, "Lo pagué yo", true) : null;
    const otros = con(gente.filter((p) => p.id !== yo?.id).map((p) => pagoUno(p, `Lo pagó ${p.nombre}`, false)));
    const acciones = elegir === id || !mio ? [...otros, mio] : [otros.length ? enlace("Otra persona", "elegir") : null, mio];
    if (!con(acciones).length) continue;
    tarjetas.push({ id, etiqueta: "Te espera", fuente: `Se repite cada ${CADA[t.cadencia]}`, titulo: `${t.concepto} ${per.nombre}: ¿quién pagó?`, cifra: dinero(t.centavos),
      nota: `Lo de siempre · ${entreQuienes(estado, t.partes, n)}`, acciones: con(acciones) });
  }
  for (const p of yo ? estado.pagos : []) {
    if (p.estado === "dicho" && p.a_id === yo.id) {
      const acciones = con([boton("No lo veo", { acto: "pago-no-lo-ve", id: p.id }), boton("Sí lo recibí", { acto: "pago-confirmar", id: p.id }, { lleno: true })]);
      // Money back from the fund is noted by whoever administers; the fund itself says nothing, so its card does not quote it.
      const delFondo = p.de_id === c.fondo?.id;
      if (acciones.length) tarjetas.push({ id: `pago|${p.id}`, etiqueta: "Te espera", fuente: delFondo ? "Fondo común" : "Pago entre ustedes", titulo: delFondo ? "Te devolvieron dinero del fondo común" : `${n.id(p.de_id)} dice que te pagó`, cifra: dinero(p.centavos), nota: `${fechaCorta(p.fecha)} · ya cuenta; si no lo ves, dilo`, acciones });
    }
    if (p.estado === "no-lo-ve" && p.de_id === yo.id) {
      const acciones = con([boton("Retirarlo", { acto: "pago-retirar", id: p.id }, { confirmar: true }), boton("Lo vuelvo a decir", { acto: "pago-corregir", id: p.id }, { lleno: true })]);
      if (acciones.length) tarjetas.push({ id: `no-lo-ve|${p.id}`, etiqueta: "Te espera", fuente: "Pago entre ustedes", titulo: `${n.id(p.a_id)} no ve tu pago`, cifra: dinero(p.centavos), nota: `${fechaCorta(p.fecha)} · dejó de contar`, acciones });
    }
  }
  // A payment into the fund, or to someone nobody can act as, waits for whoever administers: the judge lets only them
  // confirm it (FC-Entry 119, 150). What they noted themselves asks nothing of them.
  for (const p of estado.pagos) {
    if (p.estado !== "dicho" || p.a_id === yo?.id || p.de_id === c.fondo?.id || firmas.includes(p.autor)) continue;
    const confirmar = boton("Confirmar", { acto: "pago-confirmar", id: p.id }, { lleno: true });
    if (!confirmar) continue;
    const alFondo = p.a_id === c.fondo?.id;
    tarjetas.push({ id: `confirmar|${p.id}`, etiqueta: "Te espera", fuente: alFondo ? "Fondo común" : "Pago entre ustedes",
      titulo: alFondo ? `${n.id(p.de_id)} dice que puso dinero en el fondo común` : `${n.id(p.de_id)} dice que le pagó ${n.a(p.a_id)}`, cifra: dinero(p.centavos),
      nota: `${fechaCorta(p.fecha)} · ya cuenta; ${alFondo ? "confírmalo cuando lo veas en el fondo" : `${n.id(p.a_id)} no usa la app, así que lo confirmas tú`}`,
      acciones: con([boton("Poner en duda", { acto: "pago-dudar", id: p.id }), confirmar]) });
  }
  c.pasos.forEach((x, i) => {
    if (!yo || x.de !== yo.id || x.a === c.fondo?.id) return;
    const pague = escribe ? boton("Ya le pagué", { acto: "pago-anotar", de_id: yo.id, a_id: x.a, centavos: x.centavos, fecha: hoy }, { lleno: true }) : null;
    tarjetas.push({ id: `debe|${x.a}|${i}`, etiqueta: escribe ? "Te espera" : "Para ti", fuente: "Saldos", titulo: `Debes a ${n.id(x.a)}`, cifra: dinero(x.centavos),
      nota: escribe ? "para quedar a mano · finco no mueve dinero" : `cuando le pagues, ${n.id(x.a)} lo anota`,
      acciones: escribe ? con([enlace("Después", "despues"), pague]) : [enlace("Ver saldos", "saldos", true)] });
  });
  for (const g of estado.gastos) {
    if (g.estado !== "en-duda" || !firmas.includes(g.autor)) continue;
    const acciones = con([recibo(g), boton("Retirarlo", { acto: "gasto-retirar", id: g.id }, { confirmar: true }), boton("Sigue igual", { acto: "gasto-aclarar", id: g.id }, { lleno: true })]);
    const duda = ultimoQue(historial, "gasto-dudar", g.id);
    if (acciones.length) tarjetas.push({ id: `duda|${g.id}`, etiqueta: "Te espera", fuente: "Gasto en duda", titulo: `${duda ? n.firma(duda.autor) : "Alguien"} puso en duda ${g.concepto}`, cifra: dinero(g.centavos), nota: "no cuenta hasta que lo aclares", acciones });
  }
  for (const p of estado.pagos) {
    if (p.estado !== "en-duda" || !firmas.includes(p.autor)) continue;
    const acciones = con([boton("Retirarlo", { acto: "pago-retirar", id: p.id }, { confirmar: true }), boton("Sigue igual", { acto: "pago-aclarar", id: p.id }, { lleno: true })]);
    const duda = ultimoQue(historial, "pago-dudar", p.id), quien = duda ? n.firma(duda.autor) : "Alguien";
    if (acciones.length) tarjetas.push({ id: `duda-pago|${p.id}`, etiqueta: "Te espera", fuente: "Pago en duda",
      titulo: p.de_id === yo?.id ? `${quien} puso en duda tu pago ${n.a(p.a_id)}` : `${quien} puso en duda el pago ${n.de(p.de_id)} ${n.a(p.a_id)}`,
      cifra: dinero(p.centavos), nota: `${fechaCorta(p.fecha)} · no cuenta hasta que lo aclares`, acciones });
  }
  const desde = new Date(Date.UTC(...hoy.split("-").map((x, i) => Number(x) - (i === 1 ? 1 : 0))) - DIAS_DE_REVISION * 864e5);
  const revisar = escribe ? estado.gastos.filter((g) => g.estado === "anotado" && !firmas.includes(g.autor) && !vistos.has(g.id) && new Date(g.creado_en) >= desde).reverse().slice(0, REVISIONES_A_LA_VEZ) : [];
  for (const g of revisar) {
    const parte = yo && g.partes.some((x) => x.persona_id === yo.id) ? `${dinero(repartir(g.centavos, g.partes, g.pagador_id).get(yo.id))} te toca` : "no te toca nada";
    const dudar = boton("Poner en duda", { acto: "gasto-dudar", id: g.id });
    tarjetas.push({ id: `revisar|${g.id}`, etiqueta: "Para revisar", fuente: `Lo anotó ${n.firma(g.autor)}`, titulo: `${g.concepto} · pagó ${n.id(g.pagador_id)}`, cifra: dinero(g.centavos),
      nota: `${fechaCorta(g.fecha)} · ${PRUEBA[g.prueba] ?? g.prueba} · ${parte}`, acciones: con([recibo(g), dudar, { tipo: "visto", texto: "Se ve bien", lleno: true, gasto: String(g.id) }]) });
  }
  const neto = yo ? c.s.get(yo.id) ?? 0n : 0n;
  tarjetas.push(yo
    ? { id: "posicion", etiqueta: "Aviso", aviso: true, fuente: "Saldos", titulo: "Tu posición", pre: neto > 0n ? "Te deben" : neto < 0n ? "Debes" : "Estás a mano", cifra: dinero(abs(neto)),
      nota: `de ${dinero(c.total)} en gastos · ${dinero(c.toca.get(yo.id) ?? 0n)} te tocan`, acciones: [enlace("Ver saldos", "saldos", true)] }
    : { id: "posicion", etiqueta: "Aviso", aviso: true, fuente: "Saldos", titulo: "No estás en el libro de este hogar", nota: "Quien administra te enlaza a una persona del libro desde su Mac.", acciones: [enlace("Ver saldos", "saldos", true)] });
  return { yo, tarjetas: escribe ? tarjetas : tarjetas.filter((t) => t.id === "posicion" || t.id.startsWith("debe|")) };
}

/**
 * «Antes de guardar» of a withdrawal, the one act a card asks about twice: what goes, and that the book keeps showing it.
 * `persona` is who asks, so their own payment reads «tu pago». Null when the act is not a withdrawal or names nothing that is there.
 */
export function confirmacionDe(acto, estado, lista = [], persona = null) {
  const n = nombres(estado, lista);
  if (acto?.acto === "gasto-retirar") {
    const g = estado.gastos.find((x) => x.id === acto.id);
    return g ? { id: `duda|${g.id}`, titulo: `Retirar ${g.concepto}`, frase: `${g.concepto}, ${dinero(g.centavos)}, deja de contar en los saldos. El libro lo sigue mostrando como retirado.` } : null;
  }
  if (acto?.acto === "pago-retirar") {
    const p = estado.pagos.find((x) => x.id === acto.id);
    if (!p) return null;
    const suyo = p.de_id === quienSoy(estado, persona).yo?.id;
    // The card it replaces: a payment in doubt has its own, one its receiver does not see has another.
    return { id: `${p.estado === "en-duda" ? "duda-pago" : "no-lo-ve"}|${p.id}`, titulo: suyo ? "Retirar tu pago" : "Retirar el pago",
      frase: `${suyo ? "Tu pago" : `El pago ${n.de(p.de_id)}`} de ${dinero(p.centavos)} ${n.a(p.a_id)} deja de contar en los saldos. El libro lo sigue mostrando como retirado.` };
  }
  return null;
}

const ESTADO_DE_GASTO = Object.freeze({ anotado: "cuenta", "en-duda": "en duda, no cuenta", retirado: "retirado" });
const ESTADO_DE_PAGO = Object.freeze({ dicho: "dicho, ya cuenta", confirmado: "confirmado", "no-lo-ve": "no lo ve, no cuenta", "en-duda": "en duda, no cuenta", retirado: "retirado" });

/**
 * «Saldos»: the total noted, each person's put, share and balance, the fund's line with what can be noted about it, the
 * payments that leave everyone even (with «Ya me pagó» for the receiver, or «Ya le pagó» for a receiver who cannot say it,
 * when the judge accepts it, only one of them filled) and this month's movements.
 */
export function saldosDelLibro({ estado, persona, via, rol, hoy, lista = [] }) {
  const actor = { persona, via }, { yo } = quienSoy(estado, persona), n = nombres(estado, lista), c = cuentas(estado), escribe = ESCRIBEN.includes(rol);
  const juzgado = (campos, quien = actor) => { const a = actoDeCampos(texto(campos), estado); const j = a && juzgar(estado, quien, a); return j?.ok ? j : null; };
  // Can the receiver say «Ya me pagó» themselves? Asked of the judge as them: nobody can for a person with no link or who only reads.
  const puedeDecirlo = (campos) => {
    const p = estado.personas.find((x) => x.id === campos.a_id), m = p?.persona_hogar && estado.listaHogar.find((x) => `${x.persona}:${x.login}` === p.persona_hogar);
    return Boolean(m && juzgado({ ...campos, acto: "pago-recibido" }, { persona: m.persona, via }));
  };
  const posicion = (b, mia) => (b > 0n ? `${mia ? "te deben" : "le deben"} ${dinero(b)}` : b < 0n ? `${mia ? "debes" : "debe"} ${dinero(-b)}` : mia ? "estás a mano" : "está a mano");
  const personas = estado.personas.filter((p) => !esFondo(p) && (!p.retirada_en || (c.s.get(p.id) ?? 0n) !== 0n)).map((p) => ({
    nombre: p.nombre, yo: p.id === yo?.id, retirada: Boolean(p.retirada_en),
    puso: dinero(c.puso.get(p.id) ?? 0n), toca: dinero(c.toca.get(p.id) ?? 0n), saldo: posicion(c.s.get(p.id) ?? 0n, p.id === yo?.id) }));
  // «Ya me pagó» is the receiver's own word that a payment arrived. For a receiver who cannot say it, the payer or whoever
  // administers notes the payment instead («Ya le pagó»). A step into the fund stays a line: what is put in is noted with
  // the fund's own form below its line, and only whoever administers confirms it.
  const pasos = c.pasos.map((x) => {
    const base = { de_id: x.de, a_id: x.a, centavos: x.centavos, fecha: hoy };
    const propio = yo && x.a === yo.id && escribe ? { ...base, acto: "pago-recibido" } : null;
    const porOtro = !propio && escribe && x.a !== c.fondo?.id && x.de !== c.fondo?.id && !puedeDecirlo(base) ? { ...base, acto: "pago-anotar" } : null;
    const campos = propio ?? porOtro, j = campos && juzgado(campos);
    const dicho = propio ? "Ya me pagó" : x.de === yo?.id ? "Ya le pagué" : "Ya le pagó";
    return { de: n.id(x.de), a: x.a === yo?.id ? "tú" : n.id(x.a), cifra: dinero(x.centavos),
      ...(j ? { boton: { tipo: "acto", texto: dicho, lleno: false, campos: texto({ ...campos, token: j.token }) } } : {}) };
  });
  // The sheet holds one filled button (docs/design-language.md): the person's own step, else the first that has a button.
  const lleno = pasos.find((p, i) => p.boton && yo && [c.pasos[i].de, c.pasos[i].a].includes(yo.id)) ?? pasos.find((p) => p.boton);
  if (lleno) lleno.boton.lleno = true;
  // The fund's own notes, each offered only when the judge would accept it: what the person put in, and, for whoever
  // administers, what the fund gave back and to whom. The amount is typed, so the save simulates it again.
  const gente = genteDelLibro(estado);
  const alFondo = c.fondo && yo && escribe && juzgado({ acto: "pago-anotar", de_id: yo.id, a_id: c.fondo.id, centavos: 1, fecha: hoy });
  const aQuien = c.fondo && escribe ? gente.filter((p) => juzgado({ acto: "pago-anotar", de_id: c.fondo.id, a_id: p.id, centavos: 1, fecha: hoy })).map(({ id, nombre }) => ({ id, nombre })) : [];
  const fondoActos = alFondo || aQuien.length ? { puse: Boolean(alFondo), devolvio: aQuien } : null;
  const mes = hoy.slice(0, 7);
  const movimientos = [
    ...estado.gastos.filter((g) => g.fecha.startsWith(mes)).map((g) => ({ fecha: g.fecha, orden: g.id, texto: `${g.concepto} · pagó ${n.id(g.pagador_id)}`, cifra: dinero(g.centavos), estado: ESTADO_DE_GASTO[g.estado] ?? g.estado, cuenta: g.estado === "anotado" })),
    ...estado.pagos.filter((p) => p.fecha.startsWith(mes)).map((p) => ({ fecha: p.fecha, orden: p.id, texto: `Pago ${n.de(p.de_id)} ${n.a(p.a_id)}`, cifra: dinero(p.centavos), estado: ESTADO_DE_PAGO[p.estado] ?? p.estado, cuenta: ["dicho", "confirmado"].includes(p.estado) })),
  ].sort((a, b) => (a.fecha === b.fecha ? b.orden - a.orden : a.fecha < b.fecha ? 1 : -1)).map(({ orden: _orden, ...m }) => m);
  return { total: dinero(c.total), gente: gente.length, personas, fondo: lineaDelFondo(c), fondoActos, pasos, mes: { nombre: mesLargo(mes), movimientos } };
}

const otroMes = (mes, d) => { const [a, m] = mes.split("-").map(Number), f = new Date(Date.UTC(a, m - 1 + d, 1)); return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, "0")}`; };

/**
 * «Resumen del mes» as ONE text the person copies and sends themselves: the month's expenses, each person's put and share
 * in them, the fund's holding, and today's payments to be even. finco sends it nowhere.
 */
export function resumenDelMes({ estado, hogar, mes, hoy, lista = [] }) {
  const n = nombres(estado, lista), c = cuentas(estado), del = { ...estado, gastos: estado.gastos.filter((g) => g.fecha.startsWith(mes)) }, m = cuentas(del);
  const gente = estado.personas.filter((p) => !esFondo(p) && (!p.retirada_en || m.puso.has(p.id) || m.toca.has(p.id)));
  const lineas = [`finco · ${hogar} · ${mesLargo(mes)}`, `Gastos: ${dinero(m.total)}`,
    ...gente.map((p) => `${p.nombre}: puso ${dinero(m.puso.get(p.id) ?? 0n)}, le tocan ${dinero(m.toca.get(p.id) ?? 0n)}`),
    ...lineaDelFondo(c).map((f) => `${f.nombre}: ${f.frase}`),
    ...(c.pasos.length ? ["Para quedar a mano hoy:", ...c.pasos.map((x) => paso(x, c, n))] : ["Hoy están a mano."])];
  return { mes, nombre: mesLargo(mes), texto: lineas.join("\n"), anterior: otroMes(mes, -1), siguiente: otroMes(mes, 1) <= hoy.slice(0, 7) ? otroMes(mes, 1) : null };
}

/** One history row in words, from the book as it stands now: what was done, never by whom (the list says that beside it). */
function frase(h, estado, n) {
  const g = estado.gastos.find((x) => x.id === h.objeto_id), p = estado.pagos.find((x) => x.id === h.objeto_id);
  const t = estado.plantillas.find((x) => x.id === h.objeto_id), persona = estado.personas.find((x) => x.id === h.objeto_id);
  const que = g?.concepto ?? "un gasto", pago = p ? `${n.de(p.de_id)} ${n.a(p.a_id)}` : "";
  const FRASES = {
    "gasto-anotar": () => (g ? `${g.concepto} ${dinero(g.centavos)}, pagó ${n.id(g.pagador_id)}` : "Anotó un gasto"),
    "gasto-dudar": () => `Puso en duda ${que}: no cuenta hasta aclararlo`, "gasto-aclarar": () => `Aclaró ${que}: cuenta otra vez`,
    "gasto-corregir": () => `Corrigió ${que}`, "gasto-retirar": () => `Retiró ${que}: ya no cuenta`,
    "pago-anotar": () => (p ? `Pago de ${dinero(p.centavos)} ${pago}: cuenta ya, por confirmar` : "Dijo un pago"),
    "pago-recibido": () => (p ? `${n.id(p.a_id)} recibió ${dinero(p.centavos)} ${n.de(p.de_id)}` : "Recibió un pago"),
    "pago-confirmar": () => (p ? `Confirmó el pago ${n.de(p.de_id)}, ${dinero(p.centavos)}` : "Confirmó un pago"),
    "pago-no-lo-ve": () => (p ? `No ve el pago ${n.de(p.de_id)}, ${dinero(p.centavos)}: dejó de contar` : "No ve un pago"),
    "pago-dudar": () => `Puso en duda el pago ${pago}`, "pago-aclarar": () => `Aclaró el pago ${pago}`,
    "pago-corregir": () => (p ? `Volvió a decir el pago ${pago}, ${dinero(p.centavos)}` : "Corrigió un pago"), "pago-retirar": () => `Retiró el pago ${pago}`,
    "plantilla-crear": () => `Creó «${t?.concepto ?? "una plantilla"}», que se repite cada ${CADA[t?.cadencia] ?? "tanto"}`,
    "plantilla-pausar": () => `Pausó «${t?.concepto ?? "una plantilla"}»`, "plantilla-reanudar": () => `Reanudó «${t?.concepto ?? "una plantilla"}»`,
    "plantilla-retirar": () => `Retiró «${t?.concepto ?? "una plantilla"}»`,
    "persona-anadir": () => `Agregó a ${persona?.nombre ?? "una persona"} al libro`, "persona-cambiar": () => `Cambió los datos de ${persona?.nombre ?? "una persona"}`,
    "persona-retirar": () => `Retiró a ${persona?.nombre ?? "una persona"} del libro`,
  };
  return (FRASES[h.acto] ?? (() => "Cambió el libro"))();
}

/** «Hechas» of this household: the book's history, newest first, with who did each, and the «Se ve bien» the journal keeps. */
export function hechasDelLibro({ estado, historial = [], diario = { ok: true, hechas: [] }, lista = [] }) {
  const n = nombres(estado, lista);
  const delLibro = historial.map((h) => ({ id: `historial|${h.id}`, titulo: frase(h, estado, n), quien: n.firma(h.autor), dia: hoyLocal(new Date(h.en)), en: h.en }));
  const vistos = (diario?.ok ? diario.hechas : []).filter((h) => h.tipo === "libro-visto" && h.id.split("|")[1] === estado.libroId)
    .map((h) => ({ id: h.id, titulo: h.titulo, quien: h.quien, dia: h.dia, en: h.en }));
  return [...delLibro, ...vistos].sort((a, b) => (a.en < b.en ? 1 : a.en > b.en ? -1 : 0)).slice(0, 50).map(({ en: _en, ...h }) => h);
}
