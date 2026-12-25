"""Dibuja el icono (un símbolo € sobre verde) sin instalar nada."""
import math
import struct
import zlib
from pathlib import Path

ARRIBA, ABAJO = (23, 150, 114), (19, 70, 90)
BLANCO = (255, 255, 255)


def es_euro(x, y):
    """x, y entre 0 y 1."""
    cx, cy, grosor = 0.54, 0.5, 0.085
    radio = math.hypot(x - cx, y - cy)
    angulo = abs(math.degrees(math.atan2(y - cy, x - cx)))
    if abs(radio - 0.235) <= grosor / 2 and angulo >= 45:
        return True
    return 0.23 <= x <= 0.57 and (abs(y - 0.455) <= 0.028 or abs(y - 0.555) <= 0.028)


def png(lado, destino):
    filas = bytearray()
    for j in range(lado):
        filas.append(0)
        t = j / (lado - 1)
        fondo = [a + (b - a) * t for a, b in zip(ARRIBA, ABAJO)]
        for i in range(lado):
            # 3x3 muestras por píxel para suavizar los bordes.
            dentro = sum(es_euro((i + (a + 0.5) / 3) / lado, (j + (b + 0.5) / 3) / lado)
                         for a in range(3) for b in range(3)) / 9
            filas.extend(round(f + (c - f) * dentro) for f, c in zip(fondo, BLANCO))

    def trozo(tipo, datos):
        return struct.pack('>I', len(datos)) + tipo + datos + struct.pack('>I', zlib.crc32(tipo + datos))

    destino.write_bytes(b'\x89PNG\r\n\x1a\n'
                        + trozo(b'IHDR', struct.pack('>IIBBBBB', lado, lado, 8, 2, 0, 0, 0))
                        + trozo(b'IDAT', zlib.compress(bytes(filas), 9))
                        + trozo(b'IEND', b''))


carpeta = Path(__file__).resolve().parent.parent / 'docs' / 'iconos'
carpeta.mkdir(parents=True, exist_ok=True)
for lado in (180, 192, 512):
    png(lado, carpeta / f'icono-{lado}.png')
    print('icono', lado)
