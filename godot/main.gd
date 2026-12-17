extends "res://ui.gd"

const Stage := preload("res://stage.gd")
const Bridge := preload("res://bridge.gd")
const Mark := preload("res://mark.gd")
const Floating := preload("res://floating.gd")
const START := "A mint forest spirit with long ears, an orange scarf, freckles and a fluffy tail. Curious and playful, with a soft voice."
const LANG := ["auto","en","ta","hi","ml","te","kn"]
const APPS := {"notepad":"Notepad","calculator":"Calculator","paint":"Paint","premiere":"Adobe Premiere Pro","photoshop":"Adobe Photoshop"}
var bridge := Bridge.new()
var stage := Stage.new()
var floating := Floating.new()
var destination := FileDialog.new()
var export_project := ""
var export_identity := ""
var freeform := false
var previous_window_mode := Window.MODE_WINDOWED
var audio := AudioStreamPlayer.new()
var active := {}
var draft := {}
var catalog := []
var history := []
var engines := {}
var voice_caps := {}
var mode := "create"
var current_name := "Pip"
var prompt_value := START
var color_pref := ""
var refs := []
var with_concept := true
var with_ai := true
var scope := 0
var language := 0
var speak := true
var busy := ""
var continuous := false
var loop_button: Button
var desktop_on := false
var message := ""
var envelope := []
var speech_fps := 30.0
var popup_layer: Control
var picker: FileDialog
var side: BoxContainer
var stage_name: Label
var stage_caption: Label
var status: Label
var top_create: Button
var top_chat: Button
var permissions: Button
var stop_button: Button
var switcher: Button
var stage_footer: BoxContainer
var main_action: Button
var voice_button: Button
var prompt: TextEdit
var input: TextEdit
var chat_scroll: ScrollContainer
var chat_stack: BoxContainer
var name_field: LineEdit
var status_bg: PanelContainer
var stage_holder: Control
var library_button: Button
var last_chat := ""
var active_op := ""
var load_state := false


func _ready() -> void:
	init_theme()
	get_window().min_size = Vector2i(1030,680)
	add_child(audio)
	audio.finished.connect(_playback_ended)
	bridge.received.connect(_incoming)
	add_child(bridge)
	_layout()
	add_child(floating)
	floating.return_requested.connect(_return_from_float)
	floating.stop_requested.connect(_stop)
	destination.access = FileDialog.ACCESS_FILESYSTEM
	destination.file_mode = FileDialog.FILE_MODE_OPEN_DIR
	destination.title = "Save a verified copy in a new folder"
	destination.use_native_dialog = true
	destination.dir_selected.connect(_save_bundle)
	add_child(destination)
	_create_page()
	bridge.start("agent")
	if OS.has_environment("BEAN_UI_CHECK"):
		_capture_check()


func _layout() -> void:
	var bg := ColorRect.new()
	bg.color = PAPER
	add_child(bg)
	bg.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	var inset := pad(self,34,19,34,20)
	inset.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	var root := box(inset,true,19)
	var header := box(root,false,10)
	header.custom_minimum_size.y = 52
	var brand := box(header,false,11)
	grow(brand)
	var center := CenterContainer.new()
	brand.add_child(center)
	var badge := Mark.new()
	badge.custom_minimum_size = Vector2(44,44)
	center.add_child(badge)
	label(brand,"BEAN LYF",25,true)
	var nav := box(panel(header,Color("e8eee6"),26,CLEAR,5,5),false,3)
	top_create = button(nav,"Create",_new_page,"tab","create",41,16)
	top_chat = button(nav,"Companion",_open_chat,"ghost","chat",41,16)
	var right := box(header,false,7)
	grow(right)
	right.alignment = BoxContainer.ALIGNMENT_END
	right.size_flags_vertical = SIZE_SHRINK_CENTER
	library_button = button(right,"Library",_library,"ghost","library",43)
	permissions = button(right,"Desktop off",_desktop,"normal","lock",43,14)
	var main := box(root,false,23)
	grow(main,true)
	stage_holder = Control.new()
	main.add_child(stage_holder)
	grow(stage_holder)
	stage_holder.size_flags_stretch_ratio = 1.42
	stage_holder.add_child(stage)
	stage.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	var overlay := pad(stage_holder,27,23,27,22)
	overlay.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	var stack := box(overlay,true,0)
	var bar := box(stack,false,8)
	var names := box(bar,true,1)
	grow(names)
	stage_name = label(names,"Pip",30,true)
	stage_name.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	stage_caption = label(names,"Starter preview",14,false,DIM)
	switcher = button(bar,"2D concept",_toggle_view,"stage","photo",42,14)
	switcher.size_flags_vertical = SIZE_SHRINK_BEGIN
	space(stack)
	stage_footer = box(stack,false,8)
	stage_footer.alignment = BoxContainer.ALIGNMENT_CENTER
	_stage_controls()
	var right_panel := panel(main,WHITE,26,EDGE,0,0)
	grow(right_panel)
	var main_pad := pad(right_panel,27,23,27,23)
	side = box(main_pad,true,12)
	var foot := box(root,false,10)
	foot.custom_minimum_size.y = 32
	status_bg = panel(foot,Color("ddece1"),14,CLEAR,13,3)
	label(status_bg,"LOCAL",12,true,GREEN)
	status = label(foot,"Connecting to local tools…",14,false,DIM)
	status.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	grow(status)
	stop_button = button(foot,"Stop   Esc",_stop,"warn","pause",34,14)
	stop_button.visible = false
	button(foot,"System",_system,"ghost","tune",34,14)
	picker = FileDialog.new()
	picker.access = FileDialog.ACCESS_FILESYSTEM
	picker.file_mode = FileDialog.FILE_MODE_OPEN_FILES
	picker.use_native_dialog = true
	picker.title = "Choose local references"
	picker.add_filter("*.png,*.jpg,*.jpeg,*.webp,*.mp4,*.mov,*.webm,*.mkv,*.wav,*.mp3,*.m4a,*.ogg,*.flac","Images, motion and voice")
	picker.files_selected.connect(_add_refs)
	add_child(picker)


