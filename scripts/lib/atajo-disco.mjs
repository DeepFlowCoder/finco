// atajo-disco — las LLAVES del atajo «Gasto» del iPhone (FIC-65). IMPURO; jamás abre el libro.
//
// Una llave es una sesión de `sesiones-telefono.mjs` con OTRO archivo: `<persona>/atajo-llaves.json`,
// no `sesiones.json`. Así el juez de sesión de los navegadores no se toca y, por construcción, una cookie
// no vale como llave ni una llave como cookie: cada credencial sólo existe en el archivo de su juez.
// Lo que la llave hereda del juez sin reescribirlo: sólo se guarda el hash, va atada a la IP y al nodo
// (`whois`) que la recibió, caduca a los 90 días o a los 30 sin uso, y se revoca marcándola.
//
// Su ventana de emparejamiento (`atajo-ventana`) también es APARTE de la de `/entrar`: el código que
// abre un navegador no acuña una llave, ni al revés. La abre la Mac (`acciones/aparatos.mjs`) o, atada al nodo de la sesión, finco en el iPhone (`acciones/atajo-gasto.mjs`).
//
// `atajo-recibidos.json` guarda lo que ya se contestó por id de línea: es lo que vuelve idempotente el
// reenvío del atajo. Vive bajo el mismo candado que la llave para que dos envíos no lo pisen.
import { join } from "node:path";
import { archivoSeguro } from "./version-restaurar.mjs";
import { esIdPersona } from "./personas-hogar.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { leerPersonas, personasConCarpeta, preparar, revocarHogar } from "./hogar-disco.mjs";
import { leerBytesPrivados, escribirPrivado, leerSesiones, actualizarSesiones, leerVentana, escribirVentana, borrarVentana } from "./sesiones-disco.mjs";
import { abrirVentana, enrolar, juzgarSesion, revocar, listarSesiones } from "./sesiones-telefono.mjs";

const error = (motivo) => Object.assign(new Error(motivo), { motivo });
const ARCHIVOS = Object.freeze({ llaves: "atajo-llaves.json", ventana: "atajo-ventana", recibidos: "atajo-recibidos.json" });
/** Cuántos ids contestados se recuerdan; los más viejos caen. El atajo vacía lo suyo al recibir respuesta, así que sobra. */
export const MAX_RECIBIDOS = 1000;

export function rutasDeAtajo(dir, persona) {
  if (!esIdPersona(persona)) throw error("persona-desconocida");
  for (const f of Object.values(ARCHIVOS)) archivoSeguro(dir, `${persona}/${f}`);
  return Object.fromEntries(Object.entries(ARCHIVOS).map(([k, f]) => [k, join(dir, persona, f)]));
}

function conAtajo(dir, persona, f) {
  preparar(dir);
  const rutas = rutasDeAtajo(dir, persona);
  preparar(join(dir, persona));
  const c = tomarCandados(Object.values(rutas), { quien: "titular", dispositivo: "mac", via: "hogar", acto: "atajo" });
  try { return f(rutas); } finally { c.liberar(); }
}

/**
 * Abre la ventana: la Mac, o finco en el iPhone ya emparejado (con `nodo_id`, el de esa sesión, para que sólo ese iPhone la
 * canjee). Una persona en lectura no puede emparejar el atajo: es un acto que escribe.
 */
export function abrirEmparejamientoAtajo(dir, persona, codigo, ahora = new Date(), nodo_id = null) {
  const p = leerPersonas(dir).find((x) => x.persona === persona);
  if (!p) throw error("persona-desconocida");
  if (p.rol === "lectura") throw error("persona-en-lectura");
  return conAtajo(dir, persona, ({ llaves, ventana }) => {
    leerSesiones(llaves);
    const v = abrirVentana({ codigo, ahora, nodo_id });
    escribirVentana(ventana, v);
    if (leerVentana(ventana)?.hash_codigo !== v.hash_codigo) throw error("ventana-no-verificada");
    return v;
  });
}

