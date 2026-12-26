import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const mov = (id, importe, fecha, categoriaId) => ({ id, tipo: 'gasto', importe, fecha, categoriaId, comercio: '', creado: 1 });
const nuevo = (mas) => ({
  ...L.estadoInicial(),
  movimientos: [{ id: 'n', tipo: 'ingreso', importe: 100000, fecha: '2026-11-25', categoriaId: 'nomina', comercio: '', creado: 1 }],
  ...mas,
});
const ver = (e, mes = '2026-12') => L.limitesDelMes(e, mes, '2026-12-26');
const fila = (e, id, mes) => ver(e, mes).filas.find((f) => f.id === id);
const paso = (importe, origen = 'super', destino = 'ocio', id = 'p') => ({ id, mes: '2026-12', origen, destino, importe });
const conDos = () => {
  const e = nuevo();
  L.ponerLimite(e, 'super', '2026-12', 20000);
  L.ponerLimite(e, 'ocio', '2026-12', 5000);
  return e;
};

test('el límite se repite cada mes y no cambia los meses anteriores', () => {
  const e = conDos();
  assert.equal(fila(e, 'super', '2027-03').limite, 20000);
  L.ponerLimite(e, 'super', '2027-02', 30000);
  assert.deepEqual([fila(e, 'super', '2027-01').limite, fila(e, 'super', '2027-05').limite], [20000, 30000]);
  assert.equal(fila(e, 'super', '2026-11'), undefined);
});

test('los gastos fijos no gastan límite y sin asignar cuadra, también al pasarse', () => {
  const e = conDos();
  e.movimientos.push(mov('a', 3000, '2026-12-05', 'super'), mov('fijo-x-2026-12', 999, '2026-12-05', 'ocio'),
    mov('b', 1000, '2026-12-06', 'otros'));
  assert.deepEqual([fila(e, 'super').gastado, fila(e, 'ocio').gastado], [3000, 0]);
  assert.equal(ver(e).sinAsignar, 100000 - 999 - 20000 - 5000 - 1000);
  e.movimientos.push(mov('c', 6000, '2026-12-07', 'ocio')); // 10 € por encima
  assert.equal(fila(e, 'ocio').queda, -1000);
  assert.equal(ver(e).sinAsignar, 100000 - 999 - 20000 - 5000 - 1000 - 1000);
});

test('pasar dinero vale solo ese mes y no cambia sin asignar', () => {
  const e = conDos();
  const antes = ver(e).sinAsignar;
  assert.equal(L.pasarDinero(e, paso(5000)), true);
  assert.deepEqual([fila(e, 'super').limite, fila(e, 'ocio').limite], [15000, 10000]);
  assert.equal(ver(e).sinAsignar, antes);
  assert.equal(fila(e, 'ocio', '2027-01').limite, 5000);
});

test('no se pasa más de lo que queda ni se baja un límite por debajo de lo pasado', () => {
  const e = conDos();
  e.movimientos.push(mov('a', 18000, '2026-12-05', 'super'));
  assert.equal(L.pasarDinero(e, paso(2001)), false);
  assert.equal(L.pasarDinero(e, paso(2000)), true);
  assert.equal(L.ponerLimite(e, 'super', '2026-12', 1000), false);
  assert.equal(L.limiteBase(e, 'super', '2026-12'), 20000);
  assert.equal(L.ponerLimite(e, 'super', '2026-12', 0), true); // Quitarlo deshace sus cambios.
  assert.deepEqual([e.pasos, fila(e, 'ocio').limite], [[], 5000]);
});

test('no se deshace un cambio si ese dinero ya se pasó a otra categoría', () => {
  const e = conDos();
  L.ponerLimite(e, 'compras', '2026-12', 1000);
  L.pasarDinero(e, paso(5000, 'super', 'ocio', '1'));
  L.pasarDinero(e, paso(10000, 'ocio', 'compras', '2'));
  assert.equal(L.deshacerPaso(e, '1'), false);
  assert.equal(L.deshacerPaso(e, '2'), true);
  assert.equal(L.deshacerPaso(e, '1'), true);
});

test('las copias guardan los límites, las antiguas se importan y las dañadas no', () => {
  const e = conDos();
  L.pasarDinero(e, paso(100));
  const vuelta = L.leerCopia(L.crearCopia(e));
  assert.deepEqual([vuelta.limites, vuelta.pasos], [e.limites, e.pasos]);
  const vieja = nuevo();
  delete vieja.limites;
  delete vieja.pasos;
  assert.deepEqual([L.leerCopia(L.crearCopia(vieja)).limites, L.leerCopia(L.crearCopia(vieja)).pasos], [{}, []]);
  assert.throws(() => L.leerCopia(L.crearCopia({ ...e, limites: { super: { '2026-13': 1 } } })), /límites/);
  assert.throws(() => L.leerCopia(L.crearCopia({ ...e, pasos: [paso(-1)] })), /categorías/);
});