func _stage_controls() -> void:
	clear(stage_footer)
	if stage.flat:
		button(stage_footer,"Return to 3D",_toggle_view,"stage","box")
		return
	var rotate := button(stage_footer,"",_rotate,"stage","rotate",43)
	rotate.tooltip_text = "Rotate 45° or drag the character"
	button(stage_footer,"Expressions",_expressions,"stage","smile",43,14)
	if not _displayed().is_empty():
		button(stage_footer,"Hear voice",_sample,"stage","sound",43,14)
	var zoom := button(stage_footer,"",_zoom,"stage","zoom",43)
	zoom.tooltip_text = "Zoom or reset"


func _displayed() -> Dictionary:
	return active if mode=="chat" else draft


func _toggle_view() -> void:
	var shown := _displayed()
	if shown.is_empty():
		return
	if stage.flat:
		stage.picture("")
	else:
		stage.picture(shown.folder.path_join("concept.png" if shown.concept else "portrait.png"))
	_stage_controls()
	_stage_titles()


func _stage_titles() -> void:
	var shown := _displayed()
	if not shown.is_empty():
		stage_name.text = shown.name
		stage_caption.text = ("Approved" if shown.approved else "Draft") + "   /   Version %d" % int(shown.version)
	else:
		stage_name.text = current_name if not current_name.is_empty() else "New lifeform"
		stage_caption.text = "Starter preview"
	switcher.visible = not shown.is_empty()
	if switcher.visible:
		switcher.text = "3D lifeform" if stage.flat else ("2D concept" if shown.concept else "2D portrait")
		style_button(switcher,"stage","box" if stage.flat else "photo",14)


func _rotate() -> void:
	stage.yaw += PI/4


func _zoom() -> void:
	stage.big = not stage.big
	stage._fit()


func _refresh_stage() -> void:
	var m := _displayed()
	stage.display(m.spec if not m.is_empty() else ({"color":color_pref} if color_pref else {}))
	_stage_titles()
	_stage_controls()
	style_button(top_create,"ghost" if mode=="chat" else "tab","create",16)
	style_button(top_chat,"tab" if mode=="chat" else "ghost","chat",16)


func _new_page() -> void:
	if continuous:
		_stop()
	if busy or mode in ["create","edit","review"]:
		return
	draft = {}
	mode = "create"
	current_name = ""
	prompt_value = ""
	color_pref = ""
	refs = []
	_create_page()


