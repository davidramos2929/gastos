# Gastos

App web de finanzas personales para iPhone. Los datos se guardan solo en el dispositivo.

- `docs/`: la app (es lo único que se publica como web).
- `pruebas/`: pruebas automáticas, con datos inventados.
- `herramientas/iconos.py`: genera el icono.

## Probar en el Mac

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory docs
```

Luego abre http://localhost:8765

## Pruebas

```bash
node --test pruebas/*.test.mjs
```

```bash
node pruebas/sin-conexion.mjs
```

## Al cambiar la app

Sube el número de `VERSION` en `docs/sw.js`; si no, el iPhone seguirá usando la versión anterior.
