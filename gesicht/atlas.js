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
  const p = Object.fromEntries(new URLSearchParams(location.search));
  const original = p.ansicht === 'original';
  const messflug = !original && p.flug;
  const auswahl = { land: 'CH', stufe: 0 };
  // G3a/G3b 05.12.2026: anonyme Besuchswerte an atlas-api.caelum.one – nur mit "messung": true in atlas-config.json, ohne Ort,
  // ohne Kennung, einmal je Besuch (nach 30 s oder beim Verlassen). Der Worker speichert nur bei MESSUNG = "an".
  const besuch = { t0: performance.now(), api: '', messen: false, sprossen: new Set(), kontextverlust: 0, ruht: false,
    kacheln: 0, ersteKachelMs: null, geladenMs: null, bilder: [], gesendet: false, webgl2: false, sprache: 'de', handy: false };
  const besuchSenden = () => {
    if (besuch.gesendet || !besuch.messen || !besuch.api || messflug) return;
    besuch.gesendet = true;
    const b = [...besuch.bilder].sort((x, y) => x - y);
    const daten = { profil: besuch.handy ? 'handy' : 'pc', ansicht: original ? 'original' : 'interpretation', sprache: besuch.sprache,
      webgl2: besuch.webgl2, fps: b.length ? b[b.length >> 1] : null, ersteKachelMs: besuch.ersteKachelMs, geladenMs: besuch.geladenMs,
      kacheln: besuch.kacheln, sprossen: [...besuch.sprossen], kontextverlust: besuch.kontextverlust, ruht: besuch.ruht };
    // Ohne Content-Type = einfache Anfrage (kein CORS-Vorabruf); keepalive überlebt das Schliessen der Seite
    try { fetch(besuch.api + '/messung', { method: 'POST', body: JSON.stringify(daten), keepalive: true }).catch(() => {}); } catch {}
    log('[Atlas U2] Besuchswerte gesendet');
  };
  addEventListener('pagehide', besuchSenden);
  setTimeout(besuchSenden, 30000);
  const hinweis = (text, sichtbar = !original) => { if (!sichtbar) return; let h = behaelter.querySelector('.atlas-hinweis'); if (!h) { h = document.createElement('p'); h.className = 'atlas-hinweis'; behaelter.append(h); } h.textContent = text; };
  // G4c: Fehlertext ohne Schlüssel; Kontingent leer = HTTP 429 bzw. Google „RESOURCE_EXHAUSTED“/„quota“ (Cesium RequestErrorEvent)
  const fehlerText = e => (e === undefined || e === null ? '' : String(e.message || e) +
    (e.statusCode ? ' (HTTP ' + e.statusCode + ')' : '')).replace(/key=[^&\s"']+/g, 'key=…').slice(0, 300);
  const kontingentLeer = e => !!e && (e.statusCode === 429 || /Status Code: 429|RESOURCE_EXHAUSTED|quota/i.test(
    String(e.message || '') + ' ' + String(e) + ' ' + (typeof e.response === 'string' ? e.response : '')));
  if (typeof Cesium === 'undefined') { hinweis('Die Karte konnte nicht geladen werden.'); log('[Atlas U2] Cesium fehlt'); return; }
  // Versuchsparameter nur als endliche Zahl in festen Grenzen (Codex-Prüfung 03.12.: ?bildrate=0 oder Infinity brach den Start)
  const GRENZEN = { bildrate: [1, 240], aufloesung: [0.25, 2], sse: [1, 256], laden: [1, 64], cachemb: [16, 4096], tempo: [0.05, 20],
    warten: [0, 120], bewegtsse: [0, 256], kegel: [0, 1], fovwarten: [0, 10], cullfaktor: [1, 1000], progressiv: [0, 1], geoid: [-200, 200], schatten: [0, 1] };
  const zahl = (k, d) => {
    const v = Number(p[k]);
    if (p[k] === undefined || p[k] === '' || !Number.isFinite(v)) return d;
    const g = GRENZEN[k];
    return g ? Math.min(g[1], Math.max(g[0], v)) : v;
  };
  // D1b 05.12.2026: der ganze Aufbau als Funktion – nach einem WebGL-Kontextverlust baut sie den Viewer mit der gemerkten Kamera neu.
  const aufbauen = async kamera => {
  log(kamera ? '[Atlas U2] Neustart nach Kontextverlust' : '[Atlas U2] Start');
  let konfig;
  try { konfig = await (await fetch(basis + 'atlas-config.json', { cache: 'no-store' })).json(); }
  catch (e) { hinweis('Die Karte ist noch nicht eingerichtet.'); log('[Atlas U2] atlas-config.json fehlt'); return; }
  const key = konfig.google && konfig.google.mapTilesKey;
  const s = konfig.start || {};
  const lon = s.laenge ?? 8.5402, lat = s.breite ?? 47.3779;
  // Texte früh laden: der Hinweis beim Kontextverlust braucht sie schon vor der Startansicht
  let texte = {};
  try { texte = await (await fetch(basis + 'texte.json')).json(); } catch {}
  const sprache = p.sprache || document.documentElement.lang || 'de';
  const t = k => texte[k]?.[sprache] || texte[k]?.de || k;
  besuch.api = typeof konfig.api === 'string' && /^https:\/\//.test(konfig.api) ? konfig.api.replace(/\/+$/, '') : '';
  // Widerspruch per Browser-Signal (Datenschutzerklärung caelum.one, Abschnitt 11): GPC oder Do Not Track → keine Messwerte
  besuch.messen = konfig.messung === true && navigator.globalPrivacyControl !== true && navigator.doNotTrack !== '1';
  besuch.sprache = sprache;
  // G4 eigene Kostenbremse (atlas-api.caelum.one): schon jetzt fragen, solange der Hauptfaden frei ist – der Viewer-Aufbau blockiert
  // ihn sonst länger als die Wartezeit (Prüfung 05.12.: „zu“ wurde dadurch übergangen). Antwortet sie nicht in 4 s, lädt die Karte
  // trotzdem (die Bremse schützt vor Kosten, darf die Karte aber nicht lahmlegen). Messbahnen und lokale Tests haben kein "api".
  const bremse = besuch.api && !messflug
    ? fetch(besuch.api + '/start', { method: 'POST', signal: AbortSignal.timeout(4000) })
        .then(async r => (r.ok ? (await r.json()).frei !== false : true))
        .catch(e => { log('[Atlas U2] Bremse nicht erreichbar, lade trotzdem: ' + fehlerText(e)); return true; })
    : Promise.resolve(true);

  // W2b Profil: Handy (Touch, schmal) bekommt den billigen CSS-Himmel statt der Cesium-Atmosphäre (Redmi 20 → 56 Bilder/s in Kugelhöhe).
  // ?profil=pc|handy erzwingt, ?himmel=0|1 überschreibt.
  const handy = p.profil ? p.profil === 'handy' : (matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 600);
  besuch.handy = handy;
  const cesiumHimmel = zahl('himmel', handy ? 0 : 1) !== 0;
  // Gleichzeitige Abrufe je Server (Cesium-Standard 18)
  Cesium.RequestScheduler.requestsByServer['tile.googleapis.com:443'] = zahl('laden', 18);
  const kinder = new Set(behaelter.children);
  let viewer;
  try { viewer = new Cesium.Viewer(behaelter, {
    globe: false, baseLayer: false, skyAtmosphere: new Cesium.SkyAtmosphere(),
    timeline: false, animation: false, baseLayerPicker: false, geocoder: false, homeButton: false,
    sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
    requestRenderMode: false, showRenderLoopErrors: !original,
    contextOptions: { webgl: { alpha: !cesiumHimmel } },   // durchsichtig → CSS-Himmel dahinter
  }); } catch (e) {
    for (const kind of [...behaelter.children]) if (!kinder.has(kind)) kind.remove();
    if (!/WebGL|Error constructing CesiumWidget/i.test(String(e))) throw e;
    hinweis(t('hinweis.webgl'));
    return;
  }
  viewer.scene.skyBox.show = true;

  // D1b: WebGL-Kontextverlust (Tabwechsel, Fenstergrösse, Speichermangel am Handy). Cesium rendert sonst weiter und zeigt
  // „Fragment shader failed to compile. Compile log: null“ als Fehlerdialog, bis neu geladen wird. Stattdessen: eigene Meldung,
  // Cesium-Dialog unterdrücken, Viewer bei „restored“ bzw. nach 2 s mit derselben Kamera neu aufbauen (Messbahnen: nur melden).
  let kontextWeg = false;
  const fehlerPanel = viewer.cesiumWidget.showErrorPanel.bind(viewer.cesiumWidget);
  viewer.cesiumWidget.showErrorPanel = (titel, nachricht, fehler) => {
    const gl = viewer.scene && viewer.scene.context && viewer.scene.context._gl;
    if (kontextWeg || (gl && gl.isContextLost && gl.isContextLost())) { log('[Atlas U2] Cesium-Fehler nach Kontextverlust unterdrückt: ' + titel); return; }
    fehlerPanel(titel, nachricht, fehler);
  };
  viewer.canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    if (kontextWeg) return;
    kontextWeg = true;
    besuch.kontextverlust++;
    const c = viewer.camera;
    const gemerkt = { pos: Cesium.Cartesian3.clone(c.positionWC), dir: Cesium.Cartesian3.clone(c.directionWC), up: Cesium.Cartesian3.clone(c.upWC) };
    viewer.useDefaultRenderLoop = false;
    hinweis(t('hinweis.grafik'), true);
    log('[Atlas U2] WebGL-Kontext verloren');
    if (messflug) return;   // Messbahn: Werte wären nach dem Neustart nicht vergleichbar
    let fertig = false, uhr;
    const neustart = () => {
      if (fertig) return; fertig = true; clearTimeout(uhr);
      try { viewer.destroy(); } catch {}
      behaelter.querySelectorAll('.atlas-leiste, .atlas-menue, .atlas-status, .atlas-rennen-tafel, .atlas-rennen-mitte, .atlas-rennen-hilfe').forEach(x => x.remove());
      aufbauen(gemerkt);
    };
    viewer.canvas.addEventListener('webglcontextrestored', neustart, { once: true });
    uhr = setTimeout(neustart, 2000);
  }, false);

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
  besuch.webgl2 = !!viewer.scene.context.webgl2;
  // Bilder/s je Sekunde in den ersten 30 s (für die Besuchswerte; Median beim Senden)
  if (!kamera) { let n = 0, sek = performance.now();
    const zaehlen = () => { n++; const jetzt = performance.now();
      if (jetzt - sek >= 1000) { besuch.bilder.push(Math.round(n * 1000 / (jetzt - sek))); n = 0; sek = jetzt; }
      if (jetzt - besuch.t0 > 30000) viewer.scene.postRender.removeEventListener(zaehlen); };
    viewer.scene.postRender.addEventListener(zaehlen); }
  if (!(await bremse)) { besuch.ruht = true; hinweis(t('hinweis.ruht'), true); log('[Atlas U2] Bremse: Grenze erreicht, keine Google-Abrufe'); return; }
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
    // G4c 05.12.2026: Kontingent leer (429/RESOURCE_EXHAUSTED) → „ruht für heute“, auch in ?ansicht=original
    const leer = kontingentLeer(e);
    if (leer) besuch.ruht = true;
    hinweis(t(leer ? 'hinweis.ruht' : 'hinweis.netz'), true);
    log('[Atlas U2] Kacheln nicht erreichbar' + (leer ? ' (Kontingent leer)' : '') + ': ' + fehlerText(e));
    return;
  }
  if (kontextWeg) { tileset.destroy(); return; }
  viewer.scene.primitives.add(tileset);
  if (kamera) { const h = behaelter.querySelector('.atlas-hinweis'); if (h) h.remove(); }   // Neustart geglückt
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
  tileset.tileLoad.addEventListener(() => {
    kacheln++; besuch.kacheln++;
    if (besuch.ersteKachelMs === null) besuch.ersteKachelMs = Math.round(performance.now() - besuch.t0);
  });
  tileset.allTilesLoaded.addEventListener(() => { if (besuch.geladenMs === null) besuch.geladenMs = Math.round(performance.now() - besuch.t0); });
  tileset.loadProgress.addEventListener((ausstehend, inArbeit) => { offen = ausstehend + inArbeit; });
  // G4c: Läuft das Kontingent während des Besuchs leer, liefern die Kachelabrufe 429 → einmal dieselbe Meldung zeigen
  let ruhtGemeldet = false;
  let ladefehlerStumm = 0;
  tileset.tileFailed.addEventListener(e => {
    // Nach „Kontingent leer“ nicht jede weitere Kachel einzeln loggen (Prüfung 05.12.: 57 gleiche Zeilen), nur zählen
    if (ruhtGemeldet && kontingentLeer(e)) { if (++ladefehlerStumm % 50 === 0) log('[Atlas U2] weitere Ladefehler 429: ' + ladefehlerStumm); return; }
    log('[Atlas U2] Ladefehler ' + fehlerText(e));
    if (!ruhtGemeldet && kontingentLeer(e)) { ruhtGemeldet = true; besuch.ruht = true; hinweis(t('hinweis.ruht'), true); log('[Atlas U2] Kontingent leer'); }
  });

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
  if (!messflug) { await startansicht(); return; }

  // Startansicht für Besucher (6a, Landeplatz oneunitedflower.ch): Kugel über Europa, Knöpfe fliegen zu den Zielen.
  // Steuerung = Cesium-Standard (Ziehen dreht, Mausrad/Zwei-Finger zoomt). Ziele kommen später aus der Zoomleiter (W3).
  async function startansicht() {
    const welt = stellen(lon, lat - 4, 4e6, lon, lat);
    if (kamera) cam.setView({ destination: kamera.pos, orientation: { direction: kamera.dir, up: kamera.up } });   // D1b: Blick wie vor dem Verlust
    else cam.setView({ destination: welt.pos, orientation: { direction: welt.dir, up: welt.up } });
    if (original) return;
    let orte;
    try { const r = await fetch(basis + 'orte.json'); if (!r.ok) throw Error(); orte = await r.json(); }
    catch { hinweis('Die Länderauswahl konnte nicht geladen werden.'); return; }
    if (kontextWeg) return;
    const namen = new Intl.DisplayNames([sprache], { type: 'region' });
    // D1a: Intl kennt die X-Gebiete nicht (XC, XG, XS) und gibt dann das Kürzel selbst zurück → texte.json „land.XX“, sonst Name aus orte.json
    const landname = o => {
      let n; try { n = namen.of(o.c); } catch {}
      if (n && n !== o.c) return n;
      return texte['land.' + o.c] ? t('land.' + o.c) : (o.t?.[sprache] || o.n);
    };
    orte.sort((a, b) => landname(a).localeCompare(landname(b), 'de'));
    let ort = orte.find(o => o.c === auswahl.land) || orte[0];
    let { stufe } = auswahl;
    let modell, anfrage = 0;
    const miniaturen = () => fetch(basis + 'miniaturen/index.json').then(async r => {
      if (!r.ok) throw Error();
      return r.json();
    });
    const stadtname = () => ort.stadt?.t?.[sprache] || ort.stadt?.n || landname(ort);
    const leiste = document.createElement('nav'); leiste.className = 'atlas-leiste'; leiste.setAttribute('aria-label', 'Zoomleiter');
    const status = document.createElement('p'); status.className = 'atlas-status'; status.setAttribute('role', 'status');
    const panel = document.createElement('section'); panel.className = 'atlas-menue'; panel.hidden = true; panel.id = 'atlas-orte';
    const suche = document.createElement('input'); suche.type = 'search'; suche.placeholder = 'Land oder Hauptstadt suchen'; suche.setAttribute('aria-label', suche.placeholder);
    const liste = document.createElement('div'); liste.className = 'atlas-ortsliste'; panel.append(suche, liste);
    const buttons = new Map();
    const mitteLand = () => {
      const hit = cam.pickEllipsoid(new Cesium.Cartesian2(viewer.canvas.clientWidth / 2, viewer.canvas.clientHeight / 2), el);
      if (!hit) return;
      const c = el.cartesianToCartographic(hit), x = Cesium.Math.toDegrees(c.longitude) * 100, y = Cesium.Math.toDegrees(c.latitude) * 100;
      const enthaelt = ring => { let innen = false; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) innen = !innen;
      } return innen; };
      const land = orte.find(o => o.p.some(enthaelt)); if (land) ort = land;
    };
    const stufeSetzen = n => {
      stufe = n;
      auswahl.stufe = n;
      if (n > 0) besuch.sprossen.add(n);   // nur welche Sprosse, nie wo
      auswahl.land = ort.c;
      for (const [wert, button] of buttons) button.setAttribute('aria-pressed', String(wert === n));
      status.textContent = n === 0 ? t('leiter.kugel') : landname(ort) + (n <= 2 && ort.stadt ? ' › ' + stadtname() : '');
    };
    // Licht der Miniatur (05.12.2026): Ohne Kacheln sah man Weltall, Sterne und die Sonne (je nach Uhrzeit unter dem Modell),
    // das Modell wirkte flach und hell. Solange die Miniatur steht: Taghimmel als Hintergrund, feste Nachmittagssonne aus
    // Südwest (unabhängig von der Uhrzeit), weniger Glanz, am PC weiche Schatten. Beim Verlassen alles zurück.
    let szeneVorher;
    const miniaturLicht = (enu) => {
      const sc = viewer.scene;
      if (!szeneVorher) szeneVorher = { light: sc.light, bg: Cesium.Color.clone(sc.backgroundColor), sky: sc.skyBox && sc.skyBox.show,
        atm: sc.skyAtmosphere && sc.skyAtmosphere.show, sonne: sc.sun && sc.sun.show, mond: sc.moon && sc.moon.show, schatten: viewer.shadows };
      if (sc.skyBox) sc.skyBox.show = false;
      if (sc.skyAtmosphere) sc.skyAtmosphere.show = false;
      if (sc.sun) sc.sun.show = false;
      if (sc.moon) sc.moon.show = false;
      sc.backgroundColor = Cesium.Color.fromBytes(172, 204, 232, 255);
      // Licht fällt von Südwest, 40° über dem Horizont, Richtung Nordost nach unten (ENU → Welt)
      const enuRichtung = Cesium.Cartesian3.normalize(new Cesium.Cartesian3(0.55, 0.6, -0.58), new Cesium.Cartesian3());
      const richtung = Cesium.Matrix4.multiplyByPointAsVector(enu, enuRichtung, new Cesium.Cartesian3());
      sc.light = new Cesium.DirectionalLight({ direction: Cesium.Cartesian3.normalize(richtung, richtung),
        color: Cesium.Color.fromBytes(255, 244, 226), intensity: 1.5 });
      if (zahl('schatten', handy ? 0 : 1) !== 0) {
        viewer.shadows = true;
        sc.shadowMap.softShadows = true;
        sc.shadowMap.darkness = 0.45;
        sc.shadowMap.maximumDistance = 3500;   // Modell ~2,1 × 1,3 km in Weltmetern, Kamera 2 km entfernt
        sc.shadowMap.size = 4096;              // 2048 gibt auf der flachen Wiese Streifen (Schattenakne)
        // Akne trotzdem: Versatz für Modelle erhöhen (Cesium-intern, fehlt die Eigenschaft, bleibt der Standard)
        const bias = sc.shadowMap._primitiveBias;
        if (bias) { bias.normalOffsetScale = 40; bias.depthBias = 0.002; }
      }
    };
    const miniaturLichtAus = () => {
      if (!szeneVorher) return;
      const sc = viewer.scene, v = szeneVorher; szeneVorher = undefined;
      sc.light = v.light; sc.backgroundColor = v.bg; viewer.shadows = v.schatten;
      if (sc.skyBox) sc.skyBox.show = v.sky;
      if (sc.skyAtmosphere) sc.skyAtmosphere.show = v.atm;
      if (sc.sun) sc.sun.show = v.sonne;
      if (sc.moon) sc.moon.show = v.mond;
    };
    // G2c RC-Rennen (06.12.2026): wie in Unity ein Knopf „RC-Rennen“, sobald die offene Miniatur eine <id>.rennen.json hat.
    // rennen.js (Kern + Cesium-Ansicht) wird erst beim ersten Klick geladen. ?rennen=1 startet sofort, ?autopilot=1 fährt selbst (Prüfung).
    let rennKnopf, rennen, rennOrt;   // rennOrt: { id, enu, daten } der offenen Miniatur
    const rennKnopfZeigen = () => {
      if (!rennKnopf) return;
      rennKnopf.hidden = !(rennOrt && rennOrt.daten);
      const text = t(rennen ? 'rennen.ende' : 'rennen.start');
      rennKnopf.textContent = text; rennKnopf.title = text; rennKnopf.setAttribute('aria-label', text);
      rennKnopf.setAttribute('aria-pressed', String(!!rennen));
      behaelter.classList.toggle('atlas-rennt', !!rennen);   // schmal: Leiste bis auf „Rennen beenden“ ausblenden (Lenkzone rechts)
    };
    const rennenSkript = () => window.AtlasRennen ? Promise.resolve(window.AtlasRennen) : new Promise((ok, nein) => {
      const s = document.createElement('script'); s.src = basis + 'rennen.js';
      s.onload = () => window.AtlasRennen ? ok(window.AtlasRennen) : nein(Error('AtlasRennen fehlt')); s.onerror = () => nein(Error('rennen.js nicht geladen'));
      document.head.append(s);
    });
    const ueberblick = enu => {
      cam.cancelFlight();
      // Blick von Süden auf die Mitte des Altstadtmodells, in Metern relativ zum Zytglogge.
      const ziel = Cesium.Matrix4.multiplyByPoint(enu, new Cesium.Cartesian3(330, 20, 0), new Cesium.Cartesian3());
      cam.lookAt(ziel, new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-48), 2050));
      cam.lookAtTransform(Cesium.Matrix4.IDENTITY);
    };
    const rennenAus = (zurueck = false) => {
      if (rennen) { rennen.beenden(); rennen = undefined; log('[Atlas G2c] Rennen beendet'); if (zurueck && rennOrt) ueberblick(rennOrt.enu); }
      rennKnopfZeigen();
    };
    const rennenAn = async () => {
      if (rennen || !rennOrt || !rennOrt.daten) return;
      const ortJetzt = rennOrt;
      try {
        const R = await rennenSkript();
        if (rennen || rennOrt !== ortJetzt || kontextWeg) return;
        const strecke = R.Strecke.lesen(ortJetzt.daten);
        rennen = R.ansicht({ Cesium, viewer, enu: ortJetzt.enu, strecke, behaelter, t, handy, schluessel: ortJetzt.id, autopilot: p.autopilot === '1' });
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // Leertaste = Bremse, nicht der Knopf
        log('[Atlas G2c] Rennen gestartet: ' + strecke.name + ', ' + Math.round(strecke.laenge) + ' m, ' + strecke.runden + ' Runden');
      } catch (e) { log('[Atlas G2c] Rennen nicht verfügbar: ' + fehlerText(e)); }
      rennKnopfZeigen();
    };
    const miniaturAus = () => {
      rennenAus(); rennOrt = undefined; rennKnopfZeigen();
      anfrage++;
      if (modell) viewer.scene.primitives.remove(modell);
      modell = undefined;
      miniaturLichtAus();
      tileset.show = true;
    };
    const miniaturAn = async (kameraBehalten = false) => {
      const auftrag = ++anfrage;
      const aktuell = () => !kontextWeg && auftrag === anfrage;
      const fehlt = () => {
        if (!aktuell()) return;
        miniaturAus();
        if (stufe === 1) stufeSetzen(2);
        status.textContent = t('hinweis.miniatur').replace('{0}', () => stadtname());
      };
      try {
        const id = (await miniaturen())[ort.c];
        if (!aktuell()) return;
        if (!id) { fehlt(); return; }
        const pfad = basis + 'miniaturen/' + id;
        const antwort = await fetch(pfad + '.geo.json');
        if (!antwort.ok) throw Error();
        const { ursprung, massstab } = await antwort.json();
        if (!aktuell()) return;
        const anker = Cesium.Cartesian3.fromDegrees(ursprung.lon, ursprung.lat, ursprung.hoehe);
        const enu = Cesium.Transforms.eastNorthUpToFixedFrame(anker);
        const modelMatrix = Cesium.Matrix4.multiplyByUniformScale(enu, massstab, new Cesium.Matrix4());
        // Nur Y-up zu Z-up umrechnen. Die glTF-Vorwärtsachse darf ENU nicht zusätzlich drehen.
        const geladen = await Cesium.Model.fromGltfAsync({ url: pfad + '.glb', modelMatrix, forwardAxis: Cesium.Axis.X,
          shadows: Cesium.ShadowMode.ENABLED });
        if (!aktuell()) { geladen.destroy(); return; }
        // Weniger Umgebungsglanz: diffus voll, Spiegelung gedämpft (sonst wirken Dächer und Wiese ausgewaschen)
        if (geladen.imageBasedLighting) geladen.imageBasedLighting.imageBasedLightingFactor = new Cesium.Cartesian2(0.8, 0.25);
        modell = viewer.scene.primitives.add(geladen);
        modell.errorEvent.addEventListener(fehlt);
        modell.readyEvent.addEventListener(() => {
          if (!aktuell()) return;
          tileset.show = false;
          miniaturLicht(enu);
          stufeSetzen(1);
          // G2c: Rennstrecke dieser Miniatur (fehlt sie, bleibt der Knopf verborgen)
          const ortJetzt = rennOrt = { id, enu, daten: null };
          fetch(pfad + '.rennen.json').then(r => r.ok ? r.json() : null).then(d => {
            if (rennOrt !== ortJetzt || !d) return;
            ortJetzt.daten = d; rennKnopfZeigen();
            if (p.rennen === '1') void rennenAn();
          }).catch(() => {});
          if (kameraBehalten) return;
          ueberblick(enu);
        });
      } catch { fehlt(); }
    };
    const fliegen = (n, auswahl = false) => {
      if (n === 1 && stufe === 1) return;
      miniaturAus();
      if (n === 1) { void miniaturAn(); return; }
      if (!auswahl && (n === 2 || n === 3) && stufe !== 1) mitteLand();
      stufeSetzen(n);
      if (n === 0) { cam.flyTo({ destination: welt.pos, orientation: { direction: welt.dir, up: welt.up }, duration: 2 }); return; }
      if (n === 3 || !ort.stadt) {
        const [w, s, e, norden] = ort.box;
        cam.flyTo({ destination: Cesium.Rectangle.fromDegrees(w, s, e, norden), duration: 2 });
        if (n === 2) status.textContent += ' · Keine Hauptstadt hinterlegt';
      } else {
        // Senkrechter Stadtblick mit Abstand: keine angenommene Bodenhöhe anderer Hauptstädte.
        cam.flyTo({ destination: Cesium.Cartesian3.fromDegrees(ort.stadt.lon, ort.stadt.lat, 15000),
          orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 }, duration: 3 });
      }
    };
    const knopf = (text, titel, aktion) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.title = titel; b.setAttribute('aria-label', titel);
      b.addEventListener('click', aktion); leiste.append(b); return b;
    };
    knopf('Z\u00fcrich', 'Z\u00fcrich', () => {
      miniaturAus();
      ort = orte.find(o => o.c === 'CH') || ort;
      stufeSetzen(2);
      const v = stellen(lon, lat - 0.012, boden + 900, lon, lat);
      cam.flyTo({ destination: v.pos, orientation: { direction: v.dir, up: v.up }, duration: 6, easingFunction: Cesium.EasingFunction.CUBIC_IN_OUT });
    });
    const menue = knopf('Menü', 'Länder und Städte', () => { panel.hidden = !panel.hidden; menue.setAttribute('aria-expanded', String(!panel.hidden)); if (!panel.hidden) suche.focus(); });
    menue.setAttribute('aria-expanded', 'false'); menue.setAttribute('aria-controls', panel.id);
    knopf('+', 'Näher', () => fliegen(stufe === 0 ? 3 : stufe === 3 ? 2 : 1));
    for (const [n, text, titel] of [[1, '1', t('leiter.miniatur')], [2, '2', t('leiter.stadt')], [3, '3', t('leiter.land')], [0, '\u25cf', t('leiter.kugel')]]) {
      const b = knopf(text, titel, () => fliegen(n)); buttons.set(n, b);
    }
    knopf('−', 'Weiter weg', () => fliegen(stufe === 1 ? 2 : stufe === 2 ? 3 : 0));
    rennKnopf = knopf(t('rennen.start'), t('rennen.start'), () => { if (rennen) rennenAus(true); else void rennenAn(); });
    rennKnopf.classList.add('atlas-rennen-knopf'); rennKnopfZeigen();
    const anzeigen = () => {
      liste.replaceChildren(); const q = suche.value.trim().toLocaleLowerCase('de');
      for (const o of orte) {
        const text = landname(o) + (o.stadt ? ' · ' + (o.stadt.t?.[sprache] || o.stadt.n) : '');
        if (q && !(text + ' ' + o.c + ' ' + o.n).toLocaleLowerCase('de').includes(q)) continue;
        const b = document.createElement('button'); b.type = 'button'; b.textContent = text;
        b.addEventListener('click', () => { ort = o; panel.hidden = true; menue.setAttribute('aria-expanded', 'false'); menue.focus(); fliegen(stufe === 2 ? 2 : 3, true); }); liste.append(b);
      }
      if (!liste.childElementCount) liste.textContent = 'Keine Treffer';
    };
    suche.addEventListener('input', anzeigen);
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') { panel.hidden = true; menue.setAttribute('aria-expanded', 'false'); menue.focus(); } });
    anzeigen(); behaelter.append(leiste, panel, status);
    stufeSetzen(stufe);
    if (stufe === 1) void miniaturAn(true);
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
  // Nur der lokale Entwicklungsserver nimmt Messungen an; statischer Landeplatz bleibt ohne API.
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    fetch('/api/messung', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profil: handy ? 'handy' : 'pc', bahn: p.flug, abschnitte: zus }) }).catch(() => {});
  }
  };
  await aufbauen(null);
})();
