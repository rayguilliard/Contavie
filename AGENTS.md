# Contavie

Node.js 24, React/Vite, Express und Google People API. Persönliche Arbeitsfläche mit mehreren Google-Konten; keine getrennten Benutzermandanten. Das App-Passwort schützt alle verknüpften Konten.

- Kontaktidentität immer aus Google-Konto-ID und Person-resourceName bilden. Keine automatische Zusammenführung oder Verschiebung zwischen Konten.
- Nur geänderte Feldgruppen an Google senden, ETags prüfen und nicht bearbeitete Kontaktfelder erhalten.
- Keine Zugangsdaten, echten Kontaktdaten, privaten Importe oder OAuth-Codes in Logs, Fixtures, Screenshots oder Git speichern.
- Vorhandene Verschlüsselungsschlüssel nicht automatisch ersetzen. Demo ausschließlich auf localhost; Beispieldaten und produktive Verbindungen getrennt halten.
- Nach Änderungen an Authentifizierung, Datenmodell oder Google-Schreibzugriffen `npm run build` und `npm test` ausführen. Tests mit simuliertem Provider oder ausdrücklich freigegebenem Testkonto durchführen.
- Deploymentvorbereitung, lokalen Test und tatsächlich verifizierten NAS-Betrieb klar unterscheiden.

Die Projektübersicht und Navigation stehen in README.md. Die vollständige Einrichtung, Betriebshinweise und Grenzen des Funktionsumfangs stehen in docs/installation.md; Bedienung und Wiederaufnahme von Übertragungen in docs/usage.md. Lizenz: AGPL-3.0-only; LICENSE erhalten.
