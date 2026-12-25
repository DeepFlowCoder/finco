import { RUTAS } from "../contrato.mjs";
import { base, dibujar, HTML, rechazo } from "./comun.mjs";
import { chatState, setChatModel, submitChat } from "../../acciones/cfo.mjs";

const backToChat = () => ({ codigo: 303, tipo: HTML, cuerpo: "", cabeceras: { location: RUTAS.cfo } });
const view = (ctx, hoy, preview = false, warning = null, code = 200) =>
  dibujar(base("cfo", { chat: chatState(ctx, hoy, preview, warning) }), code);

const withVisit = handler => (inputs, request) => request.ctx.cfoVisit ? handler(inputs, request)
  : rechazo("La visita terminó. Vuelve a abrir finco en la Mac.", [], 403);

function ask(_inputs, { ctx, hoy, cuerpo }) {
  return { ...backToChat(), ...submitChat(ctx, hoy, cuerpo) };
}

function chooseModel(_inputs, { ctx, hoy, cuerpo }) {
  const error = setChatModel(ctx, cuerpo.model);
  return error ? view(ctx, hoy, false, error, error === "invalid-cfo-model" ? 400 : 500) : backToChat();
}

export const CFO_ROUTES = Object.freeze({
  [`GET ${RUTAS.cfo}`]: withVisit((_inputs, { ctx, hoy, consulta }) => view(ctx, hoy, consulta.junta === "1")),
  [`POST ${RUTAS.semanaPreguntar}`]: withVisit(ask),
  [`POST ${RUTAS.cfoModel}`]: withVisit(chooseModel),
});
