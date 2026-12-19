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
          door.position.set(item.start + doorW * 0.15, opTopM / 2, (doorW / 2) * item.op.swingDir);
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

    // Furniture
    for (const f of plan.furniture) {
      if (f.parts && f.parts.length > 0) {
        const furnGroup = new THREE.Group();
        furnGroup.position.set(f.x / 1000, 0, f.y / 1000);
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
        const geo =
          f.symbol === 'table_round' || f.symbol === 'custom_round'
            ? new THREE.CylinderGeometry(wM / 2, wM / 2, hM, 24)
            : new THREE.BoxGeometry(wM, hM, dM);
        const mat = f.color
          ? new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.75 })
          : furnMat;
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(f.x / 1000, hM / 2, f.y / 1000);
        mesh.rotation.y = -(f.rotation * Math.PI) / 180;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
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
