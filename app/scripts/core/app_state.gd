extends RefCounted
## Application state: navigation history and recent entities.
## Renderer-independent; the shell binds this to actual pages.
const MAX_HISTORY := 32
const MAX_RECENT := 8

var current_page := "home"
var history: Array[String] = []
var recent_entities: Array[String] = []

func navigate(page: String) -> void:
	if page == current_page:
		return
	history.append(current_page)
	if history.size() > MAX_HISTORY:
		history.pop_front()
	current_page = page

func back() -> String:
	if history.is_empty():
		return current_page
	current_page = history.pop_back()
	return current_page

func record_recent(entity_id: String) -> void:
	if recent_entities.has(entity_id):
		recent_entities.erase(entity_id)
	recent_entities.push_front(entity_id)
	while recent_entities.size() > MAX_RECENT:
		recent_entities.pop_back()

func clear() -> void:
	current_page = "home"
	history.clear()
	recent_entities.clear()
