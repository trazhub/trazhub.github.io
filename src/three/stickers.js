import * as THREE from "three";
import { PIXELS } from "../pixels.js";
import { addPaperLights, createStage, reduceMotion, toNdc, toonRamp } from "./common.js";

/*
 * The art section's sticker sheet, as voxels. Every pixel is a cube on a spring:
 * hovering pokes them, dragging spins a sticker, clicking smashes it and it pulls itself back together.
 */

const WHITE = "#fffdf6";
const ORDER = ["block", "pickaxe", "gem", "heart"];
const CELL = 13; // spacing between stickers, in voxels
const STIFF = 95;
const DAMP = 8.5;

function buildSticker(def, material, geometry) {
  const rows = def.grid;
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const filled = new Map();
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== "." && def.pal[ch]) filled.set(`${x},${y}`, def.pal[ch]);
  }));

  // the white die-cut border around the drawing, one voxel thick and a little thinner
  const ring = new Set();
  for (const key of filled.keys()) {
    const [x, y] = key.split(",").map(Number);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const n = `${x + dx},${y + dy}`;
        if (!filled.has(n)) ring.add(n);
      }
    }
  }

  const voxels = [];
  const add = (key, color, depth) => {
    const [x, y] = key.split(",").map(Number);
    const home = new THREE.Vector3(x - (w - 1) / 2, (h - 1) / 2 - y, -(1 - depth) / 2);
    voxels.push({ home, pos: home.clone(), vel: new THREE.Vector3(), depth, color });
  };
  filled.forEach((color, key) => add(key, color, 1));
  ring.forEach((key) => add(key, WHITE, 0.55));

  const mesh = new THREE.InstancedMesh(geometry, material, voxels.length);
  mesh.castShadow = true;
  const c = new THREE.Color();
  voxels.forEach((v, i) => mesh.setColorAt(i, c.set(v.color)));

  const group = new THREE.Group();
  const spinner = new THREE.Group();
  spinner.add(mesh);
  group.add(spinner);
  const scale = 10.5 / Math.max(w + 2, h + 2);
  group.scale.setScalar(scale);

  const sticker = { group, spinner, mesh, voxels, awake: true, spin: 0, spinVel: 0, tilt: 0, phase: Math.random() * 6 };
  mesh.userData.sticker = sticker;
  writeMatrices(sticker);
  return sticker;
}

const dummy = new THREE.Object3D();
function writeMatrices(s) {
  s.voxels.forEach((v, i) => {
    dummy.position.copy(v.pos);
    const dx = v.pos.x - v.home.x;
    const dy = v.pos.y - v.home.y;
    dummy.rotation.set(dy * 0.5, -dx * 0.5, (dx - dy) * 0.25);
    dummy.scale.set(1, 1, v.depth);
    dummy.updateMatrix();
    s.mesh.setMatrixAt(i, dummy.matrix);
  });
  s.mesh.instanceMatrix.needsUpdate = true;
}

function stepSprings(s, dt) {
  if (!s.awake) return;
  const k = Math.exp(-DAMP * dt);
  let energy = 0;
  const tmp = new THREE.Vector3();
  for (const v of s.voxels) {
    tmp.subVectors(v.home, v.pos).multiplyScalar(STIFF * dt);
    v.vel.add(tmp).multiplyScalar(k);
    v.pos.addScaledVector(v.vel, dt);
    energy += v.vel.lengthSq() + v.pos.distanceToSquared(v.home) * 10;
  }
  writeMatrices(s);
  if (energy < 0.002) {
    s.voxels.forEach((v) => { v.pos.copy(v.home); v.vel.set(0, 0, 0); });
    writeMatrices(s);
    s.awake = false;
  }
}

function poke(s, local, strength) {
  for (const v of s.voxels) {
    const d = Math.hypot(v.home.x - local.x, v.home.y - local.y);
    if (d > 2.6) continue;
    const f = (1 - d / 2.6) * strength;
    v.vel.z -= f * 9;
    v.vel.x += (v.home.x - local.x) * f * 1.6;
    v.vel.y += (v.home.y - local.y) * f * 1.6;
  }
  s.awake = true;
}

function smash(s, local) {
  for (const v of s.voxels) {
    const dir = new THREE.Vector3(v.home.x - local.x, v.home.y - local.y, 0);
    const d = dir.length() || 1;
    dir.divideScalar(d);
    const power = 14 + Math.random() * 16;
    v.vel.set(dir.x * power + (Math.random() - 0.5) * 8, dir.y * power + (Math.random() - 0.5) * 8, 6 + Math.random() * 26);
  }
  s.awake = true;
}

