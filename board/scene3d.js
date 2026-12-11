Board.scene3d = (() => {
  const { run } = Board;
  const MAX_SIDE = 2048;
  const state = { current: null, renderer: null, webgl: false };
  const turned = { yaw: 0, pitch: 0, x: 0, y: 0, zoom: 0 };
  const RAD_PER_POINT = 0.007, PITCH_LIMIT = 1.45, PAN_LIMIT = 1500, ZOOM_MIN = -0.9, ZOOM_MAX = 1.8;
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  const raycaster = new THREE.Raycaster();

  const MESH = /Mesh$/;
  const beating = (Base, counted) => {
    const wrapped = function (...args) {
      if (counted) Board.caps.spend("meshes");
      Board.beat();
      const made = Reflect.construct(Base, args, new.target || wrapped);
      Board.beat();
      return made;
    };
    Object.setPrototypeOf(wrapped, Base);
    wrapped.prototype = Base.prototype;
    Object.defineProperty(wrapped, "name", { value: Base.name });
    if (counted) Base.prototype.constructor = wrapped;
    return wrapped;
  };

  const three = {};
  for (const key of Object.getOwnPropertyNames(THREE)) {
    const value = THREE[key];
    three[key] = typeof value === "function" && /^[A-Z]/.test(key) ? beating(value, MESH.test(key)) : value;
  }

  const turn = (dx, dy, px = 0, py = 0, dz = 0) => {
    turned.yaw -= dx * RAD_PER_POINT;
    turned.pitch = clamp(turned.pitch + dy * RAD_PER_POINT, -PITCH_LIMIT, PITCH_LIMIT);
    turned.x = clamp(turned.x + px, -PAN_LIMIT, PAN_LIMIT);
    turned.y = clamp(turned.y + py, -PAN_LIMIT, PAN_LIMIT);
    turned.zoom = clamp(turned.zoom + dz, ZOOM_MIN, ZOOM_MAX);
  };
  const home = () => { turned.yaw = 0; turned.pitch = 0; turned.x = 0; turned.y = 0; turned.zoom = 0; };
  const orbitedBy = () => turned.yaw !== 0 || turned.pitch !== 0;
  const movedBy = () => turned.x !== 0 || turned.y !== 0 || turned.zoom !== 0;
  const turnedBy = () => orbitedBy() || movedBy();

  const orbited = (camera, opts) => {
    if ((opts && opts.fixed) || !orbitedBy()) return camera;
    camera.updateMatrixWorld(true);
    const from = camera.getWorldPosition(new THREE.Vector3());
    const ahead = camera.getWorldDirection(new THREE.Vector3());
    const pivot = from.clone().addScaledVector(ahead, Math.max(0, -from.dot(ahead)));
    const off = from.clone().sub(pivot);
    const length = off.length();
    if (length < 1e-6) return camera;
    const azimuth = Math.atan2(off.x, off.z) + turned.yaw;
    const lift = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, Math.atan2(off.y, Math.hypot(off.x, off.z)) + turned.pitch));
    const aimed = camera.clone();
    aimed.position.set(pivot.x + length * Math.cos(lift) * Math.sin(azimuth), pivot.y + length * Math.sin(lift), pivot.z + length * Math.cos(lift) * Math.cos(azimuth));
    aimed.up.set(0, 1, 0);
    aimed.lookAt(pivot);
    return aimed;
  };

  const framed = (camera, box, opts) => {
    if ((opts && opts.fixed) || !movedBy()) return camera;
    camera.updateMatrixWorld(true);
    const from = camera.getWorldPosition(new THREE.Vector3());
    const ahead = camera.getWorldDirection(new THREE.Vector3());
    const reach = -from.dot(ahead);
    const depth = reach > 0.1 ? reach : Math.max(0.1, from.length());
    const frame = camera.isOrthographicCamera ? camera.top - camera.bottom : 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const zoom = Math.exp(turned.zoom);
    const perPoint = frame / camera.zoom / zoom / box.h;
    const aimed = camera.clone();
    aimed.translateX(-turned.x * perPoint);
    aimed.translateY(turned.y * perPoint);
    aimed.zoom = camera.zoom * zoom;
    aimed.updateMatrixWorld(true);
    return aimed;
  };

  const FIT_MARGIN = 0.95, FIT_REACH = 1.25;
  const fitted = (camera, box) => {
    if (!camera.isPerspectiveCamera) return camera;
    camera.updateMatrixWorld(true);
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom, tx = ty * box.w / box.h;
    const point = new THREE.Vector3();
    let back = 0;
    state.current.scene.traverseVisible((o) => {
      if (!o.isMesh || !o.geometry || (o.material && o.material.opacity <= 0.01)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const { min, max } = o.geometry.boundingBox, corners = [];
      let reach = 0;
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        point.set(x, y, z).applyMatrix4(o.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
        const depth = -point.z;
        if (depth <= camera.near * 2) return;
        reach = Math.max(reach, Math.abs(point.x) / (depth * tx), Math.abs(point.y) / (depth * ty));
        corners.push([Math.abs(point.x), Math.abs(point.y), depth]);
      }
      if (reach <= 1 || reach > FIT_REACH) return;
      for (const [x, y, depth] of corners) back = Math.max(back, x / (FIT_MARGIN * tx) - depth, y / (FIT_MARGIN * ty) - depth);
    });
    if (back <= 0) return camera;
    const aimed = camera.clone();
    aimed.position.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), -back);
    aimed.updateMatrixWorld(true);
    return aimed;
  };

  const within = (o, top) => { for (let n = o; top && n; n = n.parent) if (n === top) return true; return false; };
  const shown = (o) => { for (let n = o; n; n = n.parent) if (n.visible === false) return false; return true; };
  const blocks = (o) => o.isMesh && shown(o) && !o.userData.see && !(o.material && o.material.transparent && o.material.opacity < 0.5);

  let shared = {};

  const release = (current) => {
    if (!current) return;
    const free = (material) => (Array.isArray(material) ? material : [material]).forEach((m) => m && m.dispose());
    current.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) free(o.material); });
    Object.values(shared).forEach((geometry) => geometry.dispose());
    shared = {};
  };

  const reset = () => {
    release(state.current);
    home();
    Board.run.made.meshes = 0;
    const scene = new THREE.Scene();
    const light = new THREE.PointLight(0xffffff, 3, 0, 0);
    light.position.set(5, 4, 6);
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambient, light);
    state.current = { scene, light, ambient };
  };

  const warm = () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 0.6), new THREE.PointLight(0xffffff, 3, 0, 0));
    const geometry = new THREE.SphereGeometry(1, 8, 6);
    for (const Material of [THREE.MeshStandardMaterial, THREE.MeshBasicMaterial, THREE.MeshPhongMaterial, THREE.MeshLambertMaterial]) scene.add(new THREE.Mesh(geometry, new Material()));
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 5);
    state.renderer.setSize(64, 64, false);
    state.renderer.render(scene, camera);
  };

  const canWebgl = () => {
    const probe = new OffscreenCanvas(1, 1);
    return probe.getContext("webgl2") !== null || probe.getContext("webgl") !== null;
  };

  const init = () => {
    try {
      if (!canWebgl()) throw new Error("no WebGL");
      state.renderer = new THREE.WebGLRenderer({ canvas: new OffscreenCanvas(64, 64), antialias: true, alpha: true, preserveDrawingBuffer: true });
      state.renderer.setPixelRatio(1);
      warm();
      state.webgl = true;
    } catch (error) {
      state.renderer = null;
      state.webgl = false;
    }
    reset();
    return state.webgl;
  };

  const round = (x) => Math.round(x * 1000) / 1000;
  const keyOf = (box) => [box.x, box.y, box.w, box.h].map((v) => Math.round(v * 10) / 10).join(",");

  const unit = (key, make) => shared[key] || (shared[key] = make());
  const size = (v) => Math.max(1e-4, Number(v) || 1e-4);
  const matte = (color, extra = {}) => {
    const { flat, ...rest } = extra;
    return flat ? new THREE.MeshBasicMaterial({ color, ...rest }) : new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...rest });
  };
  const add = (object) => { Board.caps.spend("meshes"); state.current.scene.add(object); return object; };
  const vec3 = (p) => new THREE.Vector3(p[0], p[1], p[2]);
  const UP = new THREE.Vector3(0, 1, 0);
  const cylinder = () => unit("cylinder", () => new THREE.CylinderGeometry(1, 1, 1, 24, 1));

  const ball = (r, color, extra) => add(new THREE.Mesh(unit(`ball:${size(r)}`, () => new THREE.SphereGeometry(size(r), 40, 28)), matte(color, extra)));

  const rod = (a, b, r, color, extra) => {
    const body = new THREE.Mesh(cylinder(), matte(color, extra));
    const made = new THREE.Group();
    made.add(body);
    made.material = body.material;
    made.aim = (p, q) => {
      const from = vec3(p), d = vec3(q).sub(from), length = d.length();
      made.position.copy(from).addScaledVector(d, 0.5);
      body.scale.set(size(r), size(length), size(r));
      if (length > 1e-6) made.quaternion.setFromUnitVectors(UP, d.normalize());
      return made;
    };
    return add(made.aim(a, b));
  };

  const path = (points, r, color, extra = {}) => {
    const { closed = false, ...look } = extra;
    const curve = new THREE.CatmullRomCurve3(points.map(vec3), closed, "centripetal");
    return add(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, points.length * 2), size(r), 10, closed), matte(color, look)));
  };

  const plate = (w, d, r) => {
    const x = w / 2, z = d / 2, c = Math.min(r, x, z);
    const s = new THREE.Shape();
    s.moveTo(-x + c, -z);
    s.lineTo(x - c, -z); s.quadraticCurveTo(x, -z, x, -z + c);
    s.lineTo(x, z - c); s.quadraticCurveTo(x, z, x - c, z);
    s.lineTo(-x + c, z); s.quadraticCurveTo(-x, z, -x, z - c);
    s.lineTo(-x, -z + c); s.quadraticCurveTo(-x, -z, -x + c, -z);
    return s;
  };

  const rounded = (w, h, d, r) => {
    const b = Math.min(r, w / 2, h / 2, d / 2) * 0.4;
    const geometry = new THREE.ExtrudeGeometry(plate(w - 2 * b, d - 2 * b, Math.max(1e-3, r - b)), { depth: h - 2 * b, bevelEnabled: b > 1e-4, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 5 });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, -(h - 2 * b) / 2, 0);
    return geometry;
  };

  const box = (w, h, d, color, extra = {}) => {
    const { round = 0, edge, ...look } = extra;
    const key = `${w}:${h}:${d}:${round}`;
    const geometry = unit("box" + key, () => (round > 0 ? rounded(w, h, d, round) : new THREE.BoxGeometry(w, h, d)));
    const mesh = new THREE.Mesh(geometry, matte(color, look));
    if (edge !== undefined) mesh.add(new THREE.LineSegments(unit("edges" + key, () => new THREE.EdgesGeometry(geometry, 35)), new THREE.LineBasicMaterial({ color: edge })));
    return add(mesh);
  };

  const group = (...parts) => {
    const made = new THREE.Group();
    for (const part of parts.flat()) made.add(part);
    return add(made);
  };

  const arrow = (a, b, color, r = 0.04, extra) => {
    const material = matte(color, extra);
    const shaft = new THREE.Mesh(cylinder(), material);
    const head = new THREE.Mesh(unit("head", () => new THREE.ConeGeometry(1, 1, 28)), material);
    const made = new THREE.Group();
    made.add(shaft, head);
    made.material = material;
    made.aim = (p, q) => {
      const from = vec3(p), d = vec3(q).sub(from), length = d.length(), tip = Math.min(length * 0.45, size(r) * 7), stem = Math.max(0, length - tip);
      made.position.copy(from);
      if (length > 1e-6) made.quaternion.setFromUnitVectors(UP, d.normalize());
      shaft.visible = head.visible = length > 0.03;
      shaft.position.set(0, stem / 2, 0);
      shaft.scale.set(size(r), size(stem), size(r));
      head.position.set(0, length - tip / 2, 0);
      head.scale.set(size(r) * 2.6, size(tip), size(r) * 2.6);
      return made;
    };
    return add(made.aim(a, b));
  };

  const fly = (camera, from, to, s) => {
    const u = Math.max(0, Math.min(1, Number(s) || 0));
    const between = (a, b) => a.map((v, i) => v + (b[i] - v) * u);
    camera.position.set(...between(from.at, to.at));
    camera.lookAt(...between(from.look, to.look));
  };

  const summarize = (camera, box, place) => {
    const { scene, light } = state.current;
    const lights = [];
    const spheres = [];
    scene.traverse((o) => {
      if (o.isLight && !o.isAmbientLight && !o.isHemisphereLight) lights.push(o);
      if (o.isMesh && o.geometry && o.geometry.type === "SphereGeometry") spheres.push(o);
    });
    const lightPos = light.getWorldPosition(new THREE.Vector3());
    const lightAt = lightPos.clone().applyMatrix4(camera.matrixWorldInverse).z < 0 ? place(lightPos.x, lightPos.y, lightPos.z) : null;
    const found = [];
    for (const mesh of spheres) {
      const c = mesh.getWorldPosition(new THREE.Vector3());
      const ndc = c.clone().project(camera);
      if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1 || Math.abs(ndc.z) > 1) continue;
      const scale = mesh.getWorldScale(new THREE.Vector3());
      const radius = (mesh.geometry.parameters.radius || 1) * Math.max(scale.x, scale.y, scale.z);
      const sum = new THREE.Vector3();
      for (const lamp of lights) {
        const from = lamp.getWorldPosition(new THREE.Vector3());
        const target = lamp.isDirectionalLight ? lamp.target.getWorldPosition(new THREE.Vector3()) : c;
        sum.add(from.sub(target).normalize().multiplyScalar(lamp.intensity));
      }
      const center = place(c.x, c.y, c.z);
      let toward = null;
      if (sum.lengthSq() > 1e-12) {
        sum.normalize().multiplyScalar(radius).add(c);
        const tip = place(sum.x, sum.y, sum.z);
        const length = Math.hypot(tip[0] - center[0], tip[1] - center[1]);
        if (length > 1e-3) toward = [round((tip[0] - center[0]) / length), round((tip[1] - center[1]) / length)];
      }
      const away = lightAt ? [lightAt[0] - center[0], lightAt[1] - center[1]] : [0, 0];
      const distance = Math.hypot(away[0], away[1]);
      const ok = !lightAt || !toward || distance < 1e-6 || (toward[0] * away[0] + toward[1] * away[1]) / distance >= 0;
      found.push({ center, toward, ok, size: radius / Math.max(1e-3, c.distanceTo(camera.position)) });
    }
    return { box: { ...box }, lightAt, spheres: found };
  };

  const view3d = (g, base, box, opts) => {
    const { scene } = state.current;
    scene.updateMatrixWorld(true);
    const camera = framed(fitted(orbited(base, opts), box), box, opts);
    camera.updateMatrixWorld(true);
    camera.aspect = box.w / box.h;
    if (camera.updateProjectionMatrix) camera.updateProjectionMatrix();
    const place = (x, y, z) => {
      const v = new THREE.Vector3(x, y, z).project(camera);
      return [box.x + (v.x + 1) / 2 * box.w, box.y + (1 - v.y) / 2 * box.h];
    };
    const inside = (at, spot) => new THREE.Vector3(at[0], at[1], at[2]).applyMatrix4(camera.matrixWorldInverse).z < 0
      && spot[0] >= box.x && spot[0] <= box.x + box.w && spot[1] >= box.y && spot[1] <= box.y + box.h;
    const hidden = (x, y, z, r = 0, skip = null) => {
      const from = camera.getWorldPosition(new THREE.Vector3());
      const to = new THREE.Vector3(x, y, z).sub(from);
      const far = to.length() - r * 1.02 - 0.02;
      if (far <= camera.near) return false;
      raycaster.set(from, to.normalize());
      raycaster.near = camera.near;
      raycaster.far = far;
      return raycaster.intersectObjects(scene.children, true).some((h) => blocks(h.object) && !within(h.object, skip));
    };
    const around = (x, y, z, r) => {
      const c = place(x, y, z);
      const d = camera.position.distanceTo(new THREE.Vector3(x, y, z));
      const R = camera.isOrthographicCamera
        ? r * box.h / ((camera.top - camera.bottom) / camera.zoom)
        : d > r ? box.h / 2 * (r / Math.sqrt(d * d - r * r)) * camera.zoom / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) : box.h;
      return { x: c[0] - R, y: c[1] - R, w: 2 * R, h: 2 * R };
    };
    const draws = !run.owned || run.owned.has(keyOf(box));
    const pin = (g2, text, target, opts2 = {}) => {
      const { r = 0, own = r, through = false, ...rest } = opts2;
      const skip = target && target.isObject3D ? target : null;
      const at = skip ? (() => { const b = new THREE.Box3().setFromObject(skip); return [(b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2]; })() : target;
      const spot = place(at[0], at[1], at[2]);
      const hide = !draws || (!through && (run.mode === "live" || run.mode === "measure") && (!inside(at, spot) || hidden(at[0], at[1], at[2], own, skip)));
      Board.kit.K.tag(g2, text, r > 0 ? around(at[0], at[1], at[2], r) : spot, { ...rest, hide });
    };
    Object.assign(place, { camera, box: around, hidden, tag: pin });
    if (run.mode === "record") {
      if (draws) run.rec.view3d = summarize(camera, box, place);
      run.rec.views.push({ key: keyOf(box), fixed: !!(opts && opts.fixed) });
      if (!state.webgl) run.rec.noWebgl = true;
    }
    if (run.mode === "record" || run.mode === "count" || !state.webgl || !draws) return place;
    const m = Board.pen.raw(g).getTransform();
    const pixels = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    const fit = Math.min(1, MAX_SIDE / (Math.max(box.w, box.h) * pixels));
    const w = Math.max(1, Math.round(box.w * pixels * fit)), h = Math.max(1, Math.round(box.h * pixels * fit));
    Board.beat();
    state.renderer.setSize(w, h, false);
    state.renderer.render(scene, camera);
    Board.beat();
    g.drawImage(state.renderer.domElement, box.x, box.y, box.w, box.h);
    return place;
  };

  return {
    init,
    reset,
    three,
    view3d,
    made: { ball, rod, path, arrow, box, group },
    fly,
    turn,
    home,
    turnedBy,
    get webgl() { return state.webgl; },
    get scene() { return state.current.scene; },
    get light() { return state.current.light; },
    get ambient() { return state.current.ambient; },
  };
})();
