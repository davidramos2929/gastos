import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const cuenta = (id, importe) => ({ id, banco: `Banco ${id}`, importe, nota: 'x', actualizado: '2026-12-01' });

test('guarda solo el mes en curso, sin rellenar ni cambiar los pasados', () => {
  const e = { ...L.estadoInicial(), cuentas: [cuenta('a', 1000)] };
  assert.equal(L.anotarPatrimonio(e, '2026-12-27'), true);
  assert.equal(L.anotarPatrimonio(e, '2026-12-28'), false);
  e.cuentas = [cuenta('a', 3000), cuenta('b', -500)];
  L.anotarPatrimonio(e, '2027-03-02');
  assert.deepEqual(Object.keys(e.historial), ['2026-12', '2027-03']);
  assert.equal(e.historial['2026-12'][0].importe, 1000);
  const filas = L.patrimonio(e, '2027-03-02');
  assert.deepEqual(filas.map((f) => [f.mes, f.total, f.cambio]),
    [['2026-12', 1000, null], ['2027-01', null, null], ['2027-02', null, null], ['2027-03', 2500, null]]);
  L.anotarPatrimonio(e, '2027-04-01');
  assert.equal(L.patrimonio(e, '2027-04-01').at(-1).cambio, 0);
});

test('sin cuentas no se guarda nada, y se ven como mucho 12 meses guardados', () => {
  const e = L.estadoInicial();
  assert.equal(L.anotarPatrimonio(e, '2026-12-27'), false);
  assert.deepEqual(L.patrimonio(e), []);
  e.cuentas = [cuenta('a', 100)];
  for (let i = 0; i < 15; i++) L.anotarPatrimonio(e, `${L.moverMes('2027-01', i)}-05`);
  assert.equal(L.patrimonio(e, '2028-03-05').length, 12);
  e.cuentas = [];
  L.anotarPatrimonio(e, '2028-03-06');
  assert.equal(e.historial['2028-03'], undefined);
  assert.ok(e.historial['2028-02']);
});

test('el historial va en la copia; las antiguas se importan y las dañadas no', () => {
  const e = { ...L.estadoInicial(), cuentas: [cuenta('a', 100)] };
  L.anotarPatrimonio(e, '2026-12-27');
  const copia = (datos) => JSON.stringify({ app: 'gastos', datos });
  assert.deepEqual(L.leerCopia(copia(e)).historial, e.historial);
  const { historial, ...antigua } = e;
  assert.deepEqual(L.leerCopia(copia(antigua)).historial, {});
  for (const mala of [[], { 'x': [] }, { '2026-12': [{ id: 'a' }] }, { '2026-12': 5 }]) {
    assert.throws(() => L.leerCopia(copia({ ...e, historial: mala })), /historial/);
  }
});
