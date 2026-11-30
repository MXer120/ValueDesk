/**
 * A laptop in real 3D (three.js): rounded aluminium body with bevels, a machined keyboard well, every
 * key, speaker grilles, a glass trackpad, a hinge that really turns, a glass screen showing the live desk,
 * physically based materials under a studio light with reflections on a dark table. Built here, so
 * nothing to license. No third party's logo on it.
 *
 * `lid` is degrees from shut: 0 shut, 112 open. The camera is a path in metres-ish units.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ThreeCanvas } from '@remotion/three';
import { useThree } from '@react-three/fiber';
import { AbsoluteFill, continueRender, delayRender, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { COUNTS } from './shots';
import { IN, INOUT, tween } from './kit';
import { Text } from './Present';

/* The machine's size: a 16-inch body. */
const W = 3.56;
const D = 2.48;
const T_BASE = 0.066;
const T_LID = 0.042;
const SCREEN_W = 3.4;
const SCREEN_H = SCREEN_W * (1200 / 1920);

const roundedRect = (w: number, h: number, r: number) => {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
};
const slab = (w: number, d: number, t: number, r: number, bevel: number) => {
  const g = new THREE.ExtrudeGeometry(roundedRect(w - bevel * 2, d - bevel * 2, r), { depth: t - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 6, curveSegments: 18 });
  g.rotateX(-Math.PI / 2); // lies flat, thickness along y
  g.translate(0, bevel, 0);
  return g;
};

/** The screen's material, whose picture is swapped for the take's frame; holds the render until it is drawn. */
const useScreen = (src: string, dim: number) => {
  const advance = useThree((x) => x.advance);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#000000', toneMapped: false }), []);
  useEffect(() => {
    const h = delayRender(`frame ${src}`, { timeoutInMilliseconds: 60000 });
    let live = true;
    new THREE.TextureLoader().load(src, (t) => {
      if (!live) { t.dispose(); continueRender(h); return; }
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 16;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      const old = mat.map;
      mat.map = t;
      mat.needsUpdate = true;
      old?.dispose();
      advance(performance.now());
      requestAnimationFrame(() => { advance(performance.now()); continueRender(h); });
    }, undefined, () => continueRender(h));
    return () => { live = false; };
  }, [src, mat, advance]);
  mat.color.setRGB(dim, dim, dim);
  return mat;
};

const Studio: React.FC = () => {
  const { gl, scene } = useThree();
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.22;
    scene.background = new THREE.Color('#040405');
    return () => { env.dispose(); pm.dispose(); };
  }, [gl, scene]);
  return null;
};

const Rig: React.FC<{ from: [number, number, number]; to: [number, number, number]; fov: number }> = ({ from, to, fov }) => {
  const { camera } = useThree();
  const cam = camera as THREE.PerspectiveCamera;
  cam.position.set(...from);
  cam.fov = fov;
  cam.near = 0.01;
  cam.far = 200;
  cam.updateProjectionMatrix();
  cam.lookAt(...to);
  return null;
};

