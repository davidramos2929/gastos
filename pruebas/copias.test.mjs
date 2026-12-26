import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const fijo = (mas = {}) => ({ id: 'a', nombre: 'Recibo Inventado', importe: 100, categoriaId: 'casa', dia: 1, activo: true, siguiente: '2026-12', ...mas });
const copia = (mas) => L.crearCopia({ ...L.estadoInicial(), ...mas });

test('rechaza fechas sin sentido', () => {
  for (const mas of [{ ultimaCopia: 'zzz' }, { ultimaCopia: 5 }, { ultimaCopia: '2026-02-30T10:00:00.000Z' },
    { ultimaCopia: '2026-12-01T99:00:00Z' }, { avisoDesde: 'ayer' }, { avisoCerrado: '2026-13-01' }]) {
    assert.throws(() => L.leerCopia(copia(mas)), /fecha dañada/, JSON.stringify(mas));
  }
});

test('rechaza gastos fijos de fechas imposibles o en cantidad absurda', () => {
  assert.throws(() => L.leerCopia(copia({ fijos: [fijo({ siguiente: '1900-01' })] })), /gasto fijo/);
  const muchos = Array.from({ length: 501 }, (_, i) => fijo({ id: `f${i}` }));
  assert.throws(() => L.leerCopia(copia({ fijos: muchos })), /gastos fijos/);
});

test('acepta las fechas que escribe la app, también un gasto fijo pausado hace tiempo', () => {
  L.leerCopia(copia({ ultimaCopia: new Date().toISOString(), avisoDesde: '2026-12-26', avisoCerrado: '2027-02-01' }));
  L.leerCopia(copia({ ultimaCopia: null, fijos: [fijo({ activo: false }), fijo({ id: 'b', siguiente: '2040-01' })] }));
});
