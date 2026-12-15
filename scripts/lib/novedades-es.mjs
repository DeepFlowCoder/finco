// «Novedades» en español (d:d-9jdd8h «Pantalla en español»). Las notas de `releases/` van en inglés
// porque son documentación; lo que la persona lee en pantalla va en español. La clave es la viñeta tal como
// la deja `notasParaPersonas` (sin el enlace al recibo); una viñeta sin traducción se muestra como está,
// y `novedades-es.test.mjs` hace rojo el PR que corta una versión sin traducir sus viñetas.
const VINETAS = new Map([
  ["The installer now ships the licenses of the libraries it carries (poppler, tesseract, Node), so the .dmg is complete.",
    "El instalador ahora incluye las licencias de las librerías que trae (poppler, tesseract, Node), así que el .dmg queda completo."],
  ["When the Intel build fails, the Apple Silicon .dmg is still published, and the release notes say there is no Intel .dmg.",
    "Si falla la versión para Intel, el .dmg para Apple Silicon se publica igual y las notas dicen que no hay .dmg para Intel."],
  ["Amounts and dates use the reading font with aligned digits. Underlined tabs mark the current view, and missing data keeps its sign next to the explanation.",
    "Las cifras y las fechas usan la letra del texto, con los dígitos alineados. Las pestañas subrayadas marcan la vista actual y el dato que falta conserva su signo junto a la explicación."],
  ["The dashboard separates the daily figure from its limit. Spending compares categories with their averages, and the register shows the next step for each account.",
    "El Tablero separa la cifra del día de su tope. Tu gasto compara cada categoría con su promedio y Tu registro muestra el siguiente paso de cada cuenta."],
  ["A full meeting started from the weekly page now respects the envelope limit shown on its button.",
    "Una junta completa iniciada desde la página de la semana ahora respeta el tope de sobres que muestra su botón."],
  ["The phone door now turns on from the folder the Mac app installs into, and it still refuses code that is not the installed version.",
    "La puerta del teléfono ahora se enciende desde la carpeta donde instala la app de la Mac, y sigue rechazando un código que no sea la versión instalada."],
  ["From the Mac app installed with the disk image, «Aparatos» now finds Tailscale and turns the phone door on.",
    "Desde la app de la Mac instalada con la imagen de disco, «Aparatos» ahora encuentra Tailscale y enciende la puerta del teléfono."],
]);

export const vinetasTraducidas = () => [...VINETAS.keys()];

/** La viñeta en español, o la misma si no hay traducción (notas heredadas ya en español, o una versión sin traducir). */
export const enEspanol = (vineta) => VINETAS.get(vineta) ?? vineta;
