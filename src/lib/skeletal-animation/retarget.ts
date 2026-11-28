import * as T from "three";
import { semanticMap, NEXT_JOINT, type Mapping } from "./rig";
import { MotionData, oppositeRole, reflectQuaternion } from "./motion-data";
import type { MotionSettings } from "./presets";
type Joint = {
  bone: T.Bone;
  role: string;
  world: T.Quaternion;
  canonical: T.Quaternion;
  position: T.Vector3;
  direction: T.Vector3 | null;
  local: T.Quaternion;
};
/** Rest-pose corrected world-space transfer. Parent rotations are removed once,
 * including unmapped intermediary bones, instead of accumulating joint deltas. */
export class HumanoidRetargeter {
  readonly joints: Joint[] = [];
  readonly byRole = new Map<string, Joint>();
  readonly length: number;
  readonly hipBind: T.Vector3;
  private inverse: T.Quaternion;
  constructor(
    private root: T.Object3D,
    bones: T.Bone[],
    mapping: Mapping,
    private frame: T.Quaternion,
  ) {
    this.inverse = frame.clone().invert();
    root.updateMatrixWorld(true);
    const roles: Record<string, string | undefined> = {
      ...semanticMap(bones.map((b) => b.name)),
      ...mapping,
    };
    // A deliberately unmapped core role must stay unmapped.
    for (const role of [
      "hips",
      "spine",
      "chest",
      "neck",
      "head",
      "leftUpperArm",
      "rightUpperArm",
      "leftLowerArm",
      "rightLowerArm",
      "leftHand",
      "rightHand",
      "leftUpperLeg",
      "rightUpperLeg",
      "leftLowerLeg",
      "rightLowerLeg",
      "leftFoot",
      "rightFoot",
    ])
      if (!mapping[role as keyof Mapping]) delete roles[role];
    // Detect the extra spine between the mapped lower spine and chest.
    const chest = bones.find((b) => b.name === roles.chest),
      spine = bones.find((b) => b.name === roles.spine);
    if (
      chest &&
      spine &&
      chest.parent !== spine &&
      (chest.parent as T.Bone)?.isBone
    )
      roles.upperSpine = chest.parent!.name;
    const names = new Map(Object.entries(roles).map(([r, n]) => [n, r]));
    const ordered: T.Bone[] = [];
    root.traverse((o) => {
      if ((o as T.Bone).isBone) ordered.push(o as T.Bone);
    });
    for (const bone of ordered) {
      const role = names.get(bone.name);
      if (!role || role === "root") continue;
      const world = bone.getWorldQuaternion(new T.Quaternion());
      let next = NEXT_JOINT[role];
      if (next === "upperSpine" && !roles.upperSpine) next = "chest";
      let child = bones.find((b) => b.name === roles[next]);
      if (!child)
        child = bone.children.find((c) => (c as T.Bone).isBone) as
          T.Bone | undefined;
      const direction = child
        ? child
            .getWorldPosition(new T.Vector3())
            .sub(bone.getWorldPosition(new T.Vector3()))
            .applyQuaternion(this.inverse)
            .normalize()
        : null;
      const joint = {
        bone,
        role,
        world,
        canonical: this.inverse.clone().multiply(world),
        position: bone.getWorldPosition(new T.Vector3()),
        direction,
        local: bone.quaternion.clone(),
      };
      this.joints.push(joint);
      this.byRole.set(role, joint);
    }
    this.hipBind = this.byRole.get("hips")?.position.clone() ?? new T.Vector3();
    const p = (r: string) => this.byRole.get(r)?.position;
    const a = p("leftUpperLeg"),
      b = p("leftLowerLeg"),
      c = p("leftFoot");
    this.length = a && b && c ? a.distanceTo(b) + b.distanceTo(c) : 1;
  }
  private calibration(
    joint: Joint,
    data: MotionData,
    sourceRole: string,
    mirror: boolean,
  ) {
    const source = data.rig.joints.find((j) => j.role === sourceRole);
    if (!source) return joint.canonical.clone();
    const direction = source.direction
      ? new T.Vector3().fromArray(source.direction)
      : null;
    if (direction && mirror) direction.x *= -1;
    // Align limb direction for T/A/down-arm bind poses. End effectors retain their
    // own bind-frame twist; the source's animated delta supplies the motion.
    if (
      joint.direction &&
      direction &&
      joint.direction.lengthSq() > 0.5 &&
      direction.lengthSq() > 0.5
    )
      return new T.Quaternion()
        .setFromUnitVectors(joint.direction, direction)
        .multiply(joint.canonical);
    return joint.canonical.clone();
  }
  apply(
    data: MotionData,
    phase: number,
    settings: MotionSettings,
    idle?: MotionData,
  ) {
    const desiredFeet = new Map<
      string,
      { position: T.Vector3; rotation: T.Quaternion }
    >();
    const mirror = settings.mirror,
      phaseSafe = T.MathUtils.clamp(phase, 0, 1);
    const crouch = settings.preset === "squat";
    const blend = crouch ? T.MathUtils.smoothstep(phaseSafe, 0, 0.8) : 1;
    const sourcePhase = crouch ? 0 : phaseSafe;
    const sampleVector = (index: number) => {
      const v = data.vector(index, sourcePhase);
      if (crouch && idle) v.lerpVectors(idle.vector(index, 0), v, blend);
      if (mirror) v.x *= -1;
      return v;
    };
    const travel = sampleVector(5);
    if (!settings.rootMotion) {
      travel.y = 0;
    } else travel.set(0, 0, 0);
    const effectorPosition = (targetRole: string, index: number) => {
      const sourceRole = mirror ? oppositeRole(targetRole) : targetRole;
      const sourceRest = data.rig.joints.find(
        (j) => j.role === sourceRole,
      )?.position;
      const rest = sourceRest
        ? new T.Vector3().fromArray(sourceRest)
        : new T.Vector3();
      if (mirror) rest.x *= -1;
      const targetRest = this.byRole.get(targetRole)?.position ?? this.hipBind;
      return sampleVector(index)
        .sub(rest)
        .sub(travel)
        .multiplyScalar(this.length * settings.strength)
        .applyQuaternion(this.frame)
        .add(targetRest);
    };
    const hip = this.byRole.get("hips");
    if (hip) {
      const displacement = sampleVector(0)
        .sub(travel)
        .multiplyScalar(this.length * settings.strength)
        .applyQuaternion(this.frame);
      const world = this.hipBind.clone().add(displacement);
      hip.bone.parent?.updateWorldMatrix(true, false);
      hip.bone.position.copy(
        hip.bone.parent ? hip.bone.parent.worldToLocal(world) : world,
      );
    }
    for (const joint of this.joints) {
      const role = mirror ? oppositeRole(joint.role) : joint.role;
      const index = data.indices.get(role);
      if (index === undefined) continue;
      const rest = new T.Quaternion().fromArray(data.rig.joints[index].rest);
      let rotation = data.rotation(role, sourcePhase);
      if (mirror) {
        reflectQuaternion(rest);
        reflectQuaternion(rotation);
      }
      if (crouch && idle) {
        let start = idle.rotation(role, 0);
        if (mirror) start = reflectQuaternion(start);
        rotation = start.slerp(rotation, blend);
      }
      const delta = rotation.multiply(rest.invert());
      const scaled = new T.Quaternion().slerp(delta, settings.strength);
      const desired = this.frame
        .clone()
        .multiply(scaled)
        .multiply(this.calibration(joint, data, role, mirror));
      const parent = joint.bone.parent;
      parent?.updateWorldMatrix(true, false);
      const parentQ =
        parent?.getWorldQuaternion(new T.Quaternion()) ?? new T.Quaternion();
      joint.bone.quaternion.copy(parentQ.invert().multiply(desired));
      joint.bone.updateWorldMatrix(false, false);
      if (joint.role.endsWith("Foot")) {
        const sourceLeft = role.startsWith("left");
        const index = sourceLeft ? 1 : 2;
        const position = effectorPosition(joint.role, index);
        desiredFeet.set(joint.role, { position, rotation: desired });
      }
    }
    this.root.updateMatrixWorld(true);
    if (settings.footIK) {
      for (const side of ["left", "right"]) {
        const end = desiredFeet.get(side + "Foot");
        const a = this.byRole.get(side + "UpperLeg"),
          b = this.byRole.get(side + "LowerLeg"),
          c = this.byRole.get(side + "Foot");
        if (!end || !a || !b || !c) continue;
        const kneeIndex =
          (mirror ? (side === "left" ? "right" : "left") : side) === "left"
            ? 3
            : 4;
        const pole = effectorPosition(side + "LowerLeg", kneeIndex);
        solveTwoBoneIK(a.bone, b.bone, c.bone, end.position, pole);
        const parentQ =
          c.bone.parent?.getWorldQuaternion(new T.Quaternion()) ??
          new T.Quaternion();
        c.bone.quaternion.copy(parentQ.invert().multiply(end.rotation));
        c.bone.updateWorldMatrix(false, true);
      }
    }
  }
}
/** Analytic two-bone solver with the authored knee as the pole. */
export function solveTwoBoneIK(
  upper: T.Bone,
  lower: T.Bone,
  end: T.Bone,
  target: T.Vector3,
  pole: T.Vector3,
) {
  upper.updateWorldMatrix(true, true);
  const start = upper.getWorldPosition(new T.Vector3()),
    mid = lower.getWorldPosition(new T.Vector3()),
    tip = end.getWorldPosition(new T.Vector3());
  const a = start.distanceTo(mid),
    b = mid.distanceTo(tip);
  if (a < 1e-6 || b < 1e-6) return;
  const direction = target.clone().sub(start);
  const distance = T.MathUtils.clamp(
    direction.length(),
    Math.abs(a - b) + 1e-5,
    a + b - 1e-5,
  );
  direction.normalize();
  const bend = pole
    .clone()
    .sub(start)
    .addScaledVector(direction, -pole.clone().sub(start).dot(direction));
  if (bend.lengthSq() < 1e-8)
    bend
      .copy(mid)
      .sub(start)
      .addScaledVector(direction, -mid.clone().sub(start).dot(direction));
  if (bend.lengthSq() < 1e-8)
    bend.set(0, 0, 1).addScaledVector(direction, -direction.z);
  bend.normalize();
  const x = (a * a - b * b + distance * distance) / (2 * distance),
    h = Math.sqrt(Math.max(0, a * a - x * x));
  const desiredMid = start
    .clone()
    .addScaledVector(direction, x)
    .addScaledVector(bend, h);
  const rotate = (bone: T.Bone, current: T.Vector3, desired: T.Vector3) => {
    const delta = new T.Quaternion().setFromUnitVectors(
      current.normalize(),
      desired.normalize(),
    );
    const world = bone
      .getWorldQuaternion(new T.Quaternion())
      .premultiply(delta);
    const parent =
      bone.parent?.getWorldQuaternion(new T.Quaternion()) ?? new T.Quaternion();
    bone.quaternion.copy(parent.invert().multiply(world));
    bone.updateWorldMatrix(false, true);
  };
  rotate(upper, mid.clone().sub(start), desiredMid.clone().sub(start));
  const newMid = lower.getWorldPosition(new T.Vector3()),
    newTip = end.getWorldPosition(new T.Vector3());
  rotate(lower, newTip.sub(newMid), target.clone().sub(newMid));
}
