import * as L from './logic.js';
import { cargar, guardar, cargarLlave, guardarLlave, borrarLlave } from './db.js';
import { disponible, crearLlave, comprobarLlave } from './bloqueo.js';
import { crearPdfMes } from './pdf.js';

const $ = (s) => document.querySelector(s);
const vista = $('#vista');
const hoja = $('#hoja');

let estado;
let actual = 'inicio';
let mes = L.isoLocal().slice(0, 7);
let busqueda = '';
let modoDelMes = 'resumen'; // 'resumen', 'calendario' o 'balance'
let diaElegido = '';
let mesAbierto = ''; // mes desplegado en la evolución del patrimonio

// ---------- Utilidades de pantalla ----------

/** Crea elementos sin usar innerHTML: el texto que escribes nunca se interpreta como código. */
function h(etiqueta, props = {}, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'color') el.style.setProperty('--c', v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...hijos.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

function svg(etiqueta, atributos) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', etiqueta);
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v);
  return el;
}

let temporizador;
function avisar(texto) {
  const a = $('#aviso');
  a.textContent = texto;
  a.classList.add('visible');
  clearTimeout(temporizador);
  temporizador = setTimeout(() => a.classList.remove('visible'), 2600);
}

/** Aplica un cambio sobre una copia; solo se da por bueno si se ha guardado. */
async function cambiar(modificar) {
  const copia = structuredClone(estado);
  modificar(copia);
  // Si cambian las cuentas, se actualiza la foto de este mes.
  if (JSON.stringify(copia.cuentas) !== JSON.stringify(estado.cuentas)) L.anotarPatrimonio(copia);
  try {
    await guardar(copia);
  } catch {
    alert('No se ha podido guardar. No se ha cambiado nada.');
    return false;
  }
  estado = copia;
  pintar();
  return true;
}

const nMovimientos = (n) => `${n} ${n === 1 ? 'movimiento' : 'movimientos'}`;
const categoria = (id) => estado.categorias.find((c) => c.id === id);
const deTipo = (tipo) => estado.categorias.filter((c) => c.tipo === tipo);

// En el iPhone, si un campo sigue activo cuando desaparece, la barra del teclado
// (flechas y ✓) se queda en pantalla tapando el menú: hay que soltarlo antes.
function soltarTeclado() {
  const campo = document.activeElement;
  if (campo?.matches('input, select, textarea')) campo.blur();
}

function cerrarHoja() {
  soltarTeclado();
  hoja.close();
  soltarTeclado(); // Al cerrarse, el diálogo puede devolver el foco a un campo.
}

function abrirHoja(titulo, alGuardar, ...contenido) {
  let ocupado = false;
  const formulario = h('form', {
    novalidate: '',
    onsubmit: async (e) => {
      e.preventDefault();
      if (ocupado || !alGuardar) return;
      ocupado = true; // Evita duplicados si se toca "Guardar" dos veces.
      soltarTeclado(); // Si falta algo, cada formulario vuelve a enfocar su campo.
      try {
        if (await alGuardar() !== false) cerrarHoja();
      } finally {
        ocupado = false;
      }
    },
  },
  h('header', {},
    h('button', { type: 'button', class: 'enlace', onclick: () => cerrarHoja() }, alGuardar ? 'Cancelar' : 'Cerrar'),
    h('h2', { id: 'hoja-titulo' }, titulo),
    alGuardar ? h('button', { type: 'submit', class: 'enlace fuerte' }, 'Guardar') : h('span')),
  h('div', { class: 'cuerpo' }, ...contenido));
  soltarTeclado();
  hoja.replaceChildren(formulario);
  if (!hoja.open) hoja.showModal();
  // Si algo abre un formulario con la app bloqueada, el bloqueo sigue por encima.
  if (bloqueada) { cerrojo.close(); cerrojo.showModal(); }
}

// ---------- Alta y edición de movimientos ----------

function editarMovimiento(id) {
  const original = estado.movimientos.find((m) => m.id === id);
  const m = original ? { ...original } : {
    tipo: 'gasto', importe: null, categoriaId: null, comercio: '', fecha: L.isoLocal(),
  };

  const importe = h('input', {
    class: 'importe', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00',
    'aria-label': 'Importe en euros', enterkeyhint: 'done',
    value: original ? L.importeEditable(m.importe) : '',
  });
  const comercio = h('input', {
    type: 'text', autocomplete: 'off', maxlength: '60', value: m.comercio,
    placeholder: 'Opcional', enterkeyhint: 'done', oninput: () => pintarSugerencias(),
  });
  const tipos = h('div', { class: 'segmentos' });
  const categorias = h('div', { class: 'fichas' });
  const sugerencias = h('div', { class: 'sugerencias' });
  const fechaTexto = h('span', {});
  const fecha = h('input', {
    type: 'date', value: m.fecha, 'aria-label': 'Fecha', required: true,
    onchange: () => ponerFecha(fecha.value || L.isoLocal()),
    onclick: () => { try { fecha.showPicker(); } catch { /* iOS lo abre solo */ } },
  });
  const error = h('p', { class: 'error', role: 'alert' });

  function ponerFecha(iso) {
    m.fecha = iso;
    fecha.value = iso;
    fechaTexto.textContent = L.fechaEs(iso);
  }

  function pintarTipos() {
    tipos.replaceChildren(...[['gasto', 'Gasto'], ['ingreso', 'Ingreso']].map(([t, nombre]) =>
      h('button', {
        type: 'button', 'aria-pressed': String(m.tipo === t),
        onclick: () => {
          if (m.tipo === t) return;
          m.tipo = t;
          m.categoriaId = null;
          pintarTipos(); pintarCategorias(); pintarSugerencias();
        },
      }, nombre)));
  }

  function pintarCategorias() {
    categorias.replaceChildren(...deTipo(m.tipo).map((c) =>
      h('button', {
        type: 'button', color: c.color, 'aria-pressed': String(m.categoriaId === c.id),
        onclick: () => { m.categoriaId = c.id; error.textContent = ''; pintarCategorias(); },
      }, h('span', { 'aria-hidden': 'true' }, c.icono), c.nombre)));
  }

  function pintarSugerencias() {
    sugerencias.replaceChildren(...L.comerciosRecientes(estado, m.tipo, comercio.value, 4).map((s) =>
      h('button', {
        type: 'button',
        onclick: () => {
          comercio.value = s.comercio;
          m.categoriaId ??= s.categoriaId;
          pintarCategorias(); pintarSugerencias();
        },
      }, s.comercio)));
  }

  async function guardarMovimiento() {
    const centimos = L.leerImporte(importe.value);
    if (!centimos) { error.textContent = 'Escribe un importe mayor que cero, por ejemplo 12,50.'; importe.focus(); return false; }
    if (!m.categoriaId) { error.textContent = 'Elige una categoría.'; categorias.scrollIntoView({ block: 'center' }); return false; }
    const nuevo = {
      ...m,
      id: original?.id ?? L.nuevoId(),
      creado: original?.creado ?? Date.now(),
      importe: centimos,
      comercio: comercio.value.trim(),
    };
    const bien = await cambiar((e) => {
      const i = e.movimientos.findIndex((x) => x.id === nuevo.id);
      if (i >= 0) e.movimientos[i] = nuevo;
      else e.movimientos.push(nuevo);
    });
    if (bien) avisar(original ? 'Cambios guardados' : `${nuevo.tipo === 'gasto' ? 'Gasto' : 'Ingreso'} de ${L.euros(centimos)} guardado`);
    return bien;
  }

  async function borrar() {
    if (!confirm(`¿Borrar este movimiento de ${L.euros(original.importe)}?`)) return;
    if (await cambiar((e) => { e.movimientos = e.movimientos.filter((x) => x.id !== id); })) {
      cerrarHoja();
      avisar('Movimiento borrado');
    }
  }

  abrirHoja(original ? 'Editar' : 'Nuevo', guardarMovimiento,
    tipos,
    h('div', { class: 'campo-importe' }, importe, h('span', { 'aria-hidden': 'true' }, '€')),
    error,
    categorias,
    h('label', { class: 'campo' }, 'Comercio', comercio),
    sugerencias,
    h('div', { class: 'campo' }, 'Fecha',
      h('div', { class: 'fecha' }, fechaTexto, fecha)),
    h('div', { class: 'sugerencias' },
      h('button', { type: 'button', onclick: () => ponerFecha(L.isoLocal()) }, 'Hoy'),
      h('button', { type: 'button', onclick: () => { const d = new Date(); d.setDate(d.getDate() - 1); ponerFecha(L.isoLocal(d)); } }, 'Ayer')),
    original && h('button', { type: 'button', class: 'peligro', onclick: borrar }, 'Borrar movimiento'));

  pintarTipos(); pintarCategorias(); pintarSugerencias(); ponerFecha(m.fecha);
  if (!original) importe.focus();
}

