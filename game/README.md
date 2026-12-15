# cloud-arena

Multiplayer-Zellenspiel für M346, Person 1. Node.js 20+, Express, Socket.IO und Canvas. Kein Frontend-Framework, kein Build-Schritt. In diesem Ordner ist nur das Spiel, keine Infrastruktur.

## Lokal starten

Eine Arena inklusive Webseite, entsprechend der Schnittstelle aus der Mail:

    cd game
    npm install
    npm start

Webseite: http://localhost:3000
Health Check: http://localhost:3000/health

Drei voneinander getrennte Arenas plus separater Web-Prozess:

    npm run dev

Die Webseite läuft auf Port 3000. Die drei Arena-Prozesse laufen ausschliesslich auf 127.0.0.1:3001–3003. Der Web-Prozess vermittelt die WebSocket-Verbindungen zur ausgewählten Arena. Alle Prozesse werden mit Ctrl+C gemeinsam beendet. Der Dev-Start deaktiviert CloudWatch und DynamoDB ausdrücklich.

Für einen Handy-Test im gleichen WLAN die lokale IP des Rechners mit Port 3000 öffnen. Die Firewall muss eingehende Verbindungen erlauben. Kein Test auf einem physischen Handy durchgeführt; Touch wurde im mobilen Browser-Emulator geprüft.

## Spielen

- Namen und Farbe angeben, Arena auswählen, beitreten.
- Maus oder Touch: Jede eigene Teilzelle steuert von ihrem Standort auf denselben Zeigerpunkt zu. Je kleiner die Zelle, desto schneller bewegt sie sich; nahe am Ziel bremst sie individuell ab. Auf Touch endet die Bewegung beim Loslassen. Alternativ Pfeiltasten; W bleibt die Aktion für Masse abgeben.
- Leertaste bzw. Touch-Button: Jede eigene Zelle ab **32 Masse** wird halbiert. Jede Teilzelle behält mindestens **16 Masse**; es gibt keine feste Grenze von 8 Zellen mehr. Pro Tastendruck wird jede geeignete Zelle einmal geteilt, mit 0,65 Sekunden Abklingzeit. Beispiel: 64 Masse lassen sich ohne zusätzliche Nahrung bis auf 4 Zellen à 16 teilen, 512 Masse bis auf 32 Zellen à 16. Nach 12 Sekunden können eigene Zellen wieder verschmelzen. Die Mindestmasse ist als `MIN_CELL_MASS` in `public/simulation.mjs` definiert.
- W bzw. Touch-Button: Masse abgeben. Teilen, Dash und Abgeben richten sich bei Maus/Touch ebenfalls pro Zelle zum gemeinsamen Ziel aus.
- Shift bzw. Dash-Button: kurzer Geschwindigkeitsschub in die aktuelle Steuerrichtung. Kostet 5 % der aktuellen Gesamtmasse, proportional pro eigener Zelle. 3 Sekunden Abklingzeit. Der Server prüft Kosten und Cooldown. Bei zu kleinen Zellen ist der Dash gesperrt.
- Nahrung macht grösser. Gegner können ab 20 % Massenvorsprung und ausreichender Überdeckung gefressen werden.
- Den hellblauen, zackigen **Magnet-Bot** fressen: 30 Sekunden lang Nahrung im Umkreis anziehen. Der gestrichelte Kreis zeigt die Reichweite; links stehen Countdown und Restzeit-Balken.
- Drei Sekunden Startschutz. Nach dem Tod sofort neu starten.
- Escape / Verlassen: Spielmenü. Das ist keine Pause; zum tatsächlichen Verlassen „Zur Arena-Auswahl“ wählen.
- Top 5, eigene Platzierung, Masse, Ping, Minikarte und Serverkennung werden angezeigt.
- Bots erhalten zufällige, pro Arena eindeutige Namen und nach jedem Respawn einen neuen. Nur der Magnet-Bot heisst immer „Magnet“.
- Bots sind in Rangliste und Spielerzahlen ausdrücklich als Bots gekennzeichnet.

## Magnet-Power-up

Jede Multiplayer-Arena startet zusätzlich zu den normalen Bots mit einem Magnet-Bot. Er ist sternförmig mit zwölf Zacken, heisst „Magnet“ und ist auf der Minikarte hellblau hervorgehoben. Er streift langsam umher, bleibt bei 36 Masse und frisst selbst weder Nahrung noch Spieler. Zum Fressen gelten die normalen Grössen- und Startschutzregeln. Nach dem Fressen erscheint er nach 8 Sekunden an einem neuen Spawnpunkt wieder; „Bots entfernen“ entfernt auch den Spezial-Bot.

