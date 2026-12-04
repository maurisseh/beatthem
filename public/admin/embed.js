// Jackpot — Einbettungsmodus für die zentrale Admin-Seite (/admin.html)
// Wird im <head> der bestehenden Editor-Seiten geladen (Quiz-Moderator, Beichten, Spy-Admin).
// Ohne ?embed=… in der Adresse passiert NICHTS – die Seiten laufen wie bisher.
// Mit ?embed=<bereich> blendet /admin/embed.css alles aus, was zur Live-Steuerung gehört.
(function () {
  var params = new URLSearchParams(location.search);
  var mode = params.get('embed');
  if (!mode || window.parent === window) return; // nur, wenn die Seite wirklich in der Admin-Seite steckt

  var root = document.documentElement;
  root.classList.add('embedded');
  root.setAttribute('data-embed', mode);

  var link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/admin/embed.css';
  document.head.appendChild(link);

  // Links sollen das ganze Fenster wechseln, nicht nur den eingebetteten Bereich
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (a && !a.target && a.getAttribute('href').charAt(0) !== '#') a.target = '_top';
  }, true);

  // Bereich wechseln (vom Admin aufgerufen). Quiz-Moderator: 'quiz' = Fragen & Kategorien,
  // 'show' = Spieler + Einstellungen (innere Tabs). Andere Seiten ignorieren das.
  var lastShowTab = 'players'; // im Tab „Show“ zuletzt geöffneter innerer Tab
  window.embedSection = function (section, sub) {
    /* global activeTab */
    var cur = typeof activeTab === 'string' ? activeTab : '';
    if (cur === 'players' || cur === 'settings') lastShowTab = cur;
    root.setAttribute('data-embed', section);
    if (typeof window.switchTab !== 'function') return;
    if (section === 'quiz') window.switchTab('setup');
    else if (section === 'show') window.switchTab(sub === 'settings' || sub === 'players' ? sub : lastShowTab);
    window.scrollTo(0, 0);
  };

  // Sitzung abgelaufen → der Admin-Seite Bescheid geben (zeigt dann ihren eigenen Login)
  window.addEventListener('load', function () {
    var orig = window.onAuthLost;
    window.onAuthLost = function () {
      if (typeof orig === 'function') orig();
      try { window.parent.postMessage({ type: 'jackpot-auth-lost' }, location.origin); } catch (e) { /* egal */ }
    };
    if (root.getAttribute('data-embed') !== 'beichten' && root.getAttribute('data-embed') !== 'spy') {
      window.embedSection(root.getAttribute('data-embed'), params.get('sub'));
    }
    try { window.parent.postMessage({ type: 'jackpot-embed-ready', mode: mode }, location.origin); } catch (e) { /* egal */ }
  });
})();