// ---------- Vistas ----------

function fila(m) {
  const c = categoria(m.categoriaId);
  return h('li', {},
    h('button', { type: 'button', class: 'fila', onclick: () => editarMovimiento(m.id) },
      h('span', { class: 'icono', color: c.color, 'aria-hidden': 'true' }, c.icono),
      h('span', { class: 'texto' },
        h('strong', {}, m.comercio || c.nombre),
        h('small', {}, m.comercio ? `${c.nombre} · ${L.fechaEs(m.fecha)}` : L.fechaEs(m.fecha)),
        L.mesDe(estado, m) !== m.fecha.slice(0, 7) && h('small', {}, `Cuenta para ${L.nombreMes(L.mesDe(estado, m))}`)),
      h('span', { class: `cifra ${m.tipo}` }, `${m.tipo === 'ingreso' ? '+' : '−'}${L.euros(m.importe)}`)));
}

const lista = (movimientos) => h('ul', { class: 'tarjeta lista' }, movimientos.map(fila));

function desglose(p) {
  const linea = (nombre, valor, nota) => h('li', {},
    h('span', {}, nombre, nota && h('small', {}, nota)),
    h('span', { class: 'cifra' }, valor));
  const menos = (n) => (n ? `−${L.euros(n)}` : L.euros(0));
  return h('ul', { class: 'tarjeta desglose' },
    linea('Ingresos', L.euros(p.ingresos)),
    linea('Ahorro', menos(p.ahorro)),
    linea('Traspasos', menos(p.traspasos)),
    linea('Gastos fijos', menos(p.fijos), p.fijosPendientes ? `${L.euros(p.fijosPendientes)} por cobrar` : null),
    linea('Resto de gastos', menos(p.resto)),
    linea('Disponible', L.euros(p.disponible)));
}

function editarAhorro() {
  const mesActual = L.isoLocal().slice(0, 7);
  const actualAhorro = L.ahorroFijado(estado, mesActual);
  const campo = h('input', {
    class: 'importe', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', 'aria-label': 'Ahorro cada mes',
    value: actualAhorro ? L.importeEditable(actualAhorro) : '',
  });
  const error = h('p', { class: 'error', role: 'alert' });
  abrirHoja('Ahorro del mes', async () => {
    const valor = campo.value.trim() ? L.leerImporte(campo.value) : 0;
    if (valor === null) { error.textContent = 'Escribe un importe, por ejemplo 200,00.'; return false; }
    return cambiar((e) => { e.ahorros = { ...e.ahorros, [mesActual]: valor }; });
  },
  h('p', {}, `Se resta del disponible desde ${L.nombreMes(mesActual)} y se repite cada mes hasta que lo cambies.`),
  h('div', { class: 'campo-importe' }, campo, h('span', { 'aria-hidden': 'true' }, '€')),
  error);
  campo.focus();
}

function recordatorioCopia() {
  return h('section', { class: 'tarjeta recordatorio' },
    h('p', {}, estado.ultimaCopia
      ? `💾 Tu última copia de seguridad es del ${L.fechaEs(L.isoLocal(new Date(estado.ultimaCopia)))}.`
      : '💾 Todavía no has hecho ninguna copia de seguridad.'),
    h('button', { type: 'button', class: 'principal', onclick: exportar }, 'Exportar copia'),
    h('button', { type: 'button', class: 'enlace', onclick: () => cambiar((e) => { e.avisoCerrado = L.isoLocal(); }) }, 'Cerrar aviso'));
}

/** Los 30 días sin ninguna copia cuentan desde la primera vez que se abre esta versión. */
async function iniciarAviso() {
  if (!estado.avisoDesde) await cambiar((e) => { e.avisoDesde = L.isoLocal(); });
}

function vistaInicio() {
  const esteMes = L.isoLocal().slice(0, 7);
  const p = L.presupuesto(estado, esteMes);
  const recientes = L.ordenados(estado.movimientos).slice(0, 5);
  return [
    h('section', { class: 'saldo' },
      h('small', {}, `Disponible de ${L.nombreMes(esteMes)}`),
      h('p', { class: p.disponible < 0 ? 'negativo' : '' }, L.euros(p.disponible)),
      h('button', { type: 'button', onclick: editarAhorro }, `Ahorro del mes: ${L.euros(L.ahorroFijado(estado, esteMes))}`)),
    tarjetaCuentas(),
    botonApplePay(),
    L.avisoCopia(estado) && recordatorioCopia(),
    h('h2', {}, L.nombreMes(esteMes)),
    desglose(p),
    h('h2', {}, 'Últimos movimientos'),
    recientes.length ? lista(recientes)
      : h('p', { class: 'vacio' }, 'Todavía no hay nada. Toca + para añadir tu primer gasto.'),
  ];
}

function vistaMovimientos() {
  const resultados = h('div', {});
  function filtrar() {
    const q = busqueda.trim().toLocaleLowerCase('es');
    const encontrados = L.ordenados(estado.movimientos).filter((m) =>
      !q || `${m.comercio} ${categoria(m.categoriaId).nombre}`.toLocaleLowerCase('es').includes(q));
    const porMes = Map.groupBy
      ? Map.groupBy(encontrados, (m) => m.fecha.slice(0, 7))
      : encontrados.reduce((g, m) => g.set(m.fecha.slice(0, 7), [...(g.get(m.fecha.slice(0, 7)) ?? []), m]), new Map());
    resultados.replaceChildren(...(encontrados.length
      ? [...porMes].flatMap(([clave, ms]) => [h('h2', {}, L.nombreMes(clave)), lista(ms)])
      : [h('p', { class: 'vacio' }, q ? 'No hay resultados.' : 'Todavía no hay movimientos.')]));
  }
  filtrar();
  return [
    h('h1', {}, 'Movimientos'),
    h('input', {
      type: 'search', class: 'buscar', placeholder: 'Buscar comercio o categoría', 'aria-label': 'Buscar',
      value: busqueda, oninput: (e) => { busqueda = e.target.value; filtrar(); },
    }),
    resultados,
  ];
}

function grafica(r) {
  const figura = svg('svg', { viewBox: '0 0 42 42', class: 'rosco', role: 'img', 'aria-label': 'Gastos por categoría' });
  let inicio = 25; // Empieza arriba.
  for (const c of r.categorias) {
    const trozo = c.parte * 100;
    const hueco = r.categorias.length > 1 ? Math.min(0.6, trozo / 2) : 0;
    figura.append(svg('circle', {
      cx: 21, cy: 21, r: 15.9155, fill: 'none', stroke: categoria(c.id).color, 'stroke-width': 6,
      'stroke-dasharray': `${trozo - hueco} ${100 - trozo + hueco}`, 'stroke-dashoffset': inicio,
    }));
    inicio -= trozo;
  }
  return h('div', { class: 'grafica' }, figura,
    h('div', { class: 'centro' }, h('small', {}, 'Gastado'), h('strong', {}, L.euros(r.gastos))));
}

function vistaMes() {
  const modo = (nombre, cual) => h('button', {
    type: 'button', 'aria-pressed': String(modoDelMes === cual),
    onclick: () => { modoDelMes = cual; pintar(); },
  }, nombre);
  const cabecera = [
    h('div', { class: 'selector-mes' },
      h('button', { type: 'button', 'aria-label': 'Mes anterior', onclick: () => { mes = L.moverMes(mes, -1); pintar(); } }, '‹'),
      h('h1', {}, L.nombreMes(mes)),
      h('button', { type: 'button', 'aria-label': 'Mes siguiente', onclick: () => { mes = L.moverMes(mes, 1); pintar(); } }, '›')),
    h('div', { class: 'segmentos modo-mes' }, modo('Resumen', 'resumen'), modo('Calendario', 'calendario'), modo('Balance', 'balance')),
  ];
  if (modoDelMes === 'calendario') return [...cabecera, ...seccionCalendario()];
  if (modoDelMes === 'balance') return [...cabecera, ...seccionBalance()];
  const r = L.resumenMes(estado, mes);
  return [
    ...cabecera,
    desglose(L.presupuesto(estado, mes)),
    h('button', { type: 'button', class: 'secundario', onclick: exportarPdf }, 'Exportar PDF'),
    ...seccionLimites(),
    ...seccionEvolucion(),
    r.gastos ? grafica(r) : h('p', { class: 'vacio' }, 'No hay gastos este mes.'),
    r.gastos ? listaCategorias(r) : null,
  ];
}

function listaCategorias(r) {
  const porcentaje = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 0 });
  return h('ul', { class: 'tarjeta lista' }, r.categorias.map((x) => {
    const c = categoria(x.id);
    const barra = h('i', { color: c.color });
    barra.style.setProperty('width', `${x.parte * 100}%`);
    return h('li', { class: 'fila' },
      h('span', { class: 'icono', color: c.color, 'aria-hidden': 'true' }, c.icono),
      h('span', { class: 'texto' },
        h('strong', {}, c.nombre),
        h('span', { class: 'barra' }, barra),
        h('small', {}, porcentaje.format(x.parte))),
      h('span', { class: 'cifra' }, L.euros(x.total)));
  }));
}

