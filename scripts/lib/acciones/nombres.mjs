// acciones/nombres — LEE los nombres que las personas escribieron al registrarse, para las rutas (FIC-149). Sólo lectura.
//
// Las rutas no abren disco ni libro por su cuenta (§VISTA-3): piden la lista a esta acción y se la pasan a la vista.
// La lista sale de la puerta del teléfono y, si falta alguien, de su alta en el libro de la página (`rutas.db`).
// El Historial (A2) abre el libro sólo para leer estos nombres, en sólo lectura y con el neutro si falla (FC-Entry 075).

import { nombreDePersona } from "../nombre-de-persona.mjs";
import { personasDelHogar } from "../nombre-de-persona-disco.mjs";

export const nombres = Object.freeze({
  de: nombreDePersona,
  conLibro: (rutas) => personasDelHogar(undefined, rutas?.db),
});
