# Installation und Betrieb

[Zurück zur Projektübersicht](../README.md)

Alle Kommandos werden im Projektverzeichnis ausgeführt.

Contavie – persönliche Kontakte-Webapp.

Persönliche Weboberfläche für mehrere Google-Konten. Deutsche Kontaktliste mit Suche, Kontofilter, Favoritenfilter, Detailansicht und Formularen zum Anlegen, Bearbeiten und Löschen. Die People API liest und schreibt direkt im jeweils ausgewählten Google-Konto. Gleiche Kontakte aus verschiedenen Konten werden bewusst getrennt angezeigt.

Die Anwendung und der Docker-Start sind vorbereitet. Eine echte Google-Verbindung setzt die unten beschriebene OAuth-Einrichtung voraus. Dieses Repository enthält keine Google-Zugangsdaten. Die bereitgestellte Compose-Konfiguration ist für Synology vorbereitet, aber erst nach einem tatsächlichen Containerstart auf dem Ziel-NAS als dort geprüft anzusehen.

## Voraussetzungen

- Synology mit Container Manager / Docker und passender Containerarchitektur (Node-24-Alpine-Image).
- Eigene HTTPS-Adresse, z. B. `https://kontakte.ray.land`, mit Zertifikat und DSM-Reverse-Proxy.
- Google-Cloud-Projekt mit aktivierter **People API** und OAuth-Client vom Typ **Webanwendung**.
- Für lokale Entwicklung Node.js 24 mit npm.

## Google für mehrere Konten einrichten