// ---------- Calendario ----------

/** Importe sin "€" para que quepa en una casilla. */
const corto = (centimos) => L.euros(centimos).replace(/\s*€/, '');

function seccionCalendario() {
  const { huecos, dias } = L.calendario(estado, mes);
  const hoy = L.isoLocal();
  if (!diaElegido.startsWith(mes)) diaElegido = hoy.startsWith(mes) ? hoy : '';
  const casilla = (d) => {
    const lineas = [
      d.gastado && ['gasto', `−${corto(d.gastado)}`, `gastado ${L.euros(d.gastado)}`],
      d.ingresado && ['ingreso', `+${corto(d.ingresado)}`, `ingresado ${L.euros(d.ingresado)}`],
      d.traspasado && ['traspaso', `⇄${corto(d.traspasado)}`, `traspasado ${L.euros(d.traspasado)}`],
      d.porCobrar.length && ['por-cobrar', corto(d.porCobrar.reduce((s, f) => s + f.importe, 0)), 'con gastos fijos por cobrar'],
    ].filter(Boolean);
    return h('button', {
      type: 'button',
      class: ['dia', d.fecha === hoy && 'hoy'].filter(Boolean).join(' '),
      'aria-pressed': String(d.fecha === diaElegido),
      'aria-label': [L.fechaEs(d.fecha), ...lineas.map((l) => l[2])].join(', '),
      onclick: () => { diaElegido = d.fecha; pintar(); },
    },
    h('b', {}, String(Number(d.fecha.slice(8)))),
    lineas.map(([clase, texto]) => h('span', { class: texto.length > 8 ? `${clase} largo` : clase }, texto)));
  };
  const elegido = dias.find((d) => d.fecha === diaElegido);
  const filas = elegido ? [
    ...elegido.movimientos.map(fila),
    ...elegido.traspasos.map(filaTraspaso),
    ...elegido.porCobrar.map((f) => {
      const c = categoria(f.categoriaId);
      return h('li', { class: 'fila pendiente' },
        h('span', { class: 'icono', color: c.color, 'aria-hidden': 'true' }, c.icono),
        h('span', { class: 'texto' }, h('strong', {}, f.nombre), h('small', {}, 'Por cobrar · Gasto fijo')),
        h('span', { class: 'cifra' }, L.euros(f.importe)));
    }),
  ] : [];
  return [
    h('div', { class: 'tarjeta calendario' },
      ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((n) => h('i', { 'aria-hidden': 'true' }, n)),
      Array.from({ length: huecos }, () => h('span')),
      dias.map(casilla)),
    h('p', { class: 'leyenda' },
      [['gasto', '− Gasto'], ['ingreso', '+ Ingreso'], ['traspaso', '⇄ Traspaso'], ['por-cobrar', 'Por cobrar']]
        .map(([clase, texto]) => h('span', { class: clase }, texto))),
    elegido ? h('h2', {}, L.fechaEs(elegido.fecha)) : h('p', { class: 'vacio' }, 'Toca un día para ver sus movimientos.'),
    elegido && (filas.length
      ? h('ul', { class: 'tarjeta lista' }, filas)
      : h('p', { class: 'vacio' }, 'No hay movimientos este día.')),
  ];
}

// ---------- Balance del mes ----------

function seccionBalance() {
  const b = L.balance(estado, mes);
  if (!b) return [h('p', { class: 'vacio' }, 'No hay movimientos ni traspasos en este mes.')];
  const { actual, anterior } = b;
  const linea = (nombre, valor, nota) => h('li', {},
    h('span', {}, nombre, nota && h('small', {}, nota)),
    h('span', { class: 'cifra' }, valor));
  // "bueno" indica si subir es buena noticia; en los traspasos no es ni buena ni mala.
  const cambio = (nombre, clave, bueno) => {
    const n = actual[clave] - anterior[clave];
    const clase = !n || bueno === null ? '' : (n > 0) === bueno ? 'sube' : 'baja';
    const texto = n ? `${n > 0 ? '▲ +' : '▼ −'}${L.euros(Math.abs(n))}` : 'Igual';
    return h('li', {},
      h('span', {}, nombre, h('small', {}, `Antes: ${conSigno(anterior[clave])}`)),
      h('span', { class: `cifra ${clase}` }, texto));
  };
  const excedidos = b.limites.filter((f) => f.queda < 0);
  const gastos = L.resumenMes(estado, mes);
  return [
    h('div', { class: 'tarjeta bloque sobrado' },
      h('small', {}, `Lo que ha sobrado${b.enCurso ? ' · En curso' : ''}`),
      h('strong', { class: actual.sobrado < 0 ? 'total baja' : 'total' }, conSigno(actual.sobrado))),
    h('h2', {}, 'El mes'),
    h('ul', { class: 'tarjeta desglose sin-total' },
      linea('Ingresos', L.euros(actual.ingresos)),
      linea('Gastos', L.euros(actual.gastos), b.porCobrar ? `${L.euros(b.porCobrar)} por cobrar` : null),
      linea('Ahorro', L.euros(actual.ahorro)),
      linea('Traspasos', L.euros(actual.traspasos))),
    h('h2', {}, 'Frente al mes anterior'),
    anterior
      ? h('ul', { class: 'tarjeta desglose sin-total comparacion' },
        cambio('Ingresos', 'ingresos', true),
        cambio('Gastos', 'gastos', false),
        cambio('Ahorro', 'ahorro', true),
        cambio('Traspasos', 'traspasos', null),
        cambio('Lo que ha sobrado', 'sobrado', true))
      : h('p', { class: 'vacio' }, 'Sin datos del mes anterior.'),
    h('h2', {}, 'Categorías con más gasto'),
    gastos.gastos ? listaCategorias(gastos) : h('p', { class: 'vacio' }, 'No hay gastos apuntados.'),
    h('h2', {}, 'Tus 3 gastos más grandes'),
    b.mayores.length ? lista(b.mayores) : h('p', { class: 'vacio' }, 'No hay gastos, aparte de los fijos.'),
    h('h2', {}, 'Límites'),
    excedidos.length
      ? h('ul', { class: 'tarjeta lista' }, excedidos.map((f) => h('li', { class: 'fila' },
        h('span', { class: 'icono', color: categoria(f.id).color, 'aria-hidden': 'true' }, categoria(f.id).icono),
        h('span', { class: 'texto' },
          h('strong', {}, categoria(f.id).nombre),
          h('small', {}, `Límite: ${L.euros(f.limite)}`)),
        h('span', { class: 'cifra baja' }, `Pasado en ${L.euros(-f.queda)}`))))
      : h('p', { class: 'vacio' }, b.limites.length ? 'No te has pasado de ningún límite.' : 'No hay límites puestos este mes.'),
  ];
}

// ---------- Evolución ----------

/** Barras horizontales: en el iPhone caben los doce importes sin amontonarse. */
function seccionEvolucion() {
  const meses = L.evolucion(estado, mes);
  const maximo = Math.max(1, ...meses.flatMap((m) => [m.gastos, m.ahorro]));
  const linea = (nombre, clase, valor) => {
    const barra = h('i', { class: clase });
    barra.style.setProperty('width', `${(valor / maximo) * 100}%`);
    return h('div', { class: 'serie' },
      h('small', {}, nombre),
      h('span', { class: 'pista', 'aria-hidden': 'true' }, barra),
      h('span', { class: 'cifra' }, L.euros(valor)));
  };
  return [
    h('h2', {}, 'Evolución'),
    h('ul', { class: 'tarjeta lista evolucion' }, meses.map((m) => h('li', {},
      h('h3', {}, L.nombreMes(m.mes)),
      linea('Gastos', 'gastos', m.gastos),
      linea('Ahorro', 'ahorro', m.ahorro)))),
  ];
}

// ---------- Límites por categoría ----------

