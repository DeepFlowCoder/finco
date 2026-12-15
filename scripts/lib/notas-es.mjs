// Las notas de versión se publican en inglés (releases/vX.Y.md, lo que lee GitHub); lo que se ve en la
// pantalla de finco va en español. Aquí, por versión, las viñetas de «Novedades» en español. Una versión
// sin entrada, o cuyas viñetas ya no son tantas como las del original, se muestra tal cual: jamás se
// mezcla una traducción con notas que dicen otra cosa.
export const NOTAS_ES = Object.freeze({
  "v1.5": {
    nuevos: ["El instalador ya incluye las licencias de las bibliotecas que lleva (poppler, tesseract, Node), así que el .dmg queda completo."],
    arreglos: ["Si falla la versión para Intel, el .dmg para Apple Silicon se publica igual y las notas dicen que no hay .dmg para Intel."],
  },
  "v1.6": {
    nuevos: [
      "Las cifras y las fechas usan la letra de lectura con dígitos alineados. Las pestañas subrayadas marcan la vista actual y el dato que falta conserva su signo junto a la explicación.",
      "El Tablero separa la cifra diaria de su tope. Tu gasto compara cada categoría con su promedio y Tu registro muestra el siguiente paso de cada cuenta.",
    ],
    arreglos: [
      "Una junta completa iniciada desde la semana ahora respeta el tope de sobres que muestra su botón.",
      "La puerta del teléfono ahora se enciende desde la carpeta donde instala la app del Mac, y sigue rechazando código que no sea la versión instalada.",
      "Desde la app del Mac instalada con el disco, «Aparatos» ahora encuentra Tailscale y enciende la puerta del teléfono.",
    ],
  },
});

/** `v` con sus viñetas en español, o `v` sin tocar si no hay traducción que calce con el original. */
export function enEspanol(v) {
  const t = NOTAS_ES[v.version];
  return t && t.nuevos.length === v.nuevos.length && t.arreglos.length === v.arreglos.length ? { ...v, nuevos: t.nuevos, arreglos: t.arreglos } : v;
}
