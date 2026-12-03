// Copyright © 2026 Caelum GmbH, Kenny Looser. Alle Rechte vorbehalten. Landeplatz oneunitedflower.ch (caelum-landeplatz/1).
// Startet das Gesicht. Unity-WebGL: erwartet den Build in <pfad>Build/ (Name = Ordnername des Builds, siehe gesicht/LIESMICH.md).
(function () {
  var g = document.getElementById('gesicht');
  if (!g || g.dataset.art !== 'unity-webgl') return;
  var pfad = g.dataset.pfad, w = g.querySelector('.warten');
  fetch(pfad + 'build.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw r.status; return r.json(); }).then(function (b) {
    var s = document.createElement('script');
    s.src = pfad + 'Build/' + b.name + '.loader.js';
    s.onload = function () {
      var c = document.createElement('canvas'); c.id = 'unity-canvas'; c.tabIndex = -1; g.replaceChildren(c);
      createUnityInstance(c, {
        dataUrl: pfad + 'Build/' + b.data, frameworkUrl: pfad + 'Build/' + b.framework, codeUrl: pfad + 'Build/' + b.code,
        companyName: 'Caelum GmbH', productName: "One United Flower", productVersion: b.version || '1'
      }).catch(function (e) { g.textContent = 'Die Welt konnte nicht starten: ' + e; });
    };
    document.body.appendChild(s);
  }).catch(function () { if (w) w.textContent = 'Die Welt ist noch im Bau.'; });
})();
