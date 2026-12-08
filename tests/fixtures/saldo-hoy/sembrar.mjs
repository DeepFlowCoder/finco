// Todo inventado; jamás usa defaults de la Mac del capitán.
import { join } from 'node:path';
import { sembrarHogar } from '../tablero-hogar/sembrar.mjs';
import { openLedger, insertEstado, upsertAsercion } from '../../../scripts/lib/ledger.mjs';
export async function sembrarSaldoHoy(dir, raiz) {
  const dbPath = join(dir, 'base_datos', 'ledger.sqlite');
  await sembrarHogar(dbPath, { raiz });
  const db = openLedger(dbPath);
  try {
    db.prepare("UPDATE asercion_saldo SET fuente='documento'").run();
    db.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, sesion_id) VALUES (?,?,?,?)").run('Débito sintético', 'banco-sint-debito', 900000, 's1');
    const sha = 'e'.repeat(64);
    insertEstado(db, { institucion: 'banco-sint-debito', periodo: '2026-09', archivo: 'sintetico.pdf', origen_sha256: sha, formato: 'pdf', ingerido_en: '2026-10-01T00:00:00Z' });
    upsertAsercion(db, { institucion: 'banco-sint-debito', periodo: '2026-09', convencion: 'activo',
      saldo_anterior_centavos: 900000, saldo_cierre_centavos: 900000, origen_sha256: sha, fuente: 'documento', creada_en: '2026-10-01T00:00:00Z' });
  } finally { db.close(); }
  return { db: dbPath, taxonomia: join(raiz, 'taxonomy.json'), local: join(dir, 'categorizacion-local.json'),
    store: join(dir, 'reclasificaciones.json'), sesion: join(dir, 'categorizacion-grupos.json'), sesiones: join(dir, 'onboarding/sesiones.jsonl'),
    saldosHoy: join(dir, 'saldos-hoy.json') };
}
export const pedidoSinteticoSaldo = (extra = {}) => ({ entidad: 'tarjeta', etiqueta: 'Alfa sint', fecha: '2026-10-06', moneda: 'MXN',
  tipo: 'deuda-total', saldo: '10100.00', pendientes: 'excluidos', alcance: 'equivalente', tratamiento: 'conocido',
  fecha_corte: '2026-09-30', moneda_corte: 'MXN', 'c.pagos': '800', 'c.devoluciones': '0', 'c.intereses': '100', 'c.comisiones': '0', 'c.otros_aumentos': '0', ...extra });
