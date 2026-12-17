// Pruebas RETIRADAS — la lista cerrada de archivos de prueba que un cambio borró a propósito y que
// algún `green` viejo todavía cita (recibo 0484).
//
// Un recibo cita `node --test <ruta> => …` y la corrida del canary lo RE-EJECUTA. Cuando la prueba
// se borra con la función que probaba, ese comando sale con exit 1 y el canary diario queda en
// ALARMA sin que nada esté roto. Reescribir el `green` sería inventar evidencia que nadie corrió y
// metería el recibo en las notas de la próxima versión (recibo 0482), así que la ruta se anota acá:
// `self-audit` la aparta, cuenta el comando «retirada» —ni verde ni rojo— y corre las demás rutas.
//
// Una ruta que falta y NO está acá sigue siendo rojo: nadie decidió que esa prueba dejara de existir.
// Aquí ningún check de PR lo ataja (`self-audit --no-reexec` no re-ejecuta los `green`): sin la
// anotación, el canary diario sale en ALARMA.

export const PRUEBAS_RETIRADAS = Object.freeze([
  // Recibo 0488: se partió por banco en `pdf-estado-<banco>.test.mjs` (mismas 171 pruebas).
  "scripts/lib/pdf-estado.test.mjs",
  // Recibo 0437: se quitó «Comentar» de la app, la terminal y el envío a GitHub.
  "scripts/lib/app-local-comentarios.test.mjs",
  "scripts/lib/comentarios-envio.test.mjs",
  "scripts/lib/comentarios-integracion.test.mjs",
  "scripts/lib/comentarios.test.mjs",
  // Recibo 0322 (UX D-8, PR 2): se retiraron los modos de huecos del receptor; `icono-huecos`
  // pasó a `icono-base` con otras aserciones, así que no la sustituye.
  "scripts/lib/huecos-app.test.mjs",
  "scripts/lib/huecos-pantalla.test.mjs",
  "scripts/lib/icono-huecos.test.mjs",
  "scripts/lib/verificar-pantalla.test.mjs",
  // Recibo 0487: la regla «ningún banco importa a otro» pasó a fronteras.test.mjs (R7); el recibo 0486 la cita.
  "scripts/lib/pdf-estado-fronteras.test.mjs",
  // Recibos 0496 y 0502: el motor de carpeta de uso se retiró (FIC-80); sus pruebas salieron con él.
  "scripts/lib/carpeta-a-la-app.test.mjs",
  "scripts/lib/instalar-version.test.mjs",
  "scripts/lib/version-ofertas.test.mjs",
]);
