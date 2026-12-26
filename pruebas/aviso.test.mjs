import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const con = (mas) => ({ ...L.estadoInicial(), saldoInicial: 100, avisoDesde: '2026-01-01', ...mas });

test('sin ninguna copia: avisa pasados 30 días desde la versión nueva', () => {
  assert.equal(L.avisoCopia(con(), '2026-01-31'), false);
  assert.equal(L.avisoCopia(con(), '2026-02-01'), true);
});

test('con copia cuenta desde ella, también al cambiar la hora de verano', () => {
  const e = con({ ultimaCopia: '2026-03-15T12:00:00.000Z' });
  assert.equal(L.avisoCopia(e, '2026-04-14'), false);
  assert.equal(L.avisoCopia(e, '2026-04-15'), true);
});

test('cerrado, vuelve a los 7 días', () => {
  const e = con({ avisoCerrado: '2026-03-01' });
  assert.equal(L.avisoCopia(e, '2026-03-07'), false);
  assert.equal(L.avisoCopia(e, '2026-03-08'), true);
});

test('sin datos no avisa', () => {
  assert.equal(L.avisoCopia(con({ saldoInicial: 0 }), '2027-01-01'), false);
});
