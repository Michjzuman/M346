output "game_url" {
  description = "URL des Spiels (ALB)."
  value       = "http://${aws_lb.main.dns_name}"
}

output "health_url" {
  value = "http://${aws_lb.main.dns_name}/health"
}

output "highscore_table" {
  value = aws_dynamodb_table.highscores.name
}

output "autoscaling_group" {
  value = aws_autoscaling_group.arena.name
}

output "dashboard_url" {
  value = "https://${var.aws_region}.console.aws.amazon.com/cloudwatch/home?region=${var.aws_region}#dashboards:name=${aws_cloudwatch_dashboard.main.dashboard_name}"
}
