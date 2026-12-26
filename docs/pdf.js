// Crea el PDF del resumen de un mes en el propio dispositivo, sin librerías.
// Usa las letras Helvetica que trae cualquier lector de PDF: no admiten emojis.
import { euros, fechaEs, isoLocal, mesDe, nombreMes, ordenados, presupuesto, resumenMes } from './logic.js';

const ANCHO = 595; // A4 en puntos.
const ALTO = 842;
const MARGEN = 48;
const DERECHA = ANCHO - MARGEN;
const PIE = 64; // Por debajo solo va el número de página.

// Anchos de Helvetica (milésimas del tamaño) para los caracteres 32 a 126.
const ANCHOS = ('278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 '
  + '556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 '
  + '667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 '
  + '278 278 278 469 556 333 '
  + '556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 '
  + '334 260 334 584').split(' ').map(Number);

// Caracteres de WinAnsi que no coinciden con su número Unicode.
const ESPECIALES = {
  '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, 'Š': 0x8a, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92,
  '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99, 'š': 0x9a, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
  '−': 0x96,
};

/** Texto -> un carácter por byte WinAnsi. Quita emojis; lo que no exista sale como "?". */
export function aWinAnsi(texto) {
  const sinEmojis = String(texto).normalize('NFC')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]/gu, '')
    .replace(/[\t\r\n ]+/g, ' ')
    .trim();
  let salida = '';
  for (const c of sinEmojis) {
    const n = c.codePointAt(0);
    if ((n >= 32 && n <= 126) || (n >= 160 && n <= 255)) salida += c;
    else if (c in ESPECIALES) salida += String.fromCharCode(ESPECIALES[c]);
    else salida += '?';
  }
  return salida;
}

// Anchos de los símbolos que salen en importes, iguales en normal y negrita.
const SIMBOLOS = { '\x80': 556, '\x96': 556, '\xa0': 278, '\x85': 1000 };

function ancho(t, tam) {
  let total = 0;
  for (const c of t) {
    const base = c.normalize('NFD')[0];
    total += SIMBOLOS[c] ?? ANCHOS[base.charCodeAt(0) - 32] ?? 556;
  }
  return (total * tam) / 1000;
}

function recortar(t, maximo, tam) {
  if (ancho(t, tam) <= maximo) return t;
  let corto = t;
  while (corto && ancho(`${corto}\x85`, tam) > maximo) corto = corto.slice(0, -1);
  return `${corto.trimEnd()}\x85`;
}