const Keys: React.FC<{ mat: THREE.Material }> = ({ mat }) => {
  const mesh = useMemo(() => {
    const rows = [[1, 13], [1, 14], [1.5, 13], [1.8, 12], [2.3, 11], [1, 9]];
    const pad = 0.0115;
    const area = 2.88;
    const unit = area / 14.4;
    const placed: Array<{ x: number; z: number; w: number; h: number }> = [];
    rows.forEach(([first, n], r) => {
      const hgt = r === 0 ? unit * 0.5 : unit * 0.96;
      const zz = -0.86 + (r === 0 ? 0 : unit * 0.62 + (r - 1) * (unit * 1.02));
      if (r === 5) {
        // the bottom row: a long space bar in the middle
        const small = [1, 1, 1, 1.2];
        let x = -area / 2;
        for (const w of small) { placed.push({ x: x + (w * unit) / 2, z: zz, w: w * unit - pad * 2, h: hgt }); x += w * unit; }
        const space = area - (4.2 + 1.2 + 1 + 1.5) * unit - 0;
        placed.push({ x: x + space / 2, z: zz, w: space - pad * 2, h: hgt }); x += space;
        for (const w of [1.2, 1]) { placed.push({ x: x + (w * unit) / 2, z: zz, w: w * unit - pad * 2, h: hgt }); x += w * unit; }
        placed.push({ x: x + 0.25 * unit, z: zz + hgt * 0.25, w: 0.5 * unit - pad, h: hgt * 0.46 }); x += 0.5 * unit;
        placed.push({ x: x + 0.25 * unit, z: zz - hgt * 0.25, w: 0.5 * unit - pad, h: hgt * 0.46 });
        placed.push({ x: x + 0.25 * unit, z: zz + hgt * 0.25, w: 0.5 * unit - pad, h: hgt * 0.46 }); x += 0.5 * unit;
        placed.push({ x: x + 0.25 * unit, z: zz + hgt * 0.25, w: 0.5 * unit - pad, h: hgt * 0.46 });
        return;
      }
      const rest = (area - first! * unit) / (n! - 1);
      placed.push({ x: -area / 2 + (first! * unit) / 2, z: zz, w: first! * unit - pad * 2, h: hgt - pad });
      for (let i = 0; i < n! - 1; i++) placed.push({ x: -area / 2 + first! * unit + rest * (i + 0.5), z: zz, w: rest - pad * 2, h: hgt - pad });
    });
    const g = new RoundedBoxGeometry(1, 0.014, 1, 2, 0.006);
    const m = new THREE.InstancedMesh(g, mat, placed.length);
    const o = new THREE.Object3D();
    placed.forEach((p, i) => { o.position.set(p.x, T_BASE + 0.0015, p.z); o.scale.set(p.w, 1, p.h); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.instanceMatrix.needsUpdate = true;
    return m;
  }, [mat]);
  return <primitive object={mesh} />;
};

const Grille: React.FC<{ x: number; mat: THREE.Material }> = ({ x, mat }) => {
  const mesh = useMemo(() => {
    const cols = 8;
    const rows = 56;
    const g = new THREE.CircleGeometry(0.0042, 8);
    const m = new THREE.InstancedMesh(g, mat, cols * rows);
    const o = new THREE.Object3D();
    let n = 0;
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { o.position.set(x + (c - cols / 2) * 0.0145, T_BASE + 0.0006, -0.86 + r * 0.0178); o.rotation.x = -Math.PI / 2; o.updateMatrix(); m.setMatrixAt(n++, o.matrix); }
    m.instanceMatrix.needsUpdate = true;
    return m;
  }, [x, mat]);
  return <primitive object={mesh} />;
};

const Machine: React.FC<{ lid: number; src: string; dim: number }> = ({ lid, src, dim }) => {
  const screen = useScreen(src, dim);
  const m = useMemo(() => ({
    body: new THREE.MeshStandardMaterial({ color: '#2a2b2e', metalness: 0.85, roughness: 0.55 }),
    well: new THREE.MeshStandardMaterial({ color: '#0c0c0e', metalness: 0.5, roughness: 0.75 }),
    key: new THREE.MeshStandardMaterial({ color: '#0a0a0b', metalness: 0.15, roughness: 0.48 }),
    track: new THREE.MeshPhysicalMaterial({ color: '#1b1c1e', metalness: 0.4, roughness: 0.55, clearcoat: 0.15, clearcoatRoughness: 0.6 }),
    hole: new THREE.MeshBasicMaterial({ color: '#000000' }),
    bezel: new THREE.MeshStandardMaterial({ color: '#030304', metalness: 0.1, roughness: 0.12 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0, roughness: 0.05, transparent: true, opacity: 0.045, clearcoat: 1, envMapIntensity: 1.6 }),
    hinge: new THREE.MeshStandardMaterial({ color: '#0c0c0d', metalness: 0.4, roughness: 0.7 }),
    foot: new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.9 }),
  }), []);
  const g = useMemo(() => ({
    base: slab(W, D, T_BASE, 0.17, 0.014),
    lid: slab(W, D - 0.02, T_LID, 0.17, 0.012),
    well: (() => { const s = new THREE.ShapeGeometry(roundedRect(2.98, 1.26, 0.03), 8); s.rotateX(-Math.PI / 2); return s; })(),
    track: new RoundedBoxGeometry(1.34, 0.004, 0.74, 3, 0.002),
    hinge: new THREE.CylinderGeometry(0.03, 0.03, 2.36, 24),
    bezel: (() => { const s = new THREE.ShapeGeometry(roundedRect(W - 0.05, D - 0.07, 0.15), 24); s.rotateX(-Math.PI / 2); return s; })(),
  }), []);
  const a = THREE.MathUtils.degToRad(lid);
  // the lid's panel: inner face looks at the keys when shut
  return (
    <group position={[0, 0.01, 0]}>
      <mesh geometry={g.base} material={m.body} position={[0, 0, 0]} castShadow receiveShadow />
      <mesh geometry={g.well} material={m.well} position={[0, T_BASE + 0.0005, -0.25]} />
      <Keys mat={m.key} />
      <Grille x={-1.62} mat={m.hole} />
      <Grille x={1.62} mat={m.hole} />
      <mesh geometry={g.track} material={m.track} position={[0, T_BASE + 0.0002, 0.79]} />
      <mesh geometry={g.hinge} material={m.hinge} position={[0, T_BASE + 0.006, -D / 2 + 0.018]} rotation={[0, 0, Math.PI / 2]} />
      {/* hinge axis at the back edge */}
      <group position={[0, T_BASE + 0.012, -D / 2 + 0.018]} rotation={[-a, 0, 0]}>
        {/* the lid is built as if shut and extending forward from the hinge */}
        <group position={[0, 0, (D - 0.02) / 2 - 0.004]}>
          <mesh geometry={g.lid} material={m.body} position={[0, 0.002, 0]} castShadow />
          {/* underside: bezel and screen, facing down when shut */}
          <group position={[0, 0, 0]} rotation={[Math.PI, 0, 0]}>
            <mesh geometry={g.bezel} material={m.bezel} position={[0, 0.0005, 0]} />
            <mesh position={[0, 0.0012, 0.01]} rotation={[-Math.PI / 2, 0, 0]} material={screen}>
              <planeGeometry args={[SCREEN_W, SCREEN_H]} />
            </mesh>
            <mesh position={[0, 0.002, 0.01]} rotation={[-Math.PI / 2, 0, 0]} material={m.glass}>
              <planeGeometry args={[SCREEN_W, SCREEN_H]} />
            </mesh>
          </group>
        </group>
      </group>
      {/* what the screen throws on the keys */}
      {dim > 0.02 && <pointLight position={[0, 0.9, -0.9]} intensity={0.55 * dim * Math.sin(a * 0.5)} color="#9fd4c4" distance={4} />}
    </group>
  );
};

