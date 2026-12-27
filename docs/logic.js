// Lógica pura: sin pantalla ni almacenamiento, para poder probarla con Node.

export const VERSION_DATOS = 1;

export const PALETA = [
  '#e4572e', '#f3a712', '#3b9c5a', '#1b998b', '#2e86de',
  '#5f6caf', '#9b5de5', '#d6517d', '#8d6e63', '#7a8793',
];

const CATEGORIAS_INICIALES = [
  ['super', 'Supermercado', 'gasto', '🛒', 2],
  ['resta', 'Restaurantes', 'gasto', '🍽️', 0],
  ['trans', 'Transporte', 'gasto', '🚌', 4],
  ['casa', 'Casa y facturas', 'gasto', '🏠', 5],
  ['compras', 'Compras', 'gasto', '🛍️', 6],
  ['ocio', 'Ocio', 'gasto', '🎬', 7],
  ['salud', 'Salud', 'gasto', '💊', 3],
  ['otrosg', 'Otros gastos', 'gasto', '📦', 9],
  ['nomina', 'Nómina', 'ingreso', '💼', 2],
  ['otrosi', 'Otros ingresos', 'ingreso', '💶', 3],
];

export function estadoInicial() {
  return {
    version: VERSION_DATOS,
    saldoInicial: 0,
    categorias: CATEGORIAS_INICIALES.map(([id, nombre, tipo, icono, c]) =>
      ({ id, nombre, tipo, icono, color: PALETA[c] })),
    movimientos: [],
    ultimaCopia: null,
    importados: {}, // línea de Apple Pay -> veces ya revisada
    fijos: [], // gastos que se repiten cada mes
    cuentas: [], // saldos apuntados a mano; no se mueven con los movimientos
    principal: null, // cuenta donde se cobra la nómina
    traspasos: [], // dinero que pasa de una cuenta a otra
    ahorros: {}, // mes desde el que vale -> ahorro fijado cada mes
    limites: {}, // categoría -> { mes desde el que vale: límite mensual }
    pasos: [], // dinero pasado de una categoría a otra, solo para un mes
    historial: {}, // mes -> cómo estaban las cuentas la última vez que se guardó
  };
}

export function nuevoId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** "1.234,56" -> 123456 (céntimos). Devuelve null si no es un importe válido. */
export function leerImporte(texto, { permitirNegativo = false } = {}) {
  let s = String(texto ?? '').replace(/[\s€]/g, '');
  let signo = 1;
  if (s.startsWith('-') || s.startsWith('−')) {
    if (!permitirNegativo) return null;
    signo = -1;
    s = s.slice(1);
  }
  if (s.includes(',')) {
    // Con coma decimal, los puntos solo pueden separar miles.
    if (!/^(\d+|\d{1,3}(\.\d{3})+)?,\d{0,2}$/.test(s)) return null;
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  } else if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    return null;
  }
  if (!/\d/.test(s)) return null;
  const centimos = Math.round(Number(s) * 100);
  if (!Number.isSafeInteger(centimos) || centimos > 100_000_000_00) return null;
  return signo * centimos;
}

const formatoEuros = new Intl.NumberFormat('es-ES', {
  style: 'currency', currency: 'EUR', useGrouping: 'always',
});

export const euros = (centimos) => formatoEuros.format(centimos / 100);

/** Para rellenar el campo al editar: 123456 -> "1234,56". */
export const importeEditable = (centimos) =>
  (centimos / 100).toFixed(2).replace('.', ',');

const dos = (n) => String(n).padStart(2, '0');

/** Fecha local en formato interno AAAA-MM-DD. */
export const isoLocal = (d = new Date()) =>
  `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;

export function fechaEs(iso) {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

export function fechaValida(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [a, m, d] = iso.split('-').map(Number);
  const f = new Date(a, m - 1, d);
  return f.getFullYear() === a && f.getMonth() === m - 1 && f.getDate() === d;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function nombreMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[m - 1]} ${a}`;
}

export function moverMes(mes, delta) {
  const [a, m] = mes.split('-').map(Number);
  return isoLocal(new Date(a, m - 1 + delta, 1)).slice(0, 7);
}

// ---------- Disponible de cada mes ----------

/** La categoría que viene marcada como nómina, salvo que se haya cambiado. */
export const esNomina = (c) => c?.esNomina ?? c?.id === 'nomina';

