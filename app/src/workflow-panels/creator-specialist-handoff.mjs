const id = "creator-specialist-handoff";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Specialist hand-off</strong><span>Prepare one clear creative brief</span></summary><div class="workflow-panel-body"><p class="workflow-panel-status">Build a copy-ready hand-off pack for RIISHE and the focused specialists. This prepares a brief; it does not invoke an AI service.</p><div class="workflow-panel-actions"><button type="button" data-handoff-compose>Build hand-off pack</button><button type="button" data-handoff-copy disabled>Copy pack</button></div><pre class="workflow-panel-status" data-handoff-output aria-live="polite">Your specialist hand-off will appear here.</pre></div></details>';
}
function mount(root, context) {
  const page = root.closest("#page-content") || document;
  const output = root.querySelector("[data-handoff-output]");
  const compose = root.querySelector("[data-handoff-compose]");
  const copy = root.querySelector("[data-handoff-copy]");
  if (!output || !compose || !copy) return;
  const read = (selector, fallback) => page.querySelector(selector)?.value?.trim() || fallback;
  compose.addEventListener("click", () => {
    const name = read("#creator-name", "Unnamed concept");
    const kind = read("#creator-kind", "creature");
    const description = read("#creator-description", "Description not supplied yet.");
    const text = [
      "BEAN LYF · SPECIALIST HAND-OFF",
      "Character: " + name,
      "Subject: " + kind,
      "Creative direction: " + description,
      "",
      "RIISHE · Preserve the user's intent, identify missing decisions and coordinate the work.",
      "LAXII · Prepare a consistent 2D character portrait and a small set of visual variations.",
      "GIFTZ · Define bounded companion behaviours and permission-safe interaction rules.",
      "JAZMII · Propose expressive, lightweight idle and reaction motion.",
      "NIIKI · Suggest optional effects only where they support the character.",
      "GANGZII · Propose a restrained voice and sound identity.",
      "",
      "Constraints: keep the character identity stable; do not invent user approvals; keep all assets local."
    ].join("\n");
    output.textContent = text;
    copy.disabled = false;
    context.notify("Specialist hand-off pack prepared locally.");
  });
  copy.addEventListener("click", async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard permission is unavailable");
      await navigator.clipboard.writeText(output.textContent || "");
      context.notify("Specialist hand-off copied.");
    } catch {
      context.notify("Select the prepared hand-off text and copy it manually.");
    }
  });
}
export default { id, title: "Specialist hand-off", pages: ["creator-studio"], render, mount };
