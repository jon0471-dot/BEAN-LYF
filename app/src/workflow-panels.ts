/// <reference types="vite/client" />
import "./workflow-panels.css";
export type WorkflowPanelContext = { page: string; notify: (message: string) => void; };
export type WorkflowPanel = {
  id: string; title: string; pages: readonly string[]; render: () => string;
  mount?: (root: HTMLElement, context: WorkflowPanelContext) => void;
};
type WorkflowPanelModule = { default: WorkflowPanel };
const allowedPages = new Set(["creator-studio", "my-characters", "gallery", "pet-home"]);
const loaded = import.meta.glob<WorkflowPanelModule>("./workflow-panels/*.mjs", { eager: true });
const panels = Object.values(loaded).map((module) => module.default)
  .filter((panel) => panel && /^[a-z0-9-]{3,64}$/.test(panel.id)
    && typeof panel.title === "string" && Array.isArray(panel.pages)
    && panel.pages.length > 0 && panel.pages.every((page) => allowedPages.has(page))
    && typeof panel.render === "function")
  .sort((left, right) => left.id.localeCompare(right.id));
export function mountWorkflowPanels(root: HTMLElement, page: string, notify: (message: string) => void): void {
  const matches = panels.filter((panel) => panel.pages.includes(page));
  if (!matches.length) return;
  const stack = document.createElement("section");
  stack.className = "workflow-panel-stack";
  stack.setAttribute("aria-label", "Additional workflow tools");
  for (const panel of matches) {
    const slot = document.createElement("div");
    slot.className = "workflow-panel-slot";
    slot.dataset.workflowPanel = panel.id;
    try { slot.innerHTML = panel.render(); }
    catch (error) { slot.textContent = panel.title + " could not be displayed: " + String(error); }
    stack.append(slot);
  }
  root.append(stack);
  for (const panel of matches) {
    const slot = Array.from(stack.querySelectorAll<HTMLElement>("[data-workflow-panel]"))
      .find((element) => element.dataset.workflowPanel === panel.id);
    if (!slot || !panel.mount) continue;
    try { panel.mount(slot, { page, notify }); }
    catch (error) { notify(panel.title + " could not start: " + String(error)); }
  }
}