/** Mes en el que cuenta un movimiento: la nómina desde el día 20 es del mes siguiente. */
export function mesDe(estado, m) {
  const mes = m.fecha.slice(0, 7);
  const adelantada = m.tipo === 'ingreso' && Number(m.fecha.slice(8)) >= 20
    && esNomina(estado.categorias.find((c) => c.id === m.categoriaId));
  return adelantada ? moverMes(mes, 1) : mes;
}

export function ahorroFijado(estado, mes) {
  const desde = Object.keys(estado.ahorros ?? {}).filter((k) => k <= mes).sort().at(-1);
  return desde ? estado.ahorros[desde] : 0;
}

/**
 * Cada mes empieza de cero. Los gastos fijos activos se restan desde el día 1;
 * al apuntarse dejan de estar "por cobrar", así que no se restan dos veces.
 */
export function presupuesto(estado, mes, hoy = isoLocal()) {
  let ingresos = 0;
  let fijosApuntados = 0;
  let resto = 0;
  for (const m of estado.movimientos) {
    if (mesDe(estado, m) !== mes) continue;
    if (m.tipo === 'ingreso') ingresos += m.importe;
    else if (m.id.startsWith('fijo-')) fijosApuntados += m.importe;
    else resto += m.importe;
  }
  // En meses pasados solo cuenta lo que se apuntó de verdad.
  const fijosPendientes = mes < hoy.slice(0, 7) ? 0 : (estado.fijos ?? [])
    .filter((f) => f.activo && f.siguiente <= mes)
    .reduce((suma, f) => suma + f.importe, 0);

  // Solo restan los traspasos que salieron de la cuenta principal.
  let comoAhorro = 0;
  let traspasos = 0;
  for (const t of estado.traspasos ?? []) {
    if (!t.dePrincipal || !t.fecha.startsWith(mes)) continue;
    if (t.esAhorro) comoAhorro += t.importe;
    else traspasos += t.importe;
  }
  // Traspasar el ahorro fijado no lo resta otra vez.
  const ahorro = Math.max(ahorroFijado(estado, mes), comoAhorro);
  const fijos = fijosApuntados + fijosPendientes;
  return { ingresos, ahorro, traspasos, fijos, fijosPendientes, resto, disponible: ingresos - ahorro - traspasos - fijos - resto };
}

export function limiteBase(estado, categoriaId, mes) {
  const meses = estado.limites?.[categoriaId] ?? {};
  const desde = Object.keys(meses).filter((k) => k <= mes).sort().at(-1);
  return desde ? meses[desde] : 0;
}

/**
 * Límites del mes y dinero sin asignar. Los gastos fijos no gastan límite.
 * Sin asignar = disponible menos lo que aún queda por gastar de los límites,
 * así que pasarse de un límite también se resta.
 */
export function limitesDelMes(estado, mes, hoy = isoLocal()) {
  const filas = estado.categorias
    .filter((c) => c.tipo === 'gasto' && limiteBase(estado, c.id, mes) > 0)
    .map((c) => ({ id: c.id, limite: limiteBase(estado, c.id, mes), cambio: 0, gastado: 0 }));
  const porId = new Map(filas.map((f) => [f.id, f]));
  for (const p of estado.pasos ?? []) {
    const origen = porId.get(p.origen);
    const destino = porId.get(p.destino);
    if (p.mes !== mes || !origen || !destino) continue;
    origen.cambio -= p.importe;
    destino.cambio += p.importe;
  }
  for (const m of estado.movimientos) {
    const fila = porId.get(m.categoriaId);
    if (fila && m.tipo === 'gasto' && !m.id.startsWith('fijo-') && mesDe(estado, m) === mes) fila.gastado += m.importe;
  }
  for (const f of filas) {
    f.limite += f.cambio;
    f.queda = f.limite - f.gastado;
  }
  const reservado = filas.reduce((suma, f) => suma + Math.max(0, f.queda), 0);
  return { filas, sinAsignar: presupuesto(estado, mes, hoy).disponible - reservado };
}

/** Ningún límite puede quedar por debajo de lo que ya se pasó a otra categoría. */
const hayLimiteNegativo = (estado) => [...new Set((estado.pasos ?? []).map((p) => p.mes))]
  .some((mes) => limitesDelMes(estado, mes).filas.some((f) => f.limite < 0));

