import * as THREE from "three";
import { addPaperLights, blockMaterials, createStage, reduceMotion } from "./common.js";

/* A single grass block floating by the Work heading. Drag to spin it, click to make it hop. */

export function mountCube(host) {
  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 50);
  camera.position.set(0, 1.9, 7.4);
  camera.lookAt(0, 0, 0);
  const stage = createStage(host, { camera, shadows: true, onFrame: frame });
  const { scene, canvas } = stage;
  addPaperLights(scene, { shadow: true, from: [1.2, 10, 2.5], extent: 3 });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.22 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.05;
  floor.receiveShadow = true;
  scene.add(floor);

  const holder = new THREE.Group();
  const block = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), blockMaterials().grass);
  block.castShadow = true;
  holder.add(block);
  scene.add(holder);

  const rot = { x: 0.42, y: 0.7, vx: 0, vy: reduceMotion ? 0 : 0.5 };
  let hopY = 0;
  let hopV = 0;
  let squash = 0;
  let drag = null;

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    rot.y += dx * 0.012;
    rot.x += dy * 0.012;
    rot.vy = dx * 0.7;
    rot.vx = dy * 0.7;
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  const release = () => {
    if (!drag) return;
    if (drag.moved < 6 && hopY <= 0.001) {
      hopV = 7.5;
      rot.vy += 9;
    }
    drag = null;
    canvas.style.cursor = "";
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  function frame(dt, t) {
    if (!drag) {
      const idle = reduceMotion ? 0 : 0.5;
      rot.vy += (idle - rot.vy) * Math.min(1, dt * 1.5);
      rot.vx += (0 - rot.vx) * Math.min(1, dt * 3);
      rot.x += (0.42 - rot.x) * Math.min(1, dt * 1.2);
      rot.x += rot.vx * dt;
      rot.y += rot.vy * dt;
    }
    if (hopY > 0 || hopV > 0) {
      hopV -= 26 * dt;
      hopY += hopV * dt;
      if (hopY <= 0) {
        hopY = 0;
        hopV = 0;
        squash = 0.28;
      }
    }
    squash *= Math.exp(-10 * dt);
    const float = reduceMotion ? 0 : Math.sin(t * 1.6) * 0.06;
    holder.position.y = hopY + float - squash * 0.4;
    holder.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);
    block.rotation.set(rot.x, rot.y, 0);
  }

  host.classList.add("is-3d");
  return stage;
}
