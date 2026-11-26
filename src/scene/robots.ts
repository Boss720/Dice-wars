import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ROBOT_UNITS } from '../engine/config';

export interface RobotVisualRig {
  root: THREE.Group;
  body: THREE.Group;
  beaconRing: THREE.Mesh;
  localIndicator: THREE.Mesh;
  hitFlashMaterials: THREE.MeshStandardMaterial[];
}

/**
 * Builds one of 5 distinct HD composite 3D maintenance robot silhouettes (9-12 parts each),
 * pivoted cleanly at bottom-center (y = 0) with clearcoat car-paint hulls, anisotropic brushed titanium,
 * and luminous optical visors.
 */
export function createRobotMesh(
  seatIndex: number,
  isLocalPlayer: boolean,
): RobotVisualRig {
  const spec = ROBOT_UNITS[seatIndex % ROBOT_UNITS.length];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // High-gloss automotive clearcoat hull material
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: spec.colorInt,
    roughness: 0.24,
    metalness: 0.35,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
  });

  // Heavy industrial gunmetal chassis
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x162030,
    roughness: 0.58,
    metalness: 0.78,
  });

  // Anisotropic brushed titanium trim
  const trimSteelMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbd5e1,
    roughness: 0.2,
    metalness: 0.92,
    clearcoat: 0.4,
  });

  // High-contrast glowing optical visor / core
  const opticMat = new THREE.MeshStandardMaterial({
    color: spec.accentInt,
    emissive: spec.colorInt,
    emissiveIntensity: 1.35,
    roughness: 0.08,
    metalness: 0.1,
  });

  const hitFlashMaterials: THREE.MeshStandardMaterial[] = [hullMat];

  if (spec.chassis === 'rover') {
    // VEX-01: Tracked boxy maintenance rover with rounded beveled armor, twin antennae & visor hood
    const treadGeo = new RoundedBoxGeometry(0.15, 0.17, 0.58, 3, 0.03);
    const leftTread = new THREE.Mesh(treadGeo, darkSteelMat);
    leftTread.position.set(-0.225, 0.085, 0);
    const rightTread = new THREE.Mesh(treadGeo, darkSteelMat);
    rightTread.position.set(0.225, 0.085, 0);

    const rollerGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.52, 12);
    rollerGeo.rotateZ(Math.PI / 2);
    const axleF = new THREE.Mesh(rollerGeo, trimSteelMat);
    axleF.position.set(0, 0.08, 0.18);
    const axleB = new THREE.Mesh(rollerGeo, trimSteelMat);
    axleB.position.set(0, 0.08, -0.18);

    const chassis = new THREE.Mesh(new RoundedBoxGeometry(0.43, 0.26, 0.47, 3, 0.045), hullMat);
    chassis.position.set(0, 0.24, 0);

    const hood = new THREE.Mesh(new RoundedBoxGeometry(0.35, 0.17, 0.35, 3, 0.035), trimSteelMat);
    hood.position.set(0, 0.43, -0.02);

    const visor = new THREE.Mesh(new RoundedBoxGeometry(0.31, 0.095, 0.09, 2, 0.02), opticMat);
    visor.position.set(0, 0.43, 0.155);

    const antGeo = new THREE.CylinderGeometry(0.014, 0.022, 0.24, 10);
    const antL = new THREE.Mesh(antGeo, trimSteelMat);
    antL.position.set(-0.12, 0.61, -0.1);
    const antR = new THREE.Mesh(antGeo, trimSteelMat);
    antR.position.set(0.12, 0.57, -0.1);

    const pack = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.2, 0.13, 2, 0.025), darkSteelMat);
    pack.position.set(0, 0.28, -0.265);

    body.add(leftTread, rightTread, axleF, axleB, chassis, hood, visor, antL, antR, pack);
  } else if (spec.chassis === 'dome') {
    // KORA-02: Hover-skirt domed astro-unit with dorsal radar fin, equatorial collar & side thruster pods
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.12, 24), darkSteelMat);
    skirt.position.set(0, 0.08, 0);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.285, 0.25, 24), hullMat);
    torso.position.set(0, 0.25, 0);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.028, 12, 24), trimSteelMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.36, 0);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.235, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55),
      trimSteelMat,
    );
    dome.position.set(0, 0.36, 0);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 14), opticMat);
    eye.position.set(0, 0.42, 0.185);

    const fin = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.19, 0.23, 2, 0.015), hullMat);
    fin.position.set(0, 0.59, -0.04);

    const podGeo = new THREE.CylinderGeometry(0.065, 0.085, 0.24, 14);
    const podL = new THREE.Mesh(podGeo, darkSteelMat);
    podL.position.set(-0.295, 0.24, -0.02);
    const podR = new THREE.Mesh(podGeo, darkSteelMat);
    podR.position.set(0.295, 0.24, -0.02);

    body.add(skirt, torso, collar, dome, eye, fin, podL, podR);
  } else if (spec.chassis === 'wedge') {
    // DART-03: Angular wedge surveyor with articulated tripod struts & forward laser sensor prongs
    const legGeo = new THREE.CylinderGeometry(0.055, 0.085, 0.21, 12);
    const legFL = new THREE.Mesh(legGeo, darkSteelMat);
    legFL.position.set(-0.18, 0.1, 0.14);
    const legFR = new THREE.Mesh(legGeo, darkSteelMat);
    legFR.position.set(0.18, 0.1, 0.14);
    const legB = new THREE.Mesh(legGeo, darkSteelMat);
    legB.position.set(0, 0.1, -0.2);

    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.33, 0.37, 4), hullMat);
    hull.rotation.y = Math.PI / 4;
    hull.position.set(0, 0.34, 0);

    const spine = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.25, 0.39, 2, 0.02), trimSteelMat);
    spine.position.set(0, 0.46, -0.04);

    const prongGeo = new RoundedBoxGeometry(0.055, 0.055, 0.27, 2, 0.015);
    const prongL = new THREE.Mesh(prongGeo, trimSteelMat);
    prongL.position.set(-0.14, 0.24, 0.24);
    const prongR = new THREE.Mesh(prongGeo, trimSteelMat);
    prongR.position.set(0.14, 0.24, 0.24);

    const slit = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.075, 0.085, 2, 0.02), opticMat);
    slit.position.set(0, 0.32, 0.2);

    body.add(legFL, legFR, legB, hull, spine, prongL, prongR, slit);
  } else if (spec.chassis === 'loader') {
    // MULE-04: Heavy industrial cargo-loader with roll cage & hydraulic shoulders
    const base = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.15, 0.51, 3, 0.03), darkSteelMat);
    base.position.set(0, 0.075, 0);

    const core = new THREE.Mesh(new RoundedBoxGeometry(0.43, 0.31, 0.39, 3, 0.04), hullMat);
    core.position.set(0, 0.28, -0.02);

    const shoulderGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.33, 14);
    const armL = new THREE.Mesh(shoulderGeo, trimSteelMat);
    armL.position.set(-0.275, 0.3, 0.04);
    const armR = new THREE.Mesh(shoulderGeo, trimSteelMat);
    armR.position.set(0.275, 0.3, 0.04);

    const bumper = new THREE.Mesh(new RoundedBoxGeometry(0.53, 0.105, 0.105, 2, 0.025), trimSteelMat);
    bumper.position.set(0, 0.16, 0.245);

    const cageTop = new THREE.Mesh(new RoundedBoxGeometry(0.37, 0.055, 0.33, 2, 0.015), darkSteelMat);
    cageTop.position.set(0, 0.54, -0.02);

    const pillarGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.15, 8);
    const p1 = new THREE.Mesh(pillarGeo, trimSteelMat);
    p1.position.set(-0.15, 0.47, 0.11);
    const p2 = new THREE.Mesh(pillarGeo, trimSteelMat);
    p2.position.set(0.15, 0.47, 0.11);

    const visor = new THREE.Mesh(new RoundedBoxGeometry(0.29, 0.085, 0.065, 2, 0.02), opticMat);
    visor.position.set(0, 0.34, 0.175);

    body.add(base, core, armL, armR, bumper, cageTop, p1, p2, visor);
  } else {
    // LYRA-05: Tall gyro-unit with equatorial stabilizer halo & twin wings
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.265, 0.14, 20), darkSteelMat);
    pedestal.position.set(0, 0.07, 0);

    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.195, 0.45, 20), hullMat);
    column.position.set(0, 0.36, 0);

    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.038, 14, 32), trimSteelMat);
    halo.rotation.x = Math.PI / 2.3;
    halo.position.set(0, 0.36, 0);

    const wingGeo = new RoundedBoxGeometry(0.185, 0.25, 0.045, 2, 0.015);
    const wingL = new THREE.Mesh(wingGeo, darkSteelMat);
    wingL.position.set(-0.245, 0.42, -0.06);
    const wingR = new THREE.Mesh(wingGeo, darkSteelMat);
    wingR.position.set(0.245, 0.42, -0.06);

    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.105, 0), opticMat);
    crown.position.set(0, 0.66, 0);

    const visor = new THREE.Mesh(new RoundedBoxGeometry(0.21, 0.085, 0.085, 2, 0.02), opticMat);
    visor.position.set(0, 0.44, 0.155);

    body.add(pedestal, column, halo, wingL, wingR, crown, visor);
  }

  body.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  // Grounding identity collar ring at feet
  const beaconRing = new THREE.Mesh(
    new THREE.RingGeometry(0.32, 0.43, 32),
    new THREE.MeshBasicMaterial({
      color: spec.colorInt,
      transparent: true,
      opacity: isLocalPlayer ? 0.95 : 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  beaconRing.rotation.x = -Math.PI / 2;
  beaconRing.position.y = 0.025;
  root.add(beaconRing);

  // Subtle overhead pointer chevron strictly for the local human player
  const localIndicator = new THREE.Mesh(
    new THREE.ConeGeometry(0.105, 0.17, 4),
    new THREE.MeshBasicMaterial({
      color: spec.accentInt,
      transparent: true,
      opacity: isLocalPlayer ? 0.96 : 0,
    }),
  );
  localIndicator.rotation.x = Math.PI;
  localIndicator.position.y = 0.92;
  localIndicator.visible = isLocalPlayer;
  root.add(localIndicator);

  return {
    root,
    body,
    beaconRing,
    localIndicator,
    hitFlashMaterials,
  };
}