/** Vale desde ese mes en adelante; con 0 se quita. Devuelve false si no se puede. */
export function ponerLimite(estado, categoriaId, mes, importe) {
  const antes = Object.entries(estado.limites?.[categoriaId] ?? {}).filter(([k]) => k < mes);
  const prueba = { ...estado, limites: { ...estado.limites, [categoriaId]: { ...Object.fromEntries(antes), [mes]: importe } } };
  if (!importe) {
    prueba.pasos = (estado.pasos ?? []).filter((p) => p.mes < mes || (p.origen !== categoriaId && p.destino !== categoriaId));
  }
  if (hayLimiteNegativo(prueba)) return false;
  estado.limites = prueba.limites;
  estado.pasos = prueba.pasos ?? [];
  return true;
}

/** Solo se puede pasar lo que todavía queda en la categoría de origen. */
export function pasarDinero(estado, paso) {
  const { filas } = limitesDelMes(estado, paso.mes);
  const origen = filas.find((f) => f.id === paso.origen);
  const destino = filas.find((f) => f.id === paso.destino);
  if (!origen || !destino || origen === destino || !(paso.importe > 0) || paso.importe > origen.queda) return false;
  estado.pasos = [...(estado.pasos ?? []), paso];
  return true;
}

export function deshacerPaso(estado, id) {
  const pasos = (estado.pasos ?? []).filter((p) => p.id !== id);
  if (hayLimiteNegativo({ ...estado, pasos })) return false;
  estado.pasos = pasos;
  return true;
}

/** Gastos y ahorro de los meses que terminan en el indicado, con las cifras de su resumen. */
export function evolucion(estado, hasta, hoy = isoLocal(), cuantos = 6) {
  return Array.from({ length: cuantos }, (_, i) => {
    const mes = moverMes(hasta, i + 1 - cuantos);
    const p = presupuesto(estado, mes, hoy);
    return { mes, gastos: p.fijos + p.resto, ahorro: p.ahorro };
  });
}

/**
 * Días de un mes para el calendario, cada cosa en su fecha real (la nómina, el día que se cobró).
 * Los traspasos y los gastos fijos por cobrar no suman en lo gastado ni en lo ingresado.
 */
export function calendario(estado, mes, hoy = isoLocal()) {
  const [a, m] = mes.split('-').map(Number);
  const dias = Array.from({ length: new Date(a, m, 0).getDate() }, (_, i) => ({
    fecha: fechaEnMes(mes, i + 1), gastado: 0, ingresado: 0, traspasado: 0,
    movimientos: [], traspasos: [], porCobrar: [],
  }));
  const dia = (fecha) => (fecha.startsWith(mes) ? dias[Number(fecha.slice(8)) - 1] : null);
  for (const x of ordenados(estado.movimientos)) {
    const d = dia(x.fecha);
    if (!d) continue;
    d.movimientos.push(x);
    if (x.tipo === 'ingreso') d.ingresado += x.importe;
    else d.gastado += x.importe;
  }
  for (const t of ordenados(estado.traspasos ?? [])) {
    const d = dia(t.fecha);
    if (!d) continue;
    d.traspasos.push(t);
    d.traspasado += t.importe;
  }
  // Los mismos que el resumen cuenta como "por cobrar".
  if (mes >= hoy.slice(0, 7)) {
    for (const f of estado.fijos ?? []) {
      if (f.activo && f.siguiente <= mes) dia(fechaEnMes(mes, f.dia)).porCobrar.push(f);
    }
  }
  // Huecos antes del día 1, con semanas de lunes a domingo.
  return { huecos: (new Date(a, m - 1, 1).getDay() + 6) % 7, dias };
}

/**
 * Balance de un mes, con los mismos cálculos que su resumen. No guarda nada.
 * Un mes sin movimientos ni traspasos no tiene balance ni sirve para comparar.
 */
export function balance(estado, mes, hoy = isoLocal()) {
  const cifras = (cual) => {
    const hayDatos = estado.movimientos.some((m) => mesDe(estado, m) === cual)
      || (estado.traspasos ?? []).some((t) => t.fecha.startsWith(cual));
    if (!hayDatos) return null;
    const p = presupuesto(estado, cual, hoy);
    return { sobrado: p.disponible, ingresos: p.ingresos, gastos: p.fijos + p.resto, ahorro: p.ahorro, traspasos: p.traspasos };
  };
  const actual = cifras(mes);
  if (!actual) return null;
  return {
    actual,
    anterior: cifras(moverMes(mes, -1)),
    enCurso: mes === hoy.slice(0, 7),
    porCobrar: presupuesto(estado, mes, hoy).fijosPendientes,
    // Los gastos fijos no compiten: el alquiler saldría siempre el primero.
    mayores: ordenados(estado.movimientos.filter((m) => m.tipo === 'gasto' && !m.id.startsWith('fijo-') && mesDe(estado, m) === mes))
      .sort((a, b) => b.importe - a.importe).slice(0, 3),
    limites: limitesDelMes(estado, mes, hoy).filas,
  };
}