const n2 = (n) => Number(n.toFixed(2));
const rgb = (hex) => [1, 3, 5].map((i) => n2(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
const GRIS = '#5d6b66';
const NEGRO = '#14201c';

export function crearPdfMes(estado, mes, hoy = isoLocal()) {
  const r = resumenMes(estado, mes);
  const categoria = new Map(estado.categorias.map((c) => [c.id, c]));
  // Del día 1 en adelante, como un extracto.
  // La nómina cobrada a final del mes anterior sale en este.
  const movimientos = ordenados(estado.movimientos.filter((m) => mesDe(estado, m) === mes)).reverse();
  const p = presupuesto(estado, mes, hoy);
  const banco = (id) => estado.cuentas?.find((c) => c.id === id)?.banco ?? 'Cuenta borrada';
  const traspasos = ordenados((estado.traspasos ?? []).filter((t) => t.fecha.startsWith(mes))).reverse();
  const porcentaje = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 0 });

  const paginas = [];
  let ops;
  let y;
  const paginaNueva = () => { ops = []; paginas.push(ops); y = ALTO - MARGEN; };

  function texto(t, x, base, { tam = 10, negrita = false, color = NEGRO, derecha = false, maximo } = {}) {
    let s = aWinAnsi(t);
    if (maximo) s = recortar(s, maximo, tam);
    // La negrita es algo más ancha; en los importes los anchos coinciden.
    const inicio = derecha ? x - ancho(s, tam) : x;
    const escapado = s.replace(/[\\()]/g, '\\$&');
    ops.push(`BT /${negrita ? 'F2' : 'F1'} ${tam} Tf ${rgb(color)} rg ${n2(inicio)} ${n2(base)} Td (${escapado}) Tj ET`);
  }
  const raya = (base) => ops.push(`0.5 w 0.85 0.87 0.86 RG ${MARGEN} ${n2(base)} m ${DERECHA} ${n2(base)} l S`);
  const caja = (x, base, w, alto, color) => ops.push(`${rgb(color)} rg ${n2(x)} ${n2(base)} ${n2(w)} ${alto} re f`);
  const titulo = (t) => { y -= 30; texto(t, MARGEN, y, { tam: 13, negrita: true }); y -= 8; raya(y); };

  paginaNueva();
  const nombre = nombreMes(mes);
  y -= 16;
  texto(`Resumen de ${nombre}`, MARGEN, y, { tam: 20, negrita: true });
  y -= 18;
  texto(`Generado el ${fechaEs(hoy)}`, MARGEN, y, { color: GRIS });

  y -= 34;
  const menos = (n) => (n ? `−${euros(n)}` : euros(0));
  for (const [etiqueta, valor] of [['Ingresos', euros(p.ingresos)], ['Ahorro', menos(p.ahorro)], ['Traspasos', menos(p.traspasos)],
    [p.fijosPendientes ? `Gastos fijos, por cobrar ${euros(p.fijosPendientes)}` : 'Gastos fijos', menos(p.fijos)],
    ['Resto de gastos', menos(p.resto)], ['Disponible', euros(p.disponible)]]) {
    texto(etiqueta, MARGEN, y, { tam: 12 });
    texto(valor, DERECHA, y, { tam: 12, negrita: true, derecha: true });
    y -= 20;
  }

  if (traspasos.length) {
    titulo(`Traspasos (${traspasos.length})`);
    for (const t of traspasos) {
      if (y - 18 < PIE) paginaNueva();
      y -= 16;
      texto(fechaEs(t.fecha), MARGEN, y);
      texto(`De ${banco(t.origen)} a ${banco(t.destino)}`, 118, y, { maximo: 250 });
      texto(!t.dePrincipal ? 'No resta' : t.esAhorro ? 'Ahorro' : 'Resta', 380, y, { color: GRIS });
      texto(euros(t.importe), DERECHA, y, { derecha: true });
      y -= 5;
      raya(y);
    }
  }

  if (y - 70 < PIE) paginaNueva();
  titulo('Gasto por categoría');
  if (!r.categorias.length) {
    y -= 18;
    texto('No hay gastos este mes.', MARGEN, y, { color: GRIS });
  }
  for (const x of r.categorias) {
    if (y - 30 < PIE) paginaNueva();
    const c = categoria.get(x.id);
    y -= 18;
    texto(c.nombre, MARGEN, y, { maximo: 250 });
    texto(porcentaje.format(x.parte), 380, y, { color: GRIS, derecha: true });
    texto(euros(x.total), DERECHA, y, { derecha: true });
    y -= 8;
    caja(MARGEN, y, DERECHA - MARGEN, 3, '#e3e6e2');
    caja(MARGEN, y, (DERECHA - MARGEN) * x.parte, 3, c.color);
  }

  const cabecera = () => {
    y -= 16;
    for (const [t, x] of [['Fecha', MARGEN], ['Comercio', 118], ['Categoría', 322]]) texto(t, x, y, { tam: 9, color: GRIS });
    texto('Importe', DERECHA, y, { tam: 9, color: GRIS, derecha: true });
    y -= 6;
    raya(y);
  };
  if (y - 90 < PIE) paginaNueva();
  titulo(`Movimientos (${movimientos.length})`);
  if (movimientos.length) cabecera();
  else {
    y -= 18;
    texto('No hay movimientos este mes.', MARGEN, y, { color: GRIS });
  }
  for (const m of movimientos) {
    if (y - 18 < PIE) { paginaNueva(); cabecera(); }
    y -= 16;
    texto(fechaEs(m.fecha), MARGEN, y);
    texto(m.comercio || '—', 118, y, { maximo: 192 });
    texto(categoria.get(m.categoriaId).nombre, 322, y, { maximo: 130 });
    texto(`${m.tipo === 'ingreso' ? '+' : '−'}${euros(m.importe)}`, DERECHA, y, { derecha: true });
    y -= 5;
    raya(y);
  }

  paginas.forEach((p, i) => {
    ops = p;
    texto(`Página ${i + 1} de ${paginas.length}`, DERECHA, 32, { tam: 8, color: GRIS, derecha: true });
  });

  return montar(paginas, `Resumen de ${nombre}`);
}

/** Junta las páginas en un archivo PDF. Cada carácter de la cadena es un byte. */
function montar(paginas, nombre) {
  const fuente = (base) => `<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`;
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] >>`,
    fuente('Helvetica'),
    fuente('Helvetica-Bold'),
    `<< /Title (${aWinAnsi(nombre)}) >>`,
  ];
  paginas.forEach((p, i) => {
    const contenido = p.join('\n');
    objetos.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ANCHO} ${ALTO}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`,
      `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`,
    );
  });

  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const posiciones = objetos.map((objeto, i) => {
    const posicion = pdf.length;
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return posicion;
  });
  const tabla = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  pdf += posiciones.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${tabla}\n%%EOF\n`;

  return Uint8Array.from(pdf, (c) => c.charCodeAt(0));
}
