extends Control

const INK := Color("183c35")
const DIM := Color("577169")
const PAPER := Color("f7f7f0")
const WHITE := Color("ffffff")
const MIST := Color("eff3ee")
const EDGE := Color("d9e2db")
const GREEN := Color("195444")
const LIME := Color("d9f5ad")
const RED := Color("ad3928")
const CLEAR := Color.TRANSPARENT
const ICON := {
	"box":"M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10",
	"library":"M4 4v16 M9 4v16 M14 5l5 15 M3 8h2 M8 16h2",
	"chat":"M21 11a9 8 0 0 1 -9 8q-2 0-4-1l-5 2 1-5a9 8 0 1 1 17-4z M8 11h.2 M12 11h.2 M16 11h.2",
	"lock":"M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
	"desktop":"M3 4h18v13H3z M8 21h8 M12 17v4",
	"create":"M10 4Q9 12 2 13q7 1 8 8 1-7 8-8-7-1-8-9z M18 2v6 M15 5h6",
	"attach":"M20 11L11 20a6 6 0 0 1-8-8L13 2a4 4 0 0 1 6 6L9 18a2 2 0 0 1-3-3l9-9",
	"add":"M12 5v14 M5 12h14",
	"rotate":"M5 7H2V3 M2 7a10 10 0 0 1 18 4 M19 17h3v4 M22 17A10 10 0 0 1 4 13",
	"photo":"M4 3h16q1 0 1 1v16q0 1-1 1H4q-1 0-1-1V4q0-1 1-1z M3 17l6-6 5 5 2-2 5 5 M15 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0",
	"check":"M4 12l5 5L20 6",
	"smile":"M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0 M8 10v1 M16 10v1 M8 15q4 4 8 0",
	"mic":"M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3",
	"sound":"M3 9h4l5-5v16l-5-5H3z M15 8q4 4 0 8 M18 5q7 7 0 14",
	"folder":"M2 5h7l3 3h10v12H2z M2 10h20",
	"send":"M4 12h16 M13 5l7 7-7 7",
	"close":"M6 6l12 12 M18 6L6 18",
	"pause":"M5 5h14v14H5z",
	"zoom":"M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0 M15 15l6 6 M10 7v6 M7 10h6",
	"play":"M7 4l13 8-13 8z",
	"tune":"M3 6h4 M11 6h10 M3 12h10 M17 12h4 M3 18h6 M13 18h8 M7 4h4v4H7z M13 10h4v4h-4z M9 16h4v4H9z",
	"back":"M20 12H4 M11 5l-7 7 7 7"
}
var regular := SystemFont.new()
var bold := SystemFont.new()
var icons := {}

func init_theme() -> void:
	regular.font_names = PackedStringArray(["Segoe UI", "Nirmala UI","Arial"])
	bold.font_names = regular.font_names
	bold.font_weight = 700
	var t := Theme.new()
	t.default_font = regular
	t.default_font_size = 16
	theme = t

func icon(id: String, tint: Color=INK, px:=19) -> Texture2D:
	var key := id + tint.to_html() + str(px)
	if not icons.has(key):
		var im := Image.new()
		var svg := '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 24 24"><path d="%s" stroke="#%s" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>' % [px,px,ICON[id],tint.to_html(false)]
		im.load_svg_from_string(svg)
		icons[key] = ImageTexture.create_from_image(im)
	return icons[key]

func skin(bg:Color, radius:=12, line:=CLEAR, x:=0, y:=0) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = bg
	s.set_corner_radius_all(radius)
	s.corner_detail = 12
	if line.a>0:
		s.set_border_width_all(1)
		s.border_color = line
	s.content_margin_left = x
	s.content_margin_right = x
	s.content_margin_top = y
	s.content_margin_bottom = y
	return s

func grow(c:Control, vertical:=false) -> Control:
	if vertical:
		c.size_flags_vertical = SIZE_EXPAND_FILL
	else:
		c.size_flags_horizontal = SIZE_EXPAND_FILL
	return c

func box(parent:Node, vertical:=true, gap:=10) -> BoxContainer:
	var b: BoxContainer = VBoxContainer.new() if vertical else HBoxContainer.new()
	b.add_theme_constant_override("separation",gap)
	b.mouse_filter = MOUSE_FILTER_IGNORE
	parent.add_child(b)
	return b

func pad(parent:Node, left:int, top:int, right:int, bottom:int) -> MarginContainer:
	var m := MarginContainer.new()
	m.mouse_filter = MOUSE_FILTER_IGNORE
	parent.add_child(m)
	for k in {"left":left,"top":top,"right":right,"bottom":bottom}:
		m.add_theme_constant_override("margin_"+k,{"left":left,"top":top,"right":right,"bottom":bottom}[k])
	return m

