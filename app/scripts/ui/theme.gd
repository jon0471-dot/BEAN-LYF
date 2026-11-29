extends RefCounted
## Design tokens and theme factory. Single source for brand colours,
## spacing and typography. Pages use this instead of local constants.
const VOID := Color("080d16")
const DEEP_SPACE := Color("142231")
const ION_CYAN := Color("39e6d0")
const PLASMA_VIOLET := Color("9278ff")
const LIFE_GREEN := Color("c6f36a")
const MIST_WHITE := Color("edf3f8")
const MUTED := Color("93a8b8")
const PANEL := Color("101c29")
const PANEL_ALT := Color("142231")
const BORDER := Color("263c4b")
const WARNING := Color("ffcc7a")

const FONT_SMALL := 12
const FONT_BODY := 14
const FONT_TITLE := 22
const FONT_HERO := 34

static func style_box(bg: Color, border: Color, radius: int = 10, margin: int = 20) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = bg
	style.border_color = border
	style.set_border_width_all(1)
	style.set_corner_radius_all(radius)
	style.content_margin_left = margin
	style.content_margin_right = margin
	style.content_margin_top = margin
	style.content_margin_bottom = margin
	return style

static func make_theme() -> Theme:
	var result := Theme.new()
	for control in ["Button", "OptionButton"]:
		result.set_stylebox("normal", control, style_box(PANEL_ALT, BORDER, 6, 12))
		result.set_stylebox("hover", control, style_box(Color("1b3040"), ION_CYAN, 6, 12))
		result.set_stylebox("pressed", control, style_box(Color("203a46"), ION_CYAN, 6, 12))
		result.set_stylebox("disabled", control, style_box(PANEL, BORDER, 6, 12))
		result.set_stylebox("focus", control, style_box(Color(0, 0, 0, 0), PLASMA_VIOLET, 6, 12))
		result.set_color("font_color", control, MIST_WHITE)
		result.set_color("font_hover_color", control, ION_CYAN)
		result.set_color("font_disabled_color", control, Color("637782"))
	for control in ["LineEdit", "TextEdit"]:
		result.set_stylebox("normal", control, style_box(PANEL, BORDER, 6, 10))
		result.set_stylebox("focus", control, style_box(Color(0, 0, 0, 0), PLASMA_VIOLET, 6, 10))
		result.set_color("font_color", control, MIST_WHITE)
		result.set_color("font_placeholder_color", control, MUTED)
	result.set_stylebox("panel", "ItemList", style_box(PANEL, BORDER, 6, 10))
	result.set_color("font_color", "ItemList", MIST_WHITE)
	return result
