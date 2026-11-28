import * as T from "three";
import { semanticMap, NEXT_JOINT, type Mapping } from "./rig";
import { MotionData, oppositeRole, reflectQuaternion } from "./motion-data";
import type { MotionSettings } from "./presets";
import { defaultCalibration, applyPoseOffsets } from "./calibration";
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
  readonly lengths: Record<string, number> = {};
  readonly bodyHeight: number;
  private inverse: T.Quaternion;
  constructor(
    private root: T.Object3D,
    bones: T.Bone[],
    mapping: Mapping,
    private frame: T.Quaternion,
    meshHeight?: number,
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
    const chain = (a: string, b: string, c: string) => {
      const x = p(a),
        y = p(b),
        z = p(c);
      return x && y && z ? x.distanceTo(y) + y.distanceTo(z) : this.length;
    };
    for (const side of ["left", "right"]) {
      this.lengths[side + "Leg"] = chain(
        side + "UpperLeg",
        side + "LowerLeg",
        side + "Foot",
      );
      this.lengths[side + "Arm"] = chain(
        side + "UpperArm",
        side + "LowerArm",
        side + "Hand",
      );
    }
    const l = p("leftUpperLeg"),
      r = p("rightUpperLeg");
    this.lengths.hipWidth = l && r ? l.distanceTo(r) : this.length * 0.25;
    this.bodyHeight =
      meshHeight ??
      Math.max(
        (p("head")?.y ?? this.length * 1.8) -
          Math.min(p("leftFoot")?.y ?? 0, p("rightFoot")?.y ?? 0),
        this.length,
      );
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
    // Align arms and legs for T-pose, A-pose and down-arm binds. Torso bones keep
    // the target's own up axis: a chest whose recorded child is a shoulder would
    // otherwise roll the whole upper body sideways. End effectors keep their twist.
    const limb = /^(left|right)(Upper|Lower)(Arm|Leg)$/.test(joint.role);
    if (
      limb &&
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
    const profile = settings.calibration ?? defaultCalibration(),
      g = profile.gains;
    const sourcePos = (role: string) => {
      const j = data.rig.joints.find((j) => j.role === role);
      return j ? new T.Vector3().fromArray(j.position) : null;
    };
    const sourceLength = (side: string, part: "Leg" | "Arm") => {
      const a = sourcePos(side + (part === "Leg" ? "UpperLeg" : "UpperArm")),
        b = sourcePos(side + (part === "Leg" ? "LowerLeg" : "LowerArm")),
        c = sourcePos(side + (part === "Leg" ? "Foot" : "Hand"));
      return a && b && c
        ? Math.max(a.distanceTo(b) + b.distanceTo(c), 1e-6)
        : 1;
    };
    const legScale = (side: string) =>
      (this.lengths[side + "Leg"] *
        g[(side + "Leg") as "leftLeg" | "rightLeg"]) /
      sourceLength(mirror ? (side === "left" ? "right" : "left") : side, "Leg");
    const average = (legScale("left") + legScale("right")) / 2;
    const sourceHipWidth =
      sourcePos("leftUpperLeg")?.distanceTo(
        sourcePos("rightUpperLeg") ?? new T.Vector3(),
      ) ?? 0.25;
    const width =
      (this.lengths.hipWidth / Math.max(sourceHipWidth, 1e-6)) * g.hipWidth;
    const rootScale = new T.Vector3(width, average * g.height, average);
    const translatedTravel = travel.clone().multiply(rootScale);
    const ground = new T.Vector3(0, profile.groundOffset * this.bodyHeight, 0);
    const effectorPosition = (targetRole: string, index: number) => {
      const sourceRole = mirror ? oppositeRole(targetRole) : targetRole;
      const rest = sourcePos(sourceRole) ?? new T.Vector3();
      if (mirror) rest.x *= -1;
      const side = targetRole.startsWith("left") ? "left" : "right",
        scale = legScale(side);
      const targetRest = this.byRole.get(targetRole)?.position ?? this.hipBind;
      return sampleVector(index)
        .sub(rest)
        .multiply(new T.Vector3(width, scale * g.height, scale))
        .sub(translatedTravel)
        .multiplyScalar(settings.strength)
        .applyQuaternion(this.frame)
        .add(targetRest)
        .add(ground);
    };
    const hip = this.byRole.get("hips");
    if (hip) {
      const displacement = sampleVector(0)
        .sub(travel)
        .multiply(rootScale)
        .multiplyScalar(settings.strength)
        .applyQuaternion(this.frame);
      const world = this.hipBind.clone().add(displacement).add(ground);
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
    if (profile.armIK && data.positions.length / data.descriptor.frames >= 36) {
      const shoulderL = this.byRole
          .get("leftUpperArm")
          ?.bone.getWorldPosition(new T.Vector3()),
        shoulderR = this.byRole
          .get("rightUpperArm")
          ?.bone.getWorldPosition(new T.Vector3());
      const center =
        shoulderL && shoulderR
          ? shoulderL.clone().add(shoulderR).multiplyScalar(0.5)
          : null;
      for (const side of ["left", "right"]) {
        const a = this.byRole.get(side + "UpperArm"),
          b = this.byRole.get(side + "LowerArm"),
          c = this.byRole.get(side + "Hand");
        if (!a || !b || !c) continue;
        const sourceSide = mirror ? (side === "left" ? "right" : "left") : side;
        const left = sourceSide === "left",
          sourceShoulder = sampleVector(left ? 10 : 11),
          hand = sampleVector(left ? 6 : 7),
          elbow = sampleVector(left ? 8 : 9);
        const scale =
          (this.lengths[side + "Arm"] *
            g[(side + "Arm") as "leftArm" | "rightArm"]) /
          sourceLength(sourceSide, "Arm");
        const anchor = a.bone.getWorldPosition(new T.Vector3());
        if (center)
          anchor.sub(center).multiplyScalar(g.shoulderWidth).add(center);
        const goal = hand
          .sub(sourceShoulder)
          .multiplyScalar(scale)
          .applyQuaternion(this.frame)
          .add(anchor);
        const pole = elbow
          .sub(sourceShoulder)
          .multiplyScalar(scale)
          .applyQuaternion(this.frame)
          .add(anchor);
        const handRotation = c.bone.getWorldQuaternion(new T.Quaternion());
        solveTwoBoneIK(a.bone, b.bone, c.bone, goal, pole);
        const parent =
          c.bone.parent?.getWorldQuaternion(new T.Quaternion()) ??
          new T.Quaternion();
        c.bone.quaternion.copy(parent.invert().multiply(handRotation));
        c.bone.updateWorldMatrix(false, true);
      }
    }
    applyPoseOffsets(
      this.joints.map((j) => j.bone),
      settings.mapping,
      profile,
    );
    this.root.updateMatrixWorld(true);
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
