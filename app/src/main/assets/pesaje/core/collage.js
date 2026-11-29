/* ============================================================
   PalletFlow Pesaje — COLLAGE por pallet (para el grupo de WhatsApp de rótulos)
   1 pallet = 1 imagen: las 2-3 fotos en cuadrícula, marco negro, datos suaves en el marco.
   Funciona en el navegador (HTML del iPhone) y en el WebView de la APK (usa <canvas>).
   ============================================================ */
(function (root) {
  'use strict';

  const NOMBRE_PROV = { ff: 'Family Farms', va: 'Valle Azul', db: 'Diamond Bridge', pob: 'POB', srx: 'Sur Export', af: 'Allpa Farms' };
  // Texto de cada pallet/grupo: "Family Farms - 1° VIAJE"
  function titulo(prov, viaje) {
    const n = NOMBRE_PROV[prov] || 'Pallet';
    return viaje ? `${n} - ${viaje}° VIAJE` : n;
  }

  // Carga la foto; si se leyó con el teléfono girado, se endereza (el rótulo sale derecho en el collage)
  function cargar(src, giro) {
    return new Promise(res => {
      if (!src) return res(null);
      const im = new Image();
      im.onload = () => {
        const g = ((giro || 0) % 360 + 360) % 360; if (!g) return res(im);
        const c = document.createElement('canvas'), r = g % 180 !== 0;
        c.width = r ? im.height : im.width; c.height = r ? im.width : im.height;
        const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(g * Math.PI / 180); x.drawImage(im, -im.width / 2, -im.height / 2);
        res(c);
      };
      im.onerror = () => res(null); im.src = src;
    });
  }
  /* Dibuja la foto en su cuadro, sin deformar. Si se sabe dónde está lo importante (foco: el rótulo o
     el display, en fracciones 0..1 de la foto), el recorte se centra ahí y nunca lo corta. */
  function cubrir(x, im, dx, dy, dw, dh, foco) {
    let s = Math.max(dw / im.width, dh / im.height);
    let cx = im.width / 2, cy = im.height / 2;
    if (foco) {
      const fw = foco.w * im.width * 1.08, fh = foco.h * im.height * 1.08;   // recorte automático: el rótulo completo con un poco de margen
      s = Math.min(s, dw / fw, dh / fh);
      cx = (foco.x + foco.w / 2) * im.width; cy = (foco.y + foco.h / 2) * im.height;
    }
    let sw = dw / s, sh = dh / s;
    let sx = Math.max(0, Math.min(im.width - sw, cx - sw / 2)), sy = Math.max(0, Math.min(im.height - sh, cy - sh / 2));
    // si la foto no alcanza a llenar el cuadro, queda centrada sobre negro
    const vw = Math.min(sw, im.width), vh = Math.min(sh, im.height);
    if (sw > im.width) sx = 0; if (sh > im.height) sy = 0;
    const ox = dx + (sw - vw) * s / 2, oy = dy + (sh - vh) * s / 2;
    x.save(); x.beginPath(); x.rect(dx, dy, dw, dh); x.clip();
    x.drawImage(im, sx, sy, vw, vh, ox, oy, vw * s, vh * s);
    x.restore();
  }

  const apaisada = (im, f) => f ? f.w * im.width > f.h * im.height * 1.15 : im.width > im.height * 1.15;

  /* p = { fotos:[rótulo, balanza, extra?], focos:[{x,y,w,h} 0..1]?, rot:{...}, peso, tara, t, prov }
     Devuelve un dataURL JPEG. */
  async function collagePallet(p, opciones) {
    const o = Object.assign({ W: 1080, borde: 14, cab: 86, pie: 64 }, opciones || {});
    const ims = (await Promise.all((p.fotos || []).slice(0, 3).map((src, i) => cargar(src, (p.giros || [])[i])))).filter(Boolean);
    const W = o.W, b = o.borde, cuerpoH = Math.round(W * 1.0);
    const c = document.createElement('canvas'); c.width = W; c.height = o.cab + cuerpoH + o.pie;
    const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);

    // Cuadrícula: 1 foto = completa; 2 = lado a lado; 3 = rótulo grande a la izquierda + 2 apiladas
    const y0 = o.cab, aw = W - 2 * b, ah = cuerpoH;
    const cajas = ims.length <= 1 ? [[b, y0, aw, ah]]
      : ims.length === 2 ? (apaisada(ims[0], (p.focos || [])[0])
        // rótulo apaisado (foto echada): arriba el rótulo, abajo la balanza
        ? [[b, y0, aw, ah * 0.56 - b / 2], [b, y0 + ah * 0.56 + b / 2, aw, ah * 0.44 - b / 2]]
        : [[b, y0, (aw - b) / 2, ah], [b + (aw + b) / 2, y0, (aw - b) / 2, ah]])
      : [[b, y0, aw * 0.58 - b / 2, ah], [b + aw * 0.58 + b / 2, y0, aw * 0.42 - b / 2, (ah - b) / 2], [b + aw * 0.58 + b / 2, y0 + (ah + b) / 2, aw * 0.42 - b / 2, (ah - b) / 2]];
    ims.forEach((im, i) => cubrir(x, im, ...cajas[i], (p.focos || [])[i]));
    if (!ims.length) { x.fillStyle = '#222'; x.fillRect(b, y0, aw, ah); }

    const r = p.rot || {};
    // Cabecera: proveedor y viaje (grande) + correlativo y n/total
    x.textBaseline = 'middle';
    x.fillStyle = '#fff'; x.font = '700 40px system-ui, -apple-system, Roboto, sans-serif'; x.textAlign = 'left';
    x.fillText(p.titulo || titulo(p.prov, r.viaje), b + 4, o.cab / 2);
    x.textAlign = 'right'; x.fillStyle = '#9be15d'; x.font = '700 34px system-ui, -apple-system, Roboto, sans-serif';
    x.fillText([r.correlativo, r.n ? `${r.n}/${r.total || '?'}` : ''].filter(Boolean).join('  ·  '), W - b - 4, o.cab / 2);

    // Pie: datos suaves
    const hora = p.t ? new Date(p.t).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : '';
    const fmt = v => v == null || v === '' ? '' : (Number(v) % 1 === 0 ? Number(v).toFixed(1) : String(v));
    const pie = [
      [r.lote, r.variedad].filter(Boolean).join(' '),
      r.jabas ? `${r.jabas} jabas` : '',
      p.peso != null && p.peso !== '' ? `Bruto ${fmt(p.peso)} kg` : '',
      p.tara != null && p.tara !== '' ? `Parihuela ${fmt(p.tara)} kg` : '',
      r.guia || '', hora,
    ].filter(Boolean).join('   ·   ');
    x.textAlign = 'left'; x.fillStyle = '#a3a3a3'; x.font = '400 24px system-ui, -apple-system, Roboto, sans-serif';
    let fs = 24; while (fs > 14 && x.measureText(pie).width > W - 2 * b - 8) { fs--; x.font = `400 ${fs}px system-ui, -apple-system, Roboto, sans-serif`; }
    x.fillText(pie, b + 4, o.cab + cuerpoH + o.pie / 2);
    return c.toDataURL('image/jpeg', 0.85);
  }

  /* Agrupa los pallets para enviarlos: un grupo por proveedor + viaje, en el orden de la hoja.
     Cada grupo lleva su texto ("Family Farms - 1° VIAJE"). */
  function gruposParaEnviar(pallets) {
    const g = [], idx = {};
    pallets.forEach(p => {
      const r = p.rot || {}, k = (p.prov || '') + '|' + (r.viaje || '');
      if (!(k in idx)) { idx[k] = g.length; g.push({ texto: titulo(p.prov, r.viaje), pallets: [] }); }
      g[idx[k]].pallets.push(p);
    });
    return g;
  }

  const api = { collagePallet, gruposParaEnviar, titulo, NOMBRE_PROV };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PFCollage = api;
})(typeof self !== 'undefined' ? self : this);