func _create_page() -> void:
	clear(side)
	_refresh_stage()
	var editing := mode=="edit"
	var over := box(side,false,8)
	label(over,"LIFEFORM STUDIO",13,true,GREEN)
	space(over)
	if editing:
		button(over,"Back",_review,"link","back",30,14)
	label(side,"Refine " + draft.name if editing else "Create a lifeform",31,true).text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	if editing:
		var opt := choices(side,["Appearance & movement","Voice only","Concept image only"],scope)
		opt.item_selected.connect(func(i): scope=i)
	else:
		var name_wrap := box(side,true,6)
		label(name_wrap,"Name",15,true)
		name_field = LineEdit.new()
		field(name_field,46)
		name_field.max_length = 60
		name_field.text = current_name
		name_field.placeholder_text = "Give your lifeform a name"
		name_field.text_changed.connect(func(value): current_name=value; _stage_titles())
		name_wrap.add_child(name_field)
	var desc := box(side,true,6)
	grow(desc,true)
	label(desc,"What would you like to change?" if editing else "Describe your lifeform",15,true)
	prompt = TextEdit.new()
	field(prompt,110)
	grow(prompt,true)
	prompt.text = prompt_value
	prompt.placeholder_text = "Try a silver, four-armed robot with lilac wings and a deep voice…"
	prompt.text_changed.connect(func(): prompt_value=prompt.text)
	desc.add_child(prompt)
	var colors := box(side,false,10)
	label(colors,"Body color",15,true)
	space(colors)
	for tone in ["","#74d7b7","#bca0ec","#ffae88","#7dc4ec","#edb145"]:
		var chip := Button.new()
		chip.custom_minimum_size = Vector2(32,32)
		chip.tooltip_text = "From description" if tone=="" else tone
		chip.mouse_default_cursor_shape = CURSOR_POINTING_HAND
		var face := skin(Color(tone) if tone else WHITE,18,INK if tone==color_pref else EDGE)
		face.set_border_width_all(2 if tone==color_pref else 1)
		for setting in ["normal","hover","pressed","focus"]:
			chip.add_theme_stylebox_override(setting,face)
		if tone=="":
			chip.icon = icon("create",GREEN,17)
			chip.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		elif tone==color_pref:
			chip.icon = icon("check",INK,16)
			chip.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		colors.add_child(chip)
		chip.pressed.connect(_recolor.bind(tone))
	var ref_box := box(side,true,5)
	var ref_title := box(ref_box,false,6)
	label(ref_title,"References",15,true)
	space(ref_title)
	if refs.is_empty():
		label(ref_title,"Optional",14,false,DIM)
	else:
		button(ref_title,"Clear",_clear_refs,"link","close",28,13)
	var ref := button(ref_box,"Add images, video or audio" if refs.is_empty() else "%d attached   •   Add more" % refs.size(),_pick,"soft","attach",44,15)
	ref.tooltip_text = "\n".join(refs) if not refs.is_empty() else "Only choose media you have permission to use."
	var gen := box(side,false,7)
	var details := box(gen,true,0)
	grow(details)
	label(details,"Local AI",15,true)
	label(details,_model_summary(),13,false,DIM)
	button(gen,"Options",_options,"ghost","tune",40,14)
	main_action = button(side,"Preview changes" if editing else "Generate preview",_generate,"main","create",55,17)
	main_action.disabled = not busy.is_empty()


func _model_summary() -> String:
	if with_ai and with_concept:
		return "Design + image generation"
	if with_ai:
		return "Design only"
	if with_concept:
		return "Image generation only"
	return "Procedural rig only"


func _recolor(tone:String) -> void:
	color_pref = tone
	_create_page()
	if mode=="edit" and tone:
		var spec:Dictionary = draft.spec.duplicate()
		spec.color = tone
		stage.display(spec)


func _pick() -> void:
	picker.popup_centered_ratio(0.7)


func _add_refs(paths:PackedStringArray) -> void:
	for f in paths:
		if not refs.has(f):
			refs.append(f)
	_create_page()


func _clear_refs() -> void:
	refs.clear()
	_create_page()


func _options() -> void:
	var ui := _modal("Creation options")
	label(ui,"Both models run on this computer, one at a time. Turn them off for a faster procedural preview.",16,false,DIM,true)
	var intelligence := _check(ui,"RIISHE   /   Interpret the design",with_ai)
	var parts := _check(ui,"NIIKI   /   Design extra shapes with RIISHE",freeform)
	var concept := _check(ui,"LAXII   /   Render a concept image",with_concept)
	label(ui,"For refinements, only the selected part is regenerated. Visual edits use recognized trait descriptions and retain the previous concept.",15,false,DIM,true)
	button(ui,"Apply",func(): with_ai=intelligence.button_pressed; freeform=parts.button_pressed; with_concept=concept.button_pressed; _dismiss(); _create_page(),"main","check",48)


func _generate() -> void:
	if not busy.is_empty():
		return
	if not current_name.strip_edges() or not prompt_value.strip_edges():
		_notice("Enter a name and a description first.",true)
		return
	var request := {"op":"create","prompt":prompt_value,"name":current_name,"references":refs,
		"color":color_pref,"concept":with_concept,"ai":with_ai,"freeform":freeform}
	if mode=="edit":
		request.parent = draft.id
		request.scope = ["traits","voice","concept"][scope]
		if scope==2:
			request.concept = true
	_start_job("creator","create","Starting the creation process…")
	bridge.send("creator",request)


