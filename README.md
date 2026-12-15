# M346 – cloud-arena

Umsetzungsarbeit M346: Multiplayer-Zellenspiel (**game/**) inklusive AWS-Infrastruktur als Code (**terraform/**).

## Struktur

- `game/` – Spiel (Node.js 20+, Express, Socket.IO, Canvas). Details: [`game/README.md`](game/README.md)
- `terraform/` – AWS-Infrastruktur (ALB, Auto Scaling Group, DynamoDB, CloudWatch). Details: [`terraform/README.md`](terraform/README.md)
- `346-2-Beurteilung.pdf` – Bewertungsraster LB3

## Laufende Umgebung

Die Umgebung ist **nur über HTTP** erreichbar (Listener auf Port 80, kein HTTPS/443):

- Spiel: <http://cloud-arena-alb-1671617989.us-east-1.elb.amazonaws.com>
- Health Check: <http://cloud-arena-alb-1671617989.us-east-1.elb.amazonaws.com/health>

`https://` derselben Adresse läuft ins Timeout, weil kein Listener auf Port 443 existiert. Für HTTPS bräuchte es eine eigene Domain, ein ACM-Zertifikat und einen 443-Listener.

## Lokal starten

```bash
cd game
npm install
npm start          # http://localhost:3000
```

## Deployment

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars   # anpassen
terraform init
terraform apply
```

Zum Abbauen (Kosten vermeiden): `terraform destroy` im Ordner `terraform/`.
