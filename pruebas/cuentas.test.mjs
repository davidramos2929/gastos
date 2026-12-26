import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const cuenta = (mas = {}) => ({ id: 'a', banco: 'Banco Inventado', importe: 100000, nota: 'ahorros', actualizado: '2026-12-01', ...mas });
const con = (...cuentas) => ({ ...L.estadoInicial(), cuentas });

test('el total suma las cuentas, también negativas, y no toca "Dinero disponible"', () => {
  const e = con(cuenta(), cuenta({ id: 'b', importe: -2550 }));
  assert.equal(L.totalCuentas(e.cuentas), 97450);
  assert.equal(L.totalCuentas(undefined), 0);
  assert.equal(L.presupuesto(e, '2026-12').disponible, 0);
});

test('las cuentas van en la copia; una antigua se importa sin ellas', () => {
  assert.deepEqual(L.leerCopia(L.crearCopia(con(cuenta()))).cuentas, [cuenta()]);
  const antigua = L.estadoInicial();
  delete antigua.cuentas;
  assert.deepEqual(L.leerCopia(L.crearCopia(antigua)).cuentas, []);
  for (const mal of [{ banco: '' }, { importe: 1.5 }, { nota: null }, { actualizado: '2026-02-30' }]) {
    assert.throws(() => L.leerCopia(L.crearCopia(con(cuenta(mal)))), /cuenta dañada/);
  }
});

test('tener una cuenta cuenta como datos para el aviso de copia', () => {
  assert.equal(L.avisoCopia({ ...con(cuenta()), avisoDesde: '2026-01-01' }, '2026-03-01'), true);
});
