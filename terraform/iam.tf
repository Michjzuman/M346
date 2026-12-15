# Instanzrolle mit minimalen Rechten (Least Privilege), so wie im Spiel-README beschrieben:
# dynamodb:PutItem + dynamodb:Scan auf die Highscore-Tabelle, cloudwatch:PutMetricData,
# ec2:DescribeInstances für die Arena-Discovery des Web-Servers.
# Im AWS Academy Learner Lab dürfen keine Rollen erstellt werden -> lab_instance_profile_name setzen.

locals {
  create_iam            = var.lab_instance_profile_name == ""
  instance_profile_name = local.create_iam ? aws_iam_instance_profile.arena[0].name : var.lab_instance_profile_name
}

data "aws_iam_policy_document" "assume_ec2" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "arena" {
  count              = local.create_iam ? 1 : 0
  name               = "${var.project_name}-arena-role"
  assume_role_policy = data.aws_iam_policy_document.assume_ec2.json
}

data "aws_iam_policy_document" "arena" {
  statement {
    sid       = "Highscores"
    actions   = ["dynamodb:PutItem", "dynamodb:Scan"]
    resources = [aws_dynamodb_table.highscores.arn]
  }

  statement {
    sid       = "ArenaDiscovery"
    actions   = ["ec2:DescribeInstances"]
    resources = ["*"]
  }

  # Manuelle Arenas: Lobby startet und beendet Instanzen nur in der Gruppe mit diesem Tag.
  statement {
    sid       = "ManualArenasRead"
    actions   = ["autoscaling:DescribeAutoScalingGroups"]
    resources = ["*"]
  }

  statement {
    sid       = "ManualArenasChange"
    actions   = ["autoscaling:SetDesiredCapacity", "autoscaling:TerminateInstanceInAutoScalingGroup"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "autoscaling:ResourceTag/${local.manual_tag.key}"
      values   = [local.manual_tag.value]
    }
  }

  statement {
    sid       = "PlayersMetric"
    actions   = ["cloudwatch:PutMetricData"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "cloudwatch:namespace"
      values   = ["CloudArena"]
    }
  }
}

resource "aws_iam_role_policy" "arena" {
  count  = local.create_iam ? 1 : 0
  name   = "${var.project_name}-arena-policy"
  role   = aws_iam_role.arena[0].id
  policy = data.aws_iam_policy_document.arena.json
}

# Session Manager statt SSH für Fehlersuche auf den Instanzen.
resource "aws_iam_role_policy_attachment" "ssm" {
  count      = local.create_iam ? 1 : 0
  role       = aws_iam_role.arena[0].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "arena" {
  count = local.create_iam ? 1 : 0
  name  = "${var.project_name}-arena-profile"
  role  = aws_iam_role.arena[0].name
}
