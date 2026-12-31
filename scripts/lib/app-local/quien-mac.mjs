// app-local/quien-mac — «¿QUIÉN ERES?» EN LA MAC (SPEC-app-local§quien-mac, recibo 0396). PURO.
//
// La Mac es de confianza: no hay contraseña. Abrir la app (`sh ops/app.sh abrir`) deja la cookie de
// un solo uso de siempre (portero.mjs); ESTE juez agrega a esa sesión UNA elección de persona, tomada
// de la lista de P1 (`personas-hogar.mjs`, la que el capitán administra con `ops/hogar.sh`), jamás de
// un catálogo nuevo. La elección vive en la RAM del receptor junto a la cookie y muere con ella.
//
//   · Sin la pareja en la lista vigente no hay nada que elegir: la app se comporta como siempre
//     (`titular:mac`, sin cara). Una lista ILEGIBLE no deja elegir a la pareja, pero sigue preguntando.
//   · Con ella, toda petición sin persona elegida va a `/quien` (GET ⇒ 303, POST ⇒ 403): nada se
//     dibuja ni se escribe antes de saber quién mira.
//   · El capitán en la Mac conserva TODO, también lo `solo-mac` (es su Mac). La pareja recibe su rol
//     de P1 con la MISMA matriz de --hogar (`permiteClase` sobre `claseDeRuta`): lectura, y lo
//     cotidiano sólo con `escritura`. Lo `solo-capitan` (quitar, propuestas del asesor, apagar) y lo
//     `solo-mac` (estados, OCR, corregir, recorte; H8) quedan fuera: 403 antes del acto.
//   · La lista se RELEE en cada petición (H7): degradar o retirar a la pareja manda aunque su sesión
//     siga viva; retirada, su sesión vuelve a `/quien`.
//
// La persona elegida llega al acto como `ctx.quien = "<persona>:mac"` (A1): `FC_QUIEN` de los hijos,
// el candado y el historial la toman de ahí. El formulario de `/quien` elige la SESIÓN; ningún
// formulario de un acto nombra a quien escribe.

import { validarPersonas, permiteClase, ID_ADMINISTRADOR } from "../personas-hogar.mjs";
import { claseDeRuta } from "../rutas-hogar.mjs";
import { RUTA_DE_ENTRADA, RUTAS_DE_ENTRADA, RUTAS, PASO_CONFIRMAR_UN_DATO } from "./contrato.mjs";
import { nombreDePersona } from "../nombre-de-persona.mjs";

// The installer's open check (version-ensayo-previo.mjs) posts persona=titular to this route from the INSTALLED version
// against a newer server: renaming the route or its fields makes every older version refuse to install the new one.
export const RUTA_QUIEN = "/quien";
export const DISPOSITIVO_MAC = "mac";

/** Los motivos de este juez, en palabras. Vocabulario CERRADO. */
export const MOTIVOS_DE_QUIEN = Object.freeze({
  "sin-persona": "primero di quién eres: abre «¿Quién eres?» en la Mac",
  "persona-desconocida": "esa persona no está en la lista del hogar",
  "rol-sin-permiso": "eso lo hace el capitán",
  "ruta-sin-clase": "esta pantalla no tiene permiso declarado para la pareja",
  "lista-ilegible": "la lista de personas del hogar no se pudo leer: por ahora sólo entra el capitán",
});

/**
 * Las personas que se pueden elegir en la Mac, o `null` si no hay elección (la app de siempre).
 * `personas` es la lista vigente de P1 ya leída (`[]` si no existe); `null` = no se pudo leer
 * (fail-closed: se pregunta igual, y sólo aparece el capitán).
 * El capitán siempre está: si la lista sólo trae a la pareja, se le nombra como en el historial.
 */
export function eleccionesDeLaMac(personas) {
  // Ilegible ≠ ausente: si la pareja ya había elegido, actuar como el capitán la atribuiría mal.
  // Se sigue preguntando, y sólo el capitán se puede elegir.
  if (personas === null || !Array.isArray(personas) || validarPersonas(personas).length) return [{ persona: "titular", nombre: nombreDePersona("titular", []), rol: "capitan" }];
  const otras = personas.filter((p) => p.persona !== ID_ADMINISTRADOR);
  if (!otras.length) return null;
  const capitan = personas.find((p) => p.persona === ID_ADMINISTRADOR) ?? { persona: ID_ADMINISTRADOR, nombre: nombreDePersona(ID_ADMINISTRADOR, personas), rol: "capitan" };
  return [capitan, ...otras].map(({ persona, nombre, rol }) => ({ persona, nombre, rol }));
}

