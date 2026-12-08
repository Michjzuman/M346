# M346 – cloud-arena

Browserbasiertes Multiplayer-Zellenspiel für das Modul M346. Spieler sammeln Nahrung, wachsen und treten in getrennten Arenen gegeneinander an. Das Projekt verwendet **Node.js, Express, Socket.IO und HTML Canvas** – ohne Frontend-Framework oder Build-Schritt.

Dieses Repository enthält die Spielanwendung mit optionaler AWS-Anbindung, aber keine Infrastrukturdefinitionen. Die ausführliche technische Dokumentation befindet sich in [`game/README.md`](game/README.md).

## Voraussetzungen

- Node.js **20 oder neuer** mit npm
- Aktueller Browser
- Für den lokalen Betrieb ist kein AWS-Konto erforderlich.

## Schnellstart

Im Hauptverzeichnis des Repositorys ausführen:

```bash
cd game
npm ci
npm start
```

- Spiel: [http://localhost:3000](http://localhost:3000)
- Health Check: [http://localhost:3000/health](http://localhost:3000/health)
- Beenden: `Ctrl+C`

Standardmässig startet eine eigenständige Arena inklusive Webseite und sechs Bots.

### Mehrere Arenen lokal starten

Statt `npm start` im Verzeichnis `game/` ausführen:

```bash
npm run dev
```

Dadurch starten drei getrennte Arena-Prozesse auf `127.0.0.1:3001–3003` und ein Web-Gateway auf Port `3000`. Der Browser greift nur auf das Gateway zu. CloudWatch und DynamoDB sind in diesem Entwicklungsmodus ausdrücklich deaktiviert.

## Funktionen und Steuerung

- Arena-Auswahl, Multiplayer, Bots und Rangliste
- Bewegung per Maus, Touch oder Pfeiltasten
- **Leertaste:** Zelle teilen
- **W:** Masse abgeben
- **Shift:** Dash ausführen; kostet Masse und hat eine Abklingzeit
- Touch-Buttons für Teilen, Masse abgeben und Dash
- **Escape:** Spielmenü öffnen; im Multiplayer pausiert das Spiel dadurch nicht
- Lokales Tutorial mit sechs interaktiven Aufgaben, ohne Verbindung zur Arena

Masse, Positionen und Kollisionen werden im Multiplayer serverseitig berechnet. Laufende Runden liegen im Arbeitsspeicher der jeweiligen Arena und gehen beim Prozessende verloren.

## Projektstruktur

```text
.
├── README.md
├── 346-2-Beurteilung.pdf      # Beurteilungsunterlagen
└── game/
    ├── README.md             # Ausführliche Anwendungsdokumentation
    ├── package.json          # Abhängigkeiten und npm-Scripts
    ├── server.js             # Einstiegspunkt und Prozesssteuerung
    ├── config/arenas.json    # Serverseitige Arena-Konfiguration
    ├── server/               # HTTP, WebSockets, Spielregeln und AWS-Dienste
    ├── public/               # Browser-Client und gemeinsame Simulation
    ├── scripts/              # Entwicklungsstart und Code-Prüfung
    └── tests/                # Automatisierte Tests
```

## Konfiguration und Betrieb

Die Anwendung unterstützt drei Rollen:

| Befehl im Verzeichnis `game/` | Rolle |
| --- | --- |
| `npm start` | Eigenständige Arena mit Webseite |
| `npm run start:arena` | Spielsimulation und APIs ohne Webseite |
| `npm run start:web` | Webseite, Arena-Liste und WebSocket-Gateway |

Wichtige Umgebungsvariablen:

| Variable | Standard | Zweck |
| --- | --- | --- |
| `PORT` | `3000` | HTTP- und WebSocket-Port |
| `HOST` | `0.0.0.0` | Bind-Adresse; `127.0.0.1` beschränkt den Zugriff auf den eigenen Rechner |
| `ARENA_ID` | `local` | Kennung der Arena |
| `BOT_COUNT` | `6` | Anzahl der Startbots |
| `MAX_PLAYERS` | `40` | Spielerlimit pro Arena, keine Kapazitätsgarantie |
| `NODE_ENV` | nicht gesetzt | `production` deaktiviert Demo-Steuerung standardmässig |
| `ENABLE_METRICS` | `false` | Optionale CloudWatch-Spielermetrik |
| `HIGHSCORE_TABLE` | leer | Optionale DynamoDB-Tabelle für Highscores |
| `AWS_REGION` | `us-east-1` | Region für AWS-Aufrufe |

Die vollständige Variablen- und API-Referenz steht in [`game/README.md`](game/README.md).

### Hinweise für AWS

- AWS-Ressourcen müssen separat bereitgestellt werden; die Anwendung erstellt keine Infrastruktur.
- CloudWatch und DynamoDB sind standardmässig deaktiviert. Auf EC2 können Berechtigungen über eine Instanzrolle vergeben werden; Zugangsschlüssel gehören nicht ins Repository.
- Für DynamoDB wird eine Tabelle mit einem String-Partition-Key `id` benötigt.
- Beim Einsatz eines Load Balancers müssen WebSockets und Health Checks auf `/health` unterstützt werden.
- Die Arena-Liste wird über `game/config/arenas.json` oder `ARENAS_JSON` konfiguriert. Neue Instanzen werden nicht automatisch entdeckt.
- Demo-Bot-Endpunkte sind nicht authentifiziert. Für öffentlich erreichbare Deployments `NODE_ENV=production` setzen und `DEMO_CONTROLS` nicht aktivieren.

## Prüfungen

Im Verzeichnis `game/`:

```bash
npm run check
npm test
npm run test:browser
```

Die Tests decken unter anderem Spielregeln, Server-Endpunkte, Arena-Isolation, Multiplayer und das lokale Tutorial ab. Die Browser-Tests benötigen lokal installiertes Google Chrome oder eine über `PLAYWRIGHT_CHROMIUM` angegebene passende Chromium-Binary. Screenshots werden unter `game/test-results/` abgelegt.