function seccionLimites() {
  const { filas, sinAsignar } = L.limitesDelMes(estado, mes);
  const editable = mes >= L.isoLocal().slice(0, 7); // Los meses pasados solo se consultan.
  const libres = deTipo('gasto').filter((c) => !filas.some((f) => f.id === c.id));
  const pasos = (estado.pasos ?? []).filter((p) => p.mes === mes
    && filas.some((f) => f.id === p.origen) && filas.some((f) => f.id === p.destino));

  const fila = (f) => {
    const c = categoria(f.id);
    const barra = h('i', { color: f.queda < 0 ? '#e5484d' : c.color });
    barra.style.setProperty('width', `${f.limite > 0 ? Math.min(1, f.gastado / f.limite) * 100 : 100}%`);
    const contenido = [
      h('span', { class: 'icono', color: c.color, 'aria-hidden': 'true' }, c.icono),
      h('span', { class: 'texto' },
        h('strong', {}, c.nombre),
        h('span', { class: 'barra' }, barra),
        h('small', {}, `Llevas ${L.euros(f.gastado)} de ${L.euros(f.limite)}`),
        f.cambio !== 0 && h('small', {}, `Este mes: ${f.cambio > 0 ? '+' : '−'}${L.euros(Math.abs(f.cambio))}`)),
      h('span', { class: f.queda < 0 ? 'resto excedido' : 'resto' },
        h('small', {}, f.queda < 0 ? 'Te pasas' : 'Quedan'),
        h('span', { class: 'cifra' }, L.euros(Math.abs(f.queda)))),
    ];
    return h('li', {}, editable
      ? h('button', { type: 'button', class: 'fila', onclick: () => editarLimite(f.id) }, ...contenido)
      : h('div', { class: 'fila' }, ...contenido));
  };
  const accion = (texto, alTocar) => h('li', {}, h('button', { type: 'button', class: 'fila enlace', onclick: alTocar }, texto));

  return [
    h('h2', {}, 'Límites por categoría'),
    h('ul', { class: 'tarjeta lista' },
      h('li', { class: 'fila sin-asignar' },
        h('span', { class: 'texto' }, h('strong', {}, 'Sin asignar'), h('small', {}, 'Disponible que no está en ningún límite')),
        h('span', { class: sinAsignar < 0 ? 'cifra excedido' : 'cifra' }, L.euros(sinAsignar))),
      filas.map(fila),
      editable && libres.length > 0 && accion('+ Poner límite', () => editarLimite(null)),
      editable && filas.length > 1 && accion('⇄ Pasar dinero entre categorías', () => pasarEntreCategorias())),
    pasos.length > 0 && h('h2', {}, 'Cambios de este mes'),
    pasos.length > 0 && h('ul', { class: 'tarjeta lista' }, pasos.map((p) => {
      const contenido = [
        h('span', { class: 'texto' }, h('strong', {}, `${categoria(p.origen).nombre} → ${categoria(p.destino).nombre}`),
          editable && h('small', {}, 'Toca para deshacer')),
        h('span', { class: 'cifra' }, L.euros(p.importe)),
      ];
      return h('li', {}, editable
        ? h('button', { type: 'button', class: 'fila', onclick: () => deshacer(p) }, ...contenido)
        : h('div', { class: 'fila' }, ...contenido));
    })),
  ];
}

const campoImporte = (etiqueta, valor) => h('input', {
  class: 'importe', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', 'aria-label': etiqueta,
  value: valor ? L.importeEditable(valor) : '',
});
const conEuro = (campo) => h('div', { class: 'campo-importe' }, campo, h('span', { 'aria-hidden': 'true' }, '€'));

function editarLimite(id) {
  const elMes = mes;
  const actualLimite = id ? L.limiteBase(estado, id, elMes) : 0;
  const libres = deTipo('gasto').filter((c) => !L.limiteBase(estado, c.id, elMes));
  const cual = h('select', {}, libres.map((c) => h('option', { value: c.id }, `${c.icono} ${c.nombre}`)));
  const campo = campoImporte('Límite cada mes', actualLimite);
  const error = h('p', { class: 'error', role: 'alert' });
  const noBaja = 'Este mes ya has pasado dinero desde esta categoría. Deshaz antes ese cambio.';

  const guardar = async (categoriaId, importe) => {
    let posible = true;
    const bien = await cambiar((e) => { posible = L.ponerLimite(e, categoriaId, elMes, importe); });
    if (!posible) error.textContent = noBaja;
    return bien && posible;
  };

  abrirHoja(id ? `Límite de ${categoria(id).nombre}` : 'Poner límite', async () => {
    const importe = L.leerImporte(campo.value);
    if (!importe) { error.textContent = 'Escribe un importe mayor que cero, por ejemplo 100,00.'; campo.focus(); return false; }
    return guardar(id ?? cual.value, importe);
  },
  !id && h('label', { class: 'campo' }, 'Categoría', cual),
  h('p', {}, `Vale desde ${L.nombreMes(elMes)} y se repite cada mes. Los gastos fijos no cuentan.`),
  conEuro(campo),
  error,
  id && h('button', {
    type: 'button', class: 'peligro', onclick: async () => {
      if (!confirm(`¿Quitar el límite de "${categoria(id).nombre}" desde ${L.nombreMes(elMes)}?`)) return;
      if (await guardar(id, 0)) cerrarHoja();
    },
  }, 'Quitar límite'));
  if (!id) campo.focus();
}

function pasarEntreCategorias() {
  const elMes = mes;
  const { filas } = L.limitesDelMes(estado, elMes);
  const opciones = () => filas.map((f) => h('option', { value: f.id }, `${categoria(f.id).nombre} (quedan ${L.euros(Math.max(0, f.queda))})`));
  const origen = h('select', {}, opciones());
  const destino = h('select', {}, opciones());
  destino.value = filas[1].id;
  const campo = campoImporte('Importe a pasar');
  const error = h('p', { class: 'error', role: 'alert' });
  abrirHoja('Pasar dinero', async () => {
    const importe = L.leerImporte(campo.value);
    if (origen.value === destino.value) { error.textContent = 'Elige dos categorías distintas.'; return false; }
    if (!importe) { error.textContent = 'Escribe un importe mayor que cero.'; campo.focus(); return false; }
    let posible = true;
    const bien = await cambiar((e) => {
      posible = L.pasarDinero(e, { id: L.nuevoId(), mes: elMes, origen: origen.value, destino: destino.value, importe });
    });
    if (!posible) error.textContent = 'No puedes pasar más de lo que queda en la categoría de origen.';
    return bien && posible;
  },
  h('label', { class: 'campo' }, 'De', origen),
  h('label', { class: 'campo' }, 'A', destino),
  conEuro(campo),
  h('p', {}, `Solo vale para ${L.nombreMes(elMes)}.`),
  error);
  campo.focus();
}

async function deshacer(p) {
  if (!confirm(`¿Deshacer el paso de ${L.euros(p.importe)}?`)) return;
  let posible = true;
  await cambiar((e) => { posible = L.deshacerPaso(e, p.id); });
  if (!posible) alert('Ese dinero ya se ha pasado a otra categoría. Deshaz antes el último cambio.');
}