func panel(parent:Node, bg:Color, radius:=16, line:=CLEAR, x:=0, y:=0) -> PanelContainer:
	var p := PanelContainer.new()
	p.mouse_filter = MOUSE_FILTER_IGNORE
	p.add_theme_stylebox_override("panel",skin(bg,radius,line,x,y))
	parent.add_child(p)
	return p

func space(parent:BoxContainer, value:=-1) -> Control:
	var c := Control.new()
	c.mouse_filter = MOUSE_FILTER_IGNORE
	parent.add_child(c)
	if value<0:
		grow(c,parent is VBoxContainer)
	elif parent is VBoxContainer:
		c.custom_minimum_size.y = value
	else:
		c.custom_minimum_size.x = value
	return c

func label(parent:Node, content:String, px:=16, heavy:=false, color:=INK, wrap:=false) -> Label:
	var l := Label.new()
	l.text = content
	l.add_theme_font_size_override("font_size",px)
	l.add_theme_font_override("font",bold if heavy else regular)
	l.add_theme_color_override("font_color",color)
	l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	l.mouse_filter = MOUSE_FILTER_IGNORE
	if wrap:
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.size_flags_horizontal = SIZE_EXPAND_FILL
	parent.add_child(l)
	return l

func style_button(b: Button, kind:String, pict:="", px:=15) -> void:
	var fill := WHITE
	var fg := INK
	var line := EDGE
	var radius := 12
	match kind:
		"main": fill=GREEN; fg=WHITE; line=CLEAR
		"light": fill=LIME; line=CLEAR
		"tab": fill=INK; fg=WHITE; line=CLEAR; radius=24
		"ghost": fill=CLEAR; line=CLEAR; radius=22
		"soft": fill=MIST; line=CLEAR
		"stage": fill=Color("ffffffdd"); line=CLEAR; radius=22
		"danger": fill=RED; fg=WHITE; line=CLEAR
		"warn": fill=Color("ffe8df"); fg=RED; line=CLEAR
		"link": fill=CLEAR; line=CLEAR; fg=GREEN
	var x := 15 if not b.text.is_empty() else 10
	b.add_theme_stylebox_override("normal",skin(fill,radius,line,x,4))
	b.add_theme_stylebox_override("hover",skin(fill.lightened(0.1) if fg==WHITE else Color("e0ebe3"),radius,line,x,4))
	b.add_theme_stylebox_override("pressed",skin(fill.darkened(0.1) if fg==WHITE else Color("cde2d5"),radius,line,x,4))
	b.add_theme_stylebox_override("disabled",skin(Color("e5ebe5"),radius,CLEAR,x,4))
	b.add_theme_stylebox_override("focus",skin(CLEAR,radius,Color("60ac82")))
	b.add_theme_color_override("font_disabled_color",Color("799087"))
	for k in ["font_color","font_hover_color","font_pressed_color","font_focus_color","font_hover_pressed_color"]:
		b.add_theme_color_override(k,fg)
	b.add_theme_constant_override("h_separation",8)
	b.add_theme_font_size_override("font_size",px)
	b.add_theme_font_override("font",bold)
	b.mouse_default_cursor_shape = CURSOR_POINTING_HAND
	b.icon = icon(pict,fg) if not pict.is_empty() else null

func button(parent:Node, content:String, action:Callable, kind:="normal", pict:="", height:=43, px:=15) -> Button:
	var b := Button.new()
	b.text = content
	b.custom_minimum_size.y = height
	style_button(b,kind,pict,px)
	if action.is_valid():
		b.pressed.connect(action)
	parent.add_child(b)
	return b

func field(c:Control, height:int) -> void:
	c.custom_minimum_size.y = height
	c.add_theme_stylebox_override("normal",skin(Color("fbfcf9"),12,EDGE,14,11))
	c.add_theme_stylebox_override("focus",skin(Color("fbfcf9"),12,Color("3a916b"),14,11))
	c.add_theme_color_override("font_color",INK)
	c.add_theme_color_override("font_placeholder_color",DIM)
	c.add_theme_color_override("caret_color",GREEN)
	c.add_theme_color_override("selection_color",Color("a9d9c5"))
	c.add_theme_font_size_override("font_size",17)
	if c is TextEdit:
		c.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
		c.add_theme_constant_override("line_spacing",3)

func choices(parent:Node, items:Array, chosen:int=0) -> OptionButton:
	var opts := OptionButton.new()
	for item in items:
		opts.add_item(item)
	opts.select(chosen)
	style_button(opts,"normal","",14)
	opts.add_theme_color_override("arrow_color",INK)
	opts.add_theme_constant_override("arrow_margin",9)
	opts.custom_minimum_size.y = 40
	parent.add_child(opts)
	return opts

func clear(parent:Node) -> void:
	for c in parent.get_children():
		parent.remove_child(c)
		c.queue_free()
