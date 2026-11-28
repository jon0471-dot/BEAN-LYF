extends Control
## Visual-only 2D preview; never owns creature state or Life Engine behaviour.
var blueprint: Dictionary = {}
var animate := false
var elapsed := 0.0

func _ready() -> void:
	custom_minimum_size = Vector2(300, 300)
	set_process(false)

func show_blueprint(value: Dictionary) -> void:
	blueprint = value.duplicate(true)
	queue_redraw()

func set_idle(enabled: bool) -> void:
	animate = enabled
	elapsed = 0.0
	set_process(enabled)
	queue_redraw()

func _process(delta: float) -> void:
	elapsed += delta
	queue_redraw()

func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color("0b1722"))
	var center := size / 2.0
	for i in range(-5, 6):
		draw_line(Vector2(center.x + i * 40, 0), Vector2(center.x + i * 40, size.y), Color("182c39"))
		draw_line(Vector2(0, center.y + i * 40), Vector2(size.x, center.y + i * 40), Color("182c39"))
	var offset := Vector2(0, sin(elapsed * 2.0) * 4.0) if animate else Vector2.ZERO
	for part in blueprint.get("components", []):
		var polygon := _polygon(part, center + offset)
		if polygon.size() < 3: continue
		var color := Color.html(part.color)
		draw_colored_polygon(polygon, color)
		if part.pattern == "stripes": _stripes(polygon, color.darkened(0.35))
		elif part.pattern == "dots": _dots(polygon, color.darkened(0.35))

func _polygon(part: Dictionary, origin: Vector2) -> PackedVector2Array:
	var points := PackedVector2Array()
	var pos := origin + Vector2(float(part.x), float(part.y))
	var half := Vector2(float(part.width), float(part.height)) / 2.0
	if part.shape == "ellipse":
		for i in range(32):
			var angle := TAU * i / 32.0
			points.append(pos + Vector2(cos(angle) * half.x, sin(angle) * half.y))
	elif part.shape == "rectangle":
		points = PackedVector2Array([pos + Vector2(-half.x, -half.y), pos + Vector2(half.x, -half.y), pos + Vector2(half.x, half.y), pos + Vector2(-half.x, half.y)])
	elif part.shape == "triangle":
		points = PackedVector2Array([pos + Vector2(0, -half.y), pos + Vector2(half.x, half.y), pos + Vector2(-half.x, half.y)])
	else:
		for p in part.points: points.append(pos + Vector2(float(p[0]) * half.x, float(p[1]) * half.y))
	return points

func _stripes(poly: PackedVector2Array, color: Color) -> void:
	var min_y := INF
	var max_y := -INF
	for p in poly:
		min_y = minf(min_y, p.y)
		max_y = maxf(max_y, p.y)
	var y := min_y + 10.0
	while y < max_y:
		var intersections: Array[float] = []
		for i in range(poly.size()):
			var a := poly[i]
			var b := poly[(i + 1) % poly.size()]
			if (a.y <= y and b.y > y) or (b.y <= y and a.y > y):
				intersections.append(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y))
		intersections.sort()
		for i in range(0, intersections.size() - 1, 2):
			draw_line(Vector2(intersections[i], y), Vector2(intersections[i + 1], y), color, 2.0)
		y += 14.0

func _dots(poly: PackedVector2Array, color: Color) -> void:
	var bounds := Rect2(poly[0], Vector2.ZERO)
	for p in poly: bounds = bounds.expand(p)
	var y := bounds.position.y + 10.0
	while y < bounds.end.y:
		var x := bounds.position.x + 10.0
		while x < bounds.end.x:
			var p := Vector2(x, y)
			if Geometry2D.is_point_in_polygon(p, poly): draw_circle(p, 2.0, color)
			x += 16.0
		y += 16.0
