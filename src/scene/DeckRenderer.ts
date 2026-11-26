import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ROBOT_UNITS } from '../engine/config';
import { facesToBasisVectors } from '../engine/dice';
import type { DieEntity, Direction, SimEvent, SimulationState } from '../engine/types';
import { DeepSpaceBackdrop } from './deepSpaceBackdrop';
import { createRobotMesh, type RobotVisualRig } from './robots';
import { createDieTextureSet, type DieTextureSet } from './textures';

/**
 * Screen-Space Ambient Occlusion (SSAO) & Crevice Cavity post-processing shader pass.
 * Reconstructs linear view-space depth from the hardware DepthTexture populated by RenderPass,
 * samples a rotated Golden-Angle spiral kernel for contact & crevice occlusion between dice,
 * robots, and deck tiles, and preserves bright self-illuminated emissive pip/number lights.
 */
const OrbitalSSAOShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.DepthTexture | null },
    uResolution: { value: new THREE.Vector2(1280, 800) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 140.0 },
    uAoIntensity: { value: 0.72 },
    uAoRadius: { value: 7.5 },
    uAoBias: { value: 0.018 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uAoIntensity;
    uniform float uAoRadius;
    uniform float uAoBias;
    varying vec2 vUv;

    float readLinearDepth(vec2 coord) {
      float z = texture2D(tDepth, coord).x;
      float viewZ = (uCameraNear * uCameraFar) / ((uCameraFar - uCameraNear) * z - uCameraFar);
      return -viewZ;
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 baseTexel = texture2D(tDiffuse, vUv);
      float rawDepth = texture2D(tDepth, vUv).x;
      if (rawDepth >= 0.9995) {
        gl_FragColor = baseTexel;
        return;
      }

      float centerZ = readLinearDepth(vUv);
      vec2 texelSize = 1.0 / max(uResolution, vec2(1.0));
      float rotAngle = hash12(vUv * uResolution) * 6.2831853;

      float occlusion = 0.0;
      // 8-tap Golden-Angle Vogel spiral depth-buffer SSAO kernel
      for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float r = sqrt((fi + 0.5) / 8.0) * uAoRadius;
        float theta = fi * 2.3999632 + rotAngle;
        vec2 offset = vec2(cos(theta), sin(theta)) * r * texelSize;
        float sampleZ = readLinearDepth(clamp(vUv + offset, 0.001, 0.999));
        float dz = centerZ - sampleZ;
        float rangeCheck = smoothstep(0.0, 1.0, 0.65 / (abs(dz) + 0.08));
        occlusion += (dz > uAoBias ? 1.0 : 0.0) * rangeCheck;
      }
      float depthAo = 1.0 - (occlusion / 8.0);

      // High-frequency micro-crevice cavity term from local neighbor luminance & depth curvature
      vec3 cN = texture2D(tDiffuse, vUv + vec2(0.0, texelSize.y)).rgb;
      vec3 cS = texture2D(tDiffuse, vUv - vec2(0.0, texelSize.y)).rgb;
      vec3 cE = texture2D(tDiffuse, vUv + vec2(texelSize.x, 0.0)).rgb;
      vec3 cW = texture2D(tDiffuse, vUv - vec2(texelSize.x, 0.0)).rgb;
      float avgNeighborLuma = dot((cN + cS + cE + cW) * 0.25, vec3(0.299, 0.587, 0.114));
      float centerLuma = dot(baseTexel.rgb, vec3(0.299, 0.587, 0.114));
      float cavityOccl = clamp((avgNeighborLuma - centerLuma) * 2.2, 0.0, 0.35);

      float combinedAo = clamp(depthAo - cavityOccl, 0.18, 1.0);

      // Protect bright self-illuminated dice numbers, pips, and sparks from AO darkening
      float peakChannel = max(baseTexel.r, max(baseTexel.g, baseTexel.b));
      float emissiveShield = smoothstep(0.62, 0.96, peakChannel);
      float finalAo = mix(1.0, combinedAo, uAoIntensity * (1.0 - emissiveShield * 0.92));

      // Deep orbital cool-indigo ambient crevice shadow tint
      vec3 aoTint = mix(vec3(0.02, 0.04, 0.09), vec3(1.0), finalAo);
      gl_FragColor = vec4(baseTexel.rgb * aoTint, baseTexel.a);
    }
  `,
};

/**
 * Retro-Futuristic Sci-Fi Chromatic Aberration post-processing shader pass.
 * Applies anamorphic & radial RGB spectral dispersion across the viewport lens,
 * keeping the center board crisp while fringing high-contrast perimeter edges and
 * dynamically pulsing with chain-clear shockwaves.
 */
const OrbitalChromaticAberrationShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 800) },
    uAberrationOffset: { value: 0.0028 },
    uRadialFalloff: { value: 1.6 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uAberrationOffset;
    uniform float uRadialFalloff;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - vec2(0.5);
      float dist = length(centered);

      // Anamorphic horizontal bias + radial lens dispersion power curve
      vec2 anamorphicDir = vec2(centered.x * 1.28, centered.y * 0.94);
      float radialWeight = 0.28 + pow(dist * 1.4142, uRadialFalloff);
      vec2 shift = anamorphicDir * uAberrationOffset * radialWeight;

      // Multi-tap spectral dispersion (R shifted outward, G balanced center, B shifted inward)
      vec2 uvR = clamp(vUv + shift, 0.001, 0.999);
      vec2 uvRMid = clamp(vUv + shift * 0.5, 0.001, 0.999);
      vec2 uvBMid = clamp(vUv - shift * 0.5, 0.001, 0.999);
      vec2 uvB = clamp(vUv - shift, 0.001, 0.999);

      vec4 centerSample = texture2D(tDiffuse, vUv);
      float r = 0.72 * texture2D(tDiffuse, uvR).r + 0.28 * texture2D(tDiffuse, uvRMid).r;
      float g = 0.68 * centerSample.g + 0.16 * texture2D(tDiffuse, uvRMid).g + 0.16 * texture2D(tDiffuse, uvBMid).g;
      float b = 0.72 * texture2D(tDiffuse, uvB).b + 0.28 * texture2D(tDiffuse, uvBMid).b;

      gl_FragColor = vec4(r, g, b, centerSample.a);
    }
  `,
};

/**
 * Custom Sci-Fi High-Contrast & Film Grain post-processing shader.
 * Combines subtle S-curve contrast grading, deep space shadow crush,
 * subtle lens vignette, and luminance-balanced 35mm optical sensor grain.
 */
const OrbitalCinemaGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0.0 },
    uGrainIntensity: { value: 0.036 },
    uContrast: { value: 1.12 },
    uVignette: { value: 0.28 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrainIntensity;
    uniform float uContrast;
    uniform float uVignette;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // High-contrast S-curve luminance boost with deep orbital shadow floor
      col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);

      // Subtle cool-shadow / warm-highlight sci-fi split tone
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col += vec3(-0.012, -0.004, 0.016) * (1.0 - luma) * 0.55;
      col += vec3(0.014, 0.008, -0.008) * luma * 0.45;

      // Subtle radial optical vignette framing the cargo deck
      vec2 centered = vUv - 0.5;
      float vig = clamp(1.0 - dot(centered, centered) * uVignette * 1.65, 0.72, 1.0);
      col *= vig;

      // Fine luminance-weighted film grain (stronger in midtones, clean in pure highlights)
      float noise = hash12(vUv * 1280.0 + vec2(uTime * 37.0, uTime * 53.0)) - 0.5;
      float grainWeight = smoothstep(0.02, 0.35, luma) * (1.0 - smoothstep(0.75, 0.99, luma));
      col += noise * uGrainIntensity * (0.45 + 0.55 * grainWeight);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

const CELL_SIZE = 1.04;
const DIE_SIZE = 0.94;
const HALF_DIE = DIE_SIZE / 2;

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _quatRoll = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _vec3 = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _robotLightTarget = new THREE.Vector3();
const _robotGlowTarget = new THREE.Vector3();
const _robotLightColorTarget = new THREE.Color();
const _robotWarmWhite = new THREE.Color(0xfff4df);
const _dummy = new THREE.Object3D();

const ORBITAL_DRIFT_COUNT = 150;
const ROBOT_TRAIL_SAMPLES = 24;
const ROBOT_TRAIL_MAX_AGE = 0.56;
const ROBOT_GHOST_COUNT = 3;

interface TrailSample {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  age: number;
  yaw: number;
}

interface RobotTrailRig {
  ribbonMesh: THREE.Mesh;
  ribbonGeo: THREE.BufferGeometry;
  ribbonMat: THREE.ShaderMaterial;
  posAttr: THREE.BufferAttribute;
  uvAttr: THREE.BufferAttribute;
  alphaAttr: THREE.BufferAttribute;
  ghostMeshes: THREE.Mesh[];
  ghostMaterials: THREE.ShaderMaterial[];
  samples: TrailSample[];
  sampleCount: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  initialized: boolean;
  smoothedSpeed: number;
  trailIntensity: number;
}

interface DieVisual {
  pivotGroup: THREE.Group;
  cubeMesh: THREE.Mesh;
  materials: THREE.MeshPhysicalMaterial[];
  shadowMesh: THREE.Mesh;
  sinkFrame: THREE.Mesh;
  riseCollar: THREE.Group;
  debugMeshWireframe: THREE.LineSegments;
  debugMeshMat: THREE.LineBasicMaterial;
  debugCellWireframe: THREE.LineSegments;
  debugCellMat: THREE.LineBasicMaterial;
  lastVisualState: 'active' | 'sinking' | 'rising';
  worldX: number;
  worldZ: number;
  lastTopFace: number;
  sparkAccumulator: number;
}

interface RobotDebugVisual {
  boxWireframe: THREE.LineSegments;
  boxMat: THREE.LineBasicMaterial;
  cellWireframe: THREE.LineSegments;
  cellMat: THREE.LineBasicMaterial;
  facingRay: THREE.LineSegments;
  facingMat: THREE.LineBasicMaterial;
}

interface Particle {
  active: boolean;
  kind: 'spark' | 'ember';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  gravity: number;
  bounces: number;
  colorStart: THREE.Color;
  colorEnd: THREE.Color;
  color: THREE.Color;
}

const MAX_PARTICLES = 360;

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function directionToYaw(dir: Direction): number {
  switch (dir) {
    case 'down':
      return 0;
    case 'right':
      return Math.PI / 2;
    case 'up':
      return Math.PI;
    case 'left':
      return -Math.PI / 2;
  }
}

function facesToQuaternion(faces: DieEntity['faces'], out: THREE.Quaternion): THREE.Quaternion {
  const { colX, colY, colZ } = facesToBasisVectors(faces);
  _mat4.set(
    colX[0],
    colY[0],
    colZ[0],
    0,
    colX[1],
    colY[1],
    colZ[1],
    0,
    colX[2],
    colY[2],
    colZ[2],
    0,
    0,
    0,
    0,
    1,
  );
  return out.setFromRotationMatrix(_mat4);
}

/**
 * High-Definition Three.js fixed-angled Orbital Cargo Deck renderer.
 * Features RoundedBoxGeometry chamfered dice with clearcoat PBR & concave pip bump maps,
 * studio softbox lighting + EffectComposer bloom on GPUs, software-WebGL pacing via afterDraw(),
 * non-color-only rising/active/sinking cues, and pooled instanced particles.
 */