func _review() -> void:
	mode = "review"
	_refresh_stage()
	clear(side)
	var caption := box(side,false,3)
	label(caption,"DESIGN REVIEW",13,true,GREEN)
	space(caption)
	button(caption,"New",_fresh,"soft","add",35,14)
	label(side,draft.name,31,true).text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	var scroll := ScrollContainer.new()
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	side.add_child(scroll)
	grow(scroll,true)
	var info := box(scroll,true,13)
	grow(info)
	label(info,draft.description,17,false,INK,true)
	if draft.edits.size():
		label(info,"Latest change",14,true,DIM)
		label(info,draft.edits[-1].instruction,16,false,INK,true)
	label(info,"Personality",14,true,DIM)
	label(info,draft.personality,17,false,INK,true)
	label(info,"Review notes",14,true,DIM)
	for note in draft.checks:
		label(info,note,15,false,DIM,true)
	label(info,"Planner   /   "+draft.planner,14,true,DIM,true)
	var row := box(side,false,9)
	grow(button(row,"Refine",_edit,"normal","tune",46))
	grow(button(row,"View files",_open_assets,"normal","folder",46))
	main_action = button(side,"Open companion" if draft.approved else "Approve & bring to life",_approve,"main","check",55,17)


func _edit() -> void:
	_end_audio()
	current_name = draft.name
	mode = "edit"
	prompt_value = ""
	scope = 0
	refs = []
	color_pref = ""
	_create_page()


func _fresh() -> void:
	draft = {}
	mode = "create"
	current_name = ""
	prompt_value = ""
	color_pref = ""
	refs = []
	_create_page()


func _open_assets() -> void:
	OS.shell_open(_displayed().folder)


func _approve() -> void:
	if busy:
		return
	var op := "select" if draft.approved else "approve"
	_start_job("agent",op,"Verifying the saved assets…")
	bridge.send("agent",{"op":op,"id":draft.id})


func _library() -> void:
	if busy:
		_notice("Wait for this task or use Stop to switch lifeforms.")
		return
	var ui := _modal("Your library")
	if catalog.is_empty():
		label(ui,"Generate a preview to save your first draft. You can return to previous versions here.",16,false,DIM,true)
	else:
		var scroll := ScrollContainer.new()
		scroll.custom_minimum_size.y = minf(370, catalog.size()*58)
		scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
		ui.add_child(scroll)
		var list := box(scroll,true,6)
		grow(list)
		for m in catalog:
			var row := box(list,false,9)
			var dot := panel(row,Color(m.color),14)
			dot.custom_minimum_size = Vector2(23,23)
			dot.size_flags_vertical = SIZE_SHRINK_CENTER
			var n := label(row,m.name,17,true)
			n.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
			grow(n)
			label(row,("Saved" if m.approved else "Draft")+"  /  v%d" % int(m.version),13,false,DIM)
			button(row,"Review",_preview.bind(m.id),"soft","",43,14)
	button(ui,"New lifeform",func(): _dismiss(); _fresh(),"main","add",48)


func _preview(key:String) -> void:
	_dismiss()
	_start_job("agent","preview","Opening saved version…")
	bridge.send("agent",{"op":"preview","id":key})


func _open_chat() -> void:
	if continuous:
		_stop()
	if not busy.is_empty() and mode!="chat":
		_notice("Finish or stop this task before opening a companion.")
		return
	if active.is_empty():
		_notice("Generate and approve a lifeform to open its companion.",true)
		return
	mode = "chat"
	_refresh_stage()
	clear(side)
	var title := box(side,false,6)
	label(title,"COMPANION",13,true,GREEN)
	space(title)
	var mini := button(title,"Float",_float_companion,"soft","desktop",34,14)
	mini.tooltip_text = "Keep your companion on the desktop and turn off app access"
	button(title,"Profile",_preview.bind(active.id),"soft","tune",34,14)
	var intro := label(side,"Talk to "+active.name,29,true)
	intro.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	chat_scroll = ScrollContainer.new()
	chat_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	side.add_child(chat_scroll)
	grow(chat_scroll,true)
	chat_stack = box(chat_scroll,true,13)
	grow(chat_stack)
	if history.is_empty():
		label(chat_stack,"Talk, make something together or ask for help on your desktop.",17,false,DIM,true)
		for hint in ["Create a 4 second introduction video","Write and test a Python function to cube a number","Generate an image of a moonlit garden"]:
			var b := button(chat_stack,hint,_hint.bind(hint),"soft","create",49,14)
			b.clip_text = true
			b.alignment = HORIZONTAL_ALIGNMENT_LEFT
			b.tooltip_text = hint
	else:
		for turn in history:
			_bubble(turn.user,true)
			_bubble(turn.reply,false,not turn.ok,turn.get("folder",""))
	var control := box(side,false,4)
	var lang := choices(control,["Auto","English","Tamil","Hindi","Malayalam","Telugu","Kannada"],language)
	lang.item_selected.connect(func(i): language=i)
	space(control)
	loop_button = button(control,"Voice chat",_voice_chat,"soft","mic",39,14)
	voice_button = button(control,"Voice on" if speak else "Voice off",_voice_toggle,"ghost","sound",39,14)
	input = TextEdit.new()
	field(input,89)
	input.placeholder_text = "Type a message or record a command…"
	input.text = message
	input.text_changed.connect(func(): message=input.text)
	input.gui_input.connect(_input_key)
	side.add_child(input)
	var row := box(side,false,8)
	var mic := button(row,"",_listen,"normal","mic",48)
	mic.tooltip_text = "Record five seconds locally, then review the transcript"
	button(row,"Tools",_tools,"soft","box",48,15)
	main_action = button(row,"Send",_ask,"main","send",48,16)
	grow(main_action)
	_scroll_end()


