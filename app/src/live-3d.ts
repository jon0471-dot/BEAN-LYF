import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { PetProfile } from "./pet-types";
import type { PoseTrack, Score } from "./motion-score";
import { riggedGltf } from "./studio-mesh";

const maxBytes = 4 * 1024 * 1024;
const modelPrefix = /^data:(?:model\/gltf(?:-binary|\+json)|application\/(?:octet-stream|json));base64,/i;
const bufferPrefix = /^data:application\/(?:octet-stream|gltf-buffer);base64,/i;
const imagePrefix = /^data:image\/(?:png|jpeg|webp);base64,/i;

function decode(uri: string, prefix: RegExp) {
  if (typeof uri !== "string" || !prefix.test(uri) || uri.length > 4 * Math.ceil(maxBytes / 3) + 64)
    throw new Error("Choose a self-contained glTF or GLB up to 4 MiB. External resources are blocked.");
  const bytes = atob(uri.slice(uri.indexOf(",") + 1));
  if (!bytes.length || bytes.length > maxBytes) throw new Error("Invalid 3D asset size.");
  const data = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) data[i] = bytes.charCodeAt(i);
  return data;
}

// Inspect GLB's JSON chunk before the loader can resolve any resources.
function container(uri: string) {
  const data = decode(uri, modelPrefix);
  const header = new DataView(data.buffer);
  const read = (offset: number) => header.getUint32(offset, true);
  const binary = read(0) === 0x46546c67;
  if (binary && (read(4) !== 2 || read(8) !== data.length || read(16) !== 0x4e4f534a ||
    read(12) % 4 || read(12) > data.length - 20)) throw new Error("Invalid GLB 2.0 header.");
  const json = new TextDecoder().decode(binary ? data.subarray(20, 20 + read(12)) : data);
  return { json, data: binary ? data.buffer : json };
}

type Metadata = {
  nodes?: { name?: string; children?: number[] }[];
  meshes?: { extras?: { targetNames?: string[] } }[];
  animations?: { name?: string }[];
};
const normalized = (name = "") => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const eyes = /^(?:eye)?blink(?:left|right|l|r)?$/;
const mouth = /^(?:jawopen|mouthopen|visemeaa|aa)$/;
const smile = /^(?:mouth)?smile(?:left|right|l|r)?$/;
const frown = /^(?:scowl|angry|browdown(?:left|right|l|r)?)$/;
const arm = /(?:left(?:upper)?arm|(?:upper)?arml|armleft)$/;
const mapClip: Record<string, string> = {
  away: "run", return: "walk", follow: "walk", celebrate: "dance", backflip: "jump",
};
function capabilities(doc: Metadata) {
  const animations = new Set(doc.animations?.map(a => normalized(a.name)));
  const morphs = doc.meshes?.flatMap(m => m.extras?.targetNames || []).map(normalized) || [];
  const names = doc.nodes?.map(n => normalized(n.name)) || [];
  const result = new Set(["idle", "stop", "curious", "think", "listen", "react", "jump",
    "land", "wake", "sad", "happy", "backflip", "celebrate", "dance", "sleep", "portal"]);
  for (const action of ["blink", "walk", "run", "fly", "angry", "talk", "wave", "roar", "glow", "fire", "bluefire"])
    if (animations.has(action)) result.add(action);
  if (morphs.some(m => eyes.test(m))) result.add("blink");
  if (morphs.some(m => mouth.test(m))) result.add("talk");
  if (morphs.some(m => frown.test(m))) result.add("angry");
  if (names.some(n => arm.test(n))) result.add("wave");
  if (names.some(n => /^tail/.test(n))) result.add("glow");
  for (const action of ["away", "return", "follow"])
    if (animations.has(action) || animations.has(mapClip[action])) result.add(action);
  return [...result];
}

// This is a synchronous lookup for models that already passed validateModel.
export function supported3D(uri: string): string[] {
  return capabilities(JSON.parse(container(uri).json));
}

export function supportsScore(uri:string, score:Score) {
  const meta:Metadata=JSON.parse(container(uri).json);
  const names=meta.nodes?.map(n=>normalized(n.name))??[];
  return (!score.frames.some(f=>f[3]) || names.some(n=>n.endsWith("head"))) &&
    (!score.frames.some(f=>f[4]) || names.some(n=>arm.test(n)));
}

