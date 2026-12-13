import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "creator-art-direction";
const moods = ["storybook", "soft pastel", "paper cut-out", "felt miniature", "cel shaded", "watercolour"];
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>LAXII art direction</strong><span>Draft a consistent 2D visual brief</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Visual mood<select data-art-mood>' + moods.map((m) => '<option value="' + m + '">' + m + '</option>').join("") + '</select></label><div class="workflow-panel-actions"><button type="button" data-art-build>Build art direction</button><button type="button" data-art-copy disabled>Copy text</button></div><pre class="workflow-panel-status" data-art-output>Choose a mood to begin.</pre></div></details>';
}
function mount(root, context) {
  const page = root.closest("#page-content") || document;
  const select = root.querySelector("[data-art-mood]");
  const output = root.querySelector("[data-art-output]");
  const build = root.querySelector("[data-art-build]");
  const copy = root.querySelector("[data-art-copy]");
  if (!select || !output || !build || !copy) return;
  const saved = readWorkflowPanelState(id, {});
  if (moods.includes(saved.mood)) select.value = saved.mood;
  build.addEventListener("click", () => {
    const name = page.querySelector("#creator-name")?.value?.trim() || "unnamed companion";
    const kind = page.querySelector("#creator-kind")?.value || "creature";
    const description = page.querySelector("#creator-description")?.value?.trim() || "No appearance description supplied.";
    const mood = select.value;
    const prompt = [
      "Create a 2D character portrait for " + name + " (" + kind + ").",
      "Visual mood: " + mood + ".",
      "Appearance and identity: " + description,
      "Keep a clear silhouette, readable facial expression, controlled palette and consistent proportions.",
      "Do not add text, logos, extra characters or unrequested accessories."
    ].join("\n");
    output.textContent = prompt;
    copy.disabled = false;
    writeWorkflowPanelState(id, { mood });
    context.notify("LAXII art direction drafted locally; no model was called.");
  });
  copy.addEventListener("click", async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(output.textContent || "");
      context.notify("Art direction copied.");
    } catch { context.notify("Select the art direction text and copy it manually."); }
  });
}
export default { id, title: "LAXII art direction", pages: ["creator-studio"], render, mount };
