import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

/** A local, fully skinned demo: no network or third-party model required. */
export function createDemo(): THREE.Group {
  const root = new THREE.Group();
  root.name = "MOTION_Unit";
  const bones: THREE.Bone[] = [];
  function bone(
    name: string,
    parent: THREE.Object3D,
    x: number,
    y: number,
    z = 0,
  ) {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.push(b);
    return b;
  }
  const hips = bone("Hips", root, 0, 1.02);
  const spine = bone("Spine", hips, 0, 0.17);
  const chest = bone("Chest", spine, 0, 0.24);
  const neck = bone("Neck", chest, 0, 0.23);
  bone("Head", neck, 0, 0.12);
  for (const side of ["Left", "Right"]) {
    const s = side === "Left" ? 1 : -1;
    const arm = bone(side + "UpperArm", chest, s * 0.29, 0.11);
    const fore = bone(side + "LowerArm", arm, 0, -0.29);
    bone(side + "Hand", fore, 0, -0.28);
    const leg = bone(side + "UpperLeg", hips, s * 0.135, -0.04);
    const calf = bone(side + "LowerLeg", leg, 0, -0.43);
    bone(side + "Foot", calf, 0, -0.43);
  }
  root.updateMatrixWorld(true);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.MeshStandardMaterial[] = [];
  const colors: number[] = [];
  const geometryMaterial: number[] = [];
  function part(
    name: string,
    size: [number, number, number],
    offset: [number, number, number],
    color: number,
    round = false,
  ) {
    const b = bones.find((b) => b.name === name)!;
    const center = b
      .getWorldPosition(new THREE.Vector3())
      .add(new THREE.Vector3(...offset));
    const g = round
      ? new THREE.SphereGeometry(1, 16, 12).toNonIndexed()
      : new RoundedBoxGeometry(1, 1, 1, 2, 0.09);
    g.scale(...size);
    g.translate(center.x, center.y, center.z);
    const n = g.getAttribute("position").count;
    const indices = new Uint16Array(n * 4),
      weights = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      indices[i * 4] = bones.indexOf(b);
      weights[i * 4] = 1;
    }
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(indices, 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
    geometries.push(g);
    let materialIndex = colors.indexOf(color);
    if (materialIndex < 0) {
      materialIndex = colors.length;
      colors.push(color);
      materials.push(
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.3,
          metalness: 0.35,
        }),
      );
    }
    geometryMaterial.push(materialIndex);
  }
  const pearl = 0xdce4e8,
    dark = 0x263b43,
    accent = 0xb8eb72;
  part("Hips", [0.32, 0.16, 0.22], [0, 0, 0], dark);
  part("Spine", [0.28, 0.2, 0.2], [0, 0.02, 0], dark);
  part("Chest", [0.46, 0.34, 0.26], [0, 0.045, 0], pearl);
  part("Chest", [0.21, 0.045, 0.015], [0, 0.08, 0.14], accent);
  part("Chest", [0.065, 0.06, 0.016], [0.14, -0.04, 0.14], dark);
  part("Neck", [0.075, 0.09, 0.075], [0, 0.02, 0], dark);
  part("Head", [0.18, 0.18, 0.15], [0, 0.08, 0], pearl, true);
  part("Head", [0.245, 0.085, 0.08], [0, 0.1, 0.12], dark);
  part("Head", [0.06, 0.018, 0.01], [0.064, 0.105, 0.166], accent);
  part("Head", [0.06, 0.018, 0.01], [-0.064, 0.105, 0.166], accent);
  for (const side of ["Left", "Right"]) {
    part(side + "UpperArm", [0.105, 0.105, 0.105], [0, 0, 0], dark, true);
    part(side + "UpperArm", [0.14, 0.205, 0.15], [0, -0.14, 0], pearl);
    part(side + "LowerArm", [0.07, 0.07, 0.07], [0, 0, 0], dark, true);
    part(side + "LowerArm", [0.12, 0.21, 0.14], [0, -0.14, 0], pearl);
    part(side + "Hand", [0.11, 0.12, 0.1], [0, -0.04, 0], dark);
    part(side + "UpperLeg", [0.19, 0.32, 0.21], [0, -0.21, 0], pearl);
    part(side + "LowerLeg", [0.085, 0.085, 0.085], [0, 0, 0], dark, true);
    part(side + "LowerLeg", [0.16, 0.32, 0.18], [0, -0.21, 0], pearl);
    part(side + "LowerLeg", [0.17, 0.045, 0.19], [0, -0.32, 0], accent);
    part(side + "Foot", [0.19, 0.12, 0.3], [0, -0.025, 0.055], dark);
  }
  const grouped = materials.map((_, i) =>
    mergeGeometries(geometries.filter((_, j) => geometryMaterial[j] === i)),
  );
  const mesh = new THREE.SkinnedMesh(mergeGeometries(grouped, true), materials);
  grouped.forEach((g) => g.dispose());
  mesh.name = "Unit_SkinnedMesh";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  mesh.bind(new THREE.Skeleton(bones));
  geometries.forEach((g) => g.dispose());
  return root;
}
