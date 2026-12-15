# cloud-arena – AWS-Infrastruktur (Terraform)

Infrastructure as Code für das Spiel in `../game`. Umgesetzt ist das Modell **Lobby + Arenas**: Ein Web-Server zeigt alle laufenden Arenas mit Spielerzahlen; man wählt eine aus und spielt dort. Die Arenas skalieren automatisch und erscheinen von selbst in der Lobby („Arena 1“, „Arena 2“ …).

## Architektur

```
Internet ──HTTP:80──▶ Application Load Balancer (2 AZs)
                              │  Health Check GET /health
                              ▼
              Web-/Lobby-Server (ASG 1/1/1, MODE=web)
              Webseite · Arena-Liste · Socket.IO-Gateway
              findet Arenas alle 10 s über EC2-Tag Role=arena
                              │  privat, Port 3000
                              ▼
              Arena-Server (ASG min 1 / start 1 / max 4, MODE=arena)
              je Instanz eine Arena · skaliert ab 50 % CPU
                     │                         │
                     ▼                         ▼
         DynamoDB "…-highscores"     CloudWatch Metrik CloudArena/PlayersOnline
         (PutItem, Scan)             + Dashboard + Alarme (SNS)
```

| Datei | Inhalt |
| --- | --- |
| `network.tf` | VPC, 2 öffentliche Subnetze, Internet Gateway, DynamoDB-Gateway-Endpoint |
| `security.tf` | Security Groups: ALB offen auf 80 → Web-Server auf 3000 → Arenas auf 3000 |
| `alb.tf` | ALB, Target Group des Web-Servers mit Health Check `/health`, Listener |
| `compute.tf` | Launch Templates (web/arena, IMDSv2 erzwungen), zwei ASGs, CPU-Target-Tracking |
| `user_data.sh.tftpl` | Bootstrap: Node.js, `git clone`, `npm ci --omit=dev`, systemd-Dienst je Rolle |
| `iam.tf` | Learner Lab: vorhandenes `LabInstanceProfile`; sonst eigene Instanzrolle mit minimalen Rechten |
| `dynamodb.tf` | Highscore-Tabelle (PK `id`, On-Demand) |
| `monitoring.tf` | CloudWatch-Dashboard und Alarm für den Web-Server |
| `alerts.tf` | SNS-Topic, E-Mail-Alarme und Scaling-Meldungen (`alert_email`, optional) |

### Designentscheide

- **Lobby + Discovery:** Der Web-Server fragt alle 10 s `ec2:DescribeInstances` nach Instanzen mit Tag `Role=arena` ab. Neue Arenas der ASG erscheinen so automatisch, beendete verschwinden. Namen sind eindeutig und bleiben stabil, solange eine Arena läuft.
- **Arenas privat:** Arenas sind nur vom Web-Server erreichbar. Der Browser spricht nur mit dem ALB; der Web-Server leitet die WebSocket-Verbindung zur gewählten Arena weiter.
- **Scaling:** Es läuft eine Arena. Steigt die durchschnittliche CPU über `cpu_target_percent` (50 %), startet eine weitere; sinkt sie ca. 15 Minuten lang darunter, wird wieder eine beendet (Target Tracking).
- **Geordnetes Herunterfahren:** Beim Scale-in schickt systemd `SIGTERM`. Die Arena informiert die Spieler, und die Webseite verschiebt sie automatisch in eine andere Arena.
- **Kein NAT Gateway:** Aus Kostengründen laufen die Instanzen in öffentlichen Subnetzen. Eingehend sind sie trotzdem nur über ALB bzw. Web-Server erreichbar.
- **Blue/Green-Deployment:** Ändert sich ein Launch Template (z. B. `repo_branch`), erstellt Terraform eine neue ASG, wartet auf ihre Instanzen und entfernt danach die alte.
- **Single Point of Failure:** Es gibt genau einen Web-Server. Fällt er aus, ersetzt ihn die ASG (einige Minuten). Mehrere Web-Server wären möglich, würden Arenas aber unterschiedlich nummerieren.
- **Keine Zugangsschlüssel:** Das AWS SDK nutzt die Instanzrolle über IMDSv2.

## Endpunkte prüfen

Alle Aufrufe gehen über den ALB an den Web-Server (Adresse: `terraform output -raw game_url`):

```bash
URL=$(terraform output -raw game_url)
curl $URL/health            # {"status":"ok"}  – Web-Server lebt
curl $URL/api/arenas        # alle Arenas: Name, online, Spieler, Bots, Instanz-ID
curl $URL/api/highscores    # Top 10 aus DynamoDB
curl $URL/api/config        # Titel, Modus, Demo-Schalter
```

Die Arena-Server selbst sind bewusst nicht öffentlich erreichbar; ihren Zustand zeigt `/api/arenas`. Im Browser funktionieren dieselben Adressen, z. B. `http://<alb>/api/arenas`.

## Voraussetzungen

- Terraform ≥ 1.6 (oder OpenTofu)
- AWS-Zugangsdaten in der Shell (`aws configure` oder die Credentials aus dem Learner Lab unter „AWS Details“ in `~/.aws/credentials`)
- Das GitHub-Repository muss öffentlich sein, da die Instanzen es beim Start klonen.