export class DeckRenderer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private aoPass: ShaderPass;
  private bloomPass: UnrealBloomPass | null = null;
  private chromaticAberrationPass: ShaderPass;
  private grainPass: ShaderPass;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: DieTextureSet;
  private isSoftwareGl: boolean;

  private boardGroup = new THREE.Group();
  private diceGroup = new THREE.Group();
  private robotsGroup = new THREE.Group();
  private trailsGroup = new THREE.Group();
  private envGroup = new THREE.Group();

  private currentBoardW = 0;
  private currentBoardH = 0;

  private dieGeometry: THREE.BufferGeometry;
  private shadowGeometry: THREE.PlaneGeometry;
  private sinkFrameGeo: THREE.RingGeometry;
  private riseBracketGeo: THREE.BoxGeometry;
  private ghostShellGeo: THREE.BufferGeometry;

  private dieVisuals = new Map<number, DieVisual>();
  private robotVisuals = new Map<string, RobotVisualRig>();
  private robotTrails = new Map<string, RobotTrailRig>();

  private particleMesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private particleCursor = 0;

  // Dynamic point-light rig tracking the active robot
  private robotPointLight: THREE.PointLight;
  private robotDeckGlowLight: THREE.PointLight;
  private robotLightInitialized = false;
  private activeRobotWorldPos = new THREE.Vector3(0, 0.8, 0);
  private hasActiveRobot = false;

  // Subtle 'orbital drift' ambient dust-mote particle system
  private orbitalDriftPoints: THREE.Points | null = null;
  private orbitalDriftGeo: THREE.BufferGeometry | null = null;
  private orbitalDriftMat: THREE.ShaderMaterial | null = null;

  // Deep-space parallax background layer (nebula dome, 3-stratum moving starfields, distant planets)
  private deepSpaceBackdrop: DeepSpaceBackdrop;

  // Visual debug wireframe boundary overlay for dice, robots, and deck collision cells
  private debugGroup = new THREE.Group();
  private debugBoardGroup = new THREE.Group();
  private debugDieEdgesGeo: THREE.EdgesGeometry;
  private debugCellFootprintGeo: THREE.BufferGeometry;
  private debugRobotBoxGeo: THREE.EdgesGeometry;
  private debugFacingRayGeo: THREE.BufferGeometry;
  private robotDebugVisuals = new Map<string, RobotDebugVisual>();
  private debugMode = false;

  private latestState: SimulationState | null = null;
  private localRobotId = 'player';
  private isTitleShowcase = true;
  private reducedMotion = false;
  private lastEventTick = -1;

  private camPos = new THREE.Vector3(0, 9.5, 9.5);
  private camLook = new THREE.Vector3(0, 0, 0.3);
  private trauma = 0;
  private elapsedSec = 0;
  private lastTimeMs = 0;

  private frameId = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x06090f);
    this.scene.fog = new THREE.FogExp2(0x06090f, 0.022);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 260);
    this.camera.position.copy(this.camPos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.dataset.testid = 'orbital-deck-canvas';
    container.appendChild(canvas);

    // Procedural RoomEnvironment blurred slightly (sigma 0.055) for rich metallic PBR reflections without square lamp hotspots
    const roomEnv = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(roomEnv, 0.055).texture;
    this.scene.environmentIntensity = 0.82;
    pmrem.dispose();
    roomEnv.dispose();

    // Rich sci-fi cargo bay lighting rig (with dice material reflectance & IBL scaled down by ~70%)
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x111927, 0.68);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 1.18);
    keyLight.position.set(6.5, 13.5, 6.5);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 2048;
      keyLight.shadow.mapSize.height = 2048;
      keyLight.shadow.camera.left = -8;
      keyLight.shadow.camera.right = 8;
      keyLight.shadow.camera.top = 8;
      keyLight.shadow.camera.bottom = -8;
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 30;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.36);
    fillLight.position.set(-7.5, 8.5, 5.5);
    this.scene.add(fillLight);

    // Grazing cyber-cyan & warm amber rim lights for dramatic metallic edge highlights
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.68);
    rimLight.position.set(-8.5, 4.8, -9.5);
    this.scene.add(rimLight);

    const warmRimLight = new THREE.DirectionalLight(0xf59e0b, 0.34);
    warmRimLight.position.set(8.5, 3.5, -7.5);
    this.scene.add(warmRimLight);

    // Studio overhead softbox area light on hardware GPUs
    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xe0f2fe, 0.95, 9, 9);
      softbox.position.set(0, 10.5, 2.5);
      softbox.lookAt(0, 0, 0);
      this.scene.add(softbox);
    }

    // Dynamic point-light system tracking the active robot: casts soft shadows & highlights nearby dice
    this.robotPointLight = new THREE.PointLight(0xffe1a8, 2.15, 10.5, 1.65);
    this.robotPointLight.position.set(0, 2.6, 0);
    if (!this.isSoftwareGl) {
      this.robotPointLight.castShadow = true;
      this.robotPointLight.shadow.mapSize.set(1024, 1024);
      this.robotPointLight.shadow.camera.near = 0.35;
      this.robotPointLight.shadow.camera.far = 10.5;
      this.robotPointLight.shadow.bias = -0.002;
      this.robotPointLight.shadow.normalBias = 0.035;
      this.robotPointLight.shadow.radius = 4.5;
    }
    this.scene.add(this.robotPointLight);

    // Subtle forward work-lamp fill light (non-shadow-casting) to warm adjacent dice bevels without scorching the robot chassis
    this.robotDeckGlowLight = new THREE.PointLight(0xffe9c2, 0.58, 4.8, 1.75);
    this.robotDeckGlowLight.position.set(0, 1.0, 0);
    this.scene.add(this.robotDeckGlowLight);

    // Cinematic SSAO + Bloom + Chromatic Aberration + High-Contrast Sci-Fi Grain Post-Processing Pipeline
    this.composer = new EffectComposer(this.renderer);
    this.composer.renderTarget1.depthTexture = new THREE.DepthTexture(w, h);
    this.composer.renderTarget2.depthTexture = new THREE.DepthTexture(w, h);

    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.aoPass = new ShaderPass(OrbitalSSAOShader);
    this.aoPass.uniforms['uResolution'].value.set(w, h);
    this.aoPass.uniforms['uCameraNear'].value = this.camera.near;
    this.aoPass.uniforms['uCameraFar'].value = this.camera.far;
    const origAoRender = this.aoPass.render.bind(this.aoPass);
    this.aoPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      this.aoPass.uniforms['tDepth'].value = readBuffer.depthTexture;
      origAoRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    };
    this.composer.addPass(this.aoPass);

    const bloomScale = this.isSoftwareGl ? 0.5 : 1;
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * bloomScale)), Math.max(1, Math.floor(h * bloomScale))),
      0.26,
      0.34,
      0.86,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.chromaticAberrationPass = new ShaderPass(OrbitalChromaticAberrationShader);
    this.chromaticAberrationPass.uniforms['uResolution'].value.set(w, h);
    this.composer.addPass(this.chromaticAberrationPass);

    this.grainPass = new ShaderPass(OrbitalCinemaGradeShader);
    this.composer.addPass(this.grainPass);

    this.textures = this.loadHdPbrTextureSet();

    // Beveled RoundedBoxGeometry gives every die authentic machined 3D chamfered edges + uv1/uv2 for aoMap
    this.dieGeometry = new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 5, 0.08);
    if (this.dieGeometry.attributes.uv) {
      this.dieGeometry.setAttribute('uv1', this.dieGeometry.attributes.uv);
      this.dieGeometry.setAttribute('uv2', this.dieGeometry.attributes.uv);
    }
    this.shadowGeometry = new THREE.PlaneGeometry(DIE_SIZE * 1.2, DIE_SIZE * 1.2);
    this.sinkFrameGeo = new THREE.RingGeometry(0.32, 0.44, 4);
    this.riseBracketGeo = new THREE.BoxGeometry(0.24, 0.06, 0.06);
    this.ghostShellGeo = new RoundedBoxGeometry(0.46, 0.34, 0.52, 2, 0.08);

    // Shared debug wireframe geometries (zero SSAO depth pollution; disposed in dispose())
    const debugDieBox = new THREE.BoxGeometry(DIE_SIZE + 0.02, DIE_SIZE + 0.02, DIE_SIZE + 0.02);
    this.debugDieEdgesGeo = new THREE.EdgesGeometry(debugDieBox);
    debugDieBox.dispose();

    const debugRobotBox = new THREE.BoxGeometry(0.68, 0.78, 0.68);
    debugRobotBox.translate(0, 0.39, 0);
    this.debugRobotBoxGeo = new THREE.EdgesGeometry(debugRobotBox);
    debugRobotBox.dispose();

    const halfCell = CELL_SIZE * 0.49;
    this.debugCellFootprintGeo = new THREE.BufferGeometry();
    this.debugCellFootprintGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          -halfCell, 0, -halfCell,  halfCell, 0, -halfCell,
           halfCell, 0, -halfCell,  halfCell, 0,  halfCell,
           halfCell, 0,  halfCell, -halfCell, 0,  halfCell,
          -halfCell, 0,  halfCell, -halfCell, 0, -halfCell,
        ],
        3,
      ),
    );

    // Forward facing & next-cell collision probe vector (+Z in robot local space)
    const rayY = 0.28;
    const rayStart = 0.34;
    const rayEnd = CELL_SIZE * 0.96;
    const arrowBack = rayEnd - 0.16;
    this.debugFacingRayGeo = new THREE.BufferGeometry();
    this.debugFacingRayGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          0, rayY, rayStart, 0, rayY, rayEnd,
          0, rayY, rayEnd, -0.11, rayY, arrowBack,
          0, rayY, rayEnd,  0.11, rayY, arrowBack,
        ],
        3,
      ),
    );

    this.debugGroup.name = 'VisualDebugWireframes';
    this.debugGroup.visible = false;
    this.debugGroup.add(this.debugBoardGroup);
    canvas.dataset.debugMode = 'false';

    this.deepSpaceBackdrop = new DeepSpaceBackdrop(this.renderer.getPixelRatio());
    this.scene.add(
      this.deepSpaceBackdrop.group,
      this.envGroup,
      this.boardGroup,
      this.diceGroup,
      this.trailsGroup,
      this.robotsGroup,
      this.debugGroup,
    );
    this.buildOrbitalEnvironment();
    this.buildOrbitalDriftParticles();

    // Pooled sci-fi industrial spark & ember particle system (zero GC)
    const pGeo = new RoundedBoxGeometry(0.045, 0.045, 0.16, 1, 0.012);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        kind: 'spark',
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        scale: 0,
        gravity: 11.5,
        bounces: 0,
        colorStart: new THREE.Color(0xfef08a),
        colorEnd: new THREE.Color(0xea580c),
        color: new THREE.Color(0xf59e0b),
      });
      _dummy.position.set(0, -50, 0);
      _dummy.scale.set(0.001, 0.001, 0.001);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, this.particles[i].color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Handle WebGL context loss gracefully
    canvas.addEventListener('webglcontextlost', this.handleContextLost);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTimeMs = performance.now();
    this.scheduleNextFrame();
  }

  /**
   * Loads and validates the high-definition 1024x1024 PBR texture bundle for dice and cargo deck plating,
   * enforcing sRGB color space on albedo maps, linear NoColorSpace on physical bump/roughness/metalness maps,
   * trilinear mipmapping, and hardware anisotropic filtering.
   */
  private loadHdPbrTextureSet(): DieTextureSet {
    const texSet = createDieTextureSet(this.renderer, this.isSoftwareGl);
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());

    const applyPbrSampler = (tex: THREE.Texture, isColorData: boolean) => {
      tex.colorSpace = isColorData ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = maxAniso;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
    };

    for (const face of [1, 2, 3, 4, 5, 6] as const) {
      applyPbrSampler(texSet.active[face], true);
      applyPbrSampler(texSet.sinking[face], true);
      applyPbrSampler(texSet.rising[face], true);
      applyPbrSampler(texSet.dieEmissive[face], true);
      applyPbrSampler(texSet.dieAo[face], false);
      applyPbrSampler(texSet.dieBump[face], false);
      applyPbrSampler(texSet.dieRoughness[face], false);
      applyPbrSampler(texSet.dieMetalness[face], false);
    }

    applyPbrSampler(texSet.deckTile, true);
    applyPbrSampler(texSet.deckAo, false);
    applyPbrSampler(texSet.deckBump, false);
    applyPbrSampler(texSet.deckRoughness, false);
    applyPbrSampler(texSet.deckMetalness, false);
    applyPbrSampler(texSet.hazardTrim, true);
    applyPbrSampler(texSet.hazardBump, false);

    return texSet;
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private buildOrbitalEnvironment(): void {
    // Distant orbital station superstructure ring framing the horizon with brushed metallic sheen
    const ringMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.88,
      clearcoat: 0.3,
      envMapIntensity: 1.0,
    });
    const stationRing = new THREE.Mesh(new THREE.TorusGeometry(28, 0.6, 16, 72), ringMat);
    stationRing.rotation.x = Math.PI / 2.25;
    stationRing.rotation.y = 0.28;
    stationRing.position.set(0, -3.2, -16);
    this.envGroup.add(stationRing);

    // Structural docking trusses & under-deck ribs
    const beamMat = new THREE.MeshPhysicalMaterial({
      color: 0x182436,
      roughness: 0.4,
      metalness: 0.85,
      clearcoat: 0.25,
      envMapIntensity: 0.95,
    });
    for (const bx of [-7.5, 7.5]) {
      const beam = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.48, 24, 2, 0.05), beamMat);
      beam.position.set(bx, -1.65, -2);
      this.envGroup.add(beam);
    }
  }

  /**
   * Builds a subtle micro-gravity 'orbital drift' dust-mote particle system floating lazily
   * across the cargo deck air volume, catching subtle highlights near the active robot's point light.
   */
  private buildOrbitalDriftParticles(): void {
    const count = ORBITAL_DRIFT_COUNT;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    const tints = new Float32Array(count * 3);

    // Deterministic LCG seed so dust distribution is balanced and reproducible
    let seed = 4071983;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const spanXZ = 5.8;
    const minY = 0.25;
    const maxY = 3.6;

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * spanXZ * 2;
      positions[i * 3 + 1] = minY + rand() * (maxY - minY);
      positions[i * 3 + 2] = (rand() - 0.5) * spanXZ * 2;

      // Gentle station air-circulation drift diagonally across the deck
      velocities[i * 3] = 0.08 + rand() * 0.16;
      velocities[i * 3 + 1] = (rand() - 0.45) * 0.045;
      velocities[i * 3 + 2] = 0.03 + rand() * 0.11;

      phases[i] = rand() * Math.PI * 2;
      sizes[i] = 2.9 + rand() * 5.0;

      // Subtle sci-fi mote palette: cool metallic silver, faint cyan mist, occasional warm amber glint
      const palettePick = rand();
      if (palettePick < 0.62) {
        tints[i * 3] = 0.76;
        tints[i * 3 + 1] = 0.86;
        tints[i * 3 + 2] = 0.98;
      } else if (palettePick < 0.86) {
        tints[i * 3] = 0.46;
        tints[i * 3 + 1] = 0.84;
        tints[i * 3 + 2] = 1.0;
      } else {
        tints[i * 3] = 1.0;
        tints[i * 3 + 1] = 0.82;
        tints[i * 3 + 2] = 0.54;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aVelocity', new THREE.BufferAttribute(velocities, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aTint', new THREE.BufferAttribute(tints, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uMotionScale: { value: 1 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uBoundsXZ: { value: spanXZ },
        uMinY: { value: minY },
        uMaxY: { value: maxY },
        uRobotLightPos: { value: new THREE.Vector3(0, 1.5, 0) },
        uRobotLightColor: { value: new THREE.Color(0xffe1a8) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aVelocity;
        attribute float aPhase;
        attribute float aSize;
        attribute vec3 aTint;

        uniform float uTime;
        uniform float uMotionScale;
        uniform float uPixelRatio;
        uniform float uBoundsXZ;
        uniform float uMinY;
        uniform float uMaxY;
        uniform vec3 uRobotLightPos;
        uniform vec3 uRobotLightColor;

        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          float t = uTime * uMotionScale;
          vec3 pos = position;

          // Seamless toroidal wrap across the cargo deck air volume
          float span = uBoundsXZ * 2.0;
          pos.x = mod(pos.x + aVelocity.x * t + uBoundsXZ, span) - uBoundsXZ;
          pos.z = mod(pos.z + aVelocity.z * t + uBoundsXZ, span) - uBoundsXZ;

          // Subtle micro-gravity vertical buoyancy & air-vent swirl
          float heightSpan = uMaxY - uMinY;
          float baseY = mod((pos.y - uMinY) + aVelocity.y * t + heightSpan, heightSpan) + uMinY;
          pos.y = baseY + sin(t * 0.65 + aPhase) * 0.14;
          pos.x += cos(t * 0.42 + aPhase * 1.3) * 0.12;
          pos.z += sin(t * 0.38 + aPhase * 0.9) * 0.12;

          // Soft perimeter fade so motes smoothly dissolve at deck air boundaries
          float edgeX = 1.0 - smoothstep(uBoundsXZ * 0.74, uBoundsXZ, abs(pos.x));
          float edgeZ = 1.0 - smoothstep(uBoundsXZ * 0.74, uBoundsXZ, abs(pos.z));
          float edgeY = smoothstep(uMinY, uMinY + 0.35, pos.y) * (1.0 - smoothstep(uMaxY - 0.65, uMaxY, pos.y));
          float twinkle = 0.58 + 0.42 * sin(t * 1.35 + aPhase * 2.7);

          // Motes drifting near the active robot's dynamic point light catch soft volumetric illumination
          float distToRobot = distance(pos, uRobotLightPos);
          float lightCatch = smoothstep(4.4, 0.45, distToRobot);

          vColor = mix(aTint, mix(aTint, uRobotLightColor, 0.72) * 1.28, lightCatch);
          vAlpha = edgeX * edgeZ * edgeY * twinkle * (0.36 + 0.42 * lightCatch);

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          float perspectiveScale = 11.5 / max(1.5, -mvPosition.z);
          gl_PointSize = clamp(aSize * (1.0 + 0.35 * lightCatch) * perspectiveScale * uPixelRatio, 1.8, 12.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float dist = length(c);
          if (dist > 0.5) discard;
          // Soft bokeh dust-mote falloff
          float softDisc = smoothstep(0.5, 0.06, dist);
          float core = smoothstep(0.24, 0.0, dist) * 0.35;
          gl_FragColor = vec4(vColor, (softDisc * 0.85 + core) * vAlpha);
        }
      `,
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 2;
    this.orbitalDriftGeo = geo;
    this.orbitalDriftMat = mat;
    this.orbitalDriftPoints = points;
    this.envGroup.add(points);
  }

  private rebuildBoard(width: number, height: number): void {
    if (this.currentBoardW === width && this.currentBoardH === height) return;
    this.currentBoardW = width;
    this.currentBoardH = height;

    while (this.boardGroup.children.length > 0) {
      const child = this.boardGroup.children.pop()!;
      this.boardGroup.remove(child);
    }
    this.rebuildDebugBoardGrid(width, height);

    const totalW = width * CELL_SIZE;
    const totalH = height * CELL_SIZE;

    // Instanced recessed industrial cargo floor tiles with HD PBR metallic reflections, AO, bump & roughness maps
    const tileGeo = new RoundedBoxGeometry(CELL_SIZE - 0.02, 0.24, CELL_SIZE - 0.02, 3, 0.03);
    if (tileGeo.attributes.uv) {
      tileGeo.setAttribute('uv1', tileGeo.attributes.uv);
      tileGeo.setAttribute('uv2', tileGeo.attributes.uv);
    }
    const tileMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      map: this.textures.deckTile,
      aoMap: this.textures.deckAo,
      aoMapIntensity: 0.88,
      bumpMap: this.textures.deckBump,
      bumpScale: 0.058,
      roughnessMap: this.textures.deckRoughness,
      roughness: 0.52,
      metalnessMap: this.textures.deckMetalness,
      metalness: 0.78,
      clearcoat: 0.16,
      clearcoatRoughness: 0.36,
      reflectivity: 0.9,
      envMapIntensity: 0.92,
    });
    const instancedTiles = new THREE.InstancedMesh(tileGeo, tileMat, width * height);
    instancedTiles.receiveShadow = true;

    let idx = 0;
    const tint = new THREE.Color();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pos = this.gridToWorld(x, y, width, height);
        _dummy.position.set(pos.x, -0.12, pos.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        instancedTiles.setMatrixAt(idx, _dummy.matrix);
        // Subtle checkerboard anodized alloy contrast
        const checker = (x + y) % 2 === 0 ? 1.0 : 0.86;
        tint.setRGB(checker * 0.96, checker * 0.99, checker * 1.05);
        instancedTiles.setColorAt(idx, tint);
        idx++;
      }
    }
    instancedTiles.instanceMatrix.needsUpdate = true;
    if (instancedTiles.instanceColor) instancedTiles.instanceColor.needsUpdate = true;
    instancedTiles.computeBoundingSphere();
    this.boardGroup.add(instancedTiles);

    // Heavy bulkhead base slab seated flush beneath tile seams with beveled titanium armor frame
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      bumpMap: this.textures.deckBump,
      bumpScale: 0.025,
      roughness: 0.42,
      metalness: 0.82,
      clearcoat: 0.25,
      envMapIntensity: 0.88,
    });
    const underHull = new THREE.Mesh(
      new RoundedBoxGeometry(totalW + 1.02, 0.78, totalH + 1.02, 3, 0.08),
      hullMat,
    );
    underHull.position.set(0, -0.52, 0);
    underHull.receiveShadow = true;
    this.boardGroup.add(underHull);

    // Subtle cyber-cyan sub-deck plasma conduit trim framing the bulkhead
    const conduitMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.3,
    });
    const conduitRing = new THREE.Mesh(
      new RoundedBoxGeometry(totalW + 0.62, 0.045, totalH + 0.62, 2, 0.015),
      conduitMat,
    );
    conduitRing.position.set(0, -0.21, 0);
    this.boardGroup.add(conduitRing);

    // Perimeter industrial caution rails with PBR bump & metallic clearcoat
    const hazardMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      map: this.textures.hazardTrim,
      bumpMap: this.textures.hazardBump,
      bumpScale: 0.04,
      roughness: 0.36,
      metalness: 0.68,
      clearcoat: 0.35,
      clearcoatRoughness: 0.25,
      envMapIntensity: 0.88,
    });
    this.textures.hazardTrim.repeat.set(width, 1);
    this.textures.hazardBump.repeat.set(width, 1);

    const railThickness = 0.25;
    const railH = 0.17;
    const northRail = new THREE.Mesh(
      new RoundedBoxGeometry(totalW + railThickness * 2, railH, railThickness, 2, 0.025),
      hazardMat,
    );
    northRail.position.set(0, -0.055, -(totalH / 2 + railThickness / 2));

    const southRail = new THREE.Mesh(
      new RoundedBoxGeometry(totalW + railThickness * 2, railH, railThickness, 2, 0.025),
      hazardMat,
    );
    southRail.position.set(0, -0.055, totalH / 2 + railThickness / 2);

    const westRail = new THREE.Mesh(
      new RoundedBoxGeometry(railThickness, railH, totalH, 2, 0.025),
      hazardMat,
    );
    westRail.position.set(-(totalW / 2 + railThickness / 2), -0.055, 0);

    const eastRail = new THREE.Mesh(
      new RoundedBoxGeometry(railThickness, railH, totalH, 2, 0.025),
      hazardMat,
    );
    eastRail.position.set(totalW / 2 + railThickness / 2, -0.055, 0);

    this.boardGroup.add(northRail, southRail, westRail, eastRail);

    // 4 Corner bulkhead gantry pylons (composite 4-part landmarks)
    const pylonMat = new THREE.MeshPhysicalMaterial({
      color: 0x64748b,
      bumpMap: this.textures.deckBump,
      bumpScale: 0.02,
      roughness: 0.28,
      metalness: 0.88,
      clearcoat: 0.38,
      envMapIntensity: 0.95,
    });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.35,
      roughness: 0.12,
    });
    const px = totalW / 2 + 0.33;
    const pz = totalH / 2 + 0.33;
    for (const [cx, cz] of [
      [-px, -pz],
      [px, -pz],
      [-px, pz],
      [px, pz],
    ]) {
      const pylon = new THREE.Group();
      const foot = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.36, 0.44, 2, 0.04), hullMat);
      foot.position.y = -0.1;
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.52, 0.25, 2, 0.035), pylonMat);
      post.position.y = 0.28;
      const collar = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.08, 0.3, 2, 0.02), hullMat);
      collar.position.y = 0.48;
      const cap = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.1, 0.15, 2, 0.02), beaconMat);
      cap.position.y = 0.59;
      pylon.add(foot, post, collar, cap);
      pylon.position.set(cx, 0, cz);
      this.boardGroup.add(pylon);
    }
  }

  private gridToWorld(
    gx: number,
    gy: number,
    width: number,
    height: number,
  ): { x: number; z: number } {
    return {
      x: (gx - (width - 1) / 2) * CELL_SIZE,
      z: (gy - (height - 1) / 2) * CELL_SIZE,
    };
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (this.grainPass) {
      this.grainPass.uniforms['uGrainIntensity'].value = reduced ? 0.018 : 0.036;
    }
    if (this.chromaticAberrationPass) {
      this.chromaticAberrationPass.uniforms['uAberrationOffset'].value = reduced ? 0.0014 : 0.0028;
    }
    if (this.orbitalDriftMat) {
      this.orbitalDriftMat.uniforms['uMotionScale'].value = reduced ? 0.15 : 1.0;
    }
    this.deepSpaceBackdrop.setReducedMotion(reduced);
    if (reduced) {
      for (const trail of this.robotTrails.values()) {
        this.resetRobotTrail(trail);
      }
    }
  }

  setViewMode(isTitleShowcase: boolean): void {
    this.isTitleShowcase = isTitleShowcase;
  }

  /**
   * Toggles the visual wireframe debug boundary overlay for dice, robots, and deck collision cells.
   */
  setDebugMode(enabled: boolean): void {
    this.debugMode = enabled;
    this.debugGroup.visible = enabled;
    this.renderer.domElement.dataset.debugMode = enabled ? 'true' : 'false';
    for (const vis of this.dieVisuals.values()) {
      vis.debugMeshWireframe.visible = enabled;
      vis.debugCellWireframe.visible = enabled;
    }
  }

  isDebugMode(): boolean {
    return this.debugMode;
  }

  private rebuildDebugBoardGrid(width: number, height: number): void {
    while (this.debugBoardGroup.children.length > 0) {
      const child = this.debugBoardGroup.children.pop()!;
      this.debugBoardGroup.remove(child);
      if (child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }

    const totalW = width * CELL_SIZE;
    const totalH = height * CELL_SIZE;
    const halfW = totalW * 0.5;
    const halfH = totalH * 0.5;
    const y = 0.02;

    // Inner grid cell collision dividers
    const gridVerts: number[] = [];
    for (let x = 1; x < width; x++) {
      const wx = -halfW + x * CELL_SIZE;
      gridVerts.push(wx, y, -halfH, wx, y, halfH);
    }
    for (let z = 1; z < height; z++) {
      const wz = -halfH + z * CELL_SIZE;
      gridVerts.push(-halfW, y, wz, halfW, y, wz);
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
    const gridMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const gridLines = new THREE.LineSegments(gridGeo, gridMat);
    gridLines.renderOrder = 22;

    // Outer deck boundary wall perimeter (highlights board-edge collision bounds)
    const wallY = 0.03;
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          -halfW, wallY, -halfH,  halfW, wallY, -halfH,
           halfW, wallY, -halfH,  halfW, wallY,  halfH,
           halfW, wallY,  halfH, -halfW, wallY,  halfH,
          -halfW, wallY,  halfH, -halfW, wallY, -halfH,
        ],
        3,
      ),
    );
    const wallMat = new THREE.LineBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const wallLines = new THREE.LineSegments(wallGeo, wallMat);
    wallLines.renderOrder = 23;

    this.debugBoardGroup.add(gridLines, wallLines);
  }

  private createRobotDebugVisual(isLocal: boolean): RobotDebugVisual {
    const baseHex = isLocal ? 0x4ade80 : 0xf43f5e;
    const boxMat = new THREE.LineBasicMaterial({
      color: baseHex,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const boxWireframe = new THREE.LineSegments(this.debugRobotBoxGeo, boxMat);
    boxWireframe.renderOrder = 26;

    const cellMat = new THREE.LineBasicMaterial({
      color: baseHex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const cellWireframe = new THREE.LineSegments(this.debugCellFootprintGeo, cellMat);
    cellWireframe.renderOrder = 25;

    const facingMat = new THREE.LineBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const facingRay = new THREE.LineSegments(this.debugFacingRayGeo, facingMat);
    facingRay.renderOrder = 27;

    this.debugGroup.add(boxWireframe, cellWireframe, facingRay);
    return { boxWireframe, boxMat, cellWireframe, cellMat, facingRay, facingMat };
  }

  private disposeRobotDebugVisual(dbg: RobotDebugVisual): void {
    this.debugGroup.remove(dbg.boxWireframe, dbg.cellWireframe, dbg.facingRay);
    dbg.boxMat.dispose();
    dbg.cellMat.dispose();
    dbg.facingMat.dispose();
  }

  updateState(state: SimulationState, localRobotId: string): void {
    const isFirstState = this.latestState === null;
    this.latestState = state;
    this.localRobotId = localRobotId;
    this.rebuildBoard(state.width, state.height);

    if (state.tick !== this.lastEventTick && state.events.length > 0) {
      this.lastEventTick = state.tick;
      this.processEvents(state, state.events);
    }

    if (isFirstState) {
      this.syncScene(0.016);
      this.updateCamera(1);
      this.composer.render();
    }
  }

  private processEvents(state: SimulationState, events: SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'group_clear') {
        const chainLevel = ev.chainLevel ?? 1;
        if (ev.x !== undefined && ev.y !== undefined) {
          const pos = this.gridToWorld(ev.x, ev.y, state.width, state.height);
          this.emitChainClearSparks(pos.x, pos.z, ev.faceValue ?? 6, chainLevel, 1.15);
        }
        if (!this.reducedMotion) {
          this.trauma = Math.min(1, this.trauma + 0.24 + chainLevel * 0.08);
        }
      } else if (ev.type === 'match_start') {
        // Emit initial arc-ignition sparks around every sinking die in the newly matched chain
        for (const d of state.dice) {
          if (!d.cleared && d.state === 'sinking') {
            const dPos = this.gridToWorld(d.x, d.y, state.width, state.height);
            this.emitSinkingHatchSparks(dPos.x, DIE_SIZE * 0.65, dPos.z, 12, d.faces.top === 1 ? 'crimson' : 'amber');
          }
        }
      } else if (ev.type === 'chain_extend' || ev.type === 'chain_steal') {
        const palette = ev.type === 'chain_steal' ? 'cyan' : 'amber';
        if (ev.x !== undefined && ev.y !== undefined) {
          const pos = this.gridToWorld(ev.x, ev.y, state.width, state.height);
          this.emitSinkingHatchSparks(pos.x, 0.65, pos.z, 18, palette);
        }
        // Pulse all sinking dice in the active chain with extra arc sparks
        for (const d of state.dice) {
          if (!d.cleared && d.state === 'sinking') {
            const dPos = this.gridToWorld(d.x, d.y, state.width, state.height);
            this.emitSinkingHatchSparks(dPos.x, 0.35, dPos.z, 7, palette);
          }
        }
      } else if (ev.type === 'ones_clear') {
        if (ev.x !== undefined && ev.y !== undefined) {
          const pos = this.gridToWorld(ev.x, ev.y, state.width, state.height);
          this.emitChainClearSparks(pos.x, pos.z, 1, ev.chainLevel ?? 2, 1.35);
        }
        for (const d of state.dice) {
          if (!d.cleared && d.state === 'sinking' && d.faces.top === 1) {
            const dPos = this.gridToWorld(d.x, d.y, state.width, state.height);
            this.emitSinkingHatchSparks(dPos.x, 0.5, dPos.z, 14, 'crimson');
          }
        }
        if (!this.reducedMotion) this.trauma = Math.min(1, this.trauma + 0.35);
      } else if (ev.type === 'damage') {
        if (ev.x !== undefined && ev.y !== undefined) {
          const pos = this.gridToWorld(ev.x, ev.y, state.width, state.height);
          this.spawnBurst(pos.x, 0.65, pos.z, 14, 0xffedd5, 0xef4444, 3.4);
        }
        if (!this.reducedMotion && ev.actorId === this.localRobotId) {
          this.trauma = Math.min(1, this.trauma + 0.42);
        }
      } else if (ev.type === 'roll') {
        if (ev.x !== undefined && ev.y !== undefined) {
          const pos = this.gridToWorld(ev.x, ev.y, state.width, state.height);
          this.spawnBurst(pos.x, 0.05, pos.z, 4, 0x94a3b8, 0x475569, 1.25, 0.38, 0.22);
        }
      }
    }
  }

  /**
   * Emits tangential industrial grinding/welding sparks from the 4 perimeter edges of a sinking die
   * as it descends into the cargo deck hatch.
   */
  private emitSinkingHatchSparks(
    worldX: number,
    yHeight: number,
    worldZ: number,
    count: number,
    palette: 'amber' | 'crimson' | 'cyan' = 'amber',
  ): void {
    if (this.reducedMotion) return;
    const startHex = palette === 'cyan' ? 0xe0f2fe : palette === 'crimson' ? 0xffe4e6 : 0xfef9c3;
    const endHex = palette === 'cyan' ? 0x0284c7 : palette === 'crimson' ? 0xe11d48 : 0xea580c;
    const edgeOffset = HALF_DIE * 0.96;

    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      // Pick one of the 4 hatch perimeter edges so sparks visibly spray from the sinking die's seams
      const side = i % 4;
      const along = (Math.random() - 0.5) * DIE_SIZE * 0.92;
      let sx = worldX;
      let sz = worldZ;
      let nx = 0;
      let nz = 0;
      if (side === 0) {
        sx += edgeOffset;
        sz += along;
        nx = 1;
      } else if (side === 1) {
        sx -= edgeOffset;
        sz += along;
        nx = -1;
      } else if (side === 2) {
        sx += along;
        sz += edgeOffset;
        nz = 1;
      } else {
        sx += along;
        sz -= edgeOffset;
        nz = -1;
      }

      const tangent = (Math.random() - 0.5) * 2.4;
      const outSpeed = 1.15 + Math.random() * 2.35;

      p.active = true;
      p.kind = i % 4 === 0 ? 'ember' : 'spark';
      p.x = sx;
      p.y = Math.max(0.04, yHeight + (Math.random() - 0.5) * 0.12);
      p.z = sz;
      p.vx = nx * outSpeed + nz * tangent;
      p.vy = 1.65 + Math.random() * 2.6;
      p.vz = nz * outSpeed - nx * tangent;
      p.life = 0;
      p.maxLife = 0.28 + Math.random() * 0.28;
      p.scale = 0.55 + Math.random() * 0.5;
      p.gravity = 11.5;
      p.bounces = 0;
      p.colorStart.setHex(startHex).multiplyScalar(1.35);
      p.colorEnd.setHex(endHex);
      p.color.copy(p.colorStart);
    }
  }

  /**
   * Triggers a full sci-fi industrial spark & ember eruption from a sinking die's hatch when a chain of dice clears.
   */
  private emitChainClearSparks(
    worldX: number,
    worldZ: number,
    faceValue: number,
    chainLevel = 1,
    intensityMult = 1,
  ): void {
    if (this.reducedMotion) return;
    const isOnes = faceValue === 1;
    const palette = isOnes ? 'crimson' : 'amber';

    // Perimeter hatch seam welding spark shower
    const seamSparks = Math.min(34, Math.round((16 + chainLevel * 4) * intensityMult));
    this.emitSinkingHatchSparks(worldX, 0.12, worldZ, seamSparks, palette);

    // High-velocity central hatch arc fountain that ricochets across the cargo deck
    const coreCount = Math.min(24, Math.round((12 + chainLevel * 3) * intensityMult));
    const startHex = isOnes ? 0xffe4e6 : 0xfef08a;
    const endHex = isOnes ? 0xdc2626 : 0xd97706;

    for (let i = 0; i < coreCount; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      const angle = (Math.PI * 2 * i) / coreCount + (Math.random() - 0.5) * 0.45;
      const horizSpeed = (1.6 + Math.random() * 3.1) * Math.min(1.45, 0.9 + chainLevel * 0.12);

      p.active = true;
      p.kind = i % 3 === 0 ? 'ember' : 'spark';
      p.x = worldX + (Math.random() - 0.5) * 0.42;
      p.y = 0.08 + Math.random() * 0.18;
      p.z = worldZ + (Math.random() - 0.5) * 0.42;
      p.vx = Math.cos(angle) * horizSpeed;
      p.vy = 2.8 + Math.random() * 3.4;
      p.vz = Math.sin(angle) * horizSpeed;
      p.life = 0;
      p.maxLife = 0.42 + Math.random() * 0.34;
      p.scale = (0.72 + Math.random() * 0.55) * Math.min(1.3, 0.95 + chainLevel * 0.08);
      p.gravity = 12.2;
      p.bounces = 0;
      p.colorStart.setHex(startHex).multiplyScalar(1.45);
      p.colorEnd.setHex(endHex);
      p.color.copy(p.colorStart);
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    startColorHex: number,
    endColorHex: number,
    speed: number,
    scaleMult = 0.85,
    maxLifeBase = 0.38,
  ): void {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = speed * (0.45 + Math.random() * 0.7);
      p.active = true;
      p.kind = i % 2 === 0 ? 'spark' : 'ember';
      p.x = x + (Math.random() - 0.5) * 0.2;
      p.y = y;
      p.z = z + (Math.random() - 0.5) * 0.2;
      p.vx = Math.cos(angle) * spd;
      p.vy = 1.4 + Math.random() * speed * 0.55;
      p.vz = Math.sin(angle) * spd;
      p.life = 0;
      p.maxLife = maxLifeBase + Math.random() * 0.22;
      p.scale = (0.55 + Math.random() * 0.45) * scaleMult;
      p.gravity = 10.5;
      p.bounces = 0;
      p.colorStart.setHex(startColorHex).multiplyScalar(1.25);
      p.colorEnd.setHex(endColorHex);
      p.color.copy(p.colorStart);
    }
  }

  private createDieVisual(die: DieEntity): DieVisual {
    // BoxGeometry material slot order: [+X (east=3), -X (west=4), +Y (top=1), -Y (bottom=6), +Z (south=5), -Z (north=2)]
    const canonicalFaces: Array<1 | 2 | 3 | 4 | 5 | 6> = [3, 4, 1, 6, 5, 2];
    const texBucket =
      die.state === 'sinking'
        ? this.textures.sinking
        : die.state === 'rising'
          ? this.textures.rising
          : this.textures.active;

    // PBR-compliant metallic + AO + bump-mapped die materials with bright light-emitting numbers & pips
    const materials = canonicalFaces.map(
      (f) =>
        new THREE.MeshPhysicalMaterial({
          color:
            die.state === 'sinking'
              ? 0xfcd34d
              : die.state === 'rising'
                ? 0x99f6e4
                : 0x9c9ca4,
          map: texBucket[f],
          aoMap: this.textures.dieAo[f],
          aoMapIntensity: 0.92,
          bumpMap: this.textures.dieBump[f],
          bumpScale: 0.056,
          roughnessMap: this.textures.dieRoughness[f],
          roughness: 0.58,
          metalnessMap: this.textures.dieMetalness[f],
          metalness: 0.56,
          clearcoat: 0.08,
          clearcoatRoughness: 0.42,
          ior: 1.45,
          reflectivity: 0.72,
          envMapIntensity: 0.22,
          emissiveMap: this.textures.dieEmissive[f],
          emissive: new THREE.Color(
            die.state === 'sinking' ? 0xffe4a8 : die.state === 'rising' ? 0xbefcf0 : 0xffffff,
          ),
          emissiveIntensity: die.state === 'sinking' ? 1.85 : die.state === 'rising' ? 1.45 : 1.48,
        }),
    );

    const cubeMesh = new THREE.Mesh(this.dieGeometry, materials);
    cubeMesh.castShadow = true;
    cubeMesh.receiveShadow = true;

    // Visual debug wireframe boundary attached to the die mesh (rotates & translates with roll/push)
    const dieDebugColor =
      die.state === 'sinking' ? 0xfbbf24 : die.state === 'rising' ? 0x34d399 : 0x22d3ee;
    const debugMeshMat = new THREE.LineBasicMaterial({
      color: dieDebugColor,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const debugMeshWireframe = new THREE.LineSegments(this.debugDieEdgesGeo, debugMeshMat);
    debugMeshWireframe.renderOrder = 25;
    debugMeshWireframe.visible = this.debugMode;
    cubeMesh.add(debugMeshWireframe);

    // Authoritative logical grid-cell footprint outline on the cargo deck
    const debugCellMat = new THREE.LineBasicMaterial({
      color: dieDebugColor,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const debugCellWireframe = new THREE.LineSegments(this.debugCellFootprintGeo, debugCellMat);
    debugCellWireframe.renderOrder = 24;
    debugCellWireframe.visible = this.debugMode;
    this.debugGroup.add(debugCellWireframe);

    const pivotGroup = new THREE.Group();
    pivotGroup.add(cubeMesh);

    const shadowMesh = new THREE.Mesh(
      this.shadowGeometry,
      new THREE.MeshBasicMaterial({
        map: this.textures.contactShadow,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      }),
    );
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.015;

    // Non-color-only sinking countdown frame on top of the die
    const sinkFrame = new THREE.Mesh(
      this.sinkFrameGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    sinkFrame.rotation.x = -Math.PI / 2;
    sinkFrame.rotation.z = Math.PI / 4;
    sinkFrame.visible = false;

    // Non-color-only rising elevator bracket collar on the deck hatch
    const riseCollar = new THREE.Group();
    const collarMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.88,
    });
    const offset = 0.45;
    for (const [bx, bz, rot] of [
      [0, -offset, 0],
      [0, offset, 0],
      [-offset, 0, Math.PI / 2],
      [offset, 0, Math.PI / 2],
    ]) {
      const bar = new THREE.Mesh(this.riseBracketGeo, collarMat);
      bar.position.set(bx, 0.04, bz);
      bar.rotation.y = rot;
      riseCollar.add(bar);
    }
    riseCollar.visible = false;

    this.diceGroup.add(pivotGroup, shadowMesh, sinkFrame, riseCollar);

    return {
      pivotGroup,
      cubeMesh,
      materials,
      shadowMesh,
      sinkFrame,
      riseCollar,
      debugMeshWireframe,
      debugMeshMat,
      debugCellWireframe,
      debugCellMat,
      lastVisualState: die.state,
      worldX: 0,
      worldZ: 0,
      lastTopFace: die.faces.top,
      sparkAccumulator: 0,
    };
  }

  private syncScene(dt: number): void {
    const state = this.latestState;
    if (!state) return;

    const activeDieIds = new Set<number>();

    for (const die of state.dice) {
      if (die.cleared) continue;
      activeDieIds.add(die.id);

      const toWorld = this.gridToWorld(die.x, die.y, state.width, state.height);

      let vis = this.dieVisuals.get(die.id);
      if (!vis) {
        vis = this.createDieVisual(die);
        vis.worldX = toWorld.x;
        vis.worldZ = toWorld.z;
        this.dieVisuals.set(die.id, vis);
        if (die.state === 'sinking') {
          this.emitSinkingHatchSparks(
            toWorld.x,
            DIE_SIZE * 0.55,
            toWorld.z,
            10,
            die.faces.top === 1 ? 'crimson' : 'amber',
          );
        }
      }

      vis.worldX = toWorld.x;
      vis.worldZ = toWorld.z;
      vis.lastTopFace = die.faces.top;

      // Swap texture set if state changed (rising / active / sinking)
      if (vis.lastVisualState !== die.state) {
        const canonicalFaces: Array<1 | 2 | 3 | 4 | 5 | 6> = [3, 4, 1, 6, 5, 2];
        const bucket =
          die.state === 'sinking'
            ? this.textures.sinking
            : die.state === 'rising'
              ? this.textures.rising
              : this.textures.active;
        vis.materials.forEach((m, i) => {
          m.map = bucket[canonicalFaces[i]];
          m.color.setHex(
            die.state === 'sinking'
              ? 0xfcd34d
              : die.state === 'rising'
                ? 0x99f6e4
                : 0x9c9ca4,
          );
          m.emissive.setHex(
            die.state === 'sinking' ? 0xffe4a8 : die.state === 'rising' ? 0xbefcf0 : 0xffffff,
          );
          m.emissiveIntensity = die.state === 'sinking' ? 1.85 : die.state === 'rising' ? 1.45 : 1.6;
          m.needsUpdate = true;
        });
        if (die.state === 'sinking') {
          this.emitSinkingHatchSparks(
            toWorld.x,
            DIE_SIZE * 0.6,
            toWorld.z,
            12,
            die.faces.top === 1 ? 'crimson' : 'amber',
          );
        }
        const dieDebugColor =
          die.state === 'sinking' ? 0xfbbf24 : die.state === 'rising' ? 0x34d399 : 0x22d3ee;
        vis.debugMeshMat.color.setHex(dieDebugColor);
        vis.debugCellMat.color.setHex(dieDebugColor);
        vis.lastVisualState = die.state;
      }

      // Base vertical elevation by state (rising emerges, active flush, sinking descends)
      let baseY = 0;
      if (die.state === 'rising') {
        baseY = -DIE_SIZE * (1 - die.riseProgress);
      } else if (die.state === 'sinking') {
        const sinkFrac =
          die.sinkTotalMs > 0 ? 1 - Math.max(0, die.sinkRemainingMs) / die.sinkTotalMs : 0;
        baseY = -DIE_SIZE * 0.82 * sinkFrac;

        // Continuous industrial grinding sparks spraying from the sinking die's perimeter hatch seam
        if (!this.reducedMotion) {
          vis.sparkAccumulator += dt * (1.15 + sinkFrac * 2.5);
          if (vis.sparkAccumulator >= 0.045) {
            vis.sparkAccumulator = 0;
            const sparkY = Math.max(0.05, baseY + DIE_SIZE * (0.68 - sinkFrac * 0.35));
            this.emitSinkingHatchSparks(
              toWorld.x,
              sparkY,
              toWorld.z,
              sinkFrac > 0.65 ? 4 : 2,
              die.faces.top === 1 ? 'crimson' : 'amber',
            );
          }
        }
      } else {
        vis.sparkAccumulator = 0;
      }

      // Reset pivot & mesh transforms before applying animation
      vis.pivotGroup.rotation.set(0, 0, 0);
      vis.cubeMesh.position.set(0, 0, 0);

      if (die.anim && die.anim.kind === 'roll' && die.anim.direction && !this.reducedMotion) {
        const rawT = Math.min(1, die.anim.elapsedMs / Math.max(1, die.anim.durationMs));
        const t = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
        const fromWorld = this.gridToWorld(
          die.anim.fromX,
          die.anim.fromY,
          state.width,
          state.height,
        );

        // Exact bottom-edge pivot between fromCell and toCell
        const pivotX = (fromWorld.x + toWorld.x) * 0.5;
        const pivotZ = (fromWorld.z + toWorld.z) * 0.5;
        const offsetX = fromWorld.x - pivotX;
        const offsetZ = fromWorld.z - pivotZ;

        let angle = 0;
        if (die.anim.direction === 'up') {
          _axis.set(1, 0, 0);
          angle = -t * (Math.PI / 2);
        } else if (die.anim.direction === 'down') {
          _axis.set(1, 0, 0);
          angle = t * (Math.PI / 2);
        } else if (die.anim.direction === 'right') {
          _axis.set(0, 0, 1);
          angle = -t * (Math.PI / 2);
        } else {
          _axis.set(0, 0, 1);
          angle = t * (Math.PI / 2);
        }

        _quatRoll.setFromAxisAngle(_axis, angle);
        _vec3.set(offsetX, HALF_DIE, offsetZ).applyQuaternion(_quatRoll);

        vis.pivotGroup.position.set(pivotX + _vec3.x, baseY + _vec3.y, pivotZ + _vec3.z);

        // Compose roll quaternion over starting orientation
        facesToQuaternion(die.anim.fromFaces, _quat);
        vis.cubeMesh.quaternion.copy(_quatRoll).multiply(_quat);

        vis.shadowMesh.position.set(
          THREE.MathUtils.lerp(fromWorld.x, toWorld.x, t),
          0.015,
          THREE.MathUtils.lerp(fromWorld.z, toWorld.z, t),
        );
      } else if (die.anim && die.anim.kind === 'push' && !this.reducedMotion) {
        const rawT = Math.min(1, die.anim.elapsedMs / Math.max(1, die.anim.durationMs));
        const t = 1 - Math.pow(1 - rawT, 3);
        const fromWorld = this.gridToWorld(
          die.anim.fromX,
          die.anim.fromY,
          state.width,
          state.height,
        );
        const cx = THREE.MathUtils.lerp(fromWorld.x, toWorld.x, t);
        const cz = THREE.MathUtils.lerp(fromWorld.z, toWorld.z, t);
        vis.pivotGroup.position.set(cx, baseY + HALF_DIE, cz);
        facesToQuaternion(die.faces, vis.cubeMesh.quaternion);
        vis.shadowMesh.position.set(cx, 0.015, cz);
      } else {
        // Resting, rising, or sinking
        let jitterX = 0;
        let jitterZ = 0;
        if (die.state === 'sinking' && !this.reducedMotion) {
          jitterX = Math.sin(this.elapsedSec * 42 + die.id) * 0.018;
          jitterZ = Math.cos(this.elapsedSec * 38 + die.id * 2) * 0.018;
        }
        vis.pivotGroup.position.set(toWorld.x + jitterX, baseY + HALF_DIE, toWorld.z + jitterZ);
        facesToQuaternion(die.faces, vis.cubeMesh.quaternion);
        vis.shadowMesh.position.set(toWorld.x, 0.015, toWorld.z);
      }

      // Shadow visibility
      vis.shadowMesh.visible = die.state !== 'rising' || die.riseProgress > 0.3;

      // Sinking geometric countdown frame (scales down as remaining time drops)
      if (die.state === 'sinking') {
        const remFrac =
          die.sinkTotalMs > 0 ? Math.max(0.08, die.sinkRemainingMs / die.sinkTotalMs) : 0.5;
        vis.sinkFrame.visible = true;
        vis.sinkFrame.position.set(toWorld.x, Math.max(0.03, baseY + DIE_SIZE + 0.03), toWorld.z);
        vis.sinkFrame.scale.setScalar(0.35 + remFrac * 0.72);
      } else {
        vis.sinkFrame.visible = false;
      }

      // Rising mechanical elevator collar
      if (die.state === 'rising') {
        vis.riseCollar.visible = true;
        vis.riseCollar.position.set(toWorld.x, 0.02 + die.riseProgress * 0.14, toWorld.z);
        const pulse = 1 + Math.sin(this.elapsedSec * 8) * 0.04;
        vis.riseCollar.scale.set(pulse, 1, pulse);
      } else {
        vis.riseCollar.visible = false;
      }

      // Sync visual debug wireframe visibility & authoritative grid-cell footprint
      vis.debugMeshWireframe.visible = this.debugMode;
      vis.debugCellWireframe.visible = this.debugMode;
      if (this.debugMode) {
        vis.debugCellWireframe.position.set(toWorld.x, 0.032, toWorld.z);
      }
    }

    // Remove cleared dice meshes and trigger per-die chain-clear industrial spark eruption
    for (const [id, vis] of this.dieVisuals.entries()) {
      if (!activeDieIds.has(id)) {
        if (vis.lastVisualState === 'sinking') {
          this.emitChainClearSparks(vis.worldX, vis.worldZ, vis.lastTopFace, 1, 0.95);
        }
        this.diceGroup.remove(vis.pivotGroup, vis.shadowMesh, vis.sinkFrame, vis.riseCollar);
        this.debugGroup.remove(vis.debugCellWireframe);
        vis.materials.forEach((m) => m.dispose());
        (vis.shadowMesh.material as THREE.Material).dispose();
        (vis.sinkFrame.material as THREE.Material).dispose();
        vis.debugMeshMat.dispose();
        vis.debugCellMat.dispose();
        this.dieVisuals.delete(id);
      }
    }

    // Sync Robots & track active robot for dynamic point-light rig
    const activeRobotIds = new Set<string>();
    let trackedFound = false;
    let trackedSeatIndex = 0;
    let trackedX = 0;
    let trackedY = 0;
    let trackedZ = 0;
    let trackedForwardX = 0;
    let trackedForwardZ = 1;
    let trackedBusy = false;
    let trackedOnSinking = false;

    for (const robot of state.robots) {
      activeRobotIds.add(robot.id);
      const isLocal = robot.id === this.localRobotId;
      let rig = this.robotVisuals.get(robot.id);
      if (!rig) {
        rig = createRobotMesh(robot.seatIndex, isLocal);
        this.robotsGroup.add(rig.root);
        this.robotVisuals.set(robot.id, rig);
      }
      let trail = this.robotTrails.get(robot.id);
      if (!trail) {
        trail = this.createRobotTrail(robot.seatIndex);
        this.robotTrails.set(robot.id, trail);
      }
      let robotDbg = this.robotDebugVisuals.get(robot.id);
      if (!robotDbg) {
        robotDbg = this.createRobotDebugVisual(isLocal);
        this.robotDebugVisuals.set(robot.id, robotDbg);
      }

      rig.localIndicator.visible = isLocal && robot.alive;

      if (!robot.alive) {
        rig.root.scale.setScalar(0.65);
        rig.body.rotation.z = Math.PI / 2.2;
        rig.root.visible = false;
        robotDbg.boxWireframe.visible = false;
        robotDbg.cellWireframe.visible = false;
        robotDbg.facingRay.visible = false;
        this.resetRobotTrail(trail);
        continue;
      }

      rig.root.visible = true;
      rig.root.scale.setScalar(1);
      rig.body.rotation.z = 0;

      const toWorld = this.gridToWorld(robot.x, robot.y, state.width, state.height);
      const standingDie = state.dice.find(
        (d) => !d.cleared && d.x === robot.x && d.y === robot.y,
      );
      const getDieTopY = (die: DieEntity | undefined): number => {
        if (!die) return 0;
        if (die.state === 'rising') return DIE_SIZE * die.riseProgress;
        if (die.state === 'sinking') {
          const frac = die.sinkTotalMs > 0 ? 1 - die.sinkRemainingMs / die.sinkTotalMs : 0;
          return Math.max(0, DIE_SIZE * (1 - 0.82 * frac));
        }
        return DIE_SIZE;
      };

      const targetY = getDieTopY(standingDie);

      let rx = toWorld.x;
      let rz = toWorld.z;
      let ry = targetY;

      if (robot.anim && !this.reducedMotion) {
        const rawT = Math.min(1, robot.anim.elapsedMs / Math.max(1, robot.anim.durationMs));
        const t = 1 - Math.pow(1 - rawT, 2);
        const fromW = this.gridToWorld(
          robot.anim.fromX,
          robot.anim.fromY,
          state.width,
          state.height,
        );

        if (robot.anim.kind === 'bump') {
          const bumpAmt = Math.sin(rawT * Math.PI) * 0.16;
          const dx = robot.anim.direction === 'right' ? 1 : robot.anim.direction === 'left' ? -1 : 0;
          const dz = robot.anim.direction === 'down' ? 1 : robot.anim.direction === 'up' ? -1 : 0;
          rx = toWorld.x + dx * bumpAmt;
          rz = toWorld.z + dz * bumpAmt;
        } else {
          rx = THREE.MathUtils.lerp(fromW.x, toWorld.x, t);
          rz = THREE.MathUtils.lerp(fromW.z, toWorld.z, t);
          const startY = robot.anim.fromElevated ? DIE_SIZE : 0;
          const arc = Math.sin(rawT * Math.PI) * (robot.anim.kind === 'roll' ? 0.24 : 0.14);
          ry = THREE.MathUtils.lerp(startY, targetY, t) + arc;
        }
      }

      // Gentle idle hover/breathing bob
      const idleBob = this.reducedMotion ? 0 : Math.sin(this.elapsedSec * 4 + robot.seatIndex) * 0.025;
      rig.root.position.set(rx, ry, rz);
      rig.body.position.y = idleBob;

      const targetYaw = directionToYaw(robot.facing);
      rig.body.rotation.y = targetYaw;

      // Sync robot wireframe collision bounds, logical cell footprint & forward facing collision ray
      robotDbg.boxWireframe.visible = this.debugMode;
      robotDbg.cellWireframe.visible = this.debugMode;
      robotDbg.facingRay.visible = this.debugMode;
      if (this.debugMode) {
        const isBump = robot.anim?.kind === 'bump';
        const dbgHex = isBump ? 0xff2a55 : isLocal ? 0x4ade80 : 0xf43f5e;
        robotDbg.boxMat.color.setHex(dbgHex);
        robotDbg.cellMat.color.setHex(dbgHex);
        robotDbg.facingMat.color.setHex(isBump ? 0xff2a55 : 0xfef08a);

        robotDbg.boxWireframe.position.set(rx, ry, rz);
        robotDbg.boxWireframe.rotation.set(0, targetYaw, 0);

        robotDbg.cellWireframe.position.set(toWorld.x, targetY + 0.036, toWorld.z);

        robotDbg.facingRay.position.set(rx, ry, rz);
        robotDbg.facingRay.rotation.set(0, targetYaw, 0);
      }

      // Update dynamic dual-rail ion light trail & holographic speed afterimages behind moving robot
      const robotFx = robot.facing === 'right' ? 1 : robot.facing === 'left' ? -1 : 0;
      const robotFz = robot.facing === 'down' ? 1 : robot.facing === 'up' ? -1 : 0;
      const isMoving = Boolean(robot.anim && robot.anim.kind !== 'bump');
      this.updateRobotTrail(trail, dt, rx, ry, rz, robotFx, robotFz, targetYaw, isMoving);

      if (isLocal && !this.reducedMotion) {
        rig.localIndicator.position.y = 0.92 + Math.sin(this.elapsedSec * 5) * 0.06;
        rig.localIndicator.rotation.y = this.elapsedSec * 2.2;
      }

      // Dim robot slightly if disconnected during online grace period
      for (const m of rig.hitFlashMaterials) {
        m.opacity = robot.connected ? 1 : 0.55;
        m.transparent = !robot.connected;
      }

      // Select the active robot to track with the dynamic point-light rig (prefer local player, fallback to first alive)
      if (isLocal || !trackedFound) {
        trackedFound = true;
        trackedSeatIndex = robot.seatIndex;
        trackedX = rx;
        trackedY = ry;
        trackedZ = rz;
        trackedForwardX = robotFx;
        trackedForwardZ = robotFz;
        trackedBusy = isMoving;
        trackedOnSinking = standingDie?.state === 'sinking';
      }
    }

    for (const [id, rig] of this.robotVisuals.entries()) {
      if (!activeRobotIds.has(id)) {
        this.robotsGroup.remove(rig.root);
        this.robotVisuals.delete(id);
        const trail = this.robotTrails.get(id);
        if (trail) {
          this.disposeRobotTrail(trail);
          this.robotTrails.delete(id);
        }
        const dbg = this.robotDebugVisuals.get(id);
        if (dbg) {
          this.disposeRobotDebugVisual(dbg);
          this.robotDebugVisuals.delete(id);
        }
      }
    }

    // Update dynamic point-light rig tracking the active robot & casting soft shadows onto nearby dice
    this.hasActiveRobot = trackedFound;
    if (trackedFound) {
      const unitSpec = ROBOT_UNITS[trackedSeatIndex % ROBOT_UNITS.length];
      _robotLightColorTarget
        .setHex(unitSpec.accentInt)
        .lerp(_robotWarmWhite, trackedOnSinking ? 0.25 : 0.52);

      _robotLightTarget.set(
        trackedX + trackedForwardX * 0.36,
        trackedY + 2.35,
        trackedZ + trackedForwardZ * 0.36,
      );
      _robotGlowTarget.set(
        trackedX + trackedForwardX * 0.62,
        trackedY + 0.95,
        trackedZ + trackedForwardZ * 0.62,
      );

      if (!this.robotLightInitialized || this.reducedMotion) {
        this.robotPointLight.position.copy(_robotLightTarget);
        this.robotDeckGlowLight.position.copy(_robotGlowTarget);
        this.robotPointLight.color.copy(_robotLightColorTarget);
        this.robotDeckGlowLight.color.copy(_robotLightColorTarget);
        this.robotLightInitialized = true;
      } else {
        const posAlpha = 1 - Math.exp(-15 * dt);
        const colAlpha = 1 - Math.exp(-9 * dt);
        this.robotPointLight.position.lerp(_robotLightTarget, posAlpha);
        this.robotDeckGlowLight.position.lerp(_robotGlowTarget, posAlpha);
        this.robotPointLight.color.lerp(_robotLightColorTarget, colAlpha);
        this.robotDeckGlowLight.color.lerp(_robotLightColorTarget, colAlpha);
      }

      const subtleBreath = this.reducedMotion ? 0 : Math.sin(this.elapsedSec * 3.6) * 0.1;
      const actionBoost = trackedBusy ? 0.32 : trackedOnSinking ? 0.45 : 0;
      const targetMainIntensity = 2.15 + actionBoost + subtleBreath;
      const targetGlowIntensity = 0.58 + actionBoost * 0.35 + subtleBreath * 0.25;
      const intAlpha = 1 - Math.exp(-10 * dt);
      this.robotPointLight.intensity = THREE.MathUtils.lerp(
        this.robotPointLight.intensity,
        targetMainIntensity,
        intAlpha,
      );
      this.robotDeckGlowLight.intensity = THREE.MathUtils.lerp(
        this.robotDeckGlowLight.intensity,
        targetGlowIntensity,
        intAlpha,
      );
      this.activeRobotWorldPos.set(trackedX, trackedY + 0.65, trackedZ);
    } else {
      const fadeAlpha = 1 - Math.exp(-6 * dt);
      this.robotPointLight.intensity = THREE.MathUtils.lerp(this.robotPointLight.intensity, 0.35, fadeAlpha);
      this.robotDeckGlowLight.intensity = THREE.MathUtils.lerp(this.robotDeckGlowLight.intensity, 0.15, fadeAlpha);
    }

    // Highlight nearby dice around the active robot so interactable dice catch crisp specular feedback
    const proximityRange = CELL_SIZE * 1.9;
    for (const vis of this.dieVisuals.values()) {
      let proximity = 0;
      if (this.hasActiveRobot) {
        const dx = vis.worldX - this.activeRobotWorldPos.x;
        const dz = vis.worldZ - this.activeRobotWorldPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < proximityRange) {
          proximity = 1 - dist / proximityRange;
        }
      }
      const targetEnv = 0.25 + proximity * 0.16;
      const targetClearcoat = 0.18 + proximity * 0.14;
      const matAlpha = 1 - Math.exp(-12 * dt);
      for (const m of vis.materials) {
        m.envMapIntensity = THREE.MathUtils.lerp(m.envMapIntensity, targetEnv, matAlpha);
        m.clearcoat = THREE.MathUtils.lerp(m.clearcoat, targetClearcoat, matAlpha);
      }
    }

    // Update orbital drift dust-mote shader uniforms (time, dynamic deck span, active robot light position)
    if (this.orbitalDriftMat) {
      this.orbitalDriftMat.uniforms['uTime'].value = this.elapsedSec;
      const boardHalfSpan = Math.max(this.currentBoardW || 7, this.currentBoardH || 7) * CELL_SIZE * 0.5 + 2.4;
      this.orbitalDriftMat.uniforms['uBoundsXZ'].value = boardHalfSpan;
      this.orbitalDriftMat.uniforms['uRobotLightPos'].value.copy(this.robotPointLight.position);
      this.orbitalDriftMat.uniforms['uRobotLightColor'].value.copy(this.robotPointLight.color);
    }

    // Advance pooled sci-fi industrial sparks & embers with deck ricochet physics
    let particlesDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      particlesDirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -50, 0);
        _dummy.scale.set(0.001, 0.001, 0.001);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const drag = Math.max(0.85, 1 - 1.15 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Ricochet sparks off the metallic cargo deck plating
      if (p.y <= 0.024 && p.vy < 0) {
        p.y = 0.024;
        if (p.bounces < 3) {
          p.vy = -p.vy * (0.36 + (i % 3) * 0.08);
          p.vx *= 0.78;
          p.vz *= 0.78;
          p.bounces++;
        } else {
          p.vy = 0;
        }
      }

      const ageFrac = p.life / p.maxLife;
      const lifeRem = 1 - ageFrac;
      p.color.lerpColors(p.colorStart, p.colorEnd, Math.min(1, ageFrac * 1.18));

      _dummy.position.set(p.x, p.y, p.z);

      if (p.kind === 'spark') {
        const speedSq = p.vx * p.vx + p.vy * p.vy + p.vz * p.vz;
        const speed = Math.sqrt(speedSq);
        if (speed > 0.05) {
          _lookTarget.set(p.x + p.vx, p.y + p.vy, p.z + p.vz);
          _dummy.lookAt(_lookTarget);
        }
        const widthScale = p.scale * (0.35 + 0.65 * lifeRem);
        const streakStretch = p.scale * (0.75 + Math.min(2.6, speed * 0.38)) * (0.4 + 0.6 * lifeRem);
        _dummy.scale.set(widthScale, widthScale, streakStretch);
      } else {
        _dummy.rotation.set(p.life * 9, p.life * 7, p.life * 5);
        _dummy.scale.setScalar(p.scale * (0.55 + 0.65 * lifeRem));
      }

      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (particlesDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateCamera(dt: number): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    const boardSpan = Math.max(this.currentBoardW || 7, this.currentBoardH || 7) * CELL_SIZE;

    if (this.isTitleShowcase) {
      const angle = this.reducedMotion ? 0.55 : this.elapsedSec * 0.14;
      const radius = boardSpan * (aspect < 0.9 ? 1.9 : 1.38);
      _targetCamPos.set(Math.sin(angle) * radius, boardSpan * 0.98, Math.cos(angle) * radius);
      // Offset look left on desktop so the deck sits gracefully in the right two-thirds beside the title lockup
      _targetLookAt.set(aspect > 1.15 ? -2.3 : 0, 0.2, 0);
    } else {
      // Fixed angled gameplay camera that keeps the ENTIRE cargo deck visible on desktop & mobile!
      const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
      const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
      const margin = aspect < 0.85 ? 1.54 : 1.24;
      const fitWidthDist = (boardSpan * margin) / (2 * Math.tan(hFovRad / 2));
      const fitHeightDist = (boardSpan * margin) / (2 * Math.tan(vFovRad / 2));
      const dist = Math.max(fitWidthDist, fitHeightDist, 7.6);

      // Fixed 52-degree elevated angled perspective looking slightly down onto the deck
      const elev = THREE.MathUtils.degToRad(52);
      const yPos = Math.sin(elev) * dist;
      const zPos = Math.cos(elev) * dist;

      _targetCamPos.set(0, yPos, zPos + (aspect < 0.85 ? 1.15 : 0.35));
      _targetLookAt.set(0, 0, aspect < 0.85 ? 1.1 : 0.15);
    }

    const alpha = this.reducedMotion ? 1 : 1 - Math.exp(-6.5 * dt);
    this.camPos.lerp(_targetCamPos, alpha);
    this.camLook.lerp(_targetLookAt, alpha);

    // Trauma camera shake
    let shakeX = 0;
    let shakeY = 0;
    if (this.trauma > 0.001 && !this.reducedMotion) {
      const mag = this.trauma * this.trauma * 0.22;
      shakeX = (Math.random() - 0.5) * mag;
      shakeY = (Math.random() - 0.5) * mag;
      this.trauma = Math.max(0, this.trauma - dt * 2.2);
    }

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);

    this.deepSpaceBackdrop.update(
      dt,
      this.elapsedSec,
      this.camera.position,
      this.activeRobotWorldPos,
      this.hasActiveRobot,
    );
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    const pr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(pr);
    if (this.orbitalDriftMat) {
      this.orbitalDriftMat.uniforms['uPixelRatio'].value = pr;
    }
    this.deepSpaceBackdrop.setPixelRatio(pr);
    this.composer.setSize(w, h);
    if (this.aoPass) {
      this.aoPass.uniforms['uResolution'].value.set(w, h);
    }
    if (this.chromaticAberrationPass) {
      this.chromaticAberrationPass.uniforms['uResolution'].value.set(w, h);
    }
    if (this.bloomPass) {
      const bloomScale = this.isSoftwareGl ? 0.5 : 1;
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(w * bloomScale)),
        Math.max(1, Math.floor(h * bloomScale)),
      );
    }
    if (this.latestState) {
      this.syncScene(0.016);
      this.updateCamera(1);
      this.grainPass.uniforms['uTime'].value = this.elapsedSec;
      this.composer.render();
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 100);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 10);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 100);
      }
    };
    this.frameId = window.setTimeout(poll, 10);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.08, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;
    this.elapsedSec += dt;

    this.syncScene(dt);
    this.updateCamera(dt);
    const baseAberration = this.reducedMotion ? 0.0014 : 0.0028;
    const traumaBoost = this.reducedMotion ? 0 : this.trauma * 0.0042;
    this.chromaticAberrationPass.uniforms['uAberrationOffset'].value = baseAberration + traumaBoost;
    this.grainPass.uniforms['uTime'].value = this.reducedMotion ? 0 : this.elapsedSec;
    this.composer.render();
    this.scheduleNextFrame();
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  /**
   * Creates a dynamic dual-rail ion plasma light trail ribbon + 3 kinetic holographic motion-blur
   * afterimage echoes tailored to the robot's unit accent palette.
   */
  private createRobotTrail(seatIndex: number): RobotTrailRig {
    const spec = ROBOT_UNITS[seatIndex % ROBOT_UNITS.length];
    const primaryColor = new THREE.Color(spec.colorInt);
    const accentColor = new THREE.Color(spec.accentInt);

    const vertCount = ROBOT_TRAIL_SAMPLES * 2;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const alphas = new Float32Array(vertCount);
    const indices = new Uint16Array((ROBOT_TRAIL_SAMPLES - 1) * 6);

    for (let i = 0; i < ROBOT_TRAIL_SAMPLES; i++) {
      const u = i / (ROBOT_TRAIL_SAMPLES - 1);
      uvs[i * 4] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;

      if (i < ROBOT_TRAIL_SAMPLES - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        const idx = i * 6;
        indices[idx] = a;
        indices[idx + 1] = b;
        indices[idx + 2] = c;
        indices[idx + 3] = b;
        indices[idx + 4] = d;
        indices[idx + 5] = c;
      }
    }

    const ribbonGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const uvAttr = new THREE.BufferAttribute(uvs, 2);
    const alphaAttr = new THREE.BufferAttribute(alphas, 1);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);

    ribbonGeo.setAttribute('position', posAttr);
    ribbonGeo.setAttribute('uv', uvAttr);
    ribbonGeo.setAttribute('aAlpha', alphaAttr);
    ribbonGeo.setIndex(new THREE.BufferAttribute(indices, 1));

    const ribbonMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uColorPrimary: { value: primaryColor.clone() },
        uColorAccent: { value: accentColor.clone() },
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying vec2 vUv;
        varying float vAlpha;
        void main() {
          vUv = uv;
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorPrimary;
        uniform vec3 uColorAccent;
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        varying float vAlpha;

        void main() {
          float headFade = smoothstep(0.0, 0.08, vUv.x);
          float tailFade = pow(1.0 - vUv.x, 1.45);

          // Twin high-tech ion thruster rails flanking a translucent holographic wake core
          float railA = exp(-pow((vUv.y - 0.20) * 11.5, 2.0));
          float railB = exp(-pow((vUv.y - 0.80) * 11.5, 2.0));
          float dualRails = clamp(railA + railB, 0.0, 1.0);

          float centerRibbon = exp(-pow((vUv.y - 0.50) * 3.1, 2.0));
          float edgeMask = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);

          // Subtle scrolling data-pulse scanlines moving away from the thrusters
          float scan = 0.78 + 0.22 * sin(vUv.x * 46.0 - uTime * 28.0);
          float coreHot = smoothstep(0.32, 0.0, vUv.x);

          vec3 baseCol = mix(uColorPrimary, uColorAccent, clamp(dualRails * 0.75 + coreHot * 0.55, 0.0, 1.0));
          vec3 col = baseCol * (0.55 + 0.95 * dualRails + 0.45 * coreHot);
          float energy = (dualRails * 0.92 + centerRibbon * 0.34 * scan) * edgeMask;
          float alpha = energy * headFade * tailFade * vAlpha * uIntensity;

          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.frustumCulled = false;
    ribbonMesh.renderOrder = 3;
    ribbonMesh.visible = false;
    this.trailsGroup.add(ribbonMesh);

    // 3 kinetic holographic motion-blur afterimage shells trailing along the robot's recent path
    const ghostMeshes: THREE.Mesh[] = [];
    const ghostMaterials: THREE.ShaderMaterial[] = [];
    for (let g = 0; g < ROBOT_GHOST_COUNT; g++) {
      const ghostMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        fog: false,
        uniforms: {
          uColorPrimary: { value: primaryColor.clone() },
          uColorAccent: { value: accentColor.clone() },
          uOpacity: { value: 0 },
          uTime: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vNormalView;
          varying vec3 vViewPos;
          varying float vLocalY;
          void main() {
            vLocalY = position.y;
            vNormalView = normalize(normalMatrix * normal);
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mvPos.xyz;
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColorPrimary;
          uniform vec3 uColorAccent;
          uniform float uOpacity;
          uniform float uTime;
          varying vec3 vNormalView;
          varying vec3 vViewPos;
          varying float vLocalY;

          void main() {
            vec3 N = normalize(vNormalView);
            vec3 V = normalize(vViewPos);
            float fresnel = pow(1.0 - abs(dot(N, V)), 2.8);
            float scanline = 0.68 + 0.32 * sin(vLocalY * 84.0 - uTime * 26.0);
            vec3 col = mix(uColorPrimary, uColorAccent, fresnel * 0.9);
            float alpha = (0.08 + 0.76 * fresnel) * scanline * uOpacity;
            if (alpha < 0.004) discard;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      const ghostMesh = new THREE.Mesh(this.ghostShellGeo, ghostMat);
      ghostMesh.renderOrder = 3;
      ghostMesh.visible = false;
      this.trailsGroup.add(ghostMesh);
      ghostMeshes.push(ghostMesh);
      ghostMaterials.push(ghostMat);
    }

    const samples: TrailSample[] = [];
    for (let i = 0; i < ROBOT_TRAIL_SAMPLES; i++) {
      samples.push({ x: 0, y: 0, z: 0, dx: 0, dz: 1, age: ROBOT_TRAIL_MAX_AGE, yaw: 0 });
    }

    return {
      ribbonMesh,
      ribbonGeo,
      ribbonMat,
      posAttr,
      uvAttr,
      alphaAttr,
      ghostMeshes,
      ghostMaterials,
      samples,
      sampleCount: 0,
      lastX: 0,
      lastY: 0,
      lastZ: 0,
      initialized: false,
      smoothedSpeed: 0,
      trailIntensity: 0,
    };
  }

  private resetRobotTrail(trail: RobotTrailRig): void {
    trail.sampleCount = 0;
    trail.initialized = false;
    trail.smoothedSpeed = 0;
    trail.trailIntensity = 0;
    trail.ribbonMesh.visible = false;
    for (let g = 0; g < trail.ghostMeshes.length; g++) {
      trail.ghostMeshes[g].visible = false;
    }
  }

  private disposeRobotTrail(trail: RobotTrailRig): void {
    this.trailsGroup.remove(trail.ribbonMesh);
    trail.ribbonGeo.dispose();
    trail.ribbonMat.dispose();
    for (let g = 0; g < trail.ghostMeshes.length; g++) {
      this.trailsGroup.remove(trail.ghostMeshes[g]);
      trail.ghostMaterials[g].dispose();
    }
  }

  private pushTrailSample(
    trail: RobotTrailRig,
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    age: number,
    yaw: number,
  ): void {
    const maxShift = Math.min(trail.sampleCount, ROBOT_TRAIL_SAMPLES - 1);
    for (let i = maxShift; i > 0; i--) {
      const dst = trail.samples[i];
      const src = trail.samples[i - 1];
      dst.x = src.x;
      dst.y = src.y;
      dst.z = src.z;
      dst.dx = src.dx;
      dst.dz = src.dz;
      dst.age = src.age;
      dst.yaw = src.yaw;
    }
    const head = trail.samples[0];
    head.x = x;
    head.y = y;
    head.z = z;
    head.dx = dx;
    head.dz = dz;
    head.age = age;
    head.yaw = yaw;
    if (trail.sampleCount < ROBOT_TRAIL_SAMPLES) {
      trail.sampleCount++;
    }
  }

  private updateRobotTrail(
    trail: RobotTrailRig,
    dt: number,
    rx: number,
    ry: number,
    rz: number,
    facingX: number,
    facingZ: number,
    yaw: number,
    isMovingAnim: boolean,
  ): void {
    if (this.reducedMotion) {
      if (trail.ribbonMesh.visible || trail.sampleCount > 0) {
        this.resetRobotTrail(trail);
      }
      return;
    }

    if (!trail.initialized) {
      trail.lastX = rx;
      trail.lastY = ry;
      trail.lastZ = rz;
      trail.initialized = true;
      return;
    }

    const moveDx = rx - trail.lastX;
    const moveDy = ry - trail.lastY;
    const moveDz = rz - trail.lastZ;
    const stepDist = Math.hypot(moveDx, moveDy, moveDz);

    // Reset immediately on teleport / board reset so no stray laser spans the deck
    if (stepDist > CELL_SIZE * 2.8) {
      this.resetRobotTrail(trail);
      trail.lastX = rx;
      trail.lastY = ry;
      trail.lastZ = rz;
      trail.initialized = true;
      return;
    }

    // Age existing samples
    for (let i = 0; i < trail.sampleCount; i++) {
      trail.samples[i].age += dt;
    }
    while (trail.sampleCount > 0 && trail.samples[trail.sampleCount - 1].age >= ROBOT_TRAIL_MAX_AGE) {
      trail.sampleCount--;
    }

    const instSpeed = stepDist / Math.max(dt, 0.004);
    const horizDist = Math.hypot(moveDx, moveDz);
    const dirX = horizDist > 0.004 ? moveDx / horizDist : facingX;
    const dirZ = horizDist > 0.004 ? moveDz / horizDist : facingZ;

    // Emit subdivided samples across the movement step so trails stay silky-smooth at any framerate
    if (stepDist > 0.025) {
      const subSteps = Math.min(6, Math.max(1, Math.ceil(stepDist / 0.14)));
      const anchorOffset = 0.14;
      for (let s = 1; s <= subSteps; s++) {
        const frac = s / subSteps;
        const sx = trail.lastX + moveDx * frac - dirX * anchorOffset;
        const sy = trail.lastY + moveDy * frac + 0.2;
        const sz = trail.lastZ + moveDz * frac - dirZ * anchorOffset;
        const sampleAge = dt * (1 - frac) * 0.85;
        this.pushTrailSample(trail, sx, sy, sz, dirX, dirZ, sampleAge, yaw);
      }
    } else if (trail.sampleCount > 0) {
      // Keep head anchored to robot's rear thruster while the tail smoothly catches up & dissolves
      const head = trail.samples[0];
      head.x = rx - dirX * 0.14;
      head.y = ry + 0.2;
      head.z = rz - dirZ * 0.14;
      head.age = Math.min(head.age, ROBOT_TRAIL_MAX_AGE * 0.85);
    }

    trail.lastX = rx;
    trail.lastY = ry;
    trail.lastZ = rz;

    const targetSpeed = isMovingAnim ? Math.max(instSpeed, 3.8) : instSpeed;
    const speedAlpha = 1 - Math.exp(-(targetSpeed > trail.smoothedSpeed ? 22 : 7.5) * dt);
    trail.smoothedSpeed = THREE.MathUtils.lerp(trail.smoothedSpeed, targetSpeed, speedAlpha);

    const activeBoost = stepDist > 0.025 || isMovingAnim ? 1.0 : 0.0;
    const intRate = activeBoost > trail.trailIntensity ? 26 : 4.2;
    trail.trailIntensity = THREE.MathUtils.lerp(
      trail.trailIntensity,
      activeBoost,
      1 - Math.exp(-intRate * dt),
    );

    if (trail.sampleCount < 2 || trail.trailIntensity < 0.015) {
      trail.ribbonMesh.visible = false;
      for (let g = 0; g < trail.ghostMeshes.length; g++) {
        trail.ghostMeshes[g].visible = false;
      }
      return;
    }

    // Update ribbon vertex strip, normalized active UVs, & smooth tail-tapering alpha
    const posArr = trail.posAttr.array as Float32Array;
    const uvArr = trail.uvAttr.array as Float32Array;
    const alphaArr = trail.alphaAttr.array as Float32Array;
    const lastIdx = trail.sampleCount - 1;
    const invLast = 1 / Math.max(1, lastIdx);

    for (let i = 0; i < ROBOT_TRAIL_SAMPLES; i++) {
      const sIdx = Math.min(i, lastIdx);
      const sample = trail.samples[sIdx];
      const normU = Math.min(1, sIdx * invLast);

      // Smooth mitered tangent across adjacent samples so 90-degree turns curve cleanly without kinks
      let tx = sample.dx;
      let tz = sample.dz;
      if (sIdx > 0 && sIdx < lastIdx) {
        const prev = trail.samples[sIdx - 1];
        const next = trail.samples[sIdx + 1];
        const mx = prev.x - next.x;
        const mz = prev.z - next.z;
        const mLen = Math.hypot(mx, mz);
        if (mLen > 0.005) {
          tx = mx / mLen;
          tz = mz / mLen;
        }
      }

      const sideX = -tz;
      const sideZ = tx;
      const ageFrac = Math.min(1, sample.age / ROBOT_TRAIL_MAX_AGE);
      const taper = Math.max(ageFrac, normU);
      const halfW = THREE.MathUtils.lerp(0.24, 0.018, taper);
      const vertAlpha = i < lastIdx ? Math.pow(1 - ageFrac, 1.35) * Math.pow(1 - normU, 1.15) : 0;

      const vBase = i * 6;
      posArr[vBase] = sample.x + sideX * halfW;
      posArr[vBase + 1] = sample.y;
      posArr[vBase + 2] = sample.z + sideZ * halfW;

      posArr[vBase + 3] = sample.x - sideX * halfW;
      posArr[vBase + 4] = sample.y;
      posArr[vBase + 5] = sample.z - sideZ * halfW;

      uvArr[i * 4] = normU;
      uvArr[i * 4 + 2] = normU;

      alphaArr[i * 2] = vertAlpha;
      alphaArr[i * 2 + 1] = vertAlpha;
    }

    trail.posAttr.needsUpdate = true;
    trail.uvAttr.needsUpdate = true;
    trail.alphaAttr.needsUpdate = true;
    trail.ribbonMat.uniforms['uTime'].value = this.elapsedSec;
    trail.ribbonMat.uniforms['uIntensity'].value = Math.min(1.0, trail.trailIntensity * 0.94);
    trail.ribbonMesh.visible = true;

    // Position kinetic holographic motion-blur afterimages tightly hugging the moving robot's wake
    const speedFactor = Math.min(1, trail.smoothedSpeed / 4.2);
    const ghostOpacityBase = trail.trailIntensity * (0.2 + 0.36 * speedFactor);

    for (let g = 0; g < ROBOT_GHOST_COUNT; g++) {
      const ghost = trail.ghostMeshes[g];
      const ghostMat = trail.ghostMaterials[g];
      const targetSampleIdx = Math.min(lastIdx, Math.round((g + 1) * 1.45));
      const s = trail.samples[targetSampleIdx];
      const ageFrac = Math.min(1, s.age / ROBOT_TRAIL_MAX_AGE);
      const distFromRobot = Math.hypot(s.x - rx, s.z - rz);

      if (targetSampleIdx > 0 && targetSampleIdx < lastIdx && distFromRobot > 0.1 && ageFrac < 0.72 && ghostOpacityBase > 0.03) {
        ghost.visible = true;
        ghost.position.set(s.x, s.y + 0.06, s.z);
        ghost.rotation.set(0, s.yaw, 0);
        const shrink = 1 - g * 0.14;
        // Elongate slightly along travel direction for sci-fi kinetic motion blur
        ghost.scale.set(shrink * 0.88, shrink * 0.84, shrink * (1.08 + speedFactor * 0.52));
        ghostMat.uniforms['uOpacity'].value = ghostOpacityBase * (1 - g * 0.3) * (1 - ageFrac);
        ghostMat.uniforms['uTime'].value = this.elapsedSec;
      } else {
        ghost.visible = false;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.textures.dispose();
    this.dieGeometry.dispose();
    this.shadowGeometry.dispose();
    this.sinkFrameGeo.dispose();
    this.riseBracketGeo.dispose();
    this.ghostShellGeo.dispose();
    this.debugDieEdgesGeo.dispose();
    this.debugCellFootprintGeo.dispose();
    this.debugRobotBoxGeo.dispose();
    this.debugFacingRayGeo.dispose();
    for (const vis of this.dieVisuals.values()) {
      vis.debugMeshMat.dispose();
      vis.debugCellMat.dispose();
    }
    for (const dbg of this.robotDebugVisuals.values()) {
      this.disposeRobotDebugVisual(dbg);
    }
    this.robotDebugVisuals.clear();
    while (this.debugBoardGroup.children.length > 0) {
      const child = this.debugBoardGroup.children.pop()!;
      this.debugBoardGroup.remove(child);
      if (child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }
    this.orbitalDriftGeo?.dispose();
    this.orbitalDriftMat?.dispose();
    this.deepSpaceBackdrop.dispose();
    for (const trail of this.robotTrails.values()) {
      this.disposeRobotTrail(trail);
    }
    this.robotTrails.clear();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
