import * as THREE from 'three';

const _planetBasePos = new THREE.Vector3(-39.5, -53.5, -57.5);
const _moonBasePos = new THREE.Vector3(48.5, -49.5, -71.0);
const _blackHoleBasePos = new THREE.Vector3(42.5, -59.5, -46.5);
const _galaxyTopBasePos = new THREE.Vector3(-5.5, -50.5, -86.5);
const _galaxyLowBasePos = new THREE.Vector3(-37.0, -70.5, -43.5);
const _quasarBasePos = new THREE.Vector3(21.5, -52.0, -83.5);
// Grazing side-backlit orbital sun angle so both planet and moon read as dramatic silhouettes with luminous crescents
const _sunDir = new THREE.Vector3(0.86, 0.08, -0.5).normalize();
const _targetParallax = new THREE.Vector2();

interface StarStratum {
  points: THREE.Points;
  geo: THREE.BufferGeometry;
  mat: THREE.ShaderMaterial;
}

interface CosmicBillboard {
  mesh: THREE.Mesh;
  geo: THREE.PlaneGeometry;
  mat: THREE.ShaderMaterial;
  basePos: THREE.Vector3;
  parallaxFactor: number;
  driftPhase: number;
  driftAmp: number;
  rollRad: number;
}

/**
 * Multi-layer deep-space parallax backdrop seated behind the orbital cargo deck.
 * Combines a deep-space nebula horizon dome, 3 depth-stratified moving parallax starfields,
 * a ringed gas/ice planet silhouette with Rayleigh atmospheric limb scattering & ring eclipse,
 * a distant sunlit crescent moon, a supermassive black hole with relativistic accretion disk &
 * gravitational lensing halo, two tilted spiral galaxies, and an active quasar with twin jets —
 * all writing no depth so screen-space AO stays completely artifact-free.
 */
export class DeepSpaceBackdrop {
  public readonly group = new THREE.Group();

  private domeMesh: THREE.Mesh;
  private domeGeo: THREE.SphereGeometry;
  private domeMat: THREE.ShaderMaterial;

  private starLayers: StarStratum[] = [];

  private planetGroup = new THREE.Group();
  private planetGeo: THREE.SphereGeometry;
  private planetMat: THREE.ShaderMaterial;
  private haloGeo: THREE.SphereGeometry;
  private haloMat: THREE.ShaderMaterial;
  private ringGeo: THREE.RingGeometry;
  private ringMat: THREE.ShaderMaterial;

  private moonGroup = new THREE.Group();
  private moonGeo: THREE.SphereGeometry;
  private moonMat: THREE.ShaderMaterial;

  private cosmicPhenomena: CosmicBillboard[] = [];

  private parallax = new THREE.Vector2(0, 0);
  private motionScale = 1.0;

