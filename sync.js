'use strict';
/* Comptes i sincronització amb Supabase.
   Cada persona entra amb el seu correu i un codi que rep per correu (sense contrasenya).
   Cada compte només veu els seus plans, i pot enviar plans a l'app d'altres persones pel seu correu.
   Usa de app.js: state, ui, KEY, PROVES, save, render, toast, esc, $, reiniciaDades, snapshotPla, nomPropi */

const Sync = (() => {
  const cfg = window.QQQ_CONFIG || {};
  const disponible = !!(cfg.supabaseUrl && cfg.supabaseKey && window.supabase);
  const ENTORN = PROVES ? 'proves' : 'definitiva';
  const AUTH = 'qqq-auth';
  const MKEY = KEY + '-sync';
  const CKEY = KEY + '-comp';
  const COLS = ['tipus', 'persones', 'plans', 'recordatoris', 'llistes', 'compres', 'memoria', 'documents', 'notesveu'];
  const META0 = { snap: {}, ultima: null, usuari: null, compSnap: {}, compUltima: null, vist: {} };
  const COMP0 = { enviats: {}, rebuts: {} };

  // On es guarda la sessió: a localStorage i, a més, al magatzem gran (IndexedDB).
  // Si l'iPhone esborra localStorage o és ple, la sessió no es perd i no cal tornar a entrar amb el correu.
  const alGran = (fer) => { try { const db = window.__dadesDB; if (db) { const t = db.transaction('kv', 'readwrite'); fer(t.objectStore('kv')); } } catch (e) { /* res */ } };
  const magatzemSessio = {
    getItem(k) {
      try { const v = localStorage.getItem(k); if (v !== null) return v; } catch (e) { /* res */ }
      return k === AUTH && typeof window.__authIDB === 'string' ? window.__authIDB : null;
    },
    setItem(k, v) {
      try { localStorage.setItem(k, v); } catch (e) { /* ple: queda al magatzem gran */ }
      if (k === AUTH) { window.__authIDB = v; alGran((m) => m.put(v, AUTH)); }
    },
    removeItem(k) {
      try { localStorage.removeItem(k); } catch (e) { /* res */ }
      // Si el servidor està bloquejat (quota exhaurida), la sessió no és dolenta: es guarda per quan torni a funcionar
      if (k === AUTH && window.__servidorBloquejat && !window.__surtDeVeritat) { registra('Servidor bloquejat: la sessió es conserva'); return; }
      if (k === AUTH) { registra('ESBORRA LA SESSIÓ'); delete window.__authIDB; alGran((m) => m.delete(AUTH)); }
    },
  };
  // Registre curt del que passa amb la sessió (per entendre per què es perd). Mai no s'hi guarden claus ni correus.
  const REG = 'qqq-registre-sessio';
  const segur = (v) => {
    if (v instanceof Error) return v.name + ': ' + v.message;
    if (typeof v === 'string') return v.length > 60 || /^[A-Za-z0-9_.-]{10,}$/.test(v) || v.includes('@') ? '' : v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (v && typeof v === 'object' && (v.message || v.status)) return [v.name, v.status, v.code, v.message].filter(Boolean).join(' ');
    return '';
  };
  function registra(...parts) {
    try {
      const l = JSON.parse(localStorage.getItem(REG) || '[]');
      const d = new Date();
      l.push(d.toLocaleDateString('ca', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('ca') + ' ' + parts.map(segur).filter(Boolean).join(' ').slice(0, 160));
      localStorage.setItem(REG, JSON.stringify(l.slice(-60)));
    } catch (e) { /* res */ }
  }
  window.registraSessio = registra;
  const IMPORTANT = /remove|refresh|error|invalid|not valid|signOut|expired|recover|SIGNED|visibility/i;
  const sb = disponible ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: AUTH, storage: magatzemSessio,
      debug: (_cap, ...args) => { const txt = args.filter((a) => typeof a === 'string').join(' '); if (/exceed_|restricted/i.test(args.map((a) => (a && (a.message || a.error?.message)) || '').join(' '))) window.__servidorBloquejat = true;
        if (IMPORTANT.test(txt) || args.some((a) => a instanceof Error || (a && a.error))) registra(...args.map((a) => (a && a.error ? a.error : typeof a === 'string' ? a.slice(0, 60) : a))); } },
  }) : null;

  let usuari = null;
  let comprovat = false; // ja s'ha mirat si hi ha sessió guardada (evita que l'avís surti un moment en obrir)
  let estat = disponible ? 'sense-compte' : 'off', detall = '';
  let ocupat = null, repetir = false, temps = null, aplicant = false;
  let meta = llegeix(MKEY, META0);
  let comp = llegeix(CKEY, COMP0);
  // Abans es guardava una còpia sencera de cada registre (les dades hi eren dues vegades i el mòbil s'omplia):
  // ara només una empremta curta, que n'hi ha prou per saber si ha canviat
  for (const k in meta.snap) if (!/^#/.test(meta.snap[k])) meta.snap[k] = empremta(meta.snap[k]);
  function empremta(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return '#' + (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36) + '.' + str.length.toString(36);
  }

  function llegeix(k, def) {
    try { const m = JSON.parse(localStorage.getItem(k)); if (m && typeof m === 'object') return { ...JSON.parse(JSON.stringify(def)), ...m }; } catch (e) { /* res */ }
    return JSON.parse(JSON.stringify(def));
  }
  setTimeout(() => { if (!window.__dadesBloquejades) desa(); }, 0);
  function desa() {
    try { localStorage.setItem(MKEY, JSON.stringify(meta)); localStorage.setItem(CKEY, JSON.stringify(comp)); } catch (e) { /* res */ }
  }

  // JSON amb les claus ordenades, per comparar registres de manera fiable
  const estable = (v) => Array.isArray(v) ? '[' + v.map(estable).join(',') + ']'
    : v && typeof v === 'object'
      ? '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + estable(v[k])).join(',') + '}'
      : JSON.stringify(v ?? null);

  /* ---------- Dades pròpies ---------- */
  function mapa() {
    const m = {};
    COLS.forEach((c) => state[c].forEach((r) => { m[c + ':' + r.id] = estable(r); }));
    m['config:ajustos'] = estable(state.ajustos || {});
    return m;
  }
  function pendents() {
    const ara = mapa(), out = [];
    for (const k in ara) if (meta.snap[k] !== empremta(ara[k])) out.push({ k, v: ara[k], esborrat: false });
    for (const k in meta.snap) if (!(k in ara)) out.push({ k, v: JSON.stringify({ id: parteix(k)[1] }), esborrat: true });
    return out;
  }
  const parteix = (k) => { const i = k.indexOf(':'); return [k.slice(0, i), k.slice(i + 1)]; };

  async function upsert(taula, files, conflicte) {
    for (let i = 0; i < files.length; i += 500) {
      const { error } = await sb.from(taula).upsert(files.slice(i, i + 500), { onConflict: conflicte });
      if (error) throw error;
    }
  }
  async function totes(consulta) {
    const files = [];
    for (let des = 0; ; des += 1000) {
      const { data, error } = await consulta().range(des, des + 999);
      if (error) throw error;
      files.push(...data);
      if (data.length < 1000) break;
    }
    return files;
  }

  async function puja() {
    const p = pendents();
    if (!p.length) return;
    await upsert('registres', p.map(({ k, v, esborrat }) => {
      const [coleccio, id] = parteix(k);
      return { propietari: usuari.id, entorn: ENTORN, coleccio, id, dades: JSON.parse(v), esborrat };
    }), 'propietari,entorn,coleccio,id');
    p.forEach(({ k, v, esborrat }) => { if (esborrat) delete meta.snap[k]; else meta.snap[k] = empremta(v); });
    desa();
  }

  function posa(col, id, dades) {
    if (col === 'config') {
      if (id !== 'ajustos' || estable(dades) === estable(state.ajustos)) return false;
      state.ajustos = { ...dades }; return true;
    }
    if (!COLS.includes(col)) return false;
    const r = state[col].find((x) => x.id === id);
    if (r) {
      if (estable(r) === estable(dades)) return false;
      Object.keys(r).forEach((k) => delete r[k]);
      Object.assign(r, dades);
    } else {
      state[col].push(col === 'plans' ? { qui: [], estat: 'confirmat', ...dades } : dades);
    }
    return true;
  }
  function treu(col, id) {
    if (!COLS.includes(col)) return false;
    const n = state[col].length;
    state[col] = state[col].filter((x) => x.id !== id);
    return state[col].length !== n;
  }
  // Primera vegada en aquest dispositiu: ajunta les persones que tenen el mateix nom
  function fusionaPrimer(files) {
    const perNom = new Map(files.filter((f) => !f.esborrat && f.coleccio === 'persones' && f.dades?.nom)
      .map((f) => [f.dades.nom.trim().toLowerCase(), f.id]));
    const remap = {};
    state.persones = state.persones.filter((r) => {
      const rid = perNom.get((r.nom || '').trim().toLowerCase());
      if (rid && rid !== r.id) { remap[r.id] = rid; return false; }
      return true;
    });
    if (Object.keys(remap).length) state.plans.forEach((p) => { p.qui = (p.qui || []).map((id) => remap[id] || id); });
    // Si al núvol ja hi ha el nom, té preferència
    const aj = files.find((f) => f.coleccio === 'config' && f.id === 'ajustos' && !f.esborrat);
    if (aj && aj.dades?.nom) state.ajustos = { ...state.ajustos, ...aj.dades };
  }

  async function baixa() {
    const primer = !meta.ultima;
    const desde = primer ? null : new Date(new Date(meta.ultima).getTime() - 10000).toISOString();
    let files;
    if (primer) {
      files = await totes(() => sb.from('registres').select('coleccio,id,dades,esborrat,actualitzat')
        .eq('propietari', usuari.id).eq('entorn', ENTORN).order('actualitzat'));
    } else {
      // Primer només «què ha canviat i quan» (pocs bytes); el contingut, només del que encara no s'ha baixat.
      // Abans es tornava a baixar sencer l'últim registre cada 20 segons i això esgotava la quota del servidor.
      const lleus = await totes(() => sb.from('registres').select('coleccio,id,actualitzat')
        .eq('propietari', usuari.id).eq('entorn', ENTORN).order('actualitzat').gte('actualitzat', desde));
      meta.vist ||= {};
      const nous = lleus.filter((f) => meta.vist[f.coleccio + ':' + f.id] !== f.actualitzat);
      if (!nous.length) return false;
      const volem = new Set(nous.map((f) => f.coleccio + ':' + f.id + '|' + f.actualitzat));
      const ids = [...new Set(nous.map((f) => f.id))];
      files = [];
      for (let i = 0; i < ids.length; i += 100) {
        const tros = ids.slice(i, i + 100);
        files.push(...(await totes(() => sb.from('registres').select('coleccio,id,dades,esborrat,actualitzat')
          .eq('propietari', usuari.id).eq('entorn', ENTORN).in('id', tros))));
      }
      files = files.filter((f) => volem.has(f.coleccio + ':' + f.id + '|' + f.actualitzat)).sort((a, b) => (a.actualitzat < b.actualitzat ? -1 : 1));
      if (!files.length) return false;
    }
    // Recorda què ja s'ha baixat (només els darrers minuts: és el que pot tornar a sortir)
    meta.vist ||= {};
    files.forEach((f) => { meta.vist[f.coleccio + ':' + f.id] = f.actualitzat; });
    const darrer = files.reduce((m, f) => (f.actualitzat > m ? f.actualitzat : m), meta.ultima || '');
    const limit = darrer ? new Date(new Date(darrer).getTime() - 60000).toISOString() : '';   // compte nou: al núvol encara no hi ha res
    for (const k in meta.vist) if (meta.vist[k] < limit) delete meta.vist[k];
    if (primer) fusionaPrimer(files);
    const ara = mapa();
    let canvi = primer;
    for (const f of files) {
      const k = f.coleccio + ':' + f.id;
      const pendentLocal = primer ? k === 'config:ajustos' : (k in ara ? empremta(ara[k]) !== meta.snap[k] : k in meta.snap);
      if (!pendentLocal) {
        if (f.esborrat) { if (treu(f.coleccio, f.id)) canvi = true; delete meta.snap[k]; }
        else { if (posa(f.coleccio, f.id, f.dades)) canvi = true; meta.snap[k] = empremta(estable(f.dades)); }
      }
      if (!meta.ultima || f.actualitzat > meta.ultima) meta.ultima = f.actualitzat;
    }
    desa();
    if (canvi) { aplicant = true; save(); aplicant = false; }
    return canvi;
  }

  /* ---------- Plans compartits ---------- */
  const ck = (pla, em) => pla + '|' + em;
  function compDesitjades() {
    const out = {}, nom = nomPropi();
    state.plans.forEach((p) => (p.compartit || []).forEach((em) => {
      out[ck(p.id, em)] = estable({ pla_id: p.id, per_email: em, de_nom: nom, de_email: usuari.email, pla: snapshotPla(p, em) });
    }));
    return out;
  }
  async function pujaComp() {
    const des = compDesitjades(), p = [];
    for (const k in des) if (meta.compSnap[k] !== des[k]) p.push({ k, v: des[k], esborrat: false });
    for (const k in meta.compSnap) if (!(k in des)) p.push({ k, v: meta.compSnap[k], esborrat: true });
    if (!p.length) return;
    await upsert('comparticions', p.map(({ v, esborrat }) => ({ ...JSON.parse(v), de: usuari.id, entorn: ENTORN, esborrat })), 'de,entorn,pla_id,per_email');
    p.forEach(({ k, v, esborrat }) => {
      if (esborrat) { delete meta.compSnap[k]; delete comp.enviats[k]; }
      else { meta.compSnap[k] = v; if (!comp.enviats[k]) comp.enviats[k] = 'pendent'; }
    });
    desa();
  }
  async function baixaComp() {
    const desde = meta.compUltima ? new Date(new Date(meta.compUltima).getTime() - 10000).toISOString() : null;
    // Les regles de la base de dades només deixen veure el que envio i el que em envien
    const files = await totes(() => {
      let q = sb.from('comparticions').select('de,pla_id,per_email,de_nom,de_email,pla,esborrat,resposta,actualitzat')
        .eq('entorn', ENTORN).order('actualitzat');
      return desde ? q.gte('actualitzat', desde) : q;
    });
    let canvi = false;
    const jo = (usuari.email || '').toLowerCase();
    for (const f of files) {
      if (f.de === usuari.id) {
        const k = ck(f.pla_id, f.per_email);
        if (!f.esborrat && k in meta.compSnap && comp.enviats[k] !== f.resposta) { comp.enviats[k] = f.resposta; canvi = true; }
      } else if (f.per_email === jo) {
        const k = f.de + '|' + f.pla_id;
        if (f.esborrat) { if (comp.rebuts[k]) { delete comp.rebuts[k]; canvi = true; } }
        else {
          const r = { de: f.de, pla_id: f.pla_id, de_nom: f.de_nom, de_email: f.de_email, pla: f.pla, resposta: f.resposta };
          if (estable(comp.rebuts[k]) !== estable(r)) { comp.rebuts[k] = r; canvi = true; }
        }
      }
      if (!meta.compUltima || f.actualitzat > meta.compUltima) meta.compUltima = f.actualitzat;
    }
    desa();
    return canvi;
  }

  async function respon(r, resposta) {
    const { error } = await sb.rpc('respon_comparticio', { p_de: r.de, p_entorn: ENTORN, p_pla: r.pla_id, p_resposta: resposta });
    if (error) throw error;
    const k = r.de + '|' + r.pla_id;
    if (comp.rebuts[k]) comp.rebuts[k].resposta = resposta;
    desa();
  }

  // Notes de veu: les busca totes al núvol (per si se n'ha perdut alguna) i afegeix les que falten
  async function notesDelNuvol() {
    if (!sb || !usuari) throw new Error('Cal haver entrat amb el correu');
    const { data, error } = await sb.from('registres').select('id,dades,esborrat,actualitzat').eq('propietari', usuari.id).eq('entorn', ENTORN).eq('coleccio', 'notesveu');
    if (error) throw error;
    let noves = 0;
    (data || []).filter((f) => !f.esborrat).forEach((f) => { if (!state.notesveu.some((x) => x.id === f.id)) { state.notesveu.push(f.dades); meta.snap['notesveu:' + f.id] = empremta(estable(f.dades)); noves++; } });
    desa(); if (noves) save();
    return { total: (data || []).length, esborrades: (data || []).filter((f) => f.esborrat).length, noves };
  }
  /* ---------- Còpies enviades a una altra persona (carpetes, llistes, botigues, fitxes) ---------- */
  async function enviaCopia(perEmail, tipus, titol, contingut) {
    if (!sb || !usuari) throw new Error('Cal haver entrat amb el correu');
    const { error } = await sb.from('enviaments').insert({ de: usuari.id, de_nom: nomPropi(), de_email: usuari.email, per_email: perEmail.trim().toLowerCase(), entorn: ENTORN, tipus, titol: String(titol).slice(0, 120), contingut });
    if (error) throw error;
  }
  async function enviamentsRebuts() {
    if (!sb || !usuari) return [];
    // Primer només quines hi ha; el contingut (pot portar moltes miniatures) es baixa un sol cop, quan n'arriba una de nova.
    // Abans es baixava sencer cada 20 segons mentre no s'acceptava la còpia.
    const { data, error } = await sb.from('enviaments').select('id')
      .eq('per_email', (usuari.email || '').toLowerCase()).eq('entorn', ENTORN).eq('estat', 'pendent').order('creat');
    if (error) throw error;
    const tinc = new Map((ui.enviaments || []).map((x) => [x.id, x]));
    const falten = (data || []).map((x) => x.id).filter((id) => !tinc.has(id));
    if (falten.length) {
      const { data: noves, error: e2 } = await sb.from('enviaments').select('id,de_nom,de_email,tipus,titol,contingut,creat').in('id', falten);
      if (e2) throw e2;
      (noves || []).forEach((x) => tinc.set(x.id, x));
    }
    return (data || []).map((x) => tinc.get(x.id)).filter(Boolean);
  }
  async function responEnviament(id, estat) {
    const { error } = await sb.from('enviaments').update({ estat }).eq('id', id);
    if (error) throw error;
  }
  /* ---------- Cicle de sincronització ---------- */
  async function sincronitza() {
    if (!sb || !usuari) return;
    if (window.__dadesBloquejades) return;   // no s'han pogut llegir les dades del mòbil: no s'envia res al núvol
    if (ocupat) { repetir = true; return ocupat; }
    ocupat = (async () => {
      posaEstat('sync');
      try {
        let canvi = false;
        if (!meta.ultima) { canvi = await baixa(); await puja(); canvi = (await baixa()) || canvi; }
        else { await puja(); canvi = await baixa(); }
        await pujaComp();
        canvi = (await baixaComp()) || canvi;
        // Còpies que m'han enviat i encara no he respost
        try {
          const env = await enviamentsRebuts();
          if (env.map((x) => x.id).join() !== (ui.enviaments || []).map((x) => x.id).join()) { ui.enviaments = env; canvi = true; }
        } catch (x) { /* encara no hi ha la taula d'enviaments */ }
        posaEstat('ok');
        if (canvi && !document.querySelector('#dlg[open]')) render();
        setTimeout(aplicaModeConvidat, 0);
        if (typeof pujaLocals === 'function') setTimeout(pujaLocals, 0);
        if (typeof acceptaAutomatics === 'function') setTimeout(acceptaAutomatics, 0);
      } catch (e) {
        console.warn('Sincronització:', e);
        posaEstat(navigator.onLine ? 'error' : 'offline', e.message || String(e));
      }
    })();
    await ocupat;
    ocupat = null;
    if (repetir) { repetir = false; programa(0); }
  }
  function programa(ms = 700) { clearTimeout(temps); temps = setTimeout(sincronitza, ms); }

  /* ---------- Entrar i sortir ---------- */
  async function demanaCodi(email) {
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) throw error;
  }
  async function entra(email, codi) {
    const { data, error } = await sb.auth.verifyOtp({ email, token: codi, type: 'email' });
    if (error) throw error;
    await canviUsuari(data.user);
    await sincronitza();
  }
  // Tanca la sessió a tots els altres dispositius (aquest continua obert)
  async function surtAltres() {
    if (!sb || !usuari) throw new Error('Cal haver entrat');
    const { error } = await sb.auth.signOut({ scope: 'others' });
    if (error) throw error;
  }
  async function surt() {
    window.__surtDeVeritat = true;
    try { await sb.auth.signOut(); } catch (e) { /* sense connexió: es tanca igualment aquí */ }
    magatzemSessio.removeItem(AUTH);
    usuari = null;
    meta = JSON.parse(JSON.stringify(META0));
    comp = JSON.parse(JSON.stringify(COMP0));
    desa();
    reiniciaDades();
    posaEstat('sense-compte');
  }
  async function canviUsuari(u) {
    if ((u?.id || null) === (usuari?.id || null)) return;
    usuari = u || null;
    if (!usuari) { posaEstat('sense-compte'); return; }
    // Si en aquest dispositiu hi havia les dades d'un altre compte, es comença de nou
    if (meta.usuari && meta.usuari !== usuari.id) {
      meta = JSON.parse(JSON.stringify(META0));
      comp = JSON.parse(JSON.stringify(COMP0));
      reiniciaDades();
    }
    meta.usuari = usuari.id;
    desa();
    programa(0);
  }

  /* ---------- Estat visible ---------- */
  const TEXTOS = {
    'sense-compte': 'Entra amb el teu correu', sync: 'Sincronitzant…', ok: 'Sincronitzat',
    offline: 'Sense connexió', error: 'Error de sincronització',
  };
  function posaEstat(e, d = '') {
    estat = e; detall = d;
    const b = $('#syncBtn');
    if (b) {
      b.hidden = e === 'off' || ui.view === 'entrada';
      b.dataset.estat = e;
      b.querySelector('span').textContent = TEXTOS[e] || '';
      b.title = d || TEXTOS[e] || '';
    }
    avisSessio();
    if (ui.view === 'ajustos') {
      const s = $('#seccioCompte');
      if (s) { s.outerHTML = html(); bind(); }
    }
  }
  // Avís a dalt quan aquest mòbil havia entrat amb el correu però ha perdut la sessió (no rep res del núvol)
  function avisSessio() {
    const perduda = disponible && comprovat && !usuari && Boolean(meta.usuari) && ui.view !== 'entrada';
    let el = $('#avisSessio');
    if (!perduda) { el?.remove(); return; }
    if (el) return;
    el = document.createElement('button');
    el.id = 'avisSessio'; el.type = 'button'; el.className = 'avis-sessio';
    el.innerHTML = '<b>No estàs connectat al teu compte.</b> <span>Toca aquí per tornar a entrar amb el correu.</span>';
    el.addEventListener('click', () => { ui.view = 'entrada'; render(); window.scrollTo(0, 0); });
    $('#main')?.before(el);
  }
  const hora = (iso) => (iso ? new Date(iso).toLocaleString('ca', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

  function html() {
    if (!disponible) {
      return `<div class="section" id="seccioCompte"><h2>Compte</h2>
        <p class="help">La connexió amb el núvol encara no està configurada. De moment, els plans es guarden només en aquest dispositiu.</p></div>`;
    }
    if (!usuari) {
      return `<div class="section" id="seccioCompte"><h2>Compte</h2>
        <p class="help">No has entrat. Els plans es guarden només en aquest dispositiu. Entra amb el teu correu per tenir-los a tots els teus dispositius i poder enviar plans a l'app d'altres persones.</p>
        <button class="btn primary" data-entrada>Entra amb el teu correu</button></div>`;
    }
    const pend = pendents().length;
    return `<div class="section" id="seccioCompte"><h2>Compte</h2>
      <p class="help">Has entrat com a <b>${esc(usuari.email)}</b>${PROVES ? ' · <span class="proves-tag">PROVES</span>' : ''}.<br>
        Estat: <b>${TEXTOS[estat] || '—'}</b> · Darrera actualització: ${hora(meta.ultima)}${pend ? ` · ${pend} canvis per pujar` : ''}
        ${estat === 'error' && detall ? `<br><span class="hint">${esc(detall)}</span>` : ''}</p>
      <div class="grp">
        <button class="btn" id="btnSyncAra">Sincronitza ara</button>
        <button class="btn" id="btnSurt">Surt d'aquest dispositiu</button>
      </div></div>`;
  }
  function bind() {
    $('#btnSyncAra')?.addEventListener('click', () => programa(0));
    $('#btnSurt')?.addEventListener('click', async () => {
      const pend = pendents().length;
      if (!confirm(`Sortir del compte en aquest dispositiu?${pend ? `\n\nAtenció: hi ha ${pend} canvis que encara no s'han pujat al núvol i es perdran.` : '\n\nEls plans són al núvol: els recuperaràs quan tornis a entrar.'}`)) return;
      await surt();
      ui.view = 'entrada'; ui.entrada = { pas: 'correu', email: '' };
      render();
    });
  }

  /* ---------- Arrencada ---------- */
  function inicia() {
    $('#syncBtn')?.addEventListener('click', () => { ui.view = usuari ? 'ajustos' : 'entrada'; render(); window.scrollTo(0, 0); });
    if (!disponible) { posaEstat('off'); return; }
    posaEstat('sense-compte');
    // Qui ja havia entrat abans d'aquesta versió: la sessió es copia també al magatzem gran
    try { const v = localStorage.getItem(AUTH); if (v && v !== window.__authIDB) { window.__authIDB = v; alGran((m) => m.put(v, AUTH)); } } catch (e) { /* res */ }
    try { navigator.storage?.persist?.(); } catch (e) { /* demana al mòbil que no esborri el que guarda l'app */ }
    registra('Arrencada', 'sessió guardada: ' + (magatzemSessio.getItem(AUTH) ? 'sí' : 'no'));
    sb.auth.onAuthStateChange((_ev, sessio) => { registra('Esdeveniment', _ev); setTimeout(() => canviUsuari(sessio?.user || null), 0); });
    sb.auth.getSession().then(async ({ data }) => { await canviUsuari(data.session?.user || null); comprovat = true; avisSessio(); })
      .catch(() => { comprovat = true; avisSessio(); });
    addEventListener('online', () => programa(0));
    addEventListener('offline', () => posaEstat('offline'));
    addEventListener('focus', () => programa(0));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') programa(0); });
    // Comprova canvis (i plans que t'han enviat) cada 20 segons mentre l'app és oberta
    setInterval(() => { if (document.visibilityState === 'visible') programa(0); }, 20000);
  }

  /* ---------- Subscripció al calendari (iPhone, Google…) ---------- */
  // Enllaç privat a tota l'agenda; el «token» es crea la primera vegada i es pot canviar per anul·lar l'antic
  async function enllacCalendari(nou = false) {
    if (!sb || !usuari) throw new Error('Cal haver entrat amb el correu');
    let token = '';
    if (!nou) {
      const { data, error } = await sb.from('calendaris').select('token').eq('propietari', usuari.id).maybeSingle();
      if (error) throw error;
      token = data?.token || '';
    }
    if (!token) {
      const b = crypto.getRandomValues(new Uint8Array(24));
      token = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const { error } = await sb.from('calendaris').upsert({ propietari: usuari.id, token }, { onConflict: 'propietari' });
      if (error) throw error;
    }
    const https = `${cfg.supabaseUrl.replace(/\/$/, '')}/functions/v1/calendari?t=${token}${PROVES ? '&e=proves' : ''}`;
    return { https, webcal: https.replace(/^https:/, 'webcal:') };
  }

  /* ---------- Enllaç per apuntar plans per veu (Siri) ---------- */
  const tokenNou = () => { const b = crypto.getRandomValues(new Uint8Array(24)); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  /* ---------- Documents (magatzem privat de Supabase) ---------- */
  async function pujaDoc(id, blob, tipus, extensio) {
    if (!sb || !usuari) throw new Error('Cal haver entrat amb el correu');
    const ext = String(extensio || (tipus === 'application/pdf' ? 'pdf' : tipus === 'image/png' ? 'png' : 'jpg')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
    const cami = `${usuari.id}/${ENTORN}/${id}.${ext}`;
    const { error } = await sb.storage.from('documents').upload(cami, blob, { contentType: tipus, upsert: true });
    if (error) throw error;
    return cami;
  }
  async function urlDoc(cami, nomDescarrega, segons = 3600) {
    const { data, error } = await sb.storage.from('documents').createSignedUrl(cami, segons, nomDescarrega ? { download: nomDescarrega } : undefined);
    if (error) throw error;
    return data.signedUrl;
  }
  async function esborraDoc(cami) {
    const { error } = await sb.storage.from('documents').remove([cami]);
    if (error) throw error;
  }

  async function enllacVeu(nou = false) {
    if (!sb || !usuari) throw new Error('Cal haver entrat amb el correu');
    const { data, error } = await sb.from('calendaris').select('token,token_veu').eq('propietari', usuari.id).maybeSingle();
    if (error) throw error;
    let tv = nou ? '' : data?.token_veu || '';
    if (!tv) {
      tv = tokenNou();
      const fila = data ? { propietari: usuari.id, token: data.token, token_veu: tv } : { propietari: usuari.id, token: tokenNou(), token_veu: tv };
      const { error: e2 } = await sb.from('calendaris').upsert(fila, { onConflict: 'propietari' });
      if (e2) throw e2;
    }
    return `${cfg.supabaseUrl.replace(/\/$/, '')}/functions/v1/veu?t=${tv}${PROVES ? '&e=proves' : ''}`;
  }

  /* ---------- Persones convidades (només les gestiona l'administrador) ---------- */
  async function esAdmin() {
    if (!sb || !usuari) return false;
    const { data, error } = await sb.rpc('es_admin');
    if (error) return false;   // encara no hi ha la taula a Supabase
    return data === true;
  }
  async function convidats() {
    const { data, error } = await sb.from('convidats').select('email,nom,afegit,mode').order('afegit', { ascending: false });
    if (error) throw error;
    return data || [];
  }
  async function modeConvidat(email, mode) {
    const { error } = await sb.from('convidats').update({ mode }).eq('email', email);
    if (error) throw error;
  }
  // El mode amb què l'administrador ha convidat aquesta persona (només s'aplica si encara no n'ha triat cap)
  let modeMirat = false;
  async function aplicaModeConvidat() {
    if (modeMirat || !usuari || state.ajustos.mode) return;
    modeMirat = true;
    try {
      const { data, error } = await sb.rpc('el_meu_mode');
      if (error || !['galaxia', 'agenda'].includes(data) || state.ajustos.mode) return;
      state.ajustos.mode = data; save();
      if (data === 'agenda' && ui.view === 'inici') ui.view = 'propers';
      if (!document.querySelector('#dlg[open]')) render();
    } catch (e) { /* sense connexió: ja es mirarà un altre cop */ modeMirat = false; }
  }
  async function convida(email, nom = '', mode = 'galaxia') {
    const { error } = await sb.from('convidats').upsert({ email: email.trim().toLowerCase(), nom, mode }, { onConflict: 'email' });
    if (error) throw error;
  }
  async function desconvida(email) {
    const { error } = await sb.from('convidats').delete().eq('email', email);
    if (error) throw error;
  }

  return {
    enllacCalendari, enllacVeu, notesDelNuvol, enviaCopia, enviamentsRebuts, responEnviament, pujaDoc, urlDoc, esborraDoc, esAdmin, convidats, convida, desconvida, modeConvidat,
    disponible,
    usuari: () => usuari,
    // Abans de saber si hi ha sessió: n'hi ha alguna de guardada en aquest dispositiu?
    potserEntrat: () => Boolean(magatzemSessio.getItem(AUTH)),
    haviaEntrat: () => Boolean(meta.usuari),
    avisSessio,
    sessio: async () => (sb ? (await sb.auth.getSession()).data.session?.user?.id || null : null),
    rebuts: () => Object.values(comp.rebuts),
    respostes: (plaId) => Object.entries(comp.enviats).filter(([k]) => k.startsWith(plaId + '|')).map(([k, r]) => ({ email: k.slice(plaId.length + 1), resposta: r })),
    canvi() { if (!aplicant && usuari) { posaEstat('sync'); programa(); } },
    ara: sincronitza,
    demanaCodi, entra, surt, surtAltres, respon, html, bind, inicia,
    pendentsPerPujar: () => (usuari ? pendents().length : 0),
  };
})();

Sync.inicia();
