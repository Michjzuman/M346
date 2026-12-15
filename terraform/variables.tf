variable "aws_region" {
  description = "AWS-Region für alle Ressourcen."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Präfix für Ressourcennamen."
  type        = string
  default     = "cloud-arena"
}

variable "vpc_cidr" {
  description = "CIDR-Block der VPC."
  type        = string
  default     = "10.20.0.0/16"
}

variable "az_count" {
  description = "Anzahl Availability Zones (mindestens 2 für den ALB)."
  type        = number
  default     = 2

  validation {
    condition     = var.az_count >= 2 && var.az_count <= 4
    error_message = "az_count muss zwischen 2 und 4 liegen."
  }
}

# --- Anwendung ---------------------------------------------------------------

variable "repo_url" {
  description = "Git-Repository mit dem Spiel (muss öffentlich klonbar sein)."
  type        = string
  default     = "https://github.com/Michjzuman/M346.git"
}

variable "repo_branch" {
  description = "Branch, Tag oder Commit-SHA, der deployt wird. Eine Commit-SHA macht Deployments reproduzierbar: neue SHA -> neues Launch Template -> neue ASG (Blue/Green)."
  type        = string
  default     = "master"
}

variable "node_version" {
  description = "Node.js-Version (offizielles Binary von nodejs.org, >= 20)."
  type        = string
  default     = "22.12.0"
}

variable "game_title" {
  description = "Anzeigename des Spiels (GAME_TITLE)."
  type        = string
  default     = "cloud-arena"
}

variable "bot_count" {
  description = "Startbots pro Arena (BOT_COUNT, 0–200)."
  type        = number
  default     = 6
}

variable "max_players" {
  description = "Maximale echte Spieler pro Arena (MAX_PLAYERS, 1–100)."
  type        = number
  default     = 40
}

variable "demo_controls" {
  description = "Bot-Buttons/-API aktivieren (DEMO_CONTROLS). Nicht authentifiziert, nur für Demos (z. B. Scaling-Vorführung) einschalten."
  type        = bool
  default     = false
}

variable "admin_key" {
  description = "Schlüssel zum Entfernen echter Spieler (ADMIN_KEY, braucht demo_controls). Leer = nur Bots können entfernt werden."
  type        = string
  default     = ""
  sensitive   = true

  validation {
    condition     = var.admin_key == "" || can(regex("^[A-Za-z0-9_-]{12,64}$", var.admin_key))
    error_message = "admin_key: 12–64 Zeichen, nur Buchstaben, Ziffern, _ und -."
  }
}

# --- Compute / Scaling -------------------------------------------------------

variable "instance_type" {
  description = "EC2-Instanztyp der Arena-Server (x86_64)."
  type        = string
  default     = "t3.micro"
}

variable "asg_min_size" {
  type    = number
  default = 1
}

variable "asg_desired_capacity" {
  description = "Startanzahl Instanzen. 1 = zweite Instanz nur, wenn die CPU über cpu_target_percent steigt."
  type        = number
  default     = 1
}

variable "asg_max_size" {
  type    = number
  default = 4
}

variable "manual_arena_max" {
  description = "Höchstzahl Arenas, die per Knopf in der Lobby gestartet werden können (braucht admin_key). Das Learner Lab erlaubt nur wenige EC2-Instanzen gleichzeitig."
  type        = number
  default     = 5

  validation {
    condition     = var.manual_arena_max >= 0 && var.manual_arena_max <= 5
    error_message = "manual_arena_max muss zwischen 0 und 5 liegen."
  }
}

variable "cpu_target_percent" {
  description = "Ziel-CPU-Auslastung (%) für Target-Tracking-Scaling."
  type        = number
  default     = 50
}

variable "lab_instance_profile_name" {
  description = "Bestehendes Instance Profile verwenden statt eine IAM-Rolle anzulegen. Standard: \"LabInstanceProfile\" (AWS Academy Learner Lab, dort ist iam:CreateRole verboten). Leer = eigene Rolle mit minimalen Rechten erstellen (normaler AWS-Account)."
  type        = string
  default     = "LabInstanceProfile"
}

variable "ssh_key_name" {
  description = "Optionales EC2-Key-Pair für SSH. Leer = kein SSH (Zugriff über SSM Session Manager)."
  type        = string
  default     = ""
}

variable "ssh_allowed_cidr" {
  description = "CIDR, von dem SSH erlaubt ist (nur wenn ssh_key_name gesetzt)."
  type        = string
  default     = "0.0.0.0/32"
}