async function exportarPdf() {
  const nombre = `gastos-${mes}.pdf`;
  // Se genera al momento: el iPhone solo abre el menú de compartir justo tras el toque.
  const fichero = new File([crearPdfMes(estado, mes)], nombre, { type: 'application/pdf' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [fichero] })) {
    try {
      await navigator.share({ files: [fichero] });
    } catch (e) {
      if (e.name !== 'AbortError') alert('No se ha podido exportar el PDF.');
    }
  } else {
    const url = URL.createObjectURL(fichero);
    h('a', { href: url, download: nombre }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

function vistaAjustes() {
  const archivo = h('input', { type: 'file', accept: '.json,application/json', class: 'oculto', onchange: (e) => importar(e.target) });
  const grupo = (tipo, titulo) => [
    h('h2', {}, titulo),
    h('ul', { class: 'tarjeta lista' },
      deTipo(tipo).map((c) => h('li', {},
        h('button', { type: 'button', class: 'fila', onclick: () => editarCategoria(c.id) },
          h('span', { class: 'icono', color: c.color, 'aria-hidden': 'true' }, c.icono),
          h('span', { class: 'texto' }, h('strong', {}, c.nombre)),
          h('span', { 'aria-hidden': 'true' }, '›')))),
      h('li', {}, h('button', { type: 'button', class: 'fila enlace', onclick: () => editarCategoria(null, tipo) }, '+ Añadir categoría'))),
  ];
  return [
    h('h1', {}, 'Ajustes'),
    h('h2', {}, 'Copia de seguridad'),
    h('div', { class: 'tarjeta bloque' },
      h('p', {}, estado.ultimaCopia
        ? `Última copia: ${L.fechaEs(L.isoLocal(new Date(estado.ultimaCopia)))}`
        : 'Todavía no has hecho ninguna copia.'),
      h('button', { type: 'button', class: 'principal', onclick: exportar }, 'Exportar copia'),
      h('button', { type: 'button', class: 'secundario', onclick: () => archivo.click() }, 'Importar copia'),
      archivo,
      h('small', {}, 'El archivo contiene todos tus movimientos sin cifrar. Si lo guardas en iCloud Drive, saldrá del iPhone.')),
    h('h2', {}, 'Bloqueo con Face ID'),
    ajusteBloqueo(),
    h('h2', {}, 'Gastos fijos'),
    h('ul', { class: 'tarjeta lista' },
      (estado.fijos ?? []).map(filaFijo),
      h('li', {}, h('button', { type: 'button', class: 'fila enlace', onclick: () => editarFijo(null) }, '+ Añadir gasto fijo'))),
    ...grupo('gasto', 'Categorías de gasto'),
    ...grupo('ingreso', 'Categorías de ingreso'),
    h('p', { class: 'vacio' }, 'Tus datos se guardan solo en este dispositivo.'),
  ];
}

// ---------- Bloqueo con Face ID ----------

let llave; // identificador de la llave de acceso; sin él no hay bloqueo
let bloqueada = false;
let pidiendo = 0; // peticiones de Face ID en marcha
let probadoSolo = false;
let cancelarPeticion;
let abrirCerrojo; // resuelve la espera cuando se desbloquea
let esperaCerrojo = Promise.resolve();

const desbloqueada = () => esperaCerrojo;

const errorCerrojo = h('p', { class: 'error', role: 'alert' });
const cerrojo = h('dialog', { id: 'cerrojo', 'aria-label': 'Gastos bloqueada' },
  h('div', {},
    h('p', { class: 'candado', 'aria-hidden': 'true' }, '🔒'),
    h('h2', {}, 'Gastos está bloqueada'),
    h('button', { type: 'button', class: 'principal', onclick: () => desbloquear(true) }, 'Desbloquear con Face ID'),
    errorCerrojo,
    h('button', { type: 'button', class: 'enlace', onclick: () => llaveNueva() }, 'He borrado la llave: crear una nueva')));
cerrojo.addEventListener('cancel', (e) => e.preventDefault());
cerrojo.addEventListener('close', () => { if (bloqueada && !cerrojo.open) cerrojo.showModal(); });
document.body.append(cerrojo);

function bloquear() {
  if (!bloqueada) {
    bloqueada = true;
    esperaCerrojo = new Promise((ok) => { abrirCerrojo = ok; });
    soltarTeclado();
    errorCerrojo.textContent = '';
    document.body.classList.add('bloqueado');
    cerrojo.showModal();
    probadoSolo = false;
    probarSolo();
  }
  return esperaCerrojo;
}

/** Intenta pedir Face ID sin tocar nada, una sola vez; si iOS no lo permite, queda el botón. */
function probarSolo() {
  if (document.hidden || probadoSolo) return;
  probadoSolo = true;
  desbloquear(false);
}

function abrir() {
  if (!bloqueada) return;
  bloqueada = false;
  cancelarPeticion?.abort();
  document.body.classList.remove('bloqueado');
  cerrojo.close();
  abrirCerrojo();
  refrescar();
}

async function pedirFaceId(peticion) {
  pidiendo++;
  try {
    return await peticion();
  } finally {
    pidiendo--;
    if (document.hidden && llave) bloquear();
  }
}

async function desbloquear(tocado) {
  cancelarPeticion?.abort();
  cancelarPeticion = new AbortController();
  const { signal } = cancelarPeticion;
  errorCerrojo.textContent = '';
  try {
    await pedirFaceId(() => comprobarLlave(llave, signal));
    abrir();
  } catch {
    if (tocado && !signal.aborted) errorCerrojo.textContent = 'No se ha podido desbloquear. Vuelve a intentarlo.';
  }
}

/** Para recuperar el acceso: crear la llave exige Face ID o el código de este iPhone. */
async function llaveNueva() {
  cancelarPeticion?.abort();
  errorCerrojo.textContent = '';
  try {
    const nueva = await pedirFaceId(crearLlave);
    await guardarLlave(nueva);
    llave = nueva;
    abrir();
  } catch {
    errorCerrojo.textContent = 'No se ha podido crear la llave. Vuelve a intentarlo; si se repite, revisa el llavero de iCloud.';
  }
}

function ajusteBloqueo() {
  if (!llave && !disponible()) {
    return h('div', { class: 'tarjeta bloque' }, h('p', {}, 'Este dispositivo no permite el bloqueo.'));
  }
  return h('div', { class: 'tarjeta bloque' },
    h('p', {}, llave ? 'Activado: se pide Face ID al abrir la app y al volver.' : 'Desactivado.'),
    llave
      ? h('button', { type: 'button', class: 'secundario', onclick: desactivarBloqueo }, 'Desactivar bloqueo')
      : h('button', { type: 'button', class: 'secundario', onclick: activarBloqueo }, 'Activar bloqueo'),
    h('small', {}, 'Tapa la app, pero no cifra los datos ni protege las copias o los PDF. Quien sepa el código del iPhone puede entrar.'));
}

/** En dos toques, porque iOS puede exigir un toque para cada petición de Face ID. */
function activarBloqueo() {
  let creada;
  const error = h('p', { class: 'error', role: 'alert' });
  const probar = h('button', { type: 'button', class: 'secundario', disabled: true }, '2. Probar Face ID y activar');
  const crear = h('button', { type: 'button', class: 'principal' }, '1. Crear llave de acceso');
  crear.addEventListener('click', async () => {
    error.textContent = '';
    try {
      creada = await pedirFaceId(crearLlave);
      crear.disabled = true;
      probar.disabled = false;
    } catch {
      error.textContent = 'No se ha podido crear la llave. Vuelve a intentarlo; si se repite, revisa el llavero de iCloud.';
    }
  });
  probar.addEventListener('click', async () => {
    error.textContent = '';
    try {
      await pedirFaceId(() => comprobarLlave(creada));
      await guardarLlave(creada);
      llave = creada;
      cerrarHoja();
      pintar();
      avisar('Bloqueo activado');
    } catch {
      error.textContent = 'La prueba ha fallado. El bloqueo sigue desactivado.';
    }
  });
  abrirHoja('Activar bloqueo', null,
    h('p', {}, 'Antes, exporta una copia de seguridad. La llave se guardará en la app Contraseñas con el nombre «Gastos».'),
    crear, probar, error);
}

async function desactivarBloqueo() {
  try {
    await pedirFaceId(() => comprobarLlave(llave));
    await borrarLlave();
    llave = undefined;
    abrir(); // Por si se ha salido de la app mientras se desactivaba.
    pintar();
    avisar('Bloqueo desactivado');
  } catch {
    alert('No se ha comprobado Face ID. El bloqueo sigue activado.');
  }
}

const VISTAS = { inicio: vistaInicio, cuentas: vistaCuentas, movimientos: vistaMovimientos, mes: vistaMes, ajustes: vistaAjustes };

function pintar() {
  vista.replaceChildren(...VISTAS[actual]().filter(Boolean));
  for (const b of document.querySelectorAll('#barra [data-vista]')) {
    b.setAttribute('aria-current', b.dataset.vista === (actual === 'cuentas' ? 'inicio' : actual) ? 'page' : 'false');
  }
}

function ir(nombre) {
  soltarTeclado(); // El buscador de Movimientos también abre el teclado.
  actual = nombre;
  pintar();
  window.scrollTo(0, 0);
}

// ---------- Mis cuentas ----------

const nCuentas = (n) => `${n} ${n === 1 ? 'cuenta' : 'cuentas'}`;

function tarjetaCuentas() {
  const cuentas = estado.cuentas ?? [];
  return h('button', { type: 'button', class: 'tarjeta total-cuentas', onclick: () => ir('cuentas') },
    h('span', { class: 'texto' },
      h('small', {}, 'Total en mis cuentas'),
      cuentas.length
        ? h('strong', {}, L.euros(L.totalCuentas(cuentas)))
        : h('span', {}, 'Añade tu primera cuenta'),
      cuentas.length > 0 && h('small', {}, nCuentas(cuentas.length))),
    h('span', { 'aria-hidden': 'true' }, '›'));
}

function vistaCuentas() {
  const cuentas = estado.cuentas ?? [];
  return [
    h('button', { type: 'button', class: 'enlace volver', onclick: () => ir('inicio') }, '‹ Inicio'),
    h('h1', {}, 'Mis cuentas'),
    cuentas.length > 0 && h('div', { class: 'tarjeta bloque' },
      h('small', {}, 'Total'),
      h('strong', { class: 'total' }, L.euros(L.totalCuentas(cuentas)))),
    !cuentas.length && h('p', { class: 'vacio' }, 'Todavía no has añadido ninguna cuenta.'),
    h('ul', { class: 'tarjeta lista cuentas' },
      cuentas.map((c) => h('li', {},
        h('button', { type: 'button', class: 'fila', onclick: () => editarCuenta(c.id) },
          h('span', { class: 'texto' },
            h('strong', {}, c.banco),
            c.id === estado.principal && h('small', {}, '⭐ Cuenta principal'),
            c.nota && h('small', {}, c.nota),
            h('small', {}, `Actualizado: ${L.fechaEs(c.actualizado)}`)),
          h('span', { class: 'cifra' }, L.euros(c.importe))))),
      h('li', {}, h('button', { type: 'button', class: 'fila enlace', onclick: () => editarCuenta(null) }, '+ Añadir cuenta'))),
    ...seccionPatrimonio(),
    h('h2', {}, 'Traspasos'),
    h('ul', { class: 'tarjeta lista' },
      L.ordenados(estado.traspasos ?? []).map(filaTraspaso),
      h('li', {}, h('button', { type: 'button', class: 'fila enlace', onclick: () => editarTraspaso(null) }, '+ Añadir traspaso'))),
  ];
}

// ---------- Evolución del patrimonio ----------

const conSigno = (n) => (n < 0 ? `−${L.euros(-n)}` : L.euros(n));

function seccionPatrimonio() {
  const meses = L.patrimonio(estado);
  if (!meses.length) return [];
  const maximo = Math.max(1, ...meses.map((m) => Math.abs(m.total ?? 0)));
  const cambio = (n) => {
    if (n === null) return null;
    if (!n) return h('small', {}, 'Sin cambios');
    return h('small', { class: n > 0 ? 'sube' : 'baja' }, `${n > 0 ? '▲ +' : '▼ −'}${L.euros(Math.abs(n))}`);
  };
  const fila = (m) => {
    if (m.total === null) {
      return h('li', { class: 'mes-patrimonio hueco' }, h('h3', {}, L.nombreMes(m.mes)), h('small', {}, 'Sin datos'));
    }
    const barra = h('i', { class: m.total < 0 ? 'negativo' : '' });
    barra.style.setProperty('width', `${(Math.abs(m.total) / maximo) * 100}%`);
    const abierto = mesAbierto === m.mes;
    return h('li', {},
      h('button', {
        type: 'button', class: 'mes-patrimonio', 'aria-expanded': String(abierto),
        onclick: () => { mesAbierto = abierto ? '' : m.mes; pintar(); },
      },
      h('h3', {}, L.nombreMes(m.mes), m.enCurso ? ' · En curso' : ''),
      h('span', { class: 'cifra' }, conSigno(m.total)),
      h('span', { class: 'pista', 'aria-hidden': 'true' }, barra),
      cambio(m.cambio)),
      abierto && h('div', { class: 'detalle-patrimonio' },
        m.cuentas.map((c) => h('p', {},
          h('span', {}, c.banco, h('small', {}, `Actualizado: ${L.fechaEs(c.actualizado)}`)),
          h('span', { class: 'cifra' }, conSigno(c.importe)))),
        h('button', { type: 'button', class: 'peligro', onclick: () => borrarMes(m) }, 'Borrar este mes')));
  };
  return [
    h('h2', {}, 'Evolución del patrimonio'),
    h('ul', { class: 'tarjeta lista patrimonio' }, meses.map(fila)),
  ];
}

async function borrarMes(m) {
  const despues = m.enCurso
    ? 'Como es el mes en curso, se volverá a guardar con tus saldos cuando abras la app o cambies una cuenta.'
    : 'La app no lo volverá a crear.';
  if (!confirm(`¿Borrar ${L.nombreMes(m.mes)} del historial? ${despues}`)) return;
  mesAbierto = '';
  await cambiar((e) => { delete e.historial[m.mes]; });
}

const banco = (id) => estado.cuentas?.find((c) => c.id === id)?.banco ?? 'Cuenta borrada';

function filaTraspaso(t) {
  return h('li', {},
    h('button', { type: 'button', class: 'fila', onclick: () => editarTraspaso(t.id) },
      h('span', { class: 'texto' },
        h('strong', {}, `${banco(t.origen)} → ${banco(t.destino)}`),
        h('small', {}, [L.fechaEs(t.fecha), t.esAhorro && 'Ahorro del mes', !t.dePrincipal && 'No resta del disponible'].filter(Boolean).join(' · '))),
      h('span', { class: 'cifra' }, L.euros(t.importe))));
}

function editarTraspaso(id) {
  const original = estado.traspasos?.find((t) => t.id === id);
  const cuentas = estado.cuentas ?? [];
  if (!original && (cuentas.length < 2 || !cuentas.some((c) => c.id === estado.principal))) {
    alert('Para apuntar traspasos necesitas al menos dos cuentas y marcar una como principal.');
    return;
  }
  const opciones = (elegida) => h('select', {}, cuentas.map((c) =>
    h('option', { value: c.id, selected: c.id === elegida }, c.banco)));
  const origen = opciones(original?.origen ?? estado.principal);
  const destino = opciones(original?.destino ?? cuentas.find((c) => c.id !== estado.principal)?.id);
  const importe = h('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00',
    value: original ? L.importeEditable(original.importe) : '',
  });
  const fechaTexto = h('span', {}, L.fechaEs(original?.fecha ?? L.isoLocal()));
  const fecha = h('input', {
    type: 'date', value: original?.fecha ?? L.isoLocal(), 'aria-label': 'Fecha',
    onchange: () => { fechaTexto.textContent = L.fechaEs(fecha.value || L.isoLocal()); },
    onclick: () => { try { fecha.showPicker(); } catch { /* iOS lo abre solo */ } },
  });
  const esAhorro = h('input', { type: 'checkbox', checked: original?.esAhorro ?? false });
  const error = h('p', { class: 'error', role: 'alert' });
  const quitar = (e) => {
    const t = e.traspasos.find((x) => x.id === id);
    L.aplicarTraspaso(e, t, -1);
    e.traspasos = e.traspasos.filter((x) => x.id !== id);
  };

  async function borrar() {
    if (!confirm('¿Borrar este traspaso? El importe volverá a la cuenta de origen.')) return;
    if (await cambiar(quitar)) cerrarHoja();
  }

  abrirHoja(original ? 'Editar traspaso' : 'Nuevo traspaso', async () => {
    const centimos = L.leerImporte(importe.value);
    if (!centimos) { error.textContent = 'Escribe un importe mayor que cero, por ejemplo 200,00.'; return false; }
    if (!origen.value || !destino.value || origen.value === destino.value) { error.textContent = 'Elige dos cuentas distintas.'; return false; }
    const nuevo = {
      id: original?.id ?? L.nuevoId(), creado: original?.creado ?? Date.now(),
      fecha: fecha.value || L.isoLocal(), importe: centimos, origen: origen.value, destino: destino.value,
      esAhorro: esAhorro.checked,
      // Cambiar de cuenta principal no reescribe los traspasos ya hechos.
      dePrincipal: original?.origen === origen.value ? original.dePrincipal : origen.value === estado.principal,
    };
    return cambiar((e) => {
      e.traspasos ??= [];
      // Si no cambian cuentas ni importe, los saldos se quedan como están.
      const mismo = original && original.origen === nuevo.origen && original.destino === nuevo.destino && original.importe === nuevo.importe;
      if (original && !mismo) quitar(e);
      if (!mismo) L.aplicarTraspaso(e, nuevo);
      const i = e.traspasos.findIndex((x) => x.id === nuevo.id);
      if (i >= 0) e.traspasos[i] = nuevo;
      else e.traspasos.push(nuevo);
    });
  },
  h('label', { class: 'campo' }, 'Desde', origen),
  h('label', { class: 'campo' }, 'Hacia', destino),
  h('label', { class: 'campo' }, 'Importe (€)', importe),
  h('div', { class: 'campo' }, 'Fecha', h('div', { class: 'fecha' }, fechaTexto, fecha)),
  h('label', { class: 'casilla' }, esAhorro, 'Es mi ahorro del mes'),
  error,
  original && h('button', { type: 'button', class: 'peligro', onclick: borrar }, 'Borrar traspaso'));
}

function editarCuenta(id) {
  const original = estado.cuentas?.find((c) => c.id === id);
  const banco = h('input', { type: 'text', maxlength: '40', autocomplete: 'off', value: original?.banco ?? '' });
  const importe = h('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00',
    value: original ? L.importeEditable(Math.abs(original.importe)) : '',
  });
  // El teclado decimal del iPhone no tiene el signo menos.
  const signo = h('input', { type: 'checkbox', checked: original?.importe < 0 });
  const nota = h('input', { type: 'text', maxlength: '80', autocomplete: 'off', placeholder: 'Opcional', value: original?.nota ?? '' });
  const esPrincipal = h('input', { type: 'checkbox', checked: Boolean(original) && original.id === estado.principal });
  const error = h('p', { class: 'error', role: 'alert' });

  async function borrar() {
    if (!confirm(`¿Borrar la cuenta "${original.banco}"? Sus traspasos se quedan apuntados.`)) return;
    if (await cambiar((e) => {
      e.cuentas = e.cuentas.filter((c) => c.id !== id);
      if (e.principal === id) e.principal = null;
    })) cerrarHoja();
  }

  abrirHoja(original ? 'Editar cuenta' : 'Nueva cuenta', async () => {
    const nombre = banco.value.trim();
    const valor = L.leerImporte(importe.value);
    if (!nombre) { error.textContent = 'Escribe el nombre del banco.'; return false; }
    if (valor === null) { error.textContent = 'Escribe un importe, por ejemplo 850,00.'; return false; }
    const centimos = signo.checked && valor ? -valor : valor;
    const nueva = {
      id: original?.id ?? L.nuevoId(), banco: nombre, importe: centimos, nota: nota.value.trim(),
      // La fecha es la del último cambio de importe.
      actualizado: original?.importe === centimos ? original.actualizado : L.isoLocal(),
    };
    return cambiar((e) => {
      e.cuentas ??= [];
      const i = e.cuentas.findIndex((c) => c.id === nueva.id);
      if (i >= 0) e.cuentas[i] = nueva;
      else e.cuentas.push(nueva);
      if (esPrincipal.checked) e.principal = nueva.id;
      else if (e.principal === nueva.id) e.principal = null;
    });
  },
  h('label', { class: 'campo' }, 'Banco', banco),
  h('label', { class: 'campo' }, 'Importe (€)', importe),
  h('label', { class: 'casilla' }, signo, 'Está en negativo'),
  h('label', { class: 'campo' }, 'Nota (sin IBAN ni claves)', nota),
  h('label', { class: 'casilla' }, esPrincipal, 'Es mi cuenta principal (cobro la nómina)'),
  error,
  original && h('button', { type: 'button', class: 'peligro', onclick: borrar }, 'Borrar cuenta'));
  if (!original) banco.focus();
}