func _voice_toggle() -> void:
	if continuous:
		_stop()
	speak = not speak
	voice_button.text = "Voice on" if speak else "Voice off"
	if not speak:
		_end_audio()


func _hint(text:String) -> void:
	message = text
	input.text = text
	input.grab_focus()
	input.set_caret_column(text.length())


func _input_key(event:InputEvent) -> void:
	if event is InputEventKey and event.pressed and event.keycode==KEY_ENTER and not event.shift_pressed:
		input.accept_event()
		_ask()


func _bubble(text:String, user:bool, failed:=false, folder:="") -> void:
	var outer := pad(chat_stack,34 if user else 0,0,0 if user else 22,0)
	var card := panel(outer,Color("e2f2db") if user else (Color("fff0ea") if failed else MIST),15,CLEAR,14,11)
	var col := box(card,true,4)
	var tag := label(col,"You" if user else active.name,13,true,RED if failed else GREEN)
	tag.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	var content := label(col,text,16,false,INK,true)
	content.tooltip_text = "Select Copy from the tools menu to copy the latest response."
	if folder:
		var row := box(col,false,8)
		button(row,"Open folder",_open_project.bind(folder),"normal","folder",37,14)
		if not failed:
			button(row,"Export",_pick_destination.bind(folder.replace("\\","/").get_file()),"normal","box",37,14)
	_scroll_end()


func _open_project(path:String) -> void:
	if DirAccess.dir_exists_absolute(path):
		OS.shell_open(path)
	else:
		_notice("That project folder is unavailable.",true)


func _pick_destination(project:="") -> void:
	if busy or active.is_empty():
		return
	_dismiss()
	export_project = project
	export_identity = active.id
	destination.popup_centered_ratio(0.7)


func _save_bundle(path:String) -> void:
	if busy or active.is_empty() or active.id != export_identity:
		_notice("The active lifeform changed. Choose the destination again.",true)
		return
	_start_job("agent","export","Verifying the files for export…")
	bridge.send("agent",{"op":"export","id":export_identity,"destination":path,"project":export_project})


func _float_companion() -> void:
	if continuous:
		_stop()
	if active.is_empty() or mode!="chat" or busy=="creator" or active_op in ["listen","approve","select","export"]:
		_notice("Finish or stop the current activity before switching to desktop mode.")
		return
	if desktop_on:
		_stop()
	bridge.send("agent",{"op":"revoke"})
	previous_window_mode = get_window().mode
	floating.show_companion(active.spec,active.name)
	if audio.playing:
		floating.react("speaking",0)
	elif busy:
		floating.react("thinking",0)
	get_window().mode = Window.MODE_MINIMIZED


func _return_from_float() -> void:
	floating.hide_companion()
	get_window().mode = previous_window_mode
	get_window().grab_focus()


func _scroll_end() -> void:
	await get_tree().process_frame
	await get_tree().process_frame
	if is_instance_valid(chat_scroll):
		chat_scroll.scroll_vertical = int(chat_scroll.get_v_scroll_bar().max_value)


func _ask() -> void:
	if continuous:
		_stop()
	if mode!="chat" or input.text.strip_edges().is_empty() or busy=="creator" or active_op in ["approve","select","export","forget","preview"]:
		return
	_end_audio()
	var text := input.text.strip_edges()
	var redirect := not busy.is_empty()
	if redirect:
		_bubble("Previous task interrupted.",false)
	last_chat = text
	input.clear()
	message = ""
	_bubble(text,true)
	_start_job("agent","ask","Planning your request…")
	bridge.send("agent",{"op":"ask","id":active.id,"text":text,"speak":speak,"lang":LANG[language],"redirect":redirect})


func _listen() -> void:
	if busy or continuous:
		_stop()
		return
	if not input.text.strip_edges().is_empty():
		_notice("Send or clear your draft before recording. The transcript will go in the message box.")
		return
	_record_turn()


