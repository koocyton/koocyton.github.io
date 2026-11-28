import * as T from "three";
import { autoMap, ROLES, type Mapping, type Role } from "./rig";
export const CALIBRATION_VERSION = 1;
export const GAIN_FIELDS = [
  ["height", "身高 / 纵向运动"],
  ["shoulderWidth", "肩宽 / 双手间距"],
  ["hipWidth", "髋宽 / 横向运动"],
  ["leftArm", "左臂运动范围"],
  ["rightArm", "右臂运动范围"],
  ["leftLeg", "左腿运动范围"],
  ["rightLeg", "右腿运动范围"],
] as const;
export type GainKey = (typeof GAIN_FIELDS)[number][0];
export type RigCalibration = {
  version: 1;
  name: string;
  confirmed: boolean;
  forward: "auto" | "+z" | "-z" | "+x" | "-x";
  yaw: number;
  gains: Record<GainKey, number>;
  groundOffset: number;
  armIK: boolean;
  offsets: Partial<Record<Role, [number, number, number]>>;
};
export type CalibrationIssue = {
  severity: "error" | "warning";
  message: string;
  roles: Role[];
};
export type RigAnalysis = {
  fingerprint: string;
  mapping: Mapping;
  suggestedMapping: Mapping;
  origins: Partial<Record<Role, "name" | "position" | "manual">>;
  metrics: Record<GainKey, number | null>;
  issues: CalibrationIssue[];
  inferredForward: boolean;
};
export type CalibrationDocument = {
  version: 1;
  kind: "motion-lab-calibration";
  fingerprint: string;
  mapping: Mapping;
  calibration: RigCalibration;
};
export function defaultCalibration(name = "角色校准"): RigCalibration {
  return {
    version: 1,
    name,
    confirmed: false,
    forward: "auto",
    yaw: 0,
    gains: {
      height: 1,
      shoulderWidth: 1,
      hipWidth: 1,
      leftArm: 1,
      rightArm: 1,
      leftLeg: 1,
      rightLeg: 1,
    },
    groundOffset: 0,
    armIK: true,
    offsets: {},
  };
}
export function characterFrame(
  bones: T.Bone[],
  mapping: Mapping,
  profile = defaultCalibration(),
) {
  const find = (role: Role) => bones.find((b) => b.name === mapping[role]);
  let frame = new T.Quaternion();
  if (profile.forward !== "auto") {
    const angle = {
      "+z": 0,
      "-z": Math.PI,
      "+x": Math.PI / 2,
      "-x": -Math.PI / 2,
    }[profile.forward];
    frame.setFromAxisAngle(new T.Vector3(0, 1, 0), angle);
  } else {
    const left = find("leftUpperLeg") ?? find("leftUpperArm"),
      right = find("rightUpperLeg") ?? find("rightUpperArm");
    if (left && right) {
      const lateral = left
        .getWorldPosition(new T.Vector3())
        .sub(right.getWorldPosition(new T.Vector3()));
      lateral.y = 0;
      if (lateral.lengthSq() > 1e-12) {
        lateral.normalize();
        const up = new T.Vector3(0, 1, 0),
          forward = new T.Vector3().crossVectors(lateral, up);
        frame.setFromRotationMatrix(
          new T.Matrix4().makeBasis(lateral, up, forward),
        );
      }
    }
  }
  return frame.multiply(
    new T.Quaternion().setFromAxisAngle(
      new T.Vector3(0, 1, 0),
      T.MathUtils.degToRad(profile.yaw),
    ),
  );
}
const point = (b: T.Object3D) => b.getWorldPosition(new T.Vector3());
function children(b: T.Object3D): T.Bone[] {
  const result: T.Bone[] = [];
  for (const child of b.children) {
    if ((child as T.Bone).isBone) result.push(child as T.Bone);
    else result.push(...children(child));
  }
  return result;
}
function descendants(b: T.Bone): T.Bone[] {
  const result: T.Bone[] = [];
  b.traverse((o) => {
    if (o !== b && (o as T.Bone).isBone) result.push(o as T.Bone);
  });
  return result;
}
function pathToTip(start: T.Bone): T.Bone[] {
  let best = [start],
    distance = 0;
  for (const child of children(start)) {
    const tail = pathToTip(child);
    let d = point(start).distanceTo(point(child));
    for (let i = 1; i < tail.length; i++)
      d += point(tail[i - 1]).distanceTo(point(tail[i]));
    if (d > distance) {
      distance = d;
      best = [start, ...tail];
    }
  }
  return best;
}
function prunePath(path: T.Bone[], eps: number) {
  return path.filter(
    (b, i) => !i || point(b).distanceTo(point(path[i - 1])) > eps,
  );
}
/** Geometry is a conservative fallback. Its results remain explicitly unconfirmed. */
export function suggestMapping(
  bones: T.Bone[],
  profile = defaultCalibration(),
): { mapping: Mapping; named: Mapping } {
  const named = autoMap(bones.map((b) => b.name)),
    mapping = { ...named };
  if (!bones.length) return { mapping, named };
  const points = bones.map(point),
    bounds = new T.Box3().setFromPoints(points),
    height = Math.max(bounds.max.y - bounds.min.y, 1e-6),
    middle = bounds.getCenter(new T.Vector3());
  let hips = bones.find((b) => b.name === mapping.hips);
  if (!hips) {
    const candidates = bones
      .map((b) => {
        const p = point(b),
          ys = children(b).map((c) =>
            Math.min(point(c).y, ...descendants(c).map((d) => point(d).y)),
          );
        const down = ys.filter((y) => y < p.y - height * 0.22).length;
        const upper = descendants(b).some(
          (d) => point(d).y > p.y + height * 0.2,
        );
        const h = (p.y - bounds.min.y) / height;
        return {
          b,
          score:
            down >= 2 && upper && h > 0.35 && h < 0.72
              ? Math.abs(h - 0.55) +
                Math.hypot(p.x - middle.x, p.z - middle.z) / height
              : Infinity,
        };
      })
      .sort((a, b) => a.score - b.score);
    if (Number.isFinite(candidates[0]?.score)) {
      hips = candidates[0].b;
      mapping.hips = hips.name;
    }
  }
  if (!hips) return { mapping, named };
  const frame = characterFrame(bones, mapping, profile).invert(),
    hp = point(hips),
    local = (b: T.Bone) => point(b).sub(hp).applyQuaternion(frame);
  const assign = (role: Role, b: T.Bone | undefined) => {
    if (!mapping[role] && b && !Object.values(mapping).includes(b.name))
      mapping[role] = b.name;
  };
  const branches = children(hips);
  const legs = branches.filter(
    (b) =>
      Math.min(point(b).y, ...descendants(b).map((d) => point(d).y)) <
      hp.y - height * 0.25,
  );
  for (const branch of legs) {
    const chain = prunePath(pathToTip(branch), height * 0.005);
    const segments = chain
      .slice(0, -1)
      .map((b, i) => ({ i, length: point(b).distanceTo(point(chain[i + 1])) }))
      .sort((a, b) => b.length - a.length)
      .slice(0, 2)
      .sort((a, b) => a.i - b.i);
    if (segments.length < 2) continue;
    const side = local(chain[0]).x >= 0 ? "left" : "right";
    assign((side + "UpperLeg") as Role, chain[segments[0].i]);
    assign((side + "LowerLeg") as Role, chain[segments[1].i]);
    assign((side + "Foot") as Role, chain[segments[1].i + 1]);
  }
  const torso = branches
    .filter((b) => !legs.includes(b))
    .sort(
      (a, b) =>
        Math.max(...descendants(b).map((d) => point(d).y), point(b).y) -
        Math.max(...descendants(a).map((d) => point(d).y), point(a).y),
    )[0];
  if (torso) {
    const central: T.Bone[] = [];
    let b: T.Bone | undefined = torso;
    for (let i = 0; b && i < 12; i++) {
      central.push(b);
      const cs: T.Bone[] = children(b).filter(
        (c) =>
          point(c).y > point(b!).y - height * 0.005 &&
          Math.abs(local(c).x) < height * 0.13,
      );
      b = cs.sort(
        (a, b) =>
          Math.max(point(b).y, ...descendants(b).map((d) => point(d).y)) -
          Math.max(point(a).y, ...descendants(a).map((d) => point(d).y)),
      )[0];
    }
    assign("spine", central[0]);
    const branchTorso = central.find(
      (c) =>
        children(c).filter(
          (arm) =>
            Math.max(
              Math.abs(local(arm).x),
              ...descendants(arm).map((d) => Math.abs(local(d).x)),
            ) >
            height * 0.16,
        ).length >= 2,
    );
    assign("chest", branchTorso ?? central[Math.min(1, central.length - 1)]);
    const top = central[central.length - 1];
    const below = central[central.length - 2];
    const neckLength = below
      ? point(below).distanceTo(
          point(central[Math.max(0, central.length - 3)]),
        )
      : height;
    // Only skip a leaf when it is a short end marker, not the head joint itself.
    const head =
      top &&
      below &&
      point(top).distanceTo(point(below)) <
        Math.min(height * 0.06, neckLength * 0.45)
        ? below
        : top;
    assign("head", head);
    const hi = central.indexOf(head);
    if (hi > 1) assign("neck", central[hi - 1]);
    const chest = bones.find((b) => b.name === mapping.chest);
    if (chest) {
      for (const branch of children(chest)) {
        if (central.includes(branch)) continue;
        const path = prunePath(pathToTip(branch), height * 0.005);
        const handFork = path.findIndex(
          (b, i) => i > 0 && children(b).length >= 3,
        );
        const handIndex = handFork > 0 ? handFork : path.length - 1;
        const arm = path.slice(0, handIndex + 1);
        const segments = arm
          .slice(0, -1)
          .map((b, i) => ({
            i,
            length: point(b).distanceTo(point(arm[i + 1])),
          }))
          .sort((a, b) => b.length - a.length)
          .slice(0, 2)
          .sort((a, b) => a.i - b.i);
        if (
          segments.length < 2 ||
          segments.some((s) => s.length < height * 0.05)
        )
          continue;
        const side = local(arm[handIndex]).x >= 0 ? "left" : "right";
        assign((side + "UpperArm") as Role, arm[segments[0].i]);
        assign((side + "LowerArm") as Role, arm[segments[1].i]);
        assign((side + "Hand") as Role, arm[handIndex]);
      }
    }
  }
  return { mapping, named };
}
export function analyzeRig(
  root: T.Object3D,
  bones: T.Bone[],
  mapping?: Mapping,
  profile = defaultCalibration(),
  unitScale = 1,
  meshHeight?: number,
): RigAnalysis {
  root.updateMatrixWorld(true);
  const suggestion = suggestMapping(bones, profile);
  const actual = mapping ?? suggestion.mapping;
  const find = (r: Role) => bones.find((b) => b.name === actual[r]);
  const pos = (r: Role) => {
    const b = find(r);
    return b ? point(b) : null;
  };
  const distance = (a: Role, b: Role) => {
    const p = pos(a),
      q = pos(b);
    return p && q ? p.distanceTo(q) : null;
  };
  const chain = (a: Role, b: Role, c: Role) => {
    const x = distance(a, b),
      y = distance(b, c);
    return x !== null && y !== null ? x + y : null;
  };
  const points = bones.map(point),
    box = new T.Box3().setFromPoints(points);
  const worldHeight = meshHeight ?? (points.length ? box.max.y - box.min.y : 0);
  const unit = (v: number | null) => (v === null ? null : v / unitScale);
  const metrics: RigAnalysis["metrics"] = {
    height: unit(worldHeight),
    shoulderWidth: unit(distance("leftUpperArm", "rightUpperArm")),
    hipWidth: unit(distance("leftUpperLeg", "rightUpperLeg")),
    leftArm: unit(chain("leftUpperArm", "leftLowerArm", "leftHand")),
    rightArm: unit(chain("rightUpperArm", "rightLowerArm", "rightHand")),
    leftLeg: unit(chain("leftUpperLeg", "leftLowerLeg", "leftFoot")),
    rightLeg: unit(chain("rightUpperLeg", "rightLowerLeg", "rightFoot")),
  };
  const issues: CalibrationIssue[] = [],
    origins: RigAnalysis["origins"] = {};
  const used = new Map<string, Role>();
  for (const [role, label] of ROLES) {
    const name = actual[role];
    if (!name) {
      if (!["neck", "chest"].includes(role))
        issues.push({
          severity: "warning",
          message: `${label}尚未设置，对应部位不能完整适配。`,
          roles: [role],
        });
      continue;
    }
    if (!find(role)) {
      issues.push({
        severity: "error",
        message: `${label}指定的骨骼不存在。`,
        roles: [role],
      });
      continue;
    }
    if (used.has(name))
      issues.push({
        severity: "error",
        message: `${label}与其他部位重复使用同一骨骼。`,
        roles: [role, used.get(name)!],
      });
    used.set(name, role);
    origins[role] =
      suggestion.named[role] === name
        ? "name"
        : suggestion.mapping[role] === name
          ? "position"
          : "manual";
  }
  const chains: Role[][] = [
    ["hips", "spine", "chest", "neck", "head"],
    ["leftUpperArm", "leftLowerArm", "leftHand"],
    ["rightUpperArm", "rightLowerArm", "rightHand"],
    ["hips", "leftUpperLeg", "leftLowerLeg", "leftFoot"],
    ["hips", "rightUpperLeg", "rightLowerLeg", "rightFoot"],
  ];
  for (const list of chains) {
    const selected = list.filter((r) => find(r));
    for (let i = 1; i < selected.length; i++) {
      const a = find(selected[i - 1])!,
        b = find(selected[i])!;
      let p = b.parent,
        valid = false;
      while (p && p !== root.parent) {
        if (p === a) {
          valid = true;
          break;
        }
        p = p.parent;
      }
      if (!valid)
        issues.push({
          severity: "error",
          message: `${ROLES.find((r) => r[0] === selected[i])![1]}不在对应骨骼链下，请检查映射。`,
          roles: [selected[i - 1], selected[i]],
        });
    }
  }
  for (const side of ["left", "right"]) {
    const hip = pos((side + "UpperLeg") as Role),
      foot = pos((side + "Foot") as Role);
    if (hip && foot && foot.y > hip.y)
      issues.push({
        severity: "warning",
        message: `${side === "left" ? "左" : "右"}腿的脚位于髋部上方，请检查骨骼或模型朝上方向。`,
        roles: [(side + "Foot") as Role],
      });
  }
  for (const [a, b, label] of [
    ["leftArm", "rightArm", "双臂"],
    ["leftLeg", "rightLeg", "双腿"],
  ] as const) {
    const x = metrics[a],
      y = metrics[b];
    if (x && y && Math.max(x, y) / Math.min(x, y) > 1.25)
      issues.push({
        severity: "warning",
        message: `${label}长度相差较大，已分别测量；建议复查映射。`,
        roles: [],
      });
  }
  const inferredForward = Boolean(
    (find("leftUpperLeg") && find("rightUpperLeg")) ||
    (find("leftUpperArm") && find("rightUpperArm")),
  );
  if (!inferredForward && profile.forward === "auto")
    issues.push({
      severity: "warning",
      message: "无法可靠推断正面方向，请手动设置角色朝向。",
      roles: [],
    });
  const h = Math.max(worldHeight, 1e-9);
  let hash = 2166136261;
  const signature = bones
    .map((b) => {
      let p = b.parent;
      while (p && !(p as T.Bone).isBone) p = p.parent;
      const v = point(b)
        .sub(points.length ? box.min : new T.Vector3())
        .divideScalar(h);
      return `${b.name}:${p?.name ?? ""}:${v
        .toArray()
        .map((n) => n.toFixed(5))
        .join(",")}`;
    })
    .sort()
    .join("|");
  for (let i = 0; i < signature.length; i++) {
    hash ^= signature.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const fingerprint = `rig-${bones.length}-${(hash >>> 0).toString(36)}`;
  return {
    fingerprint,
    mapping: actual,
    suggestedMapping: suggestion.mapping,
    origins,
    metrics,
    issues,
    inferredForward,
  };
}
export function sanitizeCalibration(value: unknown): RigCalibration {
  const p = value as Partial<RigCalibration> | null;
  if (!p || p.version !== 1) throw Error("不支持的校准配置版本。");
  const result = defaultCalibration(
    typeof p.name === "string" ? p.name.slice(0, 80) : "角色校准",
  );
  const number = (v: unknown, min: number, max: number, otherwise: number) =>
    typeof v === "number" && Number.isFinite(v)
      ? T.MathUtils.clamp(v, min, max)
      : otherwise;
  result.forward = ["auto", "+z", "-z", "+x", "-x"].includes(p.forward ?? "")
    ? p.forward!
    : "auto";
  result.yaw = number(p.yaw, -180, 180, 0);
  result.groundOffset = number(p.groundOffset, -0.25, 0.25, 0);
  result.armIK = p.armIK !== false;
  result.confirmed = p.confirmed === true;
  for (const [key] of GAIN_FIELDS)
    result.gains[key] = number(p.gains?.[key], 0.5, 1.5, 1);
  for (const [role] of ROLES) {
    const v = p.offsets?.[role];
    if (
      Array.isArray(v) &&
      v.length === 3 &&
      v.every((n) => typeof n === "number" && Number.isFinite(n))
    )
      result.offsets[role] = v.map((n) => T.MathUtils.clamp(n, -90, 90)) as [
        number,
        number,
        number,
      ];
  }
  return result;
}
export function readCalibrationDocument(
  value: unknown,
  boneNames: string[],
): CalibrationDocument {
  const data = value as Partial<CalibrationDocument> | null;
  if (
    !data ||
    data.kind !== "motion-lab-calibration" ||
    data.version !== 1 ||
    typeof data.fingerprint !== "string" ||
    !data.mapping ||
    typeof data.mapping !== "object"
  )
    throw Error("请选择 MOTION / LAB 导出的校准 JSON。");
  const mapping: Mapping = {};
  for (const [role] of ROLES) {
    const name = data.mapping[role];
    if (typeof name === "string" && boneNames.includes(name))
      mapping[role] = name;
  }
  return {
    version: 1,
    kind: "motion-lab-calibration",
    fingerprint: data.fingerprint,
    mapping,
    calibration: sanitizeCalibration(data.calibration),
  };
}
export function applyPoseOffsets(
  bones: T.Bone[],
  mapping: Mapping,
  profile?: RigCalibration,
) {
  if (!profile) return;
  for (const [role] of ROLES) {
    const values = profile.offsets[role];
    if (!values) continue;
    const b = bones.find((b) => b.name === mapping[role]);
    if (b)
      b.quaternion.multiply(
        new T.Quaternion().setFromEuler(
          new T.Euler(
            ...(values.map(T.MathUtils.degToRad) as [number, number, number]),
          ),
        ),
      );
  }
}
