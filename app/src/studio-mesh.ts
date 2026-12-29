type Config = Record<string, string>;
type Bone = {
  name: string;
  pivot: number[];
  axis: 0 | 1 | 2;
  angle: (sin: number, cos: number) => number;
};

// The torso translates, with each other joint pivoting in torso space.
// One rotation axis per joint lets the preview and glTF share the same angles.
function skeleton(config: Config) {
  const dragon = config.studioDragon === "yes";
  const periods = { idle: 2.6, sleep: 4, walk: 1, run: 0.56, fly: 0.86, jump: 1.3, dance: 1.2 };
  const motion = Object.hasOwn(periods, config.motion) ? (config.motion as keyof typeof periods) : "idle";
  const period = periods[motion] / Math.min(3, Math.max(0.3, Number(config.speed) || 1));
  const fly = motion === "fly",
    dance = motion === "dance",
    jump = motion === "jump",
    sleep = motion === "sleep";
  const stride = motion === "run" ? 0.85 : motion === "walk" ? 0.56 : 0;
  const bones: Bone[] = [];
  function joint(name: string, pivot: number[], axis: Bone["axis"], angle: Bone["angle"]) {
    return bones.push({ name, pivot, axis, angle }) - 1;
  }
  const torso = joint("Torso", [0, 0, 0], 0, () => 0);
  const head = joint("Head", [0, 0.26, 0.13], dance ? 2 : 0, (s, c) =>
    sleep ? 0.32 + 0.04 * s : dance ? -0.22 * s : fly ? -0.12 + 0.09 * c : 0.09 * s,
  );
  const tail = dragon ? joint("Tail", [0, -0.65, -0.34], 1, (_, c) => (sleep ? 0.08 : 0.38) * c) : -1;
  const sides = [-1, 1].map((side) => {
    const suffix = side === 1 ? ".L" : ".R";
    const arm = joint("Arm" + suffix, [0.56 * side, 0.04, 0.17], dance || jump || fly ? 2 : 0, (s, c) =>
      dance ? side * 1.3 + 0.85 * s : jump || fly ? side * (0.65 - 0.55 * c) : side * (stride || 0.1) * s,
    );
    const foot = joint("Foot" + suffix, [0.36 * side, -0.71, 0.15], 0, (s, c) =>
      fly ? 0.58 + 0.13 * s : jump ? 0.24 * (1 - c) : -side * (dance ? 0.5 : stride) * s,
    );
    const wing = dragon
      ? joint("Wing" + suffix, [0.46 * side, -0.08, -0.32], 2, (s) => side * (fly ? 0.9 : 0.12) * s)
      : -1;
    return { side, arm, foot, wing };
  });
  function pose(phase: number) {
    const t = 2 * Math.PI * phase;
    const s = Math.sin(t),
      c = Math.cos(t);
    let lift = 0.034 * s;
    if (jump) lift = 0.26 * (1 - c) - 0.08 * s * s;
    if (stride || dance) lift = (stride || 0.9) * 0.16 * s * s;
    if (fly) lift = 0.12 * c;
    if (sleep) lift = -0.08 + 0.018 * s;
    return { offset: [dance ? 0.16 * s : 0, lift, 0], angles: bones.map((bone) => bone.angle(s, c)) };
  }
  return { bones, torso, head, tail, sides, motion, period, pose };
}

