/* Lector de texto del Pesaje dentro de EUREKA.
   En el APK original se usa ML Kit (nativo). Aquí: Tesseract (WebAssembly), sin internet,
   con la misma interfaz que espera plataforma.js:
     entra {id, img:ImageData, lado, rapido}  ->  sale {id, lineas:[{text,x,y,w,h,cu}], ms}
     al cargar: {listo:true} o {listo:false, error} */
importScripts('../../tess/tesseract.min.js');
const BASE = new URL('../../tess/', self.location.href).href;
let W = null;
const listoP = (async () => {
  try {
    W = await Tesseract.createWorker('eng', 1, { workerPath:BASE + 'worker.min.js', corePath:BASE, langPath:BASE, gzip:true, workerBlobURL:false, cacheMethod:'none' });
    await W.setParameters({ tessedit_pageseg_mode:'11', preserve_interword_spaces:'1' });
    postMessage({ listo:true });
  } catch (e) { postMessage({ listo:false, error:String((e && e.message) || e) }); }
})();
const RE_CORR = /[A-Z0-9]{2}[0-9OIl]{2}[A-Z0-9]{2}[0-9OISB]{4}/;
const tieneCorrelativo = ls => ls.some(l => RE_CORR.test(String(l.text).toUpperCase().replace(/[^A-Z0-9]/g, '')));
// lee la imagen girada 'g' grados y devuelve las líneas en coordenadas de la imagen original
async function leer(src, g, k, W0, H0){
  let c = src;
  if (g) {
    c = new OffscreenCanvas(g === 180 ? src.width : src.height, g === 180 ? src.height : src.width);
    const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(g * Math.PI / 180); x.drawImage(src, -src.width / 2, -src.height / 2);
  }
  const blob = await c.convertToBlob({ type:'image/png' });
  const r = await W.recognize(blob, {}, { blocks:true, text:false });
  const out = [];
  ((r.data && r.data.blocks) || []).forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => {
    const t = String(l.text || '').replace(/\s+/g, ' ').trim(); if (!t || (l.confidence != null && l.confidence < 20)) return;
    // esquinas en la imagen girada -> de vuelta a la original
    // coordenadas en la imagen ya derecha (el lector de rótulos usa la posición de cada línea)
    const bb = l.bbox, pts = [[bb.x0, bb.y0], [bb.x1, bb.y0], [bb.x1, bb.y1], [bb.x0, bb.y1]].map(([px, py]) => [px / k, py / k]);
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys);
    out.push({ text:t, x, y, w:Math.max(...xs) - x, h:Math.max(...ys) - y, cu:pts, giro:g });
  })));
  return out;
}
onmessage = async ev => {
  const { id, img, lado } = ev.data || {};
  const t0 = Date.now();
  try {
    await listoP; if (!W) throw new Error('lector no disponible');
    const k = Math.min(1, (lado || 1280) / Math.max(img.width, img.height));
    const oc = new OffscreenCanvas(img.width, img.height); oc.getContext('2d').putImageData(img, 0, 0);
    let src = oc;
    if (k < 1) { src = new OffscreenCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k))); src.getContext('2d').drawImage(oc, 0, 0, src.width, src.height); }
    let mejor = await leer(src, 0, k, img.width, img.height);
    // El rótulo puede estar de costado: si no aparece el correlativo, se prueba girando (como hace ML Kit)
    if (!ev.data.rapido && !tieneCorrelativo(mejor)) {
      for (const g of [90, 270, 180]) {
        const r2 = await leer(src, g, k, img.width, img.height);
        if (tieneCorrelativo(r2)) { mejor = r2; break; }
        if (r2.length > mejor.length * 1.5) mejor = r2;
      }
    }
    postMessage({ id, lineas:mejor, ms:Date.now() - t0 });
  } catch (err) { postMessage({ id, error:String((err && err.message) || err), lineas:[] }); }
};