function checkGraph(nodes: NonNullable<Metadata["nodes"]>) {
  if (nodes.length > 2048) throw new Error("The 3D model has too many nodes.");
  const visited = new Set<number>(), visiting = new Set<number>();
  function visit(index: number, depth: number) {
    if (depth > 128 || visiting.has(index) || !Number.isInteger(index) || !nodes[index])
      throw new Error("Invalid 3D node hierarchy.");
    if (visited.has(index)) return;
    visiting.add(index);
    for (const child of nodes[index].children || []) visit(child, depth + 1);
    visiting.delete(index);
    visited.add(index);
  }
  nodes.forEach((_, index) => visit(index, 0));
}

async function loadModel(uri: string | undefined, generated = "") {
  const { data } = uri !== undefined ? container(uri) : { data: generated };
  let textureFailed = false;
  const manager = new THREE.LoadingManager();
  manager.onError = () => { textureFailed = true; };
  manager.setURLModifier(url => {
    if (!imagePrefix.test(url) && !url.startsWith("blob:")) throw new Error("External 3D resource blocked.");
    return url;
  });
  const loader = new GLTFLoader(manager);
  loader.register(parser => {
    const doc = parser.json;
    if (doc.asset.version !== "2.0" || !doc.skins?.length || !doc.meshes?.length)
      throw new Error("Choose a glTF 2.0 character with a skinned mesh.");
    checkGraph(doc.nodes || []);
    let elements = 0;
    for (const accessor of doc.accessors || []) {
      if (!Number.isSafeInteger(accessor.count) || accessor.count < 1 || (elements += accessor.count) > 2_000_000)
        throw new Error("Invalid or oversized 3D geometry.");
    }
    for (const image of doc.images || []) {
      if (image.uri !== undefined ? !imagePrefix.test(image.uri) :
          !Number.isInteger(image.bufferView) || !/^image\/(?:png|jpeg|webp)$/i.test(image.mimeType))
        throw new Error("Only embedded PNG, JPEG or WebP textures are supported. External resources are blocked.");
    }
    // WebView2's connect-src disallows fetch(data:...) and fetch(blob:...).
    // Decode buffers locally and use the img-src path for embedded textures.
    const original = parser.loadBuffer.bind(parser);
    const buffers = (doc.buffers || []).map((b: { uri?: string; byteLength: number }, i: number) => {
      if (b.uri === undefined && i === 0 && typeof data !== "string") return undefined;
      const bytes = decode(b.uri || "", bufferPrefix);
      if (bytes.length !== b.byteLength) throw new Error("Invalid glTF buffer size.");
      return bytes.buffer;
    });
    parser.loadBuffer = async index => {
      if (!Number.isInteger(index) || index < 0 || index >= buffers.length) throw new Error("Invalid glTF buffer.");
      const bytes = buffers[index] ?? await original(index);
      if (!bytes || bytes.byteLength < doc.buffers[index].byteLength) throw new Error("Truncated GLB buffer.");
      return bytes;
    };
    parser.textureLoader = new THREE.TextureLoader(manager);
    return { name: "BeanLocalAssets" };
  });
  const model = await loader.parseAsync(data, "");
  try {
    if (textureFailed) throw new Error("Unable to decode the model's embedded texture.");
    const rig = model.scene.getObjectByProperty("isSkinnedMesh", true) as THREE.SkinnedMesh | undefined;
    if (!rig?.skeleton?.bones.length || !rig.geometry.attributes.skinIndex || !rig.geometry.attributes.skinWeight ||
        rig.geometry.attributes.position?.count < 3)
      throw new Error("The selected scene needs a skinned mesh with joints and weights.");
    model.scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model.scene, true);
    const extent = bounds.getSize(new THREE.Vector3());
    if (![extent.x, extent.y, extent.z].every(Number.isFinite) || Math.max(extent.x, extent.y, extent.z) <= 0)
      throw new Error("The 3D model has invalid bounds.");
    for (const clip of model.animations)
      if (!clip.validate() || !Number.isFinite(clip.duration)) throw new Error("Invalid 3D animation track.");
    return { model, bounds };
  } catch (error) {
    dispose(model.scenes);
    throw error;
  }
}

function dispose(roots: THREE.Object3D[]) {
  const resources = new Set<{ dispose(): void }>();
  for (const root of roots) root.traverse(node => {
    if (node instanceof THREE.SkinnedMesh) resources.add(node.skeleton);
    if (!(node instanceof THREE.Mesh)) return;
    resources.add(node.geometry);
    for (const material of [node.material].flat()) {
      resources.add(material);
      for (const item of Object.values(material)) if (item instanceof THREE.Texture) resources.add(item);
    }
  });
  for (const resource of resources) resource.dispose();
}