Der Magnet zieht Nahrung bis **220 Spieleinheiten ab dem Rand jeder eigenen Zelle** mit begrenzter Geschwindigkeit heran. Die Nahrung zählt erst beim tatsächlichen Einsammeln; Gegner werden nicht angezogen. Bei überlappenden Magnetfeldern entscheidet der nächste Zellrand. Die Sperrzeit für frisch selbst abgegebene Masse bleibt gültig.

Die Wirkung dauert **30 Sekunden**, gilt auch nach dem Teilen für alle eigenen Zellen und endet beim Tod oder Arena-Wechsel. Ein weiterer Magnet-Bot setzt die verbleibende Zeit wieder auf 30 Sekunden, statt sie aufzuaddieren. Alle Regeln und die Restzeit werden vom Server bestimmt. `MAGNET_DURATION` und `MAGNET_RANGE` in `public/simulation.mjs` steuern Dauer und Reichweite.

## Lokales Tutorial

Im Menü über „Lokales Tutorial“ starten. Sechs interaktive Aufgaben: Bewegen, Nahrung sammeln, Teilen, Masse abgeben, Dash und Gegner fressen. „Weiter“ wird erst nach Erfüllung der jeweiligen Aufgabe freigeschaltet. Für die letzte Aufgabe wird eine einzelne Übungszelle mit derselben Gesamtmasse vorbereitet; im Multiplayer gelten weiterhin die normalen Verschmelzzeiten.

Die Simulation läuft ausschliesslich im Browser und nutzt dieselben Spielregeln wie der Multiplayer. Keine Socket-Verbindung, kein Arena-Spieler, keine Highscores und keine Cloud-Aufrufe. Nach dem Laden der Webseite funktioniert der gesamte Durchlauf auch bei getrennter Netzwerkverbindung. Für das erstmalige Laden der Dateien wird die lokal gestartete Webseite benötigt.

Das Tutorial-Menü pausiert die lokale Simulation tatsächlich. Nach Abschluss kannst du das Tutorial neu starten oder zur Arena-Auswahl zurückkehren. Vollständige Offline-Durchläufe mit Tastatur und Touch sind automatisiert geprüft.

## Vereinbarte Schnittstelle für Person 2

    npm install && npm start
    PORT=3000
    GET /health -> 200 {"status":"ok"}

`npm start` ist standardmässig eine eigenständige Arena mit Webseite. Für das Modell „jede ALB-Zielinstanz ist eine Arena“ benötigt Person 2 keine Änderungen am Spielcode.

Für die ursprünglich gewünschte separate Webseiten-Instanz gibt es zusätzlich zwei Rollen:

    PORT=3001 ARENA_ID=arena-01 npm run start:arena
    PORT=3000 npm run start:web

`start:arena` enthält nur die Spielsimulation und APIs, keine Webseite. `start:web` enthält Webseite, Arena-Liste und Socket.IO-Gateway, keine eigene Spielsimulation. Interne Arena-Adressen stehen nur serverseitig in `config/arenas.json` oder `ARENAS_JSON`. Der Browser braucht keinen direkten Zugriff auf private VPC-Adressen.

`config/arenas.json` ist eine Anwendungs-Konfiguration, kein IaC. Später dort die privaten Arena-Adressen eintragen oder als `ARENAS_JSON` übergeben. Mit `ARENA_DISCOVERY=ec2` entdeckt der Web-Prozess neue ASG-Instanzen automatisch (EC2-Tag, Recht `ec2:DescribeInstances`) und benennt sie eindeutig „Arena 1“, „Arena 2“ … Eine Nummer bleibt, solange die Instanz läuft. Ein ALB mit Sticky Sessions alleine ermöglicht keine gezielte Auswahl einer bestimmten Arena.

