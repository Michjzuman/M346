resource "aws_lb" "main" {
  name               = "${var.project_name}-alb"
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = aws_subnet.public[*].id

  # Socket.IO sendet alle 25 s einen Ping; 120 s lassen genug Reserve für WebSockets.
  idle_timeout = 120

  tags = { Name = "${var.project_name}-alb" }
}

resource "aws_lb_target_group" "arena" {
  name     = "${var.project_name}-tg"
  port     = 3000
  protocol = "HTTP"
  vpc_id   = aws_vpc.main.id

  # Das Spiel antwortet beim Herunterfahren mit 503 ("draining") und schliesst nach 1,2 s.
  deregistration_delay = 15

  health_check {
    path                = "/health"
    matcher             = "200"
    interval            = 10
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 2
  }

  # Jede Instanz ist eine eigene Arena (Zustand im RAM). Sticky Sessions sorgen dafür,
  # dass Webseite, /api/* und WebSocket eines Browsers auf derselben Arena landen.
  stickiness {
    type            = "lb_cookie"
    cookie_duration = 3600
    enabled         = true
  }

  tags = { Name = "${var.project_name}-tg" }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.arena.arn
  }
}
