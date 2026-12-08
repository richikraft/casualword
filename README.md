# Wortel – Deutsches Wordle (PWA)

Eine vollständige, eigenständige und offlinefähige deutsche Wordle-Web-App (Progressive Web App), optimiert für Android-Smartphones (Mobile-First) und vorbereitet für direktes Deployment über GitHub Pages – komplett ohne Frameworks, Build-Tools oder Backend.

## Features

- **Wort des Tages (00:00 Uhr Ortszeit):** Deterministische Auswahl aus über 2.000 kuratierten deutschen 5-Buchstaben-Wörtern (inkl. Ä, Ö, Ü) ohne Server.
- **Übungsmodus:** Unbegrenzt viele zufällige Runden ohne Einfluss auf die Tagesstatistik.
- **Deutsche QWERTZ-Tastatur:** Touch-optimiert mit `Ä`, `Ö`, `Ü`, haptischem Feedback und voller Desktop-Tastaturunterstützung.
- **Offlinefähig & Installierbar (PWA):** `manifest.json` + Cache-First Service Worker (`sw.js`) mit automatischem Update-Banner („Neue Version verfügbar – jetzt aktualisieren“).
- **Themes & Barrierefreiheit:** Dunkelmodus, Hellmodus, Farbenblind-Modus (Hoher Kontrast: Orange & Blau) und Schwerer Modus.
- **Statistiken & Teilen:** Lokale Persistenz (`localStorage`), Versuchsverteilung, Mitternachts-Countdown und Teilen über Web Share API / Zwischenablage.

## Projektstruktur

```text
.
├── index.html          # Hauptseite (Mobile-First HTML5)
├── manifest.json       # PWA-Manifest (relative Pfade)
├── sw.js               # Service Worker (Cache-First & Versionierung)
├── css/
│   └── style.css       # Styles & Themes (CSS Custom Properties)
├── js/
│   ├── words.js        # Deutsches 5-Buchstaben-Wörterbuch
│   └── app.js          # Spiellogik, Persistenz & PWA-Steuerung
└── icons/
    ├── icon.svg        # SVG-App-Icon
    ├── icon-192.png    # 192×192 PNG-Icon
    └── icon-512.png    # 512×512 PNG-Icon
```

## Deployment auf GitHub Pages

1. Repository auf GitHub erstellen und alle Dateien auf den Branch `main` pushen.
2. In den Repository-Einstellungen unter **Settings → Pages → Build and deployment** als Quelle **Deploy from a branch** (`main`, Ordner `/ (root)`) wählen.
3. Da ausschließlich relative Pfade (`./...`) verwendet werden, funktioniert die App sofort sowohl auf einer Root-Domain als auch in einem Unterverzeichnis (`https://<username>.github.io/<repo-name>/`).

## Updates ausrollen

Bei zukünftigen Änderungen einfach in `sw.js` die Konstante `CACHE_VERSION` hochzählen (z. B. von `'v1.0.0'` auf `'v1.0.1'`) und committen. Installierte PWAs laden die neue Version im Hintergrund und zeigen automatisch den Hinweis **„Neue Version verfügbar – jetzt aktualisieren“** an.