export type Laptop3DProps = {
  take: string;
  from?: number;
  rate?: number;
  /** Camera position and target, start and end. */
  cam: { a: { pos: [number, number, number]; look: [number, number, number]; fov: number }; b: { pos: [number, number, number]; look: [number, number, number]; fov: number } };
  /** [second, degrees] */
  lid?: Array<[number, number]>;
  text?: string;
  textAt?: number;
  textUntil?: number;
  /** Seconds the camera's move starts and ends (default: the whole scene). */
  camStart?: number;
  camEnd?: number;
};

export const Laptop3D: React.FC<Laptop3DProps & { len: number }> = ({ len, take, from = 0, rate = 1, cam, lid = [[0, 112]], text, textAt = 14, textUntil, camStart = 0, camEnd }) => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const t = f / 60;
  const e = interpolate(f, [camStart * 60, camEnd ? camEnd * 60 : len], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: INOUT });
  const mix = (x: [number, number, number], y: [number, number, number]): [number, number, number] => [x[0] + (y[0] - x[0]) * e, x[1] + (y[1] - x[1]) * e, x[2] + (y[2] - x[2]) * e];
  let ang = lid[0]![1];
  for (let i = 1; i < lid.length; i++) {
    const [t0, v0] = lid[i - 1]!;
    const [t1, v1] = lid[i]!;
    if (t >= t0) ang = interpolate(t, [t0, t1], [v0, v1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: (x) => x * x * (3 - 2 * x) });
  }
  const n = Math.min(COUNTS[take] ?? 1, Math.max(1, Math.round((from + t * rate) * 60) + 1));
  const src = staticFile(`footage/${take}/f${String(n).padStart(5, '0')}.jpg`);
  // the screen dims only in the last few degrees, as a real panel's light is shut in
  const dim = interpolate(ang, [0, 6, 22], [0, 0.25, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: '#040405', opacity: tween(f, 0, 14, 0, 1) }}>
      <ThreeCanvas width={width} height={height} linear={false} flat={false} shadows gl={{ antialias: true, preserveDrawingBuffer: true }} camera={{ fov: cam.a.fov, position: cam.a.pos }}>
        <Studio />
        <Rig from={mix(cam.a.pos, cam.b.pos)} to={mix(cam.a.look, cam.b.look)} fov={cam.a.fov + (cam.b.fov - cam.a.fov) * e} />
        <Machine lid={ang} src={src} dim={dim} />
        {/* soft key from above and behind the camera, a thin rim from behind the lid */}
        <spotLight position={[1.5, 6, 5]} angle={0.42} penumbra={1} intensity={5} color="#e6ebee" castShadow shadow-mapSize={[1024, 1024]} />
        <spotLight position={[-5, 3, -4]} target-position={[0, 0.6, -1]} angle={0.5} penumbra={1} intensity={2.5} color="#c5d8ff" />
        {/* the table: dark, a little glossy, catches the machine */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} receiveShadow>
          <planeGeometry args={[60, 60]} />
          <meshStandardMaterial color="#040405" metalness={0.4} roughness={0.55} />
        </mesh>
      </ThreeCanvas>
      <AbsoluteFill style={{ background: '#050505', opacity: interpolate(ang, [3, 20], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) }} />
      {text && <AbsoluteFill style={{ background: 'linear-gradient(90deg, #050505c0 0%, #05050500 40%)' }} />}
      {text && <Text text={text} at={textAt} until={textUntil ?? len - 6} x="left" size={72} />}
    </AbsoluteFill>
  );
};

export { IN };