/** Mueve el dinero entre las cuentas. Con signo -1 deshace un traspaso. */
export function aplicarTraspaso(estado, t, signo = 1, hoy = isoLocal()) {
  for (const c of estado.cuentas) {
    if (c.id !== t.origen && c.id !== t.destino) continue;
    c.importe += (c.id === t.origen ? -t.importe : t.importe) * signo;
    c.actualizado = hoy;
  }
}

export function resumenMes(estado, mes) {
  let ingresos = 0;
  let gastos = 0;
  const porCategoria = new Map();
  for (const m of estado.movimientos) {
    if (!m.fecha.startsWith(mes)) continue;
    if (m.tipo === 'ingreso') {
      ingresos += m.importe;
    } else {
      gastos += m.importe;
      porCategoria.set(m.categoriaId, (porCategoria.get(m.categoriaId) ?? 0) + m.importe);
    }
  }
  const categorias = [...porCategoria]
    .map(([id, total]) => ({ id, total, parte: total / gastos }))
    .sort((x, y) => y.total - x.total);
  return { ingresos, gastos, balance: ingresos - gastos, categorias };
}

/** Más recientes primero. */
export const ordenados = (movimientos) =>
  [...movimientos].sort((x, y) =>
    y.fecha.localeCompare(x.fecha) || (y.creado ?? 0) - (x.creado ?? 0));

/** Comercios ya usados, del más reciente al más antiguo, con su última categoría. */
export function comerciosRecientes(estado, tipo, filtro = '', maximo = 6) {
  const q = filtro.trim().toLocaleLowerCase('es');
  const vistos = new Map();
  for (const m of ordenados(estado.movimientos)) {
    if (m.tipo !== tipo || !m.comercio) continue;
    const clave = m.comercio.toLocaleLowerCase('es');
    if (clave === q || !clave.includes(q) || vistos.has(clave)) continue;
    vistos.set(clave, { comercio: m.comercio, categoriaId: m.categoriaId });
    if (vistos.size === maximo) break;
  }
  return [...vistos.values()];
}

export const crearCopia = (estado) =>
  JSON.stringify({ app: 'gastos', exportado: new Date().toISOString(), datos: estado }, null, 2);

// Los gastos fijos existen desde diciembre de 2026: un mes muy anterior es un archivo manipulado
// y haría apuntar miles de movimientos de golpe.
const PRIMER_MES_FIJOS = '2026-01';
const MAXIMO_FIJOS = 500;

