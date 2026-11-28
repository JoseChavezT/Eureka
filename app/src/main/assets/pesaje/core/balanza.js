/* ============================================================
   PalletFlow Pesaje — LECTOR DE BALANZA (7 segmentos, sin IA y sin OCR)
   Indicador SMART A12: LCD verde brillante, dígitos oscuros, 1 decimal (0 o 5).
   Entrada: imagen RGBA {data, width, height}. Salida: { peso, texto, ok, motivo, caja }.
   Pasos: 1) encontrar el rectángulo verde  2) recortarlo  3) binarizar (oscuro = segmento)
          4) corregir la inclinación de los dígitos  5) separar dígitos  6) leer 7 segmentos
          7) armar el número (el último dígito es el decimal) y validar (.0 o .5)
   ============================================================ */
(function (root) {
  'use strict';

  // Segmentos encendidos por dígito: a b c d e f g
  const PATRONES = {
    '1111110': '0', '0110000': '1', '1101101': '2', '1111001': '3', '0110011': '4',
    '1011011': '5', '1011111': '6', '1110000': '7', '1110010': '7', '1111111': '8', '1111011': '9',
  };

  function esVerde(r, g, b) { return g > 120 && g > r * 1.25 && g > b * 1.25; }

  // 1) Rectángulo verde más grande (en una versión reducida de la imagen)
  function buscarDisplay(img) {
    const { data, width: W, height: H } = img;
    const paso = Math.max(1, Math.round(Math.max(W, H) / 480));
    const w = Math.floor(W / paso), h = Math.floor(H / paso);
    const m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((y * paso) * W + x * paso) * 4;
      if (esVerde(data[i], data[i + 1], data[i + 2])) m[y * w + x] = 1;
    }
    // componentes conexos (4-vecinos)
    const lab = new Int32Array(w * h).fill(-1); let mejor = null;
    const pila = [];
    for (let s = 0; s < w * h; s++) {
      if (!m[s] || lab[s] >= 0) continue;
      let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0; pila.push(s); lab[s] = s;
      while (pila.length) {
        const p = pila.pop(), px = p % w, py = (p / w) | 0; n++;
        sx += px; sy += py; sxx += px * px; syy += py * py; sxy += px * py;
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
        const vec = [p - 1, p + 1, p - w, p + w];
        for (const q of vec) {
          if (q < 0 || q >= w * h) continue;
          if ((q === p - 1 && px === 0) || (q === p + 1 && px === w - 1)) continue;
          if (m[q] && lab[q] < 0) { lab[q] = s; pila.push(q); }
        }
      }
      // el display es ancho (proporción ~2.5–4.5) y bastante lleno
      // (medido con los ejes de la mancha, no con la caja: así sirve aunque el display salga vertical o inclinado)
      const mx = sx / n, my = sy / n, cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
      const tr = cxx + cyy, di = Math.sqrt(Math.max(0, tr * tr / 4 - (cxx * cyy - cxy * cxy))), e1 = tr / 2 + di, e2 = Math.max(tr / 2 - di, 0.25);
      const prop = Math.sqrt(e1 / e2), lleno = n / (12 * Math.sqrt(e1 * e2));
      if (n < 60 || prop < 1.6 || prop > 6 || lleno < 0.45) continue;
      if (!mejor || n > mejor.n) mejor = { n, x0, y0, x1, y1, sx, sy, sxx, syy, sxy };
    }
    if (!mejor) return null;
    // Orientación real del display (aunque la foto esté girada): ejes principales de la mancha verde.
    // Para un rectángulo lleno, varianza = lado²/12 → lado = √(12·varianza).
    const k = mejor, mx = k.sx / k.n, my = k.sy / k.n;
    const cxx = k.sxx / k.n - mx * mx, cyy = k.syy / k.n - my * my, cxy = k.sxy / k.n - mx * my;
    const ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
    return {
      x: k.x0 * paso, y: k.y0 * paso, w: (k.x1 - k.x0 + 1) * paso, h: (k.y1 - k.y0 + 1) * paso,
      cx: (mx + 0.5) * paso, cy: (my + 0.5) * paso, ang, largo: Math.sqrt(12 * l1) * paso * 1.03, alto: Math.sqrt(12 * Math.max(l2, 1)) * paso * 1.03,
    };
  }

  // 2-3) Recorta el display a una altura fija y deja una matriz de "oscuridad" (0..255)
  function recortar(img, caja, alto) {
    const { data, width: W } = img;
    // se muestrea a lo largo de los ejes del display: corrige la foto girada
    const L = caja.largo || caja.w, A = caja.alto || caja.h, cx = caja.cx != null ? caja.cx : caja.x + caja.w / 2, cy = caja.cy != null ? caja.cy : caja.y + caja.h / 2;
    const co = Math.cos(caja.ang || 0), si = Math.sin(caja.ang || 0);
    const esc = alto / A, ancho = Math.round(L * esc);
    const v = new Float32Array(ancho * alto);
    for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) {
      const u = (x - ancho / 2) / esc, q = (y - alto / 2) / esc;
      const fx = Math.max(0, Math.min(img.width - 1.001, cx + u * co - q * si)), fy = Math.max(0, Math.min(img.height - 1.001, cy + u * si + q * co));
      const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0;
      const g = (xx, yy) => data[(yy * W + xx) * 4 + 1]; // canal verde: el fondo es muy verde, los segmentos no
      const k = (y0 * W + x0) * 4, verdoso = data[k + 1] - Math.max(data[k], data[k + 2]);
      // fuera del LCD (marco gris o negro, sin tono verde) se trata como fondo: nunca es tinta
      v[y * ancho + x] = verdoso < 14 ? 255 : g(x0, y0) * (1 - ax) * (1 - ay) + g(x0 + 1, y0) * ax * (1 - ay) + g(x0, y0 + 1) * (1 - ax) * ay + g(x0 + 1, y0 + 1) * ax * ay;
    }
    // estira el contraste: lo más oscuro del LCD → 0, lo más claro → 255 (fotos lavadas o borrosas)
    const muestra = []; for (let i = 0; i < v.length; i += 3) if (v[i] < 255) muestra.push(v[i]);
    muestra.sort((a, b) => a - b);
    if (muestra.length > 50) {
      const lo = muestra[Math.floor(muestra.length * 0.02)], hi = muestra[Math.floor(muestra.length * 0.98)];
      if (hi - lo > 8) for (let i = 0; i < v.length; i++) v[i] = v[i] === 255 ? 255 : Math.max(0, Math.min(255, (v[i] - lo) * 255 / (hi - lo)));
    }
    return { v, w: ancho, h: alto };
  }

  function otsu(vals) {
    const hist = new Array(256).fill(0); vals.forEach(x => hist[Math.max(0, Math.min(255, x | 0))]++);
    const tot = vals.length; let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, max = 0, th = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue; const wF = tot - wB; if (!wF) break;
      sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, bt = wB * wF * (mB - mF) * (mB - mF);
      if (bt > max) { max = bt; th = i; }
    }
    return th;
  }

  // Umbral adaptativo: cada píxel se compara con el brillo promedio de su vecindario.
  // Así funciona igual con el display lejos (chico, poco contraste) o cerca, y con brillo disparejo.
  function binarizar(c, rel) {
    rel = rel || 0.86;
    const W = c.w, H = c.h, I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let fila = 0; for (let x = 0; x < W; x++) { fila += c.v[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + fila; } }
    const r = Math.max(4, Math.round(H * 0.22));
    const b = new Uint8Array(W * H);
    const mx = Math.round(W * 0.015), my = Math.round(H * 0.03);
    for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      const s = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
      const media = s / ((x1 - x0) * (y1 - y0));
      if (c.v[y * W + x] < media * rel) b[y * W + x] = 1;
    }
    return { b, w: W, h: H };
  }

  // 4) Inclinación: los dígitos del A12 son cursivos. Se prueba un "desinclinado" (shear) y se
  //    elige el que deja más columnas vacías entre dígitos.
  function desinclinar(m) {
    let mejor = null;
    for (let ang = -6; ang <= 22; ang += 1) {
      const t = Math.tan(ang * Math.PI / 180), cols = new Int32Array(m.w);
      for (let y = 0; y < m.h; y++) { const dx = Math.round((y - m.h / 2) * t); for (let x = 0; x < m.w; x++) if (m.b[y * m.w + x]) { const nx = x + dx; if (nx >= 0 && nx < m.w) cols[nx]++; } }
      let vacias = 0; for (let x = 0; x < m.w; x++) vacias += cols[x] * cols[x];
      if (!mejor || vacias > mejor.vacias) mejor = { ang, t, vacias };
    }
    const b = new Uint8Array(m.w * m.h);
    for (let y = 0; y < m.h; y++) { const dx = Math.round((y - m.h / 2) * mejor.t); for (let x = 0; x < m.w; x++) if (m.b[y * m.w + x]) { const nx = x + dx; if (nx >= 0 && nx < m.w) b[y * m.w + nx] = 1; } }
    return { b, w: m.w, h: m.h, ang: mejor.ang };
  }

  // Componentes conexos de la imagen binaria (8-vecinos)
  function componentes(m) {
    const lab = new Int32Array(m.w * m.h).fill(-1), out = [];
    for (let s = 0; s < m.w * m.h; s++) {
      if (!m.b[s] || lab[s] >= 0) continue;
      const pila = [s]; lab[s] = out.length; let n = 0, x0 = m.w, y0 = m.h, x1 = 0, y1 = 0;
      while (pila.length) {
        const p = pila.pop(), px = p % m.w, py = (p / m.w) | 0; n++;
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const qx = px + dx, qy = py + dy; if (qx < 0 || qy < 0 || qx >= m.w || qy >= m.h) continue;
          const q = qy * m.w + qx; if (m.b[q] && lab[q] < 0) { lab[q] = out.length; pila.push(q); }
        }
      }
      out.push({ n, x0, y0, x1, y1, id: out.length });
    }
    return { out, lab };
  }

  // Quita lo que no es dígito: bordes del display (tocan el borde del recorte) y rayas largas
  function limpiar(m) {
    const { out, lab } = componentes(m);
    const quitar = new Set();
    out.forEach(k => {
      const kw = k.x1 - k.x0 + 1, kh = k.y1 - k.y0 + 1;
      const tocaBorde = k.x0 <= 1 || k.y0 <= 1 || k.x1 >= m.w - 2 || k.y1 >= m.h - 2;
      const cy = (k.y0 + k.y1) / 2, rayaFina = kh <= m.h * 0.07 && kw > kh * 3;
      // rayas finas pegadas arriba o abajo del LCD = sombra del marco, no segmentos
      if (tocaBorde || kw > m.h * 0.75 || kh > m.h * 0.85 || (rayaFina && (cy < m.h * 0.13 || cy > m.h * 0.87))) quitar.add(k.id);
    });
    const b = new Uint8Array(m.b);
    for (let p = 0; p < b.length; p++) if (b[p] && quitar.has(lab[p])) b[p] = 0;
    return { b, w: m.w, h: m.h, ang: m.ang, comps: out.filter(k => !quitar.has(k.id)) };
  }

  // 6) Lee un dígito por "barrido": líneas que cruzan cada segmento; si encuentran tinta, está encendido
  function leerDigito(m, d) {
    const w = d.x1 - d.x0 + 1, h = d.y1 - d.y0 + 1;
    if (w < h * 0.34) return { c: '1', seg: '0110000' };        // el "1" es una raya angosta
    const tinta = (x, y) => x >= 0 && y >= 0 && x < m.w && y < m.h && m.b[y * m.w + x] === 1;
    // barrido vertical en la columna fx, entre fy0 y fy1 (fracciones de la caja)
    const vert = (fx, fy0, fy1) => { const x = d.x0 + Math.round(fx * (w - 1)); for (let y = d.y0 + Math.round(fy0 * (h - 1)); y <= d.y0 + Math.round(fy1 * (h - 1)); y++) for (let k = -1; k <= 1; k++) if (tinta(x + k, y)) return 1; return 0; };
    const horiz = (fy, fx0, fx1) => { const y = d.y0 + Math.round(fy * (h - 1)); for (let x = d.x0 + Math.round(fx0 * (w - 1)); x <= d.x0 + Math.round(fx1 * (w - 1)); x++) for (let k = -1; k <= 1; k++) if (tinta(x, y + k)) return 1; return 0; };
    const voto = arr => (arr.reduce((a, b) => a + b, 0) >= 2 ? 1 : 0);
    const seg = [
      voto([vert(0.4, 0, 0.22), vert(0.5, 0, 0.22), vert(0.6, 0, 0.22)]),          // a
      voto([horiz(0.22, 0.6, 1), horiz(0.28, 0.6, 1), horiz(0.34, 0.6, 1)]),       // b
      voto([horiz(0.66, 0.6, 1), horiz(0.72, 0.6, 1), horiz(0.78, 0.6, 1)]),       // c
      voto([vert(0.4, 0.78, 1), vert(0.5, 0.78, 1), vert(0.6, 0.78, 1)]),          // d
      voto([horiz(0.66, 0, 0.4), horiz(0.72, 0, 0.4), horiz(0.78, 0, 0.4)]),       // e
      voto([horiz(0.22, 0, 0.4), horiz(0.28, 0, 0.4), horiz(0.34, 0, 0.4)]),       // f
      voto([vert(0.4, 0.36, 0.64), vert(0.5, 0.36, 0.64), vert(0.6, 0.36, 0.64)]), // g
    ].join('');
    let c = PATRONES[seg];
    if (!c) {
      const cerca = Object.keys(PATRONES).filter(p => [...p].filter((ch, i) => ch !== seg[i]).length === 1);
      const dig = [...new Set(cerca.map(p => PATRONES[p]))];
      if (dig.length === 1) c = dig[0];
    }
    return { c: c || '?', seg };
  }

  // Lectura con VOTACIÓN: se lee con 3 umbrales distintos; solo se acepta si al menos 2 lecturas
  // válidas coinciden y ninguna válida dice otra cosa. Mejor rechazar (y que la cámara reintente)
  // que aceptar un peso equivocado.
  /* El display puede salir de costado o de cabeza en la foto: se lee en los DOS sentidos de su eje.
     Vale solo si un sentido da un peso seguro (y razonable: un pallet pesa ≥ 100 kg) y el otro no da otro distinto. */
  function leerBalanza(img, opciones) {
    const caja = buscarDisplay(img);
    if (!caja) return { ok: false, motivo: 'No se ve el display verde' };
    const a = leerSentido(img, caja), b = leerSentido(img, Object.assign({}, caja, { ang: caja.ang + Math.PI }));
    const va = a.ok && a.peso >= 100, vb = b.ok && b.peso >= 100;
    if (va && vb && a.peso !== b.peso) return Object.assign({}, a, { ok: false, motivo: 'Lecturas que no coinciden (' + a.peso + ' / ' + b.peso + ')' });
    if (va) return a;
    if (vb) return b;
    const r = a.ok ? Object.assign({}, a, { ok: false, motivo: 'Peso muy bajo' }) : a;
    return r;
  }
  function leerSentido(img, caja) {
    const c = recortar(img, caja, 140);
    const lect = [0.80, 0.86, 0.92].map(rel => leerUna(c, caja, rel));
    const val = lect.filter(r => r.ok);
    const votos = {}; val.forEach(r => { votos[r.peso] = (votos[r.peso] || 0) + 1; });
    const pesos = Object.keys(votos);
    if (pesos.length === 1 && votos[pesos[0]] >= 2) return Object.assign({}, val[0], { votos: votos[pesos[0]] });
    const r = lect[1].ok ? lect[1] : (lect.find(x => !x.ok) || lect[1]);
    return Object.assign({}, r, { ok: false, motivo: pesos.length > 1 ? 'Lecturas que no coinciden (' + pesos.join(' / ') + ')' : (val.length ? 'Lectura poco segura' : r.motivo) });
  }

  function leerUna(c, caja, rel) {
    const m = limpiar(desinclinar(binarizar(c, rel)));
    // franja de los dígitos: filas con tinta (la más larga seguida)
    const filas = new Int32Array(m.h); for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.b[y * m.w + x]) filas[y]++;
    let best = null, ini = -1, vacF = 0; const huecoF = Math.round(m.h * 0.12);
    for (let y = 0; y <= m.h; y++) {
      const on = y < m.h && filas[y] > 0;
      if (on) { if (ini < 0) ini = y; vacF = 0; }
      else if (ini >= 0) { vacF++; if (vacF > huecoF || y === m.h) { const fin = y - vacF; if (!best || fin - ini > best[1] - best[0]) best = [ini, fin]; ini = -1; vacF = 0; } }
    }
    if (!best || best[1] - best[0] < m.h * 0.3) return { ok: false, motivo: 'No se ven dígitos', caja };
    // columnas con tinta dentro de esa franja → grupos = dígitos (se ignoran huecos chicos)
    const cols = new Int32Array(m.w); for (let y = best[0]; y <= best[0] + Math.round((best[1] - best[0]) * 0.7); y++) for (let x = 0; x < m.w; x++) if (m.b[y * m.w + x]) cols[x]++;
    const hEst = best[1] - best[0] + 1, hueco = Math.max(2, Math.round(hEst * 0.12));
    const grupos = []; let g0 = -1, vac = 0;
    for (let x = 0; x <= m.w; x++) {
      const on = x < m.w && cols[x] > 0;
      if (on) { if (g0 < 0) g0 = x; vac = 0; }
      else if (g0 >= 0) { vac++; if (vac > hueco || x === m.w) { grupos.push([g0, x - vac]); g0 = -1; vac = 0; } }
    }
    // caja vertical de cada grupo; los muy bajitos (punto, flecha, manchas) no son dígitos
    const cajas = grupos.map(([x0, x1]) => { let y0 = m.h, y1 = -1; for (let y = 0; y < m.h; y++) for (let x = x0; x <= x1; x++) if (m.b[y * m.w + x]) { if (y < y0) y0 = y; if (y > y1) y1 = y; } return { x0, x1, y0, y1 }; });
    const dentro = cajas.filter(k => k.x0 > m.w * 0.03 && k.x1 < m.w * 0.97);
    const altos = dentro.filter(k => k.y1 - k.y0 + 1 >= hEst * 0.6);
    if (altos.length < 2) return { ok: false, motivo: 'Muy pocos dígitos', caja };
    // un trozo de altura media junto a los dígitos = dígito mal visto → no se arriesga
    const raros = dentro.filter(k => { const hh = k.y1 - k.y0 + 1; return hh >= hEst * 0.3 && hh < hEst * 0.6 && k.x1 < altos[altos.length - 1].x0; });
    if (raros.length) return { ok: false, motivo: 'Dígito incompleto', caja };
    const hs = altos.map(k => k.y1 - k.y0 + 1).sort((a, b) => a - b), hm = hs[hs.length >> 1];
    const top = altos.map(k => k.y0).sort((a, b) => a - b)[altos.length >> 1];
    const dig = altos.map(k => {
      // la flecha "Stable" o el punto pueden pegarse por debajo: se usa la altura común
      return { x0: k.x0, x1: k.x1, y0: top, y1: top + hm - 1 };
    });
    const lec = dig.map(d => leerDigito(m, d));
    const texto = lec.map(l => l.c).join('');
    const base = { caja, ang: m.ang, digitos: texto, _dig: dig, _seg: lec.map(l => l.seg), _band: best };
    if (texto.includes('?')) return Object.assign(base, { ok: false, motivo: 'Dígito no reconocido (' + texto + ')', texto });
    // punto decimal: tinta chica pegada a la base, entre el penúltimo y el último dígito
    const ult = dig[dig.length - 1], pen = dig[dig.length - 2], baseY = top + hm;
    let punto = false;
    for (let y = Math.round(baseY - hm * 0.22); y <= Math.round(baseY + hm * 0.04) && !punto; y++)
      for (let x = Math.round(pen.x1 - hm * 0.15); x <= Math.round(ult.x0 + hm * 0.05) && !punto; x++)
        if (x >= 0 && y >= 0 && x < m.w && y < m.h && m.b[y * m.w + x]) {
          // descarta si esa tinta es parte de un segmento vertical del dígito (columna alta)
          let alto = 0; for (let yy = y; yy >= y - hm * 0.3 && yy >= 0; yy--) if (m.b[yy * m.w + x]) alto++; else break;
          if (alto < hm * 0.2) punto = true;
        }
    const ent = texto.slice(0, -1).replace(/^0+(?=\d)/, ''), dec = texto.slice(-1);
    const r = Object.assign(base, { texto: ent + '.' + dec, peso: parseFloat(ent + '.' + dec), punto });
    if (dec !== '0' && dec !== '5') return Object.assign(r, { ok: false, motivo: `Decimal .${dec} no válido (solo .0 o .5)` });
    if (!punto) return Object.assign(r, { ok: false, motivo: 'No se ve el punto decimal' });
    return Object.assign(r, { ok: true });
  }

  /* Estabilidad en vivo: se acepta cuando 3 lecturas seguidas dan el MISMO peso */
  function crearEstabilizador(n) {
    n = n || 3; let ult = [];
    return {
      agregar(lectura) {
        if (!lectura || !lectura.ok) { ult = []; return { estable: false, cuenta: 0 }; }
        if (ult.length && ult[ult.length - 1] !== lectura.peso) ult = [];
        ult.push(lectura.peso);
        return { estable: ult.length >= n, cuenta: ult.length, peso: lectura.peso };
      },
      reiniciar() { ult = []; },
    };
  }

  const api = { leerBalanza, buscarDisplay, crearEstabilizador, _internos: { recortar, binarizar, desinclinar, componentes, leerDigito, limpiar } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PFBalanza = api;
})(typeof self !== 'undefined' ? self : this);
