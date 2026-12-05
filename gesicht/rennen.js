// Copyright © 2026 Caelum GmbH, Kenny Looser. Alle Rechte vorbehalten.
// KI-Beitrag (Claude, GB-7), 06.12.2026 – Auftrag Kenny 05.12.: „G2 RC-Race in die Miniaturwelt Bern“, G2c Web. Freigabe offen (GB-8).
// G2c: dasselbe RC-Rennen wie in Unity (Runtime/Core/RcRennen.cs + Runtime/Ansicht/RcRennenAnsicht.cs) im Browser.
// Teil 1 „Kern“ ist eine 1:1-Übertragung von RcStrecke/RcFahrt/RcZeitnahme (gleiche Zahlen, gleiche Reihenfolge der
// Rechenschritte) und läuft auch unter Node (rennen.test.mjs). Teil 2 „Ansicht“ zeichnet Bahn und Auto mit Cesium im
// ENU-System der Miniatur. Alle Masse in echten Metern; Cesium zeigt die Miniatur schon in echter Grösse (modelMatrix × massstab).
// atlas.js lädt diese Datei erst beim Klick auf „RC-Rennen“ (gleicher Ordner, CSP script-src 'self').
(function (wurzel) {
  'use strict';
  const STANDARD = 'caelum-atlas-rennen/1';
  const klemmen = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- Kern ----------
  const fahrzeugWerte = () => ({ laenge: 4.5, breite: 2.0, radstand: 2.6, spitze: 40, rueckwaerts: 8, beschleunigung: 14,
    bremse: 30, rollen: 2, querhaftung: 14, lenkwinkel: 0.55 });

  function umkreis(ax, ay, bx, by, cx, cy) {
    const a = Math.hypot(bx - cx, by - cy), b = Math.hypot(ax - cx, ay - cy), c = Math.hypot(ax - bx, ay - by);
    const flaeche2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    return flaeche2 < 1e-9 ? Infinity : a * b * c / (2 * flaeche2);
  }

  class Strecke {
    constructor(punkte) {
      if (!punkte || punkte.length < 3) throw new Error('Strecke braucht mindestens 3 Punkte');
      let n = punkte.length;
      if (Math.abs(punkte[0][0] - punkte[n - 1][0]) < 1e-9 && Math.abs(punkte[0][1] - punkte[n - 1][1]) < 1e-9) n--;
      this.px = new Float64Array(n); this.py = new Float64Array(n); this.kum = new Float64Array(n + 1); this.radius = new Float64Array(n);
      for (let i = 0; i < n; i++) { this.px[i] = punkte[i][0]; this.py[i] = punkte[i][1]; }
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.kum[i + 1] = this.kum[i] + Math.hypot(this.px[j] - this.px[i], this.py[j] - this.py[i]); }
      this.laenge = this.kum[n];
      const { px, py } = this;
      for (let i = 0; i < n; i++) this.radius[i] = umkreis(px[(i + n - 1) % n], py[(i + n - 1) % n], px[i], py[i], px[(i + 1) % n], py[(i + 1) % n]);
      this.name = ''; this.stadt = ''; this.massstab = 200; this.breite = 4; this.hoehe = 0.45; this.startAnteil = 0;
      this.runden = 3; this.sektoren = [1 / 3, 2 / 3]; this.fahrzeug = fahrzeugWerte();
    }
    get anzahl() { return this.px.length; }
    wickeln(s) { s %= this.laenge; return s < 0 ? s + this.laenge : s; }
    segment(s) {
      s = this.wickeln(s);
      let lo = 0, hi = this.px.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.kum[m] <= s) lo = m; else hi = m - 1; }
      return lo;
    }
    /** Punkt und Richtung (Einheitsvektor) auf der Mittellinie bei Bogenlänge s. */
    punkt(s) {
      s = this.wickeln(s);
      const { px, py, kum } = this, i = this.segment(s), j = (i + 1) % px.length;
      const l = kum[i + 1] - kum[i], t = l > 0 ? (s - kum[i]) / l : 0;
      const dx = (px[j] - px[i]) / Math.max(l, 1e-9), dy = (py[j] - py[i]) / Math.max(l, 1e-9);
      return { x: px[i] + (px[j] - px[i]) * t, y: py[i] + (py[j] - py[i]) * t, dx, dy };
    }
    /** Kleinster Kurvenradius zwischen s und s + weite. */
    radiusVoraus(s, weite) {
      let r = Infinity;
      const n = this.px.length;
      for (let i = this.segment(s), d = 0; d <= weite + 1e-9; i = (i + 1) % n) {
        r = Math.min(r, this.radius[i]);
        d += this.kum[i + 1] - this.kum[i];
        if (d > this.laenge) break;
      }
      return r;
    }
    /** Nächster Punkt der Mittellinie; nahe = letzte Bogenlänge (sucht nur ±60 m). quer > 0 = links der Fahrtrichtung. */
    projizieren(x, y, nahe) {
      const { px, py, kum } = this, n = px.length;
      let von = 0, bis = n;
      if (nahe !== undefined && nahe !== null && this.laenge > 240) {
        von = this.segment(nahe - 60);
        const b = this.segment(nahe + 60);
        bis = b >= von ? b - von + 1 : b + n - von + 1;
      }
      let best = Number.MAX_VALUE, bs = 0, bq = 0, bdx = 1, bdy = 0;
      for (let k = 0; k < bis; k++) {
        const i = (von + k) % n, j = (i + 1) % n;
        const vx = px[j] - px[i], vy = py[j] - py[i], l2 = vx * vx + vy * vy;
        if (l2 <= 0) continue;
        const t = Math.max(0, Math.min(1, ((x - px[i]) * vx + (y - py[i]) * vy) / l2));
        const qx = px[i] + vx * t, qy = py[i] + vy * t;
        const d2 = (x - qx) * (x - qx) + (y - qy) * (y - qy);
        if (d2 < best) {
          const l = Math.sqrt(l2);
          best = d2; bs = kum[i] + l * t; bdx = vx / l; bdy = vy / l;
          bq = bdx * (y - qy) - bdy * (x - qx);
        }
      }
      return { s: this.wickeln(bs), quer: bq, dx: bdx, dy: bdy };
    }
    /** Oval wie RcStrecke.Oval: gegen den Uhrzeigersinn, Start am Anfang der unteren Geraden. */
    static oval(ax, ay, bx, by, r, schritt = 10, bogen = 24) {
      const lx = bx - ax, ly = by - ay, l = Math.sqrt(lx * lx + ly * ly);
      const ux = lx / l, uy = ly / l, nx = -uy, ny = ux;
      const p = [];
      const g = Math.max(1, Math.ceil(l / schritt));
      for (let i = 0; i < g; i++) { const t = l * i / g; p.push([ax + ux * t - nx * r, ay + uy * t - ny * r]); }
      for (let i = 0; i < bogen; i++) {
        const w = -Math.PI / 2 + Math.PI * i / bogen;
        p.push([bx + (ux * Math.cos(w) + nx * Math.sin(w)) * r, by + (uy * Math.cos(w) + ny * Math.sin(w)) * r]);
      }
      for (let i = 0; i < g; i++) { const t = l * (g - i) / g; p.push([ax + ux * t + nx * r, ay + uy * t + ny * r]); }
      for (let i = 0; i < bogen; i++) {
        const w = Math.PI / 2 + Math.PI * i / bogen;
        p.push([ax + (ux * Math.cos(w) + nx * Math.sin(w)) * r, ay + (uy * Math.cos(w) + ny * Math.sin(w)) * r]);
      }
      return p;
    }
    /** Liest eine Strecke im Format caelum-atlas-rennen/1 (Objekt oder JSON-Text). */
    static lesen(json) {
      const o = typeof json === 'string' ? JSON.parse(json) : json;
      if (!o || o.standard !== STANDARD) throw new Error('Rennen: Standard ' + STANDARD + ' erwartet');
      let punkte;
      if (Array.isArray(o.punkte)) punkte = o.punkte.map(pp => [Number(pp[0]), Number(pp[1])]);
      else if (o.form && o.form.art === 'oval') {
        const f = o.form;
        punkte = Strecke.oval(f.von[0], f.von[1], f.bis[0], f.bis[1], f.abstand ?? 8, f.schritt ?? 10, Math.trunc(f.bogen ?? 24));
      } else throw new Error('Rennen: weder „punkte“ noch „form“');
      const s = new Strecke(punkte);
      s.name = o.name ?? ''; s.stadt = o.stadt ?? '';
      s.massstab = o.massstab ?? 200; s.breite = o.breite ?? 4; s.hoehe = o.hoehe ?? 0.45;
      s.runden = Math.trunc(o.runden ?? 3); s.startAnteil = o.start ?? 0;
      if (Array.isArray(o.sektoren)) s.sektoren = o.sektoren.map(Number);
      if (o.fahrzeug) for (const k of Object.keys(s.fahrzeug)) if (typeof o.fahrzeug[k] === 'number') s.fahrzeug[k] = o.fahrzeug[k];
      return s;
    }
  }

  /** Arcade-Fahrphysik wie RcFahrt (Wände = Fahrbahnrand). Richtung: Bogenmass, 0 = Ost, gegen den Uhrzeigersinn. */
  class Fahrt {
    constructor(strecke) { this.strecke = strecke; this.wandkontakte = 0; this.anDerWand = false; this.zuruecksetzen(strecke.startAnteil * strecke.laenge); }
    zuruecksetzen(s) {
      const p = this.strecke.punkt(s);
      this.x = p.x; this.y = p.y; this.richtung = Math.atan2(p.dy, p.dx); this.v = 0; this.s = this.strecke.wickeln(s); this.quer = 0; this.lenkung = 0;
    }
    /** gas: −1 (bremsen/rückwärts) … 1, lenken: −1 (rechts) … 1 (links). */
    schritt(dt, gas, lenken) {
      const W = this.strecke.fahrzeug;
      gas = klemmen(gas, -1, 1); lenken = klemmen(lenken, -1, 1);
      if (gas > 0) {
        if (this.v < 0) this.v = Math.min(0, this.v + W.bremse * gas * dt);
        else this.v += W.beschleunigung * gas * Math.max(0, 1 - this.v / W.spitze) * dt;
      } else if (gas < 0) {
        if (this.v > 0.3) this.v = Math.max(0, this.v + W.bremse * gas * dt);
        else this.v = Math.max(-W.rueckwaerts, this.v + W.beschleunigung * 0.5 * gas * dt);
      } else this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), W.rollen * dt);

      const ziel = lenken * W.lenkwinkel / (1 + Math.abs(this.v) / 18);
      this.lenkung += Math.max(-4 * dt, Math.min(4 * dt, ziel - this.lenkung));
      let omega = this.v / W.radstand * Math.tan(this.lenkung);
      const grenze = Math.abs(this.v) > 0.5 ? W.querhaftung / Math.abs(this.v) : Number.MAX_VALUE;
      if (Math.abs(omega) > grenze) {
        this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), (Math.abs(omega) - grenze) * Math.abs(this.v) * 0.6 * dt);
        omega = Math.sign(omega) * grenze;
      }
      this.richtung += omega * dt;
      this.x += Math.cos(this.richtung) * this.v * dt;
      this.y += Math.sin(this.richtung) * this.v * dt;

      const p = this.strecke.projizieren(this.x, this.y, this.s);
      this.s = p.s; this.quer = p.quer;
      const rand = this.strecke.breite / 2 - W.breite / 2;
      this.anDerWand = false;
      if (Math.abs(this.quer) > rand) {
        const nx = -p.dy, ny = p.dx, zuviel = this.quer - Math.sign(this.quer) * rand;
        this.x -= nx * zuviel; this.y -= ny * zuviel; this.quer -= zuviel;
        const laengs = Math.cos(this.richtung) * p.dx + Math.sin(this.richtung) * p.dy;
        this.v *= Math.max(0.35, Math.abs(laengs)) * 0.97;
        const tang = Math.atan2(p.dy, p.dx) + (laengs < 0 ? Math.PI : 0);
        const diff = Math.atan2(Math.sin(tang - this.richtung), Math.cos(tang - this.richtung));
        this.richtung += diff * 0.5;
        this.anDerWand = true; this.wandkontakte++;
      }
    }
    /** Autopilot (Selbsttest, Demo): fährt die Mittellinie, bremst vor engen Kurven. */
    autopilot() {
      const W = this.strecke.fahrzeug;
      const voraus = Math.max(5, Math.abs(this.v) * 0.5);
      const z = this.strecke.punkt(this.s + voraus);
      const soll = Math.atan2(z.y - this.y, z.x - this.x);
      const diff = Math.atan2(Math.sin(soll - this.richtung), Math.cos(soll - this.richtung));
      const lenken = klemmen(diff * 3, -1, 1);
      const bremsweg = this.v * this.v / (2 * W.bremse * 0.7) + 6;
      const r = this.strecke.radiusVoraus(this.s, bremsweg);
      const vZiel = Math.min(W.spitze, Math.sqrt(W.querhaftung * 0.8 * r));
      const gas = this.v < vZiel - 0.5 ? 1 : this.v > vZiel + 0.5 ? -1 : 0.3;
      return [gas, lenken];
    }
  }

  /** Zeitnahme wie RcZeitnahme: Runden und Sektoren über den aufsummierten Fortschritt (rückwärts zählt negativ). */
  class Zeitnahme {
    constructor(s) {
      this.laenge = s.laenge; this.start = s.wickeln(s.startAnteil * s.laenge); this.sektoren = s.sektoren || [];
      this.runden = Math.max(1, s.runden);
      this.letzteS = this.start; this.fortschrittM = 0; this.rundenStart = 0; this.naechsterSektor = 0;
      this.rundenzeiten = []; this.sektorzeiten = []; this.zeit = 0; this.rundeFertig = null;
    }
    get runde() { return Math.min(this.runden, this.rundenzeiten.length + 1); }
    get fertig() { return this.rundenzeiten.length >= this.runden; }
    get besteRunde() { return this.rundenzeiten.reduce((b, r) => Math.min(b, r), Infinity); }
    get fortschritt() { return this.fortschrittM / this.laenge; }
    weiter(s, dt) {
      if (this.fertig) return;
      this.zeit += dt;
      let d = s - this.letzteS;
      if (d > this.laenge / 2) d -= this.laenge; else if (d < -this.laenge / 2) d += this.laenge;
      this.letzteS = s;
      this.fortschrittM += d;
      const inRunde = this.fortschrittM - this.rundenzeiten.length * this.laenge;
      while (this.naechsterSektor < this.sektoren.length && inRunde >= this.sektoren[this.naechsterSektor] * this.laenge) {
        this.sektorzeiten.push(this.zeit - this.rundenStart);
        this.naechsterSektor++;
      }
      if (inRunde >= this.laenge) {
        const r = this.zeit - this.rundenStart;
        this.rundenzeiten.push(r);
        this.rundenStart = this.zeit; this.naechsterSektor = 0;
        if (this.rundeFertig) this.rundeFertig(this.rundenzeiten.length, r);
      }
    }
    /** „1:23.45“ bzw. „23.45“. */
    static format(sek) {
      if (!Number.isFinite(sek)) return '–';
      const m = Math.trunc(sek / 60), r = sek - m * 60;
      return m > 0 ? m + ':' + (r < 10 ? '0' : '') + r.toFixed(2) : r.toFixed(2);
    }
  }

  // ---------- Ansicht (Cesium) ----------
  const TAKT = 1 / 120;

  /** Startet das Rennen. o: { Cesium, viewer, enu (Matrix4 am Ursprung der Miniatur), strecke, behaelter, t, handy, schluessel,
   *  autopilot } → { beenden(), zustand(), fahrt, zeit } */
  function ansicht(o) {
    const C = o.Cesium, viewer = o.viewer, scene = viewer.scene, cam = viewer.camera, strecke = o.strecke;
    const t = o.t || (k => k);
    const enu = C.Matrix4.clone(o.enu);
    const W = strecke.fahrzeug;
    const farbe = (r, g, b) => C.Color.fromBytes(r, g, b, 255);

    // Bahn-Geometrie wie RcRennenAnsicht.Bauen (Asphalt, Randsteine rot/weiss, Bahnwand, Leitplanken, Start-Ziel 8 × 2)
    const netze = {};
    const netz = k => netze[k] || (netze[k] = { p: [], i: [] });
    const viereck = (k, a, b, c, d) => {
      const n = netz(k), o0 = n.p.length / 3;
      n.p.push(...a, ...b, ...c, ...d);
      n.i.push(o0, o0 + 1, o0 + 2, o0, o0 + 2, o0 + 3);
    };
    const P = (s, q, h) => { const p = strecke.punkt(s); return [p.x - p.dy * q, p.y + p.dx * q, h]; };
    const b = strecke.breite / 2, h = strecke.hoehe, unten = h - 0.3, rand = 0.45, planke = 0.8, ueber = 0.02;
    const n = Math.ceil(strecke.laenge / 2);
    for (let i = 0; i < n; i++) {
      const s0 = strecke.laenge * i / n, s1 = strecke.laenge * (i + 1) / n;
      viereck('bahn', P(s0, -b, h), P(s1, -b, h), P(s1, b, h), P(s0, b, h));
      const kerb = ((i >> 1) % 2 === 0) ? 'rot' : 'weiss';
      viereck(kerb, P(s0, -b, h + ueber), P(s1, -b, h + ueber), P(s1, -b + rand, h + ueber), P(s0, -b + rand, h + ueber));
      viereck(kerb, P(s0, b - rand, h + ueber), P(s1, b - rand, h + ueber), P(s1, b, h + ueber), P(s0, b, h + ueber));
      for (const q of [-b, b]) {
        viereck('wand', P(s0, q, unten), P(s1, q, unten), P(s1, q, h), P(s0, q, h));
        viereck('leit', P(s0, q, h), P(s1, q, h), P(s1, q, h + planke), P(s0, q, h + planke));
      }
    }
    const st = strecke.wickeln(strecke.startAnteil * strecke.laenge), zelle = strecke.breite / 8;
    for (let a = 0; a < 8; a++) for (let c = 0; c < 2; c++) {
      const q0 = -b + a * zelle, s0 = st + c * zelle, z = h + 0.03;
      viereck((a + c) % 2 === 0 ? 'sw' : 'sb', P(s0, q0, z), P(s0 + zelle, q0, z), P(s0 + zelle, q0 + zelle, z), P(s0, q0 + zelle, z));
    }
    const farben = { bahn: farbe(56, 59, 64), rot: farbe(209, 31, 20), weiss: farbe(242, 242, 237), wand: farbe(26, 26, 28),
      leit: farbe(209, 212, 217), sw: farbe(255, 255, 255), sb: farbe(13, 13, 13) };
    const instanzen = Object.entries(netze).map(([k, nz]) => {
      const werte = new Float64Array(nz.p);
      const geo = new C.Geometry({
        attributes: { position: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: werte }) },
        indices: nz.p.length / 3 > 65535 ? new Uint32Array(nz.i) : new Uint16Array(nz.i),
        primitiveType: C.PrimitiveType.TRIANGLES, boundingSphere: C.BoundingSphere.fromVertices(werte) });
      C.GeometryPipeline.computeNormal(geo);
      return new C.GeometryInstance({ geometry: geo, id: 'rennen-' + k, attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(farben[k]) } });
    });
    const bahn = scene.primitives.add(new C.Primitive({ geometryInstances: instanzen, modelMatrix: enu, asynchronous: false,
      compressVertices: false, shadows: C.ShadowMode.ENABLED,
      appearance: new C.PerInstanceColorAppearance({ translucent: false, closed: false }) }));

    // Auto: Ersatz wie AutoBauen (Kiste, Haube, vier Räder), +x = vorne, Masse in echten Metern
    const l = W.laenge, br = W.breite;
    const kiste = (pos, groesse, f) => new C.GeometryInstance({
      geometry: C.BoxGeometry.fromDimensions({ vertexFormat: C.PerInstanceColorAppearance.VERTEX_FORMAT, dimensions: new C.Cartesian3(...groesse) }),
      modelMatrix: C.Matrix4.fromTranslation(new C.Cartesian3(...pos)), attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(f) } });
    const teile = [
      kiste([0, 0, l * 0.16], [l, br * 0.9, l * 0.14], farbe(224, 31, 26)),
      kiste([-l * 0.08, 0, l * 0.27], [l * 0.4, br * 0.7, l * 0.1], farbe(255, 199, 26)),
      kiste([l * 0.42, 0, l * 0.2], [l * 0.12, br * 0.5, l * 0.04], farbe(242, 242, 237)),
    ];
    for (let i = 0; i < 4; i++) {
      const pos = new C.Cartesian3((i < 2 ? 1 : -1) * l * 0.33, (i % 2 === 0 ? -1 : 1) * br * 0.45, l * 0.09);
      const dreh = C.Matrix4.fromRotationTranslation(C.Matrix3.fromRotationX(Math.PI / 2), pos);
      teile.push(new C.GeometryInstance({
        geometry: new C.CylinderGeometry({ vertexFormat: C.PerInstanceColorAppearance.VERTEX_FORMAT, length: br * 0.16,
          topRadius: l * 0.09, bottomRadius: l * 0.09, slices: 16 }),
        modelMatrix: dreh, attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(farbe(18, 18, 20)) } }));
    }
    const auto = scene.primitives.add(new C.Primitive({ geometryInstances: teile, modelMatrix: C.Matrix4.clone(enu), asynchronous: false,
      shadows: C.ShadowMode.ENABLED, appearance: new C.PerInstanceColorAppearance({ translucent: false, closed: true }) }));

    // Anzeige: Renntafel oben, grosse Mitte (Countdown/Ziel), Hilfe unten
    const tafel = document.createElement('div'); tafel.className = 'atlas-rennen-tafel'; tafel.setAttribute('role', 'status');
    const mitte = document.createElement('div'); mitte.className = 'atlas-rennen-mitte'; mitte.setAttribute('aria-live', 'assertive');
    const hilfe = document.createElement('p'); hilfe.className = 'atlas-rennen-hilfe'; hilfe.textContent = t(o.handy ? 'rennen.hilfe.touch' : 'rennen.hilfe');
    o.behaelter.append(tafel, mitte, hilfe);

    const rekordSchluessel = 'atlas.rennen.' + (o.schluessel || 'stadt') + '.rekord';
    let rekord = Infinity;
    try { const r = Number(localStorage.getItem(rekordSchluessel)); if (r > 0) rekord = r; } catch {}
    let neuerRekord = false;

    let fahrt = new Fahrt(strecke), zeit = new Zeitnahme(strecke);
    let zustand = 'countdown', countdown = 3, rest = 0, losBis = 0, draufsicht = false, kam = null;
    const sccEingaben = scene.screenSpaceCameraController.enableInputs;
    scene.screenSpaceCameraController.enableInputs = false;

    // Eingabe: Tastatur (W/S/A/D, Pfeile, Leertaste, R, V) und Antippen (linkes/rechtes Drittel)
    const tasten = new Set();
    const zeiger = new Map();
    const SPIEL = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyR', 'KeyV'];
    const runter = e => {
      if (scene.isDestroyed()) { beenden(); return; }   // Viewer nach Kontextverlust neu aufgebaut: Tasten wieder freigeben
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (!SPIEL.includes(e.code)) return;
      e.preventDefault();
      if (!e.repeat && e.code === 'KeyV') draufsicht = !draufsicht;
      if (!e.repeat && e.code === 'KeyR' && zustand === 'fahrt') fahrt.zuruecksetzen(fahrt.s);
      tasten.add(e.code);
    };
    const hoch = e => tasten.delete(e.code);
    const weg = () => tasten.clear();
    const zeigerAn = e => { if (e.pointerType === 'mouse') return; zeiger.set(e.pointerId, e.clientX); };
    const zeigerZieh = e => { if (zeiger.has(e.pointerId)) zeiger.set(e.pointerId, e.clientX); };
    const zeigerAus = e => zeiger.delete(e.pointerId);
    addEventListener('keydown', runter); addEventListener('keyup', hoch); addEventListener('blur', weg);
    const leinwand = viewer.canvas;
    leinwand.addEventListener('pointerdown', zeigerAn); leinwand.addEventListener('pointermove', zeigerZieh);
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) leinwand.addEventListener(ev, zeigerAus);

    const eingabe = () => {
      let gas = 0, lenken = 0;
      if (tasten.has('KeyW') || tasten.has('ArrowUp')) gas += 1;
      if (tasten.has('KeyS') || tasten.has('ArrowDown') || tasten.has('Space')) gas -= 1;
      if (tasten.has('KeyA') || tasten.has('ArrowLeft')) lenken += 1;
      if (tasten.has('KeyD') || tasten.has('ArrowRight')) lenken -= 1;
      if (zeiger.size) {
        const breite = leinwand.clientWidth || innerWidth, links0 = leinwand.getBoundingClientRect().left;
        let links = false, rechts = false;
        for (const x of zeiger.values()) { const r = (x - links0) / breite; if (r < 0.4) links = true; else if (r > 0.6) rechts = true; }
        if (links && rechts) gas = -1;
        else { gas = 1; lenken = links ? 1 : rechts ? -1 : 0; }
      }
      return [gas, lenken];
    };

    // Auto und Kamera setzen (ENU-Meter → Welt), Kamera wie Setzen() in Unity: Verfolger 10 m hinten, 3,6 m hoch
    const tmp = { m: new C.Matrix4(), r: new C.Matrix3(), v: new C.Cartesian3(), w: new C.Cartesian3() };
    const welt = (x, y, z, ziel) => C.Matrix4.multiplyByPoint(enu, C.Cartesian3.fromElements(x, y, z, tmp.v), ziel || new C.Cartesian3());
    const setzen = dt => {
      const c = Math.cos(fahrt.richtung), s = Math.sin(fahrt.richtung);
      C.Matrix3.fromRotationZ(fahrt.richtung, tmp.r);
      C.Matrix4.fromRotationTranslation(tmp.r, C.Cartesian3.fromElements(fahrt.x, fahrt.y, h, tmp.w), tmp.m);
      auto.modelMatrix = C.Matrix4.multiply(enu, tmp.m, auto.modelMatrix);
      let ziel, blick;
      if (draufsicht) { ziel = [fahrt.x - c * 25, fahrt.y - s * 25, h + 70]; blick = [fahrt.x + c * 10, fahrt.y + s * 10, h]; }
      else { ziel = [fahrt.x - c * 10, fahrt.y - s * 10, h + 3.6]; blick = [fahrt.x + c * 7, fahrt.y + s * 7, h + 0.6]; }
      if (!kam) kam = ziel.slice();
      else { const f = 1 - Math.exp(-dt * 6); for (let i = 0; i < 3; i++) kam[i] += (ziel[i] - kam[i]) * f; }
      const pos = welt(kam[0], kam[1], kam[2]);
      const ziel3 = welt(blick[0], blick[1], blick[2]);
      const richtung = C.Cartesian3.normalize(C.Cartesian3.subtract(ziel3, pos, new C.Cartesian3()), new C.Cartesian3());
      const obenEnu = C.Matrix4.multiplyByPointAsVector(enu, C.Cartesian3.UNIT_Z, new C.Cartesian3());
      const rechts = C.Cartesian3.normalize(C.Cartesian3.cross(richtung, obenEnu, new C.Cartesian3()), new C.Cartesian3());
      const oben = C.Cartesian3.cross(rechts, richtung, new C.Cartesian3());
      cam.setView({ destination: pos, orientation: { direction: richtung, up: oben } });
    };

    const tafelText = () => {
      const teile = [t('rennen.runde').replace('{0}', zeit.runde).replace('{1}', zeit.runden), Zeitnahme.format(zeit.zeit)];
      if (zeit.rundenzeiten.length) teile.push(t('rennen.beste').replace('{0}', Zeitnahme.format(zeit.besteRunde)));
      if (Number.isFinite(rekord)) teile.push(t('rennen.rekord').replace('{0}', Zeitnahme.format(rekord)));
      teile.push(Math.round(Math.abs(fahrt.v) * 3.6) + ' km/h');
      return teile.join(' · ');
    };
    const ziel = () => {
      zustand = 'ziel';
      const beste = zeit.besteRunde;
      if (beste < rekord) { rekord = beste; neuerRekord = true; try { localStorage.setItem(rekordSchluessel, String(beste)); } catch {} }
      mitte.textContent = t('rennen.ziel').replace('{0}', Zeitnahme.format(zeit.zeit)) + (neuerRekord ? ' · ' + t('rennen.neuerrekord') : '');
    };

    let letzt = performance.now();
    const bild = () => {
      const jetzt = performance.now(), dt = Math.min((jetzt - letzt) / 1000, 0.1);
      letzt = jetzt;
      if (zustand === 'countdown') {
        countdown -= dt;
        mitte.textContent = countdown > 0 ? String(Math.ceil(countdown)) : '';
        if (countdown <= 0) { countdown = 0; zustand = 'fahrt'; losBis = jetzt + 900; mitte.textContent = t('rennen.los'); }
      } else {
        if (zustand === 'fahrt' && losBis && jetzt > losBis) { losBis = 0; mitte.textContent = ''; }
        let gas = -1, lenken = 0;   // Ziel: ausrollen
        if (zustand === 'fahrt') [gas, lenken] = eingabe();
        rest += dt;
        while (rest >= TAKT) {
          rest -= TAKT;
          if (o.autopilot && zustand === 'fahrt') [gas, lenken] = fahrt.autopilot();
          fahrt.schritt(TAKT, gas, lenken);
          if (zustand === 'fahrt') { zeit.weiter(fahrt.s, TAKT); if (zeit.fertig) ziel(); }
        }
      }
      tafel.textContent = tafelText();
      tafel.classList.toggle('wand', fahrt.anDerWand);
      setzen(dt);
    };
    scene.preRender.addEventListener(bild);
    setzen(0);

    let aus = false;
    const beenden = () => {
      if (aus) return; aus = true;
      scene.preRender.removeEventListener(bild);
      removeEventListener('keydown', runter); removeEventListener('keyup', hoch); removeEventListener('blur', weg);
      leinwand.removeEventListener('pointerdown', zeigerAn); leinwand.removeEventListener('pointermove', zeigerZieh);
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) leinwand.removeEventListener(ev, zeigerAus);
      scene.screenSpaceCameraController.enableInputs = sccEingaben;
      if (!scene.isDestroyed()) { scene.primitives.remove(bahn); scene.primitives.remove(auto); }
      tafel.remove(); mitte.remove(); hilfe.remove();
    };
    return { beenden, get zustand() { return zustand; }, get fahrt() { return fahrt; }, get zeit() { return zeit; }, get rekord() { return rekord; } };
  }

  const api = { STANDARD, Strecke, Fahrt, Zeitnahme, ansicht };
  if (typeof module === 'object' && module.exports) module.exports = api;
  wurzel.AtlasRennen = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
