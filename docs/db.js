// Todo se guarda en IndexedDB, dentro del propio iPhone.
// Un único registro: cada guardado es atómico (o entra entero o no entra).

const BASE = 'gastos';
const ALMACEN = 'datos';
const CLAVE = 'estado';

let conexion;

function abrir() {
  conexion ??= new Promise((ok, fallo) => {
    const peticion = indexedDB.open(BASE, 1);
    peticion.onupgradeneeded = () => peticion.result.createObjectStore(ALMACEN);
    peticion.onsuccess = () => {
      // Si iOS cierra la conexión en segundo plano, se vuelve a abrir.
      peticion.result.onclose = () => { conexion = undefined; };
      ok(peticion.result);
    };
    peticion.onerror = () => { conexion = undefined; fallo(peticion.error); };
  });
  return conexion;
}

export async function cargar() {
  const bd = await abrir();
  return new Promise((ok, fallo) => {
    const p = bd.transaction(ALMACEN).objectStore(ALMACEN).get(CLAVE);
    p.onsuccess = () => ok(p.result);
    p.onerror = () => fallo(p.error);
  });
}

export async function guardar(estado) {
  const bd = await abrir();
  return new Promise((ok, fallo) => {
    const tx = bd.transaction(ALMACEN, 'readwrite');
    tx.objectStore(ALMACEN).put(estado, CLAVE);
    tx.oncomplete = () => ok();
    tx.onabort = () => fallo(tx.error);
  });
}

// El bloqueo se guarda aparte: no va en las copias ni cambia al importarlas.
async function operar(modo, hacer) {
  const bd = await abrir();
  return new Promise((ok, fallo) => {
    const tx = bd.transaction(ALMACEN, modo);
    const peticion = hacer(tx.objectStore(ALMACEN));
    tx.oncomplete = () => ok(peticion.result);
    tx.onabort = () => fallo(tx.error);
  });
}
export const cargarLlave = () => operar('readonly', (a) => a.get('bloqueo'));
export const guardarLlave = (id) => operar('readwrite', (a) => a.put(id, 'bloqueo'));
export const borrarLlave = () => operar('readwrite', (a) => a.delete('bloqueo'));
