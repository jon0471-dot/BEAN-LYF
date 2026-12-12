/** Trigger a local JSON download and keep its object URL alive through browser download dispatch. */
export function downloadJsonFile(filename: string, content: string): void {
  if (typeof filename !== "string" || !filename.trim()
    || typeof content !== "string") {
    throw new TypeError("invalid local JSON download");
  }
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
