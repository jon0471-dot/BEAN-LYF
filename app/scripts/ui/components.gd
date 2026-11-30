extends RefCounted
## Shared UI component factories. Every page builds from these so layout,
## spacing and interaction states stay consistent. No decorative controls:
## each factory returns a control wired to a real action by the caller.
const ThemeTokens = preload("res://scripts/ui/theme.gd")

static func label(text: String, size: int = ThemeTokens.FONT_BODY, color: Color = ThemeTokens.MIST_WHITE) -> Label:
	var node := Label.new()
	node.text = text
	node.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	node.add_theme_color_override("font_color", color)
	node.add_theme_font_size_override("font_size", size)
	return node

static func button(text: String, accent: bool = false) -> Button:
	var node := Button.new()
	node.text = text
	node.custom_minimum_size.y = 44
	node.alignment = HORIZONTAL_ALIGNMENT_LEFT
	node.focus_mode = Control.FOCUS_ALL
	node.add_theme_color_override("font_color", ThemeTokens.VOID if accent else ThemeTokens.MIST_WHITE)
	node.add_theme_color_override("font_hover_color", ThemeTokens.VOID if accent else ThemeTokens.ION_CYAN)
	node.add_theme_color_override("font_focus_color", ThemeTokens.VOID if accent else ThemeTokens.ION_CYAN)
	node.add_theme_stylebox_override("normal", ThemeTokens.style_box(ThemeTokens.ION_CYAN if accent else ThemeTokens.PANEL, ThemeTokens.ION_CYAN if accent else ThemeTokens.BORDER, 6, 12))
	node.add_theme_stylebox_override("hover", ThemeTokens.style_box(Color("72f0df") if accent else ThemeTokens.PANEL_ALT, ThemeTokens.ION_CYAN, 6, 12))
	node.add_theme_stylebox_override("pressed", ThemeTokens.style_box(Color("2ab9a8") if accent else ThemeTokens.PANEL_ALT, ThemeTokens.ION_CYAN, 6, 12))
	node.add_theme_stylebox_override("focus", ThemeTokens.style_box(Color(0, 0, 0, 0), ThemeTokens.PLASMA_VIOLET, 6, 12))
	return node

static func card() -> PanelContainer:
	var node := PanelContainer.new()
	node.add_theme_stylebox_override("panel", ThemeTokens.style_box(ThemeTokens.PANEL, ThemeTokens.BORDER))
	return node

static func stack(spacing: int = 12) -> VBoxContainer:
	var node := VBoxContainer.new()
	node.add_theme_constant_override("separation", spacing)
	return node

static func section_header(kicker: String, title: String, color: Color = ThemeTokens.ION_CYAN) -> VBoxContainer:
	var box := stack(4)
	box.add_child(label(kicker, 11, color))
	box.add_child(label(title, 22, ThemeTokens.MIST_WHITE))
	return box

static func empty_state(title: String, body: String) -> PanelContainer:
	var node := card()
	var box := stack(8)
	node.add_child(box)
	box.add_child(label(title, 16, ThemeTokens.MIST_WHITE))
	box.add_child(label(body, 13, ThemeTokens.MUTED))
	return node

static func error_state(message: String) -> Label:
	return label(message, 13, ThemeTokens.WARNING)

static func status_line(message: String) -> Label:
	return label(message, 12, ThemeTokens.MUTED)

static func search_field(placeholder: String = "Search...") -> LineEdit:
	var node := LineEdit.new()
	node.placeholder_text = placeholder
	node.custom_minimum_size.y = 42
	node.add_theme_color_override("font_color", ThemeTokens.MIST_WHITE)
	node.add_theme_color_override("font_placeholder_color", ThemeTokens.MUTED)
	node.add_theme_stylebox_override("normal", ThemeTokens.style_box(ThemeTokens.PANEL_ALT, ThemeTokens.BORDER, 6, 10))
	node.add_theme_stylebox_override("focus", ThemeTokens.style_box(Color(0, 0, 0, 0), ThemeTokens.PLASMA_VIOLET, 6, 10))
	return node

static func confirm_dialog(title: String, body: String, ok_text: String = "Confirm") -> ConfirmationDialog:
	var node := ConfirmationDialog.new()
	node.title = title
	node.dialog_text = body
	node.ok_button_text = ok_text
	return node
