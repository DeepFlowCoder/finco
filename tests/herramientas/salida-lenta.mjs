// salida-lenta — PRELOAD de prueba (`node --import tests/herramientas/salida-lenta.mjs …`): el
// stdout del proceso no entrega NADA hasta que el proceso se queda sin trabajo. Es el lector más
// lento posible, y vuelve determinista lo que en CI depende de la carga: con stdout en un pipe o
// socket la escritura es asíncrona, y lo que sigue en cola cuando el código llama
// `process.exit()` se pierde (la cola se suelta en `beforeExit`, que `process.exit()` no emite).
// Un CLI que termina solo (`process.exitCode`) entrega su salida entera también acá.
process.stdout.cork();
process.once("beforeExit", () => process.stdout.uncork());