/**
 * El destino tras elegir: sólo una ruta de entrada (la misma lista de `/entrar`), si no el tablero.
 * El navegador no manda el ancla en el GET, así que un GET sin persona a `/registro` es el único rastro del paso
 * «Confirmar un dato»: su destino recupera el ancla.
 */
export const destinoTrasElegir = (ruta) => (ruta === RUTAS.registro ? PASO_CONFIRMAR_UN_DATO : RUTAS_DE_ENTRADA.includes(ruta) ? ruta : RUTA_DE_ENTRADA);

/** ¿Lo dejaría pasar el servidor a esta persona? `{ok, clase}`; el capitán en la Mac: todo. */
export function permisoEnLaMac(persona, metodo, ruta, cuerpo) {
  if (persona.rol === "capitan") return { ok: true, clase: claseDeRuta(metodo, ruta, cuerpo) };
  const clase = claseDeRuta(metodo, ruta, cuerpo);
  // «Ocultar montos» is how the shared window looks, not a permission: whoever sits at the Mac hides or shows the amounts
  // (FC-Entry 106). Its class stays `solo-mac`, so the household door still refuses it to every phone.
  if (metodo === "POST" && ruta === RUTAS.montos) return { ok: true, clase };
  return { ok: clase !== null && permiteClase(persona.rol, clase), clase };
}

/**
 * EL JUEZ de cada petición que ya pasó el portero. Entra lo pedido, la persona que la sesión eligió
 * (`elegida`, id o `null`) y `eleccionesDeLaMac(...)`. Sale una de:
 *   · `{accion:"despachar", persona}` — `persona` es `null` sin elección (la app de siempre);
 *   · `{accion:"preguntar", destino}` — GET `/quien`: dibujar «¿Quién eres?»;
 *   · `{accion:"elegir", persona, location}` — POST `/quien` válido: la sesión recuerda a la persona;
 *   · `{accion:"redirigir", location}` — un GET sin persona elegida;
 *   · `{accion:"negar", codigo, motivo}` — 403, antes de leer el libro o correr el acto.
 */
export function juzgarQuienMac({ metodo, ruta, consulta = {}, cuerpo = {}, elegida = null } = {}, elecciones) {
  if (elecciones === null) {
    // Sin pareja que elegir, `/quien` no existe: se lo dice el despacho de siempre (404).
    return { accion: "despachar", persona: null };
  }
  if (ruta === RUTA_QUIEN) {
    if (metodo === "GET") return { accion: "preguntar", destino: destinoTrasElegir(consulta.ruta), aviso: elecciones.length === 1 ? "lista-ilegible" : null };
    if (metodo !== "POST") return { accion: "negar", codigo: 405, motivo: "persona-desconocida" };
    const persona = elecciones.find((p) => p.persona === cuerpo.persona);
    if (!persona) return { accion: "negar", codigo: 403, motivo: "persona-desconocida" };
    return { accion: "elegir", persona, location: destinoTrasElegir(cuerpo.ruta) };
  }
  const persona = elecciones.find((p) => p.persona === elegida);
  if (!persona) {
    return metodo === "GET"
      ? { accion: "redirigir", location: `${RUTA_QUIEN}?ruta=${encodeURIComponent(destinoTrasElegir(ruta))}` }
      : { accion: "negar", codigo: 403, motivo: "sin-persona" };
  }
  const permiso = permisoEnLaMac(persona, metodo, ruta, cuerpo);
  if (!permiso.ok) return { accion: "negar", codigo: 403, motivo: permiso.clase === null ? "ruta-sin-clase" : "rol-sin-permiso" };
  return { accion: "despachar", persona };
}

/** Whether who looks administers the household: the captain, or nobody having chosen (the Mac as it always was). A partner never does. */
export const administraEnLaMac = (quien) => (quien ?? `${ID_ADMINISTRADOR}:${DISPOSITIVO_MAC}`).split(":")[0] === ID_ADMINISTRADOR;

/** La identidad que el receptor pone en `ctx.quien` (y de ahí `FC_QUIEN`). */
export const quienDeLaMac = (persona) => `${persona.persona}:${DISPOSITIVO_MAC}`;