func _voice_chat() -> void:
	if continuous:
		_stop()
		return
	if busy or not message.strip_edges().is_empty():
		_notice("Finish your current request before starting voice chat.")
		return
	if not voice_caps.get("microphone_supported",false) or not engines.get("language",false) or not voice_caps.get("tts",false):
		_notice("Voice chat requires local Whisper, Qwen and eSpeak. Check System for missing tools.",true)
		return
	var ui := _modal("Start voice chat?")
	label(ui,"The microphone will listen in five-second turns and pause during replies. Audio stays on this device. Conversation text is saved with this lifeform.",16,false,DIM,true)
	label(ui,"App access turns off. Commands and uncertain transcripts pause for review. Press Esc or Stop to end the session.",16,false,DIM,true)
	button(ui,"Start listening",_start_loop,"main","mic",46)


func _start_loop() -> void:
	_dismiss()
	bridge.send("agent",{"op":"revoke"})
	continuous = true
	loop_button.text = "End chat"
	style_button(loop_button,"danger","pause",14)
	speak = true
	voice_button.text = "Voice on"
	_record_turn()


func _leave_loop() -> void:
	continuous = false
	if is_instance_valid(loop_button):
		loop_button.text = "Voice chat"
		style_button(loop_button,"soft","mic",14)
	_stop_visible()


func _record_turn() -> void:
	_end_audio()
	_start_job("agent","listen","Waiting for local voice recognition…")
	bridge.send("agent",{"op":"listen","lang":LANG[language],"continuous":continuous})


func _playback_ended() -> void:
	_end_audio()
	if continuous:
		_record_turn()


func _tools() -> void:
	var ui := _modal("Companion tools")
	label(ui,"Choose a starting point. Edit the request before sending.",16,false,DIM,true)
	for hint in ["Create a 3D model of yourself","Render a 5 second introduction video","Generate an image of a forest at night","Write and test a Python function to square a number","Create a happy sound effect","Open Calculator"]:
		var btn := button(ui,hint,_use_hint.bind(hint),"soft","send",43,14)
		btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
	button(ui,"Export lifeform files…",_pick_destination,"normal","folder",42,14)
	if not history.is_empty():
		button(ui,"Copy latest response",_copy_reply,"normal","",42,14)
		button(ui,"Clear conversation…",_confirm_forget,"warn","",42,14)


func _copy_reply() -> void:
	DisplayServer.clipboard_set(history[-1].reply)
	_dismiss()
	_notice("Response copied.")


func _use_hint(hint: String) -> void:
	_dismiss()
	_hint(hint)


func _confirm_forget() -> void:
	if busy:
		return
	var ui := _modal("Clear this conversation?")
	label(ui,"This permanently removes saved messages for all versions of this lifeform. Project files and identity assets will stay on this computer.",16,false,DIM,true)
	button(ui,"Permanently clear messages",_forget,"danger","",46)


func _forget() -> void:
	_dismiss()
	_start_job("agent","forget","Clearing messages…")
	bridge.send("agent",{"op":"forget","id":active.id,"confirm":true})


func _modal(title:String) -> BoxContainer:
	if continuous:
		_stop()
	_dismiss()
	popup_layer = ColorRect.new()
	popup_layer.color = Color(0.035,0.13,0.11,0.38)
	add_child(popup_layer)
	popup_layer.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	var ctr := CenterContainer.new()
	popup_layer.add_child(ctr)
	ctr.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	var card := panel(ctr,WHITE,24,EDGE,27,24)
	card.custom_minimum_size.x = 520
	card.mouse_filter = MOUSE_FILTER_STOP
	var ui := box(card,true,13)
	var header := box(ui,false,9)
	grow(label(header,title,23,true))
	button(header,"",_dismiss,"soft","close",39)
	return ui


func _dismiss() -> void:
	if is_instance_valid(popup_layer):
		remove_child(popup_layer)
		popup_layer.queue_free()
		popup_layer = null


func _check(parent:Node, text:String, value:bool) -> CheckBox:
	var cb := CheckBox.new()
	cb.text = text
	cb.button_pressed = value
	cb.custom_minimum_size.y = 34
	for k in ["font_color","font_hover_color","font_pressed_color","font_hover_pressed_color","font_focus_color"]:
		cb.add_theme_color_override(k,INK)
	for k in ["checked","unchecked","radio_checked","radio_unchecked"]:
		cb.add_theme_color_override("checkbox_" + k + "_color",GREEN)
	cb.add_theme_icon_override("checked",icon("check",GREEN,22))
	cb.add_theme_icon_override("unchecked",icon("pause",DIM,22))
	parent.add_child(cb)
	return cb


