import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

test('la evolución usa las mismas cifras que el resumen de cada mes, también al cambiar de año', () => {
  const e = {
    ...L.estadoInicial(),
    movimientos: [{ id: 'a', tipo: 'gasto', importe: 1000, fecha: '2026-11-05', categoriaId: 'super', comercio: '', creado: 1 }],
    ahorros: { '2026-10': 30000 },
    fijos: [{ id: 'f', nombre: 'x', importe: 500, categoriaId: 'casa', dia: 28, activo: true, siguiente: '2026-12' }],
  };
  const meses = L.evolucion(e, '2027-02', '2026-12-26');
  assert.deepEqual(meses.map((m) => m.mes), ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
  for (const m of meses) {
    const p = L.presupuesto(e, m.mes, '2026-12-26');
    assert.deepEqual([m.gastos, m.ahorro], [p.fijos + p.resto, p.ahorro]);
  }
  assert.deepEqual(meses.slice(0, 4).map((m) => [m.gastos, m.ahorro]), [[0, 0], [0, 30000], [1000, 30000], [500, 30000]]);
});