function geometry(config: Config, obj?: string[], live = false) {
  const rig = skeleton(config);
  const { torso, head, tail, sides } = rig;
  const points: number[][] = [],
    faces: number[][] = [],
    joints: number[] = [];
  const dragon = config.studioDragon === "yes";
  const eyes = new Set<number>();
  const body = config.skin || "#9774cd",
    gold = "#e2c990";

  function part(
    joint: number,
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
      .map((c) => parseInt(c, 16) / 255);
    const base = points.length;
    const firstFace = faces.length;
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
        points.push([...p, ...rgb]);
        joints.push(joint);
        obj?.push("v " + p.map((v) => v.toFixed(5)).join(" ") + " " + rgb.map((v) => v.toFixed(3)).join(" "));
      }
    }
    for (let i = 0; i < 10; i++) {
      const a = base + 1 + i,
        b = base + 1 + ((i + 1) % 10);
      faces.push([base, a, b], [points.length - 1, b + 40, a + 40]);
      for (let j = 0; j < 40; j += 10) {
        const u = a + j,
          v = b + j;
        faces.push([u, u + 10, v], [v, u + 10, v + 10]);
      }
    }
    if (obj) {
      for (let f = firstFace; f < faces.length; f++) obj.push("f " + faces[f].map((v) => v + 1).join(" "));
    }
  }
  part(torso, 0, -0.25, 0, 0.63, 0.76, 0.53);
  part(torso, 0, -0.35, 0.31, 0.46, 0.55, 0.27, gold);
  part(head, 0, 0.61, 0.14, 0.77, 0.64, 0.67);
  if (dragon) {
    part(head, 0, 0.42, 0.68, 0.44, 0.24, 0.34);
    part(tail, 0, -0.58, -0.27, 0.56, 0.34, 0.59, body, 0.63, -1.29, true);
  }
  for (const { side: s, arm, foot, wing } of sides) {
    part(head, 0.32 * s, 1.26, 0.02, 0.29, 0.35, 0.25, dragon ? gold : body, 0.28 * s, -0.14, true);
    const eye = points.length;
    part(head, 0.29 * s, 0.71, 0.728, 0.119, 0.17, 0.09, config.eyeColor || "#182022");
    part(head, 0.29 * s - 0.025, 0.78, 0.802, 0.034, 0.045, 0.026, "#ffffff");
    if (live) for (let i = eye; i < points.length; i++) eyes.add(i);
    part(foot, 0.38 * s, -0.87, 0.24, 0.27, 0.22, 0.36);
    part(arm, 0.56 * s, -0.21, 0.17, 0.15, 0.33, 0.16);
    if (dragon) {
      part(wing, 0.44 * s, 0.24, -0.29, 0.48, 0.48, 0.18, body, 0.91 * s, -0.34, true);
      part(wing, 0.51 * s, -0.06, -0.31, 0.59, 0.32, 0.15, body, 0.97 * s, -0.31, true);
      part(head, 0.17 * s, 0.48, 0.994, 0.043, 0.039, 0.03, "#252125");
    }
  }
  const mouth = points.length;
  if (live) part(head, 0, dragon ? 0.36 : 0.42, dragon ? 1.003 : 0.778, 0.142, 0.019, 0.024, "#4c2233");
  return { points, faces, joints, rig, eyes, mouth };
}

// Low-poly Y-up OBJ with the optional vertex RGB extension.
export function mesh(config: Config): string {
  const lines = ["o Companion"];
  geometry(config, lines);
  return lines.join("\n") + "\n";
}