## Umgebungsvariablen

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| PORT | 3000 | HTTP und Socket.IO |
| HOST | 0.0.0.0 | Bind-Adresse; für nur lokalen Zugriff 127.0.0.1 setzen |
| MODE | standalone | standalone, arena oder web; alternativ npm-Scripts |
| GAME_TITLE | cloud-arena | Anzeigename; Titel und Header werden daraus gesetzt |
| ARENA_ID | local | Eindeutiger lokaler Bezeichner |
| ARENAS_JSON | config/arenas.json | JSON-Array mit id, name, endpoint für den Web-Prozess |
| ARENA_DISCOVERY | leer | `ec2`: Web-Prozess findet laufende Arena-Instanzen alle 10 s über ihren EC2-Tag; ersetzt ARENAS_JSON |
| ARENA_DISCOVERY_TAG | Role=arena | Tag (Key=Value) der Arena-Instanzen |
| MANUAL_ARENA_TAG | leer | Tag (Key=Value) der Auto Scaling Group, in der die Lobby per Knopf Arenas startet; braucht ADMIN_KEY |
| ARENA_PORT | 3000 | Port der entdeckten Arenas |
| BOT_COUNT | 6 | Normale Startbots pro Arena; 0–200, zusätzlich ein Magnet-Bot |
| FOOD_COUNT | 900 | Nahrung pro Arena; 0–3000 |
| MAX_PLAYERS | 40 | Verbundene echte Spieler pro Arena; 1–100, keine garantierte Kapazität |
| NODE_ENV | nicht gesetzt | production schaltet Demo-Steuerung standardmässig aus |
| DEMO_CONTROLS | lokal true, production false | Bot-Buttons und schreibende Bot-API aktivieren |
| ADMIN_KEY | leer | Schlüssel zum Entfernen echter Spieler (nur a–z, A–Z, 0–9, _ und -); leer = nur Bots können entfernt werden |
| ENABLE_METRICS | false | CloudWatch-Metrik alle 60 Sekunden aus Arena-Prozessen |
| HIGHSCORE_TABLE | leer | Optionaler DynamoDB-Tabellenname |
| AWS_REGION | us-east-1 | AWS-SDK-Region |
| ALLOWED_ORIGINS | leer | Zusätzliche erlaubte Browser-Origins, kommagetrennt; derselbe Host ist immer erlaubt |
| INSTANCE_ID / AVAILABILITY_ZONE | IMDSv2 / local | Optionaler expliziter Override, z. B. für lokale Demos |

Metadaten werden mit IMDSv2 gelesen: Token per PUT, danach Instance-ID und Availability Zone; insgesamt höchstens eine Sekunde Wartezeit. Ohne erreichbare Metadaten steht dort `local`. Die Instance-ID bestimmt eine feste Arena-Farbe. `npm run dev` setzt unterscheidbare lokale Serverkennungen.

## Endpunkte

- GET /health: 200 mit status=ok; während Shutdown 503 mit status=draining.
- GET /api/stats: instanceId, availabilityZone, players (echte verbundene Spieler), bots, capacity, Farbe, Rolle und draining.
- GET /api/config: Anzeigename, Rolle, Farben und Demo-Schalter.
- GET /api/arenas: Arena-Liste mit Erreichbarkeit und Spielerzahlen, ohne interne Endpoints.
- POST /api/bots?count=50: 1–100 Bots hinzufügen, höchstens 200 insgesamt.
- DELETE /api/bots: alle Bots entfernen.
- POST /api/arenas/:id/bots?count=50 und DELETE /api/arenas/:id/bots: dieselben Aktionen über den Web-Prozess.
- POST /api/arenas: manuelle Arena starten. DELETE /api/arenas: eine leere manuelle Arena beenden. Nur im Web-Prozess mit MANUAL_ARENA_TAG und Header `x-admin-key`.
- DELETE /api/players/:id (über den Web-Prozess: /api/arenas/:id/players/:playerId): einzelnen Bot oder Spieler entfernen. Braucht DEMO_CONTROLS; für echte Spieler zusätzlich den Header `x-admin-key`. Entfernte Spieler landen in der Lobby und können wieder beitreten.
- GET /api/highscores: enabled=false ohne DynamoDB; sonst globale Top 10.

Bot-Endpunkte sind Demo-Werkzeuge, keine authentifizierte Administration. Auf einem öffentlichen Server deaktivieren oder separat schützen. Bots führen tatsächliche Bewegung, Nahrungssuche und Kollisionsberechnung aus; es gibt keine künstliche Endlosschleife. Ob das für die gewählte EC2-Grösse einen CPU-Scaling-Schwellwert erreicht, muss Person 2 auf AWS messen. +50 Bots garantiert kein Scaling.

## Multiplayer und Zustand

Der Server simuliert die Arena mit 30 Ticks pro Sekunde und sendet 15 Zustandsupdates pro Sekunde. Clients senden nur Name/Farbe, Maus-/Touch-Ziel in Weltkoordinaten (unter Berücksichtigung von Kameraposition und Zoom), alternativ eine Tastatur-Steuerrichtung sowie Aktionen wie Teilen. Der Server validiert und begrenzt die Ziele auf die Arena und berechnet Richtung, Abbremsen und massenabhängige Geschwindigkeit für jede Teilzelle separat. Im Mausmodus laufen die Zellen zum gemeinsamen Ziel, nicht zum Gruppenmittelpunkt; die normalen Kollisions- und Verschmelzregeln bleiben erhalten. Masse, Positionen, Fressen und Rangliste werden ausschliesslich serverseitig bestimmt. Socket.IO verwendet auf beiden Seiten nur den Transport `websocket`.

