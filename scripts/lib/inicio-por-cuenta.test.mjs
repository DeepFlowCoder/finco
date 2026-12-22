import { accountRow as cuentaDe, stepCell } from "../../tests/herramientas/account-rows.mjs";
import { chip } from './pagina-local.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { componerPendientesDatos } from './pendientes-datos.mjs';
import { puestaDeRegistro } from './acciones/registro.mjs';
import { paginaRegistro } from './app-local/pantallas/registro.mjs';

const hoy = '2026-11-26';
function hogar() {
  const participantes = [{ id: 1, nombre: 'Persona alfa' }, { id: 2, nombre: 'Persona beta' }];
  const porEntidad = {
    tarjeta: [{ etiqueta: 'Azul sintética', institucion: 'bbva', participante_id: 1 }],
    prestamo: [{ etiqueta: 'Préstamo sintético', participante_id: 2, dia_pago: null }],
    cuenta: [{ etiqueta: 'Sin titular sintética', institucion: 'sola-sint' }, { etiqueta: 'Común sintética', institucion: 'comun-sint', titular: 'mancomunada', saldo_centavos: 0 }],
    gasto_fijo: [{ etiqueta: 'Renta sintética', monto_centavos: 1 }],
  };
  const pendientes = componerPendientesDatos({ hoy, participantes, porEntidad, documentos: [],
    verificaciones: [{ entidad: 'cuenta', etiqueta: 'Común sintética', campo: 'saldo', fuente: 'portal', verificado_en: hoy }],
    cobertura: { cuentas: [
      { cuenta: 'bbva', filas: [{ periodo: '2026-10', estado: 'falta' }, { periodo: '2026-11', estado: 'falta' }] },
      { cuenta: 'comun-sint', filas: [{ periodo: '2026-10', estado: 'cargado' }] },
      { cuenta: 'huerfana-sint', filas: [{ periodo: '2026-10', estado: 'cargado' }] },
    ] }, requeridos: [{ entidad: 'gasto_fijo', etiqueta: 'Renta sintética', campo: 'monto', motivo: 'campo-vacio' }] });
  const fichas = Object.fromEntries(['tarjeta', 'prestamo', 'cuenta'].map((entidad) => [entidad,
    porEntidad[entidad].map((f) => ({ etiqueta: f.etiqueta, campos: [{ bandera: 'institucion', valor: f.institucion }, { bandera: 'titular', valor: f.titular ?? participantes.find((p) => p.id === f.participante_id)?.nombre }], conteo: {} }))]));
  return { pendientes, participantes: participantes.map((p) => p.nombre), fichas, plantillas: {}, pide: { pide: [] } };
}
const claves = (p) => [...p.pasos.cuentas.flatMap((c) => c.pasos.flatMap((s) => s.pendientes.map((x) => x.clave))),
  ...p.pasos.del_hogar.map((x) => x.clave), ...p.pasos.sin_paso.map((x) => x.clave)].sort();
const render = (v, puesta) => paginaRegistro({ fichas: v.fichas, puesta, resumen: { falta: 0, total: 0 }, pide: [], retiradas: { tarjeta: [], prestamo: [] } });