// Embed one portable glTF buffer, aligned for typed array readers on every view.
export function riggedGltf(config: Config, live = false): string {
  const { points, faces, joints, rig, eyes, mouth } = geometry(config, undefined, live);
  const { bones } = rig;
  const bytes: number[] = [];
  const bufferViews: object[] = [],
    accessors: object[] = [];
  const sizes = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };
  function accessor(
    data: Float32Array | Uint16Array | Uint8Array,
    type: keyof typeof sizes,
    { bounds, target }: { bounds?: boolean; target?: 34962 | 34963 } = {},
  ) {
    const size = sizes[type];
    while (bytes.length % 4) bytes.push(0);
    const bufferView =
      bufferViews.push({ buffer: 0, target, byteOffset: bytes.length, byteLength: data.byteLength }) - 1;
    for (const b of new Uint8Array(data.buffer, data.byteOffset, data.byteLength)) bytes.push(b);
    const componentType = data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5121;
    const range = bounds ? { min: Array(size).fill(Infinity), max: Array(size).fill(-Infinity) } : undefined;
    if (range)
      data.forEach((x, i) => {
        const k = i % size;
        range.min[k] = Math.min(range.min[k], x);
        range.max[k] = Math.max(range.max[k], x);
      });
    return accessors.push({ bufferView, componentType, type, count: data.length / size, ...range }) - 1;
  }
  // glTF vertex colors use linear light. OBJ and the canvas use sRGB.
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const attributes = {
    POSITION: accessor(new Float32Array(points.flatMap((p) => p.slice(0, 3))), "VEC3", {
      target: 34962,
      bounds: true,
    }),
    COLOR_0: accessor(new Float32Array(points.flatMap((p) => p.slice(3).map(linear))), "VEC3", { target: 34962 }),
    JOINTS_0: accessor(new Uint8Array(joints.flatMap((j) => [j, 0, 0, 0])), "VEC4", { target: 34962 }),
    WEIGHTS_0: accessor(new Float32Array(joints.flatMap(() => [1, 0, 0, 0])), "VEC4", { target: 34962 }),
  };
  const indices = accessor(new Uint16Array(faces.flat()), "SCALAR", { target: 34963 });
  // Runtime morphs are deltas in bind space. Keep the studio export and its
  // byte-for-byte verification independent of the extra live expression tracks.
  const targets = live ? ["blink", "jawOpen", "smile", "scowl"].map(name => ({
    POSITION: accessor(new Float32Array(points.flatMap(([x, y, z], i) => {
      if (eyes.has(i)) {
        if (name === "blink") return [0, (0.71 - y) * 0.93, z > 0.815 ? -0.06 : 0];
        if (name === "scowl") return [0, (Math.abs(x) - 0.29) * 0.58, 0];
      }
      if (i >= mouth) {
        if (name === "jawOpen") return [0, (y - (config.studioDragon === "yes" ? 0.36 : 0.42)) * 4 - 0.038, 0];
        if (name === "smile") return [0, 2.45 * x * x, 0];
      }
      return [0, 0, 0];
    })), "VEC3", { bounds: true, target: 34962 }),
  })) : undefined;
  const jointNodes = bones.map((_, i) => i + 1);
  const nodes = [
    { name: "Companion", mesh: 0, skin: 0 },
    ...bones.map(({ name, pivot }, i) => ({
      name,
      translation: pivot,
      children: i === 0 ? jointNodes.slice(1) : undefined,
    })),
  ];
  // Bind-pose joint transforms are pure translations from the torso origin.
  const matrices = bones.flatMap(({ pivot: [x, y, z] }) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1]);
  const inverseBindMatrices = accessor(new Float32Array(matrices), "MAT4");
  const animation = ({ bones, motion, period, pose }: typeof rig) => {
    const steps = 24;
    const frames = Array.from({ length: steps + 1 }, (_, i) => pose((i % steps) / steps));
    const input = accessor(new Float32Array(frames.map((_, i) => (period * i) / steps)), "SCALAR", {
      bounds: true,
    });
    const channels = bones.map((_, i) => ({
      sampler: i,
      target: { node: jointNodes[i], path: i === 0 ? "translation" : "rotation" },
    }));
    const samplers = bones.map(({ axis }, i) => {
      const values = frames.flatMap(({ offset, angles }) => {
        if (i === 0) return offset;
        const half = angles[i] / 2;
        const rotation = [0, 0, 0, Math.cos(half)];
        rotation[axis] = Math.sin(half);
        return rotation;
      });
      const output = accessor(new Float32Array(values), i === 0 ? "VEC3" : "VEC4");
      return { input, output, interpolation: "LINEAR" };
    });
    return { name: motion, channels, samplers };
  };
  const animations = live && rig.motion !== "idle"
    ? [animation(skeleton({ ...config, motion: "idle" })), animation(rig)]
    : !live && config.staticRig === "yes" ? undefined : [animation(rig)];
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.slice(i, i + 8192));
  return JSON.stringify({
    asset: { version: "2.0", generator: "BEAN LYF Studio · NIIKI" },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes,
    meshes: [{
      primitives: [{ attributes, indices, material: 0, targets }],
      extras: live ? { targetNames: ["blink", "jawOpen", "smile", "scowl"] } : undefined,
    }],
    materials: [{ pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.8 } }],
    skins: [{ joints: jointNodes, skeleton: 1, inverseBindMatrices }],
    animations,
    accessors,
    bufferViews,
    buffers: [{ byteLength: bytes.length, uri: "data:application/octet-stream;base64," + btoa(binary) }],
  });
}