// ---------- Gastos fijos ----------

const avisarFijos = (n) => avisar(n === 1 ? 'Se ha apuntado 1 gasto fijo' : `Se han apuntado ${n} gastos fijos`);

/** Guarda un cambio y, de paso, apunta lo que ya toque. */
async function cambiarFijos(modificar) {
  let nuevos = 0;
  const bien = await cambiar((e) => {
    e.fijos ??= [];
    modificar?.(e);
    nuevos = L.apuntarFijos(e);
  });
  if (bien && nuevos) avisarFijos(nuevos);
  return bien;
}

let apuntando = false;
async function apuntarPendientes() {
  if (apuntando || !L.apuntarFijos(structuredClone(estado))) return;
  apuntando = true;
  try { await cambiarFijos(); } finally { apuntando = false; }
}

function filaFijo(f) {
  const c = categoria(f.categoriaId);
  return h('li', {},
    h('button', { type: 'button', class: 'fila', onclick: () => editarFijo(f.id) },
      h('span', { class: 'icono', color: c.color, 'aria-hidden': 'true' }, c.icono),
      h('span', { class: 'texto' },
        h('strong', {}, f.nombre),
        h('small', {}, f.activo ? `Día ${f.dia} · Próximo: ${L.fechaEs(L.fechaEnMes(f.siguiente, f.dia))}` : `Día ${f.dia} · Pausado`)),
      h('span', { class: 'cifra' }, L.euros(f.importe))));
}

