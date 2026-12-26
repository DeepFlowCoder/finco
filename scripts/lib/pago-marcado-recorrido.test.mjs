// tanda: lenta
// Journey of a payment marked as paid (FINC-218, part pago-marcado): the board's «Por decidir» and «Ya lo pagué» stop offering
// a payment the person marked, and offer it again once they undo the mark. The real app runs on a loopback port over an
// invented household (tests/fixtures/tablero-hogar/sembrar.mjs) and a client sends the same forms a browser does.
// Invented data only: nothing here opens `data/`, a real statement or the person's ledger.
import test from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { abrirInstalacionSembrada, formDe, textoVisible } from "../../tests/herramientas/recorrido-hogar.mjs";

const tarjetasDelTablero = (html) => [...html.matchAll(/<article class="pd-tarjeta(?: pd-hecha)?"[\s\S]*?<\/article>/g)].map((m) => ({ html: m[0], texto: textoVisible(m[0]) }));

test("recorrido · un pago marcado deja de ofrecerse en el tablero y en «Ya lo pagué», y vuelve al deshacerlo", { timeout: 300000 }, async () => {
  const A = await abrirInstalacionSembrada();
  try {
    const leer = async () => {
      const tablero = await A.web.get("/tablero");
      const pagos = await A.web.get("/pagos");
      assert.equal(tablero.codigo, 200);
      assert.equal(pagos.codigo, 200);
      return { tarjetas: tarjetasDelTablero(tablero.cuerpo), pagos: pagos.cuerpo, textoPagos: textoVisible(pagos.cuerpo) };
    };
    const filaDePagos = (html, etiqueta) => html.split('<div class="mq-pago"').find((f) => f.includes(`<b>${etiqueta}</b>`)) ?? "";

    const antes = await leer();
    assert.ok(antes.tarjetas.some((t) => /Paga Alfa sint .*\$8,000/.test(t.texto)), "antes de marcar, el tablero ofrece pagar Alfa");
    assert.match(filaDePagos(antes.pagos, "Alfa sint"), /Pagué el total/);

    // The person marks the whole amount: the simulation first, then the button that saves.
    const simulada = await A.web.post("/pagos/simular", { entidad: "tarjeta", etiqueta: "Alfa sint", tipo: "pngi" });
    const guardar = formDe(simulada.cuerpo, "/pagos/guardar");
    assert.ok(guardar, "la simulación no ofrece guardar");
    assert.equal((await A.web.enviar(guardar)).codigo, 200);

    const marcado = await leer();
    const textos = marcado.tarjetas.map((t) => t.texto);
    assert.ok(!textos.some((t) => /Paga Alfa sint/.test(t)), `el tablero sigue ofreciendo pagar Alfa: ${textos.join(" | ")}`);
    const hecha = marcado.tarjetas.find((t) => /Pagaste Alfa sint/.test(t.texto));
    assert.ok(hecha, "el tablero no muestra «Pagaste Alfa sint»");
    assert.match(hecha.texto, /marcado hoy · el próximo estado lo confirma/);
    assert.match(hecha.texto, /\$8,000 pagado/);
    assert.match(hecha.texto, /✓ Hecho/);
    assert.match(hecha.texto, /Deshacer/);
    assert.equal(marcado.tarjetas.at(-1), hecha, "lo pagado se hunde debajo de lo que sigue por pagar");
    const llenos = marcado.tarjetas.filter((t) => t.html.includes("is-filled"));
    assert.equal(llenos.length, 1);
    assert.equal(llenos[0], marcado.tarjetas[0], "el botón lleno pasa a la primera fila que sigue por pagar");
    assert.ok(marcado.tarjetas.some((t) => /Paga Beta sint/.test(t.texto)), "lo que no se marcó sigue pendiente");
    const alfa = filaDePagos(marcado.pagos, "Alfa sint");
    assert.doesNotMatch(alfa, /Pagué el total/);
    assert.match(textoVisible(alfa), /ya marcaste \$8,000/);
    assert.match(filaDePagos(marcado.pagos, "Beta sint"), /Pagué el total/, "otra deuda conserva su botón");
    const semana = textoVisible((await A.web.get("/semana")).cuerpo);
    assert.match(semana, /Hecho Pagaste Tarjeta · Alfa sint/);

    // «Deshacer» asks first (retire simulation) and then retires the mark.
    const deshacer = formDe(hecha.html, "/pagos/retirar/simular");
    assert.ok(deshacer, "la fila hecha no trae «Deshacer»");
    const retiro = await A.web.enviar(deshacer);
    const retirar = formDe(retiro.cuerpo, "/pagos/retirar/guardar");
    assert.ok(retirar, "«Deshacer» no llegó a la confirmación de retiro");
    assert.equal((await A.web.enviar(retirar)).codigo, 200);

    const deshecho = await leer();
    assert.ok(deshecho.tarjetas.some((t) => /Paga Alfa sint .*\$8,000/.test(t.texto)), "al deshacer, el tablero vuelve a ofrecer Alfa");
    assert.ok(!deshecho.tarjetas.some((t) => /Pagaste Alfa sint/.test(t.texto)));
    assert.match(filaDePagos(deshecho.pagos, "Alfa sint"), /Pagué el total/);
    assert.match(deshecho.textoPagos, /✗ retirado/, "el pago retirado queda en la historia");
    assert.deepEqual(A.intentosDeRed(), [], "nada salió de la Mac");
  } finally { await A.cerrarApp(); rmSync(A.dir, { recursive: true, force: true }); }
});
