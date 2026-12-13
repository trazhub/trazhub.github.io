import * as THREE from "three";
import { addPaperLights, BLOCK_TYPES, blockIcon, blockMaterials, createStage, reduceMotion, toNdc } from "./common.js";

/*
 * A tiny build plate at the bottom of the page. Click to drop the selected block into a column,
 * click a block's side to build next to it, right-click (or long-press) to break one.
 */

const ROWS = 4;
const MAX_H = 6;
const MAX_BLOCKS = 140;
const GRAVITY = 42;

// a little starter scene so the plate never looks empty: [col, row, type]
const STARTER = [
  [0, 1, "grass"], [1, 1, "grass"], [-1, 1, "grass"], [0, 2, "grass"], [-1, 2, "grass"],
  [0, 1, "planks"], [0, 1, "planks"], [-1, 1, "planks"],
  [3, 2, "stone"], [3, 2, "diamond"], [4, 1, "brick"], [-4, 2, "gold"],
];

export function mountSandbox(host, { hotbar, clearBtn } = {}) {
  const narrow = host.clientWidth < 620;
  const COLS = narrow ? 9 : 17;
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  const target = new THREE.Vector3(0, 1.4, 0);
  const viewDir = new THREE.Vector3(0, 0.62, 1).normalize();

  const stage = createStage(host, {
    camera,
    shadows: true,
    onFrame: frame,
    onResize(w, h) {
      const halfW = COLS / 2 + 0.6;
      const halfH = 3.4;
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const dist = Math.max(halfH / tanV, halfW / (tanV * (w / h))) + ROWS / 2;
      camera.position.copy(target).addScaledVector(viewDir, dist);
      camera.lookAt(target);
    },
  });
  const { scene, canvas } = stage;
  addPaperLights(scene, { shadow: true, from: [-6, 14, 9], extent: COLS / 2 + 4 });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(COLS, ROWS), new THREE.ShadowMaterial({ opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // faint pencil grid
  const gridPts = [];
  for (let x = 0; x <= COLS; x += 1) gridPts.push(x - COLS / 2, 0.002, -ROWS / 2, x - COLS / 2, 0.002, ROWS / 2);
  for (let z = 0; z <= ROWS; z += 1) gridPts.push(-COLS / 2, 0.002, z - ROWS / 2, COLS / 2, 0.002, z - ROWS / 2);
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute("position", new THREE.Float32BufferAttribute(gridPts, 3));
  scene.add(new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: "#1d1b18", transparent: true, opacity: 0.14 })));

  const mats = blockMaterials();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const crumbGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);

  const ghost = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.04, 1.04, 1.04)),
    new THREE.LineBasicMaterial({ color: "#1d1b18", transparent: true, opacity: 0.55 }),
  );
  ghost.visible = false;
  scene.add(ghost);

  const columns = new Map(); // "c,r" -> blocks bottom to top
  const blocks = [];
  const crumbs = [];
  let selected = 0;

  const key = (c, r) => `${c},${r}`;
  const inside = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
  const stackOf = (c, r) => {
    const k = key(c, r);
    if (!columns.has(k)) columns.set(k, []);
    return columns.get(k);
  };
  const cx = (c) => c - COLS / 2 + 0.5;
  const cz = (r) => r - ROWS / 2 + 0.5;

  function place(c, r, typeId = BLOCK_TYPES[selected].id, instant = false) {
    if (!inside(c, r)) return false;
    const stack = stackOf(c, r);
    if (stack.length >= MAX_H) return false;
    if (blocks.length >= MAX_BLOCKS) breakBlock(blocks[0]);
    const mesh = new THREE.Mesh(box, mats[typeId]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const b = { mesh, c, r, level: stack.length, vy: 0, squash: 0, y: 0 };
    b.y = instant || reduceMotion ? b.level : Math.max(b.level + 5, 7);
    mesh.position.set(cx(c), b.y + 0.5, cz(r));
    mesh.userData.block = b;
    stack.push(b);
    blocks.push(b);
    scene.add(mesh);
    return true;
  }

  function breakBlock(b) {
    const stack = stackOf(b.c, b.r);
    const i = stack.indexOf(b);
    if (i < 0) return;
    stack.splice(i, 1);
    stack.forEach((above, j) => { above.level = j; });
    blocks.splice(blocks.indexOf(b), 1);
    scene.remove(b.mesh);
    if (reduceMotion) return;
    for (let n = 0; n < 9; n += 1) {
      const m = new THREE.Mesh(crumbGeo, b.mesh.material);
      m.position.copy(b.mesh.position).add(new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7));
      scene.add(m);
      crumbs.push({ m, life: 0.7, v: new THREE.Vector3((Math.random() - 0.5) * 6, 3 + Math.random() * 5, (Math.random() - 0.5) * 6) });
    }
  }

  /* ---------------------------------------------------------------- picking */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function aim(e) {
    toNdc(e, canvas, ndc);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects([floor, ...blocks.map((b) => b.mesh)], false);
    const hit = hits[0];
    if (!hit) return null;
    const b = hit.object.userData.block;
    if (!b) {
      const c = Math.floor(hit.point.x + COLS / 2);
      const r = Math.floor(hit.point.z + ROWS / 2);
      return inside(c, r) ? { c, r } : null;
    }
    const n = hit.face.normal;
    let c = b.c;
    let r = b.r;
    if (Math.abs(n.x) > 0.5) c += Math.sign(n.x);
    else if (Math.abs(n.z) > 0.5) r += Math.sign(n.z);
    return { c, r, block: b };
  }

  function showGhost(t) {
    const stack = t && inside(t.c, t.r) ? stackOf(t.c, t.r) : null;
    if (!stack || stack.length >= MAX_H) {
      ghost.visible = false;
      return;
    }
    ghost.visible = true;
    ghost.position.set(cx(t.c), stack.length + 0.5, cz(t.r));
  }

  let press = null;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointermove", (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) {
      clearTimeout(press.timer);
      press = null;
    }
    if (e.pointerType === "mouse") showGhost(aim(e));
  });
  canvas.addEventListener("pointerleave", () => { ghost.visible = false; });
  canvas.addEventListener("pointerdown", (e) => {
    const t = aim(e);
    if (!t) return;
    if (e.button === 2 || e.shiftKey) {
      if (t.block) breakBlock(t.block);
      showGhost(aim(e));
      return;
    }
    press = { x: e.clientX, y: e.clientY, t };
    if (e.pointerType !== "mouse" && t.block) {
      press.timer = setTimeout(() => {
        breakBlock(t.block);
        press = null;
      }, 450);
    }
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!press) return;
    clearTimeout(press.timer);
    if (place(press.t.c, press.t.r) && e.pointerType === "mouse") showGhost(aim(e));
    press = null;
  });

  /* ---------------------------------------------------------------- hotbar */
  if (hotbar) {
    hotbar.innerHTML = "";
    BLOCK_TYPES.forEach((type, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "slot";
      btn.setAttribute("aria-label", `${type.label} (key ${i + 1})`);
      btn.setAttribute("aria-pressed", String(i === selected));
      btn.style.backgroundImage = `url(${blockIcon(type)})`;
      btn.innerHTML = `<span>${i + 1}</span>`;
      btn.addEventListener("click", () => select(i));
      hotbar.append(btn);
    });
  }
  function select(i) {
    selected = (i + BLOCK_TYPES.length) % BLOCK_TYPES.length;
    hotbar?.querySelectorAll(".slot").forEach((b, j) => b.setAttribute("aria-pressed", String(j === selected)));
  }
  let hovering = false;
  host.addEventListener("pointerenter", () => { hovering = true; });
  host.addEventListener("pointerleave", () => { hovering = false; });
  window.addEventListener("keydown", (e) => {
    if (!hovering || e.ctrlKey || e.metaKey || e.altKey) return;
    const n = Number(e.key);
    if (n >= 1 && n <= BLOCK_TYPES.length) select(n - 1);
  });
  canvas.addEventListener("wheel", (e) => {
    if (!e.shiftKey) return;
    e.preventDefault();
    select(selected + Math.sign(e.deltaY));
  }, { passive: false });

  clearBtn?.addEventListener("click", () => {
    [...blocks].reverse().forEach((b, i) => setTimeout(() => breakBlock(b), reduceMotion ? 0 : i * 18));
  });

  /* ---------------------------------------------------------------- starter build */
  const mid = Math.floor(COLS / 2);
  STARTER.forEach(([c, r, type], i) => {
    const col = mid + c;
    if (reduceMotion) place(col, r, type, true);
    else setTimeout(() => place(col, r, type), 250 + i * 140);
  });

  /* ---------------------------------------------------------------- loop */
  function frame(dt) {
    for (const b of blocks) {
      if (b.y > b.level || b.vy > 0) {
        b.vy -= GRAVITY * dt;
        b.y += b.vy * dt;
        if (b.y <= b.level) {
          const impact = -b.vy;
          b.y = b.level;
          b.vy = impact > 8 ? impact * 0.18 : 0;
          b.squash = Math.max(b.squash, Math.min(0.3, impact * 0.018));
        }
      }
      b.squash *= Math.exp(-11 * dt);
      b.mesh.position.y = b.y + 0.5 - b.squash / 2;
      b.mesh.scale.set(1 + b.squash * 0.45, 1 - b.squash, 1 + b.squash * 0.45);
    }
    for (let i = crumbs.length - 1; i >= 0; i -= 1) {
      const p = crumbs[i];
      p.life -= dt;
      p.v.y -= 20 * dt;
      p.m.position.addScaledVector(p.v, dt);
      if (p.m.position.y < 0.1) {
        p.m.position.y = 0.1;
        p.v.multiplyScalar(0.4);
        p.v.y = Math.abs(p.v.y);
      }
      p.m.scale.setScalar(Math.max(0.01, p.life / 0.7));
      if (p.life <= 0) {
        scene.remove(p.m);
        crumbs.splice(i, 1);
      }
    }
  }

  host.classList.add("is-3d");
  return stage;
}
