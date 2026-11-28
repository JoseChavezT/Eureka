/* ============================================================
   PalletFlow Pesaje — SESIÓN: completar datos entre pallets y revisión final (botón FIN)
   Un pallet = { id, rot: <datos del rótulo>, peso: <bruto kg>, tara: <parihuela kg>, fotos }
   ============================================================ */
(function (root) {
  'use strict';
  const R = (typeof module !== 'undefined' && module.exports) ? require('./reglas.js') : root.PFReglas;
  const RT = (typeof module !== 'undefined' && module.exports) ? require('./rotulo.js') : root.PFRotulo;

  const claveLote = r => [r.correlativo || '', R.norm(r.lote || ''), R.norm(r.variedad || '')].join('|');

  /* Varias lecturas del mismo rótulo (cuadros de la cámara o pasadas sobre una foto):
     se valida cada una; lo que falte en una se completa con las otras. Devuelve la primera
     combinación que pasa TODAS las validaciones, o la más completa si ninguna pasa. */
  function combinar(lecturas, master) {
    const L = lecturas.filter(Boolean);
    const unir = (...xs) => { const d = {}; xs.forEach(x => { for (const k in x) if (d[k] == null || (Array.isArray(d[k]) && !d[k].length)) d[k] = x[k]; }); return d; };
    const combos = L.slice();
    for (let i = 0; i < L.length; i++) combos.push(unir(L[i], ...L.filter((_, j) => j !== i)));
    // la combinación sin errores y con menos datos pendientes
    let mejor = null;
    for (const c of combos) { const v = RT.validar(c, master); if (v.ok && (!mejor || v.pendientes.length < mejor.val.pendientes.length)) mejor = { d: c, val: v }; }
    if (mejor) return mejor;
    const d = unir(...L); return { d, val: RT.validar(d, master) };
  }

  /* Regla de José (en los dos sentidos): todos los rótulos de un mismo lote llevan los mismos datos
     (fecha, guía, correlativo, lote, variedad, COD, CLP, código material, viaje, total), salvo las JABAS
     y el número de pallet. Si a un rótulo le falta algún dato (tapado, borroso, cortado), se completa con
     otro rótulo del mismo lote — sea el anterior o uno escaneado después. Sin avisos al operario.
     Dos rótulos son del mismo lote si comparten el correlativo, o el lote + variedad/CLP/COD, y no se
     contradicen en ningún dato (así no se mezcla el LT-1 EUREKA del viaje 1 con el del viaje 2). */
  const FUERTES = r => [
    r.correlativo ? 'c:' + r.correlativo : null,
    r.lote && r.variedad ? 'lv:' + R.norm(r.lote) + '|' + R.norm(r.variedad) : null,
    r.lote && r.clp ? 'lc:' + R.norm(r.lote) + '|' + r.clp : null,
    r.lote && r.cod && r.cod !== '-' ? 'lk:' + R.norm(r.lote) + '|' + r.cod : null,
  ].filter(Boolean);
  const CHOQUE = ['correlativo', 'guia', 'viaje', 'fecha', 'lote', 'variedad', 'clp'];
  function seContradicen(a, b) {
    return CHOQUE.some(k => a[k] != null && a[k] !== '' && b[k] != null && b[k] !== '' && String(a[k]) !== String(b[k]))
      || (a.guiaParcial && b.guia && !b.guia.startsWith(a.guiaParcial)) || (b.guiaParcial && a.guia && !a.guia.startsWith(b.guiaParcial));
  }
  function completarDatos(pallets) {
    const rs = pallets.map(p => p.rot || (p.rot = {}));
    for (let vuelta = 0; vuelta < 3; vuelta++) {          // varias vueltas: lo completado ayuda a unir otros
      let cambio = false;
      rs.forEach(r => {
        const faltan = RT.COMPARTIDOS.filter(k => r[k] == null || r[k] === '');
        if (!faltan.length) return;
        const mias = new Set(FUERTES(r));
        const hermanos = rs.filter(o => o !== r && FUERTES(o).some(k => mias.has(k)) && !seContradicen(r, o));
        faltan.forEach(k => {
          const vals = [...new Set(hermanos.map(o => o[k]).filter(v => v != null && v !== '').map(String))];
          if (vals.length === 1) {
            const v = hermanos.find(o => String(o[k]) === vals[0])[k];
            r[k] = v; (r.completados = r.completados || []).push(k); cambio = true;
          }
        });
      });
      if (!cambio) break;
    }
    // Lo que se DEDUCE de la tabla de PalletFlow (no hace falta leerlo): el código material sale de
    // proveedor + variedad (LABEL_TABLE) y el "COD:" de Family Farms / Valle Azul de lote + variedad.
    rs.forEach(r => {
      const p = RT.deducirPrefijo(r), v = r.variedad;
      if (!p || !v) return;
      const va = p === 'FF' && /^PVA/.test(r.cod || '');
      const fila = R.LABEL_TABLE.find(x => x.prefix === (va ? 'VA' : p) && x.variedad === v) || R.LABEL_TABLE.find(x => x.prefix === p && x.variedad === v);
      if (!r.sap && fila) { r.sap = fila.sap; (r.deducidos = r.deducidos || []).push('sap'); }
      if (!r.cod && p === 'FF' && r.lote && !va) { const c = R.ffCodigo(r.lote, v); if (c) { r.cod = 'FF' + c; (r.deducidos = r.deducidos || []).push('cod'); } }
      if (!r.cod && p === 'DB') { r.cod = '-'; (r.deducidos = r.deducidos || []).push('cod'); }
    });
    // Guía con solo el comienzo visible ("T013-2…") y sin hermanos: una guía de la sesión que empiece igual
    const todas = [...new Set(rs.map(r => r.guia).filter(Boolean))];
    rs.forEach(r => {
      if (r.guia || !r.guiaParcial) return;
      const pc = todas.filter(g => g.startsWith(r.guiaParcial));
      if (pc.length === 1) { r.guia = pc[0]; (r.completados = r.completados || []).push('guia'); }
    });
    return pallets;
  }
  const completarGuias = completarDatos; // nombre anterior

  /* Regla de José: UN correlativo = UN lote. Si los rótulos de un mismo correlativo no coinciden en un dato
     del lote (ej. lote 1 y lote 2), manda lo que dice la MAYORÍA (cada foto nueva del lote confirma) y se
     corrige solo. Si hay empate, queda como DUDA (aviso amarillo, no error) hasta la próxima foto del lote.
     Lo corregido a mano (p.fijos) siempre manda. */
  const DEL_LOTE = ['lote', 'variedad', 'cod', 'clp', 'guia', 'viaje', 'total', 'fecha'];
  const NOMBRE_DATO = { lote: 'lote', variedad: 'variedad', cod: 'COD', clp: 'CLP', guia: 'guía', viaje: 'viaje', total: 'total de pallets', fecha: 'fecha' };
  function porCorrelativo(pallets) {
    const grupos = {};
    pallets.forEach(p => { const r = p.rot || {}; if (r.correlativo) (grupos[r.correlativo] = grupos[r.correlativo] || []).push(p); });
    Object.entries(grupos).forEach(([corr, g]) => {
      if (g.length < 2) return;
      DEL_LOTE.forEach(k => {
        const cuenta = {};
        g.forEach(p => { const v = p.rot[k]; if (v != null && v !== '') cuenta[String(v)] = (cuenta[String(v)] || 0) + ((p.fijos || []).includes(k) ? 1000 : 1); });
        const vals = Object.entries(cuenta).sort((a, b) => b[1] - a[1]);
        if (vals.length < 2) return;
        if (vals[0][1] > vals[1][1]) {
          const bueno = vals[0][0], ref = g.find(p => String(p.rot[k]) === bueno).rot[k];
          g.forEach(p => {
            if ((p.fijos || []).includes(k) || p.rot[k] == null || p.rot[k] === '' || String(p.rot[k]) === bueno) return;
            p.rot[k] = ref; (p.rot.porMayoria = p.rot.porMayoria || []).push(k);
            // el lote arrastra sus datos (COD, variedad, CLP) del rótulo que lo confirma
            if (k === 'lote') { const o = g.find(x => String(x.rot.lote) === bueno && (x.fijos || []).includes('lote')) || g.find(x => String(x.rot.lote) === bueno);
              ['cod', 'variedad', 'clp'].forEach(c => { if (o.rot[c] && !(p.fijos || []).includes(c)) p.rot[c] = o.rot[c]; }); }
          });
        } else {
          const t = `¿${NOMBRE_DATO[k]} ${vals.map(v => v[0]).join(' o ')}? (${corr})`;
          g.forEach(p => { p.dudas = p.dudas || []; if (!p.dudas.includes(t)) p.dudas.push(t); });
        }
      });
    });
  }

  /* Correlativos que faltan: dentro de una guía (mismo proveedor y año) los correlativos van seguidos.
     Si se pesaron 1, 2, 3 y 5 → "Falta el correlativo 4". */
  function correlativosFaltantes(pallets) {
    const g = {};
    pallets.forEach(p => {
      const r = p.rot || {}; if (!r.correlativo || r.numero == null || !r.prefijo) return;
      const k = [r.prefijo, r.anio || '', r.guia || ''].join('|');
      (g[k] = g[k] || { prefijo: r.prefijo, anio: r.anio || '', guia: r.guia || '', nums: new Set() }).nums.add(Number(r.numero));
    });
    const out = [];
    Object.values(g).forEach(x => {
      const ns = [...x.nums].sort((a, b) => a - b), faltan = [];
      for (let i = 1; i < ns.length; i++) {
        if (ns[i] - ns[i - 1] > 15) continue;                 // salto grande: otra serie, no un faltante
        for (let n = ns[i - 1] + 1; n < ns[i]; n++) faltan.push(n);
      }
      if (faltan.length) out.push(`Falta correlativo ${faltan.map(n => x.prefijo + x.anio + '··' + String(n).padStart(4, '0')).join(', ')}${x.guia ? ' · ' + x.guia : ''}`);
    });
    return out;
  }

  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isNaN(n) ? null : n; };
  const ORDEN_PROV = { ff: 1, va: 2, db: 3, pob: 4, srx: 5, af: 6 };

  /* Revisión final: ordena y marca problemas. Devuelve { pallets (ordenados), avisos[] }.
     Cada pallet recibe p.problemas = [ ... ] (texto corto para resaltar la fila). */
  function revisar(pallets, master) {
    pallets.forEach(p => { p.dudas = []; });
    porCorrelativo(pallets);
    completarGuias(pallets);
    pallets.forEach(p => {
      p.problemas = [];
      const r = p.rot || {};
      p.val = RT.validar(r, master);
      p.prov = p.val.proveedor || '';
    });
    const avisos = [];
    const marcar = (p, t) => { if (!p.problemas.includes(t)) p.problemas.push(t); };

    pallets.forEach(p => {
      const r = p.rot || {};
      const hayFotoRotulo = (p.fotos || []).some(f => f.tipo === 'rotulo');
      if (!r.correlativo) marcar(p, hayFotoRotulo || r.lote ? 'Sin correlativo' : 'Sin rótulo');
      if (num(p.peso) == null) marcar(p, 'Sin peso');
      p.val.errores.forEach(e => marcar(p, e));
      // lo que quedó sin completar después de juntar todos los rótulos del lote
      (p.val.pendientes || []).forEach(k => marcar(p, `Falta ${k}`));
      const peso = num(p.peso), rango = R.CONFIG.rangoPeso[p.prov];
      if (peso != null && rango && (peso < rango[0] || peso > rango[1])) marcar(p, `Peso ${peso} fuera de rango`);
      const neto = peso != null ? peso - (num(p.tara) || 0) : null;
      if (neto != null && r.jabas) {
        const kj = neto / r.jabas;
        if (kj < R.CONFIG.kgPorJaba[0] || kj > R.CONFIG.kgPorJaba[1]) marcar(p, `${kj.toFixed(2)} kg/jaba ¿jabas?`);
      }
      if (r.sueltos && r.sueltos.length) marcar(p, `¿Corrección a mano? ${r.sueltos.join(', ')}`);
      if (r.jabasTachadas) marcar(p, 'Jabas tachadas: escribe las correctas');
      if (r.nDudoso) marcar(p, `¿Pallet ${r.n}/${r.total}?`);
    });

    // (mismo correlativo con dos guías o dos lotes: lo resuelve porCorrelativo, por mayoría o como duda)

    // Repetidos: misma guía + correlativo + n
    const vistos = {};
    pallets.forEach(p => { const r = p.rot || {}; if (!r.correlativo || r.n == null) return; const k = [r.guia, r.correlativo, r.n, r.total].join('|'); (vistos[k] = vistos[k] || []).push(p); });
    Object.values(vistos).forEach(g => { if (g.length > 1) g.forEach(p => marcar(p, 'Pallet repetido')); });

    // Faltantes: Family Farms cuenta "n/total" por lote; los demás proveedores por toda la guía
    const grupos = {};
    pallets.forEach(p => {
      const r = p.rot || {}; if (r.n == null || !r.total) return;
      const porLote = p.prov === 'ff' || p.prov === 'va';
      const k = porLote ? [r.guia, r.correlativo, r.total].join('|') : [p.prov, r.guia, r.total].join('|');
      (grupos[k] = grupos[k] || { total: r.total, ns: new Set(), pallets: [], nombre: porLote ? `${r.lote || ''} ${r.variedad || ''}`.trim() : `${r.guia || '?'}` }).ns.add(r.n);
      grupos[k].pallets.push(p);
    });
    Object.values(grupos).forEach(g => {
      const faltan = []; for (let i = 1; i <= g.total; i++) if (!g.ns.has(i)) faltan.push(`${i}/${g.total}`);
      if (faltan.length) avisos.push(`Faltan ${faltan.join(', ')} · ${g.nombre}`);
    });

    // Orden: proveedor → guía → lote (correlativo) → n
    pallets.sort((a, b) => {
      const ra = a.rot || {}, rb = b.rot || {};
      return (ORDEN_PROV[a.prov] || 9) - (ORDEN_PROV[b.prov] || 9)
        || String(ra.guia || '~').localeCompare(String(rb.guia || '~'))
        || (ra.numero || 0) - (rb.numero || 0)
        || String(ra.lote || '').localeCompare(String(rb.lote || ''), 'es', { numeric: true })
        || (rb.jabas || 0) - (ra.jabas || 0)          // más jabas primero; el pucho siempre al final
        || (a.t || 0) - (b.t || 0);                    // empate de jabas: por hora de pesado
    });
    correlativosFaltantes(pallets).forEach(t => avisos.push(t));
    const dudas = [...new Set(pallets.flatMap(p => p.dudas || []))];
    dudas.forEach(t => avisos.push(t));
    const conProblemas = pallets.filter(p => p.problemas.length).length;
    if (conProblemas) avisos.unshift(`${conProblemas} por revisar`);
    return { pallets, avisos };
  }

  const api = { combinar, completarDatos, completarGuias, revisar, porCorrelativo, correlativosFaltantes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PFSesion = api;
})(typeof self !== 'undefined' ? self : this);
