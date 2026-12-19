import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DetectedRoom, FloorPlanState } from '../types/cad';
import { wallLength } from '../utils/geometry';

interface Preview3DProps {
  plan: FloorPlanState;
  rooms: DetectedRoom[];
}

export const Preview3D: React.FC<Preview3DProps> = ({ plan, rooms }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const contentGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1120);
    sceneRef.current = scene;

    const rect = container.getBoundingClientRect();
    const camera = new THREE.PerspectiveCamera(
      45,
      Math.max(1, rect.width) / Math.max(1, rect.height),
      0.1,
      200
    );
    camera.position.set(10, 11, 13);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(Math.max(1, rect.width), Math.max(1, rect.height));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.target.set(4.5, 0.8, 3.2);
    controlsRef.current = controls;

    // Lights
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.9);
    scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 1.1);
    dir.position.set(12, 18, 10);
    dir.castShadow = true;
    dir.shadow.mapSize.width = 1024;
    dir.shadow.mapSize.height = 1024;
    scene.add(dir);

    const grid = new THREE.GridHelper(40, 40, 0x334155, 0x1e293b);
    grid.position.y = -0.01;
    scene.add(grid);

    const group = new THREE.Group();
    scene.add(group);
    contentGroupRef.current = group;

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      const r = container.getBoundingClientRect();
      const w = Math.max(1, r.width);
      const h = Math.max(1, r.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Rebuild 3D geometry when plan or rooms change
  useEffect(() => {
    const group = contentGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const obj = group.children[0];
      group.remove(obj);
    }

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 });
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9, side: THREE.DoubleSide });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      roughness: 0.1,
    });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.7 });
    const furnMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75 });

    // Room floor slabs
    for (const r of rooms) {
      if (r.points.length < 3) continue;
      const shape = new THREE.Shape();
      shape.moveTo(r.points[0].x / 1000, -r.points[0].y / 1000);
      for (let i = 1; i < r.points.length; i++) {
        shape.lineTo(r.points[i].x / 1000, -r.points[i].y / 1000);
      }
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      const mesh = new THREE.Mesh(geo, floorMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.005;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    // Walls with openings
    for (const w of plan.walls) {
      const lenMm = wallLength(w);
      if (lenMm < 10) continue;
      const lenM = lenMm / 1000;
      const thickM = w.thickness / 1000;
      const heightM = w.height / 1000;
      const angle = Math.atan2(w.y2 - w.y1, w.x2 - w.x1);

      const wallGroup = new THREE.Group();
      wallGroup.position.set(w.x1 / 1000, 0, w.y1 / 1000);
      wallGroup.rotation.y = -angle;

      const wallOpenings = plan.openings
        .filter((o) => o.wallId === w.id)
        .map((o) => {
          const center = o.offset * lenM;
          const half = Math.min(o.width / 1000 / 2, lenM * 0.45);
          return {
            op: o,
            start: Math.max(0, center - half),
            end: Math.min(lenM, center + half),
          };
        })
        .sort((a, b) => a.start - b.start);

      let cursor = 0;
      const addSolidSegment = (xStart: number, xEnd: number, yBottom: number, yTop: number, mat = wallMat) => {
        const segLen = xEnd - xStart;
        const segH = yTop - yBottom;
        if (segLen <= 0.01 || segH <= 0.01) return;
        const geo = new THREE.BoxGeometry(segLen, segH, thickM);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(xStart + segLen / 2, yBottom + segH / 2, 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        wallGroup.add(mesh);
      };

      for (const item of wallOpenings) {
        if (item.start > cursor) {
          addSolidSegment(cursor, item.start, 0, heightM);
        }
        const sillM = item.op.sillHeight / 1000;
        const opTopM = Math.min(heightM, (item.op.sillHeight + item.op.height) / 1000);
        // Sill below opening
        if (sillM > 0.01) {
          addSolidSegment(item.start, item.end, 0, sillM);
        }
        // Lintel above opening
        if (opTopM < heightM - 0.01) {
          addSolidSegment(item.start, item.end, opTopM, heightM);
        }
        // Glass or Door leaf
        if (item.op.type === 'window') {
          const glassGeo = new THREE.BoxGeometry(item.end - item.start, opTopM - sillM, 0.03);
          const glass = new THREE.Mesh(glassGeo, glassMat);
          glass.position.set((item.start + item.end) / 2, (sillM + opTopM) / 2, 0);
          wallGroup.add(glass);
        } else {
          const doorW = item.end - item.start;
          const doorGeo = new THREE.BoxGeometry(doorW, opTopM, 0.045);
          const door = new THREE.Mesh(doorGeo, doorMat);
          const hingeX = item.op.flipHinge ? item.end - 0.0225 : item.start + 0.0225;
          door.position.set(hingeX, opTopM / 2, (doorW / 2) * item.op.swingDir);
          door.rotation.y = Math.PI / 2;
          door.castShadow = true;
          wallGroup.add(door);
        }
        cursor = Math.max(cursor, item.end);
      }

      if (cursor < lenM) {
        addSolidSegment(cursor, lenM, 0, heightM);
      }

      group.add(wallGroup);
    }

    // Fill wall corner junctions so no 1/4-square notch appears at wall intersections
    interface CornerEp {
      x: number;
      z: number;
      ux: number;
      uz: number;
      angle: number;
      thickM: number;
      heightM: number;
    }
    const endpoints: CornerEp[] = [];
    for (const w of plan.walls) {
      const lenMm = wallLength(w);
      if (lenMm < 10) continue;
      const ux = (w.x2 - w.x1) / lenMm;
      const uz = (w.y2 - w.y1) / lenMm;
      const angle = Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
      const thickM = w.thickness / 1000;
      const heightM = w.height / 1000;
      endpoints.push({ x: w.x1 / 1000, z: w.y1 / 1000, ux, uz, angle, thickM, heightM });
      endpoints.push({ x: w.x2 / 1000, z: w.y2 / 1000, ux: -ux, uz: -uz, angle, thickM, heightM });
    }
    const visited = new Array(endpoints.length).fill(false);
    for (let i = 0; i < endpoints.length; i++) {
      if (visited[i]) continue;
      visited[i] = true;
      const cluster = [endpoints[i]];
      for (let j = i + 1; j < endpoints.length; j++) {
        if (visited[j]) continue;
        if (Math.hypot(endpoints[j].x - endpoints[i].x, endpoints[j].z - endpoints[i].z) <= 0.03) {
          visited[j] = true;
          cluster.push(endpoints[j]);
        }
      }
      if (cluster.length < 2) continue;
      const cx = cluster.reduce((s, c) => s + c.x, 0) / cluster.length;
      const cz = cluster.reduce((s, c) => s + c.z, 0) / cluster.length;
      const maxThick = Math.max(...cluster.map((c) => c.thickM));
      const maxHeight = Math.max(...cluster.map((c) => c.heightM));
      const isRightAngle =
        cluster.length === 2 &&
        Math.abs(cluster[0].ux * cluster[1].ux + cluster[0].uz * cluster[1].uz) < 0.15;

      const capGeo = isRightAngle
        ? new THREE.BoxGeometry(maxThick, maxHeight, maxThick)
        : new THREE.CylinderGeometry(maxThick / 2, maxThick / 2, maxHeight, 20);
      const cap = new THREE.Mesh(capGeo, wallMat);
      cap.position.set(cx, maxHeight / 2, cz);
      if (isRightAngle) {
        cap.rotation.y = -cluster[0].angle;
      }
      cap.castShadow = true;
      cap.receiveShadow = true;
      group.add(cap);
    }

    // Furniture
    const addBox = (
      parent: THREE.Group,
      w: number,
      h: number,
      d: number,
      x: number,
      yCenter: number,
      z: number,
      mat: THREE.Material
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, yCenter, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
    };

    for (const f of plan.furniture) {
      const baseElevM = (f.elevationMm ?? 0) / 1000;
      if (f.parts && f.parts.length > 0) {
        const furnGroup = new THREE.Group();
        furnGroup.position.set(f.x / 1000, baseElevM, f.y / 1000);
        furnGroup.rotation.y = -(f.rotation * Math.PI) / 180;
        for (const p of f.parts) {
          const pw = p.width / 1000;
          const pd = p.depth / 1000;
          const ph = p.height / 1000;
          const geo =
            p.shape === 'round'
              ? new THREE.CylinderGeometry(pw / 2, pw / 2, ph, 24)
              : new THREE.BoxGeometry(pw, ph, pd);
          const mat = p.color || f.color
            ? new THREE.MeshStandardMaterial({ color: p.color || f.color, roughness: 0.75 })
            : furnMat;
          const mesh = new THREE.Mesh(geo, mat);
          mesh.position.set(p.offsetX / 1000, (p.offsetZ + p.height / 2) / 1000, p.offsetY / 1000);
          if (p.rotation) mesh.rotation.y = -(p.rotation * Math.PI) / 180;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          furnGroup.add(mesh);
        }
        group.add(furnGroup);
      } else {
        const wM = f.width / 1000;
        const dM = f.depth / 1000;
        const hM = f.height / 1000;
        const mat = f.color
          ? new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.75 })
          : furnMat;
        const fg = new THREE.Group();
        fg.position.set(f.x / 1000, baseElevM, f.y / 1000);
        fg.rotation.y = -(f.rotation * Math.PI) / 180;

        if (f.symbol === 'sofa' || f.symbol === 'armchair') {
          const seatH = hM * 0.48;
          const armW = Math.min(0.16, wM * 0.16);
          const backD = Math.min(0.18, dM * 0.24);
          addBox(fg, wM - armW * 2, seatH, dM - backD, 0, seatH / 2, backD / 2, mat);
          addBox(fg, wM, hM, backD, 0, hM / 2, -dM / 2 + backD / 2, mat);
          addBox(fg, armW, hM * 0.75, dM, -wM / 2 + armW / 2, (hM * 0.75) / 2, 0, mat);
          addBox(fg, armW, hM * 0.75, dM, wM / 2 - armW / 2, (hM * 0.75) / 2, 0, mat);
        } else if (f.symbol === 'bed_double' || f.symbol === 'bed_single') {
          const baseH = hM * 0.65;
          addBox(fg, wM, baseH, dM, 0, baseH / 2, 0, mat);
          addBox(fg, wM, hM * 1.4, 0.08, 0, (hM * 1.4) / 2, -dM / 2 + 0.04, mat);
          const pillowMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.9 });
          if (f.symbol === 'bed_double') {
            addBox(fg, wM * 0.36, 0.12, 0.35, -wM * 0.24, baseH + 0.06, -dM / 2 + 0.28, pillowMat);
            addBox(fg, wM * 0.36, 0.12, 0.35, wM * 0.24, baseH + 0.06, -dM / 2 + 0.28, pillowMat);
          } else {
            addBox(fg, wM * 0.68, 0.12, 0.35, 0, baseH + 0.06, -dM / 2 + 0.28, pillowMat);
          }
        } else if (f.symbol === 'table_rect' || f.symbol === 'desk') {
          const topT = 0.045;
          addBox(fg, wM, topT, dM, 0, hM - topT / 2, 0, mat);
          const legS = 0.05;
          const legH = hM - topT;
          for (const lx of [-wM / 2 + legS, wM / 2 - legS]) {
            for (const lz of [-dM / 2 + legS, dM / 2 - legS]) {
              addBox(fg, legS, legH, legS, lx, legH / 2, lz, mat);
            }
          }
        } else if (f.symbol === 'table_round' || f.symbol === 'custom_round') {
          const topT = 0.045;
          const top = new THREE.Mesh(new THREE.CylinderGeometry(wM / 2, wM / 2, topT, 24), mat);
          top.position.set(0, hM - topT / 2, 0);
          top.castShadow = true;
          fg.add(top);
          const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, hM - topT, 16), mat);
          ped.position.set(0, (hM - topT) / 2, 0);
          ped.castShadow = true;
          fg.add(ped);
        } else if (f.symbol === 'chair') {
          const seatH = hM * 0.5;
          addBox(fg, wM, 0.04, dM, 0, seatH, 0, mat);
          addBox(fg, wM, hM - seatH, 0.04, 0, seatH + (hM - seatH) / 2, -dM / 2 + 0.02, mat);
          for (const lx of [-wM / 2 + 0.03, wM / 2 - 0.03]) {
            for (const lz of [-dM / 2 + 0.03, dM / 2 - 0.03]) {
              addBox(fg, 0.035, seatH, 0.035, lx, seatH / 2, lz, mat);
            }
          }
        } else if (f.symbol === 'stairs_straight') {
          const steps = 12;
          const stepD = dM / steps;
          const stepH = hM / steps;
          for (let i = 0; i < steps; i++) {
            const curH = stepH * (i + 1);
            addBox(fg, wM, stepH, stepD, 0, curH - stepH / 2, dM / 2 - stepD * (i + 0.5), mat);
          }
        } else if (f.symbol === 'stairs_spiral') {
          const r = Math.min(wM, dM) / 2;
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, hM, 16), mat);
          pole.position.set(0, hM / 2, 0);
          pole.castShadow = true;
          fg.add(pole);
          const steps = 14;
          const stepH = hM / steps;
          for (let i = 0; i < steps; i++) {
            const ang = (i * Math.PI * 2) / 12;
            const tread = new THREE.Mesh(new THREE.BoxGeometry(r * 0.9, 0.05, r * 0.35), mat);
            tread.position.set(Math.cos(ang) * (r * 0.5), stepH * (i + 0.5), Math.sin(ang) * (r * 0.5));
            tread.rotation.y = -ang;
            tread.castShadow = true;
            fg.add(tread);
          }
        } else if (f.symbol === 'elevator') {
          const frameMat = new THREE.MeshStandardMaterial({ color: f.color || 0x475569, roughness: 0.4, metalness: 0.3 });
          addBox(fg, wM, 0.08, dM, 0, 0.04, 0, frameMat);
          addBox(fg, wM, 0.08, dM, 0, hM - 0.04, 0, frameMat);
          addBox(fg, 0.08, hM, dM, -wM / 2 + 0.04, hM / 2, 0, frameMat);
          addBox(fg, 0.08, hM, dM, wM / 2 - 0.04, hM / 2, 0, frameMat);
          addBox(fg, wM, hM, 0.08, 0, hM / 2, -dM / 2 + 0.04, frameMat);
          const glass = new THREE.Mesh(new THREE.BoxGeometry(wM - 0.16, hM - 0.16, 0.03), glassMat);
          glass.position.set(0, hM / 2, dM / 2 - 0.04);
          fg.add(glass);
        } else if (f.symbol === 'pipe_vertical' || f.symbol === 'irrigation_tank') {
          const cyl = new THREE.Mesh(new THREE.CylinderGeometry(wM / 2, wM / 2, hM, 20), mat);
          cyl.position.set(0, hM / 2, 0);
          cyl.castShadow = true;
          fg.add(cyl);
        } else if (f.symbol === 'pipe_horizontal') {
          const cyl = new THREE.Mesh(new THREE.CylinderGeometry(dM / 2, dM / 2, wM, 18), mat);
          cyl.rotation.z = Math.PI / 2;
          cyl.position.set(0, hM / 2, 0);
          cyl.castShadow = true;
          fg.add(cyl);
        } else if (f.symbol === 'plant_pot') {
          const potMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 });
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(wM * 0.38, wM * 0.28, hM * 0.35, 16), potMat);
          pot.position.set(0, hM * 0.175, 0);
          pot.castShadow = true;
          fg.add(pot);
          const crown = new THREE.Mesh(new THREE.SphereGeometry(wM * 0.48, 16, 12), mat);
          crown.scale.set(1, 1.3, 1);
          crown.position.set(0, hM * 0.65, 0);
          crown.castShadow = true;
          fg.add(crown);
        } else if (f.symbol === 'fan') {
          const cyl = new THREE.Mesh(new THREE.CylinderGeometry(wM / 2, wM / 2, hM, 20), mat);
          cyl.position.set(0, hM / 2, 0);
          cyl.castShadow = true;
          fg.add(cyl);
        } else {
          addBox(fg, wM, hM, dM, 0, hM / 2, 0, mat);
        }

        group.add(fg);
      }
    }

    // LED Strips in 3D (glowing tubes with per-vertex vertical elevation support)
    for (const strip of plan.ledStrips || []) {
      if (strip.points.length < 2) continue;
      const defElevM = (strip.elevationMm ?? 2620) / 1000;
      const bFactor = Math.max(0.15, Math.min(1, (strip.brightnessPercent ?? 100) / 100));
      const ledMat = new THREE.MeshBasicMaterial({
        color: strip.color || '#fde047',
        transparent: true,
        opacity: bFactor,
      });
      for (let i = 0; i < strip.points.length - 1; i++) {
        const a = strip.points[i];
        const b = strip.points[i + 1];
        const yA = (strip.pointElevationsMm?.[i] ?? strip.elevationMm ?? 2620) / 1000;
        const yB = (strip.pointElevationsMm?.[i + 1] ?? strip.elevationMm ?? 2620) / 1000;
        const pA = new THREE.Vector3(a.x / 1000, yA || defElevM, a.y / 1000);
        const pB = new THREE.Vector3(b.x / 1000, yB || defElevM, b.y / 1000);
        const segLen = pA.distanceTo(pB);
        if (segLen < 0.02) continue;
        const segGeo = new THREE.BoxGeometry(0.028, 0.028, segLen);
        const mesh = new THREE.Mesh(segGeo, ledMat);
        mesh.position.copy(pA).add(pB).multiplyScalar(0.5);
        mesh.lookAt(pB);
        group.add(mesh);
      }
    }
  }, [plan, rooms]);

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%', position: 'relative' }}
    />
  );
};
