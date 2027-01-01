import { RUTAS } from "../contrato.mjs";
import { aparatos as acto } from "../../acciones/aparatos.mjs";
import { activoDeIdentidad } from "../../identidad-instalable.mjs";
import { atajoGasto } from "../../acciones/atajo-gasto.mjs";
import { personas } from "../../acciones/personas.mjs";
import { esLibroCompartido } from "./libro.mjs";
import { base, dibujar, hueco } from "./comun.mjs";

// «Aparatos» y la identidad de la app instalable. El despacho transporta: qué se ve, quién puede
// emparejar y qué dice la puerta lo contesta `acciones/aparatos.mjs`. La pantalla es SÓLO de la Mac y
// del capitán (`solo-mac` en `rutas-hogar.mjs`); el POST de emparejar contesta con la página y el
// código, nunca con una redirección a una URL que lo lleve.

const dirDeHogar = (ctx) => acto.dirDelHogar(ctx);
const ahoraDe = (ctx) => (ctx.aparatos?.ahora ?? (() => new Date()))();

async function pantalla(ctx, extra = {}) {
  const aparatos = { ...(await acto.ver({ dir: dirDeHogar(ctx), deps: acto.depsDeAparatos(ctx) })), ...(extra.emparejamiento ? { emparejamiento: extra.emparejamiento } : {}), ...(extra.confirmar ? { confirmar: extra.confirmar } : {}),
    // A shared book has no «Gasto» shortcut: what it notes goes to `/anotar/linea`, a finance route the book refuses (`rutas/libro.mjs`).
    ...(esLibroCompartido(ctx) ? { sinAtajo: true } : {}) };
  return dibujar(base("aparatos", { aparatos, acuse: extra.acuse ?? null, huecos: extra.huecos ?? [] }), extra.codigo ?? 200);
}

const negativa = (motivo, detalle = null) => ({ huecos: [hueco(`aparatos-${motivo}`, detalle)], codigo: motivo === "lista-ilegible" ? 500 : 409 });
const ACUSE_DE_ROL = Object.freeze({ escritura: "Listo: ya puede anotar gastos desde su teléfono.", lectura: "Listo: ahora sólo puede mirar." });
const acuseDePersona = (r, persona) => r.revocado ? "Persona guardada. Su cuenta cambió: sus aparatos anteriores ya no entran; empareja otra vez su teléfono."
  : persona !== "titular" && r.rol === "lectura" ? "Persona guardada. Empieza sólo mirando; abajo puedes dejar que anote gastos."
    : "Persona guardada. Ahora empareja su teléfono con el botón de abajo.";
const confirmarEncender = (tipo, persona) => ({ confirmar: { tipo, ...(persona ? { persona } : {}) } });
/** Un emparejamiento que halló la puerta apagada pide confirmar encenderla; cualquier otra negativa se dice. */
const respuestaDeEmparejar = (ctx, r, tipo, persona) => r.ok ? pantalla(ctx, { emparejamiento: r.emparejamiento })
  : r.motivo === "confirmar-encender" ? pantalla(ctx, confirmarEncender(tipo, persona)) : pantalla(ctx, negativa(r.motivo, r.programa));
const confirmo = (cuerpo) => cuerpo?.confirmar === "1";

/** The static assets: served from the dispatch's root, with no household data; the manifest says the household's kind. */
const activo = (ruta) => (_ins, { ctx }) => {
  const a = activoDeIdentidad(ruta, { inicio: RUTAS.tarjetas, tipoDeHogar: ctx.tipoDeHogar });
  return { codigo: a.codigo, tipo: a.tipo, cuerpo: a.cuerpo };
};

const JSON_UTF8 = "application/json; charset=utf-8";
const enJson = (codigo, valor) => ({ codigo, tipo: JSON_UTF8, cuerpo: JSON.stringify(valor) });
/**
 * El atajo teclea el código del QR. El receptor ya verificó canal, Host, identidad y que la persona escribe
 * (`ctx.atajo`); acá se gasta el código y sale la llave, que viaja UNA vez, en esta respuesta.
 */
