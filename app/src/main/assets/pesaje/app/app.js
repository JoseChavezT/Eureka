/* ============================================================
   PalletFlow Pesaje — INTERFAZ
   Flujo: cámara (rótulo → balanza → fotos extra ignoradas) → ✓ → parihuela (teclado propio)
          → siguiente pallet … → FIN → revisión → hoja de peso (PDF) / fotos WhatsApp / .json
   Nunca se sale de la cámara durante un pallet. Se puede ir a la lista, corregir y volver.
   ============================================================ */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const P = window.PFPlat, R = window.PFReglas, RT = window.PFRotulo, S_ = window.PFSesion, B = window.PFBalanza;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtP = v => (v === '' || v == null || isNaN(Number(v))) ? '' : Number(v).toFixed(1);
  const hora = t => t ? new Date(t).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : '';
  const ICO = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    lista: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
    ajustes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
    atras: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    borrar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 5H9l-6 7 6 7h12z"/><path d="M17 9l-5 5M12 9l5 5"/></svg>',
    luz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
    papelera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    historial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
    galeria: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 16l5-5 4 4 3-3 6 6"/></svg>',
  };

  /* ---------------------------------------------------------------- ajustes */
  const AJ_DEF = {
    tema: 'amoled', acento: '#9be15d', escala: 1, boton: 1, radio: 16, anim: 'fluidas', fuente: 'sistema',
    vibrar: true, sonido: false, zoomBalanza: 5, zoomRotulo: 1, lecturasBalanza: 3, taraDefecto: '',
    whatsDirecto: true, ayudas: true, pantallaCompleta: false, capturaAuto: true,
    rangoPeso: { ff: [80, 900], va: [80, 900], db: [80, 900], pob: [80, 900], srx: [80, 900], af: [80, 900] },
    kgPorJaba: [2.3, 3.6], guiaPrefijos: ['EG07', 'T013'],
  };
  let AJ = Object.assign({}, AJ_DEF, P.leer('ajustes') || {});
  // Máster: el que se cargue en Ajustes; si no, el de PalletFlow (MASTER_DEFAULT) que viene dentro de la app
  const MASTER_PF = window.PFMasterDefault || [];
  let MASTER = (P.leer('master') || []).length ? P.leer('master') : MASTER_PF.slice();
  const masterPropio = () => (P.leer('master') || []).length > 0;

  function aplicarAjustes() {
    const r = document.documentElement, st = r.style;
    r.dataset.tema = AJ.tema; r.dataset.fuente = AJ.fuente;
    st.setProperty('--acento', AJ.acento);
    // texto sobre el acento: negro o blanco según qué tan claro es el color
    const c = AJ.acento.replace('#', ''), lum = (parseInt(c.substr(0, 2), 16) * 299 + parseInt(c.substr(2, 2), 16) * 587 + parseInt(c.substr(4, 2), 16) * 114) / 1000;
    st.setProperty('--acento-txt', lum > 140 ? '#000' : '#fff');
    st.setProperty('--escala', AJ.escala); st.setProperty('--boton', AJ.boton); st.setProperty('--radio', AJ.radio + 'px');
    st.setProperty('--dur', AJ.anim === 'sin' ? 0.001 : AJ.anim === 'rapidas' ? 0.55 : 1);
    document.body.classList.toggle('reduce-anim', AJ.anim === 'sin');
    try { window.Android && Android.pantallaCompleta && Android.pantallaCompleta(!!AJ.pantallaCompleta); } catch (e) {}
    R.CONFIG.rangoPeso = AJ.rangoPeso; R.CONFIG.kgPorJaba = AJ.kgPorJaba; R.CONFIG.guiaPrefijos = AJ.guiaPrefijos;
  }
  const guardarAjustes = () => { P.guardar('ajustes', AJ); aplicarAjustes(); };

  /* ---------------------------------------------------------------- sesión */
  /* UNIDAD = lo que trae un camión (se abre con "+" y se cierra en FIN → historial).
     tipo: ff · db · dbff (Diamond + Family, una sola hoja) · srxpob (POB + Sur Export, una sola hoja) */
  const UNIDADES = { ff: { txt: 'FF', largo: 'Family Farms', provs: ['ff', 'va'] }, db: { txt: 'DB', largo: 'Diamond Bridge', provs: ['db'] },
    dbff: { txt: 'DB/FF', largo: 'Diamond + Family', provs: ['db', 'ff', 'va'] }, srxpob: { txt: 'SRX/POB', largo: 'POB + Sur Export', provs: ['pob', 'srx'] } };
  const SES_NUEVA = tipo => ({ id: 's' + Date.now(), inicio: Date.now(), pallets: [], actual: { fotos: [] }, ultimaTara: '', contador: 0, unidad: tipo ? { tipo } : null });
  let SES = P.leer('sesion') || SES_NUEVA();
  let HIST = P.leer('historial') || [];
  { // la "descarga anterior" de versiones viejas pasa al historial
    const ant = P.leer('sesion_anterior');
    if (ant && ant.pallets && ant.pallets.length && !HIST.some(h => h.id === ant.id)) { HIST.unshift(Object.assign(ant, { fin: ant.fin || Date.now() })); P.guardar('historial', HIST); }
    if (ant) P.guardar('sesion_anterior', null);
  }
  let tGuardar = null;
  const guardarSesion = () => { clearTimeout(tGuardar); tGuardar = setTimeout(() => P.guardar('sesion', SES), 250); };

  function buscarFoto(id) {
    for (const f of SES.actual.fotos) if (f.id === id) return { f, p: SES.actual, enCurso: true };
    for (const p of SES.pallets) for (const f of p.fotos) if (f.id === id) return { f, p };
    return null;
  }

  /* Recalcula lo leído de un pallet a partir de sus fotos (y lo visto en vivo) */
  /* Si se tomó más de una foto del rótulo o de la balanza (por ejemplo, una salió borrosa), se usa
     la MÁS CLARA: primero la que mejor se leyó; si leen igual, la más nítida. Las otras quedan
     guardadas como "repetida" y no se usan (ni en la hoja ni en las fotos de WhatsApp). */
  function puntajeRotulo(f) {
    const d = f.vivo || f.rot; if (!d) return -1e9 + (f.nitidez || 0);
    const v = RT.validar(d, MASTER), campos = ['correlativo', 'guia', 'lote', 'variedad', 'jabas', 'clp', 'n', 'total', 'cod', 'sap', 'viaje', 'fecha'].filter(k => d[k] != null && d[k] !== '').length;
    return (v.ok ? 1e6 : 0) - v.errores.length * 1e4 + campos * 1e3 + Math.min(999, (f.nitidez || 0) / 10);
  }
  function puntajeBalanza(f) {
    if (f.vivoPeso != null) return 3e6 + (f.nitidez || 0);                     // peso estable en vivo (3 lecturas iguales)
    if (f.bal && f.bal.ok) return 2e6 + (f.nitidez || 0);
    return f.nitidez || 0;
  }
  function recalcular(p) {
    const rots = p.fotos.filter(f => f.tipo === 'rotulo').sort((a, b) => puntajeRotulo(b) - puntajeRotulo(a));
    const bals = p.fotos.filter(f => f.tipo === 'balanza').sort((a, b) => puntajeBalanza(b) - puntajeBalanza(a));
    p.fotos.forEach(f => { f.repetida = (f.tipo === 'rotulo' && rots.length > 1 && f !== rots[0]) || (f.tipo === 'balanza' && bals.length > 1 && f !== bals[0]); });
    // lecturas en orden de calidad: la foto más clara manda; las otras solo completan lo que falte
    const lect = [];
    rots.forEach(f => { if (f.vivo) lect.push(f.vivo); if (f.rot) lect.push(f.rot); });
    lect.forEach(d => RT.segunCodigo(d, MASTER));          // el COD (FF103) fija lote, variedad y CLP
    if (lect.length) { const c = S_.combinar(lect, MASTER); p.rotLeido = c.d; } else p.rotLeido = null;
    // seguridad de la lectura rápida: si la lectura en vivo y la de la foto no coinciden, se marca
    p.difiere = []; p.difiereV = {};
    ['correlativo', 'lote', 'jabas', 'n', 'total'].forEach(k => {
      const vals = [...new Set(lect.filter(d => !d.jabasTachadas || k !== 'jabas').map(d => d[k]).filter(v => v != null && v !== '').map(String))];
      if (vals.length > 1) { p.difiere.push(`${k === 'n' ? 'n° de pallet' : k}: ¿${vals.join(' o ')}?`); p.difiereV[k] = vals; }
    });
    const fb = bals.find(f => f.vivoPeso != null || (f.bal && f.bal.ok));
    p.pesoLeido = fb ? (fb.vivoPeso != null ? fb.vivoPeso : fb.bal.peso) : null;
    p.leyendo = p.fotos.some(f => f.estado === 'leyendo');
  }
  const efectivo = p => {
    const c = p.corr || {};
    const rot = Object.assign({}, p.rotLeido || {}, c.rot || {});
    if (c.rot && c.rot.jabas != null) delete rot.jabasTachadas;
    if (c.rot) rot._fijos = Object.keys(c.rot);                        // corregido a mano: manda     // ya se escribió la cantidad corregida
    return { id: p.id, n: p.n, t: p.t, fotos: p.fotos, rot, peso: c.peso != null ? c.peso : p.pesoLeido, tara: p.tara, leyendo: p.leyendo, origen: p,
      difiere: (p.difiere || []).filter(t => !(c.rot && Object.keys(c.rot).some(k => t.startsWith(k === 'n' ? 'n° de pallet' : k)))), difiereV: p.difiereV || {}, fijos: Object.keys(c.rot || {}) };
  };
  /* Vista de todos los pallets: datos completados entre rótulos del mismo lote + problemas */
  function vista(s) {
    s = s || SES;
    const lista = s.pallets.map(efectivo);
    /* Dos lecturas distintas de un dato del LOTE (ej. lote "LT-1" y "LI"): si otro rótulo del mismo correlativo
       lo leyó sin dudas y coincide con una de ellas, ese es el bueno y ya no se avisa (en los dos sentidos). */
    lista.forEach(p => {
      ['lote', 'total'].forEach(k => {
        const vals = p.difiereV && p.difiereV[k]; if (!vals || !p.rot.correlativo) return;
        const otros = lista.filter(o => o !== p && o.rot.correlativo === p.rot.correlativo && !(o.difiereV && o.difiereV[k]) && o.rot[k] != null && o.rot[k] !== '');
        const conf = [...new Set(otros.map(o => String(o.rot[k])))];
        if (conf.length === 1 && vals.includes(conf[0])) {
          p.rot[k] = otros[0].rot[k];
          p.difiere = p.difiere.filter(t => !t.startsWith(k));
        }
      });
    });
    const r = S_.revisar(lista, MASTER);
    r.pallets.slice().sort((a, b) => a.n - b.n).forEach((p, k) => { p.pos = k + 1; });   // número en orden de pesaje
    const U = s.unidad && UNIDADES[s.unidad.tipo];
    r.pallets.forEach(p => {
      if (p.tara === '' || p.tara == null) p.problemas.push('Falta parihuela');
      if (U && p.prov && !U.provs.includes(p.prov)) p.problemas.push(`No es ${U.txt}`);    // pallet de otro proveedor en esta unidad
      (p.difiere || []).forEach(t => p.problemas.push(t));
      if (p.leyendo) p.problemas.unshift('Leyendo fotos…');
    });
    return r;
  }

  /* ---------------------------------------------------------------- utilidades de interfaz */
  function toast(t, ms) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), ms || 2200); }
  window.PFAviso = m => toast(m, 4000);
  const vibrar = ms => { if (AJ.vibrar) P.vibrar(ms); };
  const sonar = t => { if (AJ.sonido) P.sonido(t); };

  function confirmar(texto, ok = 'Aceptar', peligro) {
    return new Promise(res => {
      const d = $('#dialogo'); d.innerHTML = `<p>${esc(texto)}</p><div class="fila"><button class="pildora" data-r="0">Cancelar</button><button class="pildora ${peligro ? '' : 'acento'}" style="${peligro ? 'color:var(--peligro)' : ''}" data-r="1">${esc(ok)}</button></div>`;
      $('#veloD').classList.add('on'); d.classList.add('on');
      d.onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; d.classList.remove('on'); $('#veloD').classList.remove('on'); res(b.dataset.r === '1'); };
    });
  }

  // Hojas (paneles que suben desde abajo) y pantallas (que entran desde la derecha)
  const pilaHojas = [];
  function abrirHoja(html, alCerrar) {
    const h = document.createElement('div'); h.className = 'hoja'; h.innerHTML = '<div class="asa"></div>' + html;
    document.body.appendChild(h); $('#veloH').classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => h.classList.add('on')));
    pilaHojas.push({ h, alCerrar }); return h;
  }
  function cerrarHoja() {
    const x = pilaHojas.pop(); if (!x) return false;
    x.h.classList.remove('on'); setTimeout(() => x.h.remove(), 400);
    if (!pilaHojas.length) $('#veloH').classList.remove('on');
    if (x.alCerrar) x.alCerrar(); return true;
  }
  $('#veloH').onclick = () => cerrarHoja();

  const pilaPant = [];
  function abrirPantalla(id, render) {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('section'); el.id = id; el.className = 'pantalla fuera'; document.body.appendChild(el); }
    el._render = render; render(el);
    const prev = pilaPant[pilaPant.length - 1]; if (prev) prev.classList.add('atras');
    pilaPant.push(el); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('fuera')));
    camaraVisible(false);
  }
  function cerrarPantalla() {
    const el = pilaPant.pop(); if (!el) return false;
    el.classList.add('fuera');
    const prev = pilaPant[pilaPant.length - 1];
    if (prev) { prev.classList.remove('atras'); prev._render && prev._render(prev); } else camaraVisible(true);
    return true;
  }
  const refrescarPantallas = () => pilaPant.forEach(el => el._render && el._render(el));

  /* Ver foto: la foto COMPLETA; se acerca con dos dedos (o doble toque) y se mueve con un dedo. ✕ para cerrar. */
  function visorFoto(src) {
    const v = $('#visorFoto');
    v.innerHTML = `<img src="${esc(src)}" alt="Foto" draggable="false"><button class="icono cerrarVisor" aria-label="Cerrar">✕</button><div class="pistaVisor">Dos dedos o doble toque para acercar</div>`;
    v.classList.add('on');
    const img = v.querySelector('img');
    let s = 1, tx = 0, ty = 0;
    const pts = new Map(); let ini = null, ultToque = 0;
    const aplicar = () => { s = Math.max(1, Math.min(8, s)); if (s === 1) { tx = 0; ty = 0; } img.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`; };
    aplicar();
    const cerrar = () => { v.classList.remove('on'); v.onpointerdown = v.onpointermove = v.onpointerup = v.onpointercancel = null; };
    v.querySelector('.cerrarVisor').onclick = e => { e.stopPropagation(); cerrar(); };
    v.onpointerdown = e => {
      if (e.target.closest('.cerrarVisor')) return;
      v.setPointerCapture && v.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      const ahora = Date.now();
      if (pts.size === 1 && ahora - ultToque < 300) {          // doble toque: acercar ×2.5 ahí / volver
        if (s > 1) { s = 1; } else { const r = v.getBoundingClientRect(), cx = e.clientX - r.width / 2, cy = e.clientY - r.height / 2; s = 2.5; tx = -cx * 1.5; ty = -cy * 1.5; }
        aplicar(); ultToque = 0; return;
      }
      ultToque = ahora;
      const p = [...pts.values()];
      ini = { s, tx, ty, d: p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0, c: p.length > 1 ? [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2] : p[0] };
    };
    v.onpointermove = e => {
      if (!pts.has(e.pointerId) || !ini) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      const p = [...pts.values()];
      if (p.length > 1 && ini.d) {
        const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]), c = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
        s = ini.s * d / ini.d; tx = ini.tx + c[0] - ini.c[0]; ty = ini.ty + c[1] - ini.c[1];
      } else if (p.length === 1 && s > 1) { tx = ini.tx + p[0][0] - ini.c[0]; ty = ini.ty + p[0][1] - ini.c[1]; }
      aplicar();
    };
    v.onpointerup = v.onpointercancel = e => {
      pts.delete(e.pointerId);
      const p = [...pts.values()];
      ini = p.length ? { s, tx, ty, d: 0, c: p[0] } : null;
    };
  }

  // Atrás (botón del teléfono): cierra lo que esté abierto; en la cámara no hace nada
  window.PF = {
    atras() {
      if ($('#visorFoto').classList.contains('on')) { $('#visorFoto').classList.remove('on'); return true; }
      if ($('#dialogo').classList.contains('on')) { $('#dialogo').classList.remove('on'); $('#veloD').classList.remove('on'); return true; }
      if (cerrarHoja()) return true;
      if (selec) { selec = null; refrescarPantallas(); return true; }
      if (cerrarPantalla()) return true;
      return false;
    },
  };

  /* ---------------------------------------------------------------- CÁMARA */
  let camOn = true;
  function camaraVisible(si) {
    camOn = si; P.verCamara(si); document.body.classList.toggle('sin-camara', !si);
    $('#camara').classList.toggle('oculto', !si);
    if (si) { P.modo(modoDelPaso()); pintarCamara(); }
  }
  // Paso actual del pallet en curso: 0 rótulo, 1 balanza, 2 parihuela
  function paso() {
    const f = SES.actual.fotos;
    if (!f.length) return 0;
    const tieneBal = f.some(x => x.tipo === 'balanza');
    return tieneBal ? 2 : 1;
  }
  // rótulo: solo texto · balanza: 7 segmentos en cada cuadro y texto 1 de cada 3 (más rápido)
  const modoDelPaso = () => (destino ? 'auto' : paso() === 0 ? 'rotulo' : 'balanza+');
  let destino = null; // id de un pallet ya guardado al que se le agrega una foto

  function pintarCamara() {
    const ps = paso(), f = SES.actual.fotos;
    $('#numPallet').textContent = destino ? 'Agregar foto' : 'Pallet ' + (SES.contador + 1);
    const U = SES.unidad && UNIDADES[SES.unidad.tipo];
    $('#subPallet').textContent = destino ? 'Pallet ' + (SES.pallets.find(p => p.id === destino) || {}).n : `${U ? U.txt : 'Unidad'} · ${SES.pallets.length} pesado${SES.pallets.length === 1 ? '' : 's'}`;
    ['#paso0', '#paso1', '#paso2'].forEach((s, i) => { const e = $(s); e.classList.toggle('hecho', i < ps); e.classList.toggle('actual', i === ps); });
    $('#cuentaLista').textContent = SES.pallets.length;
    $('#tira').innerHTML = f.map(x => `<button class="f ${x.repetida ? 'rep' : ''} ${armado === x.id ? 'borrar' : ''}" data-tf="${esc(x.id)}" aria-label="Foto ${x.tipo}. Toca dos veces para borrar">${x.mini ? `<img src="${esc(x.mini)}" alt="">` : ''}<b>${x.estado === 'leyendo' ? '⏳' : x.repetida ? 'Repetida' : x.tipo === 'rotulo' ? 'Rótulo' : x.tipo === 'balanza' ? 'Balanza' : x.tipo === 'otra' ? 'Otra' : '…'}</b><i class="x">✕</i></button>`).join('');
    const ult = f[f.length - 1];
    $('#miniCam').innerHTML = ult && ult.mini ? `<img src="${esc(ult.mini)}" alt="Última foto"><span class="n">${f.length}</span>` : (f.length ? `<span class="n">${f.length}</span>` : '');
    $('#listo').classList.toggle('activo', f.length > 0 && !destino);
    ayuda();
  }
  function ayuda(t) {
    const ps = paso();
    $('#ayuda').textContent = t || (!AJ.ayudas ? '' : destino ? 'Toma la foto que falta' : ps === 0 ? 'Apunta al rótulo' : ps === 1 ? 'Apunta a la balanza' : 'Toca ✓ para la parihuela');
  }

  // Zoom: nunca más de lo que permite el teléfono (en el S24 Ultra, ≥3× usa el teleobjetivo)
  let zoomInfo = {};
  const zoomA = z => P.zoom(zoomInfo.max ? Math.max(zoomInfo.min || 1, Math.min(z, zoomInfo.max)) : z);

  /* --- borrar una foto tomada por error: 1.er toque la marca en rojo con ✕, 2.º toque la borra --- */
  let armado = null, tArmado = null;
  $('#tira').onclick = e => {
    const b = e.target.closest('[data-tf]'); if (!b) return;
    const id = b.dataset.tf, a = SES.actual;
    if (armado !== id) { armado = id; vibrar(12); clearTimeout(tArmado); tArmado = setTimeout(() => { armado = null; pintarCamara(); }, 3000); pintarCamara(); return; }
    armado = null; clearTimeout(tArmado);
    a.fotos = a.fotos.filter(f => f.id !== id); P.borrarFoto(id); vibrar(25);
    if (!a.fotos.length) { zoomA(AJ.zoomRotulo); P.modo('rotulo'); }   // sin fotos: vuelve a buscar el rótulo
    recalcular(a); guardarSesion(); pintarCamara(); toast('Foto borrada');
  };

  /* --- lectura en vivo (realidad aumentada) --- */
  const vivo = { rotClave: '', rotListo: null, rotT: 0, est: B.crearEstabilizador(AJ.lecturasBalanza), bal: null, balT: 0 };
  let ultimoCuadro = null;
  function aPantalla(o, x, y) {   // coordenadas de la imagen VERTICAL (como se ve) → pantalla (vista que "cubre")
    const W = o.wp || o.w, H = o.hp || o.h, vw = innerWidth, vh = innerHeight, s = Math.max(vw / W, vh / H);
    return [x * s + (vw - W * s) / 2, y * s + (vh - H * s) / 2, s];
  }
  /* ---------- Realidad aumentada: esquinas que siguen la FORMA del rótulo / display ----------
     ML Kit entrega las 4 esquinas reales de cada línea ("cu" en la imagen enderezada, "cp" en la vertical).
     Con la fila de arriba (fecha + guía) y la de abajo (V1 + n/total) se arma el cuadrilátero del rótulo,
     que sigue su inclinación y perspectiva. La balanza trae "cuadP" (display girado). Sin esos datos,
     se usa la caja simple. Las esquinas se mueven suave (interpolación por cuadro). */
  function itemsZona(items) {
    const c = RT.buscarCorrelativo(items);
    if (!(c && c.item.h)) return items;
    const k = c.item, cx = k.x + k.w / 2, cy = k.y + k.h / 2;
    return items.filter(i => i.h >= k.h * 0.33 && Math.abs(i.x + i.w / 2 - cx) <= k.w * 1.5 && i.y + i.h / 2 >= cy - k.h * 4.5 && i.y + i.h / 2 <= cy + k.h * 9);
  }
  function zonaRotulo(items, vertical) {
    const z = itemsZona(items); if (!z.length) return null;
    const bx = vertical ? z.map(i => i.p || i) : z;
    const x0 = Math.min(...bx.map(i => i.x)), y0 = Math.min(...bx.map(i => i.y)), x1 = Math.max(...bx.map(i => i.x + i.w)), y1 = Math.max(...bx.map(i => i.y + i.h));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  const cajaACuad = c => c && [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]];
  /* Esquinas del rótulo con PERSPECTIVA real.
     Cada línea del rótulo de PalletFlow tiene un lugar fijo en la plantilla (mm, de drawRotuloContent):
     fecha a la izquierda arriba, guía a la derecha, correlativo al centro, jabas, lote, variedad, COD, CLP…
     Con las líneas que se lean (4 o más) se calcula la deformación de la foto (homografía) y se ubican
     las 4 esquinas del contenido impreso aunque esté inclinado, en perspectiva o de lado.
     Si se leen pocas líneas, se usa solo el correlativo (escala + giro). */
  const PLANT = { izq: 'izq', der: 'der', cen: 'cen' };
  function esquinasDe(i, campo) {
    if (i[campo]) return i[campo];
    const b = campo === 'cp' ? (i.p || i) : i;
    return [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
  }
  function puntosPlantilla(items, campo) {
    campo = campo || 'cp';
    items = items.map(i => Object.assign({}, i, { cp: esquinasDe(i, campo), _orig: i }));
    const ps = [], c0 = RT.buscarCorrelativo(items.map(i => i._orig)), c = c0 && { item: items.find(i => i._orig === c0.item) };
    const izq = i => [(i.cp[0][0] + i.cp[3][0]) / 2, (i.cp[0][1] + i.cp[3][1]) / 2];
    const der = i => [(i.cp[1][0] + i.cp[2][0]) / 2, (i.cp[1][1] + i.cp[2][1]) / 2];
    const cen = i => [(i.cp[0][0] + i.cp[1][0] + i.cp[2][0] + i.cp[3][0]) / 4, (i.cp[0][1] + i.cp[1][1] + i.cp[2][1] + i.cp[3][1]) / 4];
    for (const i of items) {
      const t = i.text.toUpperCase().replace(/\s+/g, '');
      if (c && i === c.item) ps.push([cen(i), [105, 48.6]]);
      else if (/^\d{2}\/\d{2}\/\d{4}$/.test(t)) ps.push([izq(i), [9, 13.1]]);
      else if (/^(EG07|T013|EGO7|TO13)-?\d{3,6}$/.test(t)) ps.push([der(i), [198, 13.1]]);
      else if (/^\d{1,3}JABAS$/.test(t)) ps.push([izq(i), [14, 71.4]]);
      else if (/^(LT-?\d{1,3}|MD\d)$/.test(t)) ps.push([der(i), [180.5, 72.8]]);
      else if (/^COD[:.]/.test(t) && !/MATERIAL/.test(t)) { ps.push([izq(i), [14, 115.2]]); if (/CLP/.test(t)) ps.push([der(i), [192.3, 115.2]]); }
      else if (/^CLP/.test(t)) ps.push([der(i), [192.3, 115.2]]);
      else if (/MATERIAL/.test(t)) ps.push([izq(i), [28, 133.4]]);
      else if (/^V\d$/.test(t)) ps.push([cen(i), [9, 136.9]]);
      else if (/^\d{1,2}\/\d{1,2}$/.test(t)) ps.push([cen(i), [191, 137.7]]);
      else if (R.LABEL_TABLE.some(r => R.norm(r.variedad) === R.norm(t))) ps.push([cen(i), [105, 93.7]]);
    }
    return ps;
  }
  // Homografía (DLT con normalización) de la plantilla (mm) a la imagen
  function homografia(ps) {
    if (ps.length < 4) return null;
    const norm = pts => { const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      const d = pts.reduce((a, p) => a + Math.hypot(p[0] - mx, p[1] - my), 0) / pts.length || 1, k = Math.SQRT2 / d;
      return { T: [k, 0, -k * mx, 0, k, -k * my, 0, 0, 1], f: p => [(p[0] - mx) * k, (p[1] - my) * k] }; };
    const A = norm(ps.map(p => p[1])), Bn = norm(ps.map(p => p[0]));
    const M = [], v = [];
    ps.forEach(([img, tpl]) => {
      const [x, y] = A.f(tpl), [u, w] = Bn.f(img);
      M.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); v.push(u);
      M.push([0, 0, 0, x, y, 1, -w * x, -w * y]); v.push(w);
    });
    // mínimos cuadrados: (MᵀM) h = Mᵀv
    const N = Array.from({ length: 8 }, (_, r) => Array.from({ length: 9 }, (_, c2) => c2 < 8 ? M.reduce((a, row) => a + row[r] * row[c2], 0) : M.reduce((a, row, k) => a + row[r] * v[k], 0)));
    for (let c2 = 0; c2 < 8; c2++) {
      let piv = c2; for (let r = c2 + 1; r < 8; r++) if (Math.abs(N[r][c2]) > Math.abs(N[piv][c2])) piv = r;
      if (Math.abs(N[piv][c2]) < 1e-9) return null;
      [N[c2], N[piv]] = [N[piv], N[c2]];
      for (let r = 0; r < 8; r++) if (r !== c2) { const f = N[r][c2] / N[c2][c2]; for (let k = c2; k < 9; k++) N[r][k] -= f * N[c2][k]; }
    }
    const h = N.map((row, r) => row[8] / row[r]).concat(1);
    const Hn = [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
    const Ti = Bn.T, kB = Ti[0];
    return p => {
      const t = A.f(p), X = Hn[0][0] * t[0] + Hn[0][1] * t[1] + Hn[0][2], Y = Hn[1][0] * t[0] + Hn[1][1] * t[1] + Hn[1][2], Z = Hn[2][0] * t[0] + Hn[2][1] * t[1] + Hn[2][2];
      return [X / Z / kB - Ti[2] / kB, Y / Z / kB - Ti[5] / kB];
    };
  }
  const BLOQUE = [[3, 5], [205, 5], [205, 146], [3, 146]];   // contenido impreso del rótulo (mm)
  const CORR_ANCHO = 102.5, CORR_CX = 105, CORR_CY = 48.6;
  // campo: 'cp' = esquinas en la imagen vertical (para dibujar en pantalla) · 'cu' = en la imagen enderezada (para recortar fotos)
  function cuadRotulo(items, campo) {
    campo = campo || 'cp';
    const c = RT.buscarCorrelativo(items); if (!c) return cajaACuad(zonaRotulo(items, campo === 'cp'));
    const k = c.item, q = esquinasDe(k, campo), [p0, p1, p2, p3] = q;
    const lu = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
    // 1) con varias líneas: perspectiva real
    const ps = puntosPlantilla(items, campo);
    const H = ps.length >= 5 ? homografia(ps) : null;
    if (H) {
      const err = ps.reduce((a, [img, tpl]) => { const m = H(tpl); return a + Math.hypot(m[0] - img[0], m[1] - img[1]); }, 0) / ps.length;
      const cuad = BLOQUE.map(H);
      const conv = cuad.every((p, n) => { const a = cuad[n], b = cuad[(n + 1) % 4], d = cuad[(n + 2) % 4]; return ((b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0])) > 0; });
      if (err < lu * 0.06 && conv && cuad.every(p => isFinite(p[0]) && isFinite(p[1]))) return cuad;
    }
    // 2) solo el correlativo: escala y giro
    const s = lu / CORR_ANCHO, eu = [(p1[0] - p0[0]) / lu, (p1[1] - p0[1]) / lu], ev = [-eu[1], eu[0]];
    const cx = (p0[0] + p1[0] + p2[0] + p3[0]) / 4, cy = (p0[1] + p1[1] + p2[1] + p3[1]) / 4;
    return BLOQUE.map(([mx, my]) => { const dx = (mx - CORR_CX) * s, dy = (my - CORR_CY) * s; return [cx + eu[0] * dx + ev[0] * dy, cy + eu[1] * dx + ev[1] * dy]; });
  }

  const PUNTOS_CARGA = '<span class="cargando" aria-label="Leyendo"><i></i><i></i><i></i></span>';
  const AR = {
    arRot: { cur: null, tgt: null, vis: false },
    arBal: { cur: null, tgt: null, vis: false },
  };
  // q: 4 puntos [x,y] en la imagen vertical. Se pasan a pantalla y se agrandan un poco (margen).
  function ponerAR(id, o, q, html, listo, pad) {
    const st = AR[id], g = document.getElementById(id), chip = document.getElementById(id === 'arRot' ? 'etqRot' : 'etqBal');
    if (!q) { st.vis = false; g.classList.remove('visible'); chip.classList.remove('visible'); return; }
    pad = pad || 12;
    let sp = q.map(([x, y]) => aPantalla(o, x, y).slice(0, 2));
    const cx = sp.reduce((a, p) => a + p[0], 0) / 4, cy = sp.reduce((a, p) => a + p[1], 0) / 4;
    sp = sp.map(([x, y]) => { const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1; return [x + dx / d * pad * 1.4, y + dy / d * pad * 1.4]; });
    st.tgt = sp; if (!st.vis || !st.cur) st.cur = sp.map(p => p.slice());
    st.vis = true; st.listo = listo;
    g.classList.add('visible'); g.classList.toggle('parcial', !listo);
    chip.innerHTML = html; chip.classList.add('visible');
    animarAR();
  }
  function ocultarAR(id) { AR[id].vis = false; document.getElementById(id).classList.remove('visible'); document.getElementById(id === 'arRot' ? 'etqRot' : 'etqBal').classList.remove('visible'); }
  let animando = false;
  function animarAR() {
    if (animando) return; animando = true;
    const paso = () => {
      let sigue = false;
      for (const id of ['arRot', 'arBal']) {
        const st = AR[id]; if (!st.vis || !st.cur) continue;
        st.cur = st.cur.map((p, k) => { const t = st.tgt[k], nx = p[0] + (t[0] - p[0]) * 0.35, ny = p[1] + (t[1] - p[1]) * 0.35; if (Math.abs(t[0] - nx) + Math.abs(t[1] - ny) > 0.5) sigue = true; return [nx, ny]; });
        dibujarEsquinas(id, st.cur);
        ubicarChip(id === 'arRot' ? 'etqRot' : 'etqBal', st.cur);
      }
      if (sigue) requestAnimationFrame(paso); else animando = false;
    };
    requestAnimationFrame(paso);
  }
  function dibujarEsquinas(id, q) {
    let d = '';
    for (let k = 0; k < 4; k++) {
      const p = q[k], a = q[(k + 3) % 4], b = q[(k + 1) % 4];
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1, lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
      const L = Math.min(40, Math.max(14, Math.min(la, lb) * 0.22));
      d += `M${p[0] + (a[0] - p[0]) / la * L},${p[1] + (a[1] - p[1]) / la * L}L${p[0]},${p[1]}L${p[0] + (b[0] - p[0]) / lb * L},${p[1] + (b[1] - p[1]) / lb * L}`;
    }
    document.querySelector('#' + id + ' path').setAttribute('d', d);
  }
  /* El texto flotante se pone del lado que es "arriba" para la persona (según cómo tiene el teléfono)
     y girado para que se lea derecho. */
  function ubicarChip(idChip, q) {
    const c = document.getElementById(idChip), r = ((uiRot % 360) + 360) % 360;
    const xs = q.map(p => p[0]), ys = q.map(p => p[1]), L = Math.min(...xs), R = Math.max(...xs), T = Math.min(...ys), B = Math.max(...ys);
    const W = c.offsetWidth, H = c.offsetHeight, vw = innerWidth, vh = innerHeight, m = 10, arribaLim = 150;
    let x, y;
    if (r === 90) { x = R + H / 2 + m; if (x + H / 2 > vw) x = L - H / 2 - m; if (x - H / 2 < 0) x = R - H / 2 - m; y = (T + B) / 2; }
    else if (r === 270) { x = L - H / 2 - m; if (x - H / 2 < 0) x = R + H / 2 + m; if (x + H / 2 > vw) x = L + H / 2 + m; y = (T + B) / 2; }
    else if (r === 180) { y = B + H / 2 + m; if (y + H / 2 > vh - 200) y = T - H / 2 - m; x = (L + R) / 2; }
    else { y = T - H / 2 - m; if (y - H / 2 < arribaLim) y = B + H / 2 + m; x = (L + R) / 2; }
    const ew = r % 180 ? H : W, eh = r % 180 ? W : H;   // tamaño en pantalla ya girado
    x = Math.max(ew / 2 + 8, Math.min(vw - ew / 2 - 8, x)); y = Math.max(eh / 2 + 8, Math.min(vh - eh / 2 - 8, y));
    c.style.left = x + 'px'; c.style.top = y + 'px';
  }

  /* ---------- La interfaz gira con el teléfono (como la cámara de fotos): íconos, botones y textos ---------- */
  let uiRot = 0;
  function girarInterfaz(g) {
    const objetivo = (360 - (g || 0)) % 360;                  // lo que hay que girar para que se lea derecho
    let d = ((objetivo - uiRot) % 360 + 540) % 360 - 180;     // el camino más corto (nunca da la vuelta larga)
    if (!d) return;
    uiRot += d;
    document.documentElement.style.setProperty('--rot', uiRot + 'deg');
    document.body.classList.toggle('echado', ((uiRot % 180) + 180) % 180 !== 0);
    ['arRot', 'arBal'].forEach(id => { if (AR[id].vis && AR[id].cur) ubicarChip(id === 'arRot' ? 'etqRot' : 'etqBal', AR[id].cur); });
  }
  P.on('giro', o => girarInterfaz(o.g));

  P.on('vivo', o => {
    if (!camOn) return;
    ultimoCuadro = o;
    const dg = $('#diag');
    if (AJ.diag) {
      dg.classList.remove('oculto');
      // la línea de validación solo si se leyó ALGO del rótulo (si no, no se repite "falta…" de todo)
      const d0 = o.texto && o.texto.length ? RT.leerRotulo(o.texto) : null;
      const algo = d0 && ['correlativo', 'lote', 'jabas', 'guia', 'clp', 'cod', 'n', 'variedad', 'fecha'].some(k => d0[k] != null && d0[k] !== '');
      const v = algo ? RT.validar(d0, MASTER) : null;
      const lineas = [];
      if (o.ms != null) lineas.push(`⏱ ${o.ms} ms/cuadro`);
      if (o.texto && o.texto.length) lineas.push(o.texto.map(i => i.text).join('\n'));
      if (v) lineas.push('— ' + (v.ok ? 'OK ' : '') + v.errores.concat(v.pendientes.map(x => 'pend: ' + x)).join(' · '));
      if (o.balanza && o.balanza.caja) lineas.push('— balanza: ' + (o.balanza.texto || '') + ' ' + (o.balanza.ok ? 'OK' : (o.balanza.motivo || '')));   // solo si se ve el display
      if (lineas.length === 1) lineas.push('(no se ve texto)');
      dg.textContent = lineas.join('\n');
    } else dg.classList.add('oculto');
    const ahora = Date.now();
    // Rótulo: se acepta cuando 2 lecturas seguidas dan el mismo resultado validado
    if (o.texto) {
      const d = RT.leerRotulo(o.texto), v = RT.validar(d, MASTER), caja = (d.correlativo || d.lote) ? cuadRotulo(o.texto) : null;
      if (d.correlativo) { vivo.vistoCorr = d.correlativo; vivo.vistoT = ahora; }
      // completo y validado → listo al instante; si falta algún dato, se piden 2 lecturas iguales seguidas
      if (v.ok && (v.completo || v.clave === vivo.rotClave)) { vivo.rotListo = { d, v }; vivo.rotT = ahora; }
      else if (!v.ok) { if (ahora - vivo.rotT > 900) vivo.rotListo = null; }
      vivo.rotClave = v.ok ? v.clave : '';
      const L = vivo.rotListo;
      // el rótulo que ya se fotografió en este pallet no se vuelve a mostrar (ahora toca la balanza)
      const yaTomado = SES.actual.fotos.some(f => f.tipo === 'rotulo' || f.tipoSupuesto === 'rotulo') && (() => {
        const r0 = SES.actual.rotLeido || (SES.actual.fotos.find(f => f.vivo) || {}).vivo || {};
        // solo si ese rótulo ya quedó bien leído; si salió a medias (foto borrosa), se sigue mostrando para repetirla
        if (!r0.correlativo || !RT.validar(r0, MASTER).ok) return false;
        return !d.correlativo || (d.correlativo === r0.correlativo && (d.n == null || d.n === r0.n));
      })();
      if (caja && !yaTomado) {
        const r = L ? L.d : d;
        const txt = L ? `<em>${esc(r.correlativo || '')}</em>${esc([r.lote, r.variedad].filter(Boolean).join(' '))} · ${r.jabasTachadas ? '<em>✎ jabas</em>' : esc(r.jabas != null ? r.jabas + ' jb' : '?')} · ${esc(r.n != null ? r.n + '/' + (r.total || '?') : '')}`
          : PUNTOS_CARGA;   // mientras lee: 3 puntitos que se encienden (sin textos de error)
        ponerAR('arRot', o, caja, txt, !!L, 4);
      } else if (yaTomado || ahora - vivo.rotT > 700) ocultarAR('arRot');
    }
    if (o.giroDisp != null) girarInterfaz(o.giroDisp);
    if (!o.balanza && ahora - vivo.balT > 700) { ocultarAR('arBal'); vivo.bal = null; }
    if (!o.texto && ahora - vivo.rotT > 700) ocultarAR('arRot');
    // Balanza: 3 lecturas iguales seguidas = peso estable
    if (o.balanza) {
      const b = o.balanza, r = vivo.est.agregar(b);
      if (b.caja) {
        const cuad = b.cuadP || cajaACuad(b.cajaP || b.caja);   // dónde dibujarla (imagen vertical)
        const n = AJ.lecturasBalanza, dots = '<span class="puntos">' + Array.from({ length: n }, (_, i) => `<i class="${i < r.cuenta ? 'on' : ''}"></i>`).join('') + '</span>';
        // Balanza: los 3 puntitos se encienden con cada lectura igual; al encenderse todos aparece el peso
        ponerAR('arBal', o, cuad, r.estable ? `<span class="peso num">${esc(b.texto)}</span><small>kg</small>${dots}` : (r.cuenta ? dots : PUNTOS_CARGA), r.estable, 10);
        if (r.estable) { if (!vivo.bal || vivo.bal.peso !== r.peso) { vibrar(15); } vivo.bal = { peso: r.peso, caja: b.caja }; vivo.balT = ahora; }
      } else if (ahora - vivo.balT > 700) { ocultarAR('arBal'); vivo.bal = null; }
    }
    $('#disparo').classList.toggle('listo', !!(vivo.rotListo && ahora - vivo.rotT < 900) || !!(vivo.bal && ahora - vivo.balT < 900));
    if (AJ.diag) ubicarDiag();
    autoCaptura(o, ahora);
  });

  /* ---------- CAPTURA AUTOMÁTICA (Ajustes) ----------
     Toma la foto sola apenas se ve el rótulo (o la balanza) y la imagen está NÍTIDA, aunque no se haya
     terminado de leer (lo que falte se lee en segundo plano). Una sola vez por foto que falta:
     1.ª foto del pallet = rótulo · 2.ª = balanza. El anillo del disparador se llena antes de disparar. */
  const auto = { desde: 0, nits: [], bloqueo: 0, corrs: [] };
  // qué foto falta en el pallet (rótulo / balanza). Una foto borrosa que quedó como "otra" NO cuenta: se repite.
  function faltaFoto(p) {
    const fs = p.fotos.filter(f => f.tipo !== 'otra');
    const es = (f, t) => f.tipo === t || f.tipoSupuesto === t || (f.tipo === 'pend' && f.para === t);
    const rot = fs.some(f => es(f, 'rotulo')), bal = fs.some(f => es(f, 'balanza'));
    const intentos = t => p.fotos.filter(f => f.auto === t).length;      // máximo 3 intentos automáticos de cada una
    if (!rot && intentos('rotulo') < 3) return 'rotulo';
    if (!bal && intentos('balanza') < 3) return 'balanza';
    return null;
  }
  function autoCaptura(o, ahora) {
    const anillo = v => { $('#disparo').style.setProperty('--prog', v); $('#disparo').classList.toggle('auto', !!AJ.capturaAuto); };
    if (o.nit != null) { auto.nits.push([ahora, o.nit]); auto.nits = auto.nits.filter(x => ahora - x[0] < 3000); }
    if (o.texto) { auto.corrs.push([ahora, !!(vivo.vistoT === ahora)]); auto.corrs = auto.corrs.filter(x => ahora - x[0] < 1500); }
    const p = destino ? SES.pallets.find(x => x.id === destino) : SES.actual;
    // con "+ Foto" desde un pallet: la que le falte; si tiene las dos, la que se vea
    const falta = !p ? null : (faltaFoto(p) || (destino ? 'cualquiera' : null));
    const ocupado = !camOn || pilaHojas.length || pilaPant.length || ahora < auto.bloqueo || (p && p.fotos.some(f => f.estado === 'leyendo' && ahora - f.t < 500));
    if (!AJ.capturaAuto || !falta || ocupado) { auto.desde = 0; return anillo(0); }
    /* NÍTIDA DE VERDAD (sin fotos borrosas):
       - el cuadro está entre los más nítidos de los últimos 3 s (≥ 85 % del mejor), y
       - los últimos 3 cuadros se parecen entre sí (±20 %): el teléfono está quieto */
    const ns = auto.nits.map(x => x[1]), maxN = Math.max(0, ...ns), ult = ns.slice(-3);
    const quieto = ult.length >= 3 && Math.min(...ult) >= 0.8 * Math.max(...ult);
    // y un mínimo absoluto (en 320 px): foto borrosa de prueba ≈ 64, balanzas nítidas ≈ 300–440, rótulos nítidos ≈ 2.500+
    const nitida = ns.length >= 3 && ult[ult.length - 1] >= 0.85 * maxN && quieto && ult[ult.length - 1] >= 120;
    let espera = 0, tipo = null;
    const rotLeido = vivo.rotListo && ahora - vivo.rotT < 900;
    const rotVisto = auto.corrs.filter(x => x[1]).length >= 2;            // correlativo leído en 2 cuadros recientes
    const b = o.balanza, balEstable = vivo.bal && ahora - vivo.balT < 900, balVisto = b && b.caja && (b.texto || b.ok);
    if ((falta === 'rotulo' || falta === 'cualquiera') && nitida && (rotLeido || rotVisto)) { espera = rotLeido ? 400 : 900; tipo = 'rotulo'; }
    else if ((falta === 'balanza' || falta === 'cualquiera') && nitida && (balEstable || balVisto)) { espera = balEstable ? 400 : 1100; tipo = 'balanza'; }
    if (!espera) { auto.desde = 0; return anillo(0); }
    if (!auto.desde) auto.desde = ahora;
    const prog = Math.min(1, (ahora - auto.desde) / espera);
    anillo(prog);
    if (prog >= 1) { auto.desde = 0; auto.bloqueo = ahora + 1500; anillo(0); disparar(tipo); }
  }

  /* El texto de diagnóstico va donde NO tapa el rótulo ni la balanza (arriba o abajo del recuadro) */
  function ubicarDiag() {
    const dg = $('#diag'), vis = ['arRot', 'arBal'].map(id => AR[id]).filter(s => s.vis && s.cur);
    const sup = 150, inf = innerHeight - 230;
    if (!vis.length) { dg.style.top = sup + 'px'; dg.style.bottom = 'auto'; dg.style.maxHeight = '30vh'; return; }
    const ys = vis.flatMap(s => s.cur.map(p => p[1])), y0 = Math.min(...ys) - 30, y1 = Math.max(...ys) + 30;
    const arriba = y0 - sup, abajo = inf - y1;
    if (arriba >= abajo) { dg.style.top = sup + 'px'; dg.style.bottom = 'auto'; dg.style.maxHeight = Math.max(40, arriba) + 'px'; }
    else { dg.style.top = Math.max(sup, y1) + 'px'; dg.style.bottom = 'auto'; dg.style.maxHeight = Math.max(40, abajo) + 'px'; }
  }

  /* --- disparo mixto: con lectura → al instante; sin lectura → se lee en segundo plano --- */
  function disparar(autoTipo) {
    const ahora = Date.now(), id = 'f' + ahora;
    const foto = { id, estado: 'leyendo', tipo: 'pend', t: ahora };
    { const p0 = destino ? SES.pallets.find(x => x.id === destino) : SES.actual; const fl = p0 ? faltaFoto(p0) : null;
      foto.para = typeof autoTipo === 'string' ? autoTipo : fl;              // para qué paso se tomó
      if (typeof autoTipo === 'string') foto.auto = autoTipo; }
    const rotOk = vivo.rotListo && ahora - vivo.rotT < 900, balOk = vivo.bal && ahora - vivo.balT < 900;
    if (balOk && (!rotOk || paso() >= 1)) { foto.tipo = 'balanza'; foto.vivoPeso = vivo.bal.peso; }
    else if (rotOk) { foto.tipo = 'rotulo'; foto.vivo = vivo.rotListo.d; }
    const p = destino ? SES.pallets.find(x => x.id === destino) : SES.actual;
    // El rótulo va SIEMPRE primero: la 1.a foto del pallet, si no se sabe qué es, se toma como rótulo
    if (foto.tipo === 'pend' && !destino && !p.fotos.length) foto.tipoSupuesto = 'rotulo';
    p.fotos.push(foto);
    $('#flash').style.opacity = .55; setTimeout(() => $('#flash').style.opacity = 0, 90);
    vibrar(30); sonar('ok');
    P.tomarFoto(id);
    // rótulo → teleobjetivo para la balanza, pero SOLO cuando la foto ya se guardó (si no, el rótulo salía a 5×)
    if (!destino && p.fotos.length === 1) { esperarDisparo(id, () => zoomA(AJ.zoomBalanza)); P.modo('balanza+'); vivo.rotListo = null; vivo.rotT = 0; ocultarAR('arRot'); }   // rótulo → teleobjetivo para la balanza
    recalcular(p); guardarSesion(); pintarCamara();
    if (destino) { const d = destino; setTimeout(() => { destino = null; zoomA(AJ.zoomRotulo); abrirDetalle(d); }, 250); }
  }
  $('#disparo').onclick = () => disparar();
  const trasDisparo = {};
  function esperarDisparo(id, fn) {
    trasDisparo[id] = fn;
    setTimeout(() => { if (trasDisparo[id]) { const f = trasDisparo[id]; delete trasDisparo[id]; f(); } }, 2500);   // por si acaso
  }
  P.on('disparo', o => { const f = trasDisparo[o.id]; if (f) { delete trasDisparo[o.id]; f(); } });

  P.on('foto', o => {
    const x = buscarFoto(o.id); if (!x) { P.borrarFoto(o.id); return; }
    const f = x.f;
    if (o.error) { f.estado = 'error'; f.error = o.error; }
    else {
      f.ruta = o.ruta; f.mini = o.mini; f.w = o.w; f.h = o.h; f.estado = 'listo'; f.nitidez = o.nitidez; f.giro = o.giro || 0;
      const d = RT.leerRotulo(o.texto || []), b = o.balanza || {};
      f.bal = { ok: !!b.ok, peso: b.peso, texto: b.texto };
      if (d.correlativo || d.lote) f.rot = d;
      // foco para el collage: dónde está el rótulo / el display en la foto
      // recorte del collage: el rótulo COMPLETO (calculado con la plantilla), no solo las líneas que se leyeron
      const q = (d.correlativo || d.lote) ? cuadRotulo(o.texto || [], 'cu') : null;
      const z = q ? (() => { const xs = q.map(p => p[0]), ys = q.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys); return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 }; })() : null;
      if (b.caja && (f.tipo === 'balanza' || b.ok)) f.foco = { x: (b.caja.x - b.caja.w * 0.6) / o.w, y: (b.caja.y - b.caja.h * 1.2) / o.h, w: b.caja.w * 2.2 / o.w, h: b.caja.h * 3.4 / o.h };
      else if (z) f.foco = { x: z.x / o.w, y: z.y / o.h, w: z.w / o.w, h: z.h / o.h };
      // Qué es la foto (si no se supo al disparar): balanza leída → balanza; rótulo → rótulo; si no → otra (se ignora)
      if (f.tipo === 'pend') {
        if (b.ok && !x.p.fotos.some(y => y !== f && y.tipo === 'balanza')) f.tipo = 'balanza';
        else if (f.rot && (RT.validar(f.rot, MASTER).ok || f.tipoSupuesto === 'rotulo')) f.tipo = 'rotulo';
        else if (f.tipoSupuesto === 'rotulo') f.tipo = 'rotulo';
        else f.tipo = b.caja ? 'balanza' : 'otra';
      }
    }
    recalcular(x.p); guardarSesion();
    if (camOn) pintarCamara(); else refrescarPantallas();
    // Lo que se leyó de la foto (sin esperar a la revisión)
    if (camOn && x.enCurso && !o.error) {
      const r = x.p.rotLeido || {};
      if (f.tipo === 'rotulo') {
        const v = RT.validar(r, MASTER);
        toast(v.ok ? `Rótulo: ${r.correlativo || ''} · ${r.lote || ''} · ${r.jabas != null ? r.jabas + ' jb' : ''} · ${r.n != null ? r.n + '/' + (r.total || '?') : ''}`
          : `Rótulo leído a medias (${(v.errores[0] || '').replace(/^Falta (el |la |las )?/i, 'falta ')}): se corrige en la lista`, 3500);
      } else if (f.tipo === 'balanza') toast(f.bal && f.bal.ok ? `Balanza: ${fmtP(f.bal.peso)} kg` : 'Balanza sin leer: escribe el peso al tocar BRUTO en ✓', 3500);
      else if (f.tipo === 'otra') toast('En esa foto no se encontró rótulo ni balanza', 3000);
    }
  });

  /* --- ✓: parihuela con teclado propio --- */
  $('#listo').onclick = () => { if (SES.actual.fotos.length && !destino) abrirParihuela(); };

  function teclado(estado, alCambiar) {
    const t = document.createElement('div'); t.className = 'teclado';
    t.innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'x'].map(k => `<button class="tecla" data-k="${k}" ${k === 'x' ? 'aria-label="Borrar"' : ''}>${k === 'x' ? ICO.borrar : k}</button>`).join('');
    t.onclick = e => {
      const b = e.target.closest('[data-k]'); if (!b) return; vibrar(8);
      let v = estado.nuevo ? '' : String(estado.valor || ''); estado.nuevo = false;
      const k = b.dataset.k;
      if (k === 'x') v = v.slice(0, -1);
      else if (k === '.') { if (!v.includes('.')) v = (v || '0') + '.'; }
      else if (/\.\d$/.test(v)) { /* ya tiene 1 decimal */ } else if (v.replace('.', '').length < 5) v += k;
      estado.valor = v; alCambiar(v);
    };
    return t;
  }

  function abrirParihuela() {
    const a = SES.actual; recalcular(a);
    const r = a.rotLeido || {}, f0 = a.fotos[0];
    const tacha = !!r.jabasTachadas;
    // Si el número de jabas está TACHADO (corregido a mano), primero se escribe la cantidad corregida
    const est = tacha
      ? { valor: r.jabasMano != null ? String(r.jabasMano) : '', nuevo: true, objetivo: 'jabas', bruto: a.pesoLeido, taraGuardada: SES.ultimaTara || AJ.taraDefecto || '' }
      : { valor: SES.ultimaTara || AJ.taraDefecto || '', nuevo: true, objetivo: 'tara', bruto: a.pesoLeido };
    const h = abrirHoja(`
      <div class="resumen">${f0 && f0.mini ? `<img src="${esc(f0.mini)}" alt="">` : '<img alt="">'}
        <div class="crece"><b>${esc(r.correlativo || (a.leyendo ? 'Leyendo rótulo…' : 'Rótulo sin leer'))}${r.n != null ? ' · ' + r.n + '/' + (r.total || '?') : ''}</b><br>
        <small id="rJabas">${esc([r.lote, r.variedad, tacha ? 'jabas tachadas a mano' : (r.jabas != null ? r.jabas + ' jabas' : '')].filter(Boolean).join(' · ') || 'Se podrá corregir en la revisión')}</small></div>
        <button class="pildora" id="chipBruto"><small style="color:var(--texto2)">BRUTO</small> <b class="num" id="vBruto">${a.pesoLeido != null ? fmtP(a.pesoLeido) : (a.leyendo ? '…' : '✎')}</b></button></div>
      <div class="visor"><small id="tVisor"></small><div class="valor num"><b id="vVisor">${esc(est.valor || '0')}</b><span id="uVisor">kg</span></div>
        <small id="sVisor" style="color:var(--texto2);letter-spacing:0;font-weight:600;margin-top:2px"></small></div>
      <div id="tecladoP"></div>
      <button class="boton acento" id="guardarP"></button>`, null);
    h.classList.add('hojaP');   // con el teléfono echado, esta hoja gira entera (peso a la izquierda, teclado a la derecha)
    const TIT = { tara: 'PESO DE PARIHUELA', bruto: 'PESO BRUTO (A MANO)', jabas: 'JABAS CORREGIDAS A MANO' };
    const pintar = () => {
      $('#vVisor').textContent = est.valor || '0';
      $('#tVisor').textContent = TIT[est.objetivo];
      $('#uVisor').textContent = est.objetivo === 'jabas' ? 'jabas' : 'kg';
      if (est.objetivo === 'jabas') $('#sVisor').textContent = 'El número impreso está tachado: escribe la cantidad corregida a mano';
      else if (est.objetivo === 'tara') $('#sVisor').textContent = est.valor ? 'Último usado · toca un número para cambiar' : 'Escribe el peso';
      $('#guardarP').innerHTML = est.objetivo === 'jabas' ? 'Siguiente: parihuela' : `${ICO.check.replace('<svg', '<svg width="24" height="24"')} Guardar y siguiente pallet`;
    };
    h.querySelector('#tecladoP').appendChild(teclado(est, v => {
      if (est.objetivo === 'bruto') { est.bruto = v; $('#vBruto').textContent = v || '✎'; }
      if (est.objetivo === 'jabas') est.valor = v.replace('.', '');   // las jabas son enteras
      pintar();
    }));
    h.querySelector('#chipBruto').onclick = () => {
      if (est.objetivo !== 'bruto') { est.volver = est.objetivo; est.guardado = est.valor; est.objetivo = 'bruto'; est.valor = est.bruto != null ? String(est.bruto) : ''; est.nuevo = true; pintar(); $('#sVisor').textContent = 'Corrige el peso bruto y vuelve a tocar BRUTO'; }
      else { est.bruto = est.valor; est.objetivo = est.volver || 'tara'; est.valor = est.guardado; est.nuevo = false; pintar(); }
    };
    h.querySelector('#guardarP').onclick = () => {
      if (est.objetivo === 'bruto') { est.bruto = est.valor; est.objetivo = est.volver || 'tara'; est.valor = est.guardado; }
      if (est.objetivo === 'jabas') {
        if (!est.valor) { toast('Escribe las jabas corregidas'); return; }
        est.jabas = parseInt(est.valor, 10); $('#rJabas').textContent = [r.lote, r.variedad, est.jabas + ' jabas (corregidas)'].filter(Boolean).join(' · ');
        est.objetivo = 'tara'; est.valor = est.taraGuardada; est.nuevo = true; vibrar(15); pintar(); return;
      }
      guardarPallet(est.valor, est.bruto, est.jabas); cerrarHoja();
    };
    pintar();
  }

  function guardarPallet(tara, bruto, jabas) {
    const a = SES.actual;
    const p = { id: 'p' + Date.now(), n: ++SES.contador, t: Date.now(), fotos: a.fotos, tara: tara === '' ? '' : Number(tara), corr: {} };
    if (jabas != null && !isNaN(jabas)) p.corr.rot = { jabas };
    if (bruto !== undefined && bruto !== null && bruto !== '' && String(bruto) !== String(a.pesoLeido)) p.corr.peso = Number(bruto);
    recalcular(p);
    SES.pallets.push(p); if (tara !== '') SES.ultimaTara = String(tara);
    SES.actual = { fotos: [] };
    vivo.est.reiniciar(); vivo.bal = null; vivo.rotListo = null; vivo.balT = 0; vivo.rotT = 0;
    ocultarAR('arBal'); ocultarAR('arRot');
    zoomA(AJ.zoomRotulo); P.modo('rotulo');
    guardarSesion(); vibrar(40); sonar('ok'); toast(`Pallet ${p.n} guardado`);
    pintarCamara();
  }

  /* ---------------------------------------------------------------- LISTA y DETALLE */
  /* Miniatura de la lista: el rótulo COMPLETO (recortado de la foto con su contorno y enderezado) */
  const miniCache = {};
  function miniRotulo(f) {
    if (!f || !(f.ruta || f.mini) || !f.foco || f.tipo !== 'rotulo') return null;
    const k = f.id + '|' + (f.giro || 0) + '|' + [f.foco.x, f.foco.y, f.foco.w, f.foco.h].map(v => v.toFixed(3)).join(',');
    if (miniCache[k]) return miniCache[k] === 1 ? null : miniCache[k];
    miniCache[k] = 1;
    const im = new Image();
    im.onload = () => {
      try {
        const g = ((f.giro || 0) % 360 + 360) % 360, r = g % 180 !== 0;
        const W = r ? im.height : im.width, H = r ? im.width : im.height;
        const m = 0.04, x0 = Math.max(0, (f.foco.x - m) * W), y0 = Math.max(0, (f.foco.y - m) * H);
        const x1 = Math.min(W, (f.foco.x + f.foco.w + m) * W), y1 = Math.min(H, (f.foco.y + f.foco.h + m) * H);
        const k2 = Math.min(1, 320 / Math.max(x1 - x0, y1 - y0)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round((x1 - x0) * k2)); c.height = Math.max(1, Math.round((y1 - y0) * k2));
        const x = c.getContext('2d');
        x.scale(k2, k2); x.translate(-x0, -y0);
        x.translate(W / 2, H / 2); x.rotate(g * Math.PI / 180); x.drawImage(im, -im.width / 2, -im.height / 2);
        miniCache[k] = c.toDataURL('image/jpeg', 0.82);
        document.querySelectorAll(`img[data-mini="${CSS.escape(f.id)}"]`).forEach(i => { i.src = miniCache[k]; });
      } catch (e) { miniCache[k] = f.mini; }
    };
    im.onerror = () => { miniCache[k] = f.mini; };
    im.src = f.ruta || f.mini;
    return null;
  }
  function tarjetaHTML(p, sel) {
    const r = p.rot, fr = p.fotos.find(f => f.tipo === 'rotulo') || p.fotos[0];
    if (!(sel instanceof Set)) sel = null;
    const marca = sel ? `<span class="casilla ${sel.has(p.id) ? 'on' : ''}" aria-hidden="true">${sel.has(p.id) ? '✓' : ''}</span>` : '';
    const prob = (p.problemas || []).filter(t => !/^Guía completada/.test(t));
    return `<div class="tarjeta ${prob.length ? 'mal' : ''} ${sel && sel.has(p.id) ? 'elegida' : ''}" data-p="${esc(p.id)}" role="button" tabindex="0" aria-pressed="${sel ? sel.has(p.id) : ''}">
      ${marca || `<span class="numero num">${p.pos || p.n}</span>`}${fr && fr.mini ? `<img class="miniRot" data-mini="${esc(fr.id)}" src="${esc(miniRotulo(fr) || fr.mini)}" alt="">` : '<img class="miniRot" alt="">'}
      <div class="crece"><div class="t1">${esc(r.correlativo || (p.leyendo ? 'Leyendo rótulo…' : 'Sin correlativo'))}${r.n != null ? ` <span style="color:var(--texto2);font-weight:600">${r.n}/${r.total || '?'}</span>` : ''}</div>
        <div class="t2">${esc([r.lote, r.variedad, r.jabas != null ? r.jabas + ' jb' : ''].filter(Boolean).join(' · '))}</div>
        ${prob.length ? `<div class="t3">⚠ ${esc(prob.slice(0, 2).join(' · '))}</div>` : ''}${(p.dudas || []).length ? `<div class="t3 duda">? ${esc(p.dudas[0].replace(/ — .*/, ''))}</div>` : ''}</div>
      <div class="der"><b class="num">${p.peso != null ? fmtP(p.peso) : '—'}</b><small>tara ${p.tara !== '' && p.tara != null ? fmtP(p.tara) : '—'}</small><small>${hora(p.t)}</small></div></div>`;
  }

  /* Lista de pallets. Mantener presionado un pallet = seleccionarlo; luego se tocan otros para sumarlos
     y se eliminan todos juntos (o se elige "Todos"). */
  let selec = null;   // Set de ids seleccionados (null = sin modo selección)
  function abrirLista() {
    abrirPantalla('pLista', el => {
      const v = vista(), orden = SES.pallets.slice().sort((a, b) => b.n - a.n).map(p => v.pallets.find(x => x.id === p.id));   // el último pesado, arriba
      const cab = selec
        ? `<button class="icono" data-a="cancelarSel" aria-label="Cancelar selección">✕</button><h1>${selec.size} <span style="color:var(--texto2);font-weight:600">seleccionado${selec.size === 1 ? '' : 's'}</span></h1>
           <button class="pildora" data-a="todos">${selec.size === orden.length ? 'Ninguno' : 'Todos'}</button>
           <button class="icono" data-a="borrarSel" aria-label="Eliminar seleccionados" style="color:var(--peligro)">${ICO.papelera}</button>`
        : `<button class="icono" data-a="atras" aria-label="Volver a la cámara">${ICO.atras}</button><h1>Pallets <span style="color:var(--texto2)">${SES.pallets.length}</span></h1>
           <button class="icono" data-a="historial" aria-label="Historial de unidades">${ICO.historial}</button><button class="icono" data-a="galeria" aria-label="Importar fotos">${ICO.galeria}</button><button class="icono" data-a="ajustes" aria-label="Ajustes">${ICO.ajustes}</button>`;
      el.innerHTML = `<div class="cab">${cab}</div>
        <div class="cuerpo" style="padding-bottom:calc(var(--inf) + 170px)">${orden.length ? orden.map(p => tarjetaHTML(p, selec)).join('') + (selec ? '' : '<div style="text-align:center;color:var(--texto3);font-size:.8em;margin-top:10px">Mantén presionado un pallet para seleccionar y eliminar</div>') : '<div class="vacio">Aún no hay pallets pesados.<br>Toma la foto del rótulo y de la balanza.</div>'}</div>
        ${orden.length && !selec ? `<div style="position:absolute;left:0;right:0;bottom:0;padding:12px 16px calc(var(--inf) + 16px);background:linear-gradient(transparent, var(--fondo) 22%);display:flex;flex-direction:column;gap:10px">
          <button class="boton acento" data-a="fotos">Compartir fotos por WhatsApp</button>
          <div class="rejilla2"><button class="boton" data-a="pdf">Hoja de peso (PDF)</button><button class="boton" data-a="revision">Revisión (FIN)</button></div></div>` : ''}`;
      el.onclick = async e => {
        if (largo) { largo = false; return; }          // el toque que siguió al "mantener presionado"
        const a = e.target.closest('[data-a]'); if (a) {
          const k = a.dataset.a;
          if (k === 'atras') { selec = null; cerrarPantalla(); } if (k === 'ajustes') abrirAjustes(); if (k === 'galeria') importarGaleria(); if (k === 'historial') abrirHistorial();
          if (k === 'fotos') enviarFotos(vista()); if (k === 'pdf') generarPDF(); if (k === 'revision') abrirRevision();
          if (k === 'cancelarSel') { selec = null; el._render(el); }
          if (k === 'todos') { selec = selec.size === orden.length ? new Set() : new Set(orden.map(p => p.id)); el._render(el); }
          if (k === 'borrarSel' && selec.size && await confirmar(`¿Eliminar ${selec.size} pallet${selec.size === 1 ? '' : 's'}? Se borran sus fotos.`, 'Eliminar', true)) {
            SES.pallets.filter(p => selec.has(p.id)).forEach(p => p.fotos.forEach(f => P.borrarFoto(f.id)));
            const n = selec.size; SES.pallets = SES.pallets.filter(p => !selec.has(p.id)); selec = null; guardarSesion(); vibrar(30); toast(`${n} pallet${n === 1 ? '' : 's'} eliminado${n === 1 ? '' : 's'}`); el._render(el);
          }
          return; }
        const t = e.target.closest('[data-p]'); if (!t) return;
        if (selec) { selec.has(t.dataset.p) ? selec.delete(t.dataset.p) : selec.add(t.dataset.p); vibrar(8); if (!selec.size) selec = null; el._render(el); }
        else abrirDetalle(t.dataset.p);
      };
      // mantener presionado (0,5 s) → empieza la selección
      let tLargo = null, largo = false, x0 = 0, y0 = 0;
      el.onpointerdown = e => {
        const t = e.target.closest('[data-p]'); if (!t) return; x0 = e.clientX; y0 = e.clientY;
        clearTimeout(tLargo); tLargo = setTimeout(() => { largo = true; selec = selec || new Set(); selec.add(t.dataset.p); vibrar(35); el._render(el); }, 500);
      };
      el.onpointermove = e => { if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 12) clearTimeout(tLargo); };
      el.onpointerup = el.onpointercancel = () => clearTimeout(tLargo);
      el.oncontextmenu = e => e.preventDefault();
    });
  }
  $('#btnLista').onclick = abrirLista;

  const CAMPOS = [
    ['correlativo', 'Correlativo', 'text'], ['guia', 'Guía', 'text'], ['lote', 'Lote', 'text'], ['variedad', 'Variedad', 'variedad'],
    ['jabas', 'Jabas', 'num'], ['n', 'N° pallet', 'num'], ['total', 'De (total)', 'num'], ['clp', 'CLP', 'text'],
    ['cod', 'COD', 'text'], ['viaje', 'Viaje', 'num'], ['fecha', 'Fecha', 'text'],
  ];
  function abrirDetalle(id) {
    abrirPantalla('pDetalle', el => {
      const p = SES.pallets.find(x => x.id === id); if (!p) { cerrarPantalla(); return; }
      const v = vista().pallets.find(x => x.id === id) || efectivo(p), r = v.rot;
      const variedades = [...new Set(R.LABEL_TABLE.map(x => x.variedad))];
      el.innerHTML = `<div class="cab"><button class="icono" data-a="atras" aria-label="Volver">${ICO.atras}</button><h1>Pallet ${(vista().pallets.find(x => x.id === id) || {}).pos || p.n}</h1><span style="color:var(--texto2)">${hora(p.t)}</span></div>
        <div class="cuerpo">
          ${(v.dudas || []).map(t => `<div class="aviso duda">? ${esc(t)}</div>`).join('')}
          ${(v.problemas || []).map(t => `<div class="aviso ${/^Guía completada/.test(t) ? 'bien' : ''}">${/^Guía completada/.test(t) ? '✓' : '⚠'} ${esc(t)}</div>`).join('')}
          <div class="fotos-det">${p.fotos.map(f => `<figure data-f="${esc(f.id)}">${f.mini || f.ruta ? `<img src="${esc(f.ruta || f.mini)}" alt="">` : '<img alt="">'}<figcaption>${f.repetida ? 'Repetida (se usa la más clara) · ' : ''}${f.estado === 'leyendo' ? '⏳ ' : f.estado === 'error' ? '⚠ ' : ''}${f.tipo === 'rotulo' ? 'Rótulo' : f.tipo === 'balanza' ? 'Balanza' + (f.bal && f.bal.ok ? ' ' + fmtP(f.bal.peso) : f.vivoPeso != null ? ' ' + fmtP(f.vivoPeso) : '') : f.tipo === 'otra' ? 'Otra (ignorada)' : '…'}</figcaption></figure>`).join('')}</div>
          <div class="fila" style="margin:4px 0 16px;gap:8px;flex-wrap:wrap"><button class="pildora" data-a="foto">+ Foto</button><button class="pildora" data-a="releer">Releer fotos</button></div>
          <div class="rejilla2">
            <div class="campo"><label>Peso bruto (kg)</label><input data-c="peso" inputmode="decimal" value="${esc(v.peso != null ? fmtP(v.peso) : '')}"></div>
            <div class="campo"><label>Parihuela (kg)</label><input data-c="tara" inputmode="decimal" value="${esc(p.tara !== '' && p.tara != null ? fmtP(p.tara) : '')}"></div>
          </div>
          <div class="rejilla2">${CAMPOS.map(([k, n, t]) => `<div class="campo"><label>${n}${r.completados && r.completados.includes(k) ? ' · completado' : ''}</label>${t === 'variedad'
            ? `<select data-c="${k}"><option value=""></option>${variedades.map(x => `<option ${x === r.variedad ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`
            : `<input data-c="${k}" ${t === 'num' ? 'inputmode="numeric"' : 'autocapitalize="characters"'} value="${esc(r[k] != null ? r[k] : '')}">`}</div>`).join('')}</div>
          <button class="boton peligro" data-a="borrar" style="margin-top:10px">Eliminar pallet</button>
        </div>`;
      el.onclick = async e => {
        const fig = e.target.closest('[data-f]'); if (fig) return opcionesFoto(p, fig.dataset.f);
        const a = e.target.closest('[data-a]'); if (!a) return;
        if (a.dataset.a === 'atras') cerrarPantalla();
        if (a.dataset.a === 'foto') { destino = p.id; while (pilaPant.length) cerrarPantalla(); toast('Toma la foto: se agrega al pallet ' + p.n); pintarCamara(); }
        if (a.dataset.a === 'releer') { p.fotos.forEach(f => { if (f.tipo !== 'otra') { f.estado = 'leyendo'; P.releer(f.id, 0); } }); recalcular(p); el._render(el); }
        if (a.dataset.a === 'borrar' && await confirmar(`¿Eliminar el pallet ${p.n}? Se borran sus fotos.`, 'Eliminar', true)) {
          p.fotos.forEach(f => P.borrarFoto(f.id)); SES.pallets = SES.pallets.filter(x => x !== p); guardarSesion(); cerrarPantalla();
        }
      };
      el.onchange = e => {
        const c = e.target.dataset.c; if (!c) return;
        let val = e.target.value.trim().toUpperCase();
        p.corr = p.corr || {}; p.corr.rot = p.corr.rot || {};
        if (c === 'tara') p.tara = val === '' ? '' : Number(val.replace(',', '.'));
        else if (c === 'peso') { if (val === '') delete p.corr.peso; else p.corr.peso = Number(val.replace(',', '.')); }
        else if (['jabas', 'n', 'total'].includes(c)) { if (val === '') delete p.corr.rot[c]; else p.corr.rot[c] = parseInt(val, 10); }
        else if (val === '') delete p.corr.rot[c];
        else {
          if (c === 'correlativo') { const m = val.replace(/\s/g, '').match(/^([A-Z]{2})(\d{2})([A-Z]{2})(\d{4})$/); if (m) Object.assign(p.corr.rot, { prefijo: m[1], anio: m[2], sigla: m[3], numero: parseInt(m[4], 10) }); val = val.replace(/\s/g, ''); }
          p.corr.rot[c] = val;
        }
        guardarSesion(); vibrar(10); el._render(el);
      };
      el.querySelectorAll('input').forEach(i => i.addEventListener('focus', () => { el.querySelector('.cuerpo').style.paddingBottom = '50vh'; setTimeout(() => i.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250); }));
    });
  }

  function opcionesFoto(p, fid) {
    const f = p.fotos.find(x => x.id === fid); if (!f) return;
    const h = abrirHoja(`<h2>Foto</h2>
      <button class="boton" data-o="ver">Ver foto</button>
      <div class="rejilla2"><button class="boton" data-o="rotulo">Es rótulo</button><button class="boton" data-o="balanza">Es balanza</button></div>
      <div class="rejilla2"><button class="boton" data-o="girar">Girar y releer</button><button class="boton" data-o="otra">Ignorar</button></div>
      <button class="boton peligro" data-o="borrar">Borrar foto</button>`);
    h.onclick = e => {
      const o = e.target.closest('[data-o]'); if (!o) return; const k = o.dataset.o;
      if (k === 'ver') { visorFoto(f.ruta || f.mini); return; }
      if (k === 'rotulo' || k === 'balanza' || k === 'otra') f.tipo = k;
      if (k === 'girar') { f.estado = 'leyendo'; P.releer(f.id, 90); }
      if (k === 'borrar') { P.borrarFoto(f.id); p.fotos = p.fotos.filter(x => x !== f); }
      recalcular(p); guardarSesion(); cerrarHoja(); refrescarPantallas();
    };
  }

  /* --- importar fotos de la galería (respaldo): rótulo abre pallet, balanza lo completa, lo demás se ignora --- */
  let importando = null;
  function importarGaleria() { importando = { pallet: null, n: 0 }; P.importar(); toast('Elige las fotos en orden: rótulo, balanza, rótulo, balanza…', 3500); }
  P.on('importada', o => {
    if (!importando) importando = { pallet: null, n: 0 };
    if (o.error) return;
    const d = RT.leerRotulo(o.texto || []), b = o.balanza || {};
    const f = { id: o.id, ruta: o.ruta, mini: o.mini, w: o.w, h: o.h, estado: 'listo', bal: { ok: !!b.ok, peso: b.peso }, t: Date.now(), giro: o.giro || 0 };
    if (d.correlativo || d.lote) {
      const q = cuadRotulo(o.texto || [], 'cu');
      if (q) { const xs = q.map(p => p[0]), ys = q.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys); f.foco = { x: x0 / o.w, y: y0 / o.h, w: (Math.max(...xs) - x0) / o.w, h: (Math.max(...ys) - y0) / o.h }; }
    }
    if (d.correlativo || d.lote) { f.tipo = 'rotulo'; f.rot = d; const p = { id: 'p' + Date.now() + importando.n++, n: ++SES.contador, t: Date.now(), fotos: [f], tara: '', corr: {}, importado: true }; SES.pallets.push(p); importando.pallet = p; }
    else if (b.ok || b.caja) { f.tipo = 'balanza'; if (importando.pallet && !importando.pallet.fotos.some(x => x.tipo === 'balanza')) importando.pallet.fotos.push(f); else { const p = { id: 'p' + Date.now() + importando.n++, n: ++SES.contador, t: Date.now(), fotos: [f], tara: '', corr: {}, importado: true }; SES.pallets.push(p); importando.pallet = null; } }
    else { f.tipo = 'otra'; if (importando.pallet) importando.pallet.fotos.push(f); }
    if (importando.pallet) recalcular(importando.pallet);
    SES.pallets.forEach(recalcular); guardarSesion(); refrescarPantallas();
  });
  P.on('importacionFin', o => { toast(`${o.n} fotos importadas. Revisa la parihuela de cada pallet.`, 4000); importando = null; refrescarPantallas(); });

  /* ---------------------------------------------------------------- FIN: revisión y salidas */
  $('#btnFin').onclick = async () => {
    if (SES.actual.fotos.length && !(await confirmar('El pallet en curso no tiene parihuela. ¿Guardarlo así y revisar?', 'Guardar y revisar'))) return;
    if (SES.actual.fotos.length) guardarPallet('', undefined);
    abrirRevision();
  };
  /* ---------------------------------------------------------------- UNIDADES e HISTORIAL */
  function cerrarUnidad() {
    if (SES.actual.fotos.length) guardarPallet('', undefined);
    if (SES.pallets.length) { HIST.unshift(Object.assign(SES, { fin: Date.now() })); P.guardar('historial', HIST); }
    SES = SES_NUEVA(); guardarSesion();
  }
  // "+": nueva unidad (camión). Si la actual tiene pallets, se cierra y pasa al historial.
  function elegirUnidad() {
    const hay = SES.pallets.length || SES.actual.fotos.length, U = SES.unidad && UNIDADES[SES.unidad.tipo];
    const h = abrirHoja(`<h2>${hay ? 'Nueva unidad' : 'Unidad a pesar'}</h2>
      <div style="color:var(--texto2);font-size:.88em">${hay ? `La actual (${U ? U.txt : 'sin tipo'} · ${SES.pallets.length} pallets) se cierra y pasa al historial.` : '¿Qué trae el camión?'}</div>
      <div class="rejilla2 unidades">${Object.entries(UNIDADES).map(([k, u]) => `<button class="boton ${SES.unidad && SES.unidad.tipo === k && !hay ? 'acento' : ''}" data-u="${k}"><b>${u.txt}</b><small>${u.largo}</small></button>`).join('')}</div>
      ${hay ? `<button class="pildora" data-cambiar="1" style="align-self:center;background:none;color:var(--texto2)">Solo cambiar el tipo de la unidad actual</button>` : ''}
      <button class="pildora" data-hist="1" style="align-self:center;background:none;color:var(--texto2)">Historial de unidades (${HIST.length})</button>`);
    let soloCambiar = false;
    h.onclick = async e => {
      if (e.target.closest('[data-hist]')) { cerrarHoja(); return abrirHistorial(); }
      if (e.target.closest('[data-cambiar]')) { soloCambiar = !soloCambiar; e.target.closest('[data-cambiar]').style.color = soloCambiar ? 'var(--acento)' : 'var(--texto2)'; toast(soloCambiar ? 'Elige el tipo correcto para la unidad actual' : 'Se abrirá una unidad nueva'); return; }
      const b = e.target.closest('[data-u]'); if (!b) return;
      const tipo = b.dataset.u;
      if (hay && !soloCambiar) {
        if (!(await confirmar(`¿Cerrar la unidad actual (${SES.pallets.length} pallets) y abrir una de ${UNIDADES[tipo].txt}?`, 'Cerrar y abrir'))) return;
        cerrarUnidad();
      }
      SES.unidad = { tipo }; guardarSesion(); cerrarHoja(); pintarCamara(); refrescarPantallas();
      toast(`Unidad ${UNIDADES[tipo].txt}`);
    };
  }
  const fechaCorta = t => { const d = new Date(t); return d.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }); };
  function abrirHistorial() {
    abrirPantalla('pHistorial', el => {
      el.innerHTML = `<div class="cab"><button class="icono" data-a="atras" aria-label="Volver">${ICO.atras}</button><h1>Historial</h1><span class="num" style="color:var(--texto2)">${HIST.length}</span></div>
        <div class="cuerpo">${HIST.length ? HIST.map((s, i) => {
          const U = s.unidad && UNIDADES[s.unidad.tipo], kg = s.pallets.reduce((a, p) => a + (Number(p.corr && p.corr.peso != null ? p.corr.peso : p.pesoLeido) || 0), 0);
          const guias = [...new Set(s.pallets.map(p => (p.corr && p.corr.rot && p.corr.rot.guia) || (p.rotLeido || {}).guia).filter(Boolean))];
          const viajes = [...new Set(s.pallets.map(p => (p.rotLeido || {}).viaje).filter(Boolean))];
          return `<div class="tarjeta" data-h="${i}" role="button" tabindex="0"><span class="numero num">${HIST.length - i}</span>
            <div class="crece"><div class="t1">${esc(U ? U.txt : 'Sin tipo')}${viajes.length ? ` · ${esc(viajes.join('/'))}° viaje` : ''}</div>
            <div class="t2">${esc(fechaCorta(s.inicio))} · ${s.pallets.length} pallets${guias.length ? ' · ' + esc(guias.join(', ')) : ''}</div></div>
            <div class="der"><b class="num">${kg.toFixed(1)}</b><small>kg bruto</small></div></div>`;
        }).join('') : '<div class="vacio">Aún no hay unidades cerradas.<br>Se guardan al tocar «Cerrar unidad» en FIN.</div>'}</div>`;
      el.onclick = e => {
        if (e.target.closest('[data-a="atras"]')) return cerrarPantalla();
        const t = e.target.closest('[data-h]'); if (!t) return;
        const s = HIST[+t.dataset.h], U = s.unidad && UNIDADES[s.unidad.tipo];
        const h = abrirHoja(`<h2>${esc(U ? U.txt : 'Unidad')} · ${esc(fechaCorta(s.inicio))}</h2><div style="color:var(--texto2);font-size:.88em">${s.pallets.length} pallets</div>
          <button class="boton acento" data-x="pdf">Hoja de peso (PDF)</button>
          <div class="rejilla2"><button class="boton" data-x="fotos">Fotos al WhatsApp</button><button class="boton" data-x="json">Pesos para PalletFlow</button></div>
          <div class="rejilla2"><button class="boton" data-x="reabrir">Reabrir para corregir</button><button class="boton" data-x="borrar" style="color:var(--peligro)">Borrar</button></div>`);
        h.onclick = async e2 => {
          const x = e2.target.closest('[data-x]'); if (!x) return;
          const k = x.dataset.x;
          s.pallets.forEach(recalcular);
          if (k === 'pdf') { cerrarHoja(); generarPDF(s); }
          if (k === 'fotos') { cerrarHoja(); enviarFotos(vista(s)); }
          if (k === 'json') { cerrarHoja(); exportarJSON(vista(s)); }
          if (k === 'reabrir') {
            const hay = SES.pallets.length || SES.actual.fotos.length;
            if (hay && !(await confirmar(`La unidad actual (${SES.pallets.length} pallets) se cierra y pasa al historial. ¿Reabrir esta?`, 'Reabrir'))) return;
            cerrarHoja(); HIST = HIST.filter(y => y !== s);
            if (hay) cerrarUnidad();
            delete s.fin; SES = s; P.guardar('historial', HIST); guardarSesion();
            while (pilaPant.length) cerrarPantalla(); pintarCamara(); toast('Unidad reabierta');
          }
          if (k === 'borrar' && await confirmar('¿Borrar esta unidad del historial? Se borran sus fotos. No se puede deshacer.', 'Borrar', true)) {
            cerrarHoja(); s.pallets.forEach(p => p.fotos.forEach(f => P.borrarFoto(f.id)));
            HIST = HIST.filter(y => y !== s); P.guardar('historial', HIST); el._render(el); toast('Unidad borrada');
          }
        };
      };
    });
  }

  function abrirRevision() {
    abrirPantalla('pRevision', el => {
      const v = vista(), grupos = {};
      v.pallets.forEach(p => { const k = (window.PFCollage.titulo(p.prov, '') || 'Sin proveedor') + ' · ' + (p.rot.guia || 'sin guía'); (grupos[k] = grupos[k] || []).push(p); });
      el.innerHTML = `<div class="cab"><button class="icono" data-a="atras" aria-label="Volver">${ICO.atras}</button><h1>Revisión</h1><span class="num" style="color:var(--texto2)">${v.pallets.length} pallets</span></div>
        <div class="cuerpo" style="padding-bottom:calc(var(--inf) + 250px)">
          ${v.avisos.length ? v.avisos.map(a => a.startsWith('¿') ? `<div class="aviso duda">? ${esc(a)}</div>` : `<div class="aviso">⚠ ${esc(a)}</div>`).join('') : '<div class="aviso bien">✓ Todo en orden</div>'}
          ${Object.entries(grupos).map(([k, ps]) => `<div class="grupo-tit"><span>${esc(k)}</span><span class="num">${ps.reduce((a, p) => a + (Number(p.peso) || 0), 0).toFixed(1)} kg</span></div>${ps.map(p => tarjetaHTML(p)).join('')}`).join('')}
        </div>
        <div style="position:absolute;left:0;right:0;bottom:0;padding:12px 16px calc(var(--inf) + 16px);background:linear-gradient(transparent, var(--fondo) 22%);display:flex;flex-direction:column;gap:10px">
          ${window.parent !== window && window.parent.ekRecibirPesos ? '<button class="boton acento" data-a="eureka">Pasar a la hoja de EUREKA</button>' : ''}
          <button class="boton ${window.parent !== window && window.parent.ekRecibirPesos ? '' : 'acento'}" data-a="pdf">Hoja de peso (PDF)</button>
          <div class="rejilla2"><button class="boton" data-a="fotos">Fotos al WhatsApp</button><button class="boton" data-a="json">Pesos para PalletFlow</button></div>
          <button class="boton" data-a="nueva">Cerrar unidad → historial</button>
        </div>`;
      el.onclick = async e => {
        const t = e.target.closest('[data-p]'); if (t) return abrirDetalle(t.dataset.p);
        const a = e.target.closest('[data-a]'); if (!a) return;
        const k = a.dataset.a;
        if (k === 'atras') cerrarPantalla();
        if (k === 'pdf') generarPDF();
        if (k === 'fotos') enviarFotos(v);
        if (k === 'json') exportarJSON(v);
        if (k === 'eureka') { try { window.parent.ekRecibirPesos(window.PFHojaGuias.jsonParaPalletFlow(v.pallets)); } catch (er) { toast('No se pudo pasar a EUREKA: ' + er.message); } }
        if (k === 'nueva' && await confirmar('¿Cerrar esta unidad? Queda guardada en el historial con sus fotos, la hoja y los datos.', 'Cerrar unidad')) {
          cerrarUnidad(); while (pilaPant.length) cerrarPantalla(); pintarCamara(); toast('Unidad guardada en el historial'); elegirUnidad();
        }
      };
    });
  }

  const blobADataUrl = b => new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(b); });
  function hojaSalida(titulo, archivos, texto, mime) {
    const h = abrirHoja(`<h2>${esc(titulo)}</h2><div style="color:var(--texto2);font-size:.9em">${archivos.map(a => esc(a.nombre)).join('<br>')}</div>
      <button class="boton acento" data-s="wsp">WhatsApp</button><button class="boton" data-s="otra">Compartir…</button><button class="boton" data-s="guardar">Guardar en el teléfono</button>`);
    h.onclick = async e => {
      const s = e.target.closest('[data-s]'); if (!s) return;
      if (s.dataset.s === 'guardar') { archivos.forEach(a => P.guardarDescarga(a.nombre, a.dataUrl, mime)); toast('Guardado en Descargas › PalletFlow Pesaje'); }
      else await P.compartir(archivos, texto, mime, s.dataset.s === 'wsp' && AJ.whatsDirecto);
      cerrarHoja();
    };
  }
  /* Hoja de peso: se arma el PDF de PalletFlow y, ANTES de exportarlo, se muestra tal cual (pdf.js).
     Tocar una fila abre ese pallet para corregirlo; al volver, la hoja se vuelve a armar. */
  let pdfjsCarga = null;
  const cargarScript = src => new Promise((ok, mal) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
  function cargarPdfjs() {
    if (window.pdfjsLib) return Promise.resolve();
    // el "worker" se carga como script normal: funciona igual en la APK (archivos locales) y en el iPhone
    return pdfjsCarga = pdfjsCarga || cargarScript('vendor/pdf.worker.min.js').then(() => cargarScript('vendor/pdf.min.js'));
  }
  async function armarPDFs(v, s) {
    s = s || SES;
    const hojas = window.PFHojaGuias.hojasParaPDF(v.pallets, s.unidad && s.unidad.tipo);
    const archivos = [], Orig = window.jspdf.jsPDF;
    let trazas = [];
    // se anota dónde se escribió cada texto (página, x, y) para saber qué fila se tocó
    const Envuelto = function (...a) {
      const d = new Orig(...a), t = d.text;
      d.text = function (txt, x, y, ...r) { try { trazas.push({ pag: d.internal.getCurrentPageInfo().pageNumber, x, y, t: Array.isArray(txt) ? txt.join(' ') : String(txt) }); } catch (e) {} return t.call(this, txt, x, y, ...r); };
      return d;
    };
    Object.assign(Envuelto, Orig); Envuelto.API = Orig.API;
    window.jspdf.jsPDF = Envuelto;
    try {
      for (const h of hojas) {
        trazas = [];
        const filas = h.guias.flatMap(g => (g.hojaPesoOverride || []).filter(r => r.pid));
        window.PFHojaSalida = async (blob, nombre) => { archivos.push({ nombre, blob, trazas, filas }); };
        window.PFHojaMarca = h.marca || null;          // DB/FF: "DIAMOND BRIDGE" en el encabezado
        await window.PFHoja.generateHojaDePeso(h.guias, h.nombre + '.pdf');
      }
    } finally { window.jspdf.jsPDF = Orig; window.PFHojaMarca = null; }
    return archivos;
  }
  // fila tocada → pallet: los textos escritos en esa altura y esa mitad de la hoja (peso, tara, jabas)
  function palletEnPunto(a, pag, x, y, anchoPag) {
    const mitad = x < anchoPag / 2;
    const banda = a.trazas.filter(t => t.pag === pag && Math.abs(t.y - y) < 7.5 && (t.x < anchoPag / 2) === mitad).map(t => t.t.trim());
    if (!banda.length) return null;
    const f = a.filas.find(r => r.pesoBruto !== '' && banda.includes(String(r.pesoBruto)) && (r.jabas === '' || banda.includes(String(r.jabas))))
      || a.filas.find(r => r.jabas !== '' && banda.includes(String(r.jabas)) && (r.pesoPalet === '' || banda.includes(String(r.pesoPalet))));
    return f ? f.pid : null;
  }
  function generarPDF(sH) {
    const s = sH || SES, v0 = vista(s);
    if (!window.PFHojaGuias.hojasParaPDF(v0.pallets, s.unidad && s.unidad.tipo).length) return toast('No hay pallets con rótulo leído');
    abrirPantalla('pHoja', async el => {
      const tok = el._tok = (el._tok || 0) + 1;
      el._zoom = el._zoom || 1;
      el.innerHTML = `<div class="cab"><button class="icono" data-a="atras" aria-label="Volver">${ICO.atras}</button><h1>Hoja de peso</h1>
          <button class="icono" data-a="menos" aria-label="Alejar">−</button><button class="icono" data-a="mas" aria-label="Acercar">+</button></div>
        <div class="cuerpo hojaPrev" style="padding-bottom:calc(var(--inf) + 170px)"><div class="aviso bien">Así sale la hoja. Toca una fila para corregir ese pallet.</div><div id="hojaPags"><div class="vacio">${PUNTOS_CARGA}</div></div></div>
        <div style="position:absolute;left:0;right:0;bottom:0;padding:12px 16px calc(var(--inf) + 16px);background:linear-gradient(transparent, var(--fondo) 22%);display:flex;flex-direction:column;gap:10px">
          <button class="boton acento" data-a="exportar" disabled>Exportar hoja de peso</button></div>`;
      let archivos;
      try { archivos = await armarPDFs(vista(s), s); await cargarPdfjs(); }
      catch (e) { if (el._tok === tok) el.querySelector('#hojaPags').innerHTML = `<div class="aviso">⚠ No se pudo mostrar la hoja (${esc(e.message || e)})</div>`; return; }
      if (el._tok !== tok) return;
      const cont = el.querySelector('#hojaPags'); cont.innerHTML = '';
      const ancho = () => Math.max(280, cont.clientWidth) * el._zoom;
      const paginas = [];
      for (const a of archivos) {
        const t = document.createElement('div'); t.className = 'grupo-tit'; t.innerHTML = `<span>${esc(a.nombre.replace(/\.pdf$/, ''))}</span>`; cont.appendChild(t);
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await a.blob.arrayBuffer()), isEvalSupported: false }).promise;
        for (let i = 1; i <= pdf.numPages; i++) {
          const pg = await pdf.getPage(i), caja = document.createElement('div'); caja.className = 'hojaPag';
          const c = document.createElement('canvas'); caja.appendChild(c); cont.appendChild(caja);
          paginas.push({ a, i, pg, c });
        }
      }
      async function dibujar() {
        for (const p of paginas) {
          const v1 = p.pg.getViewport({ scale: 1 }), k = ancho() / v1.width, dpr = Math.min(3, window.devicePixelRatio || 1);
          const vp = p.pg.getViewport({ scale: k * dpr });
          p.c.width = vp.width; p.c.height = vp.height; p.c.style.width = (vp.width / dpr) + 'px'; p.c.style.height = (vp.height / dpr) + 'px';
          p.k = k; p.ancho = v1.width;
          await p.pg.render({ canvasContext: p.c.getContext('2d'), viewport: vp }).promise;
        }
      }
      await dibujar();
      if (el._tok !== tok) return;
      el.querySelector('[data-a="exportar"]').disabled = false;
      el.onclick = async e => {
        const b = e.target.closest('[data-a]');
        if (b) {
          const k = b.dataset.a;
          if (k === 'atras') return cerrarPantalla();
          if (k === 'mas' || k === 'menos') { el._zoom = Math.max(1, Math.min(3, el._zoom * (k === 'mas' ? 1.5 : 1 / 1.5))); return dibujar(); }
          if (k === 'exportar') {
            const salida = await Promise.all(archivos.map(async a => ({ nombre: a.nombre, dataUrl: await blobADataUrl(a.blob) })));
            return hojaSalida('Hoja de peso lista', salida, 'Hoja de peso', 'application/pdf');
          }
          return;
        }
        const c = e.target.closest('canvas'); if (!c) return;
        const p = paginas.find(x => x.c === c), r = c.getBoundingClientRect();
        const pid = palletEnPunto(p.a, p.i, (e.clientX - r.left) / p.k, (e.clientY - r.top) / p.k, p.ancho);
        if (pid && sH) toast('Es del historial: reábrela para corregir'); else if (pid) abrirDetalle(pid); else toast('Toca la fila de un pallet');
      };
    });
  }
  async function exportarJSON(v) {
    const j = window.PFHojaGuias.jsonParaPalletFlow(v.pallets);
    const guias = [...new Set(j.pallets.map(p => p.guia).filter(Boolean))].join(' ');
    const nombre = `Pesos ${guias || new Date().toLocaleDateString('es-PE').replace(/\//g, '-')}.json`;
    hojaSalida('Pesos para PalletFlow', [{ nombre, dataUrl: 'data:application/json;base64,' + btoa(unescape(encodeURIComponent(JSON.stringify(j, null, 1)))) }], 'Pesos para PalletFlow', 'application/json');
  }
  /* Fotos del collage: UNA del rótulo y UNA de la balanza (nunca 2 balanzas).
     Del rótulo se elige la foto donde sale COMPLETO (no cortado por el borde); entre esas, la más clara. */
  function fotosCollage(p) {
    const ok = f => f.ruta || f.mini;
    const completo = f => f.foco && f.foco.x > 0.005 && f.foco.y > 0.005 && f.foco.x + f.foco.w < 0.995 && f.foco.y + f.foco.h < 0.995;
    const rots = p.fotos.filter(f => f.tipo === 'rotulo' && ok(f)).sort((a, b) => (completo(b) - completo(a)) || ((a.repetida ? 1 : 0) - (b.repetida ? 1 : 0)) || ((b.nitidez || 0) - (a.nitidez || 0)));
    const bals = p.fotos.filter(f => f.tipo === 'balanza' && ok(f)).sort((a, b) => ((a.repetida ? 1 : 0) - (b.repetida ? 1 : 0)) || ((b.nitidez || 0) - (a.nitidez || 0)));
    return [rots[0], bals[0]].filter(Boolean);
  }
  function enviarFotos(v) {
    const grupos = window.PFCollage.gruposParaEnviar(v.pallets);
    const h = abrirHoja(`<h2>Fotos al grupo de rótulos</h2><div style="color:var(--texto2);font-size:.88em">Una imagen por pallet (sus fotos juntas, con marco negro y datos).</div>
      ${grupos.map((g, i) => `<button class="boton ${i === 0 ? 'acento' : ''}" data-g="${i}">${esc(g.texto)} <span class="num" style="opacity:.7">(${g.pallets.length})</span></button>`).join('')}
      <div id="progFotos" style="text-align:center;color:var(--texto2);min-height:1.2em"></div>`);
    h.onclick = async e => {
      const b = e.target.closest('[data-g]'); if (!b) return;
      const g = grupos[+b.dataset.g], archivos = [];
      for (let i = 0; i < g.pallets.length; i++) {
        const p = g.pallets[i];
        h.querySelector('#progFotos').textContent = `Preparando ${i + 1} de ${g.pallets.length}…`;
        const fs = fotosCollage(p);
        const url = await window.PFCollage.collagePallet({ prov: p.prov, rot: p.rot, peso: p.peso, tara: p.tara, t: p.t, fotos: fs.map(f => f.ruta || f.mini), focos: fs.map(f => f.foco), giros: fs.map(f => f.giro || 0) });
        archivos.push({ nombre: `${String(i + 1).padStart(2, '0')} ${p.rot.correlativo || 'pallet'} ${p.rot.n || ''}.jpg`.replace(/\s+/g, ' '), dataUrl: url });
      }
      h.querySelector('#progFotos').textContent = '';
      await P.compartir(archivos, g.texto, 'image/jpeg', AJ.whatsDirecto);
    };
  }

  /* ---------------------------------------------------------------- AJUSTES */
  function abrirAjustes() {
    const COL = ['#9be15d', '#6fe3ff', '#ffc21a', '#ff7a59', '#b69cff', '#ff6fb1', '#f5f5f5'];
    const seg = (k, ops) => `<div class="segmentos" data-k="${k}">${ops.map(([v, t]) => `<button data-v="${v}" class="${String(AJ[k]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const sw = k => `<button class="interruptor ${AJ[k] ? 'on' : ''}" data-sw="${k}" role="switch" aria-checked="${!!AJ[k]}" aria-label="${k}"></button>`;
    const rango = (k, min, max, paso, txt) => `<div class="opcion" style="flex-direction:column;align-items:stretch;padding:10px 0"><div class="fila"><span class="crece">${txt}</span><b class="num" id="v_${k}">${AJ[k]}</b></div><input type="range" data-r="${k}" min="${min}" max="${max}" step="${paso}" value="${AJ[k]}"></div>`;
    abrirPantalla('pAjustes', el => {
      el.innerHTML = `<div class="cab"><button class="icono" data-a="atras" aria-label="Volver">${ICO.atras}</button><h1>Ajustes</h1></div><div class="cuerpo">
        <div class="grupo-tit">Apariencia</div><div class="seccion">
          <div class="opcion"><span class="crece">Tema</span>${seg('tema', [['amoled', 'Negro'], ['grafito', 'Grafito'], ['claro', 'Claro']])}</div>
          <div class="opcion" style="flex-direction:column;align-items:stretch;padding-top:10px"><span>Color</span><div class="colores">${COL.map(c => `<button data-col="${c}" style="background:${c}" class="${AJ.acento === c ? 'on' : ''}" aria-label="Color ${c}"></button>`).join('')}<input type="color" data-color value="${AJ.acento}" aria-label="Otro color" style="width:36px;height:36px;border:0;border-radius:50%;background:none;padding:0"></div></div>
          <div class="opcion"><span class="crece">Letra</span>${seg('fuente', [['sistema', 'Normal'], ['condensada', 'Angosta'], ['redonda', 'Redonda']])}</div>
          ${rango('escala', 0.85, 1.3, 0.05, 'Tamaño del texto')}${rango('boton', 0.85, 1.3, 0.05, 'Tamaño de los botones')}${rango('radio', 4, 28, 2, 'Bordes redondeados')}
          <div class="opcion"><span class="crece">Pantalla completa<small>Esconde la barra de notificaciones (se ve deslizando desde arriba)</small></span>${sw('pantallaCompleta')}</div>
          <div class="opcion"><span class="crece">Animaciones</span>${seg('anim', [['fluidas', 'Fluidas'], ['rapidas', 'Rápidas'], ['sin', 'Sin']])}</div>
        </div>
        <div class="grupo-tit">Cámara</div><div class="seccion">
          <div class="opcion"><span class="crece">Zoom para la balanza<small>Pasa solo al teleobjetivo después del rótulo</small></span>${seg('zoomBalanza', [[2, '2×'], [3, '3×'], [5, '5×'], [10, '10×']])}</div>
          <div class="opcion"><span class="crece">Captura automática<small>Toma la foto sola apenas el rótulo o la balanza se ve nítido (si no se alcanzó a leer, se lee después)</small></span>${sw('capturaAuto')}</div>
          <div class="opcion"><span class="crece">Lecturas iguales para peso estable</span>${seg('lecturasBalanza', [[2, '2'], [3, '3'], [4, '4']])}</div>
          <div class="opcion"><span class="crece">Vibrar</span>${sw('vibrar')}</div>
          <div class="opcion"><span class="crece">Sonido al capturar</span>${sw('sonido')}</div>
          <div class="opcion"><span class="crece">Textos de ayuda</span>${sw('ayudas')}</div>
          <div class="opcion"><span class="crece">Ver lo que lee la cámara<small>Diagnóstico: muestra el texto leído en vivo (para enviar capturas)</small></span>${sw('diag')}</div>
        </div>
        <div class="grupo-tit">Pesaje</div><div class="seccion">
          <div class="opcion"><span class="crece">Parihuela por defecto (kg)</span><input data-in="taraDefecto" inputmode="decimal" value="${esc(AJ.taraDefecto)}" style="width:90px;height:40px;border-radius:10px;background:var(--sup2);border:1px solid var(--linea);padding:0 10px;text-align:right"></div>
          <div class="opcion"><span class="crece">kg por jaba normal<small>Fuera de este rango se marca "revisar jabas"</small></span><input data-in="kgPorJaba" value="${esc(AJ.kgPorJaba.join(' - '))}" style="width:110px;height:40px;border-radius:10px;background:var(--sup2);border:1px solid var(--linea);padding:0 10px;text-align:right"></div>
          ${Object.keys(AJ.rangoPeso).map(k => `<div class="opcion"><span class="crece">Peso bruto ${esc(window.PFCollage.NOMBRE_PROV[k])}</span><input data-rango="${k}" value="${esc(AJ.rangoPeso[k].join(' - '))}" style="width:110px;height:40px;border-radius:10px;background:var(--sup2);border:1px solid var(--linea);padding:0 10px;text-align:right"></div>`).join('')}
          <div class="opcion"><span class="crece">Series de guía<small>La guía siempre empieza con una de estas</small></span><input data-in="guiaPrefijos" value="${esc(AJ.guiaPrefijos.join(', '))}" style="width:140px;height:40px;border-radius:10px;background:var(--sup2);border:1px solid var(--linea);padding:0 10px;text-align:right"></div>
          <div class="opcion"><span class="crece">Abrir WhatsApp directo</span>${sw('whatsDirecto')}</div>
        </div>
        <div class="grupo-tit">Máster de PalletFlow</div><div class="seccion">
          <div class="opcion"><span class="crece">${masterPropio() ? MASTER.length + ' lotes cargados' : 'Máster de PalletFlow (' + MASTER.length + ' lotes, incluido)'}<small>Respaldo de PalletFlow (.json) o DATA_COMPLETO.xlsx</small></span><button class="pildora acento" data-a="master">Cargar</button></div>
          ${masterPropio() ? '<div class="opcion"><span class="crece">Volver al máster de PalletFlow</span><button class="pildora" data-a="sinMaster">Volver</button></div>' : ''}
        </div>
        <div class="grupo-tit">Datos</div><div class="seccion">
          <div class="opcion"><span class="crece">Importar fotos de la galería<small>Respaldo: fotos reenviadas se leen peor</small></span><button class="pildora" data-a="galeria">Importar</button></div>
          <div class="opcion"><span class="crece">Restaurar ajustes de fábrica</span><button class="pildora" data-a="fabrica">Restaurar</button></div>
        </div>
        <div style="text-align:center;color:var(--texto3);font-size:.8em;margin:20px 0">PalletFlow Pesaje 3.4 · PROLAN · sin IA, sin internet</div></div>`;
      el.onclick = async e => {
        const t = e.target;
        const s = t.closest('.segmentos button'); if (s) { const k = s.parentNode.dataset.k; AJ[k] = isNaN(+s.dataset.v) ? s.dataset.v : +s.dataset.v; if (k === 'lecturasBalanza') vivo.est = B.crearEstabilizador(AJ[k]); guardarAjustes(); el._render(el); return; }
        const c = t.closest('[data-col]'); if (c) { AJ.acento = c.dataset.col; guardarAjustes(); el._render(el); return; }
        const w = t.closest('[data-sw]'); if (w) { AJ[w.dataset.sw] = !AJ[w.dataset.sw]; guardarAjustes(); el._render(el); return; }
        const a = t.closest('[data-a]'); if (!a) return;
        if (a.dataset.a === 'atras') cerrarPantalla();
        if (a.dataset.a === 'master') $('#entradaArchivo').click();
        if (a.dataset.a === 'sinMaster' && await confirmar('¿Volver al máster de PalletFlow?', 'Volver', true)) { P.guardar('master', []); MASTER = MASTER_PF.slice(); SES.pallets.forEach(recalcular); refrescarPantallas(); el._render(el); }
        if (a.dataset.a === 'galeria') importarGaleria();
        if (a.dataset.a === 'fabrica' && await confirmar('¿Volver a los ajustes de fábrica?', 'Restaurar')) { AJ = JSON.parse(JSON.stringify(AJ_DEF)); guardarAjustes(); el._render(el); }
      };
      el.oninput = e => { const r = e.target.dataset.r; if (r) { AJ[r] = +e.target.value; el.querySelector('#v_' + r).textContent = AJ[r]; aplicarAjustes(); } if (e.target.dataset.color !== undefined) { AJ.acento = e.target.value; aplicarAjustes(); } };
      el.onchange = e => {
        const t = e.target, par = v => v.split(/[-–,;]/).map(x => parseFloat(x.replace(',', '.'))).filter(x => !isNaN(x));
        if (t.dataset.r || t.dataset.color !== undefined) guardarAjustes();
        if (t.dataset.in === 'taraDefecto') AJ.taraDefecto = t.value.replace(',', '.');
        if (t.dataset.in === 'kgPorJaba') { const v = par(t.value); if (v.length === 2) AJ.kgPorJaba = v; }
        if (t.dataset.in === 'guiaPrefijos') AJ.guiaPrefijos = t.value.toUpperCase().split(/[\s,;]+/).filter(Boolean);
        if (t.dataset.rango) { const v = par(t.value); if (v.length === 2) AJ.rangoPeso[t.dataset.rango] = v; }
        guardarAjustes();
      };
    });
  }

  /* --- Máster: respaldo de PalletFlow (.json, clave rg:master) o Excel DATA_COMPLETO --- */
  $('#entradaArchivo').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      let filas = [];
      if (/\.json$/i.test(f.name) || f.type.includes('json')) {
        const j = JSON.parse(await f.text());
        const m = j && j.rg && j.rg['rg:master'];
        if (m) filas = typeof m === 'string' ? JSON.parse(m) : m;
        else if (Array.isArray(j)) filas = j;
        else throw new Error('El archivo no es un respaldo de PalletFlow');
      } else {
        if (!window.XLSX) throw new Error('No se puede leer Excel');
        const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array' }), sh = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sh, { defval: '' });
        const nk = k => String(k || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '');
        const mapa = { proveedor: ['PROVEEDOR'], lote: ['LOTE'], variedad: ['VARIEDAD'], cod_variedad: ['CODVARIEDAD', 'CODVAR'], codigo: ['CODIGO', 'COD'], senasa: ['SENASA'] };
        const ks = rows.length ? Object.keys(rows[0]) : [], res = {};
        Object.entries(mapa).forEach(([c, op]) => { res[c] = ks.find(k => op.includes(nk(k))) || null; });
        filas = rows.map(r => Object.fromEntries(Object.keys(mapa).map(c => [c, res[c] ? String(r[res[c]] || '').trim() : '']))).filter(r => r.proveedor || r.lote || r.variedad);
      }
      if (!filas.length) throw new Error('No se encontraron lotes');
      MASTER = filas; P.guardar("master", MASTER); SES.pallets.forEach(recalcular); toast(`Máster cargado: ${filas.length} lotes`); refrescarPantallas();
    } catch (err) { toast('No se pudo cargar: ' + err.message, 4500); }
  };

  /* ---------------------------------------------------------------- arranque */
  $('#btnAjustes').onclick = abrirAjustes;
  $('#btnUnidad').onclick = elegirUnidad;
  // al salir de la página / app: se guarda YA (no esperar), para no perder fotos ni datos
  const guardarYa = () => { clearTimeout(tGuardar); P.guardar('sesion', SES); };
  window.addEventListener('pagehide', guardarYa);
  document.addEventListener('visibilitychange', () => { if (document.hidden) guardarYa(); });
  // fila de zoom (1× 2× 3× 5× 10×, solo los que permite el teléfono)
  function pintarZooms() {
    const max = zoomInfo.max || 10, act = zoomInfo.actual || 1;
    const ops = [1, 2, 3, 5, 10].filter(z => z <= max + 0.01);
    const cerca = ops.reduce((a, b) => (Math.abs(b - act) < Math.abs(a - act) ? b : a), ops[0]);
    $('#zooms').innerHTML = ops.map(z => `<button data-z="${z}" class="${z === cerca ? 'on' : ''}" aria-pressed="${z === cerca}">${z === cerca && Math.abs(act - z) > 0.05 ? (Math.round(act * 10) / 10) : z}×</button>`).join('');
  }
  $('#zooms').onclick = e => { const b = e.target.closest('[data-z]'); if (!b) return; vibrar(8); zoomA(+b.dataset.z); };
  let luz = false; $('#chipLuz').onclick = () => { luz = !luz; P.linterna(luz); $('#chipLuz').classList.toggle('acento', luz); };
  $('#capaToque').onclick = e => P.enfocar(e.clientX / innerWidth, e.clientY / innerHeight);
  P.on('zoom', z => { zoomInfo = z; pintarZooms(); });
  pintarZooms();
  P.on('permiso', o => { if (!o.ok) ayuda('Permite la cámara para empezar'); });
  P.on('camara', o => { if (!o.ok) toast('No se pudo abrir la cámara: ' + (o.error || ''), 5000); });
  P.on('aviso', o => toast(o.texto, 4000));

  try { if (window.Android && Android.margenes) { const [a, b] = Android.margenes().split(',').map(Number); if (a) document.documentElement.style.setProperty('--sup', a + 'px'); if (b) document.documentElement.style.setProperty('--inf', b + 'px'); } } catch (e) {}
  aplicarAjustes();
  SES.pallets.forEach(recalcular);
  // fotos que quedaron "leyendo" si la app se cerró: se vuelven a leer
  [SES.actual, ...SES.pallets].forEach(p => p.fotos.forEach(f => { if (f.estado === 'leyendo') P.releer(f.id, 0); }));
  pintarCamara();
  if (!SES.unidad && !SES.pallets.length && !SES.actual.fotos.length) setTimeout(elegirUnidad, 400);   // ¿qué trae el camión?
  P.iniciarCamara();
  P.modo(modoDelPaso());
  if (SES.actual.fotos.length) zoomA(AJ.zoomBalanza);
  window.PFApp = { SES: () => SES, HIST: () => HIST, elegirUnidad, abrirHistorial, vista, abrirRevision, abrirLista, abrirAjustes, AJ: () => AJ };
})();
