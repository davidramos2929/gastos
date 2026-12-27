import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const mov = (id, tipo, importe, fecha, categoriaId = 'super') => ({ id, tipo, importe, fecha, categoriaId, comercio: '', creado: 1 });
const estado = {
  ...L.estadoInicial(),
  movimientos: [
    mov('n', 'ingreso', 185000, '2026-11-25', 'nomina'),
    mov('a', 'gasto', 3000, '2026-11-03'),
    mov('fijo-x-2026-12', 'gasto', 65000, '2026-12-01', 'casa'),
    mov('b', 'gasto', 100, '2026-12-02'), mov('c', 'gasto', 900, '2026-12-03'),
    mov('d', 'gasto', 500, '2026-12-04'), mov('e', 'gasto', 700, '2026-12-05'),
  ],
  limites: { super: { '2026-11': 2000 } },
  ahorros: { '2026-09': 10000 },
};

test('las cifras son las del resumen y los fijos no salen entre los 3 más grandes', () => {
  const b = L.balance(estado, '2026-12', '2026-12-27');
  const p = L.presupuesto(estado, '2026-12', '2026-12-27');
  assert.deepEqual(b.actual, { sobrado: p.disponible, ingresos: 185000, gastos: p.fijos + p.resto, ahorro: 10000, traspasos: 0 });
  assert.deepEqual(b.mayores.map((m) => m.id), ['c', 'e', 'd']);
  assert.equal(b.anterior.gastos, 3000);
  assert.equal(b.enCurso, true);
  assert.equal(b.limites[0].queda, 2000 - 2200);
});

test('sin movimientos ni traspasos no hay balance ni comparación', () => {
  // El ahorro fijado, que se repite solo, no cuenta como datos.
  assert.equal(L.balance(estado, '2026-10', '2026-12-27'), null);
  assert.equal(L.balance(estado, '2026-11', '2026-12-27').anterior, null);
});
