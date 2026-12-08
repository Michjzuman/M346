# ---------------------------------------------------------------------------
# Benachrichtigungen und Alarme (Person 3: Monitoring)
# Alle Meldungen laufen über ein SNS-Topic und werden per E-Mail verschickt.
# Diese Alarme skalieren nichts selbst – das macht die Target-Tracking-Policy
# in compute.tf. Sie informieren nur über das, was passiert.
# ---------------------------------------------------------------------------

variable "alert_email" {
  description = "E-Mail-Adresse, an die Alarme und Scaling-Meldungen gehen. Leer = kein E-Mail-Abo (Alarme laufen trotzdem)."
  type        = string
  default     = ""
}

# SNS-Topic: der Verteiler für alle Meldungen.
resource "aws_sns_topic" "alerts" {
  name = "${var.project_name}-alerts"
}

# E-Mail-Abo auf das Topic. AWS schickt zuerst eine Bestätigungsmail,
# erst nach dem Klick auf "Confirm subscription" kommen Meldungen an.
resource "aws_sns_topic_subscription" "email" {
  count     = var.alert_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# Mail, sobald die ASG eine Arena startet oder beendet (oder ein Start fehlschlägt).
resource "aws_autoscaling_notification" "scaling" {
  group_names = [aws_autoscaling_group.arena.name]

  notifications = [
    "autoscaling:EC2_INSTANCE_LAUNCH",
    "autoscaling:EC2_INSTANCE_TERMINATE",
    "autoscaling:EC2_INSTANCE_LAUNCH_ERROR",
  ]

  topic_arn = aws_sns_topic.alerts.arn
}

# Alarm: durchschnittliche CPU aller Arenen über 70 % während 2 Minuten.
# Schickt eine Mail bei ALARM und wieder, wenn der Wert zurück auf OK fällt.
resource "aws_cloudwatch_metric_alarm" "cpu_high" {
  alarm_name          = "${var.project_name}-cpu-high"
  alarm_description   = "Die durchschnittliche CPU-Auslastung der Arenen liegt seit 2 Minuten über 70 %."
  namespace           = "AWS/EC2"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 60
  evaluation_periods  = 2
  threshold           = 70
  comparison_operator = "GreaterThanThreshold"

  dimensions = {
    AutoScalingGroupName = aws_autoscaling_group.arena.name
  }

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# Alarm: Die ASG hat die maximale Anzahl Arenen erreicht – mehr geht nicht.
resource "aws_cloudwatch_metric_alarm" "capacity_max" {
  alarm_name          = "${var.project_name}-capacity-max"
  alarm_description   = "Alle möglichen Arenen laufen (max_size erreicht). Es kann nicht weiter skaliert werden."
  namespace           = "AWS/AutoScaling"
  metric_name         = "GroupInServiceInstances"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  threshold           = var.asg_max_size
  comparison_operator = "GreaterThanOrEqualToThreshold"

  dimensions = {
    AutoScalingGroupName = aws_autoscaling_group.arena.name
  }

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

output "sns_topic_arn" {
  description = "ARN des SNS-Topics für Tests mit 'aws sns publish'."
  value       = aws_sns_topic.alerts.arn
}
