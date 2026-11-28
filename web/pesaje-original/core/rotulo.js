/* ============================================================
   PalletFlow Pesaje — LECTOR DE RÓTULO (sin IA)
   Entrada: las líneas de texto que entrega el OCR del teléfono (ML Kit en la APK,
   OCR local en la web), cada una con su caja {text, x, y, w, h} en píxeles.
   Salida: los datos del rótulo + la lista de validaciones que fallaron.
   ============================================================ */
(function (root) {
  'use strict';
  const R = (typeof module !== 'undefined' && module.exports) ? require('./reglas.js') : root.PFReglas;
  const { PREFIJOS, LABEL_TABLE, CONFIG, norm } = R;

  // Confusiones típicas del OCR según si en esa posición va letra o número
  const A_DIGITO = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6' };
  const A_LETRA = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '8': 'B', '6': 'G' };
  const fixD = c => A_DIGITO[c] || c;
  const fixL = c => A_LETRA[c] || c;

  // Correlativo: 2 letras proveedor + 2 dígitos año + 2 letras variedad + 4 dígitos (ej. DB26SE0590)
  function buscarCorrelativo(items) {
    for (const it of items) {
      const t = it.text.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (t.length < 10 || t.length > 11) continue;
      for (let s = 0; s + 10 <= t.length; s++) {
        const c = t.substr(s, 10).split('');
        const f = [fixL(c[0]), fixL(c[1]), fixD(c[2]), fixD(c[3]), fixL(c[4]), fixL(c[5]), fixD(c[6]), fixD(c[7]), fixD(c[8]), fixD(c[9])].join('');
        const m = f.match(/^([A-Z]{2})(\d{2})([A-Z]{2})(\d{4})$/);
        if (m && (PREFIJOS[m[1]])) return { texto: f, prefijo: m[1], anio: m[2], sigla: m[3], numero: parseInt(m[4], 10), item: it };
      }
    }
    return null;
  }

  function leerRotulo(items) {
    items = (items || []).filter(it => it && String(it.text || '').trim()).map(it => Object.assign({ x: 0, y: 0, w: 0, h: 0 }, it, { text: String(it.text).trim() }));
    const usados = new Set();
    const d = {};

    // Correlativo → proveedor
    const corr = buscarCorrelativo(items);
    if (corr) { d.correlativo = corr.texto; d.prefijo = corr.prefijo; d.sigla = corr.sigla; d.numero = corr.numero; d.anio = corr.anio; usados.add(corr.item); }

    // Solo cuenta el texto DEL RÓTULO: junto al rótulo suele haber otras hojas (planilla de campo de
    // Family Farms con "Eureka Sunset", "FF206"…, la etiqueta de Sur Export, el rótulo escrito a mano).
    // Se usa el correlativo como regla: el texto del rótulo es grande (≥ 1/3 de su alto) y está cerca.
    const todos = items;   // (el número escrito a mano es más chico: se busca entre TODO lo leído)
    if (corr && corr.item.h > 0) {
      const c = corr.item, cx = c.x + c.w / 2, cy = c.y + c.h / 2;
      items = items.filter(it => {
        const ix = it.x + it.w / 2, iy = it.y + it.h / 2;
        return it.h >= c.h * 0.33 && Math.abs(ix - cx) <= c.w * 1.5 && iy >= cy - c.h * 4.5 && iy <= cy + c.h * 9;
      });
    }
    const todo = items.map(i => i.text).join(' \n ').toUpperCase();
    const todoN = norm(todo);

    // Fecha
    const fe = todo.match(/\b(\d{2})\s*[\/.-]\s*(\d{2})\s*[\/.-]\s*(20\d{2})\b/);
    if (fe) d.fecha = `${fe[1]}/${fe[2]}/${fe[3]}`;

    // Guía: SIEMPRE empieza con una serie conocida (EG07- o T013-) + número.
    // Se corrigen confusiones del OCR (TO13 → T013, EGO7 → EG07). Si el número está tapado
    // (ej. "T013- 2"), queda como guía parcial y se completa con otro pallet del mismo correlativo y lote.
    for (const it of items) {
      const t = it.text.toUpperCase().replace(/\s+/g, '');
      const m = t.match(/^([A-Z0-9]{4})-?([0-9OISBZ]*)$/);
      if (!m) continue;
      const serie = CONFIG.guiaPrefijos.find(pf => pf.length === m[1].length && [...pf].every((ch, i) => {
        const c = m[1][i]; return c === ch || (/\d/.test(ch) ? fixD(c) === ch : fixL(c) === ch);
      }));
      if (!serie) continue;
      let num = m[2].split('').map(fixD).join('');
      // "EG07- 2138": el lector suele entregar la serie y el número en DOS pedazos → se busca el número
      // suelto a la derecha, en la misma fila
      // (solo si después del guion no se ve NADA: "T013- 2…" es una guía tapada, no se completa con otro número)
      if (num === '') {
        const alLado = items.find(o => o !== it && /^[0-9OISBZ]{3,6}$/.test(o.text.replace(/\s+/g, '')) && o.x >= it.x &&
          (it.h ? Math.abs((o.y + o.h / 2) - (it.y + it.h / 2)) < Math.max(it.h, o.h) * 0.8 && o.x - (it.x + it.w) < it.h * 2.5 : true));
        if (alLado) { num = alLado.text.replace(/\s+/g, '').split('').map(fixD).join(''); usados.add(alLado); }
      }
      if (/^\d{3,6}$/.test(num)) d.guia = serie + '-' + num; else d.guiaParcial = serie + '-' + num;
      usados.add(it); break;
    }
    // Último intento: la serie y el número en el texto completo ("EG07- \n 2138")
    if (!d.guia) {
      const t = items.map(i => i.text.toUpperCase()).join(' ');
      for (const pf of CONFIG.guiaPrefijos) {
        const m = t.match(new RegExp('\\b' + pf.split('').map(c => /\d/.test(c) ? '[' + c + (c === '0' ? 'O' : c === '1' ? 'IL' : '') + ']' : c).join('') + '\\s*-\\s*(\\d{3,6})\\b'));
        if (m) { d.guia = pf + '-' + m[1]; delete d.guiaParcial; break; }
      }
    }

    // Jabas: "224 JABAS" / "224JABAS"
    for (const it of items) {
      const m = it.text.toUpperCase().replace(/\s+/g, '').match(/^([0-9OISB]{1,3})JA[BR]A[S5]$/);
      if (m) {
        d.jabas = parseInt(m[1].split('').map(fixD).join(''), 10); d._jabasItem = it; usados.add(it);
        // número tachado y corregido a mano (lo detecta el teléfono: raya que cruza todas las cifras)
        if (it.tachado) { d.jabasTachadas = true; d.jabasImpreso = d.jabas; }
        break;
      }
    }

    // CLP: NNN-NNNNN-NN
    const clp = todo.replace(/\s+/g, '').match(/CLP:?([0-9O]{3})-?([0-9O]{5})-?([0-9O]{2})/) || todo.replace(/\s+/g, '').match(/\b(\d{3})-(\d{5})-(\d{2})\b/);
    if (clp) d.clp = [clp[1], clp[2], clp[3]].map(s => s.replace(/O/g, '0')).join('-');

    // Código material SAP: MPAR + 2 letras + 3 dígitos + M
    const sap = todo.replace(/\s+/g, '').match(/MPAR([A-Z0-9]{2})([0-9OIL]{3})M/);
    if (sap) d.sap = 'MPAR' + sap[1].split('').map(fixL).join('') + sap[2].split('').map(fixD).join('') + 'M';

    // COD: ... (no "COD. MATERIAL")
    for (const it of items) {
      const t = it.text.toUpperCase().replace(/\s+/g, '');
      if (/MATERIAL/.test(t)) { usados.add(it); continue; }
      const m = t.match(/^COD[:.]?(.*)$/);
      if (m) { const v = m[1].replace(/CLP.*$/, ''); d.cod = v === '' || /^[-_—–~]+$/.test(v) ? '-' : v; usados.add(it); break; }
    }

    // n/total (pallet x de y). En el rótulo va pegado a la derecha del código material, y el lector
    // a veces los junta o los corta mal: "MPARSE001M14/14", "MPARSE001M1" + "4/14" (¡14/14, no 4/14!),
    // o "MPARSE001M14114" (la barra leída como 1). Primero se mira lo que viene justo después del código.
    const itSap = items.find(it => /MPAR[A-Z0-9]{2}[0-9OIL]{3}M/i.test(it.text.replace(/\s+/g, '')));
    if (itSap) {
      const resto = itSap.text.replace(/\s+/g, '').toUpperCase().replace(/^.*MPAR[A-Z0-9]{2}[0-9OIL]{3}M/, '').replace(/[|IL]/g, '1');
      const pegado = resto.match(/^(\d{1,2})\/(\d{1,2})$/);
      if (pegado && +pegado[1] >= 1 && +pegado[1] <= +pegado[2]) { d.n = +pegado[1]; d.total = +pegado[2]; }
      else if (/^\d{3,5}$/.test(resto)) {                       // "14114" → 14/14 (solo si hay una única forma válida)
        const ops = []; for (let i = 1; i < resto.length - 1; i++) if (resto[i] === '1') { const n = +resto.slice(0, i), t = +resto.slice(i + 1); if (n >= 1 && n <= t && t <= 40) ops.push([n, t]); }
        if (ops.length === 1) { d.n = ops[0][0]; d.total = ops[0][1]; d.nDudoso = resto; }
      } else if (/^\d{1,2}$/.test(resto)) {                      // "M1" + "4/14" → 14/14
        const sig = items.find(it => it !== itSap && /^\d{1,2}\s*\/\s*\d{1,2}$/.test(it.text.trim()));
        if (sig) {
          const m = sig.text.replace(/\s+/g, '').match(/^(\d{1,2})\/(\d{1,2})$/), junto = +(resto + m[1]);
          if (junto >= 1 && junto <= +m[2]) { d.n = junto; d.total = +m[2]; usados.add(sig); }
        }
      }
    }
    for (const it of items) {
      if (d.n != null) break;
      const m = it.text.trim().match(/(?:^|\s|[A-Z])(\d{1,2})\s*\/\s*(\d{1,2})$/i);
      if (m && /\d{2}\/\d{2}\/\d{2,4}/.test(it.text)) continue; // es la fecha
      if (m) { d.n = parseInt(m[1], 10); d.total = parseInt(m[2], 10); usados.add(it); break; }
    }

    if (d.n == null) {
      const abajo = items.find(it => /MATERIAL|^V\d$/i.test(it.text.replace(/\s+/g, '')));
      for (const it of items) {
        const t = it.text.replace(/\s+/g, '');
        if (!/^\d{3,4}$/.test(t) || !abajo || Math.abs((it.y + it.h / 2) - (abajo.y + abajo.h / 2)) > abajo.h * 1.5 || it.x < abajo.x) continue;
        const ops = [];
        for (let i = 1; i < t.length - 1; i++) if (t[i] === '1') { const n = parseInt(t.slice(0, i), 10), tot = parseInt(t.slice(i + 1), 10); if (n >= 1 && n <= tot && tot <= 40) ops.push([n, tot]); }
        if (ops.length === 1) { d.n = ops[0][0]; d.total = ops[0][1]; d.nDudoso = t; usados.add(it); break; }
      }
    }

    // Viaje: "V1", "V2" — abajo a la izquierda. El lector a veces lo junta con la línea de al lado
    // ("V1 COD. MATERIAL: …", "V1COD.MATERIAL…") o lo lee "VI" / "V 1".
    for (const it of items) {
      const t = it.text.toUpperCase().replace(/\s+/g, '');
      const m = t.match(/^V([0-9OIL]{1,2})$/) || t.match(/^V([0-9OIL]{1,2})(?=C0D|COD|CD\.|MATERIAL)/);
      if (m) { const v = parseInt(m[1].split('').map(fixD).join(''), 10); if (v >= 1 && v <= 30) { d.viaje = String(v); if (t.length <= 3) usados.add(it); break; } }
    }

    // Proveedor impreso (DB y POB llevan texto; FF y Sur Export llevan logo): va justo ENCIMA del
    // correlativo y centrado; otras etiquetas pegadas al lado (Sur Export, campo) no cuentan.
    let provItems = items;
    if (corr && corr.item.h > 0) {
      const c = corr.item, cx = c.x + c.w / 2;
      provItems = items.filter(it => Math.abs(it.x + it.w / 2 - cx) <= c.w * 0.6 && it.y + it.h <= c.y + c.h * 0.3 && it.y >= c.y - c.h * 2.8);
    }
    const provN = norm(provItems.map(i => i.text).join(' ')), provT = provItems.map(i => i.text).join(' ').toUpperCase();
    if (/DIAMOND/.test(provN)) d.proveedorTexto = 'DIAMOND BRIDGE';
    else if (/FAMILYFARMS/.test(provN)) d.proveedorTexto = 'FAMILY FARMS';
    else if (/SUREXPORT/.test(provN)) d.proveedorTexto = 'SUREXPORT';
    else if (/\bPOB\b/.test(provT)) d.proveedorTexto = 'POB';
    else if (/ALLPA/.test(provN)) d.proveedorTexto = 'ALLPA FARMS';
    else if (/VALLEAZUL/.test(provN)) d.proveedorTexto = 'VALLE AZUL';
    items.forEach(it => { if (/DIAMOND|FAMILY|SUR ?EXPORT|ALLPA|VALLE|POB/i.test(it.text)) usados.add(it); });

    // Variedad (de la tabla del proveedor)
    if (d.prefijo) {
      const fila = R.variedadEnTexto(d.prefijo, todoN);
      if (fila) d.variedad = fila.variedad;
      items.forEach(it => { if (fila && norm(it.text) === norm(fila.variedad)) usados.add(it); });
    }

    // Lote
    const lt = todo.match(/\bLT\s*-?\s*([0-9OIL]{1,3})\b/);
    const md = todo.match(/\bMD\s*-?\s*([0-9OIL]{1,2})\b/);
    // Family Farms: "LI", "L1", "LTI" (la T o el guion no se vieron) también es LT-1
    const lt2 = !lt && d.prefijo === 'FF' ? todo.match(/(?:^|\s)L\s*[T7]?\s*-?\s*([0-9OIL]{1,2})(?=\s|$)/) : null;
    if (lt || lt2) d.lote = 'LT-' + parseInt((lt || lt2)[1].split('').map(fixD).join(''), 10);
    else if (md) d.lote = 'MD' + parseInt(md[1].split('').map(fixD).join(''), 10);
    else {
      // Diamond Bridge y otros: el lote va en la misma fila que "JABAS", a la derecha (ej. "A6-2", "A2-SJ")
      const cand = items.filter(it => !usados.has(it) && /^[A-Z0-9]{1,4}(\s*-\s*[A-Z0-9]{1,4})?$/i.test(it.text.replace(/\s+/g, '')) && /[A-Z]/i.test(it.text) && !/^(V\d+|COD|CLP)$/i.test(it.text));
      let best = null;
      const ji = d._jabasItem;
      cand.forEach(it => {
        const dy = ji && ji.h ? Math.abs((it.y + it.h / 2) - (ji.y + ji.h / 2)) / ji.h : 0;
        const score = ji && ji.h ? dy + (it.x > ji.x ? 0 : 5) : 0;
        if (!best || score < best.s) best = { it, s: score };
      });
      if (best && (!ji || best.s < 1.5)) { d.lote = best.it.text.toUpperCase().replace(/\s+/g, ''); usados.add(best.it); }
    }

    // Números sueltos que no se explican: posible corrección escrita a mano (ej. 224 tachado → 124)
    // "44/14" es imposible (44 > 14): el "1" del número suele leerse mal. Se prueba poniendo 1 como
    // primera cifra ("14/14"); si cuadra, se usa y queda marcado para revisar. Si no, se descarta.
    if (d.n != null && d.total != null && d.n > d.total) {
      const s2 = String(d.n), alt = s2.length === 2 ? parseInt('1' + s2[1], 10) : NaN;
      d.nLeido = `${d.n}/${d.total}`;
      if (alt >= 1 && alt <= d.total) { d.n = alt; d.nDudoso = d.nLeido; } else { delete d.n; }
    }
    const ji = d._jabasItem;
    const sueltosTodos = todos.filter(it => !usados.has(it) && /^\d{2,3}$/.test(it.text.replace(/\s+/g, '')) && it !== ji &&
      (!ji || !ji.h || (Math.abs((it.y + it.h / 2) - (ji.y + ji.h / 2)) < ji.h * 2.5 && it.x < ji.x + ji.w && it.x + it.w > ji.x - ji.h))).map(it => it.text.trim());
    d.sueltos = sueltosTodos;
    // si además se alcanzó a leer el número escrito a mano, se propone ese
    if (d.jabasTachadas) { const c = sueltosTodos.map(x => parseInt(x, 10)).find(v => v >= 1 && v <= CONFIG.jabasMax); if (c) d.jabasMano = c; }
    delete d._jabasItem;
    return d;
  }

  /* ---------------- VALIDACIONES CRUZADAS ----------------
     Devuelve { ok, errores[], avisos[], clave }.
     ok=false → la captura NO se acepta (pedir acercar/reenfocar).
     master (opcional): filas {proveedor, lote, variedad, cod_variedad, codigo, senasa} de PalletFlow. */
  // Si el correlativo no se ve, el proveedor se deduce del texto impreso o del "COD:"
  function deducirPrefijo(d) {
    if (d.prefijo) return d.prefijo;
    const pt = { 'DIAMOND BRIDGE': 'DB', 'FAMILY FARMS': 'FF', 'POB': 'CN', 'SUREXPORT': 'SE', 'ALLPA FARMS': 'AF', 'VALLE AZUL': 'FF' }[d.proveedorTexto || ''];
    if (pt) return pt;
    if (/^(FF|PVA|PDB)\d/.test(d.cod || '')) return 'FF';
    if (d.cod === '-') return 'DB';
    return '';
  }

  /* Datos que son IGUALES en todos los rótulos de un mismo lote (se pueden completar con otro rótulo).
     Los únicos propios de cada pallet son las jabas y el "n/total". */
  const COMPARTIDOS = ['fecha', 'guia', 'correlativo', 'prefijo', 'sigla', 'numero', 'anio', 'proveedorTexto', 'variedad', 'lote', 'cod', 'clp', 'sap', 'viaje', 'total'];

  /* El "COD:" impreso dice TODO el lote (regla de PalletFlow): FF103 = LOTE 1 + EUREKA (código 03),
     y el Máster da su CLP (016-41724-01). Es un solo dato grande y en negrita: si se leyó bien, manda
     sobre el lote/variedad/CLP leídos (así "LI" no es un error, es LT-1). Solo si el código existe. */
  const VAR_DE_COD = Object.fromEntries(Object.entries(R.FF_VARIETY_CODES).map(([v, c]) => [c, v]));
  function segunCodigo(d, master) {
    if (!d || !d.cod || d.cod === '-') return d;
    const p = deducirPrefijo(d), cod = String(d.cod).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const m = cod.match(/^(FF|PVA)(\d{1,2})(\d{2})$/);
    if (p === 'FF' && m && VAR_DE_COD[m[3]]) {
      const lote = 'LT-' + parseInt(m[2], 10), variedad = VAR_DE_COD[m[3]];
      const filas = (master || []).filter(x => String(x.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^P(?=FF)/, '') === cod);
      const provs = (master || []).filter(x => norm(x.proveedor).includes(m[1] === 'PVA' ? 'VALLEAZUL' : 'FAMILYFARMS'));
      if (provs.length && !filas.length) return d;            // el Máster no conoce ese código: no se toca nada
      const fijos = d._fijos || [];                            // lo escrito a mano manda sobre el COD
      if ((fijos.includes('lote') && d.lote !== lote) || (fijos.includes('variedad') && d.variedad !== variedad)) return d;
      const cambia = (k, v) => { if (fijos.includes(k)) return; if (v && d[k] !== v) { if (d[k]) (d.segunCod = d.segunCod || []).push(`${k}: ${d[k]} → ${v}`); d[k] = v; } };
      cambia('lote', lote); cambia('variedad', variedad);
      const clps = [...new Set(filas.map(x => String(x.senasa || '').replace(/\s/g, '')).filter(Boolean))];
      if (clps.length === 1) cambia('clp', clps[0]);
      if (!d.sap) { const f = LABEL_TABLE.find(r => r.prefix === (m[1] === 'PVA' ? 'VA' : 'FF') && r.variedad === variedad); if (f) d.sap = f.sap; }
      return d;
    }
    // POB / Sur Export: lote (MD1) + COD (SE01) → CLP del Máster
    if ((p === 'CN' || p === 'SE') && d.lote && !d.clp && master && master.length) {
      const provN = p === 'CN' ? 'POB' : 'SUREXPORT';
      const clps = [...new Set(master.filter(x => norm(x.proveedor).includes(provN) && norm(x.cod_variedad) === norm(d.lote) && norm(x.codigo) === norm(cod)).map(x => String(x.senasa || '').replace(/\s/g, '')))];
      if (clps.length === 1) d.clp = clps[0];
    }
    return d;
  }

  function validar(d, master) {
    segunCodigo(d, master);
    const err = [], av = [], pend = [];
    const p = deducirPrefijo(d);
    // Falta un dato compartido → "pendiente": NO molesta al operario; se completa con otro rótulo del lote
    if (!d.correlativo) pend.push('correlativo');
    const info = p ? PREFIJOS[p] : null;
    let clave = info ? info.clave : '';
    // Valle Azul usa prefijo FF pero COD "PVA..."
    if (p === 'FF' && /^PVA/.test(d.cod || '')) clave = 'va';
    // Family Farms dentro de guía de Diamond: COD PDB1xx
    const ffEnDb = p === 'FF' && /^PDB\d+/.test(d.cod || '');

    // Proveedor impreso vs prefijo
    if (d.proveedorTexto && info) {
      const esperado = ffEnDb ? 'FAMILY FARMS' : (clave === 'va' ? 'VALLE AZUL' : info.proveedor);
      if (norm(d.proveedorTexto) !== norm(esperado) && !(clave === 'va' && d.proveedorTexto === 'FAMILY FARMS')) err.push(`Proveedor ${d.proveedorTexto} ≠ ${p}`);
    }

    // Variedad vs sigla del correlativo y código SAP (LABEL_TABLE)
    if (!d.variedad) pend.push('variedad');
    let fila = null;
    if (p && d.variedad) {
      const pref = clave === 'va' ? 'VA' : p;
      fila = LABEL_TABLE.find(r => r.prefix === pref && r.variedad === d.variedad) || LABEL_TABLE.find(r => r.prefix === p && r.variedad === d.variedad);
      if (!fila) err.push(`${d.variedad} no es de ${p}`);
      else {
        if (d.sigla && fila.cod !== d.sigla) err.push(`Sigla ${d.sigla} ≠ ${d.variedad}`);
        if (d.sap && fila.sap !== d.sap) err.push(`Cód. material ≠ ${fila.sap}`);
        if (!d.sap) pend.push('código material');
      }
    }

    // COD
    if (!d.cod) pend.push('COD');
    else if (clave === 'db' && d.cod !== '-') err.push(`COD debe ser "-"`);
    else if (clave === 'ff' && !ffEnDb && d.lote && d.variedad) {
      const esp = 'FF' + R.ffCodigo(d.lote, d.variedad);
      if (d.cod !== esp) err.push(`COD ${d.cod} ≠ ${esp}`);
    } else if (ffEnDb && d.variedad) {
      const esp = R.codFFenDB(d.variedad);
      if (esp && d.cod !== esp) err.push(`COD ${d.cod} ≠ ${esp}`);
    } else if ((clave === 'pob' || clave === 'srx' || clave === 'af') && fila) {
      // POB / Sur Export / Allpa: "COD:" = sigla de la variedad + 2 dígitos (ej. SE01) — regla de PalletFlow
      if (!new RegExp('^' + fila.cod + '\\d{2}$').test(d.cod)) err.push(`COD ${d.cod} inválido`);
    } else if (clave === 'va' && d.lote && d.variedad) {
      const esp = 'PVA' + R.ffCodigo(d.lote, d.variedad);
      if (d.cod !== esp) err.push(`COD ${d.cod} ≠ ${esp}`);
    }

    // Lote
    if (!d.lote) pend.push('lote');
    else if ((clave === 'ff' || clave === 'va') && !/^LT-\d+$/.test(d.lote)) err.push(`Lote ${d.lote} inválido`);

    // Jabas
    if (d.jabas == null) err.push('Sin jabas');
    else if (d.jabas < CONFIG.jabasMin || d.jabas > CONFIG.jabasMax) err.push(`Jabas ${d.jabas}?`);

    // CLP
    if (!d.clp) pend.push('CLP');
    else if (!/^\d{3}-\d{5}-\d{2}$/.test(d.clp)) err.push('CLP mal leído');

    // n/total
    if (d.n == null) err.push('Sin n° de pallet');
    else if (d.total == null) pend.push('total de pallets');
    else if (d.total != null && (d.n < 1 || d.n > d.total)) err.push(`Pallet ${d.n}/${d.total}?`);

    // La guía puede estar tapada: no impide la captura, se completa con otro pallet del mismo correlativo y lote
    if (!d.guia) pend.push('guía');
    if (!d.fecha) pend.push('fecha');

    // Máster (opcional): el CLP debe pertenecer a ese proveedor y lote
    if (master && master.length && d.clp && d.lote && info) {
      const provN = norm(ffEnDb ? 'DIAMOND' : (clave === 'va' ? 'VALLE AZUL' : info.proveedor));
      const delProv = master.filter(m => norm(m.proveedor).includes(provN.slice(0, 6)));
      if (delProv.length) {
        // Cada proveedor guarda el lote distinto en el Máster de PalletFlow:
        //   FF / Valle Azul: "LOTE 2" (+ variedad) · Diamond: "A2 SJ" · POB / Sur Export: cod_variedad "MD1" + codigo "SE01" · Allpa: por variedad
        const num = t => { const n = String(t || '').match(/\d+/); return n ? parseInt(n[0], 10) : NaN; };
        const delLote = delProv.filter(m => {
          if (clave === 'ff' || clave === 'va') return num(m.lote) === num(d.lote) && (!d.variedad || norm(m.variedad) === norm(d.variedad));
          if (clave === 'pob' || clave === 'srx') return norm(m.cod_variedad) === norm(d.lote) && (!d.cod || norm(m.codigo) === norm(d.cod));
          if (clave === 'af') return norm(m.variedad) === norm(d.variedad);
          return norm(m.lote) === norm(d.lote);
        });
        if (!delLote.length) err.push(`Lote ${d.lote} no está en el Máster`);
        else if (!delLote.some(m => String(m.senasa || '').replace(/\s/g, '') === d.clp)) err.push(`CLP ${d.clp} ≠ lote ${d.lote}`);
      }
    }

    if (d.sueltos && d.sueltos.length) av.push(`¿Corrección a mano? ${d.sueltos.join(', ')}`);

    // Para poder completarlo después, el rótulo tiene que poder unirse a su lote: correlativo, o lote + otro dato
    if (!d.correlativo && !(d.lote && (d.variedad || d.clp || d.cod))) err.push('Sin correlativo ni lote');
    const claveRes = [d.correlativo, d.guia, d.lote, d.variedad, d.jabas, d.clp, d.n, d.total].join('|');
    return { ok: err.length === 0, completo: err.length === 0 && pend.length === 0, errores: err, avisos: av, pendientes: pend, clave: claveRes, proveedor: clave };
  }

  const api = { leerRotulo, validar, segunCodigo, buscarCorrelativo, deducirPrefijo, COMPARTIDOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PFRotulo = api;
})(typeof self !== 'undefined' ? self : this);