func _expressions() -> void:
	var ui := _modal("Expressions")
	var grid := GridContainer.new()
	grid.columns = 3
	grid.add_theme_constant_override("h_separation",8)
	grid.add_theme_constant_override("v_separation",8)
	ui.add_child(grid)
	for mood in stage.rig.EXPRESSIONS.keys():
		grow(button(grid,mood.capitalize(),_react.bind(mood),"soft","",47,14))


func _react(mood:String) -> void:
	_dismiss()
	stage.react(mood,4.0)


func _desktop() -> void:
	if desktop_on:
		_stop()
		return
	var ui := _modal("Desktop access")
	label(ui,"Choose apps for this session. BEAN LYF can read visible controls on request and use supported actions in these apps. Escape or manual input during an action stops access.",16,false,DIM,true)
	var checks := {}
	for id in APPS:
		checks[id] = _check(ui,APPS[id],false)
	label(ui,"Only enable this while you are present. Unavailable apps will report an error. Save decisions stay in the application.",14,false,DIM,true)
	button(ui,"Allow selected apps",_allow.bind(checks),"main","desktop",48)


func _allow(checks: Dictionary) -> void:
	var ids := []
	for id in checks:
		if checks[id].button_pressed:
			ids.append(id)
	if ids.is_empty():
		_notice("No apps selected. Desktop access remains off.")
		_dismiss()
		return
	_dismiss()
	bridge.send("agent",{"op":"allow","apps":ids})


func _system() -> void:
	var ui := _modal("Local system")
	var systems := [["RIISHE","Qwen · planning & conversation","language"],["LAXII","Stable Diffusion · concepts","image"],["JAZMII","Godot & FFmpeg · motion","video"],["NIIKI","Godot · procedural 3D","godot"],["GIFTZ","Qwen · restricted Python tests","language"],["GANZII","eSpeak NG · synthetic voice","tts"],["Speech","Whisper · transcription","stt"]]
	for parts in systems:
		var row := box(ui,false,12)
		label(row,parts[0],14,true).custom_minimum_size.x = 75
		grow(label(row,parts[1],14,false,DIM))
		var found: bool = engines.get(parts[2],voice_caps.get(parts[2],false))
		label(row,"Installed" if found else "Missing",14,true,GREEN if found else RED)
	label(ui,"These are local engines assigned to specialist roles. The 3D rig is stylized. Image resemblance and speech recognition need your review.",15,false,DIM,true)
	if not active.is_empty():
		button(ui,"View active identity files",_open_project.bind(active.folder),"normal","folder",44)
	button(ui,"Done",_dismiss,"main","check",46)


func _sample() -> void:
	if busy.is_empty() and not _displayed().is_empty():
		bridge.send("agent",{"op":"sample","id":_displayed().id})


func _play(data:Dictionary) -> void:
	_end_audio()
	var wav := AudioStreamWAV.load_from_file(data.path)
	if wav:
		audio.stream = wav
		envelope = data.envelope
		speech_fps = data.fps
		audio.play()
		stage.react("speaking",0)
		floating.react("speaking",0)
		_stop_visible()


func _process(_delta:float) -> void:
	if (continuous and not get_window().has_focus()) or ((desktop_on or active_op=="listen") and get_window().mode==Window.MODE_MINIMIZED):
		_stop()
	if floating.visible and get_window().mode!=Window.MODE_MINIMIZED and get_window().has_focus():
		floating.hide_companion()
	if audio.playing and not envelope.is_empty():
		var n := int(audio.get_playback_position()*speech_fps)
		stage.rig.set_speech(envelope[n] if n<envelope.size() else 0.0)
		floating.set_speech(envelope[n] if n<envelope.size() else 0.0)


func _end_audio() -> void:
	if audio.playing:
		audio.stop()
	envelope.clear()
	stage.rig.set_speech(0.0)
	floating.set_speech(0.0)
	floating.react("calm")
	stage.react("calm")
	_stop_visible()


func _notice(text:String, failed:=false) -> void:
	status.text = text.replace("\n"," ")
	status.tooltip_text = text
	status.add_theme_color_override("font_color",RED if failed else DIM)


func _stop_visible() -> void:
	stop_button.visible = continuous or desktop_on or not busy.is_empty() or audio.playing


func _start_job(who:String, op:String, text:String) -> void:
	busy = who
	active_op = op
	_notice(text)
	_stop_visible()
	stage.react("thinking",0)
	if is_instance_valid(main_action):
		if mode=="chat":
			main_action.text = "Redirect" if op=="ask" else "Send"
		else:
			main_action.disabled = true


func _finish_job() -> void:
	busy = ""
	active_op = ""
	_stop_visible()
	if is_instance_valid(main_action):
		main_action.disabled = false
		if mode=="chat":
			main_action.text = "Send"


