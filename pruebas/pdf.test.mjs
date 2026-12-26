import test from 'node:test';
import assert from 'node:assert/strict';
import { aWinAnsi, crearPdfMes } from '../docs/pdf.js';
import { estadoInicial } from '../docs/logic.js';

const leer = (bytes) => Buffer.from(bytes).toString('latin1');

test('el texto conserva acentos y euro, y quita emojis', () => {
  assert.equal(aWinAnsi('🛒 Panadería Ñu 5 €'), 'Panadería Ñu 5 \x80');
  assert.equal(aWinAnsi('Café 東京'), 'Café ??');
});

test('PDF del mes: totales, categorías, varias páginas y tabla de posiciones correcta', () => {
  const e = estadoInicial();
  e.movimientos = Array.from({ length: 90 }, (_, i) => ({
    id: `m${i}`, tipo: 'gasto', importe: 1000, categoriaId: 'super', comercio: `Tienda (${i}) \\ x`,
    fecha: '2026-12-05', creado: i,
  }));
  e.movimientos.push({ id: 'n', tipo: 'ingreso', importe: 200000, categoriaId: 'nomina', comercio: '', fecha: '2026-12-01' });
  e.movimientos.push({ id: 'o', tipo: 'gasto', importe: 777, categoriaId: 'ocio', comercio: 'Otro mes', fecha: '2026-11-30' });
  const pdf = leer(crearPdfMes(e, '2026-12', '2026-12-31'));
  assert.ok(pdf.startsWith('%PDF-1.4') && pdf.endsWith('%%EOF\n'));
  for (const t of ['(Resumen de diciembre 2026)', '(900,00\xa0\x80)', '(1.100,00\xa0\x80)', '(Movimientos \\(91\\))', 'Tienda \\(89\\) \\\\ x']) {
    assert.ok(pdf.includes(t), t);
  }
  assert.ok(!pdf.includes('Otro mes'));
  assert.ok(Number(pdf.match(/\/Count (\d+)/)[1]) >= 2);
  const tabla = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.ok(pdf.startsWith('xref', tabla));
  [...pdf.slice(tabla).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) =>
    assert.ok(pdf.startsWith(`${i + 1} 0 obj`, Number(m[1]))));
});

test('PDF de un mes vacío', () => {
  const pdf = leer(crearPdfMes(estadoInicial(), '2026-01'));
  assert.ok(pdf.includes('No hay movimientos este mes.'));
});
