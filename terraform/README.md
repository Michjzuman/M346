# cloud-arena – AWS-Infrastruktur (Terraform)

Infrastructure as Code für das Spiel in `../game`. Umgesetzt ist das im Spiel-README vereinbarte Modell **„jede ALB-Zielinstanz ist eine Arena“** (`npm start`, Port 3000, `GET /health`). Am Spielcode muss nichts geändert werden.

## Architektur

```
Internet ──HTTP:80──▶ Application Load Balancer (2 AZs, Sticky Sessions)
                              │  Health Check GET /health
                              ▼
                 Auto Scaling Group (min 1 / desired 2 / max 4)
                 EC2 Amazon Linux 2023 · Node.js · systemd
                 jede Instanz = eine eigenständige Arena (Port 3000)
                     │                         │
                     ▼                         ▼
         DynamoDB "…-highscores"     CloudWatch Metrik CloudArena/PlayersOnline
         (PutItem, Scan)             + Dashboard + Alarm
```

| Datei | Inhalt |
| --- | --- |
| `network.tf` | VPC, 2 öffentliche Subnetze, Internet Gateway, DynamoDB-Gateway-Endpoint |
| `security.tf` | Security Groups: ALB offen auf 80, Instanzen nur vom ALB auf 3000 |
| `alb.tf` | ALB, Target Group mit Health Check `/health` und Sticky Sessions, Listener |
| `compute.tf` | Launch Template (IMDSv2 erzwungen), Auto Scaling Group, CPU-Target-Tracking |
| `user_data.sh.tftpl` | Bootstrap: Node.js, `git clone`, `npm ci --omit=dev`, systemd-Dienst |
| `iam.tf` | Instanzrolle mit minimalen Rechten (oder Learner-Lab-Profil) |
| `dynamodb.tf` | Highscore-Tabelle (PK `id`, On-Demand) |
| `monitoring.tf` | CloudWatch-Dashboard und Alarm für ungesunde Ziele |

### Designentscheide

- **Sticky Sessions:** Jede Arena hält ihren Zustand im RAM. Das ALB-Cookie sorgt dafür, dass Webseite, `/api/*` und WebSocket eines Browsers dieselbe Instanz erreichen.
- **Geordnetes Herunterfahren:** Beim Scale-in schickt systemd `SIGTERM`. Das Spiel meldet dann `503 draining`, informiert die Spieler und schliesst nach 1,2 s. Die Deregistration Delay ist mit 15 s entsprechend kurz.
- **Kein NAT Gateway:** Aus Kostengründen laufen die Instanzen in öffentlichen Subnetzen. Eingehend sind sie trotzdem nur über den ALB erreichbar.
- **Instance Refresh:** Ändert sich das Launch Template (z. B. `repo_branch`), tauscht die ASG die Instanzen rollierend aus.
- **Keine Zugangsschlüssel:** Das AWS SDK nutzt die Instanzrolle über IMDSv2.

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

**AWS Academy Learner Lab:** Dort dürfen keine IAM-Rollen erstellt werden. In `terraform.tfvars` deshalb `lab_instance_profile_name = "LabInstanceProfile"` setzen.

Abbauen (wichtig, damit keine Kosten entstehen):

```bash
terraform destroy
```

## Scaling vorführen

1. `demo_controls = true` setzen und `terraform apply` ausführen. Die ASG tauscht die Instanzen dann aus.
2. Im Spiel per Button Bots hinzufügen, oder direkt: `curl -X POST "http://<alb>/api/bots?count=100"`
3. Im CloudWatch-Dashboard (`dashboard_url`) CPU und Instanzanzahl beobachten. Ab der Ziel-CPU (`cpu_target_percent`, Standard 50 %) startet die ASG weitere Instanzen.

Ob ein `t3.micro` mit Bots den Schwellwert erreicht, muss gemessen werden. Notfalls `cpu_target_percent` senken.

Die Bot-API ist nicht authentifiziert. Nach der Demo `demo_controls` wieder auf `false` setzen.

## Fehlersuche

- Bootstrap-Log auf der Instanz: `/var/log/cloud-arena-setup.log`
- Dienst: `systemctl status cloud-arena` / `journalctl -u cloud-arena`
- Zugriff ohne SSH über **SSM Session Manager**, mit eigener Rolle oder LabInstanceProfile.
- Target Group zeigt „unhealthy“: Ist das Repo öffentlich? Ist `repo_branch` korrekt?

## Bekannte Einschränkungen

- Nur HTTP. Für HTTPS braucht es eine Domain und ein ACM-Zertifikat (Listener 443).
- Der Terraform-State liegt lokal. Für Teamarbeit ein S3-Backend ergänzen.
- Die separate Web-/Gateway-Rolle (`start:web` + `start:arena`) ist nicht umgesetzt. Dafür bräuchte es Service Discovery für neue ASG-Instanzen (siehe Spiel-README).