  constructor(pixelRatio: number) {
    this.group.name = 'DeepSpaceParallaxBackdrop';

    // 1. Deep-Space Nebula & Orbital Void Horizon Dome (renderOrder = -25)
    this.domeGeo = new THREE.SphereGeometry(185, 36, 24);
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uMotionScale: { value: 1 },
        uParallax: { value: new THREE.Vector2(0, 0) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMotionScale;
        uniform vec2 uParallax;
        varying vec3 vDir;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float valueNoise(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          vec3 u = f * f * (3.0 - 2.0 * f);

          float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
          float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
          float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
          float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
          float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
          float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
          float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
          float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

          float nx00 = mix(n000, n100, u.x);
          float nx10 = mix(n010, n110, u.x);
          float nx01 = mix(n001, n101, u.x);
          float nx11 = mix(n011, n111, u.x);
          float nxy0 = mix(nx00, nx10, u.y);
          float nxy1 = mix(nx01, nx11, u.y);
          return mix(nxy0, nxy1, u.z);
        }

        float fbm(vec3 p) {
          float sum = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            sum += amp * valueNoise(p);
            p = p * 2.04 + vec3(13.7, -7.3, 5.1);
            amp *= 0.5;
          }
          return sum;
        }

        void main() {
          float t = uTime * uMotionScale * 0.008;
          vec3 dir = normalize(vDir + vec3(uParallax.x * 0.008, 0.0, uParallax.y * 0.008));

          // Deep-space base gradient (velvet orbital abyss with subtle dark indigo horizon depth)
          float horizon = clamp(1.0 - abs(dir.y + 0.45), 0.0, 1.0);
          vec3 col = mix(vec3(0.005, 0.009, 0.02), vec3(0.015, 0.028, 0.056), pow(horizon, 2.6));

          // Sweeping diagonal galactic nebula dust ribbon
          float bandAxis = dot(dir, normalize(vec3(0.54, 0.62, -0.57)));
          float bandMask = exp(-bandAxis * bandAxis * 8.5);
          vec3 samplePos = dir * 3.4 + vec3(t, -t * 0.45, t * 0.7);
          float nebA = fbm(samplePos);
          float nebB = fbm(samplePos * 1.9 + vec3(4.2, 1.8, -3.1));
          float wisps = smoothstep(0.38, 0.85, nebA * 0.65 + nebB * 0.35) * bandMask;

          // Subtle moody cosmic indigo-teal mist + faint distant amber dust core
          vec3 coolNebula = vec3(0.022, 0.072, 0.145);
          vec3 warmDust = vec3(0.11, 0.055, 0.032);
          float warmPocket = smoothstep(0.60, 0.88, nebB) * bandMask;
          col += coolNebula * wisps * 0.55;
          col += warmDust * warmPocket * 0.28;

          // Faint deep-space starfield dust shimmer inside the galactic plane
          float dustGrain = pow(valueNoise(dir * 28.0 + vec3(t * 0.5)), 5.2) * bandMask;
          col += vec3(0.16, 0.25, 0.38) * dustGrain * 0.22;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.domeMesh = new THREE.Mesh(this.domeGeo, this.domeMat);
    this.domeMesh.renderOrder = -25;
    this.domeMesh.frustumCulled = false;
    this.group.add(this.domeMesh);

    // 2. Three Depth-Stratified Moving Parallax Starfields (strictly below & behind cargo deck)
    this.starLayers.push(
      this.createStarLayer({
        count: 520,
        minRadius: 96,
        maxRadius: 142,
        minY: -108,
        maxY: -12,
        minSize: 1.3,
        maxSize: 2.7,
        parallaxFactor: 0.22,
        driftSpeed: 0.0055,
        brightness: 0.72,
        renderOrder: -22,
        seed: 774123,
        pixelRatio,
      }),
      this.createStarLayer({
        count: 320,
        minRadius: 56,
        maxRadius: 94,
        minY: -78,
        maxY: -9,
        minSize: 1.8,
        maxSize: 3.6,
        parallaxFactor: 0.68,
        driftSpeed: 0.0125,
        brightness: 0.86,
        renderOrder: -12,
        seed: 318945,
        pixelRatio,
      }),
      this.createStarLayer({
        count: 140,
        minRadius: 27,
        maxRadius: 50,
        minY: -44,
        maxY: -6.8,
        minSize: 2.1,
        maxSize: 4.1,
        parallaxFactor: 1.35,
        driftSpeed: 0.022,
        brightness: 0.66,
        renderOrder: -8,
        seed: 559201,
        pixelRatio,
      }),
    );

    // 3. Distant Ringed Planet Silhouette + Atmospheric Limb + Tilted Rings
    const planetRadius = 21.5;
    this.planetGroup.position.copy(_planetBasePos);

    this.planetGeo = new THREE.SphereGeometry(planetRadius, 56, 40);
    this.planetMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uMotionScale: { value: 1 },
        uSunDir: { value: _sunDir.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;

        void main() {
          vLocalDir = normalize(position);
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMotionScale;
        uniform vec3 uSunDir;

        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          float ndotl = dot(N, L);
          float ndotv = clamp(dot(N, V), 0.0, 1.0);
          float fresnel = pow(1.0 - ndotv, 3.2);

          // Subtle planetary gas/cloud banding rotating slowly along latitude
          float t = uTime * uMotionScale * 0.012;
          float lat = vLocalDir.y * 6.5;
          float lon = atan(vLocalDir.z, vLocalDir.x);
          float swirl = noise2(vec2(lon * 2.4 + t, lat * 1.4)) * 0.55
                      + noise2(vec2(lon * 5.2 - t * 0.7, lat * 3.1)) * 0.30;
          float bands = sin(lat * 2.2 + swirl * 2.6) * 0.5 + 0.5;

          // Deep silhouette night-side body (eclipses stars cleanly behind the planet)
          vec3 nightBody = vec3(0.006, 0.011, 0.024) + vec3(0.005, 0.010, 0.022) * bands * 0.45;
          vec3 daySurface = mix(vec3(0.04, 0.12, 0.22), vec3(0.13, 0.30, 0.46), bands);

          // Dramatic narrow sunlit terminator crescent
          float terminator = smoothstep(-0.08, 0.44, ndotl);
          float twilightBand = exp(-pow((ndotl - 0.04) * 6.2, 2.0));
          vec3 surfaceCol = mix(nightBody, daySurface, terminator * 0.72);
          surfaceCol += vec3(0.08, 0.28, 0.48) * twilightBand * (0.24 + 0.20 * swirl);

          // Crisp cyan-azure Rayleigh atmospheric limb scattering strongest on the sunlit arc
          float sunSide = smoothstep(-0.22, 0.40, ndotl);
          vec3 atmoColor = mix(vec3(0.05, 0.22, 0.42), vec3(0.32, 0.76, 0.96), sunSide);
          float rimGlow = fresnel * (0.10 + 1.05 * sunSide);
          vec3 finalCol = surfaceCol + atmoColor * rimGlow;

          // Smooth anti-aliased planetary limb edge while keeping the silhouette opaque
          float alpha = smoothstep(0.0, 0.065, ndotv);
          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });
    const planetMesh = new THREE.Mesh(this.planetGeo, this.planetMat);
    planetMesh.renderOrder = -16;
    this.planetGroup.add(planetMesh);

    // Outer atmospheric scattering halo (additive BackSide shell around the sunlit crescent)
    this.haloGeo = new THREE.SphereGeometry(planetRadius * 1.075, 48, 32);
    this.haloMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uSunDir: { value: _sunDir.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          // BackSide normal faces outward while V points toward camera: dot(N, -V) peaks near limb
          float edge = clamp(1.0 - max(0.0, dot(-N, V)), 0.0, 1.0);
          float halo = pow(edge, 4.6);
          float sunArc = smoothstep(-0.14, 0.52, dot(N, L));
          vec3 col = mix(vec3(0.05, 0.26, 0.52), vec3(0.28, 0.74, 0.96), sunArc);
          float alpha = halo * (0.04 + 0.48 * sunArc);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const haloMesh = new THREE.Mesh(this.haloGeo, this.haloMat);
    haloMesh.renderOrder = -15;
    this.planetGroup.add(haloMesh);

    // Tilted translucent planetary rings with analytic planet-body occlusion & eclipse shadow
    const ringInner = planetRadius * 1.24;
    const ringOuter = planetRadius * 1.92;
    this.ringGeo = new THREE.RingGeometry(ringInner, ringOuter, 112, 1);
    this.ringMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uPlanetCenter: { value: _planetBasePos.clone() },
        uPlanetRadius: { value: planetRadius },
        uRingInner: { value: ringInner },
        uRingOuter: { value: ringOuter },
        uSunDir: { value: _sunDir.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying float vLocalRadius;
        void main() {
          vLocalRadius = length(position.xy);
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uPlanetCenter;
        uniform float uPlanetRadius;
        uniform float uRingInner;
        uniform float uRingOuter;
        uniform vec3 uSunDir;

        varying vec3 vWorldPos;
        varying float vLocalRadius;

        void main() {
          // Analytic ray-sphere test so the far side of the ring is cleanly occluded behind the planet silhouette
          vec3 rayOrigin = cameraPosition;
          vec3 toFrag = vWorldPos - rayOrigin;
          float fragDist = length(toFrag);
          vec3 rayDir = toFrag / max(fragDist, 0.0001);
          vec3 oc = rayOrigin - uPlanetCenter;
          float b = dot(oc, rayDir);
          float c = dot(oc, oc) - uPlanetRadius * uPlanetRadius;
          float disc = b * b - c;
          if (disc > 0.0) {
            float tHit = -b - sqrt(disc);
            if (tHit > 0.0 && tHit < fragDist) {
              discard;
            }
          }

          float rNorm = clamp((vLocalRadius - uRingInner) / max(0.001, uRingOuter - uRingInner), 0.0, 1.0);
          float edgeFade = smoothstep(0.0, 0.14, rNorm) * (1.0 - smoothstep(0.84, 1.0, rNorm));

          // Multi-frequency procedural ice/dust ring bands + Cassini-style division gap
          float fineBands = 0.52
            + 0.24 * sin(rNorm * 46.0)
            + 0.15 * cos(rNorm * 112.0 + 1.2)
            + 0.09 * sin(rNorm * 210.0);
          float cassiniGap = 1.0 - 0.85 * exp(-pow((rNorm - 0.58) * 22.0, 2.0));
          float density = clamp(fineBands, 0.08, 1.0) * cassiniGap * edgeFade;

          // Analytic planetary eclipse shadow cast onto the far side of the rings
          vec3 rel = vWorldPos - uPlanetCenter;
          float projSun = dot(rel, normalize(uSunDir));
          float perpDist = length(rel - normalize(uSunDir) * projSun);
          float inShadow = projSun < 0.0
            ? smoothstep(uPlanetRadius * 0.96, uPlanetRadius * 1.06, perpDist)
            : 1.0;

          vec3 ringTint = mix(vec3(0.22, 0.38, 0.54), vec3(0.50, 0.66, 0.80), smoothstep(0.2, 0.85, rNorm));
          vec3 col = ringTint * (0.08 + 0.82 * inShadow);
          float alpha = density * (0.07 + 0.24 * inShadow);

          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, this.ringMat);
    ringMesh.rotation.set(Math.PI * 0.39, 0.26, -0.34);
    ringMesh.renderOrder = -14;
    this.planetGroup.add(ringMesh);
    this.group.add(this.planetGroup);

    // 4. Distant Shadowed Crescent Moon Silhouette (upper-right counterbalance)
    this.moonGroup.position.copy(_moonBasePos);
    this.moonGeo = new THREE.SphereGeometry(6.1, 36, 28);
    this.moonMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uSunDir: { value: _sunDir.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          vec3 u = f * f * (3.0 - 2.0 * f);
          float a = hash31(i);
          float b = hash31(i + vec3(1.0, 0.0, 0.0));
          float c = hash31(i + vec3(0.0, 1.0, 0.0));
          float d = hash31(i + vec3(1.0, 1.0, 0.0));
          float e = hash31(i + vec3(0.0, 0.0, 1.0));
          float f1 = hash31(i + vec3(1.0, 0.0, 1.0));
          float g = hash31(i + vec3(0.0, 1.0, 1.0));
          float h = hash31(i + vec3(1.0, 1.0, 1.0));
          return mix(
            mix(mix(a, b, u.x), mix(c, d, u.x), u.y),
            mix(mix(e, f1, u.x), mix(g, h, u.x), u.y),
            u.z
          );
        }

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          float ndotl = dot(N, L);
          float ndotv = clamp(dot(N, V), 0.0, 1.0);
          float fresnel = pow(1.0 - ndotv, 2.8);

          // Procedural lunar maria & crater relief
          float craters = noise3(vLocalDir * 5.2) * 0.6 + noise3(vLocalDir * 12.5) * 0.4;
          vec3 darkRock = vec3(0.015, 0.02, 0.032);
          vec3 litRock = mix(vec3(0.28, 0.30, 0.34), vec3(0.68, 0.64, 0.56), craters);

          float lit = smoothstep(-0.08, 0.38, ndotl);
          vec3 col = mix(darkRock, litRock, lit * 0.72);
          col += vec3(0.95, 0.80, 0.56) * fresnel * smoothstep(-0.1, 0.42, ndotl) * 0.65;

          float alpha = smoothstep(0.0, 0.08, ndotv);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const moonMesh = new THREE.Mesh(this.moonGeo, this.moonMat);
    moonMesh.renderOrder = -14;
    this.moonGroup.add(moonMesh);
    this.group.add(this.moonGroup);

    // 5. Grand-Design Spiral Galaxy (upper-left-center deep horizon above cargo deck)
    this.cosmicPhenomena.push(
      this.createSpiralGalaxy({
        basePos: _galaxyTopBasePos,
        size: 36,
        tiltY: 0.44,
        rollRad: -0.34,
        armTwist: 5.4,
        armCount: 2.0,
        coreColor: new THREE.Color(1.0, 0.86, 0.62),
        armColorA: new THREE.Color(0.32, 0.62, 1.0),
        armColorB: new THREE.Color(0.68, 0.36, 0.96),
        intensity: 0.92,
        rotSpeed: 0.045,
        parallaxFactor: 0.32,
        driftPhase: 0.7,
        driftAmp: 0.45,
        renderOrder: -21,
      }),
    );

    // 6. Distant Oblique Spiral Galaxy (lower-left deep space beneath the ringed planet)
    this.cosmicPhenomena.push(
      this.createSpiralGalaxy({
        basePos: _galaxyLowBasePos,
        size: 30,
        tiltY: 0.31,
        rollRad: 0.52,
        armTwist: 6.2,
        armCount: 2.0,
        coreColor: new THREE.Color(1.0, 0.78, 0.54),
        armColorA: new THREE.Color(0.24, 0.78, 0.86),
        armColorB: new THREE.Color(0.34, 0.44, 0.94),
        intensity: 0.78,
        rotSpeed: -0.036,
        parallaxFactor: 0.46,
        driftPhase: 2.4,
        driftAmp: 0.38,
        renderOrder: -20,
      }),
    );

    // 7. Active Relativistic Quasar with blazing AGN core, diffraction spikes & twin polar jets
    this.cosmicPhenomena.push(
      this.createQuasar({
        basePos: _quasarBasePos,
        size: 36,
        rollRad: 0.78,
        parallaxFactor: 0.36,
        driftPhase: 1.5,
        driftAmp: 0.4,
        renderOrder: -19,
      }),
    );

    // 8. Supermassive Black Hole (right-flank cosmic anchor with opaque event horizon,
    // photon ring, Doppler-beamed accretion disk & gravitationally lensed Einstein halo)
    this.cosmicPhenomena.push(
      this.createBlackHole({
        basePos: _blackHoleBasePos,
        size: 27,
        rollRad: -0.24,
        parallaxFactor: 0.94,
        driftPhase: 3.1,
        driftAmp: 0.6,
        renderOrder: -13,
      }),
    );
  }

  private createBlackHole(cfg: {
    basePos: THREE.Vector3;
    size: number;
    rollRad: number;
    parallaxFactor: number;
    driftPhase: number;
    driftAmp: number;
    renderOrder: number;
  }): CosmicBillboard {
    const geo = new THREE.PlaneGeometry(cfg.size, cfg.size);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uMotionScale: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMotionScale;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = p * 2.03 + vec2(7.3, -4.1);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;

          float t = uTime * uMotionScale;
          float angle = atan(p.y, p.x);

          // Pitch-black shadow of the event horizon (opaque core eclipsing background stars)
          float horizonR = 0.245;
          float shadowMask = 1.0 - smoothstep(horizonR - 0.014, horizonR + 0.016, r);

          // Razor-sharp glowing photon sphere ring hugging the event horizon
          float photonRing = exp(-pow((r - (horizonR + 0.012)) * 46.0, 2.0));
          float innerGlow = exp(-pow((r - (horizonR + 0.045)) * 15.0, 2.0)) * 0.42;

          // Gravitationally lensed upper & lower Einstein halo arcs bending the far accretion disk
          vec2 lensedP = vec2(p.x * 0.92, p.y * 1.18);
          float lensedR = length(lensedP);
          float lensedBand = exp(-pow((lensedR - 0.305) * 16.5, 2.0))
            * smoothstep(0.08, 0.42, abs(p.y));
          float lensedTurb = 0.65 + 0.55 * fbm(vec2(angle * 3.5 + t * 0.55, lensedR * 18.0));
          float lensedArc = lensedBand * lensedTurb * (1.0 - shadowMask * 0.92);

          // Primary equatorial relativistic accretion disk (foreshortened ellipse crossing in front of shadow)
          vec2 diskP = vec2(p.x, p.y * 4.45);
          float diskR = length(diskP);
          float diskAngle = atan(diskP.y, diskP.x);
          float diskShell = smoothstep(0.22, 0.34, diskR) * (1.0 - smoothstep(0.62, 0.98, diskR));

          // Swirling magnetized plasma filaments spiralling inward
          float spiralCoord = diskAngle * 2.0 - diskR * 12.0 + t * 1.15;
          float filaments = fbm(vec2(cos(spiralCoord) * 2.2 + diskR * 5.0, sin(spiralCoord) * 2.2 - t * 0.35));
          float ringStriations = 0.62 + 0.38 * sin(diskR * 54.0 - t * 2.1 + filaments * 3.8);
          float diskIntensity = diskShell * (0.48 + 0.85 * filaments) * ringStriations;

          // Front half of the disk (p.y < 0.04) crosses cleanly IN FRONT of the black shadow;
          // back half (p.y >= 0.04) is eclipsed by the shadow and appears instead via the lensed upper arc
          float frontBand = smoothstep(0.06, -0.05, p.y);
          float diskVisibility = mix(1.0 - shadowMask, 1.0, frontBand);
          diskIntensity *= diskVisibility;

          // Relativistic Doppler beaming: approaching left side burns brighter white-gold; receding right side shifts deep ember
          float doppler = clamp(0.76 - p.x * 0.62, 0.38, 1.48);

          vec3 hotCore = vec3(1.0, 0.95, 0.84);
          vec3 goldPlasma = vec3(1.0, 0.62, 0.18);
          vec3 deepEmber = vec3(0.68, 0.18, 0.06);
          vec3 outerViolet = vec3(0.26, 0.14, 0.44);

          vec3 diskCol = mix(hotCore, goldPlasma, smoothstep(0.26, 0.56, diskR));
          diskCol = mix(diskCol, deepEmber, smoothstep(0.56, 0.88, diskR));
          diskCol *= doppler;

          vec3 lensedCol = mix(hotCore, goldPlasma, 0.58) * (0.78 + 0.32 * doppler);
          vec3 photonCol = vec3(1.0, 0.88, 0.64) * (0.85 + 0.35 * doppler);

          // Outer gravitational distortion aura
          float outerHalo = exp(-r * 3.2) * (1.0 - shadowMask * 0.85) * 0.24;

          vec3 luminous = diskCol * diskIntensity * 1.18
            + lensedCol * lensedArc * 0.86
            + photonCol * (photonRing * 1.15 + innerGlow * 0.8)
            + mix(goldPlasma, outerViolet, smoothstep(0.35, 0.85, r)) * outerHalo;

          // Keep the interior of the event horizon pitch black except where the front accretion disk passes over it
          vec3 finalCol = mix(luminous, vec3(0.002, 0.003, 0.006) + diskCol * diskIntensity * frontBand * 1.12, shadowMask);

          float radialFade = 1.0 - smoothstep(0.74, 1.0, r);
          float lumAlpha = clamp(
            (diskIntensity * 1.05 + lensedArc * 0.92 + photonRing * 1.1 + innerGlow + outerHalo) * radialFade,
            0.0,
            1.0
          );
          float alpha = max(shadowMask, lumAlpha);
          if (alpha < 0.004) discard;

          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(cfg.basePos);
    mesh.renderOrder = cfg.renderOrder;
    mesh.frustumCulled = false;
    this.group.add(mesh);

    return {
      mesh,
      geo,
      mat,
      basePos: cfg.basePos.clone(),
      parallaxFactor: cfg.parallaxFactor,
      driftPhase: cfg.driftPhase,
      driftAmp: cfg.driftAmp,
      rollRad: cfg.rollRad,
    };
  }

  private createSpiralGalaxy(cfg: {
    basePos: THREE.Vector3;
    size: number;
    tiltY: number;
    rollRad: number;
    armTwist: number;
    armCount: number;
    coreColor: THREE.Color;
    armColorA: THREE.Color;
    armColorB: THREE.Color;
    intensity: number;
    rotSpeed: number;
    parallaxFactor: number;
    driftPhase: number;
    driftAmp: number;
    renderOrder: number;
  }): CosmicBillboard {
    const geo = new THREE.PlaneGeometry(cfg.size, cfg.size);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uMotionScale: { value: 1 },
        uTiltY: { value: cfg.tiltY },
        uArmTwist: { value: cfg.armTwist },
        uArmCount: { value: cfg.armCount },
        uRotSpeed: { value: cfg.rotSpeed },
        uCoreColor: { value: cfg.coreColor.clone() },
        uArmColorA: { value: cfg.armColorA.clone() },
        uArmColorB: { value: cfg.armColorB.clone() },
        uIntensity: { value: cfg.intensity },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMotionScale;
        uniform float uTiltY;
        uniform float uArmTwist;
        uniform float uArmCount;
        uniform float uRotSpeed;
        uniform vec3 uCoreColor;
        uniform vec3 uArmColorA;
        uniform vec3 uArmColorB;
        uniform float uIntensity;

        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float s = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            s += a * noise(p);
            p = p * 2.05 + vec2(5.2, -3.7);
            a *= 0.5;
          }
          return s;
        }

        void main() {
          vec2 raw = (vUv - 0.5) * 2.0;
          // Inclined disk projection
          vec2 p = vec2(raw.x, raw.y / max(0.18, uTiltY));
          float r = length(p);
          if (r > 1.0) discard;

          float spin = uTime * uMotionScale * uRotSpeed;
          float angle = atan(p.y, p.x) + spin;

          // Logarithmic spiral arms with subtle turbulence & dark dust lanes
          float logR = log(max(r, 0.035));
          float armPhase = angle * uArmCount - logR * uArmTwist;
          float arms = pow(0.5 + 0.5 * cos(armPhase), 2.3);
          float secondaryArms = pow(0.5 + 0.5 * cos(armPhase * 2.0 + 1.1), 3.2) * 0.38;

          vec2 rotUv = vec2(cos(spin) * p.x - sin(spin) * p.y, sin(spin) * p.x + cos(spin) * p.y);
          float cloud = fbm(rotUv * 5.2 + vec2(2.3, -1.7));
          float dustLane = smoothstep(0.28, 0.72, fbm(rotUv * 9.5 + vec2(-4.1, 3.3)));

          // Luminous galactic bulge + sprawling stellar disk
          float bulge = exp(-r * 6.8) * 1.35 + exp(-r * 2.9) * 0.42;
          float diskFade = smoothstep(1.0, 0.12, r);
          float armGlow = (arms + secondaryArms) * diskFade * (0.45 + 0.75 * cloud) * (0.68 + 0.32 * dustLane);

          // Subtle twinkling star-forming H-II knots embedded along the spiral arms
          float knots = pow(noise(rotUv * 24.0), 6.5) * arms * diskFade * 1.35;

          vec3 armTint = mix(uArmColorA, uArmColorB, smoothstep(0.22, 0.88, r + (cloud - 0.5) * 0.35));
          vec3 col = uCoreColor * bulge
            + armTint * armGlow * 0.95
            + mix(vec3(0.95, 0.92, 1.0), vec3(1.0, 0.65, 0.85), cloud) * knots;

          float alpha = clamp((bulge * 0.95 + armGlow * 0.82 + knots * 0.7) * diskFade * uIntensity, 0.0, 1.0);
          if (alpha < 0.004) discard;

          gl_FragColor = vec4(col * uIntensity, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(cfg.basePos);
    mesh.renderOrder = cfg.renderOrder;
    mesh.frustumCulled = false;
    this.group.add(mesh);

    return {
      mesh,
      geo,
      mat,
      basePos: cfg.basePos.clone(),
      parallaxFactor: cfg.parallaxFactor,
      driftPhase: cfg.driftPhase,
      driftAmp: cfg.driftAmp,
      rollRad: cfg.rollRad,
    };
  }

  private createQuasar(cfg: {
    basePos: THREE.Vector3;
    size: number;
    rollRad: number;
    parallaxFactor: number;
    driftPhase: number;
    driftAmp: number;
    renderOrder: number;
  }): CosmicBillboard {
    const geo = new THREE.PlaneGeometry(cfg.size, cfg.size);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uMotionScale: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMotionScale;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;

          float t = uTime * uMotionScale;
          float pulse = 0.92 + 0.08 * sin(t * 2.3);

          // Blazing active galactic nucleus (AGN) point core + optical bloom halo
          float core = exp(-r * 19.0) * 1.9 * pulse;
          float corona = exp(-r * 5.6) * 0.52;

          // Equatorial host-galaxy / accretion glow perpendicular to the polar jets
          vec2 hostP = vec2(p.x * 1.85, p.y * 5.4);
          float hostDisk = exp(-length(hostP) * 3.1) * 0.48;

          // Twin collimated relativistic polar plasma jets shooting along the Y axis
          float jetDist = abs(p.y);
          float jetWidth = 0.018 + jetDist * 0.095;
          float jetBeam = exp(-pow(p.x / jetWidth, 2.0)) * smoothstep(0.02, 0.14, jetDist) * (1.0 - smoothstep(0.45, 0.98, jetDist));

          // Animated high-energy plasma shock knots streaming outward along both jets
          float jetStream = noise(vec2(p.x * 9.0, jetDist * 14.0 - t * 2.4)) * 0.65
            + noise(vec2(p.x * 18.0, jetDist * 26.0 - t * 4.2)) * 0.35;
          float jetSpine = exp(-pow(p.x / (0.008 + jetDist * 0.026), 2.0))
            * smoothstep(0.01, 0.10, jetDist) * (1.0 - smoothstep(0.55, 0.96, jetDist));

          float totalJet = (jetBeam * (0.45 + 0.95 * jetStream) + jetSpine * 0.85) * pulse;

          // Crisp 4-point telescopic diffraction spikes around the quasar nucleus
          float spikeH = exp(-abs(p.y) * 58.0) * exp(-abs(p.x) * 3.8) * 0.72;
          float spikeV = exp(-abs(p.x) * 58.0) * exp(-abs(p.y) * 3.8) * 0.45;

          vec3 coreCol = vec3(0.92, 0.98, 1.0);
          vec3 jetCyan = vec3(0.24, 0.80, 1.0);
          vec3 jetViolet = vec3(0.56, 0.34, 1.0);
          vec3 hostWarm = vec3(0.95, 0.68, 0.42);

          vec3 jetTint = mix(jetCyan, jetViolet, smoothstep(0.18, 0.85, jetDist));
          vec3 col = coreCol * (core + spikeH + spikeV)
            + jetCyan * corona
            + hostWarm * hostDisk
            + mix(coreCol, jetTint, 0.65) * totalJet;

          float radialFade = 1.0 - smoothstep(0.82, 1.0, r);
          float alpha = clamp((core + corona + hostDisk + totalJet * 0.95 + spikeH + spikeV) * radialFade, 0.0, 1.0);
          if (alpha < 0.004) discard;

          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(cfg.basePos);
    mesh.renderOrder = cfg.renderOrder;
    mesh.frustumCulled = false;
    this.group.add(mesh);

    return {
      mesh,
      geo,
      mat,
      basePos: cfg.basePos.clone(),
      parallaxFactor: cfg.parallaxFactor,
      driftPhase: cfg.driftPhase,
      driftAmp: cfg.driftAmp,
      rollRad: cfg.rollRad,
    };
  }

  private createStarLayer(cfg: {
    count: number;
    minRadius: number;
    maxRadius: number;
    minY: number;
    maxY: number;
    minSize: number;
    maxSize: number;
    parallaxFactor: number;
    driftSpeed: number;
    brightness: number;
    renderOrder: number;
    seed: number;
    pixelRatio: number;
  }): StarStratum {
    const positions = new Float32Array(cfg.count * 3);
    const colors = new Float32Array(cfg.count * 3);
    const sizes = new Float32Array(cfg.count);
    const phases = new Float32Array(cfg.count);

    let s = cfg.seed >>> 0;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < cfg.count; i++) {
      // Distribute stars broadly across the full orbital hemisphere beneath & around the deck
      const theta = rand() * Math.PI * 2;
      const u = rand();
      const radius = cfg.minRadius + Math.sqrt(u) * (cfg.maxRadius - cfg.minRadius);
      const y = cfg.minY + rand() * (cfg.maxY - cfg.minY);
      positions[i * 3] = Math.cos(theta) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * radius - 14;

      sizes[i] = cfg.minSize + Math.pow(rand(), 1.8) * (cfg.maxSize - cfg.minSize);
      phases[i] = rand() * Math.PI * 2;

      // Realistic stellar spectral classes: cool blue-white, crisp silver-white, soft warm gold
      const temp = rand();
      if (temp < 0.42) {
        colors[i * 3] = 0.72;
        colors[i * 3 + 1] = 0.85;
        colors[i * 3 + 2] = 1.0;
      } else if (temp < 0.78) {
        colors[i * 3] = 0.94;
        colors[i * 3 + 1] = 0.96;
        colors[i * 3 + 2] = 1.0;
      } else {
        colors[i * 3] = 1.0;
        colors[i * 3 + 1] = 0.84;
        colors[i * 3 + 2] = 0.64;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uMotionScale: { value: 1 },
        uPixelRatio: { value: cfg.pixelRatio },
        uParallax: { value: new THREE.Vector2(0, 0) },
        uParallaxFactor: { value: cfg.parallaxFactor },
        uDriftSpeed: { value: cfg.driftSpeed },
        uBrightness: { value: cfg.brightness },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;

        uniform float uTime;
        uniform float uMotionScale;
        uniform float uPixelRatio;
        uniform vec2 uParallax;
        uniform float uParallaxFactor;
        uniform float uDriftSpeed;
        uniform float uBrightness;

        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          float angle = uTime * uMotionScale * uDriftSpeed;
          float c = cos(angle);
          float s = sin(angle);

          // Slow orbital station revolution across the starfield plane
          vec3 p = position;
          vec3 rotated = vec3(
            p.x * c - p.z * s,
            p.y,
            p.x * s + p.z * c
          );

          // Depth-stratified parallax shift reacting to robot & camera movement
          rotated.x -= uParallax.x * uParallaxFactor * 2.4;
          rotated.z -= uParallax.y * uParallaxFactor * 1.9;

          float twinkle = 0.72 + 0.28 * sin(uTime * uMotionScale * (1.2 + fract(aPhase) * 1.8) + aPhase * 3.1);
          vColor = aColor;
          vAlpha = uBrightness * twinkle;

          vec4 mvPosition = modelViewMatrix * vec4(rotated, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          float distScale = 52.0 / max(10.0, -mvPosition.z);
          gl_PointSize = clamp(aSize * distScale * uPixelRatio, 1.2, 6.5);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          // Crisp star core with subtle optical airy-disc halo
          float core = smoothstep(0.26, 0.0, d);
          float halo = smoothstep(0.5, 0.08, d) * 0.45;
          gl_FragColor = vec4(vColor, (core + halo) * vAlpha);
        }
      `,
    });

    const points = new THREE.Points(geo, mat);
    points.renderOrder = cfg.renderOrder;
    points.frustumCulled = false;
    this.group.add(points);

    return { points, geo, mat };
  }

  public setPixelRatio(pixelRatio: number): void {
    for (const layer of this.starLayers) {
      layer.mat.uniforms['uPixelRatio'].value = pixelRatio;
    }
  }

  public setReducedMotion(reduced: boolean): void {
    this.motionScale = reduced ? 0.12 : 1.0;
    this.domeMat.uniforms['uMotionScale'].value = this.motionScale;
    this.planetMat.uniforms['uMotionScale'].value = this.motionScale;
    for (const layer of this.starLayers) {
      layer.mat.uniforms['uMotionScale'].value = this.motionScale;
    }
    for (const body of this.cosmicPhenomena) {
      body.mat.uniforms['uMotionScale'].value = this.motionScale;
    }
  }

  public update(
    dt: number,
    elapsedSec: number,
    cameraPos: THREE.Vector3,
    activeRobotPos: THREE.Vector3,
    hasActiveRobot: boolean,
  ): void {
    // Combine active robot deck traversal + camera angle into a smooth parallax driver
    const robotWeight = hasActiveRobot ? 0.92 : 0;
    const parallaxScale = this.motionScale < 0.5 ? 0.25 : 1.0;
    _targetParallax.set(
      (activeRobotPos.x * robotWeight + cameraPos.x * 0.22) * parallaxScale,
      (activeRobotPos.z * robotWeight + (cameraPos.z - 8.0) * 0.22) * parallaxScale,
    );

    const damp = 1 - Math.exp(-3.4 * dt);
    this.parallax.lerp(_targetParallax, damp);

    this.domeMat.uniforms['uTime'].value = elapsedSec;
    this.domeMat.uniforms['uParallax'].value.copy(this.parallax);

    for (const layer of this.starLayers) {
      layer.mat.uniforms['uTime'].value = elapsedSec;
      layer.mat.uniforms['uParallax'].value.copy(this.parallax);
    }

    // Subtle parallax translation & ultra-slow orbital drift for the distant planet & moon silhouettes
    const drift = elapsedSec * this.motionScale * 0.035;
    this.planetGroup.position.set(
      _planetBasePos.x - this.parallax.x * 1.15 + Math.sin(drift) * 0.85,
      _planetBasePos.y + Math.cos(drift * 0.7) * 0.35,
      _planetBasePos.z - this.parallax.y * 0.9,
    );
    this.planetMat.uniforms['uTime'].value = elapsedSec;
    this.ringMat.uniforms['uPlanetCenter'].value.copy(this.planetGroup.position);

    this.moonGroup.position.set(
      _moonBasePos.x - this.parallax.x * 0.72 - Math.cos(drift * 0.85) * 0.55,
      _moonBasePos.y + Math.sin(drift * 0.6) * 0.28,
      _moonBasePos.z - this.parallax.y * 0.58,
    );

    // Update Black Hole, Spiral Galaxies & Active Quasar with smooth parallax & camera-facing billboarding
    for (const body of this.cosmicPhenomena) {
      body.mat.uniforms['uTime'].value = elapsedSec;
      body.mesh.position.set(
        body.basePos.x - this.parallax.x * body.parallaxFactor + Math.sin(drift + body.driftPhase) * body.driftAmp,
        body.basePos.y + Math.cos(drift * 0.75 + body.driftPhase) * (body.driftAmp * 0.45),
        body.basePos.z - this.parallax.y * (body.parallaxFactor * 0.78),
      );
      body.mesh.lookAt(cameraPos);
      if (body.rollRad !== 0) {
        body.mesh.rotateZ(body.rollRad);
      }
    }
  }

  public dispose(): void {
    this.domeGeo.dispose();
    this.domeMat.dispose();
    for (const layer of this.starLayers) {
      layer.geo.dispose();
      layer.mat.dispose();
    }
    this.planetGeo.dispose();
    this.planetMat.dispose();
    this.haloGeo.dispose();
    this.haloMat.dispose();
    this.ringGeo.dispose();
    this.ringMat.dispose();
    this.moonGeo.dispose();
    this.moonMat.dispose();
    for (const body of this.cosmicPhenomena) {
      body.geo.dispose();
      body.mat.dispose();
    }
  }
}
