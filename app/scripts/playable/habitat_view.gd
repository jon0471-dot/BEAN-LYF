extends Control
## Lightweight 2D projection of authoritative Life Core position and world data.
signal ground_tapped(position: Vector2)

const DEEP := Color("102b34")
const GRASS := Color("173f43")
const LEAF := Color("62bc85")
const CREAM := Color("fff4dc")
var world: Dictionary = {}
var profile: Dictionary = {}
var creature: Dictionary = {}
var phase := 0.0
var response := ""
var response_time := 0.0

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP
	clip_contents = true

func _process(delta: float) -> void:
	phase += delta
	response_time = maxf(0.0, response_time - delta)
	queue_redraw()

func show_response(value: String) -> void:
	response = value
	response_time = 2.2

func _to_screen(position: Vector2) -> Vector2:
	return Vector2(28.0 + position.x / 800.0 * maxf(1.0, size.x - 56.0),
		36.0 + position.y / 600.0 * maxf(1.0, size.y - 72.0))

func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT and event.pressed and not profile.is_empty():
		var x := clampf((event.position.x - 28.0) / maxf(1.0, size.x - 56.0) * 800.0, 32.0, 768.0)
		var y := clampf((event.position.y - 36.0) / maxf(1.0, size.y - 72.0) * 600.0, 32.0, 568.0)
		ground_tapped.emit(Vector2(x, y))

func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), DEEP)
	# Soft daylight and ground bands: all shapes are vector-drawn, no GPU-heavy assets.
	draw_rect(Rect2(Vector2(0, 0), Vector2(size.x, size.y * 0.57)), Color("244957"))
	draw_circle(Vector2(size.x * 0.83, size.y * 0.18), 38.0, Color("e4d89d"))
	for index in range(13):
		var x := float(index) * size.x / 12.0
		var height := 22.0 + sin(float(index) * 1.7) * 12.0
		draw_circle(Vector2(x, size.y * 0.62), 55.0 + height, GRASS)
	draw_rect(Rect2(Vector2(0, size.y * 0.63), Vector2(size.x, size.y * 0.37)), GRASS)
	for i in range(19):
		var sx := fposmod(float(i * 137), maxf(size.x, 1.0))
		var sy := size.y * (0.7 + float(i % 4) * 0.075)
		draw_line(Vector2(sx, sy), Vector2(sx + 6, sy - 9), LEAF.darkened(0.25), 2.0)
	if not world.is_empty():
		for object in world.get("objects", []):
			var center := _to_screen(Vector2(float(object.x), float(object.y)))
			match str(object.kind):
				"food":
					draw_circle(center, 18, Color("805a4b"))
					for j in range(3):
						draw_circle(center + Vector2(float(j - 1) * 9, -10 - float(j % 2) * 5), 7, Color("f19a86"))
				"shelter":
					draw_colored_polygon(PackedVector2Array([center + Vector2(-35, 25), center + Vector2(0, -34), center + Vector2(35, 25)]), Color("d9ba8e"))
					draw_circle(center + Vector2(0, 13), 13, Color("493f44"))
				"toy":
					draw_circle(center, 15, Color("f1c776"))
					draw_arc(center, 15, 0, TAU, 24, Color("fff3d5"), 2)
	if profile.is_empty():
		return
	var pos: Dictionary = profile.simulation.position
	var center := _to_screen(Vector2(float(pos.x), float(pos.y)))
	var bounce := sin(phase * 3.0) * (3.0 if str(profile.simulation.current_behaviour.action) == "idle" else 6.0)
	center.y += bounce
	var base_color := Color(str(creature.get("body", {}).get("primary_color", "#57d4b2")))
	var growth := float(profile.development.get("growth", 0.0))
	var radius := 36.0 + growth * 12.0
	draw_ellipse_shadow(center, radius)
	for side in [-1, 1]:
		draw_circle(center + Vector2(side * radius * 0.63, radius * 0.71), 12, base_color.darkened(0.26))
	if str(creature.get("body", {}).get("plan", "abstract")) == "avian":
		for side in [-1, 1]:
			draw_colored_polygon(PackedVector2Array([center + Vector2(side * 20, 0), center + Vector2(side * 61, -28), center + Vector2(side * 38, 30)]), base_color.lightened(0.12))
	elif str(creature.get("body", {}).get("plan", "abstract")) == "aquatic":
		draw_colored_polygon(PackedVector2Array([center + Vector2(radius * 0.7, 4), center + Vector2(radius + 26, -20), center + Vector2(radius + 26, 22)]), base_color.lightened(0.1))
	draw_circle(center, radius + 4, base_color.darkened(0.29))
	draw_circle(center, radius, base_color)
	draw_circle(center + Vector2(-11, -13), radius * 0.28, base_color.lightened(0.24))
	for side in [-1, 1]:
		draw_circle(center + Vector2(side * 13, -3), 8, CREAM)
		draw_circle(center + Vector2(side * 13 + 2, -2), 3.5, DEEP)
	draw_arc(center + Vector2(0, 8), 9, 0.17, PI - 0.17, 20, DEEP, 2.5)
	if response_time > 0.0:
		draw_circle(center + Vector2(0, -radius - 29), 17, Color("f8f0d9"))
		draw_circle(center + Vector2(0, -radius - 29), 5, base_color)

func draw_ellipse_shadow(center: Vector2, radius: float) -> void:
	draw_set_transform(center + Vector2(0, radius + 17), 0, Vector2(1.0, 0.27))
	draw_circle(Vector2.ZERO, radius * 0.9, Color(0.02, 0.13, 0.15, 0.28))
	draw_set_transform(Vector2.ZERO)