/** El atajo teclea el código del QR. La llave en claro sale UNA vez, aquí; en disco queda su hash. */
export function emparejarAtajo({ dir, persona, codigo, ip, quienEs, ahora }) {
  return conAtajo(dir, persona, ({ llaves, ventana }) => {
    const v = leerVentana(ventana);
    const r = enrolar({ ventana: v, tecleado: codigo, ip, quienEs, sesiones: leerSesiones(llaves).sesiones, ahora });
    if (r.ventana === null) borrarVentana(ventana);
    else if (r.ventana !== v) escribirVentana(ventana, r.ventana);
    if (!r.ok) return { ok: false, motivo: r.motivo };
    actualizarSesiones(llaves, (actuales) => ({ sesiones: [...actuales, r.sesion], cambio: true }));
    return { ok: true, llave: r.token, id: r.sesion.id, vence: r.sesion.vence };
  });
}

function almacenDe(ruta) {
  return {
    leer() {
      const b = leerBytesPrivados(ruta);
      if (b === null) return { formato: 1, ids: {} };
      let v;
      try { v = JSON.parse(b.toString("utf8")); } catch { throw error("recibidos-ilegibles"); }
      if (v?.formato !== 1 || !v.ids || typeof v.ids !== "object" || Array.isArray(v.ids)) throw error("recibidos-ilegibles");
      return v;
    },
    escribir(v) {
      const ids = Object.entries(v.ids).sort(([, a], [, b]) => String(a.en).localeCompare(String(b.en))).slice(-MAX_RECIBIDOS);
      escribirPrivado(ruta, `${JSON.stringify({ formato: 1, ids: Object.fromEntries(ids) })}\n`);
    },
  };
}

/**
 * Juzga la llave y, sólo si vale, corre `atender({ id, almacen })` DENTRO del candado: una revocación desde
 * la Mac espera a que termine el envío, y un envío no empieza sobre una llave ya revocada. `whois` se
 * reconfirma en cada petición, como en el 8094 de los navegadores (esta superficie escribe).
 * `quienEs` ya compara el login del nodo con el de la persona. Sin llave válida, `atender` no corre.
 */
export function conLlave({ dir, persona, llave, ip, quienEs, ahora }, atender) {
  return conAtajo(dir, persona, ({ llaves, recibidos }) => {
    const r = actualizarSesiones(llaves, (actuales) => {
      const j = juzgarSesion({ sesiones: actuales.map((s) => ({ ...s, whois_en: null })), token: llave, ip, quienEs, ahora });
      return { ...j, sesiones: j.cambio ? j.sesiones.map((s) => (s.whois_en === null
        ? { ...s, whois_en: actuales.find((a) => a.id === s.id).whois_en } : s)) : actuales };
    });
    if (!r.ok) return { ok: false, motivo: r.motivo };
    return { ok: true, id: r.sesion.id, resultado: atender({ id: r.sesion.id, almacen: almacenDe(recibidos) }) };
  });
}

/** Las llaves de todas las personas, con la forma de las sesiones de «Aparatos». */
export function llavesDeHogar(dir, ahora = new Date()) {
  return personasConCarpeta(dir).flatMap((persona) => listarSesiones(leerSesiones(rutasDeAtajo(dir, persona).llaves).sesiones, ahora)
    .map((s) => ({ ...s, persona })));
}

export function revocarLlave(dir, persona, cual, ahora = new Date()) {
  return conAtajo(dir, persona, ({ llaves, ventana }) => {
    if (cual === "todo") borrarVentana(ventana);
    const r = actualizarSesiones(llaves, (actuales) => {
      const x = revocar({ sesiones: actuales, cual, motivo: "revocar", ahora });
      return { ...x, cambio: x.revocadas > 0 };
    });
    if (leerSesiones(llaves).sesiones.some((s) => (cual === "todo" || s.id === cual) && !s.revocada_en)) throw error("revocacion-no-verificada");
    return r.revocadas;
  });
}

/** Retirar o cambiar a una persona cierra TODO lo suyo: sesiones de navegador y llaves del atajo. */
export function revocarTodoHogar(dir, persona, ahora = new Date()) {
  return revocarHogar(dir, persona, "todo", ahora) + revocarLlave(dir, persona, "todo", ahora);
}