test('PP4: inicio particiona I1 por cuenta y Del hogar; ninguna clave se pierde ni duplica', () => {
  const v = hogar();
  const p = puestaDeRegistro(v);
  assert.deepEqual(claves(p), v.pendientes.lista.map((x) => x.clave).sort());
  assert.equal(new Set(claves(p)).size, p.n);
  assert.ok(p.pasos.del_hogar.every((x) => x.clase === 'dato' && x.objeto.entidad === 'gasto_fijo'));
  assert.ok(p.pasos.sin_paso.some((x) => x.objeto.entidad === 'documental'));
  const c = p.pasos.cuentas.find((x) => x.objeto.entidad === 'tarjeta');
  assert.equal(c.etiqueta, 'Azul sintética');
  assert.equal(c.pasos[0].paso, 'estados');
  // FIC-17 pieza 2: sólo el ÚLTIMO estado de la cuenta es por hacer; oct queda de historia en la tira.
  assert.deepEqual(c.pasos[0].meses.map((m) => m.nombre), ['nov 2026']);
  const html = render(v, p);
  assert.match(html, /Poner al día/);
  assert.match(html, />Sigue</);
  assert.match(html, /Tus cuentas/);
  assert.match(html, /Del hogar/);
  const azulPP4 = cuentaDe(html, 'Azul sintética');
  assert.match(azulPP4, /Por bajar del portal: nov 2026/);
  assert.doesNotMatch(azulPP4, /oct 2026/, 'el mes anterior no es por hacer: sólo vive en la tira de seis meses');
  assert.doesNotMatch(html, /Por tarea|sin categoría/);
  assert.match(html, /Común sintética[^]*?✓ Al día/);
});

test('PP4: filtro por titular conserva partición y cuenta compartida; no muta entrada ni sesión', () => {
  const v = hogar();
  const antes = JSON.stringify(v);
  const todo = puestaDeRegistro(v);
  const filtros = ['persona-1', 'persona-2', 'los-dos', 'por-asignar'].map((de) => puestaDeRegistro(v, { de }));
  assert.deepEqual(filtros.flatMap(claves).sort(), claves(todo).filter((k) => !todo.pasos.del_hogar.some((x) => x.clave === k)));
  assert.equal(filtros[2].pasos.cuentas.length, 1);
  assert.equal(filtros[2].pasos.cuentas[0].estado, 'al-dia');
  assert.ok(filtros.every((p) => p.pasos.del_hogar.length === 0));
  assert.ok(filtros[3].pasos.cuentas.some((c) => c.etiqueta === 'Sin titular sintética'));
  assert.ok(!filtros[0].pasos.cuentas.some((c) => c.etiqueta === 'Sin titular sintética'));
  assert.ok(filtros.every((p) => claves(p).length === p.n));
  assert.equal(JSON.stringify(v), antes);
  assert.equal(puestaDeRegistro(v, { de: 'intruso' }).filtro_invalido, true);
});

test('PP4: sin fuente leída no anuncia al día; corte sólo lleva a estados y préstamo no promete lector', () => {
  const v = hogar();
  v.pendientes = { ...v.pendientes, estado: 'desconocido', desconocidas: ['cobertura'], n: null };
  const p = puestaDeRegistro(v);
  assert.ok(p.pasos.cuentas.every((c) => c.estado !== 'al-dia'));
  const unread = cuentaDe(render(v, p), 'Común sintética');
  assert.ok(stepCell(unread, 'confirmar').includes(chip('No se pudo confirmar', 'neutral')));
  assert.ok(!p.pasos.cuentas.find((c) => c.objeto.entidad === 'prestamo').pasos.some((s) => s.paso === 'estados'));
  const html = render(hogar(), puestaDeRegistro(hogar()));
  const estado = cuentaDe(html, 'Azul sintética');
  assert.ok(estado);
  assert.match(estado, /href="\/estados\?cuenta=[0-9a-f]{64}&amp;de=todo"/);
  assert.doesNotMatch(estado, /action="\/registro\/ficha"/);
});

// El mismo filtro I2 también alcanza los datos del plan con persona explícita.
test('PP4: Del hogar conserva la titularidad de un ingreso y no lo esconde al filtrar', () => {
  const v = hogar();
  const base = v.pendientes.lista.find((p) => p.objeto.entidad === 'gasto_fijo');
  const ingreso = { ...base, clave: 'p-' + 'a'.repeat(64), objeto: { entidad: 'ingreso', etiqueta: 'Ingreso sintético' },
    alcance: 'neto', titular: { estado: 'persona', persona: 'Persona alfa' } };
  v.pendientes = { ...v.pendientes, lista: [...v.pendientes.lista, ingreso], n: v.pendientes.n + 1 };
  const alfa = puestaDeRegistro(v, { de: 'persona-1' });
  assert.ok(alfa.pasos.del_hogar.some((p) => p.clave === ingreso.clave));
  assert.equal(claves(alfa).length, alfa.n);
  assert.ok(!puestaDeRegistro(v, { de: 'por-asignar' }).pasos.del_hogar.length);
});

