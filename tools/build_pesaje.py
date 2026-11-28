"""Copia el Pesaje por fotos (del APK PalletFlow Pesaje, guardado en web/pesaje-original)
a app/src/main/assets/pesaje con los cambios para usarlo dentro de EUREKA:
- lector de texto Tesseract (ocr/ocr_worker.js, sin internet) en lugar de ML Kit
- puente de descargas de EUREKA
- botón "Pasar a la hoja de EUREKA" en la revisión (FIN)
Uso: python3 tools/build_pesaje.py
"""
import shutil
import sys
from pathlib import Path

SRC = Path('web/pesaje-original')
DST = Path('app/src/main/assets/pesaje')
ocr = (DST / 'ocr' / 'ocr_worker.js').read_text(encoding='utf-8') if (DST / 'ocr' / 'ocr_worker.js').exists() else None
if DST.exists():
    shutil.rmtree(DST)
shutil.copytree(SRC, DST)
if ocr:
    (DST / 'ocr').mkdir(exist_ok=True)
    (DST / 'ocr' / 'ocr_worker.js').write_text(ocr, encoding='utf-8')


def rep(path, old, new):
    p = DST / path
    s = p.read_text(encoding='utf-8')
    if s.count(old) != 1:
        sys.exit(f'ERROR en {path}: {s.count(old)}x {old[:70]!r}')
    p.write_text(s.replace(old, new), encoding='utf-8')


rep('index.html', '<link rel="stylesheet" href="app/estilos.css">',
    '<link rel="stylesheet" href="app/estilos.css">\n<script src="../android-bridge.js"></script>')
rep('app/app.js', '''          <button class="boton acento" data-a="pdf">Hoja de peso (PDF)</button>''',
    '''          ${window.parent !== window && window.parent.ekRecibirPesos ? '<button class="boton acento" data-a="eureka">Pasar a la hoja de EUREKA</button>' : ''}
          <button class="boton ${window.parent !== window && window.parent.ekRecibirPesos ? '' : 'acento'}" data-a="pdf">Hoja de peso (PDF)</button>''')
rep('app/app.js', '''        if (k === 'json') exportarJSON(v);''',
    '''        if (k === 'json') exportarJSON(v);
        if (k === 'eureka') { try { window.parent.ekRecibirPesos(window.PFHojaGuias.jsonParaPalletFlow(v.pallets)); } catch (er) { toast('No se pudo pasar a EUREKA: ' + er.message); } }''')
print('ok ->', DST)