## Deployment

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars   # anpassen
terraform init
terraform plan
terraform apply
```

Danach `game_url` aus der Ausgabe öffnen. Bis die Instanzen gesund sind, dauert es etwa 2–4 Minuten (Node-Installation und `npm ci`).

**Wichtig: Zugriff nur über `http://`, nicht `https://`.** Der ALB hat nur einen Listener auf Port 80; Port 443 ist nicht offen und eine HTTPS-Anfrage läuft ins Timeout (siehe «Bekannte Einschränkungen»). Die laufende Umgebung ist z. B. unter `http://cloud-arena-alb-1671617989.us-east-1.elb.amazonaws.com` erreichbar, Health Check unter `/health`.

**AWS Academy Learner Lab (Standard):** Dort ist `iam:CreateRole` verboten. Deshalb nutzen die Instanzen standardmässig das vorhandene `LabInstanceProfile` (Rolle `LabRole`). In einem normalen AWS-Account `lab_instance_profile_name = ""` setzen; dann erstellt Terraform eine eigene Rolle mit minimalen Rechten (`iam.tf`).

Abbauen (wichtig, damit keine Kosten entstehen):

```bash
terraform destroy
```

## Neue Spielversion deployen

Die Instanzen klonen den Code nur beim Start. Bleibt `repo_branch = "master"`, ändert sich das Launch Template nicht, und `terraform apply` tut nichts. Deshalb die gewünschte Version als Commit-SHA angeben:

```bash
git push                                  # neue Version muss auf GitHub sein
git rev-parse HEAD                        # SHA kopieren
# in terraform.tfvars: repo_branch = "<sha>"
terraform apply
```

Terraform erstellt eine neue Launch-Template-Version und dazu eine **neue ASG** (`cloud-arena-asg-v<version>-<suffix>`, Blue/Green). Terraform wartet, bis deren Instanzen im ALB gesund sind (ca. 5–8 Minuten), und löscht erst dann die alte ASG. So bleibt das Spiel während des Deployments erreichbar. Laufende Runden auf den alten Instanzen enden; die Spieler werden in eine andere Arena verschoben.

Warum nicht Instance Refresh? `autoscaling:StartInstanceRefresh` ist im AWS Academy Learner Lab per Service Control Policy verboten.

## Neustart (frische Arenas)

```bash
terraform apply -replace=aws_autoscaling_group.arena   # Arenas neu starten
terraform apply -replace=aws_autoscaling_group.web     # Web-/Lobby-Server neu starten
```

Erstellt eine neue ASG mit frischen Instanzen (Blue/Green, ohne Ausfall) und löscht danach die alte. Laufende Runden enden. Möglich, weil die ASG mit `name_prefix` benannt ist und so neben der alten existieren kann.

## Manuelle Arenas

In der Lobby startet **+ Neue Arena** eine zusätzliche Arena, höchstens `manual_arena_max` (5). **Leere entfernen** beendet eine manuelle Arena ohne Spieler. Beides braucht den `admin_key` aus `terraform.tfvars`, weil jede Arena eine eigene EC2-Instanz ist und Geld kostet. Das CPU-Scaling lässt manuelle Arenas in Ruhe; ein Deploy, der die Arenas ersetzt, beendet sie.

## Alarme per E-Mail

1. In `terraform.tfvars` die Zeile `alert_email = "name@example.com"` ergänzen und `terraform apply` ausführen.
2. In der Mail „Subscription Confirmation“ auf **Confirm subscription** klicken, sonst kommen keine Alarme an.

Gemeldet werden: Arena gestartet/beendet/Start fehlgeschlagen, CPU über 70 % (`cpu-high`), maximale Anzahl Arenas erreicht (`capacity-max`) und Web-Server ungesund (`unhealthy-hosts`). Testen ohne echte Last (AWS CLI, z. B. in der CloudShell):

```bash
aws cloudwatch set-alarm-state --alarm-name cloud-arena-cpu-high --state-value ALARM --state-reason "Test"
```

## Scaling vorführen

1. `demo_controls = true` setzen und `terraform apply` ausführen. Die ASG tauscht die Instanzen dann aus.
2. Im Spiel per Button Bots hinzufügen, oder direkt: `curl -X POST "http://<alb>/api/arenas/<instanz-id>/bots?count=100"` (Instanz-ID aus `/api/arenas`)
3. Im CloudWatch-Dashboard (`dashboard_url`) CPU und Instanzanzahl beobachten. Ab der Ziel-CPU (`cpu_target_percent`, Standard 50 %) startet die ASG weitere Instanzen.

Ob ein `t3.micro` mit Bots den Schwellwert erreicht, muss gemessen werden. Notfalls `cpu_target_percent` senken.

Die Bot-API ist nicht authentifiziert. Nach der Demo `demo_controls` wieder auf `false` setzen.

## Fehlersuche

- Bootstrap-Log auf der Instanz: `/var/log/cloud-arena-setup.log`
- Dienst: `systemctl status cloud-arena` / `journalctl -u cloud-arena`
- Zugriff ohne SSH über **SSM Session Manager**, mit eigener Rolle oder LabInstanceProfile.
- Target Group zeigt „unhealthy“: Ist das Repo öffentlich? Ist `repo_branch` korrekt?
- Lobby zeigt keine Arenas: Haben die Arena-Instanzen den Tag `Role=arena`? Darf die Instanzrolle `ec2:DescribeInstances`? Log: `journalctl -u cloud-arena` auf dem Web-Server.

## Bekannte Einschränkungen

- Nur HTTP. Für HTTPS braucht es eine Domain und ein ACM-Zertifikat (Listener 443).
- Der Terraform-State liegt lokal, pro Person und Lab. Für die Präsentation alles in **einem** Lab und von **einem** Laptop aus aufbauen. Für Teamarbeit ein S3-Backend ergänzen.