function emparejarDesdeElAtajo(ctx, cuerpo) {
  if (!ctx.atajo) return enJson(403, { estado: "negado", motivo: "solo-por-el-atajo" });
  const r = atajoGasto.canjear({ atajo: ctx.atajo, codigo: cuerpo?.codigo });
  return r.ok ? enJson(200, { estado: "emparejado", llave: r.llave, ruta: RUTAS.anotarLinea, vence: r.vence }) : enJson(403, { estado: "negado", motivo: r.motivo });
}

export const RUTEO_APARATOS = Object.freeze({
  [`GET ${RUTAS.aparatos}`]: (_ins, { ctx }) => pantalla(ctx),
  [`POST ${RUTAS.aparatosEncender}`]: async (_ins, { ctx, cuerpo }) => {
    if (!confirmo(cuerpo)) return pantalla(ctx, confirmarEncender("encender"));
    const r = await acto.encender({ raiz: ctx.raiz, dir: dirDeHogar(ctx), deps: acto.depsDeAparatos(ctx) });
    return r.ok ? pantalla(ctx, { acuse: "La puerta está encendida: los teléfonos del hogar ya pueden entrar." }) : pantalla(ctx, negativa(r.motivo, r.programa));
  },
  [`POST ${RUTAS.aparatosPersona}`]: (_ins, { ctx, cuerpo }) => {
    const r = personas.agregar({ dir: dirDeHogar(ctx), persona: cuerpo.persona, nombre: cuerpo.nombre, login: cuerpo.login });
    return r.ok ? pantalla(ctx, { acuse: acuseDePersona(r, r.persona) }) : pantalla(ctx, negativa(r.motivo));
  },
  [`POST ${RUTAS.aparatosRol}`]: (_ins, { ctx, cuerpo }) => {
    const r = personas.cambiarRol({ dir: dirDeHogar(ctx), persona: cuerpo.persona, rol: cuerpo.rol });
    return r.ok ? pantalla(ctx, { acuse: ACUSE_DE_ROL[r.rol] }) : pantalla(ctx, negativa(r.motivo));
  },
  [`POST ${RUTAS.aparatosEmparejar}`]: async (_ins, { ctx, cuerpo }) =>
    respuestaDeEmparejar(ctx, await acto.emparejar({ dir: dirDeHogar(ctx), raiz: ctx.raiz, persona: cuerpo.persona, confirmar: confirmo(cuerpo), deps: acto.depsDeAparatos(ctx) }), "navegador", cuerpo.persona),
  [`POST ${RUTAS.aparatosEmparejarAtajo}`]: async (_ins, { ctx, cuerpo }) =>
    respuestaDeEmparejar(ctx, await acto.emparejarAtajo({ dir: dirDeHogar(ctx), raiz: ctx.raiz, persona: cuerpo.persona, confirmar: confirmo(cuerpo), deps: acto.depsDeAparatos(ctx) }), "atajo", cuerpo.persona),
  [`POST ${RUTAS.atajoEmparejar}`]: (_ins, { ctx, cuerpo }) => emparejarDesdeElAtajo(ctx, cuerpo),
  [`POST ${RUTAS.aparatosRevocar}`]: async (_ins, { ctx, cuerpo }) => {
    const r = acto.revocar({ dir: dirDeHogar(ctx), persona: cuerpo.persona, id: cuerpo.id, tipo: cuerpo.tipo === "atajo" ? "atajo" : "navegador", ahora: ahoraDe(ctx) });
    return r.ok ? pantalla(ctx, { acuse: "Aparato revocado: ya no puede entrar." }) : pantalla(ctx, negativa(r.motivo));
  },
  [`GET ${RUTAS.manifiesto}`]: activo(RUTAS.manifiesto),
  [`GET ${RUTAS.icono32}`]: activo(RUTAS.icono32),
  [`GET ${RUTAS.icono180}`]: activo(RUTAS.icono180),
  [`GET ${RUTAS.icono192}`]: activo(RUTAS.icono192),
  [`GET ${RUTAS.icono512}`]: activo(RUTAS.icono512),
});