1. In der [Google Cloud Console](https://console.cloud.google.com/) ein Projekt für diese Anwendung erstellen, People API aktivieren und die Google Auth Platform einrichten.
2. Als Zielgruppe **External** wählen, wenn private und/oder Konten aus verschiedenen Organisationen verbunden werden sollen. **Personal** ist auf genau das Erstellerkonto begrenzt und passt nicht zum Mehrkontenbetrieb. **Internal** passt nur zu Konten derselben Google-Workspace-Organisation.
3. Für die erste Erprobung unter **Testing** alle gewünschten Google-Konten als Testnutzer hinzufügen. Google lässt deren Autorisierung mit Kontaktberechtigungen im Testbetrieb nach sieben Tagen ablaufen. Die App sollte für den dauerhaften Betrieb passend auf **In production** konfiguriert werden; mögliche Verifizierungsanforderungen und Workspace-Adminvorgaben in der Google-Konsole prüfen. Ein öffentlicher Dienst für fremde Benutzer ist nicht der vorgesehene Umfang dieser App.
4. OAuth-Client vom Typ **Webanwendung** anlegen. Exakt diese autorisierte Weiterleitungsadresse hinterlegen:

   ```text
   https://kontakte.ray.land/oauth/callback
   ```

   Die Adresse muss zum späteren `APP_URL` passen. Zum lokalen Testen einen separaten Entwicklungsclient mit `http://localhost:3080/oauth/callback` verwenden. Ein Eintrag für JavaScript-Ursprünge ist für den serverseitigen Code-Flow nicht nötig.
5. Erforderliche Berechtigungen: `openid`, `email`, `profile`, `https://www.googleapis.com/auth/contacts`. Es werden keine Gmail-, Drive- oder Kalenderrechte angefordert.
6. Die OAuth-Client-JSON-Datei sicher herunterladen. Sie enthält ein Secret; nicht ins Repository, in einen Chat oder in Screenshots kopieren.

Quellen: [People API](https://developers.google.com/people/v1/contacts), [serverseitiges OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Zielgruppen und Ablauf von Testautorisierungen](https://support.google.com/cloud/answer/15549945?hl=en).

## Konfiguration vorbereiten

Im Projektordner mit Node.js 24:

```sh
npm ci
npm run setup
```

Das Skript fragt nach App-Adresse, optionalem Pfad zur Google-Client-JSON-Datei und einem neuen App-Passwort (mindestens 14 Zeichen, verborgene Eingabe). Es erzeugt `.env` mit Dateirechten `0600`, einem gesalzenen Passwort-Hash und einem zufälligen AES-Schlüssel. Es überschreibt keine bestehende `.env` und gibt keine Geheimnisse aus. Für Änderungen an der Google-Konfiguration die entsprechenden Werte in `.env` mit einem lokalen Editor ergänzen. Den Verschlüsselungsschlüssel bei vorhandenen Kontoverbindungen **beibehalten**.

Ohne lokalen Node kann das Setup auch mit dem Node-Container ausgeführt werden:

```sh
docker run --rm -it -v "$PWD:/work" -w /work node:24-alpine node scripts/setup.mjs
```

Die heruntergeladene Google-Clientdatei muss dabei unter `/work/...` erreichbar sein. Alternativ Google-Werte nach dem Setup direkt in `.env` eintragen. Eine vom root-Container angelegte `.env` bleibt `0600`; ihre Eigentümerschaft anschließend auf den administrierenden NAS-Benutzer setzen, ohne die Leserechte zu erweitern.

Wichtige Variablen:

| Variable | Bedeutung |
| --- | --- |
| `APP_URL` | Exakte Basisadresse ohne Unterpfad; HTTPS außer localhost |
| `APP_PASSWORD_HASH` | Vom Setup generierter scrypt-Hash |
| `ENCRYPTION_KEY` | 32 zufällige Bytes in Base64; unverändert sichern |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google-OAuth-Webclient |
| `DATA_DIR` | Verschlüsselter Kontotresor; Compose verwendet `/app/data` |
| `DEMO_MODE` | Standard `false`; Demo ist nur auf Loopback erlaubt |

## Hosting auf der Synology

1. Projektordner auf die Synology kopieren, z. B. `/volume1/docker/rayland-kontakte`. `.env` geschützt separat übertragen. `node_modules`, lokale Testdaten und `.git` werden nicht benötigt.
2. In Container Manager ein Projekt mit der vorhandenen `compose.yaml` erstellen oder per SSH starten:

   ```sh
   docker compose config --quiet
   docker compose up -d --build
   docker compose ps
   curl --fail http://127.0.0.1:3080/healthz
   ```

3. DSM → Systemsteuerung → Anmeldeportal → Erweitert → Reverse Proxy:
   - Quelle: HTTPS, `kontakte.ray.land`, Port `443`.
   - Ziel: HTTP, `127.0.0.1`, Port `3080`.
   - Passendes gültiges TLS-Zertifikat zuordnen. DNS und vorhandene Zugangswege entsprechend einrichten.
   - Port `3080` bleibt an Loopback gebunden; von außen wird ausschließlich der HTTPS-Zugang verwendet. Der OAuth-Rücksprung erfolgt über den Browser. Google benötigt keinen eingehenden Webhook-Zugang zum NAS.
4. HTTPS-Adresse öffnen, mit dem **App-Passwort** anmelden, **Konto verbinden** wählen und bei Google die Kontaktberechtigung erteilen.
5. Für jedes weitere Google-Konto erneut **Konto verbinden** wählen. Die Google-Kontoauswahl erscheint bei jeder Verknüpfung. Dasselbe erneut verbundene Google-Konto aktualisiert seine bestehende Verbindung, statt doppelt angelegt zu werden.
6. In **Einstellungen** Konten z. B. „Privat“ und „Arbeit“ nennen. Kontaktliste gemeinsam oder je Konto anzeigen. Beim Anlegen das Zielkonto wählen; Bearbeitung und Löschung erfolgen im angezeigten Ursprungskonto.

[DSM-Reverse-Proxy-Dokumentation](https://kb.synology.com/en-in/DSM/help/DSM/AdminCenter/system_login_portal_advanced).

## Betrieb und Datensicherheit

- **Eine persönliche Arbeitsfläche:** Alle verbundenen Konten gehören zu einer gemeinsamen App-Installation. Wer das App-Passwort kennt, kann auf alle darin verbundenen Konten zugreifen. Dies ist keine Anwendung mit getrennten Benutzermandanten.
- Google-Tokens, E-Mail-Adressen und Kontonamen liegen verschlüsselt in `accounts.enc` im Docker-Volume. Für bestätigte Übertragungen speichert `moves.enc` zusätzlich die übertragenen Kontaktfelder und Vorgangskennungen; `move-batches.enc` enthält Auswahl und Fortschritt einer Sammelverschiebung. Alle drei Dateien verwenden AES-256-GCM mit demselben `ENCRYPTION_KEY`. Im normalen Abruf werden Kontakte nur im Browser/Arbeitsspeicher gehalten. Keine Kontaktdaten oder Tokens im Browser-LocalStorage.
- Der AES-GCM-Schlüssel liegt separat in `.env`. **Das vollständige Volume einschließlich vorhandener Journale und `.env` gemeinsam, geschützt sichern**. Bei einer Wiederherstellung müssen beide zusammenpassen. Den laufenden Container für eine konsistente Volumesicherung kurz stoppen. Der Healthcheck prüft nur den App-Prozess, nicht Google-Zugriffe.
- Browser-Sitzungen enden nach zwölf Stunden, nach Abmeldung oder Container-Neustart. Google-Kontoverbindungen bleiben bei Neustarts erhalten.
- OAuth mit State, PKCE und Nonce; Sitzungen mit HttpOnly-Cookies, CSRF-Prüfung und begrenzten Anmeldeversuchen. Secrets verbleiben im Backend. Die Anwendung vertraut keinem beliebigen weitergereichten Client-IP-Header; hinter dem NAS-Proxy gilt das Anmeldelimit daher gemeinsam für dessen Verbindungen.
- Beim Speichern werden nur geänderte Feldgruppen geschrieben. Weitere Telefonnummern/E-Mails sowie zusätzliche, nicht bearbeitete Google-Felder bleiben erhalten. ETags verhindern beim Aktualisieren das blinde Überschreiben eines inzwischen geänderten Kontakts.
- **Löschen:** Vor jedem Löschen werden die aktuelle Google-Version geprüft und Konto sowie Name bestätigt. Googles `deleteContact` bietet keine atomare ETag-Bedingung; zwischen Versionsprüfung und Löschung besteht deshalb ein kleines unvermeidbares Zeitfenster bei gleichzeitiger Bearbeitung auf einem anderen Gerät.
- **Verbindung entfernen** löscht nur die lokal gespeicherte Kontoverbindung und keine Google-Kontakte. Den Grant bei Bedarf zusätzlich unter [Google-Kontozugriffe](https://myaccount.google.com/connections) widerrufen.
- Bei abgelaufener Freigabe das betroffene Google-Konto erneut verbinden. Ein Fehler eines Kontos verhindert die Anzeige der übrigen Konten nicht.
- Die Anwendung benötigt Internet zu Google. Sie ist kein Offline-Adressbuch und keine vollständige lokale Sicherung deiner Kontakte.

## Entwicklung und Prüfungen

```sh
npm ci
npm run setup
# Für lokale Entwicklung APP_URL=http://localhost:3080 in .env verwenden.
npm run dev
npm run build
npm test
```

Die Backendtests prüfen echte HTTP-Routen mit einem simulierten Google-Provider: Authentifizierung, CSRF, Konto-Trennung, OAuth-State und Replay-Schutz, Teilfehler, Verschlüsselung, Schreibreihenfolge, ETag-Konflikte und die Begrenzung auf geänderte Felder. Sie verändern keine Google-Kontakte.

Auf macOS empfiehlt sich für `npm ci` und lokale Entwicklung eine Arbeitskopie außerhalb von CloudStorage-Synchronisationsordnern.

Für eine lokale Demo mit acht ausschließlich erfundenen Kontakten kann `DEMO_MODE=true` mit `APP_URL=http://localhost:3080`, `HOST=127.0.0.1` und einem **separaten leeren** `DATA_DIR` verwendet werden. Demoänderungen werden im Arbeitsspeicher gehalten und beim Neustart zurückgesetzt. Google-Verbindungen sind dort deaktiviert. Compose erzwingt `DEMO_MODE=false`.

## Umfang der ersten Version

Enthalten: mehrere Google-Konten, Kontonamen, gemeinsame/getrennte Ansicht, Suche, Favoritenfilter anhand der Google-Gruppe „starred“, wiederholbare E-Mail-/Telefon-/Adressfelder, Name/Firma/Position, Geburtstage auch ohne Jahr, Notizen, explizite Löschbestätigung, Google-Labelverwaltung einschließlich Mehrfachzuweisung und -entfernung, Ohne-Label-Filter, bestätigte Einzel-/Sammelübertragungen zwischen Konten, Kontaktfotoanzeige mit Upload/Ersetzen/Entfernen, Geburtstagskalender aus den Kontaktdaten, Immich-/Facebook-/LinkedIn-Verknüpfungen und WhatsApp-Chatlinks sowie mobile Ansicht.

Weitere Funktionen wie Umbenennen oder Löschen belegter Labels, automatisches Zusammenführen, Offlinebetrieb und eigene lokale Zusatzfelder sind nicht implementiert. Bei bestätigten Kontaktübertragungen werden vorhandene unterstützte Fotos und benutzerdefinierte Labels übernommen. Die [Bedienungsanleitung](usage.md) erklärt den aktuellen Ablauf und die Wiederaufnahme nach Unterbrechungen. Profilinformationen und „Weitere Kontakte“ aus Google werden nicht als bearbeitbare persönliche Kontakte importiert. Vorhandene Fotos und Zusatzfelder werden bei der Bearbeitung anderer Felder nicht verändert.

Designreferenz: [design/concept.png](../design/concept.png); daraus abgeleitete Komponenten und Ergänzungen stehen in [design/spec.md](../design/spec.md).

## Lizenz

Contavie steht unter der GNU Affero General Public License v3.0. Der vollständige Lizenztext liegt in [LICENSE](../LICENSE).
