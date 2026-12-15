/* ==========================================================================
   Grossesse : alerte "contre-indiqué / déconseillé en grossesse" (site web)
   --------------------------------------------------------------------------
   Adaptation pour la page ord.html des sites Vercel.
   Ajout purement ADDITIF : ne modifie ni ord.js, ni ddi-web.js.
   Lit window.PREGNANCY_DATA (fourni par pregnancy-data.js, chargé avant).
   Pour chaque ligne du tableau d'ordonnance (#ordonnance-table) dont le
   champ .med-input correspond (nom commercial OU DCI) à une molécule
   contre-indiquée ou déconseillée en grossesse (base CRAT grossesse),
   une petite pastille rouge est insérée à côté du champ.
   ========================================================================== */
(function () {
  "use strict";

  const DATA = window.PREGNANCY_DATA;
  if (!DATA || !DATA.danger) {
    console.warn("[PREG] window.PREGNANCY_DATA absent — pregnancy-data.js requis.");
    return;
  }

  const DANGER = DATA.danger;
  const BRANDS = DATA.brands || {};

  const ACC = {
    'À':'A','Â':'A','Ç':'C','É':'E','È':'E','Ê':'E','Ë':'E','Î':'I','Ï':'I',
    'Ô':'O','Ù':'U','Û':'U','Ü':'U','Ä':'A','Ö':'O','Μ':'M','µ':'U',
  };
  function fold(s) {
    s = (s == null ? '' : String(s)).toUpperCase().trim();
    s = s.split('').map((c) => ACC[c] || c).join('');
    return s.replace(/\s+/g, ' ').trim();
  }

  const CAND = new Set(Object.keys(BRANDS));
  Object.keys(DANGER).forEach((k) => CAND.add(k));

  function dangerKeyFor(label) {
    const L = fold(label);
    if (!L) return null;
    if (DANGER[L]) return L;
    let best = '';
    for (const c of CAND) {
      if (c.length > L.length) continue;
      if (L.startsWith(c) && c.length > best.length) {
        const next = L.charAt(c.length);
        if (next === '' || /[\s0-9.\/+()]/.test(next)) best = c;
      }
    }
    if (!best) return null;
    if (DANGER[best]) return best;
    if (BRANDS[best]) return BRANDS[best][0];
    return null;
  }

  const FLAG_CSS =
    '.preg-row-flag{display:inline-flex;align-items:center;gap:3px;margin-left:6px;padding:1px 7px;' +
    'font:700 10px/1.5 "Segoe UI",Inter,system-ui,sans-serif;color:#fff;background:#c2185b;' +
    'border:1px solid #a5124a;border-radius:10px;vertical-align:middle;white-space:nowrap;cursor:help;' +
    'box-shadow:0 1px 3px rgba(0,0,0,.25);} ' +
    '@keyframes preg-pulse{0%,100%{opacity:1}50%{opacity:.5}} ' +
    '.preg-row-flag:hover{animation:preg-pulse 1s ease-in-out infinite;}';
  function ensureStyle() {
    if (document.getElementById('pregnancy-flag-style')) return;
    const st = document.createElement('style');
    st.id = 'pregnancy-flag-style';
    st.textContent = FLAG_CSS;
    document.head.appendChild(st);
  }

  function clearFlags() {
    document.querySelectorAll('.preg-row-flag').forEach((el) => el.remove());
  }

  function injectFlags() {
    clearFlags();
    const table = document.querySelector('#ordonnance-table');
    if (!table) return;
    table.querySelectorAll('tbody .med-input').forEach((input) => {
      const label = input.value.trim();
      if (!label) return;
      const key = dangerKeyFor(label);
      if (!key) return;
      const drec = DANGER[key];
      const el = document.createElement('span');
      el.className = 'preg-row-flag';
      const src = drec && drec.u ? (' ' + drec.u) : '';
      el.title = 'Contre-indiqué ou déconseillé en grossesse (' +
        (drec && drec.n ? drec.n : key) + ')' +
        (drec && drec.r ? ' — ' + drec.r : '') + src +
        (drec && drec.u ? ' — clic pour ouvrir la fiche CRAT' : '');
      el.innerHTML = '<span>🤰</span>!';
      // Clic sur la pastille -> ouvre la fiche CRAT correspondante.
      if (drec && drec.u) {
        el.setAttribute('data-url', drec.u);
        el.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          window.open(drec.u, '_blank', 'noopener');
        });
        el.style.cursor = 'pointer';
      }
      input.parentNode.insertBefore(el, input);
    });
  }

  let lastSig = '';
  function sig() {
    const parts = [];
    const table = document.querySelector('#ordonnance-table');
    if (table) table.querySelectorAll('.med-input').forEach((i) => parts.push(fold(i.value)));
    return parts.sort().join('|') + '#' + (table ? table.querySelectorAll('tr').length : 0);
  }
  function tick() {
    const s = sig();
    if (s !== lastSig) { lastSig = s; injectFlags(); }
  }
  ensureStyle();
  tick();
  setInterval(tick, 900);
})();
