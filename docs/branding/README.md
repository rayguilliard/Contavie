# Logo und Gestaltung

[Zurück zu Contavie](../../README.md)

Das vorläufige Logo von Contavie besteht aus einem offenen **C** und einem einzelnen Kontaktpunkt. Es verwendet klare Konturen und kommt ohne Verläufe oder Schatten aus.

![Contavie: Wortmarke, App-Icon und kleine Favicons](../../assets/brand/contavie-entwurf-v1.png)

## Dateien

| Einsatz | Datei |
| --- | --- |
| Wort-Bild-Marke auf hellem Grund | [contavie-logo.svg](../../assets/brand/contavie-logo.svg) |
| Wort-Bild-Marke auf dunklem Grund | [contavie-logo-hell.svg](../../assets/brand/contavie-logo-hell.svg) |
| Freigestelltes Bildzeichen | [contavie-symbol.svg](../../assets/brand/contavie-symbol.svg) |
| Helles Bildzeichen | [contavie-symbol-hell.svg](../../assets/brand/contavie-symbol-hell.svg) |
| App-Icon, SVG | [contavie-app-icon.svg](../../assets/brand/contavie-app-icon.svg) |
| App-Icon, 1024 × 1024 px | [PNG](../../assets/brand/contavie-app-icon-1024.png) |
| App-Icons, 192 / 512 px | [192 px](../../assets/brand/contavie-app-icon-192.png) · [512 px](../../assets/brand/contavie-app-icon-512.png) |
| Favicon | [SVG](../../assets/brand/favicon.svg) · [ICO](../../assets/brand/favicon.ico) |
| Favicon, feste PNG-Größen | [16 px](../../assets/brand/favicon-16.png) · [32 px](../../assets/brand/favicon-32.png) · [48 px](../../assets/brand/favicon-48.png) |
| Apple-Touch-Icon, 180 px | [PNG](../../assets/brand/apple-touch-icon.png) |
| Social Preview, 1280 × 640 px | [PNG](../../assets/brand/social-preview.png) |

## Farben

| Farbe | Wert | Verwendung |
| --- | --- | --- |
| Dunkelgrün | `#183D35` | Zeichen auf hellen Flächen, Icon-Hintergrund |
| Creme | `#F7F5EE` | Helles Zeichen auf Dunkelgrün, helle Präsentationsflächen |

Die Wortmarke ist in Pfade umgewandelt. Für die SVG-Dateien ist keine Schriftinstallation notwendig. Es werden keine Schriftdateien mitgeliefert.

## Verwendung

- Seitenverhältnis und Strichstärke der Masterdateien beibehalten.
- Rund um das Zeichen mindestens einen Kontaktpunkt-Durchmesser frei lassen.
- Für kleine Größen nur das Bildzeichen verwenden; die Wortmarke benötigt mehr Platz.
- Die Favicon-Variante hat etwas kräftigere Konturen für die Darstellung bei 16 und 32 Pixeln.
- Die quadratischen App-Icon-PNGs enthalten keine feste Eckenrundung. Plattformen können ihre eigene Maske anwenden; die Rundung im Entwurfsbild dient der Vorschau.

## Einbindung in eine Webapp

Die Anwendung verwendet die Wort-Bild-Marke auf der Anmeldung und in der Navigation. Die ausgelieferten Dateien liegen in `public/`: Wortmarke unter `public/brand/`, Favicons und App-Icons direkt im Webroot. Die HTML-Einbindung steht in [`index.html`](../../index.html); das [Webmanifest](../../public/site.webmanifest) legt Namen und Icons für das Hinzufügen zum Home-Bildschirm fest.

Bei einer Aktualisierung der SVG-Master auch die entsprechenden Dateien in `public/` aktualisieren. Die aktuelle Einbindung:

```html
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#183D35">
<link rel="manifest" href="/site.webmanifest">
```

Das Webmanifest nutzt `/app-icon-192.png` und `/app-icon-512.png`. Es ist keine Offline-Funktion eingerichtet.

Name und Gestaltung sind vorläufig. Diese Dateien enthalten keine markenrechtliche Freigabe.
