// I7 · Un acto de actualidad. Libro sólo lectura; observaciones locales inmutables y restaurables.
import { abrirLedgerLectura, leerTarjetas, leerCuentas, leerAserciones } from '../ledger.mjs';
import { cierreEsDeArtefacto } from '../perfil-de-artefacto.mjs';
import { tresNumeros } from '../tres-numeros.mjs';
import { normalizarEtiqueta } from '../identidad-entidad.mjs';
import { capturaDeSaldo, puenteDeSaldo, validarRegistroSaldos } from '../saldo-hoy.mjs';
import { leerSaldos, rutaDeSaldos } from '../saldo-hoy-disco.mjs';
export { leerSaldos, rutaDeSaldos } from '../saldo-hoy-disco.mjs';
import { escribirJsonPrivado, shaDeTexto } from './json-privado.mjs';
import { armarPlan, negativa, estable } from './comun.mjs';
import { conEscritura, autorDeEscritura } from '../escritura-real.mjs';
import { hoyLocal } from '../fecha-local.mjs';
import { declararCobertura } from '../cobertura-declarada.mjs';
import { mapaDesdeDisco } from '../cobertura-disco.mjs';
export { TIPOS_SALDO_HOY, COMPONENTES_SALDO_HOY, GLOSAS_SALDO_HOY, puenteDeSaldo, pedidoDeObservacion, pendientesDeSaldos } from '../saldo-hoy.mjs';

/** Sólo una cuenta inequívoca y un estado vigente con SU misma huella pueden sostener la base. */
export function basesDelLibro(db, cuentas) {
  const aserciones = leerAserciones(db);
  const estados = db.prepare('SELECT institucion, periodo, origen_sha256 FROM estado_cuenta ORDER BY periodo DESC').all();
  return cuentas.map((c) => {
    const inst = c.institucion;
    const e = estados.find((s) => s.institucion === inst);
    const a = e && aserciones.find((s) => s.institucion === inst && s.periodo === e.periodo && s.origen_sha256 === e.origen_sha256);
    let centavos = null;
    if (inst && cuentas.filter((x) => x.institucion === inst).length === 1 && a && a.fuente === 'documento'
      && estados.filter((s) => s.institucion === inst && s.periodo === e.periodo).length === 1
      && !a.veredicto_tipo && a.convencion === (c.entidad === 'tarjeta' ? 'deuda' : 'activo')) {
      centavos = c.entidad === 'tarjeta' ? tresNumeros({ saldo_cierre: a.saldo_cierre_centavos,
        saldo_a_meses: a.saldo_a_meses_centavos, cierreEs: cierreEsDeArtefacto({ institucion: inst }) }).total.centavos : a.saldo_cierre_centavos;
    }
    const base = Number.isSafeInteger(centavos) ? { entidad: c.entidad, clave: normalizarEtiqueta(c.etiqueta),
      periodo: a.periodo, sha: a.origen_sha256, centavos } : null;
    return { ...c, clave: normalizarEtiqueta(c.etiqueta), base };
  });
}

export function ver(rutas, { hoy = hoyLocal() } = {}) {
  const l = leerSaldos(rutaDeSaldos(rutas));
  if (!l.ok) return l;
  let db;
  try {
    db = abrirLedgerLectura(rutas.db);
    const cuentas = basesDelLibro(db, [
      ...leerTarjetas(db).map((c) => ({ entidad: 'tarjeta', etiqueta: c.etiqueta, institucion: c.institucion })),
      ...leerCuentas(db).map((c) => ({ entidad: 'cuenta', etiqueta: c.etiqueta, institucion: c.institucion })),
    ]);
    // Foto lógica leída en esta apertura: incluye WAL y no depende del hash del archivo principal.
    const base = shaDeTexto(estable(cuentas));
    const cobertura = rutas.raiz ? mapaDesdeDisco({ raiz: rutas.raiz, dbPath: rutas.db, hoy, medirLegibilidad: false })?.cobertura : null;
    return { ok: true, rutas, hoy, cuentas, registro: l.registro, sha: l.sha, base,
      cobertura: declararCobertura({ cobertura }).frase };
  } catch { return negativa('saldo-ilegible'); }
  finally { db?.close(); }
}

export function simular(est, pedido = {}) {
  if (!est?.ok) return negativa('saldo-ilegible');
  const cuenta = cuentaDeSaldo(est, pedido);
  if (!cuenta) return negativa('cuenta-no-esta');
  const c = capturaDeSaldo(pedido, { ...cuenta, hoy: est.hoy });
  if (!c.ok) return c;
  const observacion = { ...c.observacion, base: cuenta.base };
  const puente = puenteDeSaldo(observacion, cuenta.base);
  return armarPlan({ accion: 'saldo-hoy.guardar', firma: { observacion, base: est.base, registro: est.sha },
    est, observacion, puente });
}

export const cuentaDeSaldo = (est, pedido) => est.cuentas.find((c) => c.entidad === pedido.entidad
  && normalizarEtiqueta(c.etiqueta) === normalizarEtiqueta(pedido.etiqueta ?? '')) ?? null;

export function aplicar(plan, { token, quien = 'titular:mac', via = 'app-local' } = {}) {
  if (!plan?.ok || plan.accion !== 'saldo-hoy.guardar') return negativa('plan-invalido');
  if (token !== plan.token) return negativa('simulacion-caducada');
  const rutas = plan.est.rutas;
  const ruta = rutaDeSaldos(rutas);
  return conEscritura([ruta, rutas.db], { db: rutas.db, quien, via, acto: 'saldo.guardar', entidad: plan.observacion.entidad }, () => {
    const actual = ver(rutas, { hoy: plan.est.hoy });
    if (!actual.ok) return actual;
    if (actual.sha !== plan.est.sha || actual.base !== plan.est.base) return negativa('simulacion-caducada');
    const autor = autorDeEscritura({ quien, via, acto: 'saldo.guardar' });
    const registro = { formato: 1, observaciones: [...actual.registro.observaciones, { ...plan.observacion,
      id: actual.registro.observaciones.length + 1, autor: `${autor.quien}:${autor.dispositivo}`, capturado_en: new Date().toISOString() }] };
    if (!validarRegistroSaldos(registro)) return negativa('saldo-invalido');
    const esperado = escribirJsonPrivado(ruta, registro);
    const post = leerSaldos(ruta);
    if (!post.ok || post.sha !== esperado) return negativa('saldo-ilegible');
    return { ok: true, observacion: registro.observaciones.at(-1), puente: plan.puente };
  });
}

export const saldoHoy = Object.freeze({ ver, simular, aplicar });
