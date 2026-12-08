# Highscore-Tabelle: Schema wie in game/server/services.mjs erwartet (PK "id", String).
resource "aws_dynamodb_table" "highscores" {
  name         = "${var.project_name}-highscores"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  attribute {
    name = "id"
    type = "S"
  }

  point_in_time_recovery {
    enabled = false
  }

  tags = { Name = "${var.project_name}-highscores" }
}