export async function validateModel(uri: string): Promise<void> {
  const { model } = await loadModel(uri);
  dispose(model.scenes);
}

// The CPU path projects the very same skinned and morphed vertices as WebGL.
// Keep it for small models. Textured assets require WebGL for material fidelity.
function softwareRenderer(canvas: HTMLCanvasElement, scene: THREE.Scene, camera: THREE.Camera) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No transparent 3D renderer is available.");
  const meshes: { mesh: THREE.Mesh; points: THREE.Vector3[] }[] = [];
  let faces = 0;
  scene.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const geometry = mesh.geometry;
    faces += (geometry.index?.count ?? geometry.attributes.position.count) / 3;
    if (faces > 25000 || mesh.material.map || Array.isArray(mesh.material) || mesh instanceof THREE.InstancedMesh)
      throw new Error("This model needs WebGL 2. Enable hardware acceleration or choose a smaller untextured rig.");
    meshes.push({ mesh, points: Array.from({ length: geometry.attributes.position.count }, () => new THREE.Vector3()) });
  });
  const light = new THREE.Vector3(-0.45, 0.8, 1).normalize();
  const normal = new THREE.Vector3(), edge = new THREE.Vector3(), tint = new THREE.Color();
  return () => {
    const triangles: { vertices: THREE.Vector3[]; color: string; alpha: number; depth: number }[] = [];
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    for (const { mesh, points } of meshes) {
      if (!mesh.visible) continue;
      const { geometry } = mesh;
      const material = mesh.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
      points.forEach((v, i) => mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).project(camera));
      const index = geometry.index;
      for (let i = 0; i < (index?.count ?? points.length); i += 3) {
        const first = index ? index.getX(i) : i;
        const a = points[first], b = points[index ? index.getX(i + 1) : i + 1], c = points[index ? index.getX(i + 2) : i + 2];
        normal.subVectors(b, a).cross(edge.subVectors(c, a));
        if (normal.z <= 0 && material.side !== THREE.DoubleSide) continue;
        normal.x *= -1;
        normal.y *= -1;
        const color = tint.copy(material.color);
        if (geometry.attributes.color) color.multiply(new THREE.Color().fromBufferAttribute(geometry.attributes.color, first));
        if (!(material instanceof THREE.MeshBasicMaterial)) color.multiplyScalar(0.56 + 0.74 * Math.max(0, normal.normalize().dot(light)));
        triangles.push({ vertices: [a, b, c], depth: a.z + b.z + c.z, color: color.getStyle(), alpha: material.opacity });
      }
    }
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = 0.6;
    for (const triangle of triangles.sort((a, b) => b.depth - a.depth)) {
      ctx.globalAlpha = triangle.alpha;
      ctx.fillStyle = ctx.strokeStyle = triangle.color;
      ctx.beginPath();
      for (const point of triangle.vertices) ctx.lineTo((1 + point.x) * width / 2, (1 - point.y) * height / 2);
      ctx.closePath();
      ctx.fill();
      if (triangle.alpha === 1) ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };
}

// The rings share the view's camera controls and scene disposal, independent of model scale.
function openPortal(root: THREE.Group) {
  const portal = new THREE.Group(), inner = new THREE.Group(), outer = new THREE.Group();
  const ring = (a: number, b: number, color: number, span = Math.PI * 2) =>
    new THREE.Mesh(new THREE.RingGeometry(a, b, span < 1 ? 6 : 48, 1, 0, span),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  portal.position.z = -0.45;
  portal.add(ring(0, 0.8, 0x271450), ring(0.8, 0.88, 0x8452ff),
    ring(0.88, 0.9, 0xb0ffff), inner, outer);
  inner.position.z = 0.01;
  const arc = ring(0.74, 0.78, 0x6c91ff, 0.55);
  const orbit = ring(0.93, 0.95, 0xdf91ff, 0.42);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.047),
    new THREE.MeshBasicMaterial({ color: 0xdcffff }));
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    inner.add(arc.clone().rotateZ(angle));
    outer.add(orbit.clone().rotateZ(angle));
    const star = crystal.clone().rotateZ(angle + 0.6).translateX(0.94);
    star.scale.y = 0.58;
    outer.add(star);
  }
  root.parent!.add(portal);
  return (t: number) => {
    const size = THREE.MathUtils.smoothstep(t, 0, 0.33) * THREE.MathUtils.smoothstep(1.6 - t, 0, 0.33);
    portal.visible = size > 0;
    portal.scale.setScalar(size);
    outer.rotation.z = -2.8 * t;
    inner.rotation.z = 2.2 * t;
    root.scale.setScalar(1 - 0.25 * Math.sin(Math.PI * Math.min(1, t / 1.6)) ** 2);
  };
}