func _stop() -> void:
	_leave_loop()
	_dismiss()
	_end_audio()
	if busy=="creator":
		bridge.send("creator",{"op":"stop"})
	if bridge.processes.has("agent"):
		bridge.send("agent",{"op":"stop"})
	_finish_job()
	_notice("Stopped. Desktop access is off.")


func _input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and event.keycode==KEY_ESCAPE:
		if is_instance_valid(popup_layer) and not desktop_on and busy.is_empty() and not audio.playing:
			_dismiss()
		else:
			_stop()
		get_viewport().set_input_as_handled()


func _incoming(worker:String, data:Dictionary) -> void:
	var op: String = data.get("op","")
	match data.event:
		"ready":
			if worker=="agent":
				engines = data.engines
				voice_caps = data.voice
				with_ai = engines.language
				with_concept = engines.image
				bridge.send("agent",{"op":"state"})
		"permission":
			desktop_on = not data.apps.is_empty()
			permissions.text = "Stop desktop" if desktop_on else "Desktop off"
			style_button(permissions,"danger" if desktop_on else "normal","desktop" if desktop_on else "lock",14)
			permissions.tooltip_text = "Enabled for " + ", ".join(data.apps) if desktop_on else "Grant temporary app access"
			_notice(data.message)
			_stop_visible()
		"progress":
			_notice(data.who+"   /   "+data.message)
			floating.react("thinking" if data.who=="RIISHE" else "creating",0)
			stage.react("listening" if op=="listen" else ("thinking" if data.who=="RIISHE" else "creating"),0)
		"error":
			if continuous:
				_leave_loop()
			if worker=="agent" and not bridge.processes.has("agent"):
				desktop_on = false
				permissions.text = "Desktop off"
				style_button(permissions,"normal","lock",14)
			_finish_job()
			_notice(data.message,true)
			stage.react("failure")
			floating.react("failure")
			if mode=="chat" and op in ["ask","conversation","listen"]:
				_bubble(data.message,false,true)
		"result":
			if op==active_op:
				_finish_job()
			match op:
				"state","approve","select","forget":
					active = data.active if data.active is Dictionary else {}
					history = data.history
					catalog = data.library
					if op!="state" or not load_state and not active.is_empty():
						_open_chat()
					elif not load_state and mode=="create":
						_create_page()
					load_state = true
					if data.get("warning",""):
						_notice(data.warning+" Choose another version from Library.",true)
					elif busy.is_empty() and mode!="review":
						_notice("Ready on this device   •   Drag the 3D preview to rotate")
				"create","preview":
					draft = data.draft
					_review()
					if op=="create":
						bridge.send("agent",{"op":"state"})
					_notice("Saved locally. Check the design, views and voice before approval.")
					stage.react("success")
				"export":
					var ui := _modal("Export verified")
					label(ui,"Saved %d files in a new folder. Original references and conversation history stay private." % data.files.size(),16,false,DIM,true)
					label(ui,data.folder,14,false,DIM,true)
					button(ui,"Open folder",_open_project.bind(data.folder),"main","folder",48)
					_notice("Export complete.")
					stage.react("success")
				"ask","conversation":
					if mode!="chat":
						return
					var reply: String = data.text
					if data.get("observation",""):
						reply += "\n\nVisible controls\n" + data.observation
					_bubble(reply,false,not data.ok,data.get("folder",""))
					if not data.get("desktop",false):
						history.append({"user":last_chat,"reply":data.text,"ok":data.ok,"folder":data.get("folder","")})
					_notice(data.get("warning","Task finished locally." if data.ok else "Review required."),not data.ok or data.has("warning"))
					stage.react(data.emotion)
					floating.react(data.emotion)
					if data.has("speech"):
						_play(data.speech)
					elif continuous:
						_leave_loop()
				"listen":
					stage.react("curiosity")
					if continuous and not data.get("review",true):
						last_chat = data.text
						_bubble(data.text,true)
						_start_job("agent","conversation","Preparing a spoken reply…")
						bridge.send("agent",{"op":"conversation","id":active.id,"text":data.text,"speak":true,"lang":LANG[language]})
					else:
						_leave_loop()
						if mode=="chat":
							_hint(data.text)
						_notice("Review the transcript before sending. Speech recognition can make mistakes.")
				"sample":
					_play(data.speech)


func _capture_check() -> void:
	var out := OS.get_environment("BEAN_UI_CHECK")
	for n in 600:
		if load_state:
			break
		await get_tree().process_frame
	await get_tree().create_timer(0.65).timeout
	print("BEAN UI CHECK: ",load_state," / ",mode," / ",status.text)
	get_viewport().get_texture().get_image().save_png(out)
	get_tree().quit(0 if load_state else 2)
