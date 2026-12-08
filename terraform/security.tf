resource "aws_security_group" "alb" {
  name        = "${var.project_name}-alb-sg"
  description = "HTTP vom Internet zum ALB"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project_name}-alb-sg" }
}

resource "aws_security_group" "web" {
  name        = "${var.project_name}-web-sg"
  description = "Web-/Lobby-Server: nur vom ALB erreichbar"
  vpc_id      = aws_vpc.main.id

  ingress {
    description     = "Webseite + WebSocket vom ALB"
    from_port       = 3000
    to_port         = 3000
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  dynamic "ingress" {
    for_each = var.ssh_key_name == "" ? [] : [1]
    content {
      description = "SSH (optional)"
      from_port   = 22
      to_port     = 22
      protocol    = "tcp"
      cidr_blocks = [var.ssh_allowed_cidr]
    }
  }

  egress {
    description = "Ausgehend: Pakete, git, AWS-APIs, Arenas"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project_name}-web-sg" }
}

resource "aws_security_group" "arena" {
  name        = "${var.project_name}-arena-sg"
  description = "Arena-Instanzen: nur vom ALB erreichbar" # Text unverändert (Änderung ersetzt die SG); Regel unten: nur vom Web-Server
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "Spiel (HTTP + WebSocket) nur vom Web-Server"
    from_port   = 3000
    to_port     = 3000
    protocol    = "tcp"
    # Übergang: ALB bleibt erlaubt, bis der Web-Server übernommen hat (danach entfernen).
    security_groups = [aws_security_group.web.id, aws_security_group.alb.id]
  }

  dynamic "ingress" {
    for_each = var.ssh_key_name == "" ? [] : [1]
    content {
      description = "SSH (optional)"
      from_port   = 22
      to_port     = 22
      protocol    = "tcp"
      cidr_blocks = [var.ssh_allowed_cidr]
    }
  }

  egress {
    description = "Ausgehend: Pakete, git, AWS-APIs"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project_name}-arena-sg" }
}
