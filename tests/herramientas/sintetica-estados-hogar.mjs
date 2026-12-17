// FIC-83 · la pantalla «Tus estados de cuenta» que el capitán ve por la puerta del hogar DESPUÉS de mandar
// (aviso, «Lo que recibiste», un documento recibido, uno con OCR pendiente y uno por revisar), para
// medirla con `node tests/herramientas/arnes-visual.mjs`. Personas y PDF fabricados; vive aparte de
// `app-local-sintetica.mjs` por el tope de líneas.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { caraDelHogar } from "../../scripts/lib/hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "../../scripts/lib/personas-hogar.mjs";
import { claseDeRuta } from "../../scripts/lib/rutas-hogar.mjs";
import { RUTAS } from "../../scripts/lib/app-local/contrato.mjs";
import { parseFixture, pdfDeTexto } from "./fixture-a-pdf.mjs";

export async function estadosMandadoPorElHogar({ dir, rutas, ctxDe, manejar, multipart, bbva, imagen, xhtml }) {
  const raiz = join(dir, "raiz-telefono");
  mkdirSync(join(raiz, "data", "estados_cuenta"), { recursive: true });
  const ctx = ctxDe(rutas, { raiz, quien: "titular:telefono", via: "hogar" });
  const sinBanco = Buffer.from(pdfDeTexto(parseFixture(xhtml.replace(/ENE-2026/g, "JUN-2026"))));
  const mandado = await manejar({ metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, consulta: {}, cuerpo: {}, ctx, archivos: multipart([
    { nombre: "2026-01.pdf", bytes: bbva("ENE-2026") },
    { nombre: "captacion-2026-03.pdf", bytes: imagen },
    { nombre: "documento-sin-banco.pdf", bytes: sinBanco },
  ]) });
  const personas = [{ login: "capitan@ejemplo.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" }];
  const clase = (m, ru, c) => ({ ok: juzgarPermisoHogar({ login: personas[0].login, metodo: m, ruta: ru, cuerpo: c }, personas).ok, clase: claseDeRuta(m, ru, c) });
  return { codigo: mandado.codigo, cuerpo: caraDelHogar(mandado.cuerpo, { persona: personas[0], clase }) };
}