test('I10 tras PP5/PP6: el foco abre SU paso de la cuenta y conserva las puertas nuevas', () => {
  const v = hogar();
  const c = puestaDeRegistro(v).pasos.cuentas.find((x) => x.objeto.entidad === 'tarjeta');
  const saldo = { ...v.pendientes.lista.find((x) => x.objeto.entidad === 'tarjeta'),
    clave: 'p-' + 'e'.repeat(64), clase: 'dato', causa: 'saldo-hoy-en-espera',
    motivo: 'alcance-desconocido', alcance: hoy };
  v.pendientes = { ...v.pendientes, lista: [...v.pendientes.lista, { ...saldo, clave: 'p-' + 'a'.repeat(64), alcance: '2026-11-25' }, saldo], n: v.pendientes.n + 2 };
  const pasos = puestaDeRegistro(v).pasos.cuentas.find((x) => x.clave === c.clave).pasos;
  assert.deepEqual(pasos.map((s) => s.paso), ['estados', 'saldo-hoy', 'confirmar']);
  for (const s of pasos) {
    const p = puestaDeRegistro(v, { foco: s.pendientes.at(-1).clave });
    p.siguiente = p.foco.sigue; // POST /registro conserva la clave leída de I1.
    const sigue = render(v, p).match(/aria-labelledby="pap-paso-t"[^]*?<\/section>/)?.[0];
    assert.ok(sigue);
    if (s.paso === 'estados') assert.ok(sigue.includes(`/estados?cuenta=${c.clave}&amp;de=todo`));
    else if (s.paso === 'saldo-hoy') {
      assert.match(sigue, /action="\/saldo-hoy"/);
      assert.match(sigue, /name="etiqueta" value="Azul sintética"/);
      assert.match(sigue, /name="retomar_fecha" value="2026-11-26"/);
    } else {
      // PP7: el paso «confirmar» abre SU pantalla (la identidad de la cuenta, en el cuerpo del POST).
      assert.match(sigue, /action="\/registro\/confirmar"/);
      assert.match(sigue, /name="entidad" value="tarjeta"/);
      assert.match(sigue, /name="etiqueta" value="Azul sintética"/);
    }
  }
});

