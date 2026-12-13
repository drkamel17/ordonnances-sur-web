/* ==========================================================================
   DDI - Détection des interactions médicamenteuses (site web)
   --------------------------------------------------------------------------
   Adaptation pour la page ord.html du projet ordonnances-sur-web.
   
   - Lit window.DDI_DATA (fourni par ddi-data.js chargé avant ce script).
   - Surveille le tableau d'ordonnance (#ordonnance-table tbody).
   - Affiche un panneau flottant et des alertes "majeures" dans les lignes.
   - État (activé/désactivé) persisté dans localStorage.
   ========================================================================== */
(function () {
  "use strict";

  const DATA = window.DDI_DATA;
  if (!DATA || !DATA.pair) {
    console.warn("[DDI] window.DDI_DATA absent — ddi-data.js requis.");
    return;
  }

  const STORAGE_KEY = "dem_ddi_web_enabled";
  let ddiActive = localStorage.getItem(STORAGE_KEY) !== "false";

  const PAIR = DATA.pair;
  const KEYS = new Set(DATA.keys || []);
  const COMM = DATA.commercial || {};
  const SCII = DATA.scientific || {};
  const SYNO = DATA.synonyms || {};
  const MOLCLASS = DATA.moleculeClass || {};

  /* ---------------- accent folding ---------------- */
  const ACC = {
    'À':'A','Â':'A','Ç':'C','É':'E','È':'E','Ê':'E','Ë':'E','Î':'I','Ï':'I',
    'Ô':'O','Ù':'U','Û':'U','Ü':'U','Ä':'A','Ö':'O','Μ':'M','µ':'U',
  };
  function fold(s) {
    s = (s == null ? '' : String(s)).toUpperCase().trim();
    s = s.split('').map((c) => ACC[c] || c).join('');
    return s.replace(/\s+/g, ' ').trim();
  }

  /* ---------------- marques & résolution ---------------- */
  const BRANDS = new Set();
  (function buildBrands() {
    Object.keys(COMM).forEach((k) => { if (COMM[k].length || (k in KEYS)) BRANDS.add(k); });
    Object.keys(SCII).forEach((k) => { if (SCII[k].length) BRANDS.add(k); });
    Object.keys(SYNO).forEach((k) => { if (SYNO[k].length) BRANDS.add(k); });
    KEYS.forEach((k) => BRANDS.add(k));
  })();

  function resolveLabel(label) {
    const L = fold(label);
    if (!L) return [];
    if (COMM[L]) return COMM[L];
    if (SCII[L]) return SCII[L];
    if (SYNO[L]) return SYNO[L];
    if (KEYS.has(L)) return [L].concat(MOLCLASS[L] || []);
    const BRAND_LIST = Array.from(BRANDS);
    let best = '';
    for (const b of BRAND_LIST) {
      if (b.length > L.length) continue;
      if (b.length > best.length && L.startsWith(b)) {
        const next = L.charAt(b.length);
        if (next === '' || /[\s0-9.\/+()]/.test(next)) best = b;
      }
    }
    if (best) {
      if (COMM[best]) return COMM[best];
      if (SCII[best]) return SCII[best];
      if (SYNO[best]) return SYNO[best];
      if (KEYS.has(best)) return [best].concat(MOLCLASS[best] || []);
    }
    return [];
  }

  /* ---------------- classification ---------------- */
  function severityOf(lvl) {
    const u = lvl.toUpperCase();
    return (u.includes('CI') || u.includes('ASDEC')) ? 'major' : 'moderate';
  }
  function levelLabel(lvl) {
    const u = lvl.toUpperCase();
    if (u.includes('CI')) return 'Contre-indication / association déconseillée';
    if (u.includes('ASDEC')) return 'Association déconseillée / précaution';
    return 'Précaution d’emploi';
  }
  function classifyPair(keysA, keysB) {
    const found = new Map();
    keysA.forEach((ka) => keysB.forEach((kb) => {
      const key = [ka, kb].sort().join('|');
      if (PAIR[key]) found.set(key, PAIR[key]);
    }));
    if (found.size === 0) return { state: 'none' };
    let worst = 'moderate';
    found.forEach((recs) => recs.forEach((r) => { if (severityOf(r.lvl) === 'major') worst = 'major'; }));
    return { state: worst, recs: Array.from(found.values())[0] };
  }

  /* ---------------- rendu ---------------- */
  let panel = null;
  function ensurePanel() {
    if (panel && document.body.contains(panel)) return panel;
    panel = document.createElement('div');
    panel.className = 'ddi-panel';
    panel.innerHTML =
      '<div class="ddi-panel__head">' +
        '<span class="ddi-panel__title">Interactions médicamenteuses</span>' +
        '<button type="button" class="ddi-panel__close" title="Masquer">×</button>' +
      '</div>' +
      '<div class="ddi-panel__body"></div>' +
      '<div class="ddi-panel__foot">Base : Août 2023. ' +
      '<button class="ddi-toggle ' + (ddiActive ? 'ddi-toggle--on' : '') + '">' + 
      (ddiActive ? 'Activé' : 'Désactivé') + '</button></div>';
    document.body.appendChild(panel);
    
    panel.querySelector('.ddi-panel__close').addEventListener('click', () => {
      panel.classList.add('ddi-panel--collapsed');
    });
    panel.querySelector('.ddi-panel__title').addEventListener('click', () => {
      panel.classList.remove('ddi-panel--collapsed');
    });
    panel.querySelector('.ddi-toggle').addEventListener('click', function() {
      ddiActive = !ddiActive;
      localStorage.setItem(STORAGE_KEY, ddiActive);
      this.classList.toggle('ddi-toggle--on', ddiActive);
      this.textContent = ddiActive ? 'Activé' : 'Désactivé';
      if (!ddiActive) {
        document.querySelector('.ddi-panel__body').innerHTML = '<div class="ddi-empty">Désactivé.</div>';
        clearRowFlags();
        document.title = document.title.replace(/ \(.*\)\s*$/, '');
      } else {
        render();
      }
    });
    panel.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.ddi-src-btn');
      if (!btn) return;
      const pg = parseInt(btn.dataset.page, 10);
      let url = '../templates/thesaurus-referentiel-des-interaction-medicamenteuses-aout-2023.pdf';
      if (pg && !isNaN(pg)) url += '#page=' + pg;
      window.open(url, '_blank');
    });
    return panel;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function clearRowFlags() {
    document.querySelectorAll('.ddi-row-flag').forEach(el => el.remove());
  }

  function cardHtml(item) {
    const mols = item.mols.length ? '<div class="ddi-mols">Molécule(s) : ' + esc(item.mols.join(', ')) + '</div>' : '';
    if (item.state === 'na') {
      const reasons = [];
      if (!item.Afound) reasons.push(esc(item.a) + ' non identifié');
      if (!item.Bfound) reasons.push(esc(item.b) + ' non identifié');
      return '<div class="ddi-card ddi-card--na"><span class="ddi-tag">DONNÉES NON DISPONIBLES</span>' +
        '<div class="ddi-pair">' + esc(item.a) + ' <span class="ddi-x">×</span> ' + esc(item.b) + '</div>' + mols +
        '<div class="ddi-row">Impossible de vérifier : ' + reasons.join(' ; ') + '</div></div>';
    }
    if (item.state === 'none') {
      return '<div class="ddi-card ddi-card--none"><span class="ddi-tag">AUCUNE INTERACTION CONNUE</span>' +
        '<div class="ddi-pair">' + esc(item.a) + ' <span class="ddi-x">×</span> ' + esc(item.b) + '</div>' + mols + '</div>';
    }
    const tag = item.state === 'major' ? 'INTERACTION MAJEURE — À ÉVITER' : 'INTERACTION MODÉRÉE — SURVEILLANCE';
    const r = item.recs[0] || {};
    let html = '<div class="ddi-card ddi-card--' + item.state + '"><span class="ddi-tag">' + tag + '</span>' +
      '<div class="ddi-pair">' + esc(item.a) + ' <span class="ddi-x">×</span> ' + esc(item.b) + '</div>' + mols +
      '<div class="ddi-row"><b>Type :</b> ' + esc(item.level) + '</div>';
    if (r.risk) html += '<div class="ddi-row"><b>Risque :</b> ' + esc(r.risk) + '</div>';
    if (r.care) html += '<div class="ddi-row"><b>Recommandation :</b> ' + esc(r.care) + '</div>';
    if (r.pg) html += '<div class="ddi-row ddi-src"><b>Source :</b> p. ' + esc(r.pg) + 
      ' <button type="button" class="ddi-src-btn" data-page="' + esc(r.pg) + '">Ouvrir</button></div>';
    html += '</div>';
    return html;
  }

  function render() {
    if (!ddiActive) return;
    const table = document.querySelector('#ordonnance-table');
    if (!table) return;
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    const meds = [];
    const seenLabel = new Set();
    rows.forEach((row) => {
      const input = row.querySelector('.med-input');
      const label = input ? input.value.trim() : '';
      if (!label) return;
      const lk = fold(label);
      if (seenLabel.has(lk)) return;
      seenLabel.add(lk);
      meds.push({ label, keys: resolveLabel(label) });
    });

    const body = ensurePanel().querySelector('.ddi-panel__body');
    if (meds.length === 0) {
      body.innerHTML = '<div class="ddi-empty">Rien à vérifier.</div>';
      clearRowFlags();
      document.title = document.title.replace(/ \(.*\)\s*$/, '');
      return;
    }

    const items = [];
    const seenPair = new Set();
    for (let i = 0; i < meds.length; i++) {
      for (let j = i + 1; j < meds.length; j++) {
        const A = meds[i], B = meds[j];
        const pkey = [fold(A.label), fold(B.label)].sort().join('||');
        if (seenPair.has(pkey)) continue;
        seenPair.add(pkey);
        const c = classifyPair(A.keys, B.keys);
        items.push({
          a: A.label, b: B.label,
          Afound: A.keys.length > 0, Bfound: B.keys.length > 0,
          mols: A.keys.concat(B.keys).filter((v, idx, arr) => arr.indexOf(v) === idx),
          state: (!A.keys.length || !B.keys.length) ? 'na' : c.state,
          recs: c.recs || [],
          level: c.state === 'major' ? levelLabel((c.recs || [])[0] && (c.recs)[0].lvl) : 'Précaution d’emploi',
        });
      }
    }

    body.innerHTML = items.map(cardHtml).join('');
    const nMajor = items.filter(i => i.state === 'major').length;
    if (nMajor) document.title = document.title.replace(/ \(.*\)\s*$/, '') + ' ⚠ ' + nMajor + ' inter. majeure(s)';
    else document.title = document.title.replace(/ \(.*\)\s*$/, '');

    clearRowFlags();
    const majorPartners = new Map();
    items.forEach(it => {
      if (it.state !== 'major') return;
      const keyA = fold(it.a), keyB = fold(it.b);
      const listA = majorPartners.get(keyA) || [], listB = majorPartners.get(keyB) || [];
      listA.push(it.b); listB.push(it.a);
      majorPartners.set(keyA, listA); majorPartners.set(keyB, listB);
    });
    const flagged = new Set();
    rows.forEach(row => {
      const input = row.querySelector('.med-input');
      if (!input) return;
      const label = input.value.trim();
      const lk = fold(label);
      if (!lk || flagged.has(lk) || !majorPartners.has(lk)) return;
      flagged.add(lk);
      const flag = document.createElement('span');
      flag.className = 'ddi-row-flag';
      flag.title = 'Interaction majeure avec : ' + Array.from(new Set(majorPartners.get(lk))).join(', ');
      flag.textContent = '⚠ Interaction majeure';
      input.parentNode.insertBefore(flag, input);
    });
  }

  let lastSig = '';
  function tick() {
    if (!ddiActive) return;
    const table = document.querySelector('#ordonnance-table');
    if (!table) return;
    const parts = [];
    table.querySelectorAll('.med-input').forEach(inp => parts.push(inp.value.trim()));
    const sig = parts.sort().join('|') + table.querySelectorAll('tr').length;
    if (sig !== lastSig) {
      lastSig = sig;
      render();
    }
  }

  setInterval(tick, 1000);
  const mo = new MutationObserver(tick);
  mo.observe(document.body, { childList: true, subtree: true });
})();
