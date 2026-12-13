/* ==========================================================================
   DDI - Détection des interactions médicamenteuses (site web)
   --------------------------------------------------------------------------
   Adaptation pour la page ord.html du projet ordonnances-sur-web.
   
   Améliorations demandées :
   1. Glissement (Drag & Drop) du panneau par son en-tête.
   2. Fermeture complète du panneau avec un bouton dédié, et un badge flottant
      "⚠️ DDI" pour le rouvrir à tout moment.
   3. Interrupteur d'activation / désactivation (dans le panneau, mémorisé,
      et raccourci Ctrl+Shift+D).
   ========================================================================== */
(function () {
  "use strict";

  const DATA = window.DDI_DATA;
  if (!DATA || !DATA.pair) {
    console.warn("[DDI] window.DDI_DATA absent — ddi-data.js requis.");
    return;
  }

  const STORAGE_KEY = "dem_ddi_web_enabled";
  const CLOSED_KEY = "dem_ddi_web_closed";
  let ddiActive = localStorage.getItem(STORAGE_KEY) !== "false";
  let isClosed = localStorage.getItem(CLOSED_KEY) === "true";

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

  /* ---------------- rendu & UI ---------------- */
  let panel = null;
  let reopenBtn = null;

  function ensureReopenBtn() {
    if (reopenBtn && document.body.contains(reopenBtn)) return reopenBtn;
    reopenBtn = document.createElement('button');
    reopenBtn.type = 'button';
    reopenBtn.className = 'ddi-reopen-btn';
    reopenBtn.innerHTML = '<i class="fas fa-pills"></i> Afficher DDI';
    reopenBtn.title = 'Afficher le panneau des interactions médicamenteuses';
    reopenBtn.style.display = isClosed ? 'flex' : 'none';
    reopenBtn.addEventListener('click', () => {
      isClosed = false;
      localStorage.setItem(CLOSED_KEY, 'false');
      reopenBtn.style.display = 'none';
      if (panel) panel.style.display = 'block';
      render();
    });
    document.body.appendChild(reopenBtn);
    return reopenBtn;
  }

  function ensurePanel() {
    ensureReopenBtn();
    if (panel && document.body.contains(panel)) return panel;
    panel = document.createElement('div');
    panel.className = 'ddi-panel';
    panel.style.display = isClosed ? 'none' : 'block';
    panel.innerHTML =
      '<div class="ddi-panel__head">' +
        '<span class="ddi-panel__title" title="Glisser pour déplacer">Interactions médicamenteuses ☰</span>' +
        '<div style="display:flex; align-items:center; gap:4px;">' +
          '<button type="button" class="ddi-panel__minimize" title="Réduire/Agrandir">_</button>' +
          '<button type="button" class="ddi-panel__close" title="Fermer le panneau">×</button>' +
        '</div>' +
      '</div>' +
      '<div class="ddi-panel__body"></div>' +
      '<div class="ddi-panel__foot">Base : Août 2023. ' +
      '<button class="ddi-toggle ' + (ddiActive ? 'ddi-toggle--on' : '') + '">' + 
      (ddiActive ? 'Désactiver' : 'Activer') + '</button></div>';
    document.body.appendChild(panel);

    // 1) Glissement (Drag & Drop) par l'en-tête
    const head = panel.querySelector('.ddi-panel__head');
    let isDragging = false, startX = 0, startY = 0, initialLeft = 0, initialTop = 0;

    head.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = panel.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;
      panel.style.right = 'auto';
      panel.style.left = initialLeft + 'px';
      panel.style.top = initialTop + 'px';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      panel.style.left = Math.max(0, Math.min(window.innerWidth - 100, initialLeft + dx)) + 'px';
      panel.style.top = Math.max(0, Math.min(window.innerHeight - 50, initialTop + dy)) + 'px';
    });

    document.addEventListener('mouseup', () => { isDragging = false; });

    // 2) Fermeture complète (le badge dans le tableau reste actif)
    panel.querySelector('.ddi-panel__close').addEventListener('click', () => {
      isClosed = true;
      localStorage.setItem(CLOSED_KEY, 'true');
      panel.style.display = 'none';
      if (reopenBtn) reopenBtn.style.display = 'flex';
    });

    // Réduire / Agrandir le corps
    panel.querySelector('.ddi-panel__minimize').addEventListener('click', () => {
      panel.classList.toggle('ddi-panel--collapsed');
    });

    panel.querySelector('.ddi-panel__title').addEventListener('click', () => {
      panel.classList.remove('ddi-panel--collapsed');
    });

    // 3) Interrupteur d'activation / désactivation
    panel.querySelector('.ddi-toggle').addEventListener('click', function() {
      toggleDdi(!ddiActive);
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

  function toggleDdi(state) {
    ddiActive = state;
    localStorage.setItem(STORAGE_KEY, ddiActive);
    const btn = document.querySelector('.ddi-toggle');
    if (btn) {
      btn.classList.toggle('ddi-toggle--on', ddiActive);
      btn.textContent = ddiActive ? 'Désactiver' : 'Activer';
    }
    if (!ddiActive) {
      const body = document.querySelector('.ddi-panel__body');
      if (body) body.innerHTML = '<div class="ddi-empty">DDI désactivé (Ctrl+Shift+D pour activer).</div>';
      clearRowFlags();
      document.title = document.title.replace(/ \(.*\)\s*$/, '');
    } else {
      render();
    }
  }

  // Raccourci clavier global : Ctrl + Shift + D pour activer/désactiver
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
      e.preventDefault();
      toggleDdi(!ddiActive);
    }
  });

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

    // Calcul des paires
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

    const nMajor = items.filter(i => i.state === 'major').length;

    // --- Mise à jour du panneau (seulement si ouvert et DDI activé) ---
    if (!isClosed && ddiActive) {
      const body = ensurePanel().querySelector('.ddi-panel__body');
      if (meds.length === 0) {
        body.innerHTML = '<div class="ddi-empty">Rien à vérifier.</div>';
      } else {
        body.innerHTML = items.map(cardHtml).join('');
      }
    }

    // --- Titre de l'onglet : seulement si DDI activé (le badge reste utile même panneau fermé) ---
    if (ddiActive) {
      if (nMajor) document.title = document.title.replace(/ \(.*\)\s*$/, '') + ' ⚠ ' + nMajor + ' inter. majeure(s)';
      else document.title = document.title.replace(/ \(.*\)\s*$/, '');
    }

    // --- Badge rouge dans le tableau : seulement si DDI activé (même panneau fermé) ---
    clearRowFlags();
    if (!ddiActive) return;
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
    if (!ddiActive) return;   // DDI désactivé = aucun calcul (panneau fermé ou non)
    const table = document.querySelector('#ordonnance-table');
    if (!table) return;
    const parts = [];
    table.querySelectorAll('.med-input').forEach(inp => parts.push(inp.value.trim()));
    const sig = parts.sort().join('|') + table.querySelectorAll('tr').length;
    if (sig !== lastSig) {
      lastSig = sig;
      render();   // met à jour le panneau (s'il est ouvert) et les badges du tableau
    }
  }

  // Initialisation au chargement
  ensureReopenBtn();
  if (!isClosed && ddiActive) {
    ensurePanel();
    tick();
  }

  setInterval(tick, 1000);
  const mo = new MutationObserver(tick);
  mo.observe(document.body, { childList: true, subtree: true });
})();
