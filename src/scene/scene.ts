import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DirectionalLight, DoubleSide, ExtrudeGeometry, FrontSide, Group, HemisphereLight, InstancedMesh,
  LatheGeometry, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene,
  ShadowMaterial, Shape, ShapeGeometry, Vector2, WebGLRenderer, type Material, type Texture,
} from "three";
import { addressSide, letterSheet, plainSide } from "./textures.ts";

const W = 4.4, H = 3.0;
const { clamp, lerp } = MathUtils;
/** 0 to 1 as p crosses a..b, eased at both ends. */
const during = (p: number, a: number, b: number) => {
  const t = clamp((p - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  head: string;
  text: string;
  marks: [number, number][];
  still: boolean;
}
export interface MailScene {
  setProgress(p: number): void;
  setPointer(x: number, y: number): void;
  setVisible(v: boolean): void;
  dispose(): void;
}

const poly = (pts: [number, number][]) => new Shape(pts.map(([x, y]) => new Vector2(x, y)));

/** Shape geometry with texture coordinates measured against the whole envelope. */
function paper(shape: Shape): BufferGeometry {
  const g = new ShapeGeometry(shape);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / W + 0.5, pos.getY(i) / H + 0.5);
  return g;
}

export function createScene({ canvas, head, text, marks, still }: SceneOptions): MailScene {
  const small = window.innerWidth < 760;
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 60);
  camera.position.z = 14;

  scene.add(new HemisphereLight("#ffffff", "#ffeebc", 1.75));
  const sun = new DirectionalLight("#fffaf0", 1.8);
  sun.position.set(-3.2, 5, 11);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 9, bottom: -9, near: 1, far: 30 });
  sun.shadow.radius = 9;
  sun.shadow.bias = -0.001;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);

  const wall = new Mesh(new PlaneGeometry(60, 40), new ShadowMaterial({ color: "#6b4a00", opacity: 0.17 }));
  wall.position.z = -2.6;
  wall.receiveShadow = true;
  scene.add(wall);

  const paperMat = (map: Texture, side: typeof FrontSide | typeof DoubleSide = DoubleSide, color = "#ffffff") => new MeshStandardMaterial({ map, color, roughness: 0.85, side });
  const mesh = (g: BufferGeometry, m: Material | Material[], cast = true) => {
    const x = new Mesh(g, m);
    x.castShadow = cast;
    x.receiveShadow = true;
    return x;
  };

  /* The envelope */
  const envelope = new Group();
  const w = W / 2, h = H / 2;
  const outside = plainSide();
  const front = mesh(paper(poly([[-w, -h], [w, -h], [w, h], [-w, h]])), paperMat(addressSide(false), FrontSide));
  front.rotation.y = Math.PI;
  front.position.z = -0.05;
  const lining = mesh(new PlaneGeometry(W, H), new MeshStandardMaterial({ color: "#17429b", roughness: 0.9 }), false);
  lining.position.z = -0.045;
  const sideL = mesh(paper(poly([[-w, -h], [0.25, -0.15], [-w, h]])), paperMat(outside, DoubleSide, "#efeade"));
  const sideR = mesh(paper(poly([[w, -h], [w, h], [-0.25, -0.15]])), paperMat(outside, DoubleSide, "#e6e0d0"));
  const bottom = mesh(paper(poly([[-w, -h], [w, -h], [0.18, 0.1], [-0.18, 0.1]])), paperMat(outside, DoubleSide, "#f8f5ec"));
  sideL.position.z = 0.03;
  sideR.position.z = 0.034;
  bottom.position.z = 0.045;
  const flap = new Group();
  const flapShape = paper(poly([[-w, h], [w, h], [0.22, -0.3], [-0.22, -0.3]]));
  flapShape.translate(0, -h, 0);
  const flapOut = mesh(flapShape, paperMat(outside, FrontSide));
  const flapIn = mesh(flapShape, new MeshStandardMaterial({ color: "#17429b", roughness: 0.9, side: 1 }), false);
  flap.add(flapOut, flapIn);
  flap.position.y = h;
  envelope.add(front, lining, sideL, sideR, bottom, flap);
  scene.add(envelope);

  /* The letter */
  const sheet = letterSheet(head, text, marks);
  const LW = 4.0, LH = 2.75;
  const letter = new Group();
  letter.add(mesh(new BoxGeometry(LW, LH, 0.018), [0, 1, 2, 3, 4, 5].map((i) => (i === 4 ? paperMat(sheet.texture, FrontSide) : new MeshStandardMaterial({ color: "#f3efe2" })))));
  const beam = new Mesh(new PlaneGeometry(LW + 0.24, 0.05), new MeshBasicMaterial({ color: "#d4231b", transparent: true }));
  const glow = new Mesh(new PlaneGeometry(LW + 0.24, 0.5), new MeshBasicMaterial({ color: "#d4231b", transparent: true, opacity: 0.12 }));
  beam.position.z = 0.09;
  glow.position.set(0, 0.25, -0.01);
  beam.add(glow);
  letter.add(beam);
  scene.add(letter);

  /* The rubber stamp */
  const stamp = new Group();
  const lacquer = new MeshStandardMaterial({ color: "#d4231b", roughness: 0.28, metalness: 0.05 });
  const dark = new MeshStandardMaterial({ color: "#211c12", roughness: 0.6 });
  const profile = [[0, 0], [0.46, 0], [0.46, 0.14], [0.2, 0.26], [0.15, 0.55], [0.17, 0.85], [0.34, 1.12], [0.4, 1.4], [0.33, 1.66], [0.16, 1.8], [0, 1.84]].map(([x, y]) => new Vector2(x, y));
  const handle = mesh(new LatheGeometry(profile, 48), lacquer);
  handle.position.y = 0.34;
  const block = new Shape();
  block.moveTo(-1.05, -0.4).lineTo(1.05, -0.4).lineTo(1.05, 0.4).lineTo(-1.05, 0.4);
  const base = mesh(new ExtrudeGeometry(block, { depth: 0.24, bevelSize: 0.05, bevelThickness: 0.04, bevelSegments: 4 }), dark);
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.1;
  const rubber = mesh(new BoxGeometry(2, 0.09, 0.74), new MeshStandardMaterial({ color: "#a01710", roughness: 1 }));
  rubber.position.y = 0.045;
  const collar = mesh(new CylinderGeometry(0.47, 0.47, 0.05, 48), new MeshStandardMaterial({ color: "#ffcc00", roughness: 0.4 }));
  collar.position.y = 0.4;
  stamp.add(handle, base, rubber, collar);
  scene.add(stamp);

  /* Everyone else's mail */
  const each = small ? 7 : 13;
  const flat = new BoxGeometry(1.5, 1.026, 0.02);
  const blank = new MeshStandardMaterial({ color: "#f6f3e9" });
  const flocks = [false, true].map((spam) => {
    const face = paperMat(addressSide(spam, 512), FrontSide);
    const m = new InstancedMesh(flat, [blank, blank, blank, blank, face, face], each);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const birds = flocks.flatMap((m) =>
    Array.from({ length: each }, (_, i) => ({ m, i, lane: rnd(), along: rnd(), z: -1.9 + rnd() * 1.5, speed: 0.6 + rnd() * 0.7, spin: rnd() * 6.28, tilt: (rnd() - 0.5) * 1.2, size: 0.6 + rnd() * 0.55 })),
  );
  // Spread the starting points evenly so the stream never bunches up.
  birds.forEach((b, i) => (b.along = (i * 0.618) % 1));

  let viewW = 13, viewH = 7.5, narrow = false, home = { x: 3, y: 0, s: 1 };
  const dummy = new Object3D();
  let target = 0, p = 0, px = 0, py = 0, mx = 0, my = 0, clock = 0;

  function pose() {
    const out = during(p, 0.03, 0.24);
    for (const b of birds) {
      const t = (b.along + clock * 0.012 * b.speed) % 1;
      let x: number, y: number;
      if (narrow) {
        x = lerp(-viewW * 0.75, viewW * 0.75, t);
        y = lerp(-viewH * 0.52, -viewH * 0.02, b.lane) + t * 0.5;
      } else {
        y = lerp(-viewH * 0.68, viewH * 0.68, t);
        x = lerp(0.4, viewW * 0.56, b.lane) + t * 1.4 - 0.7;
      }
      const dx = x - home.x, dy = y - home.y, d = Math.hypot(dx, dy) || 1;
      dummy.position.set(x + (dx / d) * out * 9, y + (dy / d) * out * 7, b.z);
      dummy.rotation.set(Math.sin(clock * 0.3 * b.speed + b.spin) * 0.3, Math.sin(clock * 0.24 + b.spin * 2) * 0.45, b.tilt + Math.sin(clock * 0.2 + b.spin) * 0.12);
      dummy.scale.setScalar(b.size * (narrow ? 0.72 : 1) * (1 - out * 0.4));
      dummy.updateMatrix();
      b.m.setMatrixAt(b.i, dummy.matrix);
    }
    flocks.forEach((f) => { f.instanceMatrix.needsUpdate = true; f.visible = out < 0.999; });

    const turn = during(p, 0.02, 0.2), open = during(p, 0.17, 0.3), rise = during(p, 0.28, 0.42), show = during(p, 0.4, 0.53), away = during(p, 0.42, 0.56);
    const bob = Math.sin(clock * 0.8) * 0.07 * (1 - show);
    const s = home.s;
    const rx = lerp(0.08, -0.1, turn) + my * 0.12 * (1 - show), ry = lerp(Math.PI - 0.42, -0.24, turn) + mx * 0.2 * (1 - show), rz = lerp(0.13, -0.03, turn);
    const drop = open * 0.75 + away * 7;
    envelope.position.set(home.x, home.y + bob - drop * s - (narrow ? (1 - turn) * viewH * 0.085 : 0), lerp(0.5, 0.2, turn) - away * 0.8);
    envelope.rotation.set(rx - away * 0.5, ry, rz);
    envelope.scale.setScalar(s * lerp(1.06, 1, turn));
    envelope.visible = away < 0.999;
    flap.rotation.x = lerp(0, -Math.PI - 0.2, open);
    flap.position.z = lerp(0.06, -0.03, open);

    // The letter follows the envelope until it is clear of it, then turns to face the reader.
    dummy.position.set(0, rise * 2.25 - 0.06, 0);
    dummy.position.multiplyScalar(envelope.scale.x).applyEuler(envelope.rotation).add(envelope.position);
    if (away > 0) dummy.position.y += away * 7 * s;
    const hit = 0.87;
    const kick = Math.max(0, 1 - Math.abs(p - hit - 0.012) / 0.022) * (p > hit ? 1 : 0);
    letter.position.set(lerp(dummy.position.x, home.x, show), lerp(dummy.position.y, home.y + Math.sin(clock * 0.7) * 0.035, show), lerp(dummy.position.z, 0.6, show) - kick * 0.3);
    letter.rotation.set(lerp(envelope.rotation.x, -0.07 + my * 0.05, show) + kick * 0.05, lerp(envelope.rotation.y, -0.2 + mx * 0.09, show), lerp(rz, 0.035, show) - kick * 0.02);
    letter.scale.setScalar(s * lerp(0.98, 1.24, show));
    letter.visible = p > 0.15;

    const read = clamp((p - 0.54) / 0.16, 0, 1);
    beam.visible = read > 0 && read < 1;
    beam.position.y = lerp(LH / 2, -LH / 2, read);
    sheet.draw(read, p >= hit);

    // In from the upper right, down onto the letter, and away again.
    const arrive = during(p, 0.77, hit), leave = during(p, hit + 0.01, 0.96), lift = 1 - arrive + leave;
    stamp.visible = p > 0.765 && leave < 1;
    const ls = letter.scale.x;
    dummy.position.set(0.83, -0.81, 0.02).multiplyScalar(ls);
    dummy.position.applyEuler(letter.rotation).add(letter.position);
    stamp.position.set(dummy.position.x + lift * 3.4, dummy.position.y + lift * 3.6, dummy.position.z + lift * 3 + 0.02);
    // The stamp is modelled standing up; tip it so its face meets the paper.
    stamp.rotation.set(Math.PI / 2 - lift * 0.75, lift * 0.5, 0.17 + lift * 0.3, "ZXY");
    stamp.rotation.z = 0.17 - lift * 0.4;
    stamp.scale.setScalar(ls * 0.74);
  }

  function resize() {
    const { clientWidth: cw, clientHeight: ch } = canvas;
    if (!cw || !ch) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.75 : 2));
    renderer.setSize(cw, ch, false);
    camera.aspect = cw / ch;
    camera.updateProjectionMatrix();
    viewH = 2 * 14 * Math.tan(MathUtils.degToRad(15));
    viewW = viewH * camera.aspect;
    narrow = cw < 860;
    home = narrow ? { x: 0, y: -viewH * 0.2, s: Math.min(0.8, (viewW * 0.88) / (LW * 1.24)) } : { x: viewW * 0.232, y: 0, s: Math.min(1.08, (viewW * 0.41) / (LW * 1.24)) };
    draw();
  }
  function draw() {
    pose();
    renderer.render(scene, camera);
  }

  let frame = 0, visible = true, then = 0;
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - then) / 1000);
    then = now;
    clock += dt;
    const k = 1 - Math.exp(-dt * 7);
    p += (target - p) * k;
    mx += (px - mx) * k * 0.6;
    my += (py - my) * k * 0.6;
    draw();
  }
  const sync = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (still || !visible || document.hidden) return;
    then = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  document.addEventListener("visibilitychange", sync);
  sync();

  return {
    setProgress(v) {
      target = v;
      if (!still) return;
      // Reduced motion: jump between finished poses.
      const pose = v < 0.17 ? 0 : v < 0.5 ? 0.36 : v < 0.83 ? 0.74 : 1;
      if (pose !== p) { p = pose; draw(); }
    },
    setPointer(x, y) { px = x; py = y; },
    setVisible(v) { if (v !== visible) { visible = v; sync(); } },
    dispose() {
      cancelAnimationFrame(frame);
      ro.disconnect();
      document.removeEventListener("visibilitychange", sync);
      scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        for (const m of [o.material].flat() as MeshStandardMaterial[]) { m.map?.dispose(); m.dispose(); }
        if (o instanceof InstancedMesh) o.dispose();
      });
      renderer.dispose();
    },
  };
}
