<!-- Copyright Â© 2026 Caelum GmbH, Kenny Looser. Alle Rechte vorbehalten. -->
# Gesicht von oneunitedflower.ch (CesiumJS)

Hier liegt die Karten-App (Caelum Atlas, `CaelumAtlas/web/`):
- `Cesium/` = Ordner `Build/Cesium` aus dem npm-Paket `cesium` (selbst gehostet, CSP erlaubt kein CDN; Lizenz Apache-2.0).
- atlas.js und Stile atlas.css aus `CaelumAtlas/web/`.
- `atlas-config.json` = Browser-Zugang zu https://tile.googleapis.com, **nur** auf die Referrer https://oneunitedflower.ch/* und https://www.oneunitedflower.ch/* gesperrt.
- Fremde Dienste (CSP): https://tile.googleapis.com.
- `orte.json` (Länder, Hauptstädte, Zoomleiter) und `texte.json` (Menütexte in 9 Sprachen) aus `CaelumAtlas/web/`, lädt atlas.js neben sich.