Jeder Arena-Prozess hält seinen eigenen Zustand im RAM. Beim Prozessende gehen Nahrung, Positionen und laufende Runden verloren. Bei SIGTERM/SIGINT wird die Arena zuerst als schliessend markiert und eine Wechselmeldung gesendet. Nach 1,2 Sekunden werden Verbindungen geschlossen. Der Client sucht automatisch eine erreichbare Arena und startet dort eine neue Runde. Masse und Position werden nicht übertragen. Im Standalone-Modus hinter einem ALB müssen Person 2s Health Checks und Deregistration dafür sorgen, dass ein anderer gesunder Server erreicht wird; dieser AWS-Ablauf ist lokal nicht verifiziert.

Der Web-Prozess ist bewusst ein zentraler Gateway für die gewählte Architektur. Auch dessen Verfügbarkeit und Skalierung muss Person 2 später berücksichtigen.

## Optionale AWS-Funktionen

Keine Ressourcen werden erstellt. Die Funktionen sind ohne Umgebungsvariablen deaktiviert. Keine Zugangsschlüssel im Code; das SDK benutzt seine normale Credential Chain und auf EC2 die Instanzrolle.

ENABLE_METRICS=true sendet nur aus einer Arena alle 60 Sekunden:

    Namespace: CloudArena
    MetricName: PlayersOnline
    Dimension: InstanceId
    Unit: Count
    Value: verbundene echte Spieler, ohne Bots

HIGHSCORE_TABLE aktiviert das Speichern von Name, bester Masse der Runde, Arena und Zeitpunkt beim Tod. Die vorgegebene Tabelle braucht einen String-Partition-Key `id`. Benötigte Rechte: dynamodb:PutItem und dynamodb:Scan; für Metriken cloudwatch:PutMetricData. Die Top 10 werden über alle Scan-Seiten berechnet und 15 Sekunden gecacht. Das ist für eine kleine Demo einfach, für grosse Tabellen wäre ein Ranglisten-Index nötig.

Die AWS-Payloads sind mit SDK-Testadaptern geprüft, nicht mit echten AWS-Diensten. Keine AWS-Ressourcen angelegt oder AWS-Schreibaufrufe durchgeführt.

## Prüfen

    npm run check
    npm test
    npm run test:browser

Der Browser-Test nutzt eine getrennte Headless-Chrome-Sitzung, drei temporäre Arenas und einen Web-Prozess auf zufälligen Ports. Standard ist ein lokal installiertes Google Chrome; alternativ PLAYWRIGHT_CHROMIUM auf eine passende Chromium-Binary setzen. Keine Nutzung des persönlichen Browserprofils.

Geprüft werden zwei echte Browser-Spieler, Bewegung, Teilung, Bots, getrennte Arenas, Tod/Neustart, automatischer Wechsel, Dash mit Tastatur/Touch und Touch bei 390px Breite. Power-up-Fixtures prüfen den zackigen Magnet-Bot, serverseitiges Anziehen, Countdown und Ablauf auf Desktop und Handy; Screenshots heissen `magnet-*.png`. Das zusätzliche Tutorial-Browserskript prüft alle sechs Aufgaben vollständig bei gesperrtem Netzwerk, ohne HTTP- oder WebSocket-Aufrufe während des Tutorials. Für Tod und Power-up setzt der Test ausdrücklich künstliche Kollisions-Fixtures; die angezeigten Testpunkte sind keine regulär erspielten Rekorde. Screenshots liegen in test-results/.

Weitere Tests: Spielregeln, Magnet-Reichweite und -Ablauf, Erneuern statt Stapeln, Wirkung auf Teilzellen, überlappende Magnetfelder, Spezial-Bot-Respawn, Zurücksetzen beim Tod, Gateway-Synchronisation, Namensbereinigung, ungültige Eingaben, Spawn-Schutz, massenabhängige Teilung ohne feste Zellenobergrenze, Mindestmasse und Split-Cooldown, Arena-Isolation, HTTP-Endpunkte, WebSocket-Origin-Prüfung, Metadaten-Fallback und optionale AWS-Payloads. Node-20-Kompatibilität ist separat ausgeführt worden.

