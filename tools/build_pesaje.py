"""Saca del Pesaje por fotos (APK PalletFlow Pesaje, código en web/pesaje-original) solo los
LECTORES que usa EUREKA, a app/src/main/assets/pesaje/core:
- reglas.js  (tablas de PalletFlow: prefijos, variedades, códigos)
- rotulo.js  (lee el rótulo a partir del texto que da el lector de texto)
- balanza.js (lee el display verde de 7 segmentos de la balanza SMART A12)
- collage.js (1 imagen por pallet para el WhatsApp: rótulo + balanza, marco negro y datos)
La cámara, la hoja y el diseño son de EUREKA (web/eureka.html, bloque "EUREKA 10").
El lector de texto es Tesseract sin internet: assets/pesaje/ocr/ocr_worker.js + assets/tess/.
Uso: python3 tools/build_pesaje.py
"""
import shutil
from pathlib import Path

SRC = Path('web/pesaje-original/core')
DST = Path('app/src/main/assets/pesaje')
for d in DST.iterdir():
    if d.name != 'ocr':
        shutil.rmtree(d) if d.is_dir() else d.unlink()
(DST / 'core').mkdir()
for f in ('reglas.js', 'rotulo.js', 'balanza.js', 'collage.js'):
    shutil.copy(SRC / f, DST / 'core' / f)
# el encabezado del marco lo arma EUREKA ("POB - 1° VIAJE")
c = DST / 'core' / 'collage.js'; t = c.read_text(encoding='utf-8')
o = "x.fillText(titulo(p.prov, r.viaje), b + 4, o.cab / 2);"
assert t.count(o) == 1
c.write_text(t.replace(o, "x.fillText(p.titulo || titulo(p.prov, r.viaje), b + 4, o.cab / 2);"), encoding='utf-8')
print('ok ->', DST)
