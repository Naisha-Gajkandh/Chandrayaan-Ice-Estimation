const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = value => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

export function initLandingAnimation(canvas) {
  const T = window.THREE;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;

  const scene = new T.Scene();
  scene.background = new T.Color(0x020306);
  scene.fog = new T.Fog(0x020306, 42, 100);

  const camera = new T.PerspectiveCamera(42, 1, 0.1, 120);
  scene.add(camera);

  function makeEarthTexture() {
    const textureCanvas = document.createElement('canvas');
    textureCanvas.width = 1024;
    textureCanvas.height = 512;
    const context = textureCanvas.getContext('2d');
    const ocean = context.createLinearGradient(0, 0, 0, textureCanvas.height);
    ocean.addColorStop(0, '#174674');
    ocean.addColorStop(0.5, '#287db0');
    ocean.addColorStop(1, '#143e70');
    context.fillStyle = ocean;
    context.fillRect(0, 0, textureCanvas.width, textureCanvas.height);

    context.fillStyle = '#b2c0c6';
    const land = [
      [[94, 88], [135, 62], [179, 78], [190, 111], [160, 139], [145, 178], [116, 161], [105, 124]],
      [[192, 176], [230, 185], [246, 222], [232, 276], [219, 326], [197, 288], [188, 240]],
      [[296, 91], [345, 67], [396, 82], [438, 72], [477, 103], [453, 129], [412, 128], [397, 159], [360, 147], [339, 174], [307, 151]],
      [[349, 172], [388, 164], [413, 191], [403, 230], [381, 267], [355, 251], [341, 215]],
      [[466, 261], [501, 255], [523, 277], [509, 299], [481, 294]],
      [[545, 111], [568, 96], [584, 121], [572, 150], [554, 143]]
    ];
    for (const points of land) {
      context.beginPath();
      context.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) context.lineTo(points[i][0], points[i][1]);
      context.closePath();
      context.fill();
    }

    context.strokeStyle = 'rgba(247,251,255,.68)';
    context.lineWidth = 14;
    context.lineCap = 'round';
    context.shadowColor = 'rgba(240,247,252,.4)';
    context.shadowBlur = 5;
    for (let i = 0; i < 10; i++) {
      const y = 44 + i * 43;
      context.beginPath();
      context.moveTo(i * 83 - 60, y);
      context.bezierCurveTo(i * 83 + 120, y - 28, i * 83 + 190, y + 34, i * 83 + 330, y - 8);
      context.stroke();
    }
    context.shadowBlur = 0;
    context.fillStyle = 'rgba(247,251,255,.72)';
    const cloudPatches = [
      [154, 105, 54, 15, -0.2], [221, 160, 43, 13, 0.3],
      [356, 122, 64, 17, -0.25], [424, 215, 54, 15, 0.2],
      [292, 306, 73, 18, -0.4], [486, 358, 58, 14, 0.25]
    ];
    for (const [x, y, rx, ry, rotation] of cloudPatches) {
      context.beginPath();
      context.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = 'rgba(235,244,249,.38)';
    context.fillRect(0, 0, textureCanvas.width, 16);
    context.fillRect(0, textureCanvas.height - 16, textureCanvas.width, 16);
    const texture = new T.CanvasTexture(textureCanvas);
    texture.encoding = T.sRGBEncoding;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }

  const earth = new T.Mesh(
    new T.SphereGeometry(2.1, 40, 32),
    new T.MeshStandardMaterial({ map: makeEarthTexture(), roughness: 1, metalness: 0 })
  );
  earth.position.set(-8, 14, -50);
  camera.add(earth);
  const earthLight = new T.PointLight(0xd9edff, 2.4, 20);
  earthLight.position.set(-8, 14, -44);
  camera.add(earthLight);

  const ambient = new T.HemisphereLight(0xc8d4e5, 0x393631, 0.5);
  scene.add(ambient);
  const sun = new T.DirectionalLight(0xffedcf, 1.45);
  sun.position.set(-16, 10, -8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -24;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 24;
  sun.shadow.camera.bottom = -24;
  scene.add(sun);

  function valueNoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const fade = value => value * value * (3 - 2 * value);
    const hash = (px, pz) => {
      const value = Math.sin(px * 127.1 + pz * 311.7) * 43758.5453;
      return (value - Math.floor(value)) * 2 - 1;
    };
    const top = hash(ix, iz) * (1 - fade(fx)) + hash(ix + 1, iz) * fade(fx);
    const bottom = hash(ix, iz + 1) * (1 - fade(fx)) + hash(ix + 1, iz + 1) * fade(fx);
    return top * (1 - fade(fz)) + bottom * fade(fz);
  }

  const craters = [];
  let craterSeed = 60731;
  const craterRandom = () => {
    craterSeed = (craterSeed * 16807) % 2147483647;
    return (craterSeed - 1) / 2147483646;
  };
  while (craters.length < 82) {
    const x = (craterRandom() - 0.5) * 39;
    const z = (craterRandom() - 0.42) * 54;
    if (Math.hypot(x, z) < 2.8) continue;
    const radius = 0.32 + Math.pow(craterRandom(), 1.7) * 1.75;
    craters.push({ x, z, radius, depth: radius * (0.07 + craterRandom() * 0.055) });
  }

  function craterRelief(x, z, crater) {
    const distance = Math.hypot(x - crater.x, z - crater.z);
    const edge = distance / crater.radius;
    if (edge > 1.12) return 0;
    const bowl = edge < 0.78
      ? -crater.depth * Math.pow(1 - (edge / 0.78) ** 2, 1.5)
      : 0;
    const rim = crater.depth * 0.28 * Math.exp(-Math.pow((edge - 0.88) / 0.085, 2));
    const ejecta = edge > 1 ? crater.depth * 0.04 * (1.12 - edge) / 0.12 : 0;
    return bowl + rim + ejecta;
  }

  function terrainHeight(x, z) {
    let height = valueNoise(x * 0.12, z * 0.12) * 0.16 +
      valueNoise(x * 0.42, z * 0.42) * 0.055 +
      valueNoise(x * 2.7, z * 2.7) * 0.02;
    for (const impact of craters) height += craterRelief(x, z, impact);
    const radius = 80;
    return height + Math.sqrt(radius * radius - x * x - z * z) - radius;
  }

  function loadSurfaceMap(path, encoding) {
    const texture = new T.TextureLoader().load(
      new URL(path, import.meta.url).href,
      undefined,
      undefined,
      error => console.error(`Failed to load lunar surface map ${path}:`, error)
    );
    texture.wrapS = T.ClampToEdgeWrapping;
    texture.wrapT = T.ClampToEdgeWrapping;
    texture.repeat.set(0.36, 0.92);
    texture.offset.set(0.04, 0.04);
    texture.encoding = encoding;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }

  function makeTerrain() {
    const width = 46, depth = 60, xSegments = 180, zSegments = 240;
    const vertices = [], colors = [], uvs = [], indices = [];
    const surfaceTexture = loadSurfaceMap('../assets/moon/moon_color_2k.jpg', T.sRGBEncoding);
    const reliefTexture = loadSurfaceMap('../assets/moon/moon_disp_2k.jpg', T.LinearEncoding);
    const normalTexture = loadSurfaceMap('../assets/moon/moon_normal_2k.jpg', T.LinearEncoding);
    for (let z = 0; z <= zSegments; z++) {
      for (let x = 0; x <= xSegments; x++) {
        const px = -width / 2 + width * x / xSegments;
        const pz = -depth / 2 + depth * z / zSegments;
        const h = terrainHeight(px, pz);
        vertices.push(px, h, pz);
        const shade = 0.94 + h * 0.08;
        colors.push(shade, shade * 0.98, shade * 0.96);
        uvs.push(x / xSegments, z / zSegments);
      }
    }
    for (let z = 0; z < zSegments; z++) {
      for (let x = 0; x < xSegments; x++) {
        const a = z * (xSegments + 1) + x;
        const b = a + 1;
        const d = a + xSegments + 1;
        const c = d + 1;
        indices.push(a, d, b, b, d, c);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const terrain = new T.Mesh(geometry, new T.MeshStandardMaterial({
      color: 0xbebdb9,
      map: surfaceTexture,
      bumpMap: reliefTexture,
      bumpScale: 0.012,
      normalMap: normalTexture,
      normalScale: new T.Vector2(0.42, 0.42),
      vertexColors: true,
      roughness: 1,
      metalness: 0
    }));
    terrain.receiveShadow = true;
    scene.add(terrain);
  }

  makeTerrain();

  function makeRocks() {
    let seed = 92417;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const materials = [0x777672, 0x918f8a, 0x85837e].map(color =>
      new T.MeshStandardMaterial({ color, roughness: 1 })
    );
    for (let i = 0; i < 250; i++) {
      const x = (random() - 0.5) * 40;
      const z = (random() - 0.42) * 52;
      if (Math.hypot(x, z) < 1.9 || (z > 1 && z < 20 && Math.abs(x) < 2.4)) continue;
      const size = random() < 0.08 ? 0.12 + random() * 0.34 : 0.025 + random() * 0.12;
      const rock = new T.Mesh(new T.IcosahedronGeometry(size, 1), materials[i % materials.length]);
      rock.position.set(x, terrainHeight(x, z) + size * 0.34, z);
      rock.scale.set(0.8 + random() * 0.8, 0.45 + random() * 0.65, 0.7 + random() * 0.8);
      rock.rotation.set(random(), random() * Math.PI, random());
      rock.castShadow = true;
      rock.receiveShadow = true;
      scene.add(rock);
    }
  }

  makeRocks();

  function beam(group, start, end, radius, material) {
    const a = new T.Vector3(start[0], start[1], start[2]);
    const b = new T.Vector3(end[0], end[1], end[2]);
    const direction = new T.Vector3().subVectors(b, a);
    const mesh = new T.Mesh(new T.CylinderGeometry(radius * 0.72, radius, direction.length(), 8), material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), direction.normalize());
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  }

  function makeLander() {
    const group = new T.Group();
    const gold = new T.MeshStandardMaterial({ color: 0xb2945d, metalness: 0.38, roughness: 0.62 });
    const trim = new T.MeshStandardMaterial({ color: 0xc3c7c7, metalness: 0.35, roughness: 0.55 });
    const dark = new T.MeshStandardMaterial({ color: 0x303944, metalness: 0.3, roughness: 0.65 });
    const panel = new T.MeshStandardMaterial({ color: 0x263e58, metalness: 0.45, roughness: 0.5 });
    const exhaustMaterial = new T.MeshBasicMaterial({
      color: 0xffb965,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });

    const body = new T.Mesh(new T.BoxGeometry(1.55, 0.88, 1.35), gold);
    body.position.y = 1.78;
    body.castShadow = true;
    group.add(body);
    const deck = new T.Mesh(new T.BoxGeometry(1.85, 0.12, 1.6), dark);
    deck.position.y = 1.29;
    deck.castShadow = true;
    group.add(deck);
    const exhaust = new T.Mesh(new T.ConeGeometry(0.42, 1.3, 12), exhaustMaterial);
    exhaust.position.y = 0.64;
    exhaust.visible = false;
    group.add(exhaust);

    for (const side of [-1, 1]) {
      const solar = new T.Mesh(new T.BoxGeometry(0.82, 0.055, 1.12), panel);
      solar.position.set(side * 1.2, 1.97, -0.06);
      solar.castShadow = true;
      group.add(solar);
      beam(group, [side * 0.72, 1.72, -0.05], [side * 1.2, 1.93, -0.05], 0.035, trim);
    }

    for (const side of [-1, 1]) {
      for (const front of [-1, 1]) {
        const top = [side * 0.48, 1.34, front * 0.42];
        const foot = [side * 0.94, 0.12, front * 0.78];
        beam(group, top, foot, 0.07, trim);
        beam(group, [side * 0.8, 0.49, front * 0.66], [side * 0.98, 0.25, front * 0.82], 0.045, dark);
        const pad = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.08, 12), dark);
        pad.position.set(foot[0], 0.06, foot[2]);
        pad.castShadow = true;
        group.add(pad);
      }
    }

    const mast = new T.Mesh(new T.CylinderGeometry(0.035, 0.05, 0.72, 8), trim);
    mast.position.set(0.42, 2.55, -0.28);
    group.add(mast);
    const dish = new T.Mesh(new T.CylinderGeometry(0.32, 0.08, 0.12, 20), trim);
    dish.position.set(0.42, 2.92, -0.28);
    dish.rotation.x = 0.45;
    dish.castShadow = true;
    group.add(dish);

    const ramp = new T.Group();
    ramp.position.set(0, 1.82, 0.7);
    const rampLength = 2.2;
    const rampDeck = new T.Mesh(new T.BoxGeometry(1.0, 0.09, rampLength), dark);
    rampDeck.position.z = rampLength / 2;
    rampDeck.castShadow = true;
    rampDeck.receiveShadow = true;
    ramp.add(rampDeck);
    for (const side of [-1, 1]) {
      const rail = new T.Mesh(new T.BoxGeometry(0.06, 0.14, rampLength), trim);
      rail.position.set(side * 0.47, 0.09, rampLength / 2);
      rail.castShadow = true;
      ramp.add(rail);
    }
    group.add(ramp);
    group.traverse(object => { if (object.isMesh) object.castShadow = true; });
    return { group, ramp, exhaust, exhaustMaterial };
  }

  function makeDustParticles() {
    return Array.from({ length: 32 }, (_, i) => {
      const material = new T.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xb9b2a7 : 0x8b8781,
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const mesh = new T.Mesh(new T.IcosahedronGeometry(0.1, 0), material);
      mesh.visible = false;
      scene.add(mesh);
      return {
        mesh,
        material,
        angle: i * 2.399963,
        spread: 0.3 + (i % 7) * 0.12,
        size: 0.45 + (i % 5) * 0.12,
        lift: 0.08 + (i % 4) * 0.035
      };
    });
  }

  function makeRover() {
    const group = new T.Group();
    const bodyMaterial = new T.MeshStandardMaterial({ color: 0x8c9ba5, metalness: 0.28, roughness: 0.62 });
    const dark = new T.MeshStandardMaterial({ color: 0x292d32, roughness: 0.95 });
    const metal = new T.MeshStandardMaterial({ color: 0xb8b8b2, metalness: 0.35, roughness: 0.6 });
    const solar = new T.MeshStandardMaterial({ color: 0x36516b, metalness: 0.35, roughness: 0.55 });

    const chassis = new T.Mesh(new T.BoxGeometry(0.86, 0.3, 1.08), bodyMaterial);
    chassis.position.y = 0.58;
    chassis.castShadow = true;
    group.add(chassis);
    const top = new T.Mesh(new T.BoxGeometry(0.72, 0.1, 0.78), solar);
    top.position.set(0, 0.79, -0.02);
    top.castShadow = true;
    group.add(top);

    const wheels = [];
    for (const side of [-1, 1]) {
      for (const front of [-1, 1]) {
        const axle = new T.Mesh(new T.CylinderGeometry(0.065, 0.065, 0.2, 10), metal);
        axle.rotation.z = Math.PI / 2;
        axle.position.set(side * 0.47, 0.36, front * 0.39);
        group.add(axle);
        const wheel = new T.Group();
        wheel.position.set(side * 0.56, 0.25, front * 0.39);
        const tire = new T.Mesh(new T.CylinderGeometry(0.23, 0.23, 0.15, 16), dark);
        tire.rotation.z = Math.PI / 2;
        tire.castShadow = true;
        wheel.add(tire);
        const tread = new T.MeshStandardMaterial({ color: 0x4a4b49, roughness: 1 });
        for (let notch = 0; notch < 12; notch++) {
          const angle = notch * Math.PI / 6;
          const lug = new T.Mesh(new T.BoxGeometry(0.17, 0.04, 0.075), tread);
          lug.position.set(0, Math.cos(angle) * 0.225, Math.sin(angle) * 0.225);
          lug.rotation.x = angle;
          lug.castShadow = true;
          wheel.add(lug);
        }
        wheel.traverse(object => { if (object.isMesh) object.castShadow = true; });
        group.add(wheel);
        wheels.push(wheel);
        beam(group, [side * 0.35, 0.48, front * 0.34], [side * 0.56, 0.28, front * 0.39], 0.035, metal);
      }
    }

    const mast = new T.Mesh(new T.BoxGeometry(0.07, 0.64, 0.07), metal);
    mast.position.set(0.17, 1.03, 0.36);
    group.add(mast);
    const head = new T.Group();
    head.position.set(0.17, 1.43, 0.36);
    const cameraBox = new T.Mesh(new T.BoxGeometry(0.42, 0.24, 0.25), bodyMaterial);
    cameraBox.castShadow = true;
    head.add(cameraBox);
    const lensMaterial = new T.MeshStandardMaterial({ color: 0x263d55, metalness: 0.3, roughness: 0.4 });
    for (const side of [-1, 1]) {
      const lens = new T.Mesh(new T.SphereGeometry(0.07, 10, 8), lensMaterial);
      lens.position.set(side * 0.13, 0, 0.13);
      head.add(lens);
    }
    group.add(head);
    return { group, wheels, head };
  }

  const lander = makeLander();
  scene.add(lander.group);
  const dustParticles = makeDustParticles();
  const rover = makeRover();
  rover.group.visible = false;
  scene.add(rover.group);

  const route = [[0, 2.0], [1.0, 5.2], [1.8, 8.1], [0.8, 11.2], [-1.1, 14.2], [-2.7, 17.4]];
  const routeLengths = [0];
  for (let i = 1; i < route.length; i++) {
    routeLengths.push(routeLengths[i - 1] + Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]));
  }
  const routeLength = routeLengths[routeLengths.length - 1];

  function routePosition(progress) {
    const distance = clamp(progress, 0, 1) * routeLength;
    let segment = 1;
    while (segment < routeLengths.length - 1 && routeLengths[segment] < distance) segment++;
    const startDistance = routeLengths[segment - 1];
    const segmentLength = routeLengths[segment] - startDistance;
    const t = segmentLength ? (distance - startDistance) / segmentLength : 0;
    const a = route[segment - 1], b = route[segment];
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: b[0] - a[0], dz: b[1] - a[1] };
  }

  const trackPointCount = 140;
  function makeTracks() {
    return [-0.48, 0.48].map(offset => {
      const positions = [];
      for (let i = 0; i < trackPointCount; i++) {
        const point = routePosition(i / (trackPointCount - 1));
        const length = Math.hypot(point.dx, point.dz) || 1;
        const x = point.x - point.dz / length * offset;
        const z = point.z + point.dx / length * offset;
        positions.push(x, terrainHeight(x, z) + 0.018, z);
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      geometry.setDrawRange(0, 0);
      const line = new T.Line(geometry, new T.LineBasicMaterial({
        color: 0x4e4b47,
        transparent: true,
        opacity: 0.72
      }));
      line.frustumCulled = false;
      scene.add(line);
      return line;
    });
  }
  const tracks = makeTracks();

  const duration = 27;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let elapsed = reducedMotion ? duration : 0;
  let paused = reducedMotion;
  let visible = true;
  let lastFrame = 0;
  let phase = '';
  const pauseButton = document.getElementById('m3-pause');
  const replayButton = document.getElementById('m3-reset');
  const phaseLabel = document.getElementById('m3-phase');
  pauseButton.textContent = paused ? 'Resume' : 'Pause';

  function setPhase(text) {
    if (phase === text) return;
    phase = text;
    phaseLabel.textContent = text;
  }

  function update(time, delta) {
    const groundY = terrainHeight(0, 0);
    const descent = smooth(time / 5.5);
    const touchdown = time >= 5.5 ? Math.sin(Math.min(1, (time - 5.5) * 3) * Math.PI) * 0.045 : 0;
    lander.group.position.set(0, groundY + 9 * (1 - descent) + touchdown, 0);
    const enginePower = time < 5.5 ? 0.2 + 0.8 * smooth(time / 4.8) : 0;
    lander.exhaust.visible = enginePower > 0;
    lander.exhaustMaterial.opacity = enginePower * 0.34;
    lander.exhaust.scale.y = 0.75 + enginePower * 0.45;

    const dustFade = smooth((time - 4.35) / 0.45) * (1 - smooth((time - 6.15) / 0.75));
    dustParticles.forEach(particle => {
      const age = clamp((time - 4.35 + particle.spread * 0.2) / 1.65, 0, 1);
      const radius = 0.35 + age * (0.75 + particle.spread);
      const x = Math.cos(particle.angle) * radius;
      const z = Math.sin(particle.angle) * radius;
      particle.mesh.visible = dustFade > 0.01;
      particle.mesh.position.set(x, terrainHeight(x, z) + 0.045 + age * particle.lift, z);
      particle.mesh.scale.setScalar(particle.size * (0.55 + age * 1.8));
      particle.material.opacity = dustFade * 0.32;
    });

    const rampProgress = smooth((time - 5.8) / 2.0);
    lander.ramp.rotation.x = Math.PI / 2 - (Math.PI / 2 - 0.98) * rampProgress;

    let roverX = 0, roverZ = 0.35, roverY = groundY + 1.14, travel = 0;
    rover.group.visible = time >= 8.0;
    if (time >= 8.0 && time < 11.0) {
      const egress = smooth((time - 8.0) / 3.0);
      roverZ = 0.35 + (2.0 - 0.35) * egress;
      const finalY = terrainHeight(roverX, 2.0) + 0.24;
      roverY = groundY + 1.14 + (finalY - groundY - 1.14) * egress;
      travel = egress * 2.0;
    } else if (time >= 11.0) {
      const progress = smooth((time - 11.0) / (duration - 11.0));
      const point = routePosition(progress);
      roverX = point.x;
      roverZ = point.z;
      roverY = terrainHeight(roverX, roverZ) + 0.24;
      travel = 2.0 + progress * routeLength;
      rover.group.rotation.y = Math.atan2(point.dx, point.dz);
    }
    rover.group.position.set(roverX, roverY, roverZ);
    rover.wheels.forEach(wheel => { wheel.rotation.x = travel / 0.23; });
    const frontHeight = terrainHeight(roverX, roverZ + 0.45);
    const backHeight = terrainHeight(roverX, roverZ - 0.45);
    const leftHeight = terrainHeight(roverX - 0.45, roverZ);
    const rightHeight = terrainHeight(roverX + 0.45, roverZ);
    rover.group.rotation.x = clamp(Math.atan2(frontHeight - backHeight, 0.9), -0.22, 0.22);
    rover.group.rotation.z = clamp(Math.atan2(leftHeight - rightHeight, 0.9), -0.18, 0.18);
    rover.head.rotation.y = 0.2 * Math.sin(time * 1.1);
    const trackProgress = time < 11 ? 0 : smooth((time - 11) / (duration - 11));
    const shownTrackPoints = Math.floor(trackProgress * (trackPointCount - 1)) + (trackProgress > 0 ? 1 : 0);
    tracks.forEach(track => { track.geometry.setDrawRange(0, shownTrackPoints); });

    const following = time >= 8.0;
    const target = following
      ? new T.Vector3(roverX, roverY + 0.58, roverZ + 1.5)
      : new T.Vector3(0, 1.25, 0);
    const desiredPosition = following
      ? new T.Vector3(roverX + 6.2, roverY + 5.3, roverZ - 8.3)
      : new T.Vector3(7.5, 6.2, 9.5);
    camera.position.lerp(desiredPosition, 1 - Math.exp(-delta * 2.8));
    camera.lookAt(target);

    if (time < 5.5) setPhase('Controlled descent');
    else if (time < 5.9) setPhase('Touchdown');
    else if (time < 8.0) setPhase('Deploying rover ramp');
    else if (time < 11.0) setPhase('Rover exiting lander');
    else if (time < duration) setPhase('Rover traversing uneven terrain');
    else setPhase('Rover exploring lunar surface');
  }

  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  pauseButton.addEventListener('click', () => {
    paused = !paused;
    pauseButton.textContent = paused ? 'Resume' : 'Pause';
  });
  replayButton.addEventListener('click', () => {
    elapsed = 0;
    paused = false;
    pauseButton.textContent = 'Pause';
  });

  window.addEventListener('resize', resize);
  new IntersectionObserver(entries => { visible = entries[0].isIntersecting; }).observe(canvas);
  resize();
  update(elapsed, 0);

  function animate(timestamp) {
    requestAnimationFrame(animate);
    const now = timestamp / 1000;
    const delta = lastFrame ? Math.min(now - lastFrame, 0.1) : 0;
    lastFrame = now;
    if (!visible) return;
    if (!paused) elapsed = Math.min(duration, elapsed + delta);
    update(elapsed, delta);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}
