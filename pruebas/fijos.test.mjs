import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const fijo = (mas = {}) => ({
  id: 'a', nombre: 'Alquiler Inventado', importe: 50000, categoriaId: 'casa', dia: 31,
  activo: true, siguiente: '2026-11', ...mas,
});
const con = (...fijos) => ({ ...L.estadoInicial(), fijos });
const fechas = (e) => e.movimientos.map((m) => m.fecha);

test('apunta los meses que faltan, con el último día cuando no existe el 31', () => {
  const e = con(fijo());
  assert.equal(L.apuntarFijos(e, '2027-03-01'), 4);
  assert.deepEqual(fechas(e), ['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28']);
  assert.equal(L.fechaEnMes('2028-02', 30), '2028-02-29');
});

test('no duplica y lo borrado no vuelve', () => {
  const e = con(fijo());
  L.apuntarFijos(e, '2026-12-31');
  assert.equal(L.apuntarFijos(e, '2026-12-31'), 0);
  e.movimientos = [];
  assert.equal(L.apuntarFijos(e, '2027-01-30'), 0);
  assert.equal(L.apuntarFijos(e, '2027-01-31'), 1);
});

test('pausado no apunta; al crear no hay meses anteriores', () => {
  assert.equal(L.apuntarFijos(con(fijo({ activo: false })), '2027-05-01'), 0);
  assert.equal(L.primerMes(1, '2026-12-26'), '2027-01');
  assert.equal(L.primerMes(26, '2026-12-26'), '2026-12');
  assert.equal(L.primerMes(31, '2027-02-28'), '2027-02');
});

test('la copia incluye los gastos fijos; una antigua se importa sin ellos', () => {
  assert.deepEqual(L.leerCopia(L.crearCopia(con(fijo()))).fijos, [fijo()]);
  const antigua = L.estadoInicial();
  delete antigua.fijos;
  assert.deepEqual(L.leerCopia(L.crearCopia(antigua)).fijos, []);
  for (const mal of [{ dia: 32 }, { importe: 0 }, { categoriaId: 'nomina' }, { siguiente: '2026-13' }]) {
    assert.throws(() => L.leerCopia(L.crearCopia(con(fijo(mal)))), /gasto fijo/);
  }
});
