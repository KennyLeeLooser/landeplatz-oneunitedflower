// Copyright © 2026 Caelum GmbH, Kenny Looser. Alle Rechte vorbehalten.
// KI-Beitrag (Claude, GB-7), 25.11.2026 / 02.12.2026 – Freigabe durch Kenny Looser offen (GB-8).
// Caelum Atlas Web (CesiumJS + Google Photorealistic 3D Tiles). Erwartet die globale Variable Cesium (Cesium.js vorher laden)
// und ein Element #atlas oder #gesicht (Landeplatz). Ohne ?flug= = Startansicht für Besucher; mit ?flug=kugel|kurz|kreis = Messbahn.
// Versuchsparameter und Protokollzeilen siehe index.html.
(async () => {
  const log = s => console.log(s);
  // Behälter: #atlas (eigene Seite) oder #gesicht (Landeplatz caelum-landeplatz/1, Gesicht „cesium“)
  const behaelter = document.getElementById('atlas') || document.getElementById('gesicht');
  if (!behaelter) return;
  behaelter.classList.add('atlas');
  // atlas-config.json liegt neben dieser Datei (Landeplatz: im Gesicht-Ordner)
  const basis = new URL('.', document.currentScript ? document.currentScript.src : location.href).href;
  const hinweis = text => { let h = behaelter.querySelector('.atlas-hinweis'); if (!h) { h = document.createElement('p'); h.className = 'atlas-hinweis'; behaelter.append(h); } h.textContent = text; };
  if (typeof Cesium === 'undefined') { hinweis('Die Karte konnte nicht geladen werden.'); log('[Atlas U2] Cesium fehlt'); return; }
  const p = Object.fromEntries(new URLSearchParams(location.search));
  // Versuchsparameter nur als endliche Zahl in festen Grenzen (Codex-Prüfung 03.12.: ?bildrate=0 oder Infinity brach den Start)
  const GRENZEN = { bildrate: [1, 240], aufloesung: [0.25, 2], sse: [1, 256], laden: [1, 64], cachemb: [16, 4096], tempo: [0.05, 20],
    warten: [0, 120], bewegtsse: [0, 256], kegel: [0, 1], fovwarten: [0, 10], cullfaktor: [1, 1000], progressiv: [0, 1], geoid: [-200, 200] };
  const zahl = (k, d) => {
    const v = Number(p[k]);
    if (p[k] === undefined || p[k] === '' || !Number.isFinite(v)) return d;
    const g = GRENZEN[k];
    return g ? Math.min(g[1], Math.max(g[0], v)) : v;
  };
  log('[Atlas U2] Start');
  let konfig;
  try { konfig = await (await fetch(basis + 'atlas-config.json', { cache: 'no-store' })).json(); }
  catch (e) { hinweis('Die Karte ist noch nicht eingerichtet.'); log('[Atlas U2] atlas-config.json fehlt'); return; }
  const key = konfig.google && konfig.google.mapTilesKey;
  const s = konfig.start || {};
  const lon = s.laenge ?? 8.5402, lat = s.breite ?? 47.3779;

  // W2b Profil: Handy (Touch, schmal) bekommt den billigen CSS-Himmel statt der Cesium-Atmosphäre (Redmi 20 → 56 Bilder/s in Kugelhöhe).
  // ?profil=pc|handy erzwingt, ?himmel=0|1 überschreibt.
  const handy = p.profil ? p.profil === 'handy' : (matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 600);
  const cesiumHimmel = zahl('himmel', handy ? 0 : 1) !== 0;
  // Gleichzeitige Abrufe je Server (Cesium-Standard 18)
  Cesium.RequestScheduler.requestsByServer['tile.googleapis.com:443'] = zahl('laden', 18);
  const viewer = new Cesium.Viewer(behaelter, {
    globe: false, baseLayer: false, skyAtmosphere: new Cesium.SkyAtmosphere(),
    timeline: false, animation: false, baseLayerPicker: false, geocoder: false, homeButton: false,
    sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
    requestRenderMode: false,
    contextOptions: { webgl: { alpha: !cesiumHimmel } },   // durchsichtig → CSS-Himmel dahinter
  });
  viewer.scene.skyBox.show = true;
  if (!cesiumHimmel) {
    const sc = viewer.scene;
    sc.skyAtmosphere.show = false; sc.skyBox.show = false; sc.sun.show = false; sc.moon.show = false;
    sc.backgroundColor = Cesium.Color.TRANSPARENT;
    // Verlauf nach Kamerahöhe: unter 20 km Taghimmel, über 600 km Weltall (nur CSS, kostet die GPU nichts)
    const hinten = behaelter;
    let letzteStufe = -1;
    sc.preRender.addEventListener(() => {
      const h = viewer.camera.positionCartographic.height;
      const t = Math.min(1, Math.max(0, (Math.log10(Math.max(h, 1)) - Math.log10(2e4)) / (Math.log10(6e5) - Math.log10(2e4))));
      const stufe = Math.round(t * 20); if (stufe === letzteStufe) return; letzteStufe = stufe;
      const mix = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * stufe / 20));
      const oben = mix([92, 145, 214], [6, 10, 24]), unten = mix([196, 220, 240], [28, 44, 84]);
      hinten.style.background = `linear-gradient(to bottom, rgb(${oben}) 0%, rgb(${unten}) 60%, rgb(${unten}) 100%)`;
    });
  }
  // W2b Handy: Standard rechnet Cesium in CSS-Pixeln (Redmi 384×713 → unscharf). ?aufloesung=x → Gerätepixel × x.
  if (p.aufloesung !== undefined) { viewer.useBrowserRecommendedResolution = false; viewer.resolutionScale = zahl('aufloesung', 1); }
  if (p.bildrate !== undefined) viewer.targetFrameRate = zahl('bildrate', 60);
  if (p.fxaa !== undefined) viewer.scene.postProcessStages.fxaa.enabled = zahl('fxaa', 0) !== 0;
  if (p.hdr !== undefined) viewer.scene.highDynamicRange = zahl('hdr', 0) !== 0;
  let tileset;
  try { tileset = await Cesium.Cesium3DTileset.fromUrl('https://tile.googleapis.com/v1/3dtiles/root.json?key=' + encodeURIComponent(key), {
    showCreditsOnScreen: true,
    maximumScreenSpaceError: zahl('sse', 16),
    cacheBytes: zahl('cachemb', 512) * 1024 * 1024,
    preloadFlightDestinations: zahl('vorladen', 1) !== 0,
    dynamicScreenSpaceError: zahl('dynamisch', 1) !== 0,
    foveatedScreenSpaceError: zahl('foveal', 1) !== 0,
    skipLevelOfDetail: zahl('stufenspringen', 0) !== 0,
    // W2c Drehen: Abrufe während der Bewegung aussortieren (Cesium-Standard an, Faktor 60), foveal = Rand gröber laden
    cullRequestsWhileMoving: zahl('cull', 1) !== 0,
    cullRequestsWhileMovingMultiplier: zahl('cullfaktor', 60),
    foveatedConeSize: zahl('kegel', 0.1),
    foveatedTimeDelay: zahl('fovwarten', 0.2),
    progressiveResolutionHeightFraction: zahl('progressiv', 0),
  }); } catch (e) {
    // Netz weg, Schlüssel gesperrt oder Kontingent erschöpft: verständlich melden statt leerer Fläche (Codex-Prüfung 03.12.)
    hinweis('Die Karte ist gerade nicht erreichbar. Bitte später noch einmal versuchen.');
    log('[Atlas U2] Kacheln nicht erreichbar: ' + String(e && e.message || e).split('?')[0]);
    return;
  }
  viewer.scene.primitives.add(tileset);
  // W2c: ?bewegtsse=n → gröbere Detailstufe nur solange sich die Kamera bewegt (Kreis/Drehen), danach zurück auf ?sse.
  // Handy-Standard 32 (Fold2 28.11.: Kachel-Abrufe beim Drehen 579 → 323 bei gleichen 60 Bilder/s); ?bewegtsse=0 schaltet aus.
  const sseRuhe = tileset.maximumScreenSpaceError, sseBewegt = zahl('bewegtsse', handy ? 32 : 0);
  if (sseBewegt > 0) {
    viewer.camera.moveStart.addEventListener(() => { tileset.maximumScreenSpaceError = sseBewegt; });
    viewer.camera.moveEnd.addEventListener(() => { tileset.maximumScreenSpaceError = sseRuhe; });
  }
  log('[Atlas U2] Ladeparameter: CesiumJS ' + Cesium.VERSION + ', SSE ' + tileset.maximumScreenSpaceError + ', gleichzeitig ' +
    Cesium.RequestScheduler.requestsByServer['tile.googleapis.com:443'] + ', Cache ' + zahl('cachemb', 512) + ' MB, Vorladen ' +
    tileset.preloadFlightDestinations + ', dynamisch ' + tileset.dynamicScreenSpaceError + ', foveal ' + tileset.foveatedScreenSpaceError +
    ', Stufen springen ' + tileset.skipLevelOfDetail + ', Kegel ' + tileset.foveatedConeSize + ', Bewegt-SSE ' + (sseBewegt || 'aus') +
    ', Cull ' + tileset.cullRequestsWhileMoving + '×' + tileset.cullRequestsWhileMovingMultiplier + ', progressiv ' + tileset.progressiveResolutionHeightFraction + ', Ansicht ' + innerWidth + '×' + innerHeight +
    ', gerechnet ' + viewer.scene.drawingBufferWidth + '×' + viewer.scene.drawingBufferHeight + ' (DPR ' + devicePixelRatio.toFixed(2) +
    '), Ziel-Bildrate ' + (viewer.targetFrameRate ?? 'frei') + ', FXAA ' + viewer.scene.postProcessStages.fxaa.enabled + ', HDR ' + viewer.scene.highDynamicRange + ', Profil ' + (handy ? 'handy' : 'pc') + ', Himmel ' + (cesiumHimmel ? 'Cesium' : 'CSS'));

  // Zähler: neue Kacheln + offene Abrufe
  let kacheln = 0, offen = 0;
  tileset.tileLoad.addEventListener(() => kacheln++);
  tileset.loadProgress.addEventListener((ausstehend, inArbeit) => { offen = ausstehend + inArbeit; });
  tileset.tileFailed.addEventListener(e => log('[Atlas U2] Ladefehler ' + (e.message || '').split('?')[0]));

  // Flugbahn wie AtlasFlug.cs (Höhe logarithmisch, weich); Kreis um das Ziel
  // Höhen über dem Ellipsoid. Boden Zürich ≈ 408 m ü. M. + Geoid ≈ 48 m → ≈ 456 m Ellipsoidhöhe (S182: Stadtflug lag sonst unter dem Boden).
  const boden = (s.hoehe ?? 408) + zahl('geoid', 48);
  const P = (name, lo, la, h, sek, kreis) => ({ name, lo, la, h, sek, kreis });
  const bahn = p.flug === 'kurz'
    ? [P('start-kugel', lon, lat - 4, 4e6, 0), P('anflug', lon, lat - 0.012, boden + 900, 12)]
    : p.flug === 'kreis'   // W2c: nur Drehen über der Stadt – Stadtblick laden, dann zwei Runden
    ? [P('start-stadt', lon, lat - 0.012, boden + 900, 0), P('laden', lon, lat - 0.012, boden + 900, 15),
       P('kreis-1', lon, lat - 0.012, boden + 500, 16, true), P('kreis-2', lon, lat - 0.012, boden + 500, 16, true)]
    : [P('start-kugel', lon, lat - 4, 4e6, 0), P('europa', lon, lat - 1.2, 4e5, 6), P('schweiz', lon, lat - 0.15, 3e4, 6),
       P('anflug-stadt', lon, lat - 0.012, boden + 900, 8), P('halten', lon, lat - 0.012, boden + 900, 4),
       P('stadtflug', lon + 0.004, lat + 0.012, boden + 300, 12), P('kreis', lon, lat - 0.012, boden + 500, 16, true)];
  const ziele = { 'stadtflug': [lon + 0.006, lat + 0.03] };
  const zielVon = b => ziele[b.name] || [lon, lat];
  const cam = viewer.camera, el = Cesium.Ellipsoid.WGS84;
  const stellen = (lo, la, h, zLo, zLa) => {
    const pos = Cesium.Cartesian3.fromDegrees(lo, la, h);
    const ziel = Cesium.Cartesian3.fromDegrees(zLo, zLa, boden);
    const dir = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(ziel, pos, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const normale = el.geodeticSurfaceNormal(pos, new Cesium.Cartesian3());
    const rechts = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(dir, normale, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const up = Cesium.Cartesian3.cross(rechts, dir, new Cesium.Cartesian3());
    return { pos, dir, up };
  };
  const tempo = Math.max(zahl('tempo', 1), 0.01);
  if (!p.flug) { startansicht(); return; }

  // Startansicht für Besucher (6a, Landeplatz oneunitedflower.ch): Kugel über Europa, Knöpfe fliegen zu den Zielen.
  // Steuerung = Cesium-Standard (Ziehen dreht, Mausrad/Zwei-Finger zoomt). Ziele kommen später aus der Zoomleiter (W3).
  function startansicht() {
    const welt = stellen(lon, lat - 4, 4e6, lon, lat);
    cam.setView({ destination: welt.pos, orientation: { direction: welt.dir, up: welt.up } });
    const leiste = document.createElement('nav');
    leiste.className = 'atlas-leiste';
    const knopf = (text, ziel) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = text;
      b.addEventListener('click', () => {
        const v = stellen(ziel[0], ziel[1], ziel[2], ziel[3], ziel[4]);
        cam.flyTo({ destination: v.pos, orientation: { direction: v.dir, up: v.up }, duration: ziel[5],
          easingFunction: Cesium.EasingFunction.CUBIC_IN_OUT });
      });
      leiste.append(b);
    };
    knopf('Welt', [lon, lat - 4, 4e6, lon, lat, 3]);
    knopf('Zürich', [lon, lat - 0.012, boden + 900, lon, lat, 6]);
    behaelter.append(leiste);
    log('[Atlas U2] Startansicht');
  }
  log('[Atlas Flug] Bahn ' + p.flug + ', ' + (bahn.length - 1) + ' Abschnitte, Tempo ' + tempo + ', Vorladen ' + tileset.preloadFlightDestinations);
  { const v = stellen(bahn[0].lo, bahn[0].la, bahn[0].h, lon, lat); cam.setView({ destination: v.pos, orientation: { direction: v.dir, up: v.up } }); }
  await new Promise(r => setTimeout(r, zahl('warten', 2) * 1000 / tempo));

  // Messung je Abschnitt über postRender
  let m = null; const zus = [];
  viewer.scene.postRender.addEventListener(() => {
    if (!m) return;
    const t = performance.now(); const dt = t - m.letzt; m.letzt = t;
    m.bilder++; if (dt > m.max) m.max = dt; if (dt > 100) m.haenger++;
  });
  const abschnittStart = name => { m = { name, t0: performance.now(), letzt: performance.now(), bilder: 0, max: 0, haenger: 0, k0: kacheln }; };
  const abschnittEnde = () => {
    const sek = (performance.now() - m.t0) / 1000, neu = kacheln - m.k0;
    const geladen = tileset.tilesLoaded ? 100 : Math.round(100 * neu / Math.max(1, neu + offen));
    const z = `${m.name}: ${sek.toFixed(1)} s, Ø ${(m.bilder / sek).toFixed(1)} Bilder/s, längster Frame ${Math.round(m.max)} ms, Hänger>100ms ${m.haenger}, neue Kacheln ${neu}, geladen ${geladen} %`;
    log('[Atlas Flug] Abschnitt ' + z); zus.push(z);
  };
  for (let i = 1; i < bahn.length; i++) {
    const von = bahn[i - 1], nach = bahn[i], dauer = nach.sek / tempo;
    abschnittStart(nach.name);
    const [zLo, zLa] = zielVon(nach);
    if (nach.kreis) {
      // Kreis: eigene Bewegung je Frame (kein flyTo möglich)
      const kos = Math.cos(lat * Math.PI / 180), dx = (von.lo - lon) * kos, dy = von.la - lat;
      const r = Math.hypot(dx, dy), a0 = Math.atan2(dy, dx), t0 = performance.now();
      await new Promise(fertig => {
        const schritt = () => {
          const x = Math.min(1, (performance.now() - t0) / (dauer * 1000)), w = x * x * (3 - 2 * x), a = a0 + w * 2 * Math.PI;
          const h = von.h + (nach.h - von.h) * Math.sin(w * Math.PI);
          const v = stellen(lon + r * Math.cos(a) / kos, lat + r * Math.sin(a), h, lon, lat);
          cam.setView({ destination: v.pos, orientation: { direction: v.dir, up: v.up } });
          x < 1 ? requestAnimationFrame(schritt) : fertig();
        };
        schritt();
      });
    } else if (von.lo === nach.lo && von.la === nach.la && von.h === nach.h) {
      await new Promise(r => setTimeout(r, dauer * 1000));
    } else {
      // flyTo: Cesium lädt das Flugziel vor (preloadFlightDestinations), maximumHeight verhindert den hohen Bogen
      const v = stellen(nach.lo, nach.la, nach.h, zLo, zLa);
      await new Promise(r => cam.flyTo({ destination: v.pos, orientation: { direction: v.dir, up: v.up }, duration: dauer,
        maximumHeight: Math.max(von.h, nach.h), easingFunction: Cesium.EasingFunction.CUBIC_IN_OUT, complete: r, cancel: r }));
    }
    abschnittEnde();
  }
  m = null;
  log('[Atlas Flug] ENDE\n' + zus.join('\n'));
})();
