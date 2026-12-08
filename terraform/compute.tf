data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_launch_template" "arena" {
  name_prefix   = "${var.project_name}-arena-"
  image_id      = data.aws_ssm_parameter.al2023.value
  instance_type = var.instance_type
  key_name      = var.ssh_key_name == "" ? null : var.ssh_key_name

  vpc_security_group_ids = [aws_security_group.arena.id]

  iam_instance_profile {
    name = local.instance_profile_name
  }

  # Das Spiel liest Instance-ID und AZ ausschliesslich über IMDSv2.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  monitoring {
    enabled = true
  }

  user_data = base64encode(templatefile("${path.module}/user_data.sh.tftpl", {
    repo_url        = var.repo_url
    repo_branch     = var.repo_branch
    node_version    = var.node_version
    aws_region      = var.aws_region
    game_title      = var.game_title
    bot_count       = var.bot_count
    max_players     = var.max_players
    demo_controls   = var.demo_controls
    highscore_table = aws_dynamodb_table.highscores.name
  }))

  tag_specifications {
    resource_type = "instance"
    tags          = { Name = "${var.project_name}-arena" }
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_autoscaling_group" "arena" {
  name                      = "${var.project_name}-asg"
  vpc_zone_identifier       = aws_subnet.public[*].id
  min_size                  = var.asg_min_size
  desired_capacity          = var.asg_desired_capacity
  max_size                  = var.asg_max_size
  target_group_arns         = [aws_lb_target_group.arena.arn]
  health_check_type         = "ELB"
  health_check_grace_period = 300
  default_instance_warmup   = 120

  launch_template {
    id      = aws_launch_template.arena.id
    version = aws_launch_template.arena.latest_version
  }

  # Neue Launch-Template-Version (z. B. anderer Branch) -> rollierender Austausch.
  instance_refresh {
    strategy = "Rolling"
    preferences {
      min_healthy_percentage = 50
    }
  }

  enabled_metrics = ["GroupInServiceInstances", "GroupDesiredCapacity"]

  tag {
    key                 = "Name"
    value               = "${var.project_name}-arena"
    propagate_at_launch = true
  }
}

resource "aws_autoscaling_policy" "cpu" {
  name                   = "${var.project_name}-cpu-target"
  autoscaling_group_name = aws_autoscaling_group.arena.name
  policy_type            = "TargetTrackingScaling"

  target_tracking_configuration {
    predefined_metric_specification {
      predefined_metric_type = "ASGAverageCPUUtilization"
    }
    target_value = var.cpu_target_percent
  }
}
