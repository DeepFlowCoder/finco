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
  "v1.7": {
    nuevos: [
      "La app del Mac instalada con el disco muestra su número de versión en el encabezado, en Novedades y en «Código en uso», y Novedades muestra las notas de la versión en español.",
      "La ventana del Mac muestra la versión instalada arriba a la izquierda, junto a finco, con un control «Actualizar a vX» (o «Buscar versión nueva») compacto, y el menú de la app tiene «Buscar versión nueva…» bajo «Acerca de finco».",
      "Puedes exportar tus datos a un .zip desde Tu registro e importar una carpeta o un .zip, con revisiones antes de escribir nada.",
      "En Tu registro de la ventana del Mac aparece «Lo que corre solo»: avisos, CFO y la junta semanal, cada uno encendido, apagado o desconocido, y lo enciendes o apagas tras una confirmación que dice qué hace y con qué frecuencia corre.",
    ],
    arreglos: [],
  },
  "v1.8": {
    nuevos: ["Los asuntos abiertos aparecen como tarjetas «Por decidir» arriba del Tablero, hasta tres, y el bloque desaparece cuando no hay nada abierto."],
    arreglos: [
      "Importar un respaldo en una instalación nueva pide un solo «sí», en lugar de avisar que la app ya tiene tus datos.",
      "«Tu registro» dice que aún no tienes cuentas, tarjetas ni préstamos cuando de verdad no hay ninguno, aunque el hogar ya tenga otros datos.",
    ],
  },
});

/** `v` con sus viñetas en español, o `v` sin tocar si no hay traducción que calce con el original. */
export function enEspanol(v) {
  const t = NOTAS_ES[v.version];
  return t && t.nuevos.length === v.nuevos.length && t.arreglos.length === v.arreglos.length ? { ...v, nuevos: t.nuevos, arreglos: t.arreglos } : v;
}
