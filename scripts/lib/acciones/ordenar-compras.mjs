// PP2: una puerta de lectura; PP1 cuenta y la sesión existente agrupa. Sin otro motor.
import { pendientesDeClasificacion } from '../pendientes-clasificacion.mjs';
import { agruparResiduo } from '../grupos-residuo.mjs';
import { grupos } from './grupos.mjs';

export function ordenarCompras(insumos, mes) {
  if (!insumos) return { mes, cobertura: null, grupos: null };
  const sesion = grupos.ver(insumos);
  const cobertura = pendientesDeClasificacion({ filas: sesion.filas, sinCategoria: insumos.tax.sin_categoria });
  const delMes = cobertura.meses.find((m) => m.mes === mes);
  const agrupados = agruparResiduo({ filas: sesion.filas.filter((f) => f.fecha.startsWith(mes)), tax: insumos.tax,
    partidos: new Set(insumos.sesion.partidos) });
  return { mes,
    cobertura: delMes ? { movimientos: delMes.movimientos, por_ordenar: delMes.sin_categoria,
      pct: 100 - delMes.pct } : null,
    grupos: delMes ? agrupados.grupos
      .map((g) => ({ nombre: g.clave ?? 'Movimientos con el mismo importe', n: g.filas.length })) : null,
  };
}
