data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

# Zwei Rollen aus demselben Spielcode:
# - web:   Webseite + Lobby + Socket.IO-Gateway hinter dem ALB. Findet die Arenas über ihren EC2-Tag.
# - arena: reine Spielsimulation, nur vom Web-Server erreichbar, skaliert per ASG.
locals {
  arena_tag  = { key = "Role", value = "arena" }
  manual_tag = { key = "ArenaPool", value = "manual" }

  user_data_common = {
    repo_url        = var.repo_url
    repo_branch     = var.repo_branch
    node_version    = var.node_version
    aws_region      = var.aws_region
    game_title      = var.game_title
    bot_count       = var.bot_count
    max_players     = var.max_players
    demo_controls   = var.demo_controls
    admin_key       = var.admin_key
    highscore_table = aws_dynamodb_table.highscores.name
  }

  roles = {
    web = {
      security_group = aws_security_group.web.id
      user_data = templatefile("${path.module}/user_data.sh.tftpl", merge(local.user_data_common, {
        mode      = "web"
        extra_env = "ARENA_DISCOVERY=ec2\nARENA_DISCOVERY_TAG=${local.arena_tag.key}=${local.arena_tag.value}\nARENA_PORT=3000\nMANUAL_ARENA_TAG=${local.manual_tag.key}=${local.manual_tag.value}"
      }))
    }
    arena = {
      security_group = aws_security_group.arena.id
      user_data = templatefile("${path.module}/user_data.sh.tftpl", merge(local.user_data_common, {
        mode      = "arena"
        extra_env = "ENABLE_METRICS=true"
      }))
    }
  }
}

moved {
  from = aws_launch_template.arena
  to   = aws_launch_template.role["arena"]
}

resource "aws_launch_template" "role" {
  for_each = local.roles

  name_prefix   = "${var.project_name}-${each.key}-"
  image_id      = data.aws_ssm_parameter.al2023.value
  instance_type = var.instance_type
  key_name      = var.ssh_key_name == "" ? null : var.ssh_key_name

  vpc_security_group_ids = [each.value.security_group]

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

  user_data = base64encode(each.value.user_data)

  lifecycle {
    create_before_destroy = true
  }
}

# Blue/Green-Deployment: Jede Launch-Template-Version bekommt eine neue ASG (Name enthält die Version).
# create_before_destroy: Terraform startet die neue ASG, wartet auf ihre Instanzen und löscht
# erst dann die alte. (Instance Refresh ist im AWS Academy Learner Lab per SCP verboten.)

# Web-/Lobby-Server: genau eine Instanz hinter dem ALB. Fällt sie aus, ersetzt die ASG sie.
resource "aws_autoscaling_group" "web" {
  name_prefix               = "${var.project_name}-web-v${aws_launch_template.role["web"].latest_version}-"
  vpc_zone_identifier       = aws_subnet.public[*].id
  min_size                  = 1
  desired_capacity          = 1
  max_size                  = 1
  target_group_arns         = [aws_lb_target_group.web.arn]
  health_check_type         = "ELB"
  health_check_grace_period = 300

  launch_template {
    id      = aws_launch_template.role["web"].id
    version = aws_launch_template.role["web"].latest_version
  }

  wait_for_elb_capacity     = 1
  wait_for_capacity_timeout = "15m"

  # Der ALB prüft eine Target Group erst, wenn ein Listener sie benutzt. Ohne diese Reihenfolge
  # würde wait_for_elb_capacity ewig auf gesunde Instanzen warten.
  depends_on = [aws_lb_listener.http]

  tag {
    key                 = "Name"
    value               = "${var.project_name}-web"
    propagate_at_launch = true
  }
  tag {
    key                 = "Role"
    value               = "web"
    propagate_at_launch = true
  }

  lifecycle {
    create_before_destroy = true
  }
}

# Arena-Server: skalieren nach CPU. Nicht am ALB; der Web-Server findet sie über den Tag Role=arena.
resource "aws_autoscaling_group" "arena" {
  name_prefix               = "${var.project_name}-asg-v${aws_launch_template.role["arena"].latest_version}-"
  vpc_zone_identifier       = aws_subnet.public[*].id
  min_size                  = var.asg_min_size
  desired_capacity          = var.asg_desired_capacity
  max_size                  = var.asg_max_size
  health_check_type         = "EC2"
  health_check_grace_period = 300
  default_instance_warmup   = 120

  launch_template {
    id      = aws_launch_template.role["arena"].id
    version = aws_launch_template.role["arena"].latest_version
  }

  wait_for_capacity_timeout = "15m"

  enabled_metrics = ["GroupInServiceInstances", "GroupDesiredCapacity"]

  tag {
    key                 = "Name"
    value               = "${var.project_name}-arena"
    propagate_at_launch = true
  }
  tag {
    key                 = local.arena_tag.key
    value               = local.arena_tag.value
    propagate_at_launch = true
  }

  lifecycle {
    create_before_destroy = true
    # Die Anzahl Arenas bestimmt das Scaling; ein apply soll sie nicht zurücksetzen.
    # asg_desired_capacity gilt darum nur als Startwert einer neuen ASG.
    ignore_changes = [desired_capacity]
  }
}

# Manuelle Arenas: Der Knopf in der Lobby erhöht die Anzahl, max_size ist das Limit.
# Ohne Scaling-Policy, damit das CPU-Scaling sie nicht beendet. Nach einem Deploy wieder 0.
resource "aws_autoscaling_group" "manual" {
  name_prefix               = "${var.project_name}-manual-v${aws_launch_template.role["arena"].latest_version}-"
  vpc_zone_identifier       = aws_subnet.public[*].id
  min_size                  = 0
  desired_capacity          = 0
  max_size                  = var.manual_arena_max
  health_check_type         = "EC2"
  health_check_grace_period = 300

  launch_template {
    id      = aws_launch_template.role["arena"].id
    version = aws_launch_template.role["arena"].latest_version
  }

  tag {
    key                 = "Name"
    value               = "${var.project_name}-arena-manual"
    propagate_at_launch = true
  }
  tag {
    key                 = local.arena_tag.key
    value               = local.arena_tag.value
    propagate_at_launch = true
  }
  tag {
    key                 = local.manual_tag.key
    value               = local.manual_tag.value
    propagate_at_launch = true
  }

  lifecycle {
    create_before_destroy = true
    ignore_changes        = [desired_capacity]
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