## Performance und Lastmessung

    npm run benchmark
    npm run benchmark:browser

Beide Befehle verwenden künstliche Last-Fixtures, keine echten Spielerrekorde und keine AWS-Aufrufe. Der erste misst Simulation und vollständige Snapshot-/JSON-Erzeugung separat. Der zweite nutzt eine eigene Headless-Chrome-Sitzung mit 1.024 Zellen, einmal ohne und einmal mit Magnet. Timing-Werte sind Diagnosewerte, keine fragilen automatischen Testgrenzen.

Optimierungen ohne neue Zellenobergrenze:

- Ein räumlicher Index sucht für Nahrung, Magnet und gegnerische Zellen nur nahe Kandidaten. Exakte Abstände, Spieler-/Zellreihenfolge, Wachstum innerhalb desselben Ticks und alle bisherigen Spielregeln bleiben erhalten.
- Eigene Zellkollisionen verwerfen entfernte Paare früh; Radien und gemeinsame Dämpfungswerte werden wiederverwendet. Dicht überlappende eigene Zellgruppen können weiterhin aufwendig werden.
- Der Browser sortiert Zellen und gruppiert Nahrung einmal pro Zustandsupdate statt pro Frame. Die Rangliste wird nur bei Änderungen neu aufgebaut; die eigene Platzierung wird ohne vollständiges Sortieren berechnet.
- Die Minikarte wird mit 10 Hz aktualisiert. Unlesbar kleine Zellbeschriftungen entfallen; Magnetfelder verwenden eine einfache transparente Aura statt vieler neuer Radialverläufe. Reichweite und Wirkung ändern sich nicht.
- Ohne verbundene Clients baut eine Arena keine Broadcast-Snapshots; ihre Simulation läuft weiterhin.

Lokaler Vorher-/Nachher-Vergleich mit Node.js 22, gleicher Seed und gleichen Last-Fixtures; Median pro Simulationsschritt, ohne Snapshot-/Netzwerkkosten:

| Szene | Vorher | Nachher |
| --- | --- | --- |
| 8 Spieler mit je einer Startzelle | 0,32 ms | 0,23 ms |
| 8 Spieler mit je 64 Startzellen | 4,72 ms | 0,51 ms |
| 24 Spieler mit je 128 Startzellen | 96,67 ms | 3,48 ms |
| 100 normale Bots und 2 Spieler mit je 16 Startzellen | 1,21 ms | 0,51 ms |

Im lokalen Browser-Benchmark liefen beide Versionen mit etwa 60 FPS. Die gemessene Browser-Task-CPU sank von rund 16–17 % auf 8–9 %. Zusätzlich wurden 1.800 vollständige Simulationsticks gegen die vorherige Version verglichen: Die Snapshots waren exakt identisch. Die automatischen Tests vergleichen die räumliche Suche in 200 Zufallswelten mit einer unabhängigen All-Pairs-Referenz und prüfen Bucket-Grenzen, Wachstum sowie Fressprioritäten.

Diese Werte gelten nur für die lokalen Fixtures. Es werden weiterhin vollständige Zustände mit 15 Hz übertragen; langsames Netz, viele Verbindungen oder deutlich höhere Last können weiterhin ruckeln. Keine AWS-Kapazitätsgarantie und kein Test auf physischem Handy.

## Dateien

- server.js: Start, Umgebungsvariablen, Signale.
- public/simulation.mjs: gemeinsame reine Spielregeln für Multiplayer und Tutorial.
- public/spatial-grid.mjs: räumliche Vorauswahl für Nahrung, Magnet und gegnerische Zellkollisionen.
- server/engine.mjs: Export derselben Regeln für den Server.
- public/tutorial.mjs: vollständig lokale Übungswelt und Aufgabenfortschritt.
- server/app.mjs: HTTP, Socket.IO und Arena-Gateway.
- server/services.mjs: IMDSv2 und optionale AWS-Aufrufe.
- public/: HTML, CSS, Canvas-Client; direkt auslieferbar.
- config/arenas.json: Titel und serverseitige Arena-Liste.
- scripts/dev.mjs: lokaler Mehrprozess-Start.
- scripts/benchmark*.mjs: reproduzierbare Simulations- und Browser-Lastmessungen.
- tests/: automatisierte Tests.

Die erweiterte Version mit Gateway, Arena-Auswahl, Teilung, Tests und optionalen AWS-Funktionen überschreitet die in der Mail als Wunsch genannten 600 Zeilen. Die Logik ist dafür in kleine lesbare Module getrennt, nicht zur Zeilenreduktion zusammengepresst.
