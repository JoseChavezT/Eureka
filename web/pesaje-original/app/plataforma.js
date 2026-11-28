/* ============================================================
   PalletFlow Pesaje — PLATAFORMA
   La misma interfaz corre en la APK (Android: cámara nativa + ML Kit) y en el navegador
   (iPhone / pruebas). Aquí se elige cómo se hace cada cosa.
   Eventos que recibe la interfaz (PFPlat.on):
     vivo   {w,h,texto:[{text,x,y,w,h}], balanza:{ok,peso,texto,caja}}  cuadro de la cámara
     disparo{id}                     la foto ya se tomó (la cámara sigue)
     foto   {id,ruta,mini,w,h,texto,balanza}  foto guardada y leída en segundo plano
     importada {…igual que foto}     foto traída de la galería
     zoom   {actual,min,max}         camara {ok}   permiso {ok}   aviso {texto}
   ============================================================ */
(function () {
  'use strict';
  const oyentes = {};
  const emitir = (t, o) => (oyentes[t] || []).forEach(fn => { try { fn(o); } catch (e) { console.error(e); } });
  const A = window.Android;

  // Lo que manda el código nativo (Android) entra por aquí
  window.PFNativo = { recibir(o) { emitir(o.t, o); } };

  let P;
  if (A) {
    /* ---------------- APK (Android) ---------------- */
    const v = document.getElementById('videoWeb'); if (v) v.remove();   // la cámara es nativa, detrás de la página
    P = {
      nativo: true,
      iniciarCamara: () => A.iniciarCamara(),
      verCamara: si => A.verCamara(!!si),
      modo: m => A.modoAnalisis(m),
      zoom: r => A.zoom(Number(r) || 1),
      linterna: si => A.linterna(!!si),
      enfocar: (x, y) => A.enfocar(x, y),
      tomarFoto: id => A.tomarFoto(id),
      releer: (id, grados) => A.releerFoto(id, grados | 0),
      importar: () => A.importarFotos(),
      borrarFoto: id => A.borrarFoto(id),
      guardar: (n, obj) => A.guardarEstado(n, JSON.stringify(obj)),
      leer: n => { try { const s = A.leerEstado(n); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
      async compartir(archivos, texto, mime, soloWhatsapp) {
        A.limpiarCompartir();
        for (const f of archivos) A.prepararArchivo(f.nombre, f.dataUrl);
        A.compartirPreparados(JSON.stringify(archivos.map(f => f.nombre)), texto || '', mime || '*/*', !!soloWhatsapp);
        return true;
      },
      guardarDescarga: (nombre, dataUrl, mime) => A.guardarDescargas(nombre, dataUrl, mime),
      vibrar: ms => A.vibrar(ms | 0),
      sonido: t => A.sonido(t || 'ok'),
      pausarLectura: si => A.pausarLectura(!!si),
    };
  } else {
    /* ---------------- Navegador (versión iPhone; también las pruebas) ----------------
       Cámara: getUserMedia (o una imagen de prueba: window.PFPrueba).
       Texto: PaddleOCR en un Worker (ocr/ocr_worker.js), sin internet una vez cargada la página.
       Balanza: el mismo lector de 7 segmentos en JS.
       Fotos: IndexedDB (no caben en localStorage); en la sesión se guardan como "idb:<id>". */
    let video = null, timer = null, modo = 'auto', zoomActual = 1, zoomDigital = 1, cuadroN = 0, pista = null;

    /* --- fotos en IndexedDB --- */
    const urls = {}, urlId = {};
    const BD = {
      db: null,
      abrir() {
        return this.db ? Promise.resolve(this.db) : new Promise(ok => {
          try {
            const r = indexedDB.open('pfpesaje', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('fotos');
            r.onsuccess = () => { this.db = r.result; ok(this.db); };
            r.onerror = () => ok(null);
          } catch (e) { ok(null); }
        });
      },
      async op(m, ...a) { const db = await this.abrir(); if (!db) return null; return new Promise(ok => { const t = db.transaction('fotos', m === 'get' || m === 'getAllKeys' ? 'readonly' : 'readwrite'); const r = t.objectStore('fotos')[m](...a); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); },
    };
    const ponerFoto = (id, blob) => { if (urls[id]) URL.revokeObjectURL(urls[id]); const u = URL.createObjectURL(blob); urls[id] = u; urlId[u] = id; BD.op('put', blob, id); return u; };
    const quitarFoto = id => { if (urls[id]) { delete urlId[urls[id]]; URL.revokeObjectURL(urls[id]); delete urls[id]; } BD.op('delete', id); };
    const aBlob = c => new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.88));
    // al abrir: se cargan las fotos de la sesión (y se borran las que ya nadie usa)
    const precarga = (async () => {
      // Fotos que usa la unidad en curso o el historial: por "idb:<id>" y también por su id
      // (una foto que se estaba leyendo al salir todavía no tiene "idb:", pero sí su id en la sesión).
      const ref = new Set();
      ['sesion', 'sesion_anterior', 'historial'].forEach(n => {
        const s = localStorage.getItem('pfp:' + n) || '';
        (s.match(/idb:[\w.-]+/g) || []).forEach(x => ref.add(x.slice(4)));
        (s.match(/"id":"([fg][\w.-]+)"/g) || []).forEach(x => ref.add(x.slice(6, -1)));
      });
      const ids = (await BD.op('getAllKeys')) || [];
      const edad = id => { const m = String(id).match(/^[fg](\d{12,})/); return m ? Date.now() - Number(m[1]) : Infinity; };
      for (const id of ids) {
        // una foto sin dueño solo se borra si tiene más de 3 días (nunca una recién tomada)
        if (!ref.has(id)) { if (edad(id) > 3 * 864e5) BD.op('delete', id); continue; }
        const b = await BD.op('get', id); if (b) { const u = URL.createObjectURL(b); urls[id] = u; urlId[u] = id; }
      }
      try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
    })();

    /* --- lector de texto (Worker) --- */
    const OCR = (() => {
      if (!window.Worker || window.PFOCRWeb) return null;
      let w; try { w = new Worker('ocr/ocr_worker.js'); } catch (e) { return null; }
      let sig = 1, listo = false, cola = [], enCurso = null;
      const pend = {};
      w.onmessage = e => {
        const d = e.data;
        if (d.listo != null) { listo = d.listo; if (!d.listo) emitir('aviso', { texto: 'No se pudo cargar el lector de texto: ' + (d.error || '') }); return; }
        const p = pend[d.id]; delete pend[d.id]; enCurso = null;
        if (p) p(d.error ? { lineas: [], ms: 0 } : d);
        siguiente();
      };
      function siguiente() { if (enCurso || !cola.length) return; enCurso = cola.shift(); w.postMessage(enCurso.msg); }
      return {
        get listo() { return listo; },
        get ocupado() { return !!enCurso || cola.length > 0; },
        leer(img, lado, prioridad, rapido) {
          return new Promise(ok => { const id = sig++; pend[id] = ok; const it = { msg: { id, img, lado, rapido } }; if (prioridad) cola.unshift(it); else cola.push(it); siguiente(); });
        },
      };
    })();

    /* --- imagen → canvas, recortando el zoom digital --- */
    function aCanvas(f, max) {
      const W = f.videoWidth || f.naturalWidth, H = f.videoHeight || f.naturalHeight;
      const z = f === video ? zoomDigital : 1, cw = W / z, ch = H / z, k = Math.min(1, max / Math.max(cw, ch));
      const c = document.createElement('canvas'); c.width = Math.round(cw * k); c.height = Math.round(ch * k);
      c.getContext('2d').drawImage(f, (W - cw) / 2, (H - ch) / 2, cw, ch, 0, 0, c.width, c.height);
      return c;
    }
    const datosDe = c => c.getContext('2d').getImageData(0, 0, c.width, c.height);
    function chica(c, max) { const k = Math.min(1, max / Math.max(c.width, c.height)); if (k >= 1) return c; const d = document.createElement('canvas'); d.width = Math.round(c.width * k); d.height = Math.round(c.height * k); d.getContext('2d').drawImage(c, 0, 0, d.width, d.height); return d; }
    // balanza leída en una copia de 1280 px; la caja se devuelve en el tamaño real, con sus 4 esquinas
    function balanzaDe(c, max) {
      if (!window.PFBalanza) return null;
      const m = chica(c, max || 1280), f = c.width / m.width, b = PFBalanza.leerBalanza(datosDe(m));
      const k = b.caja; if (!k) return b;
      const cx = (k.cx != null ? k.cx : k.x + k.w / 2) * f, cy = (k.cy != null ? k.cy : k.y + k.h / 2) * f, L = (k.largo || k.w) * f, A = (k.alto || k.h) * f, co = Math.cos(k.ang || 0), si = Math.sin(k.ang || 0);
      b.caja = Object.assign({}, k, { x: k.x * f, y: k.y * f, w: k.w * f, h: k.h * f, cx, cy, largo: L, alto: A });
      b.cuadP = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + u * L / 2 * co - v * A / 2 * si, cy + u * L / 2 * si + v * A / 2 * co]);
      return b;
    }
    // texto: el lector de prueba (PFOCRWeb) o el Worker
    function textoDe(c, img, lado, prioridad) {
      if (window.PFOCRWeb) return window.PFOCRWeb(img || c, c.width, c.height);
      if (!OCR) return [];
      return OCR.leer(datosDe(c), lado, prioridad).then(r => r.lineas || []);
    }
    function nitidez(c) {   // varianza del Laplaciano en 640 px, igual que en la APK
      const k = chica(c, 640), w = k.width, h = k.height, d = datosDe(k).data, g = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      let s = 0, s2 = 0, n = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; s += l; s2 += l * l; n++; }
      return n ? s2 / n - (s / n) * (s / n) : 0;
    }
    function fuente() { return window.PFPrueba && window.PFPrueba.imagen ? window.PFPrueba.imagen : video; }

    /* --- cámara en vivo: balanza en cada cuadro; texto cuando el lector se desocupa --- */
    let ultTexto = null, roi = null, roiFallos = 0;
    const RE_CORR = /(FF|DB|CN|SE|AF|VA)[0-9OI]{2}[A-Z]{2}[0-9OISB]{4}/;
    // En vivo, cuando ya se vio el rótulo, solo se lee ESA zona (mucho más rápido que todo el cuadro)
    function zonaDe(t, W, H) {
      const c = t.find(i => RE_CORR.test(String(i.text).toUpperCase().replace(/\s/g, '')));
      if (!c || !c.cu) return null;
      const q = c.cu, L = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]);
      const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4, r = 1.45 * L;
      const x = Math.max(0, cx - r), y = Math.max(0, cy - r), x1 = Math.min(W, cx + r), y1 = Math.min(H, cy + r);
      return (x1 - x) * (y1 - y) < W * H * 0.7 ? { x, y, w: x1 - x, h: y1 - y } : null;
    }
    function leerEnVivo(c, t0) {
      const z = roi, W = c.width, H = c.height;
      let src = c;
      if (z) { src = document.createElement('canvas'); src.width = Math.round(z.w); src.height = Math.round(z.h); src.getContext('2d').drawImage(c, z.x, z.y, z.w, z.h, 0, 0, src.width, src.height); }
      OCR.leer(datosDe(src), 736, false, true).then(r => {
        let t = r.lineas || [];
        if (z) t = t.map(i => Object.assign({}, i, { x: i.x + z.x, y: i.y + z.y, cu: i.cu && i.cu.map(p => [p[0] + z.x, p[1] + z.y]), cp: i.cp && i.cp.map(p => [p[0] + z.x, p[1] + z.y]) }));
        const nueva = zonaDe(t, W, H);
        if (nueva) { roi = nueva; roiFallos = 0; } else if (++roiFallos >= 2) roi = null;   // se perdió el rótulo → todo el cuadro
        ultTexto = { t, w: W, h: H, ts: Date.now() };
        if (modo !== 'pausa') emitir('vivo', { w: W, h: H, texto: t, ms: Date.now() - t0 });
      });
    }
    function ciclo() {
      const f = fuente(); if (!f || modo === 'pausa' || document.hidden) return;
      if (!(f.videoWidth || f.naturalWidth)) return;
      cuadroN++;
      const t0 = Date.now(), c = aCanvas(f, 1280), o = { w: c.width, h: c.height, ts: t0 };
      if (modo !== 'rotulo') o.balanza = balanzaDe(c, 960);
      o.nit = nitidez(chica(c, 320));        // qué tan nítido está el cuadro (para la captura automática)
      // en el paso de la balanza el texto se lee 1 de cada 4 cuadros (por si se repite la foto del rótulo)
      const quiereTexto = modo === 'auto' || modo === 'rotulo' || (modo === 'balanza+' && cuadroN % 4 === 0);
      if (quiereTexto && window.PFOCRWeb) { o.texto = textoDe(c, f, 960); o.ms = Date.now() - t0; emitir('vivo', o); return; }
      if (quiereTexto && OCR && OCR.listo && !OCR.ocupado) leerEnVivo(c, t0);
      // entre lectura y lectura de texto se repite la última (así no parpadean las esquinas)
      if (modo !== 'balanza' && ultTexto && Date.now() - ultTexto.ts < 2000 && ultTexto.w === o.w && ultTexto.h === o.h) o.texto = ultTexto.t;
      o.ms = Date.now() - t0;
      emitir('vivo', o);
    }

    async function procesar(c, id, tipoEvento, extra) {
      const blob = await aBlob(c), ruta = ponerFoto(id, blob);
      const o = Object.assign({ t: tipoEvento, id, ruta, mini: ruta, w: c.width, h: c.height, giro: 0 }, extra || {});
      o.nitidez = nitidez(c);
      o.balanza = balanzaDe(c);
      const t = window.PFPrueba && window.PFPrueba.ocrFoto ? window.PFPrueba.ocrFoto() : textoDe(c, window.PFPrueba && window.PFPrueba.imagen, 1280, true);
      o.texto = (t && t.then) ? await t : (t || []);
      emitir(tipoEvento, o);
    }
    const cargarImagen = src => new Promise((ok, mal) => { const im = new Image(); im.onload = () => ok(im); im.onerror = mal; im.src = src; });
    function girarCanvas(src, grados) {
      const g = ((grados % 360) + 360) % 360, c = document.createElement('canvas'), w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
      if (g === 90 || g === 270) { c.width = h; c.height = w; } else { c.width = w; c.height = h; }
      const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(g * Math.PI / 180); x.drawImage(src, -w / 2, -h / 2); return c;
    }

    // importar fotos de la galería (en orden)
    const entrada = document.getElementById('entradaFotos');
    if (entrada) entrada.addEventListener('change', async () => {
      const fs = [...entrada.files].sort((a, b) => a.lastModified - b.lastModified); entrada.value = '';
      for (let i = 0; i < fs.length; i++) {
        const id = 'g' + Date.now() + '_' + i;
        try {
          const u = URL.createObjectURL(fs[i]), im = await cargarImagen(u);   // Safari ya aplica la orientación EXIF
          const c = aCanvas(im, 2048); URL.revokeObjectURL(u);
          await procesar(c, id, 'importada');
        } catch (e) { emitir('importada', { t: 'importada', id, error: String(e) }); }
      }
      emitir('importacionFin', { n: fs.length });
    });

    P = {
      nativo: false,
      listo: precarga,
      async iniciarCamara() {
        if (!window.PFPrueba && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          try {
            if (!video || !video.srcObject) {
              const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
              video = document.getElementById('videoWeb'); video.srcObject = s; video.setAttribute('playsinline', ''); await video.play();
              pista = s.getVideoTracks()[0];
              try { pista.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); } catch (e) {}
            }
            emitir('permiso', { ok: true });
          } catch (e) { emitir('permiso', { ok: false }); emitir('aviso', { texto: 'Permite la cámara (Ajustes › Safari › Cámara) y abre la página con https://' }); return; }
        }
        clearInterval(timer); timer = setInterval(ciclo, 200);
        emitir('camara', { ok: true }); emitir('zoom', { actual: zoomActual, min: 1, max: 10 });
      },
      verCamara: si => { const v = document.getElementById('videoWeb'); if (v) v.style.visibility = si ? 'visible' : 'hidden'; modo = si ? (modo === 'pausa' ? 'auto' : modo) : 'pausa'; },
      modo: m => { modo = m; },
      zoom: r => {
        zoomActual = Number(r) || 1;
        const cap = pista && pista.getCapabilities ? pista.getCapabilities() : {};
        const v = document.getElementById('videoWeb');
        if (cap.zoom) {        // zoom óptico/real de la cámara (si Safari lo permite)
          zoomDigital = 1; if (v) v.style.transform = '';
          pista.applyConstraints({ advanced: [{ zoom: Math.max(cap.zoom.min, Math.min(cap.zoom.max, zoomActual)) }] }).catch(() => {});
        } else {               // si no: zoom digital (hasta 3×), recortando el centro del cuadro
          zoomDigital = Math.min(3, Math.max(1, zoomActual));
          if (v) { v.style.transform = zoomDigital > 1 ? `scale(${zoomDigital})` : ''; v.style.transformOrigin = '50% 50%'; }
        }
        emitir('zoom', { actual: zoomActual, min: 1, max: 10 });
      },
      linterna: si => { try { pista && pista.applyConstraints({ advanced: [{ torch: !!si }] }).catch(() => {}); } catch (e) {} },
      enfocar: () => {},
      tomarFoto(id) {
        const f = fuente(); if (!f) return emitir('foto', { t: 'foto', id, error: 'sin cámara' });
        const c = aCanvas(f, 2048);
        emitir('disparo', { id });
        procesar(c, id, 'foto').catch(e => emitir('foto', { t: 'foto', id, error: String(e) }));
      },
      async releer(id, grados) {
        if (!urls[id]) return emitir('foto', { t: 'foto', id, error: 'La foto ya no está en el teléfono' });
        try { const im = await cargarImagen(urls[id]); await procesar(girarCanvas(im, grados || 0), id, 'foto'); }
        catch (e) { emitir('foto', { t: 'foto', id, error: 'No se pudo releer' }); }
      },
      importar: () => entrada && entrada.click(),
      borrarFoto: id => quitarFoto(id),
      guardar: (n, obj) => {
        try { localStorage.setItem('pfp:' + n, JSON.stringify(obj, (k, v) => (typeof v === 'string' && urlId[v]) ? 'idb:' + urlId[v] : v)); return true; }
        catch (e) { return false; }
      },
      leer: n => {
        try { const s = localStorage.getItem('pfp:' + n); return s ? JSON.parse(s, (k, v) => (typeof v === 'string' && v.startsWith('idb:')) ? (urls[v.slice(4)] || '') : v) : null; }
        catch (e) { return null; }
      },
      async compartir(archivos, texto) {
        const files = await Promise.all(archivos.map(async f => new File([await (await fetch(f.dataUrl)).blob()], f.nombre, { type: f.dataUrl.slice(5, f.dataUrl.indexOf(';')) })));
        try { if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, text: texto }); return true; } }
        catch (e) { if (e && e.name === 'AbortError') return false; }
        files.forEach(f => P.guardarDescarga(f.name, null, null, f)); return false;
      },
      guardarDescarga(nombre, dataUrl, mime, file) {
        const a = document.createElement('a'); a.href = file ? URL.createObjectURL(file) : dataUrl; a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); return true;
      },
      vibrar: ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} },
      sonido: () => {}, pausarLectura: () => {},
    };
  }
  P.on = (t, fn) => { (oyentes[t] = oyentes[t] || []).push(fn); };
  P.emitir = emitir;
  window.PFPlat = P;
})();
