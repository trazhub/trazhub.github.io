import * as THREE from "three";

export const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A transparent WebGL canvas that fills `container`, sized with it, and only
 * renders while it is on screen and the tab is visible.
 */
export function createStage(container, { camera, onFrame, onResize, shadows = false }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }
  const canvas = renderer.domElement;
  canvas.className = "stage-canvas";
  canvas.setAttribute("aria-hidden", "true");
  container.append(canvas);

  const scene = new THREE.Scene();

  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    onResize?.(w, h);
    camera.updateProjectionMatrix();
    if (!raf) renderer.render(scene, camera);
  }

  let raf = 0;
  let last = 0;
  let visible = false;
  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000 || 0, 1 / 20);
    last = now;
    onFrame(dt, now / 1000);
    renderer.render(scene, camera);
  }
  function update() {
    const run = visible && !document.hidden;
    if (run && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    } else if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  new ResizeObserver(resize).observe(container);
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    update();
  }).observe(container);
  document.addEventListener("visibilitychange", update);
  resize();

  return { renderer, scene, camera, canvas };
}

/** Pointer position over an element in normalized device coordinates (-1..1). */
export function toNdc(event, el, out = new THREE.Vector2()) {
  const r = el.getBoundingClientRect();
  out.set(((event.clientX - r.left) / r.width) * 2 - 1, -((event.clientY - r.top) / r.height) * 2 + 1);
  return out;
}

/** Three-step shading ramp for toon materials: reads like flat marker colouring. */
export function toonRamp() {
  const t = new THREE.DataTexture(new Uint8Array([120, 195, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export function addPaperLights(scene, { shadow = false, from = [6, 12, 14], extent = 12 } = {}) {
  scene.add(new THREE.HemisphereLight("#fffaf0", "#b9ab8e", 1.6));
  const sun = new THREE.DirectionalLight("#fff4dc", 2.4);
  sun.position.set(...from);
  if (shadow) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 4;
    sun.shadow.bias = -0.0008;
    const c = sun.shadow.camera;
    c.left = c.bottom = -extent;
    c.right = c.top = extent;
    c.near = 0.5;
    c.far = 60;
  }
  scene.add(sun, sun.target);
  return sun;
}

/* ------------------------------------------------------------------ Minecraft-ish block textures */

function seeded(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function paint16(draw, seed) {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const g = c.getContext("2d");
  draw(g, seeded(seed));
  return c;
}

function speckle(g, r, palette, rows = [0, 16]) {
  for (let y = rows[0]; y < rows[1]; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      g.fillStyle = palette[Math.floor(r() * palette.length)];
      g.fillRect(x, y, 1, 1);
    }
  }
}

const DIRT = ["#8a5a35", "#7a4d2c", "#6f4526", "#966541", "#5e3a20"];
const GRASS = ["#5cae45", "#6cbd52", "#4e9c3a", "#7ccb5e", "#5aa842"];
const STONE = ["#8d8d8d", "#7c7c7c", "#9a9a9a", "#6f6f6f", "#858585"];

function ore(colors, seed) {
  return paint16((g, r) => {
    speckle(g, r, STONE);
    for (let i = 0; i < 5; i += 1) {
      const x = 1 + Math.floor(r() * 12);
      const y = 1 + Math.floor(r() * 12);
      g.fillStyle = colors[0];
      g.fillRect(x, y, 2, 2);
      g.fillStyle = colors[1];
      g.fillRect(x + 1, y, 1, 1);
      g.fillStyle = colors[2];
      g.fillRect(x, y + 2, 2, 1);
    }
  }, seed);
}

const CANVASES = {
  grassTop: () => paint16((g, r) => speckle(g, r, GRASS), 11),
  grassSide: () => paint16((g, r) => {
    speckle(g, r, DIRT);
    speckle(g, r, GRASS, [0, 3]);
    for (let x = 0; x < 16; x += 1) {
      if (r() > 0.45) {
        g.fillStyle = GRASS[Math.floor(r() * GRASS.length)];
        g.fillRect(x, 3, 1, 1 + Math.floor(r() * 2));
      }
    }
  }, 23),
  dirt: () => paint16((g, r) => speckle(g, r, DIRT), 37),
  stone: () => paint16((g, r) => speckle(g, r, STONE), 41),
  planks: () => paint16((g, r) => {
    speckle(g, r, ["#b08452", "#a77b48", "#bc8f5c", "#9c7040"]);
    g.fillStyle = "#6e4c28";
    for (let y = 3; y < 16; y += 4) g.fillRect(0, y, 16, 1);
    for (let row = 0; row < 4; row += 1) g.fillRect(row % 2 ? 4 : 11, row * 4, 1, 3);
  }, 53),
  diamond: () => ore(["#35c8e0", "#b5f3fb", "#1f8fa8"], 67),
  gold: () => ore(["#f7d44a", "#fff2a6", "#c9a22a"], 71),
  brick: () => paint16((g) => {
    g.fillStyle = "#c4381f";
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = "#e7dccb";
    for (let y = 3; y < 16; y += 4) g.fillRect(0, y, 16, 1);
    for (let row = 0; row < 4; row += 1) {
      for (let x = row % 2 ? 0 : 4; x < 16; x += 8) g.fillRect(x, row * 4, 1, 3);
    }
  }, 1),
};

const canvasCache = {};
function canvasFor(name) {
  return (canvasCache[name] ||= CANVASES[name]());
}

function tex(name) {
  const t = new THREE.CanvasTexture(canvasFor(name));
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const BLOCK_TYPES = [
  { id: "grass", label: "Grass", faces: { side: "grassSide", top: "grassTop", bottom: "dirt" } },
  { id: "planks", label: "Planks", faces: { all: "planks" } },
  { id: "brick", label: "Bricks", faces: { all: "brick" } },
  { id: "diamond", label: "Diamond ore", faces: { all: "diamond" } },
  { id: "gold", label: "Gold ore", faces: { all: "gold" } },
  { id: "stone", label: "Stone", faces: { all: "stone" } },
];

/** One material array per block type, in BoxGeometry face order (+x, -x, +y, -y, +z, -z). */
export function blockMaterials() {
  const out = {};
  for (const type of BLOCK_TYPES) {
    const f = type.faces;
    const mat = (n) => new THREE.MeshLambertMaterial({ map: tex(n) });
    if (f.all) {
      const m = mat(f.all);
      out[type.id] = [m, m, m, m, m, m];
    } else {
      const side = mat(f.side);
      out[type.id] = [side, side, mat(f.top), mat(f.bottom), side, side];
    }
  }
  return out;
}

/** A small data URL of a block's front face, for the hotbar icons. */
export function blockIcon(type) {
  const f = type.faces;
  return canvasFor(f.all || f.side).toDataURL();
}