const active = new WeakMap<HTMLCanvasElement, number>();

// Only the triangle subset emitted above is supported.
export function inspectMesh(canvas: HTMLCanvasElement, obj: string, config?: Config): void {
  const pending = active.get(canvas);
  if (pending !== undefined) {
    cancelAnimationFrame(pending);
    active.delete(canvas);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const points: number[][] = [],
    faces: { indices: number[]; depth: number }[] = [];
  for (const line of obj.split("\n")) {
    const [kind, ...values] = line.split(" ");
    if (kind === "v") points.push(values.map(Number));
    if (kind === "f") faces.push({ indices: values.map((v) => Number(v) - 1), depth: 0 });
  }
  const model = config?.rig === "yes" ? geometry(config) : undefined;
  const binding =
    config?.staticRig !== "yes" && model?.joints.length === points.length
      ? { rig: model.rig, joints: model.joints }
      : undefined;
  canvas.style.touchAction = "none";
  let yaw = -0.44,
    pitch = 0.15,
    elapsed = 0;
  const vertices = points.map((p) => p.slice());
  function draw() {
    const c = ctx!;
    const { width: w, height: h } = canvas;
    const scale = Math.min(w, h) / (binding ? 4 : 3.6);
    c.clearRect(0, 0, w, h);
    const pose = binding?.rig.pose((elapsed / 1000 / binding.rig.period) % 1);
    const rotations = pose?.angles.map((angle) => [Math.cos(angle), Math.sin(angle)]);
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    points.forEach((p, i) => {
      const v = vertices[i];
      if (binding && pose && rotations) {
        const joint = binding.joints[i];
        const { pivot, axis } = binding.rig.bones[joint];
        const [cos, sin] = rotations[joint];
        const u = (axis + 1) % 3,
          w = (axis + 2) % 3;
        const a = p[u] - pivot[u],
          b = p[w] - pivot[w];
        v[axis] = p[axis] + pose.offset[axis];
        v[u] = pivot[u] + pose.offset[u] + a * cos - b * sin;
        v[w] = pivot[w] + pose.offset[w] + b * cos + a * sin;
      } else {
        v[0] = p[0];
        v[1] = p[1];
        v[2] = p[2];
      }
      const [x, y, z] = v;
      const depth = z * cy - x * sy;
      v[0] = x * cy + z * sy;
      v[1] = y * cp - depth * sp;
      v[2] = depth * cp + y * sp;
    });
    for (const face of faces) {
      const [a, b, d] = face.indices;
      face.depth = vertices[a][2] + vertices[b][2] + vertices[d][2];
    }
    faces.sort((a, b) => a.depth - b.depth);
    for (const { indices } of faces) {
      const p = vertices[indices[0]],
        q = vertices[indices[1]],
        r = vertices[indices[2]];
      const ux = q[0] - p[0],
        uy = q[1] - p[1],
        vx = r[0] - p[0],
        vy = r[1] - p[1];
      const z = ux * vy - uy * vx;
      if (z <= 0) continue;
      const uz = q[2] - p[2],
        vz = r[2] - p[2];
      const x = uy * vz - uz * vy,
        y = uz * vx - ux * vz;
      const light = 0.57 + 0.56 * Math.max(0, (-0.4 * x + 0.6 * y + 0.69 * z) / Math.hypot(x, y, z));
      c.fillStyle = c.strokeStyle =
        "rgb(" +
        p
          .slice(3)
          .map((a) => Math.round(255 * a * light))
          .join(",") +
        ")";
      c.beginPath();
      for (const point of [p, q, r])
        c.lineTo(w / 2 + scale * point[0], h / 2 - scale * (point[1] - (binding ? 0.28 : 0)));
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
  if (!binding) return;
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  let last: number | undefined;
  function tick(now: number) {
    if (!canvas.isConnected) {
      active.delete(canvas);
      return;
    }
    if (last === undefined || reduced?.matches || canvas.closest(".studio-paused")) last = now;
    if (now - last >= 32) {
      elapsed += now - last;
      last = now;
      draw();
    }
    active.set(canvas, requestAnimationFrame(tick));
  }
  active.set(canvas, requestAnimationFrame(tick));
}
