// tanda: lenta
// Recorrido de un hogar nuevo, de punta a punta: UN hogar inventado pasa de una instalación vacía por lo que hace un hogar
// nuevo (arranque guiado, sus estados de cuenta, una corrección, exportar, importar en otra instalación, la segunda
// persona) con la app local real, sus páginas por HTTP y el libro como testigo. Sin red hacia afuera y sin asesor.
//
// Intención y fuente: los resultados 2.0 propuestos en el plan aprobado de FINC-128 («recorrido de un hogar nuevo»),
// pedidos por el capitán como un solo recorrido en la tanda lenta. Un paso que hoy falla en `main` NO se debilita ni se
// salta: se deja fuera y queda en su propio arreglo; la lista de abajo dice cuáles entran y cuáles no.
//
//   In:  1 guided start · 2 one statement per issuer `perfiles.json` announces (amex, santander crédito, bbva and hsbc
//        reconcile; one does not and stays out; an Amex statement off by two cents enters marked as an explained
//        difference) · 3 the board's first action names the debt, the amount to pay and who says it · 4 a row fixed in
//        «Corregir» is judged again by the reconciliation · 5 export from «Tus datos» · 6 import into another install
//        and cancel over a household with data · 7 the second person, through «¿Quién eres?» and through the phone door
//        · 8 no network and no advisor.
//   Out: none.
//
// The steps live in `tests/herramientas/recorrido-pasos.mjs`, shared with the run on the installed dmg.
// Material SINTÉTICO bajo el temporal del sistema (`recorrido-hogar.mjs`); ningún test lee `data/`.
// Correr: node --test scripts/lib/recorrido-hogar.test.mjs

import { test } from "node:test";
import { rmSync } from "node:fs";

import { abrirInstalacion } from "../../tests/herramientas/recorrido-hogar.mjs";
import { recorrerHogarNuevo } from "../../tests/herramientas/recorrido-pasos.mjs";

// Los pasos viven en `recorrido-pasos.mjs`: los corre también la Mac del CI contra el finco.app instalado.
test("recorrido · un hogar nuevo, de punta a punta, sin red y sin asesor", { timeout: 600000 }, async (t) => {
  const abiertas = [];
  const abrir = async (opciones) => { const i = await abrirInstalacion(opciones); abiertas.push(i); return i; };
  try { await recorrerHogarNuevo(t, { abrir, conOcr: false }); }
  finally { for (const i of abiertas) { await i.cerrarApp(); rmSync(i.dir, { recursive: true, force: true }); } }
});
