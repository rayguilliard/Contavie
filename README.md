<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/contavie-logo-hell.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/contavie-logo.svg">
    <img src="assets/brand/contavie-logo.svg" alt="Contavie" width="560">
  </picture>
</p>

<p align="center"><strong>Deine Kontakte. Dein Überblick.</strong></p>

<p align="center">
  Eine offene Kontakte-Webapp zum Selbsthosten.
</p>

<p align="center">
  <a href="#einblicke">Einblicke</a> ·
  <a href="#funktionen">Funktionen</a> ·
  <a href="docs/installation.md">Einrichtung</a> ·
  <a href="CONTRIBUTING.md">Mitmachen</a> ·
  <a href="docs/branding/README.md">Logo &amp; Gestaltung</a> ·
  <a href="LICENSE">AGPL-3.0</a>
</p>

---

# Contavie

**Deine Kontakte. Dein Überblick.** Contavie bringt mehrere Google-Konten in eine persönliche Weboberfläche. Kontakte lassen sich gemeinsam oder nach Konto anzeigen; die Herkunft bleibt sichtbar. Die Anwendung ist zum Selbsthosten gedacht und steht unter der **GNU Affero General Public License v3.0**.

**100 % vibecoded.** Contavie entsteht durch Vibe Coding mit KI-Unterstützung.

## Einblicke

Die Screenshots zeigen die lokale Demo mit ausschließlich erfundenen Kontakten und Konten. Es besteht keine Verbindung zu echten Google-Konten.

**Desktop · Kontaktübersicht und Details**

![Contavie auf dem Desktop: mehrere Konten, Kontaktliste und Detailansicht mit Beispieldaten](docs/screenshots/desktop.png)

**Mobil · Anmeldung und Kontaktliste**

<p align="center">
  <img src="docs/screenshots/mobile-login.png" alt="Mobile Anmeldung bei Contavie im Demo-Modus" width="260">
  <img src="docs/screenshots/mobile-contacts.png" alt="Mobile Kontaktliste von Contavie mit erfundenen Beispieldaten" width="260">
</p>

## Funktionen

| Bereich | Aktueller Funktionsumfang |
| --- | --- |
| Konten | Mehrere Google-Konten verbinden und benennen |
| Überblick | Suche, Kontofilter, Favoriten und „Ohne Label“ |
| Labels | Gemeinsame Anzeige mit Kontofarben, anlegen, einzeln oder mehrfach zuweisen/entfernen und leere Labels löschen |
| Verschieben | Einzelne Kontakte, Mehrfachauswahl oder alle Mitglieder eines Labels in ein anderes Konto übertragen |
| Kontakte | Anlegen, bearbeiten und mit Bestätigung löschen |
| Geburtstagskalender | Monatsansicht, nächste Geburtstage, Kontofilter und direkter Kontaktaufruf |
| Profilverknüpfungen | Immich, Facebook und LinkedIn verwalten; WhatsApp über die Kontaktnummer öffnen |
| Kontaktfotos | Anzeigen, mit Vorschau hochladen/ersetzen und bestätigt entfernen |
| Details | Mehrere E-Mails, Telefonnummern und Adressen; Firma, Position, Geburtstag und Notizen |
| Darstellung | Deutsche Oberfläche mit mobiler Ansicht |
| Hosting | Docker-Konfiguration für den Betrieb hinter einem HTTPS-Reverse-Proxy |

Gleiche Kontakte in verschiedenen Konten bleiben getrennt. Änderungen werden im jeweiligen Google-Ursprungskonto gespeichert. Die App dient einer persönlichen Arbeitsfläche mit gemeinsamem App-Passwort.

## Entwicklungsstand

**In Entwicklung.** Die App unterstützt inzwischen Google-Labels, Mehrfachauswahl und bestätigte Übertragungen zwischen Konten. Der Betrieb mit zwei Google-Konten wurde auf einer Synology geprüft. Für eine eigene Installation sind ein eigener Google-OAuth-Client und die Einrichtung der Zielumgebung erforderlich; daraus folgt keine Prüfung jeder NAS-Konfiguration.

Die Anwendung verwendet das Contavie-Logo auf der Anmeldung und in der Navigation sowie passende Browser- und App-Icons. Name und Logo sind vorläufig.

## Einrichtung und Betrieb

Die vollständige [Installations- und Betriebsanleitung](docs/installation.md) führt durch Google-OAuth, Konfiguration, Docker-Start und Sicherung. Die [Bedienungsanleitung](docs/usage.md) erklärt Labels, Mehrfachauswahl, Kontaktübertragungen und unterbrochene Vorgänge.

- [Voraussetzungen](docs/installation.md#voraussetzungen)
- [Google für mehrere Konten einrichten](docs/installation.md#google-für-mehrere-konten-einrichten)
- [Konfiguration vorbereiten](docs/installation.md#konfiguration-vorbereiten)
- [Hosting auf der Synology](docs/installation.md#hosting-auf-der-synology)
- [Betrieb und Datensicherheit](docs/installation.md#betrieb-und-datensicherheit)
- [Entwicklung und Prüfungen](docs/installation.md#entwicklung-und-prüfungen)
- [Umfang und Grenzen](docs/installation.md#umfang-der-ersten-version)
- [Labels und Kontakte verwalten](docs/usage.md)

Für die lokale Entwicklung wird **Node.js 24** benötigt. Eigene Google-Zugangsdaten werden lokal eingerichtet und gehören nicht ins Repository.

## Mitmachen

Rückmeldungen zur Bedienung, konkrete Anwendungsfälle und Beiträge zum Code oder zur Dokumentation sind willkommen.

[Fehler melden](https://github.com/rayguilliard/Contavie/issues/new?template=bug_report.yml) · [Idee vorschlagen](https://github.com/rayguilliard/Contavie/issues/new?template=feature_request.yml) · [Hinweise für Beiträge](CONTRIBUTING.md)

## Logo und Gestaltung

Ein offenes **C** und ein einzelner Kontaktpunkt bilden das Zeichen von Contavie. Dunkelgrün und Creme halten den Auftritt ruhig und gut lesbar. Das Zeichen funktioniert auch einfarbig und in kleinen Größen.

Die [Logo-Dateien und Gestaltungsregeln](docs/branding/README.md) enthalten editierbare SVG-Master, App-Icons und Favicons. Die Wortmarken benötigen keine installierte Schrift.

## Lizenz

[GNU Affero General Public License v3.0](LICENSE), Kennung `AGPL-3.0-only`.

Nutzung, Veränderung und Weitergabe sind unter den Bedingungen dieser Lizenz erlaubt, auch kommerziell. Für veränderte Versionen im Webbetrieb enthält die AGPL eine Pflicht, den Nutzern den entsprechenden Quellcode anzubieten. Maßgeblich ist der vollständige [Lizenztext](LICENSE).
