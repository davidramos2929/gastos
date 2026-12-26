import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const mov = (id, tipo, importe, fecha, categoriaId = tipo === 'gasto' ? 'super' : 'nomina') =>
  ({ id, tipo, importe, fecha, categoriaId, comercio: '', creado: 1 });
const con = (mas) => ({ ...L.estadoInicial(), ...mas });
const p = (e, mes, hoy = '2026-12-26') => L.presupuesto(e, mes, hoy);

test('la nómina desde el día 20 cuenta para el mes siguiente; otros ingresos no', () => {
  const e = con({ movimientos: [mov('a', 'ingreso', 100, '2026-12-19'), mov('b', 'ingreso', 200, '2026-12-20'),
    mov('c', 'ingreso', 400, '2026-12-25'), mov('d', 'ingreso', 7, '2026-12-25', 'otrosi')] });
  assert.equal(p(e, '2026-12').ingresos, 107);
  assert.equal(p(e, '2027-01').ingresos, 600);
});

test('cada mes empieza de cero', () => {
  const e = con({ movimientos: [mov('a', 'ingreso', 100000, '2026-11-01'), mov('b', 'gasto', 300, '2026-12-05')] });
  assert.equal(p(e, '2026-12').disponible, -300);
});

test('un gasto fijo se resta desde el día 1 y no dos veces al apuntarse', () => {
  const spotify = { id: 's', nombre: 'Spotify', importe: 999, categoriaId: 'ocio', dia: 25, activo: true, siguiente: '2026-12' };
  const e = con({ fijos: [spotify] });
  assert.deepEqual([p(e, '2026-12', '2026-12-01').fijos, p(e, '2026-12', '2026-12-01').fijosPendientes], [999, 999]);
  L.apuntarFijos(e, '2026-12-25');
  assert.deepEqual([p(e, '2026-12').fijos, p(e, '2026-12').fijosPendientes, p(e, '2026-12').disponible], [999, 0, -999]);
  assert.equal(p(e, '2027-01').fijosPendientes, 999);
  e.movimientos = []; // Borrado a mano: no vuelve a contar.
  assert.equal(p(e, '2026-12').fijos, 0);
  e.fijos[0].activo = false;
  assert.equal(p(e, '2027-01').fijos, 0);
});

test('solo restan los traspasos de la principal, y el ahorro no se resta dos veces', () => {
  const t = (id, importe, origen, destino, mas = {}) =>
    ({ id, fecha: '2026-12-10', importe, origen, destino, esAhorro: false, dePrincipal: origen === 'A', creado: 1, ...mas });
  const e = con({ principal: 'A', ahorros: { '2026-12': 30000 },
    traspasos: [t('1', 20000, 'A', 'B'), t('2', 10000, 'B', 'C')] });
  assert.deepEqual([p(e, '2026-12').traspasos, p(e, '2026-12').ahorro, p(e, '2026-12').disponible], [20000, 30000, -50000]);
  e.traspasos.push(t('3', 30000, 'A', 'C', { esAhorro: true }));
  assert.equal(p(e, '2026-12').disponible, -50000);
  e.traspasos.at(-1).importe = 35000;
  assert.equal(p(e, '2026-12').disponible, -55000);
});

test('el ahorro se repite y cambiarlo no toca meses anteriores', () => {
  const e = con({ ahorros: { '2026-12': 100, '2027-03': 500 } });
  assert.deepEqual(['2026-11', '2026-12', '2027-02', '2027-03', '2028-01'].map((m) => L.ahorroFijado(e, m)), [0, 100, 100, 500, 500]);
});

test('un traspaso mueve los saldos y se puede deshacer', () => {
  const e = con({ cuentas: [{ id: 'A', importe: 1000 }, { id: 'B', importe: 0 }] });
  const t = { origen: 'A', destino: 'B', importe: 250 };
  L.aplicarTraspaso(e, t, 1, '2026-12-26');
  assert.deepEqual(e.cuentas.map((c) => [c.importe, c.actualizado]), [[750, '2026-12-26'], [250, '2026-12-26']]);
  L.aplicarTraspaso(e, t, -1);
  assert.deepEqual(e.cuentas.map((c) => c.importe), [1000, 0]);
});

test('la copia guarda lo nuevo; una antigua se importa sin ello', () => {
  const e = con({ principal: 'A', ahorros: { '2026-12': 100 },
    traspasos: [{ id: '1', fecha: '2026-12-01', importe: 5, origen: 'A', destino: 'B', esAhorro: false, dePrincipal: true, creado: 1 }] });
  const leida = L.leerCopia(L.crearCopia(e));
  assert.deepEqual([leida.principal, leida.ahorros, leida.traspasos], [e.principal, e.ahorros, e.traspasos]);
  const antigua = con({});
  delete antigua.principal; delete antigua.ahorros; delete antigua.traspasos;
  const vieja = L.leerCopia(L.crearCopia(antigua));
  assert.deepEqual([vieja.principal, vieja.ahorros, vieja.traspasos], [null, {}, []]);
  for (const mal of [{ principal: 3 }, { ahorros: { '2026-12': -1 } }, { traspasos: [{ ...e.traspasos[0], destino: 'A' }] }]) {
    assert.throws(() => L.leerCopia(L.crearCopia({ ...e, ...mal })));
  }
});
