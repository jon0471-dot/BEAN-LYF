extends RefCounted
## Renderer contract: renderer-independent entity rendering interface.
## A renderer consumes validated blueprint data and produces a Control
## canvas. It never owns identity, memory or simulation state.
## The 2D renderer implements this; the 3D renderer will implement the
## same contract later without changing blueprints or navigation.
const Preview = preload("res://scripts/forge/preview.gd")

static func renderer_id() -> String:
	return "renderer-2d"

static func capabilities() -> Dictionary:
	return {
		"id": renderer_id(),
		"dimensions": "2d",
		"hierarchy": true,
		"rotation": true,
		"animation": true,
		"custom_polygons": true,
	}

static func create_canvas() -> Control:
	var canvas = Preview.new()
	canvas.custom_minimum_size = Vector2(300, 300)
	return canvas

static func render(canvas: Control, blueprint: Dictionary) -> void:
	if canvas != null and canvas.has_method("show_blueprint"):
		canvas.show_blueprint(blueprint)

static func supports(blueprint: Dictionary) -> bool:
	return typeof(blueprint) == TYPE_DICTIONARY and typeof(blueprint.get("components")) == TYPE_ARRAY
