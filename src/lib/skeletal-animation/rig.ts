/** Semantic bone names shared by import, retargeting and the asset compiler. */
export const ROLES = [
  ["hips", "骨盆"],
  ["spine", "脊柱"],
  ["chest", "胸部"],
  ["neck", "颈部"],
  ["head", "头部"],
  ["leftUpperArm", "左上臂"],
  ["leftLowerArm", "左前臂"],
  ["leftHand", "左手"],
  ["rightUpperArm", "右上臂"],
  ["rightLowerArm", "右前臂"],
  ["rightHand", "右手"],
  ["leftUpperLeg", "左大腿"],
  ["leftLowerLeg", "左小腿"],
  ["leftFoot", "左脚"],
  ["rightUpperLeg", "右大腿"],
  ["rightLowerLeg", "右小腿"],
  ["rightFoot", "右脚"],
] as const;
export type Role = (typeof ROLES)[number][0];
export type Mapping = Partial<Record<Role, string>>;
export function normalizeBone(name: string) {
  return name
    .toLowerCase()
    .replace(/^.*:/, "")
    .replace(/mixamorig\d*|armature|bip\d*|def[._-]?|j[._-]?bip[._-]?/g, "")
    .replace(/[\s_.-]/g, "");
}
export function semanticRole(name: string): string | undefined {
  let n = normalizeBone(name);
  const mid: Record<string, string> = {
    hips: "hips",
    hip: "hips",
    pelvis: "hips",
    spine: "spine",
    spine01: "spine",
    spine1: "upperSpine",
    spine02: "upperSpine",
    spine2: "chest",
    spine03: "chest",
    spine3: "chest",
    chest: "chest",
    upperchest: "chest",
    neck: "neck",
    neck01: "neck",
    neck1: "neck",
    head: "head",
    root: "root",
  };
  if (mid[n]) return mid[n];
  if (n.startsWith("c") && mid[n.slice(1)]) return mid[n.slice(1)];
  const side =
    n.startsWith("left") || n.endsWith("left")
      ? "left"
      : n.startsWith("right") || n.endsWith("right")
        ? "right"
        : n.endsWith("l")
          ? "left"
          : n.endsWith("r")
            ? "right"
            : n.startsWith("l")
              ? "left"
              : n.startsWith("r")
                ? "right"
                : "";
  if (!side) return;
  if (n.startsWith(side)) n = n.slice(side.length);
  else if (n.endsWith(side)) n = n.slice(0, -side.length);
  else if (n.endsWith(side[0])) n = n.slice(0, -1);
  else n = n.slice(1);
  const parts: Record<string, string> = {
    shoulder: "Shoulder",
    clavicle: "Shoulder",
    upperarm: "UpperArm",
    arm: "UpperArm",
    uparm: "UpperArm",
    lowerarm: "LowerArm",
    forearm: "LowerArm",
    loarm: "LowerArm",
    hand: "Hand",
    upperleg: "UpperLeg",
    upleg: "UpperLeg",
    thigh: "UpperLeg",
    lowerleg: "LowerLeg",
    leg: "LowerLeg",
    calf: "LowerLeg",
    shin: "LowerLeg",
    foot: "Foot",
    ankle: "Foot",
    toes: "Toes",
    toe: "Toes",
    toebase: "Toes",
    ball: "Toes",
  };
  if (parts[n]) return side + parts[n];
  const finger = n
    .replace(/^hand/, "")
    .match(/^(thumb|index|middle|ring|pinky|little)0?([123])$/);
  if (finger) return side + finger[1].replace("little", "pinky") + finger[2];
}
export function autoMap(names: string[]): Mapping {
  const result: Mapping = {};
  for (const [role] of ROLES) {
    const candidates = names.filter((n) => semanticRole(n) === role);
    // Prefer the uppermost named chest rather than a lower spine segment.
    if (role === "chest")
      candidates.sort((a, b) => {
        const rank = (n: string) =>
          ["chest", "upperchest", "spine03", "spine3", "spine2"].indexOf(
            normalizeBone(n),
          );
        return rank(a) - rank(b);
      });
    if (candidates[0]) result[role] = candidates[0];
  }
  return result;
}
export function semanticMap(names: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const name of names) {
    const role = semanticRole(name);
    if (role) result[role] = name;
  }
  return { ...result, ...autoMap(names) };
}
export const NEXT_JOINT: Record<string, string> = {
  hips: "spine",
  spine: "upperSpine",
  upperSpine: "chest",
  chest: "neck",
  neck: "head",
  leftShoulder: "leftUpperArm",
  rightShoulder: "rightUpperArm",
  leftUpperArm: "leftLowerArm",
  rightUpperArm: "rightLowerArm",
  leftLowerArm: "leftHand",
  rightLowerArm: "rightHand",
  leftHand: "leftmiddle1",
  rightHand: "rightmiddle1",
  leftUpperLeg: "leftLowerLeg",
  rightUpperLeg: "rightLowerLeg",
  leftLowerLeg: "leftFoot",
  rightLowerLeg: "rightFoot",
  leftFoot: "leftToes",
  rightFoot: "rightToes",
};