/** Valida una copia entera antes de tocar nada. Lanza Error con un mensaje claro. */
export function leerCopia(texto) {
  const mal = (motivo) => { throw new Error(motivo); };
  let json;
  try { json = JSON.parse(texto); } catch { mal('El archivo no es una copia de seguridad.'); }
  if (json?.app !== 'gastos' || !json.datos) mal('El archivo no es una copia de esta app.');
  const d = json.datos;
  if (d.version !== VERSION_DATOS) mal('La copia es de una versión que no reconozco.');
  const fecha = (x) => typeof x === 'string' && fechaValida(x);
  const momento = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(x)
    && fechaValida(x.slice(0, 10)) && !Number.isNaN(Date.parse(x));
  if ((d.ultimaCopia != null && !momento(d.ultimaCopia))
    || [d.avisoDesde, d.avisoCerrado].some((x) => x !== undefined && !fecha(x))) {
    mal('La copia tiene una fecha dañada.');
  }
  if (!Number.isSafeInteger(d.saldoInicial) || !Array.isArray(d.categorias) || !Array.isArray(d.movimientos)) {
    mal('La copia está incompleta.');
  }
  const ids = new Map();
  for (const c of d.categorias) {
    if (typeof c?.id !== 'string' || typeof c.nombre !== 'string' || !['gasto', 'ingreso'].includes(c.tipo)
      || typeof c.icono !== 'string' || !/^#[0-9a-f]{6}$/i.test(c.color) || ids.has(c.id)
      || (c.esNomina !== undefined && typeof c.esNomina !== 'boolean')) {
      mal('La copia tiene una categoría dañada.');
    }
    ids.set(c.id, c.tipo);
  }
  for (const tipo of ['gasto', 'ingreso']) {
    if (![...ids.values()].includes(tipo)) mal('A la copia le faltan categorías.');
  }
  const vistos = new Set();
  for (const m of d.movimientos) {
    if (typeof m?.id !== 'string' || vistos.has(m.id) || !['gasto', 'ingreso'].includes(m.tipo)
      || !Number.isSafeInteger(m.importe) || m.importe <= 0 || typeof m.comercio !== 'string'
      || typeof m.fecha !== 'string' || !fechaValida(m.fecha) || ids.get(m.categoriaId) !== m.tipo) {
      mal('La copia tiene un movimiento dañado.');
    }
    vistos.add(m.id);
  }
  // Las copias anteriores al importador no traen este registro.
  const imp = d.importados ?? {};
  if (typeof imp !== 'object' || Array.isArray(imp)
    || !Object.values(imp).every((n) => Number.isSafeInteger(n) && n > 0)) {
    mal('La copia tiene dañado el registro de pagos importados.');
  }
  // Las copias anteriores a los gastos fijos tampoco traen esta lista.
  const fijos = d.fijos ?? [];
  const idsFijos = new Set();
  if (!Array.isArray(fijos) || fijos.length > MAXIMO_FIJOS) mal('La copia tiene dañados los gastos fijos.');
  for (const f of fijos) {
    if (typeof f?.id !== 'string' || idsFijos.has(f.id) || typeof f.nombre !== 'string' || !f.nombre
      || !Number.isSafeInteger(f.importe) || f.importe <= 0 || ids.get(f.categoriaId) !== 'gasto'
      || !Number.isInteger(f.dia) || f.dia < 1 || f.dia > 31 || typeof f.activo !== 'boolean'
      || !/^\d{4}-(0[1-9]|1[0-2])$/.test(f.siguiente) || f.siguiente < PRIMER_MES_FIJOS) {
      mal('La copia tiene un gasto fijo dañado.');
    }
    idsFijos.add(f.id);
  }
  // Ni las anteriores a "Mis cuentas".
  const cuentas = d.cuentas ?? [];
  const idsCuentas = new Set();
  if (!Array.isArray(cuentas)) mal('La copia tiene dañadas las cuentas.');
  for (const c of cuentas) {
    if (typeof c?.id !== 'string' || idsCuentas.has(c.id) || typeof c.banco !== 'string' || !c.banco
      || !Number.isSafeInteger(c.importe) || typeof c.nota !== 'string'
      || typeof c.actualizado !== 'string' || !fechaValida(c.actualizado)) {
      mal('La copia tiene una cuenta dañada.');
    }
    idsCuentas.add(c.id);
  }
  // Ni las anteriores al disponible por mes.
  const principal = d.principal ?? null;
  const ahorros = d.ahorros ?? {};
  const traspasos = d.traspasos ?? [];
  if (principal !== null && typeof principal !== 'string') mal('La copia tiene dañada la cuenta principal.');
  if (typeof ahorros !== 'object' || Array.isArray(ahorros) || !Object.entries(ahorros)
    .every(([k, v]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k) && Number.isSafeInteger(v) && v >= 0)) {
    mal('La copia tiene dañado el ahorro.');
  }
  const idsTraspasos = new Set();
  if (!Array.isArray(traspasos)) mal('La copia tiene dañados los traspasos.');
  for (const t of traspasos) {
    if (typeof t?.id !== 'string' || idsTraspasos.has(t.id) || !fecha(t.fecha)
      || !Number.isSafeInteger(t.importe) || t.importe <= 0 || typeof t.origen !== 'string'
      || typeof t.destino !== 'string' || t.origen === t.destino
      || typeof t.esAhorro !== 'boolean' || typeof t.dePrincipal !== 'boolean') {
      mal('La copia tiene un traspaso dañado.');
    }
    idsTraspasos.add(t.id);
  }
  // Ni las anteriores a los límites por categoría.
  const limites = d.limites ?? {};
  const pasos = d.pasos ?? [];
  const esMes = (k) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k);
  const esObjeto = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  if (!esObjeto(limites) || !Object.values(limites).every((meses) => esObjeto(meses)
    && Object.entries(meses).every(([k, v]) => esMes(k) && Number.isSafeInteger(v) && v >= 0))) {
    mal('La copia tiene dañados los límites.');
  }
  const idsPasos = new Set();
  if (!Array.isArray(pasos)) mal('La copia tiene dañados los cambios entre categorías.');
  for (const p of pasos) {
    if (typeof p?.id !== 'string' || idsPasos.has(p.id) || typeof p.mes !== 'string' || !esMes(p.mes)
      || !Number.isSafeInteger(p.importe) || p.importe <= 0 || typeof p.origen !== 'string'
      || typeof p.destino !== 'string' || p.origen === p.destino) {
      mal('La copia tiene un cambio entre categorías dañado.');
    }
    idsPasos.add(p.id);
  }
  // Ni las anteriores al historial de patrimonio.
  const historial = d.historial ?? {};
  if (!esObjeto(historial) || !Object.entries(historial).every(([k, filas]) => esMes(k)
    && Array.isArray(filas) && filas.every((c) => typeof c?.id === 'string' && typeof c.banco === 'string'
      && c.banco && Number.isSafeInteger(c.importe) && fecha(c.actualizado)))) {
    mal('La copia tiene dañado el historial de patrimonio.');
  }
  return { ...d, importados: imp, fijos, cuentas, principal, ahorros, traspasos, limites, pasos, historial };
}

