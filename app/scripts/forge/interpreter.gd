extends RefCounted
## Deterministic local keyword interpreter, not an AI model.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const COLORS := {"cyan": "#39e6d0", "turquoise": "#39e6d0", "violet": "#9278ff", "purple": "#9278ff", "green": "#c6f36a", "white": "#edf3f8", "red": "#eb6262", "blue": "#6299eb", "yellow": "#efcc61", "black": "#20232b", "orange": "#ef995d", "pink": "#ed8bc1"}
const NUMBERS := {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6}
const PARTS := {"body": "body", "bodies": "body", "eye": "eye", "eyes": "eye", "wing": "wing", "wings": "wing", "leg": "leg", "legs": "leg", "tail": "tail", "tails": "tail"}
const IGNORE := ["a", "an", "the", "with", "and", "has", "have", "creature", "its", "of"]

static func interpret(text: String) -> Dictionary:
	var result := Blueprint.fresh()
	result.description = text.left(4000)
	var understood: Array[String] = []
	var unsupported: Array[String] = []
	var normalized := text.to_lower()
	for separator in [",", ".", ";", "!", "?", "\n", "\t"]:
		normalized = normalized.replace(separator, " ")
	var count := 1
	var color := "#39e6d0"
	var shape := "ellipse"
	var pattern := "solid"
	var pending_modifiers: Array[String] = []
	for word in normalized.split(" ", false):
		if NUMBERS.has(word):
			count = NUMBERS[word]
			pending_modifiers.append(word)
		elif word in ["1", "2", "3", "4", "5", "6"]:
			count = int(word)
			pending_modifiers.append(word)
		elif COLORS.has(word):
			color = COLORS[word]
			pending_modifiers.append(word)
		elif word in ["round", "oval", "elliptical"]:
			shape = "ellipse"
			pending_modifiers.append(word)
		elif word in ["square", "rectangular"]:
			shape = "rectangle"
			pending_modifiers.append(word)
		elif word in ["triangle", "triangular"]:
			shape = "triangle"
			pending_modifiers.append(word)
		elif word in ["striped", "stripes"]:
			pattern = "stripes"
			pending_modifiers.append(word)
		elif word in ["dotted", "spots", "spotted"]:
			pattern = "dots"
			pending_modifiers.append(word)
		elif PARTS.has(word):
			if result.components.size() + count > Blueprint.MAX_COMPONENTS:
				unsupported.append("component limit reached for " + word)
				continue
			for i in range(count):
				var part := Blueprint.component(PARTS[word])
				part.color = color
				part.shape = shape
				part.pattern = pattern
				part.x = (i - (count - 1) / 2.0) * 45.0
				if part.kind == "eye":
					part.width = 25.0
					part.height = 25.0
					part.y = -25.0
				elif part.kind == "wing":
					part.width = 60.0
					part.height = 90.0
				elif part.kind == "leg":
					part.width = 25.0
					part.height = 80.0
					part.y = 85.0
				result.components.append(part)
			understood.append("%d %s (%s, %s, %s)" % [count, word, color, shape, pattern])
			pending_modifiers.clear()
			count = 1
			shape = "ellipse"
			pattern = "solid"
		elif word not in IGNORE:
			unsupported.append(word)
	for modifier in pending_modifiers:
		unsupported.append("unused modifier: " + modifier)
	return {"blueprint": result, "understood": understood, "unsupported": unsupported}
