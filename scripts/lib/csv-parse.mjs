// csv-parse — parser RFC-4180 REAL, por STREAM (no por línea) (SPEC-finanzas§ingesta / adaptadores).
//
// La corrida real destapó que un split `/\r?\n/` ANTES de parsear corrompe el 93% de las filas:
// los campos citados traen comas Y newlines embebidos (direcciones de comercio, descripciones).
// Un splitter por-línea no lo arregla. Este parser consume el texto COMPLETO con una máquina de
// estados dentro/fuera de comillas: `""` = comilla escapada; coma y `\r\n` DENTRO de comillas son
// DATO, no separadores. Función pura → node-testable, sin red.
//
// Devuelve `string[][]` (registros × campos). No interpreta headers ni tipos — eso es del
// adaptador. LEAK-SAFE por construcción: no imprime nada; solo transforma texto → estructura.

/**
 * Parsea texto CSV (RFC-4180) a registros. Respeta comillas, `""` escapado, y comas/newlines
 * embebidos en campos citados. Un `\r`, `\n` o `\r\n` FUERA de comillas termina el registro.
 * @param {string} text
 * @returns {string[][]}  registros; cada registro es un array de campos (strings, sin trim)
 */
export function parseCsv(text) {
  const registros = [];
  let campo = "";
  let registro = [];
  let enComillas = false;
  let campoAbierto = false; // ¿empezamos un campo (incl. `""` vacío) en este registro?
  const s = String(text);
  const n = s.length;
  let i = 0;

  const finRegistro = () => {
    registro.push(campo);
    registros.push(registro);
    registro = [];
    campo = "";
    campoAbierto = false;
  };

  while (i < n) {
    const c = s[i];
    if (enComillas) {
      if (c === '"') {
        if (s[i + 1] === '"') { campo += '"'; i += 2; continue; } // "" → comilla literal
        enComillas = false; i++; continue; // cierre de comillas
      }
      campo += c; i++; continue; // coma/\r/\n dentro de comillas = DATO
    }
    if (c === '"') { enComillas = true; campoAbierto = true; i++; continue; }
    if (c === ",") { registro.push(campo); campo = ""; campoAbierto = false; i++; continue; }
    if (c === "\r") { finRegistro(); if (s[i + 1] === "\n") i += 2; else i++; continue; }
    if (c === "\n") { finRegistro(); i++; continue; }
    campo += c; campoAbierto = true; i++;
  }
  // Último campo/registro si el archivo no termina en newline.
  if (campo !== "" || registro.length > 0 || campoAbierto) finRegistro();
  return registros;
}