export const totalCuentas = (cuentas = []) => cuentas.reduce((suma, c) => suma + c.importe, 0);

// ---------- Evolución del patrimonio ----------

/**
 * Guarda cómo están las cuentas en el mes de hoy. Solo toca ese mes: los pasados
 * quedan fijos y nunca se rellenan. Devuelve si ha cambiado algo.
 */
export function anotarPatrimonio(estado, hoy = isoLocal()) {
  const mes = hoy.slice(0, 7);
  const foto = (estado.cuentas ?? []).map(({ id, banco, importe, actualizado }) => ({ id, banco, importe, actualizado }));
  const antes = estado.historial?.[mes];
  if (!foto.length) {
    if (!antes) return false;
    delete estado.historial[mes];
    return true;
  }
  if (JSON.stringify(antes) === JSON.stringify(foto)) return false;
  (estado.historial ??= {})[mes] = foto;
  return true;
}

/**
 * Los últimos 12 meses guardados, con los huecos que haya entre ellos sin estimar.
 * El cambio solo se calcula si también está guardado el mes justo anterior.
 */
export function patrimonio(estado, hoy = isoLocal()) {
  const historial = estado.historial ?? {};
  const guardados = Object.keys(historial).sort().slice(-12);
  if (!guardados.length) return [];
  const total = (mes) => (historial[mes] ? totalCuentas(historial[mes]) : null);
  const filas = [];
  for (let mes = guardados[0]; mes <= guardados.at(-1); mes = moverMes(mes, 1)) {
    const actual = total(mes);
    const anterior = total(moverMes(mes, -1));
    filas.push({
      mes, total: actual, cuentas: historial[mes] ?? [], enCurso: mes === hoy.slice(0, 7),
      cambio: actual === null || anterior === null ? null : actual - anterior,
    });
  }
  return filas;
}

// ---------- Aviso de copia de seguridad ----------

const diasEntre = (desde, hasta) => (Date.parse(hasta) - Date.parse(desde)) / 86_400_000;

/**
 * Toca avisar si hay datos y han pasado más de 30 días desde la última copia
 * (o desde "avisoDesde" si no hay ninguna). Cerrado, vuelve a los 7 días.
 */
export function avisoCopia(estado, hoy = isoLocal()) {
  if (!estado.movimientos.length && !estado.fijos?.length && !estado.cuentas?.length && !estado.saldoInicial) return false;
  const desde = estado.ultimaCopia ? isoLocal(new Date(estado.ultimaCopia)) : estado.avisoDesde;
  if (!desde || diasEntre(desde, hoy) <= 30) return false;
  return !(estado.avisoCerrado && diasEntre(estado.avisoCerrado, hoy) < 7);
}

// ---------- Gastos fijos ----------