function editarFijo(id) {
  const original = estado.fijos?.find((f) => f.id === id);
  const nombre = h('input', { type: 'text', maxlength: '60', autocomplete: 'off', value: original?.nombre ?? '' });
  const importe = h('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00',
    value: original ? L.importeEditable(original.importe) : '',
  });
  const destino = h('select', {}, deTipo('gasto').map((c) =>
    h('option', { value: c.id, selected: c.id === original?.categoriaId }, `${c.icono} ${c.nombre}`)));
  const hoyDia = Number(L.isoLocal().slice(8));
  const dia = h('select', { onchange: () => verCasilla() }, Array.from({ length: 31 }, (_, i) =>
    h('option', { value: String(i + 1), selected: i + 1 === (original?.dia ?? hoyDia) }, String(i + 1))));
  const esteMes = h('input', { type: 'checkbox' });
  const casilla = h('label', { class: 'casilla' }, esteMes, 'Apuntar también el de este mes');
  // Solo tiene sentido al crearlo, si el día de este mes ya ha pasado.
  const verCasilla = () => {
    casilla.hidden = Boolean(original) || L.primerMes(Number(dia.value)) === L.isoLocal().slice(0, 7);
  };
  verCasilla();
  const error = h('p', { class: 'error', role: 'alert' });

  async function alternar() {
    const bien = await cambiarFijos((e) => {
      const f = e.fijos.find((x) => x.id === id);
      f.activo = !f.activo;
      // Al reactivar no se apuntan los meses en pausa.
      const primero = L.primerMes(f.dia);
      if (f.activo && f.siguiente < primero) f.siguiente = primero;
    });
    if (bien) cerrarHoja();
  }

  async function borrar() {
    if (!confirm(`¿Borrar el gasto fijo "${original.nombre}"? Lo ya apuntado se queda.`)) return;
    if (await cambiarFijos((e) => { e.fijos = e.fijos.filter((x) => x.id !== id); })) cerrarHoja();
  }

  abrirHoja(original ? 'Editar gasto fijo' : 'Nuevo gasto fijo', async () => {
    const limpio = nombre.value.trim();
    const centimos = L.leerImporte(importe.value);
    if (!limpio) { error.textContent = 'Ponle un nombre.'; return false; }
    if (!centimos) { error.textContent = 'Escribe un importe mayor que cero, por ejemplo 12,50.'; return false; }
    const n = Number(dia.value);
    const nuevo = {
      id: original?.id ?? L.nuevoId(), nombre: limpio, importe: centimos, categoriaId: destino.value, dia: n,
      activo: original?.activo ?? true,
      siguiente: original?.siguiente ?? (!casilla.hidden && esteMes.checked ? L.isoLocal().slice(0, 7) : L.primerMes(n)),
    };
    return cambiarFijos((e) => {
      const i = e.fijos.findIndex((x) => x.id === nuevo.id);
      if (i >= 0) e.fijos[i] = nuevo;
      else e.fijos.push(nuevo);
    });
  },
  h('label', { class: 'campo' }, 'Nombre', nombre),
  h('label', { class: 'campo' }, 'Importe (€)', importe),
  h('label', { class: 'campo' }, 'Categoría', destino),
  h('label', { class: 'campo' }, 'Día del mes', dia),
  casilla,
  error,
  original && h('button', { type: 'button', class: 'secundario', onclick: alternar }, original.activo ? 'Pausar' : 'Reactivar'),
  original && h('button', { type: 'button', class: 'peligro', onclick: borrar }, 'Borrar gasto fijo'));
  if (!original) nombre.focus();
}

// ---------- Importar pagos de Apple Pay ----------

function botonApplePay() {
  const archivo = h('input', { type: 'file', accept: '.txt,text/plain', class: 'oculto', onchange: (e) => leerPagos(e.target) });
  return h('div', {},
    h('button', { type: 'button', class: 'secundario importar', onclick: () => archivo.click() }, 'Importar pagos de Apple Pay'),
    archivo);
}

async function leerPagos(entrada) {
  const fichero = entrada.files[0];
  entrada.value = '';
  if (!fichero) return;
  await desbloqueada(); // Si al elegir el archivo se ha bloqueado, espera a Face ID.
  let texto;
  try {
    texto = await fichero.text();
  } catch {
    alert('No se ha podido leer el archivo.');
    return;
  }
  const r = L.pagosPendientes(texto, estado.importados);
  if (!r.pendientes.length && !r.ilegibles.length) {
    avisar(r.yaRevisados ? 'No hay pagos nuevos' : 'El archivo está vacío');
    return;
  }
  revisarPagos(r);
}

