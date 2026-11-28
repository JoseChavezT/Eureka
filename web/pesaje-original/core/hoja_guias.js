/* ============================================================
   PalletFlow Pesaje — de pallets pesados a "guías" con la hoja ya llenada
   Misma conversión que usa el módulo "Pesaje por fotos" de PalletFlow (hojaAGuia / celdasHoja),
   para que generateHojaDePeso (copiado de PalletFlow) dibuje EXACTAMENTE la misma plantilla.
   Orden dentro de cada lote: más jabas primero; empate → hora de pesado; el pucho al final.
   ============================================================ */
(function (root) {
  'use strict';
  const R = (typeof module !== 'undefined' && module.exports) ? require('./reglas.js') : root.PFReglas;

  const NOMBRE_GUIA = { ff: 'FAMILY FARMS', va: 'VALLE AZUL', db: 'DIAMOND BRIDGE', pob: 'POB', srx: 'SUREXPORT', af: 'ALLPA FARMS' };
  const fmtPeso = p => (p === null || p === undefined || p === '' || isNaN(Number(p))) ? '' : (Number(p) % 1 === 0 ? String(Number(p)) : Number(p).toFixed(1));

  // celdasHoja (PalletFlow): "Lote campo", "Código" y CLP (2 últimos dígitos) según el proveedor
  function celdas(r, prov) {
    const lote = String(r.lote || '').toUpperCase().trim(), cod = String(r.cod || '').toUpperCase().trim();
    let campo = lote, codigo = '';
    if (prov === 'ff' || prov === 'va') {
      const n = lote.match(/\d+/); campo = n ? String(+n[0]) : lote;
      const d = cod.replace(/\D/g, '');
      if (d) codigo = d; else { const c = R.FF_VARIETY_CODES[String(r.variedad || '').toUpperCase().trim()]; if (n && c) codigo = String(+n[0]) + c; }
    } else if (prov === 'pob' || prov === 'srx') {
      const m = lote.match(/^(M)D?\s*-?\s*(\d+)\s*(?:-?\s*S\s*(\d+))?$/);
      if (m) { campo = 'M' + (+m[2]); if (m[3]) codigo = 'S' + (+m[3]); }
      const s = cod.match(/(\d+)\s*$/); if (!codigo && s) codigo = 'S' + (+s[1]);
    }
    const clp = String(r.clp || '').replace(/\D/g, '').slice(-2);
    return { campo, codigo, clp };
  }
  // abbrCorr (PalletFlow): POB → CN, Sur Export → SE; los demás, la sigla de la variedad
  function abbr(r, prov) {
    if (prov === 'pob') return 'CN'; if (prov === 'srx') return 'SE';
    return r.sigla || (R.LABEL_TABLE.find(x => x.variedad === String(r.variedad || '').toUpperCase().trim()) || {}).cod || '';
  }

  const claveLote = r => r.correlativo || [R.norm(r.lote), R.norm(r.variedad), String(r.clp || '').slice(-2)].join('|');

  /* pallets de UNA guía → { proveedor, numero_guia, numeroViaje, lotes:[], hojaPesoOverride: filas } */
  function guiaConHoja(lista, prov) {
    // lotes en orden de correlativo; dentro, jabas de mayor a menor y luego hora de pesado
    const orden = lista.slice().sort((a, b) => {
      const ra = a.rot || {}, rb = b.rot || {};
      return (ra.numero ?? 1e12) - (rb.numero ?? 1e12) || claveLote(ra).localeCompare(claveLote(rb));
    });
    const grupos = [], idx = {};
    orden.forEach(p => { const k = claveLote(p.rot || {}); if (!(k in idx)) { idx[k] = grupos.length; grupos.push([]); } grupos[idx[k]].push(p); });
    grupos.forEach(g => g.sort((a, b) => (Number((b.rot || {}).jabas) || 0) - (Number((a.rot || {}).jabas) || 0) || (a.t || 0) - (b.t || 0)));

    const rows = [];
    grupos.forEach(g => {
      const r0 = g[0].rot || {}, c = celdas(r0, prov), ab = abbr(r0, prov);
      g.forEach((p, gi) => {
        const r = p.rot || {};
        rows.push({
          lote: '', campo: gi === 0 ? c.campo : '', codigo: gi === 0 ? c.codigo : '', clp: gi === 0 ? c.clp : '',
          pesoBruto: fmtPeso(p.peso), pesoPalet: fmtPeso(p.tara), jabas: r.jabas != null ? r.jabas : '',
          pid: p.id,   // (solo para la vista previa: tocar la fila abre ese pallet)
          obs: (gi === g.length - 1 && g.length > 2) ? String(g.length) : '',
          // el correlativo va en la columna "Lote", una vez por lote (ej. "EU-2938")
          correlativoCode: gi === 0 ? (r.numero != null ? `${ab ? ab + '-' : ''}${String(r.numero).padStart(4, '0')}` : (ab ? ab + '-' : '')) : '',
          varAbbr: gi === 0 ? (R.OBS_VARIEDAD_ABBR[String(r.variedad || '').toUpperCase().trim()] || String(r.variedad || '').toUpperCase()) : '',
        });
        if (gi === 0) rows[rows.length - 1].li = grupos.indexOf(g);
      });
      // la fila en blanco de siempre al final de cada lote
      rows.push({ lote: '', campo: '', codigo: '', clp: '', pesoBruto: '', pesoPalet: '', jabas: '', obs: '', groupEnd: true });
    });
    // Solo Family Farms cuenta por lote; los demás, un solo número (total de la guía) al final
    if (prov !== 'ff') { rows.forEach(r => { r.obs = ''; }); const pal = rows.filter(r => !r.groupEnd); if (pal.length) pal[pal.length - 1].obs = String(pal.length); }
    const r0 = (lista.find(p => p.rot && p.rot.viaje) || lista[0] || {}).rot || {};
    const guia = (lista.find(p => p.rot && p.rot.guia) || {}).rot;
    return { proveedor: NOMBRE_GUIA[prov] || '', numero_guia: (guia && guia.guia) || lista.guiaGrupo || 'SIN GUÍA', numeroViaje: r0.viaje || '', conductor: '', lotes: [], hojaPesoOverride: rows };
  }

  /* Todos los pallets → listas de guías para generateHojaDePeso.
     POB y Sur Export van juntos en la misma hoja (POB izquierda, Sur Export derecha);
     cada otro proveedor en su propia hoja — como en PalletFlow. */
  /* UNIDAD (lo que trae un camión, se abre con "+"): UNA sola hoja con todas sus guías, separadas por guía,
     como hace PalletFlow con todas las guías de la descarga.
       ff → Family Farms · db → Diamond · dbff → Diamond + Family (encabezado DIAMOND BRIDGE, Diamond primero)
       srxpob → POB izquierda + Sur Export derecha (la lógica de PalletFlow) */
  const TIPOS_UNIDAD = {
    ff: { nombre: 'FF', provs: ['ff'] }, db: { nombre: 'DB', provs: ['db'] },
    dbff: { nombre: 'DB-FF', provs: ['db', 'ff'], marca: 'DIAMOND BRIDGE' }, srxpob: { nombre: 'POB-SE', provs: ['pob', 'srx'] },
  };
  function hojaDeUnidad(pallets, tipo) {
    const T = TIPOS_UNIDAD[tipo];
    const sueltas = hojasParaPDF(pallets, true);           // guías ya armadas (sin agrupar por viaje)
    if (!sueltas.length) return [];
    const rango = p => { const i = T.provs.indexOf(p); return i < 0 ? 99 : i; };
    const guias = sueltas.slice().sort((a, b) => rango(a.prov) - rango(b.prov)).map(g => g.guia);
    const viajes = guias.map(g => g.numeroViaje).filter(Boolean), cuenta = {};
    viajes.forEach(v => { cuenta[v] = (cuenta[v] || 0) + 1; });
    const viaje = Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a])[0] || '';
    return [{ clave: tipo, guias, marca: T.marca || null, nombre: `Peso - ${T.nombre}${viaje ? ` - ${viaje}° VIAJE` : ''}` }];
  }

  function hojasParaPDF(pallets, soloGuias) {
    if (typeof soloGuias === 'string' && TIPOS_UNIDAD[soloGuias]) return hojaDeUnidad(pallets, soloGuias);
    const porGuia = {}, orden = [];
    const validos = pallets.filter(p => p.rot && (p.rot.correlativo || p.rot.lote));
    // Si a un pallet le falta la guía y ese proveedor tiene UNA sola guía en la descarga, va en esa guía
    const guiasProv = {};
    validos.forEach(p => { if (p.rot.guia) (guiasProv[p.prov] = guiasProv[p.prov] || new Set()).add(p.rot.guia); });
    validos.forEach(p => {
      const g = p.rot.guia || (guiasProv[p.prov] && guiasProv[p.prov].size === 1 ? [...guiasProv[p.prov]][0] : '');
      const k = (p.prov || '') + '|' + g;
      if (!(k in porGuia)) { porGuia[k] = []; porGuia[k].guiaGrupo = g; orden.push(k); }
      porGuia[k].push(p);
    });
    const guias = orden.map(k => ({ prov: k.split('|')[0], guia: guiaConHoja(porGuia[k], k.split('|')[0]) }));
    if (soloGuias === true) return guias;
    // Una hoja por proveedor y VIAJE (POB y Sur Export juntos, como en PalletFlow).
    // Nombre del archivo: "Peso - DB - 1° VIAJE" (con POB y Sur Export: "Peso - POB-SE - 1° VIAJE")
    const grupos = {}, ordenG = [];
    guias.forEach(g => {
      const pg = (g.prov === 'pob' || g.prov === 'srx') ? 'pobsrx' : g.prov, k = pg + '|' + (g.guia.numeroViaje || '');
      if (!(k in grupos)) { grupos[k] = []; ordenG.push(k); } grupos[k].push(g.guia);
    });
    return ordenG.map(k => {
      const [pg, viaje] = k.split('|');
      const provs = pg === 'pobsrx' ? [...new Set(guias.filter(g => grupos[k].includes(g.guia)).map(g => SIGLA[g.prov]))].sort((a, b) => (a === 'POB' ? -1 : 1)).join('-') : (SIGLA[pg] || 'PESO');
      return { clave: k, guias: grupos[k], nombre: `Peso - ${provs}${viaje ? ` - ${viaje}° VIAJE` : ''}` };
    });
  }
  const SIGLA = { ff: 'FF', va: 'VA', db: 'DB', pob: 'POB', srx: 'SE', af: 'AF' };

  /* .json para PalletFlow ("Importar pesos (APK)"): un registro por pallet */
  function jsonParaPalletFlow(pallets) {
    return {
      tipo: 'pesos-apk', version: 1, fecha: new Date().toISOString(),
      pallets: pallets.filter(p => p.rot).map(p => ({
        guia: p.rot.guia || '', correlativo: p.rot.correlativo || '', proveedor: NOMBRE_GUIA[p.prov] || '',
        lote: p.rot.lote || '', variedad: p.rot.variedad || '', clp: p.rot.clp || '', viaje: p.rot.viaje || '',
        jabas: p.rot.jabas != null ? p.rot.jabas : null, pallet: p.rot.n != null ? `${p.rot.n}/${p.rot.total || ''}` : '',
        pesoBruto: p.peso != null && p.peso !== '' ? Number(p.peso) : null, pesoPalet: p.tara != null && p.tara !== '' ? Number(p.tara) : null,
        hora: p.t ? new Date(p.t).toISOString() : '',
      })),
    };
  }

  const api = { guiaConHoja, hojasParaPDF, hojaDeUnidad, TIPOS_UNIDAD, jsonParaPalletFlow, celdas };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PFHojaGuias = api;
})(typeof self !== 'undefined' ? self : this);