/** Fecha de cobro en un mes (AAAA-MM). Si el día no existe, el último del mes. */
export function fechaEnMes(mes, dia) {
  const [a, m] = mes.split('-').map(Number);
  return `${mes}-${dos(Math.min(dia, new Date(a, m, 0).getDate()))}`;
}

/** Primer mes que toca apuntar al crear o reactivar: este si el día no ha pasado. */
export function primerMes(dia, hoy = isoLocal()) {
  const este = hoy.slice(0, 7);
  return fechaEnMes(este, dia) >= hoy ? este : moverMes(este, 1);
}

/**
 * Apunta los gastos fijos que ya tocan y devuelve cuántos. Cada uno avanza su
 * mes "siguiente", así que no se repite aunque se borre el movimiento.
 */
export function apuntarFijos(estado, hoy = isoLocal()) {
  let nuevos = 0;
  for (const f of estado.fijos ?? []) {
    while (f.activo && fechaEnMes(f.siguiente, f.dia) <= hoy) {
      const id = `fijo-${f.id}-${f.siguiente}`;
      const fecha = fechaEnMes(f.siguiente, f.dia);
      if (!estado.movimientos.some((m) => m.id === id)) {
        estado.movimientos.push({
          id, tipo: 'gasto', importe: f.importe, categoriaId: f.categoriaId,
          comercio: f.nombre, fecha, creado: new Date(`${fecha}T00:00:00`).getTime(),
        });
        nuevos++;
      }
      f.siguiente = moverMes(f.siguiente, 1);
    }
  }
  return nuevos;
}

// ---------- Archivo de Apple Pay: fecha hora;comercio;importe;tarjeta ----------

/** Importe tal como lo escribe Wallet: "1,23 €", "-4,50 EUR"... */
function leerImporteWallet(texto) {
  const limpio = texto.replace(/€|EUR/gi, '').replace(/\s/g, '').replace(/^\+/, '');
  return leerImporte(limpio, { permitirNegativo: true }) || null;
}

function leerLinea(linea) {
  const campos = linea.split(';').map((c) => c.trim());
  if (campos.length < 4) return null;
  const f = campos[0].match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (!f) return null;
  const [, d, m, a, hh = '12', mm = '00'] = f;
  const fecha = `${a}-${dos(m)}-${dos(d)}`;
  if (!fechaValida(fecha) || Number(hh) > 23 || Number(mm) > 59) return null;
  // Si el nombre del comercio lleva ";", se vuelve a unir.
  const comercio = campos.slice(1, -2).join(';');
  const importeTexto = campos.at(-2);
  const tarjeta = campos.at(-1);
  return {
    clave: [`${fecha} ${dos(hh)}:${mm}`, comercio, importeTexto.replace(/\s/g, ''), tarjeta].join(';'),
    fecha,
    hora: `${dos(hh)}:${mm}`,
    momento: new Date(`${fecha}T${dos(hh)}:${mm}:00`).getTime(),
    comercio,
    importe: leerImporteWallet(importeTexto),
    importeTexto,
    tarjeta,
  };
}

/**
 * Pagos del archivo que aún no se han revisado. Se cuentan las repeticiones:
 * dos líneas idénticas son dos pagos, pero releer el archivo no los duplica.
 */
export function pagosPendientes(texto, importados = {}) {
  const pendientes = [];
  const ilegibles = [];
  const vistas = new Map();
  let yaRevisados = 0;
  for (const cruda of texto.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const linea = cruda.trim();
    if (!linea) continue;
    const pago = leerLinea(linea);
    if (!pago) { ilegibles.push(linea); continue; }
    const vez = (vistas.get(pago.clave) ?? 0) + 1;
    vistas.set(pago.clave, vez);
    if (vez <= (Object.hasOwn(importados, pago.clave) ? importados[pago.clave] : 0)) yaRevisados++;
    else pendientes.push(pago);
  }
  return { pendientes, ilegibles, yaRevisados };
}

/** Categoría usada la última vez en ese comercio; si no, "Otros". */
export function categoriaSugerida(estado, tipo, comercio) {
  const q = comercio.toLocaleLowerCase('es');
  const anterior = q && ordenados(estado.movimientos)
    .find((m) => m.tipo === tipo && m.comercio.toLocaleLowerCase('es') === q);
  if (anterior) return anterior.categoriaId;
  const deTipo = estado.categorias.filter((c) => c.tipo === tipo);
  return (deTipo.find((c) => /^otros/i.test(c.nombre)) ?? deTipo[0]).id;
}
