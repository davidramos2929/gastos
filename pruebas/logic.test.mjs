import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

test('importes con coma decimal', () => {
  assert.equal(L.leerImporte('12,5'), 1250);
  assert.equal(L.leerImporte('1.234,56'), 123456);
  assert.equal(L.leerImporte('1.234'), 123400);
  assert.equal(L.leerImporte('12.50'), 1250);
  assert.equal(L.leerImporte(',99'), 99);
  assert.equal(L.leerImporte('0,29'), 29);
  for (const malo of ['', ',', 'abc', '12,345', '1,2,3', '-5', '1.23,4']) {
    assert.equal(L.leerImporte(malo), null, malo);
  }
  assert.equal(L.leerImporte('-20,10', { permitirNegativo: true }), -2010);
});

test('formato en euros y fechas', () => {
  assert.equal(L.euros(123456).replace(/\s/g, ' '), '1.234,56 €');
  assert.equal(L.importeEditable(123450), '1234,50');
  assert.equal(L.fechaEs('2026-03-05'), '05/03/2026');
  assert.equal(L.fechaValida('2026-02-29'), false);
  assert.equal(L.moverMes('2026-01', -1), '2025-12');
  assert.equal(L.moverMes('2026-12', 1), '2027-01');
});

const mov = (id, tipo, importe, categoriaId, fecha, comercio = '') =>
  ({ id, tipo, importe, categoriaId, fecha, comercio, creado: 0 });

function ejemplo() {
  const e = L.estadoInicial();
  e.saldoInicial = 10000;
  e.movimientos = [
    mov('1', 'ingreso', 100000, 'nomina', '2026-12-01'),
    mov('2', 'gasto', 3000, 'super', '2026-12-02', 'Súper Inventado'),
    mov('3', 'gasto', 1000, 'resta', '2026-12-03', 'Bar Ficticio'),
    mov('4', 'gasto', 500, 'super', '2026-11-30', 'Súper Inventado'),
    mov('5', 'gasto', 2000, 'casa', '2027-01-05'),
  ];
  return e;
}

test('disponible separa lo futuro', () => {
  assert.deepEqual(L.disponible(ejemplo(), '2026-12-26'), { actual: 105500, futuro: -2000 });
});

test('resumen del mes', () => {
  const r = L.resumenMes(ejemplo(), '2026-12');
  assert.equal(r.ingresos, 100000);
  assert.equal(r.gastos, 4000);
  assert.deepEqual(r.categorias.map((c) => [c.id, c.total, c.parte]),
    [['super', 3000, 0.75], ['resta', 1000, 0.25]]);
});

test('comercios recientes sin repetir', () => {
  assert.deepEqual(L.comerciosRecientes(ejemplo(), 'gasto').map((c) => c.comercio),
    ['Bar Ficticio', 'Súper Inventado']);
  assert.equal(L.comerciosRecientes(ejemplo(), 'gasto', 'súp').length, 1);
});

test('copia: ida y vuelta, y rechazo de archivos dañados', () => {
  const e = ejemplo();
  assert.deepEqual(L.leerCopia(L.crearCopia(e)), e);
  assert.throws(() => L.leerCopia('hola'), /no es una copia/);
  assert.throws(() => L.leerCopia('{"app":"otra"}'), /no es una copia/);
  const rota = ejemplo();
  rota.movimientos[0].categoriaId = 'no-existe';
  assert.throws(() => L.leerCopia(L.crearCopia(rota)), /movimiento dañado/);
});