// D1/D2 del capitán (2026-12-01, recibo 0424): «X de N cuentas al día», los pasos siempre a la vista
// y lo contestado que espera papel dicho junto al «al día».
test('D2: «X de N cuentas al día», cada cuenta con sus tres pasos a la vista y lo que espera papel dicho', () => {
  const v = hogar();
  const participantes = [{ id: 1, nombre: 'Persona alfa' }, { id: 2, nombre: 'Persona beta' }];
  const porEntidad = {
    tarjeta: [{ etiqueta: 'Azul sintética', institucion: 'bbva', participante_id: 1 }],
    prestamo: [{ etiqueta: 'Préstamo sintético', participante_id: 2, dia_pago: null }],
    cuenta: [{ etiqueta: 'Común sintética', institucion: 'comun-sint', titular: 'mancomunada', saldo_centavos: 0 },
      { etiqueta: 'Dicha sintética', institucion: 'dicha-sint', titular: 'mancomunada', saldo_centavos: 5 }],
  };
  v.pendientes = componerPendientesDatos({ hoy, participantes, porEntidad, documentos: [],
    verificaciones: [{ entidad: 'cuenta', etiqueta: 'Común sintética', campo: 'saldo', fuente: 'portal', verificado_en: hoy },
      { entidad: 'cuenta', etiqueta: 'Dicha sintética', campo: 'saldo', fuente: 'declarado', verificado_en: hoy }],
    cobertura: { cuentas: [{ cuenta: 'bbva', filas: [{ periodo: '2026-10', estado: 'falta' }, { periodo: '2026-11', estado: 'falta' }] },
      { cuenta: 'comun-sint', filas: [{ periodo: '2026-10', estado: 'cargado' }] }, { cuenta: 'dicha-sint', filas: [{ periodo: '2026-10', estado: 'cargado' }] }] } });
  v.fichas = Object.fromEntries(['tarjeta', 'prestamo', 'cuenta'].map((entidad) => [entidad,
    porEntidad[entidad].map((f) => ({ etiqueta: f.etiqueta, campos: [{ bandera: 'institucion', valor: f.institucion }, { bandera: 'titular', valor: f.titular ?? participantes.find((p) => p.id === f.participante_id)?.nombre }], conteo: {} }))]));
  const p = puestaDeRegistro(v);
  assert.deepEqual([p.avance.al_dia, p.avance.total, p.avance.esperan_papel], [2, 4, 1]);
  assert.equal(p.avance.por_hacer + p.avance.esperan_papel, p.n, 'las dos palabras de la puesta suman lo que el tablero cuenta');
  const html = render(v, p);
  assert.match(html, /data-avance="2\/4"><span class="pap-cifra">2 de 4<\/span><span class="pap-avance-t">cuentas al día<\/span>/);
  assert.match(html, new RegExp(`data-por-hacer="${p.avance.por_hacer}" data-esperan-papel="1">Te faltan ${p.avance.por_hacer} cosas · 1 espera papel</p>`));
  assert.doesNotMatch(html, /<summary>Poner al día<\/summary>/, 'los pasos no se esconden en un plegable');
  const dicha = cuentaDe(html, 'Dicha sintética');
  assert.match(dicha, /✓ Al día · 1 dato contestado espera papel/);
  assert.ok(stepCell(dicha, 'confirmar').includes(chip('Espera papel', 'neutral')));
  assert.doesNotMatch(dicha, />Continuar</);
  const azul = cuentaDe(html, 'Azul sintética');
  assert.ok(stepCell(azul, 'estados').includes(chip('Pendiente', 'warn')));
  assert.ok(stepCell(azul, 'saldo-hoy').includes(chip('Opcional', 'neutral')));
  assert.match(azul, /<button class="reg-sec reg-chico" type="submit">¿Cuánto debes hoy\?<\/button>/, 'una tarjeta ofrece decir lo que debe hoy');
  assert.match(azul, /\d+ por hacer<\/span>/, 'una cuenta lleva UN número');
  const prestamo = cuentaDe(html, 'Préstamo sintético');
  assert.match(prestamo, /data-paso="estados" data-marca="no-aplica"/);
  assert.match(prestamo, /no trae estados de cuenta/);
  // «Sigue» dice el verbo: lo que vas a hacer.
  const sigue = html.match(/aria-labelledby="pap-paso-t"[\s\S]*?<\/section>/)?.[0] ?? '';
  assert.equal((sigue.match(/class="(?:pap-ir primero|pap-primero)"/g) ?? []).length, 1);
  assert.equal((azul.match(/>Continuar</g) ?? []).length, 1);
  assert.doesNotMatch(sigue, />Sigue<\/(a|button)>/);
  assert.match(sigue, /Traer 2 estados|Confirmar \d+ datos?|Elegir/);
});