function animate(model: GLTF, root: THREE.Group, action: string, canvas: HTMLCanvasElement, track?: PoseTrack) {
  const portal = action === "portal" ? openPortal(root) : undefined;
  const mixer = new THREE.AnimationMixer(model.scene);
  const find = (name: string) => model.animations.find(clip => normalized(clip.name) === name);
  const idle = find("idle");
  const requested = track ? undefined : find(action) ?? find(mapClip[action]);
  const rest = idle && mixer.clipAction(idle).play();
  if (requested && requested !== idle) {
    const target = mixer.clipAction(requested).play();
    if (rest) rest.crossFadeTo(target, 0.24, false);
    else target.fadeIn(0.24);
    if (["jump", "land", "wake", "backflip"].includes(action)) {
      target.setLoop(THREE.LoopOnce, 1);
      target.clampWhenFinished = true;
    }
  }
  const nodes: THREE.Object3D[] = [];
  const faces: THREE.Mesh[] = [];
  model.scene.traverse(node => {
    nodes.push(node);
    if (node instanceof THREE.Mesh && node.morphTargetDictionary) faces.push(node);
  });
  const head = nodes.find(node => normalized(node.name).endsWith("head"));
  const hand = nodes.find(node => arm.test(normalized(node.name)));
  const tail = nodes.find(node => normalized(node.name).startsWith("tail"));
  const flame = action === "fire" || action === "bluefire";
  const cheerful = ["wave", "dance", "celebrate", "happy", "react", "wake"].includes(action);
  const sparks = flame || ["celebrate", "glow", "happy"].includes(action);
  const colors = action === "bluefire" ? [0x3c95ff, 0xa0f9ff] : flame ? [0xff6a21, 0xffda53] : [0xffdf89, 0xffa8be];
  const particles = Array.from({ length: sparks ? 18 : 0 }, (_, i) => {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1), new THREE.MeshBasicMaterial({ color: colors[i % 2] }));
    root.add(mesh);
    return mesh;
  });
  const anchor = new THREE.Vector3();
  const gesture = [head, hand].filter((node): node is THREE.Object3D => !!node)
    .map(node => ({ node, rotation: node.quaternion.clone() }));
  function pose(t: number, delta: number) {
    portal?.(t);
    // Undo procedural layers before progressing the embedded animation.
    for (const joint of gesture) joint.node.quaternion.copy(joint.rotation);
    mixer.update(delta);
    for (const joint of gesture) joint.rotation.copy(joint.node.quaternion);
    const ramp = THREE.MathUtils.smoothstep(t, 0, 0.23);
    const hop = Math.sin(Math.PI * Math.min(t / (requested?.duration || 1.3), 1));
    const tilt = Math.sin(3.3 * t);
    const dance = action === "dance" || action === "celebrate";
    const flip = action === "backflip";
    root.position.y = !idle && action !== "stop" ? 0.014 * Math.sin(2 * t) : 0;
    if ((action === "jump" || flip) && !requested) root.position.y += 0.33 * hop * hop;
    if (action === "land") root.position.y += 0.24 * Math.exp(-5 * t) * Math.cos(12 * t);
    if (action === "wake" || action === "react") root.position.y += 0.14 * hop;
    if (action === "happy" || dance) root.position.y += 0.07 * Math.sin(6 * t) ** 2;
    if (action === "sleep" || action === "sad") root.position.y -= 0.08 * ramp;
    root.rotation.set(
      flip && !find("backflip") ? -2 * Math.PI * THREE.MathUtils.smoothstep(t, 0, requested?.duration || 1.3)
        : action === "sad" || action === "sleep" ? 0.17 * ramp : action === "listen" ? -0.12 * ramp : 0,
      dance ? 0.38 * tilt : flame ? -0.39 * ramp : action === "think" ? 0.28 * tilt : 0,
      dance ? 0.11 * Math.sin(6 * t) : action === "curious" ? 0.22 * ramp : action === "react" ? 0.2 * tilt : 0,
    );
    if (track) {
      const [slide, lift, roll, nod, paw] = track(1000*t);
      if ((nod && !head) || (paw && !hand)) throw Error("This character is missing a required joint.");
      root.position.x = slide * 0.009;
      root.position.y += lift * 0.009;
      root.rotation.z -= THREE.MathUtils.degToRad(roll);
      head?.rotateX(THREE.MathUtils.degToRad(nod));
      hand?.rotateZ(THREE.MathUtils.degToRad(paw));
    }
    if (action === "wave" && !requested) hand?.rotateZ((2.18 + 0.44 * Math.sin(11 * t)) * ramp);
    if (action === "listen" || action === "think") head?.rotateZ((0.16 + 0.06 * tilt) * ramp);
    if (flame || action === "roar") head?.rotateX(-0.24 * ramp);
    if (action === "angry") head?.rotateX(0.16 * ramp);
    const blink = action === "sleep" ? 1 : Math.max(0, 1 - Math.abs((t % 4.1) - (action === "blink" ? 0.22 : 3.2)) * 7);
    const cue = action === "talk" ? canvas.closest<HTMLElement>("[data-viseme]")?.dataset.viseme : undefined;
    const jaw = action === "talk" ? cue === "closed" ? 0 : cue ? cue === "wide" ? 1 : 0.65
      : 0.12 + 0.76 * Math.sin(t * 11) ** 2 : flame || action === "roar" ? 1 : 0;
    for (const mesh of faces) for (const [name, index] of Object.entries(mesh.morphTargetDictionary!)) {
      const key = normalized(name);
      if (eyes.test(key) && (!requested || action !== "blink")) mesh.morphTargetInfluences![index] = blink;
      if ((jaw || action === "talk") && mouth.test(key)) mesh.morphTargetInfluences![index] = jaw;
      if ((cheerful || action === "sad") && smile.test(key)) mesh.morphTargetInfluences![index] = ramp * (cheerful ? 1 : -0.9);
      if (action === "angry" && frown.test(key)) mesh.morphTargetInfluences![index] = ramp;
    }
    if (!particles.length) return;
    if (action === "glow" && tail) {
      tail.getWorldPosition(anchor);
      root.worldToLocal(anchor);
      anchor.add(new THREE.Vector3(0.39, 0.1, -0.61));
    } else anchor.set(0, flame ? 0.17 : 0, flame ? 0.75 : 0);
    particles.forEach((mesh, i) => {
      const p = (t * (flame ? 1.8 : 0.9) + i / particles.length) % 1;
      const angle = 2.4 * i + t;
      const radius = action === "glow" ? 0.18 : flame ? 0.15 * p : 0.67 + 0.2 * p;
      mesh.position.set(radius * Math.cos(angle) - (flame ? p * 0.46 : 0),
        flame ? 0.2 * p + radius * Math.sin(angle) : p * 1.43 - 0.44,
        flame ? p * 0.58 : radius * Math.sin(angle)).add(anchor);
      mesh.scale.setScalar((flame ? 0.09 : 0.045) * Math.sin(Math.PI * p));
    });
  }
  return { pose, mixer };
}

