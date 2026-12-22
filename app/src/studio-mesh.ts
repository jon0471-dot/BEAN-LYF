// Low-poly Y-up OBJ with the optional vertex RGB extension.
export function mesh(config: Record<string, string>): string {
  const dragon = config.studioDragon === "yes";
  const body = config.skin || "#9774cd",
    gold = "#e2c990";
  const lines = ["o Companion"];
  let n = 0;
  function part(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color = body,
    dx = 0,
    dz = 0,
    taper = false,
  ) {
    const rgb = (/^#[a-f0-9]{6}$/i.test(color) ? color : "#d6b77a")
      .slice(1)
      .match(/../g)!
      .map((c) => (parseInt(c, 16) / 255).toFixed(3))
      .join(" ");
    const base = n;
    // Two poles and five rings. Offset the top for horns and tapered limbs.
    for (let j = 0; j <= 6; j++) {
      const t = (j * Math.PI) / 6,
        a = (1 - Math.cos(t)) / 2;
      const radius = Math.sin(t) * (taper ? 1 - a : 1);
      for (let i = 0; i < (j === 0 || j === 6 ? 1 : 10); i++) {
        const b = (i * Math.PI) / 5;
        const p = [
          x + a * dx + w * radius * Math.cos(b),
          y - h * Math.cos(t),
          z + a * dz + d * radius * Math.sin(b),
        ];
        lines.push("v " + p.map((v) => v.toFixed(5)).join(" ") + " " + rgb);
        n++;
      }
    }
    for (let i = 0; i < 10; i++) {
      const a = base + 2 + i,
        b = base + 2 + ((i + 1) % 10);
      lines.push(`f ${base + 1} ${a} ${b}`, `f ${n} ${b + 40} ${a + 40}`);
      for (let j = 0; j < 40; j += 10) {
        const u = a + j,
          v = b + j;
        lines.push(`f ${u} ${u + 10} ${v}`, `f ${v} ${u + 10} ${v + 10}`);
      }
    }
  }
  part(0, -0.25, 0, 0.63, 0.76, 0.53);
  part(0, -0.35, 0.31, 0.46, 0.55, 0.27, gold);
  part(0, 0.61, 0.14, 0.77, 0.64, 0.67);
  if (dragon) {
    part(0, 0.42, 0.68, 0.44, 0.24, 0.34);
    part(0, -0.58, -0.27, 0.56, 0.34, 0.59, body, 0.63, -1.29, true);
  }
  for (const s of [-1, 1]) {
    part(0.32 * s, 1.26, 0.02, 0.29, 0.35, 0.25, dragon ? gold : body, 0.28 * s, -0.14, true);
    part(0.29 * s, 0.71, 0.728, 0.119, 0.17, 0.09, config.eyeColor || "#182022");
    part(0.29 * s - 0.025, 0.78, 0.802, 0.034, 0.045, 0.026, "#ffffff");
    part(0.38 * s, -0.87, 0.24, 0.27, 0.22, 0.36);
    part(0.56 * s, -0.21, 0.17, 0.15, 0.33, 0.16);
    if (dragon) {
      part(0.44 * s, 0.24, -0.29, 0.48, 0.48, 0.18, body, 0.91 * s, -0.34, true);
      part(0.51 * s, -0.06, -0.31, 0.59, 0.32, 0.15, body, 0.97 * s, -0.31, true);
      part(0.17 * s, 0.48, 0.994, 0.043, 0.039, 0.03, "#252125");
    }
  }
  return lines.join("\n") + "\n";
}

// Only the triangle subset emitted above is supported.
export function inspectMesh(canvas: HTMLCanvasElement, obj: string): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const points: number[][] = [[]],
    faces: number[][] = [];
  for (const line of obj.split("\n")) {
    const [kind, ...values] = line.split(" ");
    if (kind === "v") points.push(values.map(Number));
    if (kind === "f") faces.push(values.map(Number));
  }
  canvas.style.touchAction = "none";
  let yaw = -0.44,
    pitch = 0.15;
  function draw() {
    const c = ctx!;
    const { width: w, height: h } = canvas;
    const scale = Math.min(w, h) / 3.6;
    c.clearRect(0, 0, w, h);
    const vertices = points.map(([x, y, z, ...rgb]) => {
      const a = x * Math.cos(yaw) + z * Math.sin(yaw),
        b = z * Math.cos(yaw) - x * Math.sin(yaw);
      return [a, y * Math.cos(pitch) - b * Math.sin(pitch), b * Math.cos(pitch) + y * Math.sin(pitch), ...rgb];
    });
    const depth = (f: number[]) => f.reduce((v, i) => v + vertices[i][2], 0);
    faces.sort((a, b) => depth(a) - depth(b));
    for (const f of faces) {
      const [p, q, r] = f.map((i) => vertices[i]);
      const u = q.map((v, i) => v - p[i]),
        v = r.map((a, i) => a - p[i]);
      const z = u[0] * v[1] - u[1] * v[0];
      if (z <= 0) continue;
      const x = u[1] * v[2] - u[2] * v[1],
        y = u[2] * v[0] - u[0] * v[2];
      const light = 0.57 + 0.56 * Math.max(0, (-0.4 * x + 0.6 * y + 0.69 * z) / Math.hypot(x, y, z));
      c.fillStyle = c.strokeStyle =
        "rgb(" +
        p
          .slice(3)
          .map((a) => Math.round(255 * a * light))
          .join(",") +
        ")";
      c.beginPath();
      for (const point of [p, q, r]) c.lineTo(w / 2 + scale * point[0], h / 2 - scale * point[1]);
      c.closePath();
      c.lineWidth = 0.6;
      c.fill();
      c.stroke();
    }
  }
  canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    yaw += e.movementX * 0.016;
    pitch = Math.max(-1.5, Math.min(1.5, pitch + e.movementY * 0.016));
    draw();
  };
  draw();
}