function revisarPagos({ pendientes, ilegibles, yaRevisados }) {
  const filas = pendientes.map((p) => {
    const tipo = p.importe < 0 ? 'ingreso' : 'gasto';
    const importe = h('input', {
      type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00',
      value: p.importe ? L.importeEditable(Math.abs(p.importe)) : '',
    });
    const comercio = h('input', { type: 'text', autocomplete: 'off', maxlength: '60', value: p.comercio.slice(0, 60) });
    const elegida = L.categoriaSugerida(estado, tipo, p.comercio);
    const destino = h('select', {}, deTipo(tipo).map((c) =>
      h('option', { value: c.id, selected: c.id === elegida }, `${c.icono} ${c.nombre}`)));
    const descartar = h('input', { type: 'checkbox' });
    const titulo = `${L.fechaEs(p.fecha)} · ${p.hora}${tipo === 'ingreso' ? ' · Devolución' : ''}`;
    const caja = h('div', { class: 'tarjeta pago', role: 'group', 'aria-label': titulo },
      h('h3', {}, titulo),
      h('label', { class: 'campo' }, 'Comercio', comercio),
      h('label', { class: 'campo' }, 'Importe (€)', importe),
      !p.importe && h('p', { class: 'error' }, `No se entiende el importe${p.importeTexto ? ` "${p.importeTexto}"` : ''}. Escríbelo o descarta el pago.`),
      h('label', { class: 'campo' }, 'Categoría', destino),
      p.tarjeta && h('small', {}, p.tarjeta),
      h('label', { class: 'casilla' }, descartar, 'Descartar (rechazado o repetido)'));
    return { p, tipo, importe, comercio, destino, descartar, caja };
  });
  const error = h('p', { class: 'error', role: 'alert' });

  async function confirmar() {
    const nuevos = [];
    const revisados = [];
    for (const f of filas) {
      if (f.descartar.checked) { revisados.push(f.p.clave); continue; }
      const centimos = L.leerImporte(f.importe.value);
      if (!centimos) {
        error.textContent = 'Falta un importe. Escríbelo o marca "Descartar".';
        f.caja.scrollIntoView({ block: 'center' });
        return false;
      }
      revisados.push(f.p.clave);
      nuevos.push({
        id: L.nuevoId(), tipo: f.tipo, importe: centimos, categoriaId: f.destino.value,
        comercio: f.comercio.value.trim(), fecha: f.p.fecha, creado: f.p.momento,
      });
    }
    const bien = await cambiar((e) => {
      e.movimientos.push(...nuevos);
      e.importados ??= {};
      for (const clave of revisados) e.importados[clave] = (e.importados[clave] ?? 0) + 1;
    });
    if (bien) avisar(nuevos.length === 1 ? '1 pago importado' : `${nuevos.length} pagos importados`);
    return bien;
  }

  abrirHoja('Revisar pagos', filas.length ? confirmar : null,
    h('p', { class: 'balance' }, [
      filas.length === 1 ? '1 pago nuevo' : `${filas.length} pagos nuevos`,
      yaRevisados && `${yaRevisados} ya revisados antes`,
    ].filter(Boolean).join(' · ')),
    error,
    ...filas.map((f) => f.caja),
    ilegibles.length > 0 && h('div', { class: 'tarjeta pago' },
      h('strong', {}, 'Líneas que no se han podido leer'),
      ...ilegibles.slice(0, 20).map((l) => h('small', {}, l))));
}

// ---------- Categorías y copias ----------

function editarCategoria(id, tipoNuevo) {
  const original = categoria(id);
  const c = original ? { ...original } : { id: L.nuevoId(), nombre: '', tipo: tipoNuevo, icono: '🏷️', color: L.PALETA[4] };
  const nombre = h('input', { type: 'text', maxlength: '30', value: c.nombre, autocomplete: 'off' });
  const icono = h('input', { type: 'text', maxlength: '8', value: c.icono, autocomplete: 'off' });
  const nomina = h('input', { type: 'checkbox', checked: L.esNomina(original) });
  const colores = h('div', { class: 'colores' });
  const pintarColores = () => colores.replaceChildren(...L.PALETA.map((color, i) =>
    h('button', {
      type: 'button', color, 'aria-label': `Color ${i + 1}`, 'aria-pressed': String(c.color === color),
      onclick: () => { c.color = color; pintarColores(); },
    })));
  pintarColores();
  const error = h('p', { class: 'error', role: 'alert' });

  const usos = estado.movimientos.filter((m) => m.categoriaId === c.id).length;
  const usosFijos = (estado.fijos ?? []).filter((f) => f.categoriaId === c.id).length;
  const queSeMueve = [usos && nMovimientos(usos), usosFijos && `${usosFijos} ${usosFijos === 1 ? 'gasto fijo' : 'gastos fijos'}`]
    .filter(Boolean).join(' y ');
  const otras = deTipo(c.tipo).filter((x) => x.id !== c.id);
  const destino = h('select', {}, otras.map((x) => h('option', { value: x.id }, `${x.icono} ${x.nombre}`)));

  async function borrar() {
    const aviso = queSeMueve
      ? `¿Borrar "${original.nombre}"? ${usos + usosFijos === 1 ? 'Se moverá' : 'Se moverán'} ${queSeMueve} a "${otras.find((x) => x.id === destino.value).nombre}".`
      : `¿Borrar "${original.nombre}"?`;
    if (!confirm(aviso)) return;
    const nuevoDestino = destino.value;
    const bien = await cambiar((e) => {
      for (const x of [...e.movimientos, ...(e.fijos ?? [])]) if (x.categoriaId === c.id) x.categoriaId = nuevoDestino;
      e.categorias = e.categorias.filter((x) => x.id !== c.id);
      delete e.limites?.[c.id];
      e.pasos = (e.pasos ?? []).filter((p) => p.origen !== c.id && p.destino !== c.id);
    });
    if (bien) cerrarHoja();
  }

  abrirHoja(original ? 'Editar categoría' : 'Nueva categoría', async () => {
    const limpio = nombre.value.trim();
    if (!limpio) { error.textContent = 'Ponle un nombre.'; return false; }
    const nueva = { ...c, nombre: limpio, icono: icono.value.trim() || '🏷️' };
    if (c.tipo === 'ingreso') nueva.esNomina = nomina.checked;
    return cambiar((e) => {
      const i = e.categorias.findIndex((x) => x.id === nueva.id);
      if (i >= 0) e.categorias[i] = nueva;
      else e.categorias.push(nueva);
    });
  },
  h('label', { class: 'campo' }, 'Nombre', nombre),
  h('label', { class: 'campo' }, 'Icono (un emoji)', icono),
  h('div', { class: 'campo' }, 'Color', colores),
  c.tipo === 'ingreso' && h('label', { class: 'casilla' }, nomina, 'Es nómina (desde el día 20, para el mes siguiente)'),
  error,
  original && otras.length > 0 && queSeMueve && h('label', { class: 'campo' }, `Al borrar, mover ${queSeMueve} a`, destino),
  original && otras.length > 0 && h('button', { type: 'button', class: 'peligro', onclick: borrar }, 'Borrar categoría'));
  if (!original) nombre.focus();
}

async function exportar() {
  const nombre = `gastos-copia-${L.isoLocal()}.json`;
  const fichero = new File([L.crearCopia({ ...estado, ultimaCopia: new Date().toISOString() })], nombre, { type: 'application/json' });
  // En el iPhone, la hoja de compartir permite "Guardar en Archivos"; una descarga normal falla.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [fichero] })) {
    try {
      await navigator.share({ files: [fichero] });
    } catch (e) {
      if (e.name !== 'AbortError') alert('No se ha podido exportar la copia.');
      return;
    }
  } else {
    const url = URL.createObjectURL(fichero);
    h('a', { href: url, download: nombre }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  if (await cambiar((e) => { e.ultimaCopia = new Date().toISOString(); })) avisar('Copia creada');
}

async function importar(entrada) {
  const fichero = entrada.files[0];
  entrada.value = '';
  if (!fichero) return;
  await desbloqueada(); // Si al elegir el archivo se ha bloqueado, espera a Face ID.
  let datos;
  try {
    datos = L.leerCopia(await fichero.text());
  } catch (e) {
    alert(e.message);
    return;
  }
  if (!confirm(`La copia tiene ${nMovimientos(datos.movimientos.length)} y sustituirá todo lo que hay ahora (${nMovimientos(estado.movimientos.length)}). ¿Continuar?`)) return;
  const bien = await cambiar((e) => {
    for (const k of Object.keys(e)) delete e[k];
    Object.assign(e, datos);
  });
  if (bien) {
    avisar('Copia importada');
    await iniciarAviso();
    await apuntarPendientes();
  }
}

// ---------- Arranque ----------

for (const b of document.querySelectorAll('#barra [data-vista]')) {
  b.addEventListener('click', () => ir(b.dataset.vista));
}
$('#anadir').addEventListener('click', () => editarMovimiento());
// Al abrir o volver: guarda la foto del mes en curso, si ha cambiado.
async function anotarMes() {
  if (L.anotarPatrimonio(structuredClone(estado))) await cambiar((e) => { L.anotarPatrimonio(e); });
}

function refrescar() {
  if (estado && !hoja.open) {
    pintar();
    anotarMes().then(apuntarPendientes);
  }
}
// Al volver a la app otro día, "hoy" y el saldo se actualizan.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // Se tapa al salir, para que no se vea al volver. El propio aviso de Face ID no cuenta.
    if (llave && !pidiendo) { probadoSolo = false; bloquear(); }
    return;
  }
  if (bloqueada) { probarSolo(); return; }
  refrescar();
});

try {
  estado = (await cargar()) ?? L.estadoInicial();
  llave = await cargarLlave();
  if (llave) await bloquear(); // No se pinta ningún dato hasta desbloquear.
  pintar();
  await iniciarAviso();
  await anotarMes();
  apuntarPendientes();
} catch {
  // Sin lectura fiable no se deja escribir, para no pisar datos existentes.
  $('#barra').hidden = true;
  vista.replaceChildren(h('p', { class: 'vacio' }, 'No se han podido leer tus datos. Cierra la app y vuelve a abrirla.'));
}

navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