// P4 (recibo 0425): con el último estado cargado, el dato del corte que falta se dice como del lector.
// D4 (recibo 0427): el pago mínimo se BUSCA en ese estado y la app del banco queda de respaldo, en Poner al
// día y en Estados.
import { paginaEstados } from './app-local/pantallas/estados.mjs';
import { validarEstado } from './app-local/contrato.mjs';
test('P4: «Tu estado de nov ya está. Falta el pago mínimo: su lector todavía no lo lee», en el paso y en Estados', () => {
  const participantes = [{ id: 1, nombre: 'Persona alfa' }];
  const porEntidad = { tarjeta: [{ etiqueta: 'Oro sintética', institucion: 'oro-sint', participante_id: 1, saldo_centavos: 100, limite_centavos: 900, tasa: '40', corte: 12, pago: 2 }] };
  const marcas = ['saldo', 'limite', 'tasa', 'corte', 'pago', 'cat'].map((campo) => ({ entidad: 'tarjeta', etiqueta: 'Oro sintética', campo, fuente: 'estado-de-cuenta', verificado_en: '2026-11-12' }));
  const pendientes = componerPendientesDatos({ hoy, participantes, porEntidad, documentos: [], verificaciones: marcas,
    cobertura: { cuentas: [{ cuenta: 'oro-sint', filas: [{ periodo: '2026-10', estado: 'cargado' }, { periodo: '2026-11', estado: 'cargado' }] }] } });
  const v = { pendientes, participantes: ['Persona alfa'], plantillas: {}, pide: { pide: [] },
    fichas: { tarjeta: [{ etiqueta: 'Oro sintética', ultimo_estado: '2026-11', campos: [{ bandera: 'institucion', valor: 'oro-sint' }, { bandera: 'titular', valor: 'Persona alfa' }], conteo: {} }], prestamo: [], cuenta: [] } };
  const p = puestaDeRegistro(v);
  const s = p.pasos.cuentas[0].pasos.find((x) => x.paso === 'estados');
  assert.deepEqual([s.corte_sin_leer, s.ultimo], [['pago_minimo'], '2026-11']);
  const html = render(v, p);
  const fila = cuentaDe(html, 'Oro sintética');
  assert.match(fila, /Tu estado de nov 2026 ya está\. Falta el pago mínimo: su lector todavía no lo lee\. Señálalo una vez en tu estado y los meses siguientes se llenan solos\. Si no lo encuentras ahí, anótalo desde la app de tu banco/);
  assert.match(fila, /action="\/registro\/buscar"><input type="hidden" name="entidad" value="tarjeta"><input type="hidden" name="etiqueta" value="Oro sintética"><input type="hidden" name="campo" value="pago_minimo"><button class="reg-sec reg-chico" type="submit">Continuar<\/button>/);
  assert.match(fila, /action="\/registro\/ficha"><input type="hidden" name="entidad" value="tarjeta"><input type="hidden" name="modo" value="editar"><input type="hidden" name="etiqueta" value="Oro sintética"><input type="hidden" name="campo" value="pago_minimo"><button class="reg-sec reg-chico" type="submit">Lo veo en la app de mi banco<\/button>/, 'el respaldo de D4');
  assert.doesNotMatch(html, /hace falta el estado de cuenta/, 'no pide otra vez el estado que ya está');
  // «Sigue» lo ofrece sólo porque no queda otra cosa, con su verbo.
  assert.match(html.match(/aria-labelledby="pap-paso-t"[\s\S]*?<\/section>/)?.[0] ?? '', /<button class="pap-primero" type="submit">Búscalo en tu estado de nov 2026<\/button>/);
  // La pantalla Estados de esa cuenta dice lo mismo, sin el «Si falta un dato del corte…» de antes.
  const cuenta = { clave: 'a'.repeat(64), etiqueta: 'Oro sintética', de: 'todo', entidad: 'tarjeta', meses: [], sin_mes: false, primero: null, corte_sin_leer: ['pago_minimo'], ultimo: '2026-11' };
  const estado = { pagina: 'estados', puerta: 'mac', cuenta, limites: { archivos: 1, mb_por_archivo: 1, mb_lote: 1 } };
  assert.deepEqual(validarEstado(estado).filter((x) => x.startsWith('estados')), []);
  assert.ok(validarEstado({ ...estado, cuenta: { ...cuenta, sin_mes: true } }).includes('estados:corte-sin-leer-invalido'), 'con un estado por traer no se culpa al lector');
  const es = paginaEstados(estado);
  assert.match(es, /Tu estado de nov 2026 ya está\. Falta el pago mínimo: su lector todavía no lo lee\./);
  assert.match(es, /action="\/registro\/buscar">[\s\S]*?name="campo" value="pago_minimo"><button class="pap-primero" type="submit">Búscalo en tu estado de nov 2026<\/button>/);
  assert.match(es, /name="campo" value="pago_minimo"><button class="reg-sec reg-chico" type="submit">Lo veo en la app de mi banco<\/button>/);
  assert.doesNotMatch(es, /Si falta un dato del corte, trae su estado de cuenta/);
});

