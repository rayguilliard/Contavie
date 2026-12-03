# Bedienung von Contavie

[Zur Projektübersicht](../README.md) · [Installation und Betrieb](installation.md)

- [Kontaktverknüpfungen](#kontaktverknüpfungen)
- [Geburtstagskalender](#geburtstagskalender)
- [Kontaktfotos](#kontaktfotos)
- [Google-Labels verwalten](#google-labels-verwalten)
- [Kontakte in ein anderes Konto verschieben](#kontakte-in-ein-anderes-konto-verschieben)
- [Mehrfachauswahl und ganze Labels verschieben](#mehrfachauswahl-und-ganze-labels-verschieben)
- [Markierten Kontakten gemeinsam ein Label zuweisen](#markierten-kontakten-gemeinsam-ein-label-zuweisen)
- [Labelzuordnungen einzeln oder für eine Auswahl entfernen](#labelzuordnungen-einzeln-oder-für-eine-auswahl-entfernen)
- [Leere Labels löschen](#leere-labels-löschen)
- [Deaktivierte Sammelaktionen](#deaktivierte-sammelaktionen)
- [Kontakte ohne Label](#kontakte-ohne-label)
- [Meldungen und gespeicherte Ergebnisse](#meldungen-und-gespeicherte-ergebnisse)

## Google-Labels verwalten

Links im Navigator stehen die **Labels unter den Google-Konten**. In der gemeinsamen Ansicht werden gleichnamige Labels als ein Eintrag mit summierter Kontaktanzahl angezeigt. Farbpunkte zeigen die beteiligten Konten; der Tooltip nennt die Anzahl je Konto. Ein Klick filtert über alle zugehörigen Konten. Ein Kontofilter zeigt nur dessen Labels, Farben und Zähler. Die Google-Label-IDs und Kontaktdaten bleiben pro Konto getrennt; die Zusammenfassung betrifft nur die Ansicht. **Alle Labels** hebt den Labelfilter auf.

Über das **Plus neben Labels** ein neues Label anlegen: Zielkonto auswählen, Labelnamen eingeben und **Bei Google anlegen** bestätigen. Doppelte Namen im selben Konto werden abgewiesen. In der Kontaktdetailansicht **Labels verwalten** öffnen und Häkchen setzen oder entfernen. Jede einzelne Änderung wird sofort im Ursprungskonto gespeichert. Das Entfernen einer Zuordnung löscht weder das Label noch den Kontakt. Die Anzeige und die Zähler aktualisieren sich nach erfolgreicher Bestätigung.

Die App schreibt gezielt einzelne Gruppenzugehörigkeiten über `contactGroups.members.modify`; weitere Labels und Kontaktfelder bleiben erhalten. Vor einer Änderung werden die aktuelle Kontaktversion und der benutzerdefinierte Gruppentyp geprüft; Systemgruppen werden nicht verändert. Gleichzeitige Schreibzugriffe werden pro Konto serialisiert. Google bietet bei `members.modify` keine atomare ETag-Bedingung; die App prüft daher unmittelbar vorher und sendet ausschließlich den gewünschten einzelnen Zusatz oder Entzug. Bei Fehlern den Dialog schließen und aktualisieren.

**Kontakte aktualisieren** liest Kontakte und Labels erneut ein. Der vorhandene Kontakt-Scope reicht aus; zusätzliche OAuth-Rechte sind nicht nötig. Leere Labels können über den Papierkorb im Navigator gelöscht werden (siehe unten). Umbenennen oder Löschen belegter Labels erfolgt weiterhin in Google Contacts. Technische Grundlage: [Labels anlegen](https://developers.google.com/people/api/rest/v1/contactGroups/create) und [Gruppenzuordnungen ändern](https://developers.google.com/people/api/rest/v1/contactGroups.members/modify).

## Kontakte in ein anderes Konto verschieben

Kontakt öffnen → **Verschieben** → anderes verbundenes Google-Konto auswählen. Die Checkbox bestätigt, dass der Ursprung nach geprüfter Kopie entfernt werden soll; anschließend **Jetzt verschieben**. Das gilt auch für alle Geräte, die mit den beiden Konten synchronisieren. Bestehende Kontakte im Ziel werden nicht zusammengeführt.

Contavie liest den vollständigen persönlichen Kontakt mit den von der People API unterstützten Feldern erneut: auch Websites, Spitznamen, Beziehungen, wichtige Daten und benutzerdefinierte Felder werden übernommen. Benutzerdefinierte Labels werden im Ziel über ihren Namen zugeordnet beziehungsweise angelegt; der Favoritenstatus wird übernommen. Kontaktfotos werden über Googles Foto-Endpunkt kopiert. Nur HTTPS-Fotos von Googleusercontent werden geladen, ohne OAuth-Token und ohne Weiterleitungen (JPEG/PNG, maximal 10 MiB). Profilinformationen, die Google nicht als persönlichen Kontakt zurückliefert, gehören nicht zur Übertragung.

Zuerst wird im Ziel angelegt, anschließend werden die übertragenen Werte, Labelzuordnungen und gegebenenfalls die Fotobestätigung geprüft. Erst danach wird der Ursprung mit erneuter Versionsprüfung gelöscht. Schreibvorgänge sperren beide Konten in stabiler Reihenfolge. Eine Änderung im Ursprung oder eine unvollständige Bestätigung verhindert das Löschen. Google unterstützt für `deleteContact` keine atomare ETag-Bedingung; das oben beschriebene kleine Zeitfenster bleibt auch beim Verschieben bestehen. Der Google-Verlauf beziehungsweise die bisherige Kontakt-ID wird nicht mitgenommen.

Bei Unterbrechungen **Erneut prüfen** verwenden. `moves.enc` speichert den Vorgang mit AES-256-GCM und demselben `ENCRYPTION_KEY` wie die Kontoverbindungen. Vor dem nicht wiederholbaren Anlegen wird auf Platte gesichert. Eine private `clientData`-Vorgangskennung auf der Zielkopie erlaubt Wiederaufnahme nach verlorener Antwort, ohne blind eine zweite Kopie anzulegen. Nach einem Neustart öffnet der Dialog wieder das Ziel des offenen Vorgangs. Zielkopie bis zum Abschluss nicht bearbeiten. Bei unklarem Erstellungsstatus ohne eindeutig auffindbare Kopie wird kein zweiter Anlegeversuch gesendet; beide Konten in Google Contacts prüfen. Bei Teilfehlern können Zielkopie und neu angelegte Labels bereits vorhanden sein. Sie werden nicht automatisch zurückgelöscht.

Für Sicherung/Wiederherstellung das gesamte Daten-Volume einschließlich **accounts.enc und moves.enc** zusammen mit der geschützten `.env` aufbewahren. Das Journal enthält verschlüsselte Kontaktfelder; es ist keine allgemeine Kontaktsicherung. Die Backendtests verwenden ausschließlich erfundene Kontakte und simulierte Google-Antworten, einschließlich verlorener Erstellungs-/Löschantworten, Wiederaufnahme nach Neustart, Versionskonflikten, Fotofehlern und fehlenden Zielfeldern.

Technische Grundlage: [Kontakt anlegen](https://developers.google.com/people/api/rest/v1/people/createContact), [Kontakt lesen](https://developers.google.com/people/api/rest/v1/people/get), [Kontaktfoto aktualisieren](https://developers.google.com/people/api/rest/v1/people/updateContactPhoto).


## Mehrfachauswahl und ganze Labels verschieben

Neben jedem Kontakt steht eine Checkbox. Mehrere Kontakte markieren oder **Alle Treffer markieren** verwenden und **Ausgewählte verschieben** öffnen. Der Dialog nennt die Anzahl, die Ursprungskonten und das Ziel. Das Ziel muss außerhalb der ausgewählten Ursprungskonten liegen; bei zwei verbundenen Konten deshalb Kontakte aus einem Konto wählen. Konto-/Labelwechsel hebt die Markierung auf; bei einer Suche bleibt die Auswahl erhalten. „Alle Treffer“ betrifft nur die sichtbaren Suchergebnisse.

Für ein vollständiges Label links das Label wählen und **Ganzes Label verschieben (Anzahl)** verwenden. Diese Aktion enthält alle Mitglieder des Labels, auch wenn eine Suche nur einen Teil zeigt. Das Backend prüft vor dem Start die vollständige Mitgliedermenge und die Kontaktversionen erneut; bei Änderungen muss die Auswahl aktualisiert und neu bestätigt werden. Labels und weitere Zuordnungen jedes Kontakts werden wie bei der Einzelverschiebung übernommen. Das Label im Ursprung bleibt bestehen und kann danach leer sein; es wird nicht automatisch gelöscht. Leere Labels haben keine verschiebbaren Kontakte.

Nach Bestätigung arbeitet der Server die festgelegte Auswahl nacheinander ab, auch wenn der Dialog oder Browser geschlossen wird. Fortschritt über **Fortschritt öffnen**, nach Abschluss über **Ergebnis ansehen**. Bei einem ungeklärten Kontakt pausiert der ganze Vorgang: Ursache prüfen, dann **Fortsetzen / erneut prüfen**. Erfolgreich verschobene Kontakte werden übersprungen; die vorhandene Einzelkontakt-Wiederaufnahme verhindert erneute Zielkopien nach verlorenen Antworten. **Nach aktuellem Kontakt pausieren** beendet den gerade begonnenen Kontakt, **Rest abbrechen** lässt alle übrigen Kontakte im Ursprung. Bereits ausgeführte Übertragungen und angelegte Labels werden nicht zurückgesetzt. Es gibt jeweils höchstens eine offene Sammelverschiebung.

Die verschlüsselte Datei **move-batches.enc** im Daten-Volume speichert Auswahl, Versionen, Anzeigenamen und Fortschritt mit demselben ENCRYPTION_KEY wie die bestehenden Dateien. Nach einem Dienstneustart stehen unterbrochene Sammelvorgänge auf pausiert; sie starten erst nach **Fortsetzen**. Zusammen mit **accounts.enc**, **moves.enc** und der geschützten .env sichern. Das bisherige moves.enc-Format bleibt unverändert. Neue API-Routen /api/move-batches sowie pause/resume/cancel sind an dieselbe Anmeldung, Origin-/CSRF-Prüfung und Eingabevalidierung gebunden. Tests und Browserabnahme verwenden ausschließlich simulierte beziehungsweise erfundene Kontakte.


## Markierten Kontakten gemeinsam ein Label zuweisen

Über Suche oder Liste Kontakte markieren → **Label zuweisen** → pro betroffenem Google-Konto ein Label auswählen → **Allen Label zuweisen**. Die Auswahl bleibt bei einer anderen Suche erhalten; der Dialog nennt die gesamte Anzahl einschließlich gerade ausgeblendeter Markierungen. **Neues Label anlegen …** erlaubt einen Namen je Konto direkt im Dialog. Gleichnamige neue Labels bleiben bei Google kontogetrennt und erscheinen in der gemeinsamen Navigation als ein Eintrag mit mehreren Farbpunkten.

Die Zuweisung ergänzt nur das gewählte Label. Bestehende Labels und andere Kontaktfelder bleiben erhalten. Google erhält pro Konto reine Hinzufügungen in Blöcken von maximal 1000 Kontakten. Vorher werden Kontaktversionen und die benutzerdefinierte Label-ID geprüft; danach wird die Mitgliedschaft erneut gelesen. Veraltete oder fehlende Kontakte und unbestätigte Zuordnungen erscheinen einzeln im Dialog. **Offene erneut prüfen** wiederholt nur offene Fälle; bereits vorhandene Zuordnungen sind idempotent. Bestätigte Kontakte werden aus der Markierung entfernt und Zähler aktualisiert. Es gibt keine kontenübergreifende automatische Labelanlage ohne ausdrückliche Namenseingabe.

Die neue POST-Route `/api/accounts/:id/contacts/labels` verlangt Anmeldung, korrekten Origin, CSRF, strikte Eingaben, Kontaktversionen und `confirmed: true`. Die bestehenden Kontoschreibwarteschlangen gelten auch hier. Google unterstützt für Gruppenmitgliedschaften keine atomare ETag-Bedingung; eine gleichzeitige externe Änderung bleibt möglich. Bei unterbrochener Antwort ist das Ergebnis erst nach erneutem Lesen bestätigt. Die Zuweisung verwendet kein neues lokales Datenjournal. Ganze Labels werden weiterhin aus einem gewählten Ursprungskonto verschoben; bei einer gemeinsamen Ansicht mehrerer Ursprünge nennt der deaktivierte Verschiebeknopf diese Voraussetzung.

Technische Grundlage: [Google contactGroups.members.modify](https://developers.google.com/people/api/rest/v1/contactGroups.members/modify).


## Labelzuordnungen einzeln oder für eine Auswahl entfernen

Einzeln: Kontakt öffnen → **Label vom Kontakt entfernen** → zu entfernendes Label wählen → **Gewählte Zuordnungen entfernen**. Alternativ in **Labels verwalten** das Häkchen entfernen.

Mehrere: Kontakte über Suche/Liste markieren → **Label entfernen** → pro betroffenem Konto ein Label wählen → **Gewählte Zuordnungen entfernen**. Konten mit „Für dieses Konto nichts ändern“ werden übersprungen; mindestens ein Konto muss gewählt sein. Kontakte ohne die gewählte Zuordnung gelten nach Rückprüfung bereits als erledigt. Kontakte, andere Labelzuordnungen und die Labeldefinition bleiben erhalten; ein Label kann anschließend leer sein. Neues Labelanlegen wird im Entfernen-Dialog nicht angeboten.

Die bestehende Sammelroute akzeptiert zusätzlich `assigned: false` (ohne Parameter bleibt es bei der bisherigen Zuweisung). Die App sendet ausschließlich `resourceNamesToRemove` in Blöcken von maximal 1000, prüft aktuelle Versionen, kontoeigene benutzerdefinierte Labels und die anschließende Abwesenheit der Zuordnung. Google-Teilfehler für verschwundene Kontakte oder die letzte geschützte Kontaktgruppe werden pro Kontakt ausgewiesen. Systemgruppen sind nicht auswählbar. Offene Ergebnisse lassen sich erneut prüfen; bereits entfernte Zuordnungen werden nicht noch einmal geschrieben. Es wird kein Kontakt- oder Label-Löschendpunkt für diese Funktion verwendet.


## Leere Labels löschen

Links neben einem leeren Label auf das Papierkorb-Symbol klicken, Google-Konto prüfen und **Leeres Label bei Google löschen** bestätigen. Bei gleichnamigen Labels mehrerer Konten enthält die Kontoauswahl nur die leeren Ursprünge. Gelöscht wird ausschließlich das gewählte Konto-Label. Der andere Ursprung bleibt erhalten; wenn der letzte Ursprung gelöscht ist, fällt der aktive Labelfilter auf „Alle Labels“ zurück.

Die DELETE-Route `/api/accounts/:id/labels/:labelId` verlangt Anmeldung, Origin, CSRF und `confirmed: true`. In der Kontowarteschlange wird unmittelbar vorher bei Google mit `maxMembers: 1` und `memberCount` geprüft, ob das benutzerdefinierte Label noch leer ist. Zusätzlich werden die Mitgliedschaften aller Kontakte über sämtliche Seiten unabhängig geprüft, da Googles Gruppenzähler verzögert sein können und bei null fehlen. Fehlerhafte Antworten oder belegte Gruppen werden abgewiesen. Google erhält ausdrücklich `deleteContacts: false`. Google bietet keine atomare Leerheitsbedingung: Eine parallele Änderung außerhalb Contavies kann zwischen Prüfung und Löschen erfolgen; Kontakte werden dabei nicht gelöscht. Bei unklarer Antwort schließen und aktualisieren, bevor erneut entschieden wird. Umbenennen und Löschen belegter Labels sind nicht enthalten.


## Deaktivierte Sammelaktionen

Direkt unter den Auswahlbuttons erklärt Contavie, warum eine Aktion gesperrt ist; bei einem offenen Verschiebevorgang führt **Fortschritt der Sammelverschiebung öffnen** zum bestehenden Vorgang. Eine laufende Sammelverschiebung sperrt vorübergehend Label-Sammelaktionen. Bei einer **pausierten** Verschiebung sind nur Auswahlen mit noch nicht abgeschlossenen Ursprungskontakten für Labeländerungen gesperrt; andere Kontakte lassen sich weiter gemeinsam mit Labels versehen oder davon lösen. Kontaktidentitäten werden auch hier aus Konto und Ressourcen-ID gebildet. Neue Sammelverschiebungen erfordern weiterhin den Abschluss oder ausdrücklichen Restabbruch des offenen Vorgangs. Es wird nichts automatisch fortgesetzt oder abgebrochen.

Der Fortschritt wird auch bei pausierten Vorgängen erneut gelesen, damit Änderungen aus einem anderen Browserfenster ankommen. Bei Fortschrittsänderungen werden Kontakte aktualisiert und bestehende Markierungen für weiterhin vorhandene Kontakte erhalten. Ladezustände, fehlende Labelabrufe, ein fehlendes zweites Konto sowie ein leeres oder kontenübergreifend zusammengefasstes Label erhalten ebenfalls verständliche Hinweise.


## Kontakte ohne Label

Links unter **Labels → Ohne Label** zeigt Contavie Kontakte ohne benutzerdefiniertes Google-Label. Google-Systemgruppen wie „myContacts“ und „starred“ zählen nicht als eigenes Label; ein Kontakt kann deshalb Favorit und zugleich ohne Label sein. Der Zähler und die Treffer gelten für das gewählte Konto beziehungsweise alle verbundenen Konten. Die Suche schränkt die Treffer zusätzlich ein; der Zähler zeigt weiterhin den Gesamtbestand im gewählten Kontobereich.

Die Auswahl ist ein virtueller Filter und legt bei Google kein Label an. Konto und Gruppenressource werden getrennt berücksichtigt; ein gleichnamiges echtes Google-Label „Ohne Label“ bleibt unabhängig. Bei unvollständigem Kontakt-/Labelabruf wird kein vermeintlich vollständiger Ohne-Label-Bestand angezeigt. Aktualisieren und der Wechsel zu einem anderen einzelnen Konto erhalten den Filter; „Alle Kontakte“ hebt ihn auf. Über die vorhandene Mehrfachauswahl können Treffer Labels erhalten oder verschoben werden. Nach einer Zuweisung verschwinden sie aus diesem Filter; **Ganzes Label verschieben** wird für den virtuellen Filter nicht angeboten.


## Meldungen und gespeicherte Ergebnisse

Erfolgsbestätigungen verschwinden nach fünf Sekunden. Dasselbe Ereignis startet auch bei identischem Meldungstext erneut volle fünf Sekunden. Solange Du mit der Maus über der Meldung bist oder eine Schaltfläche darin per Tastatur fokussierst, bleibt sie stehen; anschließend beginnt die Lesezeit erneut. Über das Kreuz kann sie sofort geschlossen werden.

Abgeschlossene oder abgebrochene Sammelverschiebungen lösen nur beim neuen Statuswechsel eine kurze Abschlussmeldung aus. Bereits bekannte Ergebnisse werden beim Laden der Seite nicht erneut als Banner eingeblendet. Unter **Einstellungen → Sammelverschiebungen** sind die gespeicherten Fortschritte und Ergebnisse weiterhin erreichbar. Laufende und pausierte Vorgänge sowie Fehler und notwendige Einrichtungshinweise bleiben sichtbar. Fehlgeschlagene Google-Anmeldungen und unvollständige Sammelzuweisungen werden ebenfalls nicht automatisch ausgeblendet.


## Kontaktfotos

Vorhandene persönliche Google-Kontaktfotos erscheinen in Liste und Detailansicht. Fehlende oder nicht ladbare Fotos fallen auf die bisherigen Emoji-festen Initialen zurück. Die Liste lädt Fotos erst in Bildschirmnähe. Bilder werden über eine angemeldete Contavie-Route vom Server geladen; der Browser ruft keine fremden Fotoadressen direkt auf. Google-Standardbilder und fremde Profilquellen werden nicht als eigenes bearbeitbares Kontaktfoto behandelt.

**Foto hinzufügen / Foto ändern** öffnet die Vorschau des gewählten Kontakts und zeigt dessen Google-Konto. JPEG, PNG oder WebP bis 10 MiB auswählen. Der Browser richtet das Bild aus, erstellt einen mittigen quadratischen Ausschnitt mit höchstens 1024 Pixeln und speichert eine JPEG-Vorschau ohne ursprüngliche Dateimetadaten. Erst **Bei Google speichern** überträgt diese Vorschau. **Foto entfernen** benötigt eine zusätzliche Bestätigung und ändert ausschließlich das Foto im angegebenen Konto. Google synchronisiert die Änderung mit verbundenen Geräten; ein konkreter iPhone-Test ist separat erforderlich.

Schreibzugriffe prüfen die aktuelle Kontaktversion und laufen in der bestehenden Kontowarteschlange. Veraltete Versionen werden abgewiesen; Namen, Telefonnummern, Notizen und Labels werden nicht ersetzt. Googles Foto-Endpunkte bieten keine atomare ETag-Bedingung; eine externe Änderung zwischen Prüfung und Schreiben bleibt möglich. Bei unterbrochener oder unbestätigter Antwort schließen und aktualisieren. Nur die Foto-Route nimmt größere JSON-Eingaben an; serverseitig maximal 2 MiB JPEG/PNG. Lesende Bildantworten sind privat und nicht dauerhaft cachebar. Bilder werden nicht zusätzlich im Daten-Volume gespeichert. Die bestehende Google-Kontaktberechtigung reicht aus.


## Geburtstagskalender

**Geburtstage** im Navigator öffnet einen Kalender aus den bereits geladenen Google-Kontakten. Die Monatsansicht bietet vor/zurück und **Heute**. Ein Tag filtert die Liste darunter; **Ganzer Monat** zeigt wieder alle Geburtstage des Monats. Auf kleinen Bildschirmen stehen Anzahl und Tagesauswahl im Raster, die vollständigen Namen darunter. Ein Klick auf einen Namen öffnet den richtigen Kontakt samt Ursprungskonto zur Bearbeitung.

**Nächste Geburtstage** sortiert unabhängig vom sichtbaren Monat ab heute, einschließlich Jahreswechsel. Die Kontoauswahl und Suche gelten für beide Bereiche. Kontofarbe und Kontoname zeigen die Herkunft; gleiche Kontakte in verschiedenen Konten bleiben getrennte Einträge. Monatsansicht und Alter berücksichtigen das gewählte Kalenderjahr. Ohne Geburtsjahr erscheint kein erfundenes Alter. Geburtstage am 29. Februar werden in Jahren ohne Schalttag am 28. Februar angezeigt und entsprechend gekennzeichnet. Die Berechnung verwendet Europe/Berlin; die Ansicht aktualisiert das heutige Datum auch nach Mitternacht.

Nur vollständige, gültige Tag-/Monatsangaben werden eingeordnet; reine Texte und unvollständige Angaben werden mit einem Hinweis gezählt. Bei Abruffehlern ist der Kalender ausdrücklich als unvollständig markiert. **Geburtstage aktualisieren** liest die bestehenden Kontaktdaten erneut. Der Kalender benötigt keine weitere Google-Freigabe, erzeugt keine Google-Kalendertermine und verändert keine Geburtstagsdaten.


## Kontaktverknüpfungen

Im Kontakt stehen unter **Verknüpfungen** die gespeicherten Immich-, Facebook- und LinkedIn-Profile sowie **WhatsApp öffnen**. **Verknüpfungen bearbeiten** öffnet die Verwaltung im angezeigten Google-Konto. Die Profiladressen werden als Websites im Google-Kontakt gespeichert. Andere Websites bleiben erhalten; beim Verschieben eines Kontakts werden diese Verknüpfungen mit übertragen.

Für Immich die Person in der eigenen Immich-Oberfläche öffnen und deren vollständige HTTPS-Adresse (`…/people/Personen-ID`) einfügen. Für Facebook und LinkedIn direkte Profiladressen verwenden. Mehrere Profile pro Dienst können hinzugefügt und einzeln entfernt werden. Erst **Bei Google speichern** übernimmt Änderungen; ein leeres Profilfeld entfernt die entsprechende Verknüpfung. Es werden ausschließlich die geänderten Dienste gespeichert und vorher aktuelle Kontaktversionen geprüft.

Für WhatsApp werden die aktuellen internationalen Telefonnummern des Kontakts angeboten. Bei einer einzigen gültigen Nummer ist der Chat-Link sofort verfügbar; bei mehreren Nummern lässt sich eine bevorzugte Nummer speichern. Fehlt diese später im Kontakt, muss die Auswahl erneut geprüft werden. Lokale Nummern werden nicht durch ein geratenes Land ergänzt. Das Öffnen eines Links sendet keine Nachricht und bestätigt nicht, dass die Person WhatsApp nutzt.

Profiladressen müssen HTTPS verwenden; Zugangsdaten in URLs, Skript-Links und fremde Facebook-/LinkedIn-Domains werden abgewiesen. Die App ruft über diese Verknüpfungen keine fremden Profilseiten oder Immich-Bilder automatisch ab und benötigt dafür keinen zusätzlichen Immich-API-Schlüssel. Externe Links öffnen sich erst nach einem Klick. Die Einbindung ist eine Profilverknüpfung, kein automatischer Fotoabgleich.