export function mountStickers(host) {
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  const stage = createStage(host, {
    camera,
    shadows: true,
    onFrame: frame,
    onResize(w, h) {
      // keep the 2×2 sheet (26 voxels across) in frame at any aspect
      const half = CELL + 1.5;
      const fit = Math.max(half, half / (w / h));
      camera.position.set(0, 0, fit / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      camera.lookAt(0, 0, 0);
    },
  });
  const { scene, canvas } = stage;
  addPaperLights(scene, { shadow: true, from: [-8, 12, 26], extent: 20 });

  const backing = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.2 }));
  backing.position.z = -3.2;
  backing.receiveShadow = true;
  scene.add(backing);

  const root = new THREE.Group();
  scene.add(root);
  const material = new THREE.MeshToonMaterial({ gradientMap: toonRamp() });
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const stickers = ORDER.map((name, i) => {
    const s = buildSticker(PIXELS[name], material, geometry);
    s.baseRot = THREE.MathUtils.degToRad(i % 2 ? 6 : -7);
    s.group.position.set(i % 2 ? CELL / 2 : -CELL / 2, i < 2 ? CELL / 2 : -CELL / 2, 0);
    s.group.rotation.z = s.baseRot;
    root.add(s.group);
    return s;
  });
  const meshes = stickers.map((s) => s.mesh);

  /* ---------------------------------------------------------------- pointer */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const look = new THREE.Vector2();
  let hovered = null;
  let drag = null;

  function pick(e) {
    toNdc(e, canvas, ndc);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    const s = hit.object.userData.sticker;
    return { s, local: hit.object.worldToLocal(hit.point.clone()) };
  }

  canvas.addEventListener("pointermove", (e) => {
    toNdc(e, canvas, look);
    if (drag) {
      const dx = e.clientX - drag.x;
      drag.moved += Math.abs(dx) + Math.abs(e.clientY - drag.y);
      drag.s.spin += dx * 0.014;
      drag.s.spinVel = dx * 0.014 * 60;
      drag.x = e.clientX;
      drag.y = e.clientY;
      return;
    }
    const hit = pick(e);
    hovered = hit?.s || null;
    canvas.style.cursor = hovered ? "grab" : "";
    if (hit) poke(hit.s, hit.local, Math.min(1.4, (Math.abs(e.movementX) + Math.abs(e.movementY)) * 0.08 + 0.15));
  });
  canvas.addEventListener("pointerleave", () => {
    hovered = null;
    look.set(0, 0);
  });
  canvas.addEventListener("pointerdown", (e) => {
    const hit = pick(e);
    if (!hit) return;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
    drag = { s: hit.s, local: hit.local, x: e.clientX, y: e.clientY, moved: 0 };
  });
  const release = () => {
    if (!drag) return;
    if (drag.moved < 6) smash(drag.s, drag.local);
    canvas.style.cursor = hovered ? "grab" : "";
    drag = null;
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  /* ---------------------------------------------------------------- loop */
  function frame(dt, t) {
    root.rotation.y += (look.x * 0.32 - root.rotation.y) * Math.min(1, dt * 4);
    root.rotation.x += (-look.y * 0.24 - root.rotation.x) * Math.min(1, dt * 4);
    for (const s of stickers) {
      if (drag?.s !== s) {
        s.spinVel *= Math.exp(-2.2 * dt);
        if (Math.abs(s.spinVel) < 1.2) {
          // settle facing front again
          const target = Math.round(s.spin / (Math.PI * 2)) * Math.PI * 2;
          s.spinVel += (target - s.spin) * 18 * dt;
          s.spinVel *= Math.exp(-4 * dt);
        }
        s.spin += s.spinVel * dt;
      }
      s.spinner.rotation.y = s.spin;
      const lift = s === hovered || drag?.s === s ? 1 : 0;
      s.tilt += (lift - s.tilt) * Math.min(1, dt * 8);
      const bob = reduceMotion ? 0 : Math.sin(t * 1.3 + s.phase) * 0.35;
      s.group.position.z = bob + s.tilt * 1.6;
      s.group.rotation.z = s.baseRot * (1 - s.tilt) + (reduceMotion ? 0 : Math.sin(t * 0.9 + s.phase) * 0.025);
      stepSprings(s, dt);
    }
  }

  host.classList.add("is-3d");
  return stage;
}
