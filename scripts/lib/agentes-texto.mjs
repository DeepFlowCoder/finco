// What each launchd agent is called and does, and when it runs, in the words the screen of Tu registro and the terminal command
// (`scripts/agentes.mjs`) both say. PURE: no reading of the Mac.
export const NAMES = Object.freeze({ avisos: "Avisos", cfo: "CFO", junta: "Junta del CFO" });
export const WITH_ARTICLE = Object.freeze({ avisos: "los avisos", cfo: "el CFO", junta: "la junta del CFO" });
export const WHAT_IT_DOES = Object.freeze({
  avisos: "Te manda una notificación de la Mac cuando vence pronto una tarjeta, un préstamo o una prima de seguro, y cuando tu CFO tiene asuntos nuevos.",
  cfo: "Carga los estados de cuenta que cuadran exacto y vuelve regla una categoría que confirmaste cinco veces. Cada cosa que hace se deshace desde Tu semana.",
  junta: "Pide a Claude la junta de la semana, con consultas de totales de tu hogar, y la deja lista en Tu semana.",
});
const WEEKDAYS = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];

/** «todos los días a las 9:00» / «los lunes a las 8:00», from the template's own schedule. */
export const when = ({ diaDeSemana, hora, minuto, horarioVerificado }) => !horarioVerificado ? "con un horario que no pude comprobar" : `${diaDeSemana === null ? "todos los días" : `los ${WEEKDAYS[diaDeSemana]}`} a las ${hora}:${String(minuto).padStart(2, "0")}`;


/**
 * What turning off a loaded agent says about its schedule. launchd's own schedule is not read, so it is the saved plist's, and
 * the sentence says so; it never claims the job «runs» that way.
 */
export const savedScheduleSentence = (id, info) => {
  const how = info.horarioVerificado
    ? `Según su archivo guardado, ${WITH_ARTICLE[id]} corre solo ${when(info)}; no comprobé que launchd lo corra así.`
    : `No pude comprobar cada cuánto corre ${WITH_ARTICLE[id]}.`;
  // Unloading is certain; that nothing else starts it at the next login is only said when the file launchd loaded it from was seen.
  return `${how} ${info.persistenciaComprobada
    ? "Al apagarlo deja de correr solo."
    : "Al apagarlo lo descargo de launchd y quito su archivo guardado si existe; no puedo comprobar desde qué archivo lo cargó launchd, así que no prometo que no vuelva a encenderse al iniciar sesión."}`;
};

/** The answer to a turn-off that unloaded the job but found no file at the path it was checking: only what was observed. */
export const unloadedOnlySentence = (id, file) => `Descargué ${WITH_ARTICLE[id]} de launchd, pero no encontré su archivo en ${file}. Si hay otro archivo suyo guardado en otra carpeta, podría volver a encenderse al iniciar sesión: mira la lista.`;

/** The answer to a turn-off that unloaded the job and removed one saved file, without proof that no other file starts it. */
export const removedUnprovenSentence = (id, file) => `Descargué ${WITH_ARTICLE[id]} de launchd y quité ${file}. No comprobé desde qué archivo lo cargó launchd ni busqué otros: si hay otro archivo suyo, podría volver a encenderse al iniciar sesión.`;
