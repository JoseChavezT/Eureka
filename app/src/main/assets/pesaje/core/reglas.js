/* ============================================================
   PalletFlow Pesaje — REGLAS (copiadas tal cual de "palletflow 43.html")
   Fuente: LABEL_TABLE, VARIETY_ABBR, FF_VARIETY_CODES, PROVIDER_PREFIX_RULES,
   FF_EN_DB_COD, OBS_VARIEDAD_ABBR, ffCodigoFor, splitPobSrxLote, clpLastTwoDigits.
   Si PalletFlow cambia alguna tabla, se actualiza AQUÍ y nada más.
   ============================================================ */
(function (root) {
  'use strict';

  // Prefijo del correlativo → proveedor (PROVIDER_PREFIX_RULES, al revés).
  // Valle Azul usa "FF" igual que Family Farms; se distingue por "COD: PVA...".
  const PREFIJOS = {
    FF: { proveedor: 'FAMILY FARMS', clave: 'ff' },
    DB: { proveedor: 'DIAMOND BRIDGE', clave: 'db' },
    CN: { proveedor: 'POB', clave: 'pob' },
    SE: { proveedor: 'SUREXPORT', clave: 'srx' },
    AF: { proveedor: 'ALLPA FARMS', clave: 'af' },
  };

  // LABEL_TABLE (idéntica a PalletFlow)
  const LABEL_TABLE = [
    { prefix: 'FF', variedad: 'EUREKA SUNRISE', cod: 'EE', sap: 'MPAREU002M' },
    { prefix: 'FF', variedad: 'EUREKA SUNSET', cod: 'ES', sap: 'MPAREU003M' },
    { prefix: 'FF', variedad: 'EUREKA', cod: 'EU', sap: 'MPAREU001M' },
    { prefix: 'FF', variedad: 'EUREKA MAXX', cod: 'EM', sap: 'MPAREU005M' },
    { prefix: 'FF', variedad: 'EUREKA GOLD', cod: 'EG', sap: 'MPAREU004M' },
    { prefix: 'FF', variedad: 'FIRST BLUSH', cod: 'FB', sap: 'MPARFB001M' },
    { prefix: 'CN', variedad: 'SEKOYA POP', cod: 'SE', sap: 'MPARSE001M' },
    { prefix: 'DB', variedad: 'BILOXI', cod: 'BI', sap: 'MPARBI001M' },
    { prefix: 'DB', variedad: 'COSMICA', cod: 'CO', sap: 'MPARCO001M' },
    { prefix: 'DB', variedad: 'DIVINE', cod: 'DI', sap: 'MPARDI001M' },
    { prefix: 'DB', variedad: 'VENTURA HT-76', cod: 'VH', sap: 'MPARVH002M' },
    { prefix: 'DB', variedad: 'IMPERIAL', cod: 'IM', sap: 'MPARIM001M' },
    { prefix: 'DB', variedad: 'MILAGRO', cod: 'MI', sap: 'MPARMI001M' },
    { prefix: 'DB', variedad: 'VENTURA', cod: 'VE', sap: 'MPARVT002M' },
    { prefix: 'DB', variedad: 'SEKOYA POP', cod: 'SE', sap: 'MPARSE001M' },
    { prefix: 'SE', variedad: 'SEKOYA POP', cod: 'SE', sap: 'MPARSE001M' },
    { prefix: 'AF', variedad: 'MEGAEARLY', cod: 'ME', sap: 'MPARME001M' },
    { prefix: 'AF', variedad: 'MEGAGEM', cod: 'MM', sap: 'MPARMG001M' },
    { prefix: 'AF', variedad: 'MEGACRISP', cod: 'MP', sap: 'MPARMP001M' },
    { prefix: 'AF', variedad: 'MEGAONE', cod: 'MW', sap: 'MPARMW001M' },
    { prefix: 'VA', variedad: 'EUREKA SUNRISE', cod: 'EE', sap: 'MPAREU002M' },
    { prefix: 'VA', variedad: 'EUREKA SUNSET', cod: 'ES', sap: 'MPAREU003M' },
  ];

  // FF_VARIETY_CODES: código de 2 dígitos de la variedad para "COD: FF<lote><código>"
  const FF_VARIETY_CODES = { 'EUREKA': '03', 'FIRST BLUSH': '05', 'EUREKA SUNRISE': '06', 'EUREKA SUNSET': '08', 'EUREKA GOLD': '09', 'EUREKA MAXX': '10' };
  // FF_EN_DB_COD: variedades de Family Farms que llegan en guías de Diamond Bridge
  const FF_EN_DB_COD = { 'SUNRISE': 'PDB106', 'SUNSET': 'PDB108', 'GOLD': 'PDB109', 'MAXX': 'PDB110' };
  // OBS_VARIEDAD_ABBR: nombre corto en la celda Observación de la hoja
  const OBS_VARIEDAD_ABBR = { 'EUREKA SUNSET': 'SUNSET', 'EUREKA GOLD': 'GOLD', 'EUREKA SUNRISE': 'SUNRISE', 'EUREKA': 'EUREKA', 'FIRST BLUSH': 'F.BLUSH', 'EUREKA MAXX': 'MAXX' };

  /* ---------- Reglas configurables (NO están en PalletFlow: se pueden cambiar aquí) ---------- */
  const CONFIG = {
    // La guía SIEMPRE empieza con una de estas series (regla de José). Se pueden agregar más.
    guiaPrefijos: ['EG07', 'T013'],
    jabasMin: 1,          // un pallet "pucho" puede traer pocas jabas
    jabasMax: 260,        // tope razonable (la capacidad usual es 207-248)
    // Rango de peso bruto por proveedor (kg) para marcar pesos sospechosos. Ajustable.
    rangoPeso: { ff: [80, 900], db: [80, 900], pob: [80, 900], srx: [80, 900], af: [80, 900], va: [80, 900] },
    // kg por jaba (peso bruto / jabas) fuera de este rango → "revisar jabas" (p. ej. corregidas a mano)
    kgPorJaba: [2.3, 3.6],
    // Reglas que aún no se pueden comprobar sin rótulo de muestra de ese proveedor.
    // true = se exige; false = solo se avisa. Cerrar con fotos reales de José.
    exigirSap: { ff: true, db: true, pob: true, srx: true, af: true, va: true },
    exigirCod: { ff: true, db: true, pob: false, srx: false, af: false, va: false },
  };

  const norm = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '');

  function filasDePrefijo(prefix) { return LABEL_TABLE.filter(r => r.prefix === prefix); }

  // Busca en el texto leído la variedad más larga de ese proveedor (ignora espacios: "SEKOYAPOP")
  function variedadEnTexto(prefix, textoNorm) {
    const filas = filasDePrefijo(prefix === 'FF' ? 'FF' : prefix).concat(prefix === 'DB' ? filasDePrefijo('FF') : []);
    let mejor = null;
    for (const r of filas) {
      const v = norm(r.variedad);
      if (textoNorm.includes(v) && (!mejor || v.length > norm(mejor.variedad).length)) mejor = r;
    }
    return mejor;
  }

  function ffCodigo(lote, variedad) {
    const code = FF_VARIETY_CODES[String(variedad || '').toUpperCase().trim()];
    const n = parseInt(String(lote).replace(/\D/g, ''), 10);
    return code && !isNaN(n) ? String(n) + code : '';
  }
  function codFFenDB(variedad) {
    const words = String(variedad || '').toUpperCase().split(/\s+/);
    const k = Object.keys(FF_EN_DB_COD).find(w => words.includes(w));
    return k ? FF_EN_DB_COD[k] : '';
  }

  const api = { PREFIJOS, LABEL_TABLE, FF_VARIETY_CODES, FF_EN_DB_COD, OBS_VARIEDAD_ABBR, CONFIG, norm, filasDePrefijo, variedadEnTexto, ffCodigo, codFFenDB };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PFReglas = api;
})(typeof self !== 'undefined' ? self : this);
