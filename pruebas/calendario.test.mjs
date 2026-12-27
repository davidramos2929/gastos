import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const mov = (id, tipo, importe, fecha, categoriaId = 'super') => ({ id, tipo, importe, fecha, categoriaId, comercio: '', creado: 1 });
const estado = {
  ...L.estadoInicial(),
  movimientos: [
    mov('a', 'gasto', 1000, '2026-12-25'),
    mov('b', 'gasto', 250, '2026-12-25'),
    mov('c', 'ingreso', 185000, '2026-12-25', 'nomina'),
    mov('d', 'gasto', 700, '2027-01-01'),
  ],
  traspasos: [{ id: 't', fecha: '2026-12-25', importe: 20000, origen: 'x', destino: 'y', dePrincipal: true, esAhorro: false }],
  ahorros: { '2026-12': 30000 },
  fijos: [{ id: 'f', nombre: 'x', importe: 999, categoriaId: 'ocio', dia: 31, activo: true, siguiente: '2026-12' },
    { id: 'p', nombre: 'en pausa', importe: 5, categoriaId: 'ocio', dia: 5, activo: false, siguiente: '2026-12' }],
};

test('cada cosa sale en su fecha real y los traspasos no suman', () => {
  const d = L.calendario(estado, '2026-12', '2026-12-26').dias[24];
  assert.deepEqual([d.gastado, d.ingresado, d.traspasado], [1250, 185000, 20000]);
  assert.deepEqual([d.movimientos.length, d.traspasos.length], [3, 1]);
  const enero = L.calendario(estado, '2027-01', '2026-12-26').dias;
  assert.equal(enero.reduce((s, x) => s + x.ingresado, 0), 0);
  assert.equal(enero[0].gastado, 700);
});

test('las semanas empiezan en lunes', () => {
  // 1/2/2027 es lunes; 1/11/2026 es domingo.
  assert.equal(L.calendario(estado, '2027-02', '2026-12-26').huecos, 0);
  assert.equal(L.calendario(estado, '2026-11', '2026-12-26').huecos, 6);
  assert.equal(L.calendario(estado, '2027-02', '2026-12-26').dias.length, 28);
});

test('los gastos fijos por cobrar salen en su día, sin sumar, y no en meses pasados', () => {
  const feb = L.calendario(estado, '2027-02', '2026-12-26').dias;
  assert.equal(feb[27].porCobrar.length, 1);
  assert.equal(feb[27].gastado, 0);
  assert.equal(feb[4].porCobrar.length, 0);
  assert.ok(L.calendario(estado, '2026-12', '2027-01-02').dias.every((d) => !d.porCobrar.length));
});
