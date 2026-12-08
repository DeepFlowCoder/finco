// app-local/contrato-linea — el contrato de «Escríbelo en una línea»: sus rutas, su clase en la
// puerta del hogar y la forma de lo que «Anota un gasto» dibuja de ella (los resultados de la
// línea y la franja «Por revisar»). Parte de `contrato.mjs` y `rutas-hogar.mjs`: este módulo no
// importa nada, y su vocabulario de motivos es el de `linea-de-gasto.mjs` (un test los iguala).

export const RUTAS_DE_LINEA = Object.freeze({
  anotarLinea: "/anotar/linea",
  anotarLineaCompletar: "/anotar/linea/completar",
  anotarLineaDescartar: "/anotar/linea/descartar",
  anotarLineaRetirar: "/anotar/linea/retirar",
});

/** Leer es lectura; escribir es cotidiana (como el resto de «Anota un gasto»). */
export const CLASES_DE_LINEA = Object.freeze({
  [`POST ${RUTAS_DE_LINEA.anotarLinea}`]: "cotidiana",
  [`POST ${RUTAS_DE_LINEA.anotarLineaCompletar}`]: "lectura", // abrir el formulario ya llenado no guarda
  [`POST ${RUTAS_DE_LINEA.anotarLineaDescartar}`]: "cotidiana",
  [`POST ${RUTAS_DE_LINEA.anotarLineaRetirar}`]: "cotidiana",
});

/** La respuesta 3 del plan: guardar al instante lo leído completo. `revisar` muestra antes de guardar. */
export const MODOS_DE_LINEA = Object.freeze(["directo", "revisar"]);
export const MODO_DE_LINEA = "directo";

export const GLOSAS_DE_LINEA = Object.freeze({
  "linea-vacia": "Escribe al menos una línea, por ejemplo «230 tacos amex».",
  "apodos-ilegibles": "No se pudo leer el archivo de apodos de tus medios. Arréglalo o quítalo y vuelve a intentar.",
  "lineas-ilegibles": "No se pudo leer lo que tenías por revisar. Se conserva lo guardado.",
  "no-vigente": "Esa línea ya se completó o se descartó.",
});

const ESTADOS_DE_RESULTADO = ["anotada", "por-revisar"];
const texto = (v) => typeof v === "string" && v.length > 0;
const glosas = (x) => Array.isArray(x) && x.every(texto);

/** FAIL-CLOSED: lo que la pantalla dibuja de la línea y de «Por revisar» tiene que tener esta forma. */
export function erroresDeLinea(estado) {
  if (estado.pagina !== "anotar") return [];
  const e = [];
  const a = estado.anotar;
  if (!Array.isArray(a?.por_revisar) || !a.por_revisar.every((l) => Number.isSafeInteger(l?.id) && l.id > 0 && texto(l.texto) && glosas(l.falta) && l.falta.length > 0
    && texto(l.autor) && l.pedido && typeof l.pedido === "object" && Object.values(l.pedido).every((v) => typeof v === "string"))) e.push("anotar:por-revisar-sin-forma");
  const r = estado.linea;
  if (r !== undefined) {
    if (!MODOS_DE_LINEA.includes(r?.modo) || !Array.isArray(r.resultados) || !r.resultados.length) e.push("anotar:linea-sin-forma");
    else {
      for (const x of r.resultados) {
        if (!ESTADOS_DE_RESULTADO.includes(x?.estado) || !texto(x.texto)) e.push("anotar:linea-resultado-sin-forma");
        else if (x.estado === "anotada" && !(texto(x.resumen) && Number.isSafeInteger(x.id) && x.id > 0 && texto(x.glosa_estado))) e.push("anotar:linea-anotada-sin-forma");
        else if (x.estado === "por-revisar" && !(glosas(x.falta) && x.falta.length > 0)) e.push("anotar:linea-por-revisar-sin-forma");
      }
    }
  }
  return e;
}
