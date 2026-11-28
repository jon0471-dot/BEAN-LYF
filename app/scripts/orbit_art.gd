extends Control
## Decorative geometry, not a simulation or creature representation.
func _ready() -> void:
	resized.connect(queue_redraw)

func _draw() -> void:
	var c := size / 2.0
	var r := minf(size.x, size.y) * 0.28
	var faint := Color("284254")
	var cyan := Color("39e6d0")
	var violet := Color("9278ff")
	draw_arc(c, r * 1.45, 0, TAU, 96, faint, 1.0, true)
	draw_arc(c, r, 0, TAU, 96, Color("345262"), 1.0, true)
	draw_arc(c, r * 1.2, -0.8, 1.4, 60, cyan, 2.0, true)
	draw_arc(c, r * 1.2, 2.3, 4.0, 50, violet, 2.0, true)
	draw_line(c + Vector2(-r * 1.65, 0), c + Vector2(r * 1.65, 0), faint, 1.0, true)
	draw_line(c + Vector2(0, -r * 1.65), c + Vector2(0, r * 1.65), faint, 1.0, true)
	draw_circle(c, r * 0.24, cyan)
	draw_circle(c, r * 0.15, Color("080d16"))
	draw_circle(c + Vector2(r * 1.2, 0), 4.0, cyan)
	draw_circle(c + Vector2(-r * 0.63, -r * 1.02), 3.0, violet)
