import { imagePattern } from "./pet-art";

const sampleLimit = 128;
const grid = 8;
const maxBytes = 4 * 1024 * 1024;

export type VisualEvidence = {
  width: number;
  height: number;
  format: "png" | "gif";
  palette: string[];
  coverage: number;
  bounds: { width: number; height: number } | null;
  /** Normalized sample locations for comparing layouts, including opaque images. */
  samples: number[];
  note: string;
};

/** Analyze a single sampled raster. Spans and visible coverage are fractions of the canvas. */
export function inspectPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  format: VisualEvidence["format"] = "png",
): VisualEvidence {
  if (
    ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= sampleLimit) ||
    rgba.length !== width * height * 4
  )
    throw new Error("Invalid picture sample.");

  let left = width,
    top = height,
    right = -1,
    bottom = -1,
    visible = 0;
  // Count similar shades together, retaining an actual observed colour for each swatch.
  const colours = new Map<number, number>();
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3];
    if (!alpha) continue;
    const x = (i / 4) % width,
      y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    visible++;
    const rgb = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    colours.set(rgb, (colours.get(rgb) ?? 0) + alpha);
  }
  const groups = new Map<number, { weight: number; rgb: number }>();
  for (const [rgb, weight] of colours) {
    const key = rgb & 0xf0f0f0;
    const group = groups.get(key) ?? { weight: 0, rgb };
    group.weight += weight;
    const current = colours.get(group.rgb)!;
    if (weight > current || (weight === current && rgb < group.rgb)) group.rgb = rgb;
    groups.set(key, group);
  }
  const palette = [...groups.values()]
    .sort((a, b) => b.weight - a.weight || a.rgb - b.rgb)
    .slice(0, 6)
    .map(({ rgb }) => "#" + rgb.toString(16).padStart(6, "0"));
  const samples = Array.from({ length: grid * grid }, (_, cell) => {
    const x = Math.floor((((cell % grid) + 0.5) * width) / grid);
    const y = Math.floor(((Math.floor(cell / grid) + 0.5) * height) / grid);
    const i = (y * width + x) * 4;
    return rgba[i + 3] ? (rgba[i] << 24) | (rgba[i + 1] << 16) | (rgba[i + 2] << 8) | rgba[i + 3] : 0;
  });
  const coverage = visible / (width * height);
  const scope = format === "gif" ? "One GIF frame sampled." : "One PNG frame sampled.";
  const limits = !visible
    ? " No visible pixels sampled."
    : coverage === 1
      ? " No transparent outline detected."
      : "";
  return {
    width,
    height,
    format,
    palette,
    coverage,
    samples,
    bounds: visible ? { width: (right - left + 1) / width, height: (bottom - top + 1) / height } : null,
    note: scope + limits + " Identity, details and motion need review.",
  };
}

export async function inspectPicture(uri: string): Promise<VisualEvidence> {
  const encodedLength = uri.length - "data:image/png;base64,".length;
  const padding = uri.endsWith("==") ? 2 : uri.endsWith("=") ? 1 : 0;
  if ((encodedLength * 3) / 4 - padding > maxBytes || !imagePattern.test(uri)) {
    throw new Error("Inspection requires a local PNG or GIF up to 4 MiB.");
  }
  const image = new Image();
  image.src = uri;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  if (!width || !height || width > 2048 || height > 2048) throw new Error("Invalid picture dimensions.");
  const scale = Math.min(1, sampleLimit / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Pixel inspection is unavailable.");
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const sample = inspectPixels(
    data,
    canvas.width,
    canvas.height,
    uri.startsWith("data:image/gif;") ? "gif" : "png",
  );
  return { ...sample, width, height };
}

const percent = (n: number) => Math.round(100 * n) + "%";
const span = (v: VisualEvidence) =>
  v.bounds ? percent(v.bounds.width) + " × " + percent(v.bounds.height) : "none";
const size = (v: VisualEvidence) => v.width + " × " + v.height;
const swatches = (v: VisualEvidence) => v.palette.join(", ") || "none";

export function comparePictures(a: VisualEvidence, b: VisualEvidence): string {
  const changes: string[] = [];
  if (size(a) !== size(b)) changes.push("Canvas " + size(a) + " → " + size(b));
  if (span(a) !== span(b)) changes.push("Visible span " + span(a) + " → " + span(b));
  if (percent(a.coverage) !== percent(b.coverage)) {
    changes.push("Visible area " + percent(a.coverage) + " → " + percent(b.coverage));
  }
  if (swatches(a) !== swatches(b)) changes.push("Dominant colours " + swatches(a) + " → " + swatches(b));
  const changed = a.samples.filter((value, i) => value !== b.samples[i]).length;
  if (changed) changes.push(changed + " of " + a.samples.length + " grid points differ");
  const summary = changes.length ? changes.join(". ") : "No difference detected in these measurements";
  const frame = a.format === "gif" || b.format === "gif" ? " Only one frame per image was sampled." : "";
  return summary + "." + frame + " Identity, details and motion need review.";
}