export function mount3D(
  canvas: HTMLCanvasElement, pet: PetProfile, action: string, onError: (message: string) => void,
  track?:PoseTrack,
): () => void {
  const scene = new THREE.Scene();
  const controller = new AbortController();
  const { signal } = controller;
  let frame = 0, renderer: THREE.WebGLRenderer | undefined, model: GLTF | undefined;
  let mixer: THREE.AnimationMixer | undefined;
  function cleanup() {
    if (signal.aborted) return;
    controller.abort();
    cancelAnimationFrame(frame);
    mixer?.stopAllAction();
    if (model) mixer?.uncacheRoot(model.scene);
    dispose([scene, ...(model?.scenes || [])]);
    renderer?.dispose();
    renderer?.forceContextLoss();
    delete canvas.dataset.rendered;
  }
  function fail(reason: unknown) {
    if (signal.aborted) return;
    cleanup();
    onError(reason instanceof Error ? reason.message : "Unable to display this 3D character.");
  }
  async function start() {
    const config = pet.config;
    if (config.modelKey && !config.model3d) throw new Error("The saved 3D character could not be loaded.");
    const motion = mapClip[action] ?? action;
    const loaded = await loadModel(config.model3d, config.model3d ? "" : riggedGltf({ ...config, motion }, true));
    model = loaded.model;
    if (signal.aborted) return dispose(model.scenes);
    if (action === "talk") canvas.dataset.state = "speaking";
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 30);
    camera.position.z = 6;
    const view = new THREE.Group(), root = new THREE.Group(), fit = new THREE.Group();
    const center = loaded.bounds.getCenter(new THREE.Vector3());
    const size = loaded.bounds.getSize(new THREE.Vector3());
    const scale = 1.81 / Math.max(size.x, size.y, size.z);
    if (!config.model3d) center.z = 0;
    fit.scale.setScalar(scale);
    fit.position.copy(center).multiplyScalar(-scale);
    fit.add(model.scene);
    root.add(fit);
    view.add(root);
    const key = new THREE.DirectionalLight(0xffefd7, 2.35);
    key.position.set(-2, 4, 4);
    const rim = new THREE.DirectionalLight(0xaddbff, 1.8);
    rim.position.set(2, 1, -2);
    scene.add(view, new THREE.HemisphereLight(0xfffcfa, 0xe6c7ed, 1.65), key, rim);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 36),
      new THREE.MeshBasicMaterial({ color: 0x221932, transparent: true, depthWrite: false }));
    shadow.visible = config.shadow !== "no";
    shadow.position.set(0, -size.y * scale / 2, -0.4);
    scene.add(shadow);
    const animation = animate(model, root, action, canvas,track);
    mixer = animation.mixer;
    const context = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
    if (context) {
      renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
      renderer.setClearColor(0, 0);
      canvas.addEventListener("webglcontextlost", () => fail(new Error("3D graphics context lost. Reopen the preview.")), { signal });
    }
    const software = renderer ? undefined : softwareRenderer(canvas, scene, camera);
    canvas.dataset.renderer = renderer ? "webgl2" : "cpu";
    let pitch = 0.05, yaw = -0.22, zoom = 1;
    canvas.addEventListener("pointerdown", event => {
      if (!event.altKey || event.button !== 0) return;
      event.stopPropagation();
      canvas.setPointerCapture(event.pointerId);
    }, { signal });
    canvas.addEventListener("pointermove", event => {
      if (!canvas.hasPointerCapture(event.pointerId)) return;
      yaw += event.movementX * 0.014;
      pitch = THREE.MathUtils.clamp(pitch + event.movementY * 0.014, -1.42, 1.42);
    }, { signal });
    canvas.addEventListener("click", event => { if (event.altKey) event.stopPropagation(); }, { signal });
    canvas.addEventListener("wheel", event => {
      if (!event.altKey) return;
      event.preventDefault();
      zoom = THREE.MathUtils.clamp(zoom * Math.exp(-event.deltaY * 0.001), 0.58, 2.3);
    }, { signal, passive: false });
    const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
    let elapsed = 0, last = -Infinity;
    function tick(now: number) {
      if (signal.aborted) return;
      if (!canvas.isConnected) return cleanup();
      try {
        const low = document.documentElement.classList.contains("low-resource");
        const interval = low || action === "sleep" || action === "stop" ? 100 : action === "idle" || software ? 56 : 30;
        if (Number.isFinite(last) && (document.hidden || canvas.closest(".studio-paused"))) last = now;
        if (now - last >= interval) {
          const delta = !Number.isFinite(last) || action === "stop" || reduced?.matches ? 0 : Math.min((now - last) / 1000, 0.12);
          last = now;
          elapsed += delta;
          const dpr = Math.min(globalThis.devicePixelRatio || 1, low ? 1 : 2);
          const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
          const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
          if (canvas.width !== width || canvas.height !== height) {
            if (renderer) renderer.setSize(width, height, false);
            else { canvas.width = width; canvas.height = height; }
          }
          const span = 1.15 / (Math.min(width, height) * zoom);
          camera.left = -(camera.right = width * span);
          camera.bottom = -(camera.top = height * span);
          camera.updateProjectionMatrix();
          view.rotation.set(pitch, yaw, 0);
          animation.pose(elapsed, delta);
          shadow.scale.set(0.55 - root.position.y * 0.26, 0.073, 1);
          shadow.material.opacity = Math.max(0.04, 0.16 - root.position.y * 0.18);
          if (renderer) renderer.render(scene, camera);
          else software!();
          canvas.dataset.rendered = "yes";
        }
        frame = requestAnimationFrame(tick);
      } catch (error) { fail(error); }
    }
    tick(performance.now());
  }
  void start().catch(fail);
  return cleanup;
}