// A card whose minimum payment is already known (typed from the bank's portal) is left missing only the
// balance at the cut-off, which is not looked up in the statement. Estados builds that button from its
// account, which carries no step name, so the case is checked on both screens.
test('P4: Estados of a card missing only the balance at the cut-off offers to note it from the bank app, as Poner al día does', () => {
  const participantes = [{ id: 1, nombre: 'Persona alfa' }];
  const porEntidad = { tarjeta: [{ etiqueta: 'Amex sintética', institucion: 'amex-sint', participante_id: 1, limite_centavos: 900, tasa: '40', corte: 12, pago: 2, pago_minimo_centavos: 40000 }] };
  const marcas = [...['limite', 'tasa', 'corte', 'pago', 'cat'].map((campo) => ({ entidad: 'tarjeta', etiqueta: 'Amex sintética', campo, fuente: 'estado-de-cuenta', verificado_en: '2026-11-12' })),
    { entidad: 'tarjeta', etiqueta: 'Amex sintética', campo: 'pago_minimo', fuente: 'portal', verificado_en: '2026-11-20' }];
  const pendientes = componerPendientesDatos({ hoy, participantes, porEntidad, documentos: [], verificaciones: marcas,
    cobertura: { cuentas: [{ cuenta: 'amex-sint', filas: [{ periodo: '2026-10', estado: 'cargado' }, { periodo: '2026-11', estado: 'cargado' }] }] } });
  const v = { pendientes, participantes: ['Persona alfa'], plantillas: {}, pide: { pide: [] },
    fichas: { tarjeta: [{ etiqueta: 'Amex sintética', ultimo_estado: '2026-11', campos: [{ bandera: 'institucion', valor: 'amex-sint' }, { bandera: 'titular', valor: 'Persona alfa' }], conteo: {} }], prestamo: [], cuenta: [] } };
  const p = puestaDeRegistro(v);
  const s = p.pasos.cuentas[0].pasos.find((x) => x.paso === 'estados');
  assert.deepEqual([s.corte_sin_leer, s.ultimo], [['saldo'], '2026-11']);
  const anotar = /action="\/registro\/ficha"><input type="hidden" name="entidad" value="tarjeta"><input type="hidden" name="modo" value="editar"><input type="hidden" name="etiqueta" value="Amex sintética"><input type="hidden" name="campo" value="saldo">[\s\S]*?<button class="pap-primero" type="submit">Anotar el saldo al corte desde la app<\/button>/;
  assert.match(render(v, p).match(/aria-labelledby="pap-paso-t"[\s\S]*?<\/section>/)?.[0] ?? '', anotar);
  // The Estados account is built from that step the way its route builds it (`contextoEstados`).
  const cuenta = { clave: 'a'.repeat(64), etiqueta: 'Amex sintética', de: 'todo', entidad: 'tarjeta', meses: s.meses, sin_mes: s.sin_mes, primero: null, corte_sin_leer: s.corte_sin_leer, ultimo: s.ultimo };
  const estado = { pagina: 'estados', puerta: 'mac', cuenta, limites: { archivos: 1, mb_por_archivo: 1, mb_lote: 1 } };
  assert.deepEqual(validarEstado(estado).filter((x) => x.startsWith('estados')), []);
  const es = paginaEstados(estado);
  assert.match(es, /Tu estado de nov 2026 ya está\. Falta el saldo al corte: la lectura de tu estado no lo pudo confirmar\./);
  assert.match(es, anotar);
  assert.doesNotMatch(es, /action="\/registro\/buscar"/, 'the balance is not looked up in the statement');
});
