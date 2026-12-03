extends RefCounted
## Forward-only replay of a validated approval intent. Never compensates by
## deleting an approved creature; conflicts remain available for owner repair.
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
var app
var journal
var _creature_claimed := false
var _claimed_creature := ""

func _init(owner, ledger) -> void:
	app = owner
	journal = ledger

func _same(left: Variant, right: Variant) -> bool:
	return JSON.stringify(JSON.parse_string(JSON.stringify(left))) == JSON.stringify(JSON.parse_string(JSON.stringify(right)))

func _block(entry: Dictionary, message: String, conflict: bool = false) -> Dictionary:
	var updated: Dictionary = journal.mark(entry, "", "REPAIR_REQUIRED" if conflict else "RECONCILING", message)
	if _creature_claimed:
		journal.release_creature_claim(_claimed_creature)
		_creature_claimed = false
	return {"error": "Approval %s: %s" % [str(entry.operation_id), message],
		"state": str(updated.get("state", "REPAIR_REQUIRED"))}

func _step(entry: Dictionary, label: String) -> Dictionary:
	return journal.mark(entry, label)

func resume(entry: Dictionary) -> Dictionary:
	if not entry.get("error", "").is_empty():
		return {"error": str(entry.error)}
	if str(entry.get("state", "")) == "REPAIR_REQUIRED" and str(entry.get("plan", {}).get("conflict", "")) == "stale_creature_revision":
		return {"error": "Approval revision conflict requires explicit owner resolution; preserved operation " + str(entry.operation_id), "state": "REPAIR_REQUIRED"}
	var claim_error: String = journal.claim(str(entry.draft_id), int(entry.draft_revision))
	if not claim_error.is_empty():
		return {"error": "Approval is owned or requires repair: " + claim_error}
	var plan: Dictionary = entry.plan
	if not plan.has_all(["forge_blueprint", "profile", "target_environment", "target_revision", "old_environment", "old_revision", "forge_revision", "typed_revision", "life_revision", "draft_prompt"]):
		return _block(entry, "Immutable plan is incomplete.", true)
	var creature_id := str(entry.creature_id)
	var target: Dictionary = plan.target_environment
	var target_id := str(target.get("id", ""))
	if not Blueprint.valid_id(creature_id) or not Blueprint.valid_id(target_id):
		return _block(entry, "Plan contains an invalid creature or target habitat ID.", true)
	if str(plan.forge_blueprint.get("id", "")) != creature_id or str(plan.profile.get("creature_id", "")) != creature_id or str(plan.profile.get("simulation", {}).get("environment_id", "")) != target_id:
		return _block(entry, "Approval plan Forge/Life Core/habitat identity conflicts with immutable intent.", true)
	var placements: Array = target.get("placements", []).filter(func(p: Dictionary) -> bool: return str(p.get("creature_id", "")) == creature_id)
	if placements.size() != 1:
		return _block(entry, "Approval plan must contain exactly one target placement.", true)
	var old_plan: Dictionary = plan.old_environment
	if not old_plan.is_empty() and (str(old_plan.get("id", "")) == target_id or old_plan.get("placements", []).any(func(p: Dictionary) -> bool: return str(p.get("creature_id", "")) == creature_id)):
		return _block(entry, "Approval plan old habitat references a duplicate or same target placement.", true)
	var draft_before: Dictionary = app.imagination_draft_store.load_latest(str(entry.draft_id))
	if not draft_before.get("error", "").is_empty():
		return _block(entry, "Studio draft is missing or unreadable before reconciliation: " + str(draft_before.error), true)
	var base_revision := int(entry.draft_revision)
	if int(plan.typed_revision) > 0 and int(draft_before.snapshot.get("base_creature_revision", -1)) != int(plan.typed_revision):
		return _block(entry, "Draft base creature revision conflicts with immutable operation; preserve both drafts.", true)
	if int(draft_before.revision) not in [base_revision, base_revision + 1]:
		return _block(entry, "Studio draft advanced beyond the approved revision; preserve for owner repair.", true)
	if int(draft_before.revision) == base_revision and (str(draft_before.snapshot.get("approved_creature_id", "")) not in ["", creature_id if int(plan.typed_revision) > 0 else ""] or not _same(draft_before.snapshot.blueprint.get("body", {}), entry.blueprint.body)):
		return _block(entry, "Studio draft changed before approval reconciliation; preserve newer draft.", true)
	if int(draft_before.revision) == base_revision + 1 and (str(draft_before.snapshot.get("approved_creature_id", "")) != creature_id or not _same(draft_before.snapshot.blueprint, entry.blueprint)):
		return _block(entry, "Studio draft link conflicts with approved intent; preserve newer revision.", true)
	if int(plan.typed_revision) > 0:
		# Same-filesystem atomic claim serializes *different draft IDs* for the
		# same creature. Held through local projection and remote acknowledgement.
		var creature_claim: String = journal.claim_creature(creature_id)
		if not creature_claim.is_empty():
			return {"error": "Creature revision is owned by another approval; preserve draft: " + creature_claim}
		_creature_claimed = true
		_claimed_creature = creature_id
		var latest_typed: Dictionary = Catalog.load_creature(creature_id)
		if not latest_typed.get("error", "").is_empty() or int(latest_typed.revision) not in [int(plan.typed_revision), int(plan.typed_revision) + 1]:
			return _block(entry, "Canonical creature revision changed before locked approval; resolve conflicting draft explicitly.", true)
	var saved_forge: Dictionary = app.repo.load_creature(creature_id)
	var forge_base := int(plan.forge_revision)
	if saved_forge.get("error", "").is_empty():
		if int(saved_forge.revision) == forge_base and forge_base > 0:
			saved_forge = app.repo.save_creature(plan.forge_blueprint, forge_base)
			if not saved_forge.get("error", "").is_empty():
				return _block(entry, "Forge revision save pending: " + str(saved_forge.error))
		elif int(saved_forge.revision) != forge_base + 1 or not _same(saved_forge.blueprint, plan.forge_blueprint):
			return _block(entry, "Forge revision or projection conflicts with immutable intent.", true)
	elif forge_base == 0 and str(saved_forge.error) in ["Creature folder unavailable.", "No snapshots available."]:
		saved_forge = app.repo.save_creature(plan.forge_blueprint, forge_base)
		if not saved_forge.get("error", "").is_empty():
			return _block(entry, "Forge save could not be verified: " + str(saved_forge.error))
	else:
		return _block(entry, "Forge snapshot is missing or unreadable: " + str(saved_forge.error), true)
	entry = _step(entry, "forge_snapshot")
	if not entry.get("error", "").is_empty(): return entry

	var typed: Dictionary = Catalog.load_creature(creature_id)
	var typed_base := int(plan.typed_revision)
	if typed.get("error", "").is_empty():
		if int(typed.revision) == typed_base and typed_base > 0:
			typed = Catalog.save_creature(entry.blueprint, plan.profile, typed_base)
			if not typed.get("error", "").is_empty():
				return _block(entry, "Canonical revision/index is pending: " + str(typed.error))
		elif int(typed.revision) != typed_base + 1 or not _same(typed.blueprint, entry.blueprint):
			return _block(entry, "Canonical archive revision or blueprint conflicts with immutable intent.", true)
	elif typed_base == 0 and str(typed.error) == "Creature not found.":
		typed = Catalog.save_creature(entry.blueprint, plan.profile, typed_base)
		if not typed.get("error", "").is_empty():
			return _block(entry, "Canonical write/index is pending: " + str(typed.error))
	else:
		return _block(entry, "Canonical archive cannot be safely replayed: " + str(typed.error), true)
	entry = _step(entry, "typed_archive")
	if not entry.get("error", "").is_empty(): return entry
	var index_error: String = Catalog.ensure_index(creature_id)
	if not index_error.is_empty():
		return _block(entry, "Catalog index needs review: " + index_error, true)
	entry = _step(entry, "catalog_index")
	if not entry.get("error", "").is_empty(): return entry

	var environment: Dictionary = app.repo.environments.load_latest(target_id)
	var target_base := int(plan.target_revision)
	if environment.get("error", "").is_empty():
		if int(environment.revision) == target_base + 1 and _same(environment.environment, target):
			pass
		elif int(environment.revision) == target_base and target_base > 0:
			var saved_target: Dictionary = app.repo.environments.save(target, target_base)
			if not saved_target.get("error", "").is_empty():
				return _block(entry, "Target habitat save pending: " + str(saved_target.error))
		else:
			return _block(entry, "Target habitat revision or contents conflict with intent.", true)
	elif target_base == 0 and str(environment.error) in ["Environment folder unavailable.", "No snapshots available."]:
		var created: Dictionary = app.repo.environments.save(target, 0)
		if not created.get("error", "").is_empty():
			return _block(entry, "Target habitat creation pending: " + str(created.error))
	else:
		return _block(entry, "Target habitat is unreadable: " + str(environment.error), true)
	entry = _step(entry, "target_habitat")
	if not entry.get("error", "").is_empty(): return entry

	var life: Dictionary = app.repo.get_life_profile(creature_id)
	var life_base := int(plan.life_revision)
	if not life.get("error", "").is_empty():
		return _block(entry, "Life Core profile cannot be inspected: " + str(life.error), true)
	if int(life.revision) == life_base + 1:
		if not _same(life.profile, plan.profile):
			return _block(entry, "Life Core profile conflicts with approved snapshot.", true)
	elif int(life.revision) == life_base:
		var saved_life: Dictionary = app.repo.save_life_profile(plan.profile, life_base)
		if not saved_life.get("error", "").is_empty():
			return _block(entry, "Life Core persistence pending: " + str(saved_life.error))
	else:
		return _block(entry, "Life Core revision advanced beyond approved intent.", true)
	entry = _step(entry, "life_profile")
	if not entry.get("error", "").is_empty(): return entry

	var old: Dictionary = plan.old_environment
	if not old.is_empty():
		var old_id := str(old.get("id", ""))
		var old_saved: Dictionary = app.repo.environments.load_latest(old_id)
		var old_base := int(plan.old_revision)
		if not old_saved.get("error", "").is_empty():
			return _block(entry, "Previous habitat cannot be inspected: " + str(old_saved.error), true)
		if int(old_saved.revision) == old_base + 1:
			if not _same(old_saved.environment, old):
				return _block(entry, "Previous habitat contents conflict with detach intent.", true)
		elif int(old_saved.revision) == old_base:
			var detached: Dictionary = app.repo.environments.save(old, old_base)
			if not detached.get("error", "").is_empty():
				return _block(entry, "Previous habitat detach pending: " + str(detached.error))
		else:
			return _block(entry, "Previous habitat revision conflicts with detach intent.", true)
	entry = _step(entry, "old_habitat_detached")
	if not entry.get("error", "").is_empty(): return entry

	# The event ID is allocated with the immutable intent, not with each retry.
	var outbox = app.creature_brain_client
	var event_id := str(entry.outbox_event_id)
	var snapshot: Dictionary = outbox._read_outbox(outbox._outbox_path(creature_id), creature_id)
	if snapshot.has("error"):
		return _block(entry, "Outbox is unreadable: " + str(snapshot.error), true)
	if not entry.steps.has("outbox_enqueued"):
		var queued: Dictionary = outbox.queue_snapshot(plan.profile, life_base + 1, event_id)
		if queued.get("status") != "queued":
			return _block(entry, "Outbox enqueue pending: " + str(queued.get("error", "unknown")))
		entry = journal.mark_delivery(entry, "EVENT_COMMITTED")
		if not entry.get("error", "").is_empty(): return entry
		entry = _step(entry, "outbox_enqueued")
		if not entry.get("error", "").is_empty(): return entry

	var draft_id := str(entry.draft_id)
	var draft_revision := int(entry.draft_revision)
	var draft: Dictionary = app.imagination_draft_store.load_latest(draft_id)
	if not draft.get("error", "").is_empty():
		return _block(entry, "Studio draft is missing or unreadable: " + str(draft.error), true)
	if int(draft.revision) == draft_revision + 1 and str(draft.snapshot.get("approved_creature_id", "")) == creature_id and _same(draft.snapshot.blueprint, entry.blueprint):
		pass
	elif int(draft.revision) == draft_revision and _same(draft.snapshot.blueprint.get("body", {}), entry.blueprint.body):
		var linked: Dictionary = app.imagination_draft_store.save_draft(draft_id, entry.blueprint, str(plan.draft_prompt), draft_revision, creature_id)
		if not linked.get("error", "").is_empty():
			return _block(entry, "Studio draft link pending: " + str(linked.error))
	else:
		return _block(entry, "Studio draft changed or link conflicts with immutable approval.", true)
	entry = _step(entry, "studio_draft_link")
	if not entry.get("error", "").is_empty(): return entry
	entry = journal.mark(entry, "", "SYNC_PENDING")
	if not entry.get("error", "").is_empty(): return entry
	app.call_deferred("_flush_approval_outbox", draft_id, draft_revision)
	return {"error": "", "creature_id": creature_id, "blueprint_revision": typed_base + 1,
		"life_revision": life_base + 1, "habitat_id": target_id, "pending_sync": true,
		"operation_id": str(entry.operation_id)}
