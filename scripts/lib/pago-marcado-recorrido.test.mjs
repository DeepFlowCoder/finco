// tanda: lenta
// Journey of a payment marked as paid (FINC-218, part pago-marcado): the board's «Por decidir» and «Ya lo pagué» stop offering
// a payment the person marked in full, «Tu semana» follows, and undoing the mark offers it again. The real app runs on a
// loopback port over an invented household (tests/fixtures/tablero-hogar/sembrar.mjs) and a client sends the same forms a
// browser does. Invented data only: nothing here opens `data/`, a real statement or the person's ledger.
import test from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { abrirInstalacionSembrada, formDe, formularios, textoVisible } from "../../tests/herramientas/recorrido-hogar.mjs";

const tarjetasDelTablero = (html) => [...html.matchAll(/<article class="pd-tarjeta(?: pd-hecha)?"[\s\S]*?<\/article>/g)].map((m) => ({ html: m[0], texto: textoVisible(m[0]) }));
const filaDePagos = (html, etiqueta) => html.split('<div class="mq-pago"').find((f) => f.includes(`<b>${etiqueta}</b>`)) ?? "";

test("journey · a payment marked in full leaves the board and «Ya lo pagué», and comes back when the mark is undone", { timeout: 300000 }, async () => {
  const A = await abrirInstalacionSembrada();
  try {
    const leer = async () => {
      const tablero = await A.web.get("/tablero");
      const pagos = await A.web.get("/pagos");
      assert.equal(tablero.codigo, 200);
      assert.equal(pagos.codigo, 200);
      return { tarjetas: tarjetasDelTablero(tablero.cuerpo), pagos: pagos.cuerpo, textoPagos: textoVisible(pagos.cuerpo) };
    };

    const antes = await leer();
    assert.ok(antes.tarjetas.some((t) => /Paga Alfa sint .*\$8,000/.test(t.texto)), "before the mark, the board offers to pay Alfa");
    assert.match(filaDePagos(antes.pagos, "Alfa sint"), /Pagué el total/);

    // The person presses «Pagué el total» on Alfa's row: the form the page offers, then the save button of the simulation.
    const oferta = formularios(antes.pagos).find((f) => f.action === "/pagos/simular" && f.ocultos.etiqueta === "Alfa sint" && f.botones.includes("Pagué el total"));
    assert.ok(oferta, "«Ya lo pagué» does not offer a total form for Alfa");
    const boton = oferta.controles.find((c) => c.texto === "Pagué el total");
    const simulada = await A.web.enviar(oferta, {}, boton);
    const guardar = formDe(simulada.cuerpo, "/pagos/guardar");
    assert.ok(guardar, "the simulation does not offer to save");
    assert.equal((await A.web.enviar(guardar)).codigo, 200);

    const marcado = await leer();
    const textos = marcado.tarjetas.map((t) => t.texto);
    assert.ok(!textos.some((t) => /Paga Alfa sint/.test(t)), `the board still offers Alfa: ${textos.join(" | ")}`);
    const hecha = marcado.tarjetas.find((t) => /Pagaste Alfa sint/.test(t.texto));
    assert.ok(hecha, "the board does not show «Pagaste Alfa sint»");
    assert.match(hecha.texto, /marcado hoy · el próximo estado lo confirma/);
    assert.match(hecha.texto, /\$8,000 pagado/);
    assert.match(hecha.texto, /✓ Hecho/);
    assert.match(hecha.texto, /Deshacer/);
    assert.equal(marcado.tarjetas.at(-1), hecha, "the done row sinks below the rows still due");
    assert.ok(marcado.tarjetas.length <= 3, "the block keeps its cap of three rows");
    const llenos = marcado.tarjetas.filter((t) => t.html.includes("is-filled"));
    assert.deepEqual(llenos, [marcado.tarjetas[0]], "the filled button moves to the first row still due");
    assert.ok(marcado.tarjetas.some((t) => /Paga Beta sint/.test(t.texto)), "what was not marked stays due");
    const alfa = filaDePagos(marcado.pagos, "Alfa sint");
    assert.doesNotMatch(alfa, /Pagué el total/);
    assert.match(textoVisible(alfa), /ya marcaste \$8,000/);
    assert.match(filaDePagos(marcado.pagos, "Beta sint"), /Pagué el total/, "another debt keeps its button");
    assert.match(textoVisible((await A.web.get("/semana")).cuerpo), /Hecho Pagaste Tarjeta · Alfa sint/);

    // «Deshacer» asks first (the retire simulation) and then retires the mark.
    const deshacer = formDe(hecha.html, "/pagos/retirar/simular");
    assert.ok(deshacer, "the done row has no «Deshacer» form");
    const retiro = await A.web.enviar(deshacer);
    const retirar = formDe(retiro.cuerpo, "/pagos/retirar/guardar");
    assert.ok(retirar, "«Deshacer» did not reach the retire confirmation");
    assert.equal((await A.web.enviar(retirar)).codigo, 200);

    const deshecho = await leer();
    assert.ok(deshecho.tarjetas.some((t) => /Paga Alfa sint .*\$8,000/.test(t.texto)), "after undoing, the board offers Alfa again");
    assert.ok(!deshecho.tarjetas.some((t) => /Pagaste Alfa sint/.test(t.texto)));
    assert.match(filaDePagos(deshecho.pagos, "Alfa sint"), /Pagué el total/);
    assert.match(deshecho.textoPagos, /✗ retirado/, "the retired mark stays in the history");
    assert.match(textoVisible((await A.web.get("/semana")).cuerpo), /Te espera Vence Tarjeta · Alfa sint/);
    assert.deepEqual(A.intentosDeRed(), [], "nothing left the Mac");
  } finally { await A.cerrarApp(); rmSync(A.dir, { recursive: true, force: true }); }
});
