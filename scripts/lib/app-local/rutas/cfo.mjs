import { RUTAS } from "../contrato.mjs";
import { base, dibujar, HTML, rechazo } from "./comun.mjs";
import { chatState, setChatModel, submitChat } from "../../acciones/cfo.mjs";

const backTo = (location = RUTAS.cfo) => ({ codigo: 303, tipo: HTML, cuerpo: "", cabeceras: { location } });
const backToChat = () => backTo();
const view = (ctx, hoy, preview = false, warning = null, code = 200) =>
  dibujar(base("cfo", { chat: chatState(ctx, hoy, preview, warning) }), code);

const withVisit = handler => (inputs, request) => request.ctx.cfoVisit ? handler(inputs, request)
  : rechazo("La visita terminó. Vuelve a abrir finco en la Mac.", [], 403);

// The phone asks one typed question from the message box and nothing else: the meeting buttons and the suggestion chips are
// the Mac tab's, so the door forgets those fields instead of letting a forged form run up to 8 envelopes of a meeting.
const PHONE_FIELDS = Object.freeze(["pregunta", "hilo", "revision", "nuevo"]);

function ask(_inputs, { ctx, hoy, cuerpo }) {
  const phone = ctx.via === "hogar";
  const body = phone ? Object.fromEntries(PHONE_FIELDS.filter(k => k in cuerpo).map(k => [k, cuerpo[k]])) : cuerpo;
  return { ...backTo(phone ? RUTAS.tarjetas : RUTAS.cfo), ...submitChat(ctx, hoy, body) };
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
