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
export type PoseKey = {
  id: string;
  bone: string;
  time: number;
  rotation: [number, number, number];
};
export const PRESETS = [
  {
    id: "idle",
    name: "自然待机",
    en: "Breathe",
    category: "基础",
    duration: 4,
    icon: "idle",
    description: "轻微呼吸与重心摆动",
    required: ["spine", "head"],
  },
  {
    id: "walk",
    name: "轻松行走",
    en: "Walk",
    category: "移动",
    duration: 1.2,
    icon: "walk",
    description: "原地步行，双臂自然摆动",
    required: [
      "leftUpperLeg",
      "rightUpperLeg",
      "leftLowerLeg",
      "rightLowerLeg",
    ],
  },
  {
    id: "run",
    name: "活力奔跑",
    en: "Run",
    category: "移动",
    duration: 0.7,
    icon: "run",
    description: "更大的步幅与前倾姿态",
    required: [
      "leftUpperLeg",
      "rightUpperLeg",
      "leftLowerLeg",
      "rightLowerLeg",
    ],
  },
  {
    id: "wave",
    name: "挥手问好",
    en: "Wave",
    category: "表情",
    duration: 2.8,
    icon: "wave",
    description: "右手抬起，友好地挥动",
    required: ["rightUpperArm", "rightLowerArm"],
  },
  {
    id: "jump",
    name: "原地跳跃",
    en: "Jump",
    category: "基础",
    duration: 1.6,
    icon: "jump",
    description: "屈膝蓄力、腾空与落地",
    required: [
      "hips",
      "leftUpperLeg",
      "rightUpperLeg",
      "leftLowerLeg",
      "rightLowerLeg",
    ],
  },
  {
    id: "dance",
    name: "律动舞步",
    en: "Groove",
    category: "表情",
    duration: 2.4,
    icon: "dance",
    description: "跟随节拍摆动身体与双臂",
    required: ["spine", "leftUpperArm", "rightUpperArm"],
  },
  {
    id: "bow",
    name: "礼貌鞠躬",
    en: "Bow",
    category: "表情",
    duration: 3,
    icon: "bow",
    description: "缓缓俯身，再恢复站姿",
    required: ["spine", "head"],
  },
  {
    id: "look",
    name: "左右张望",
    en: "Look around",
    category: "表情",
    duration: 4,
    icon: "look",
    description: "头部转向，带动上半身",
    required: ["head"],
  },
  {
    id: "stretch",
    name: "舒展身体",
    en: "Stretch",
    category: "基础",
    duration: 4,
    icon: "stretch",
    description: "双臂展开，轻轻舒展躯干",
    required: ["leftUpperArm", "rightUpperArm", "spine"],
  },
  {
    id: "nod",
    name: "点头回应",
    en: "Nod",
    category: "表情",
    duration: 2,
    icon: "nod",
    description: "两次自然点头",
    required: ["head"],
  },
  {
    id: "squat",
    name: "下蹲起身",
    en: "Squat",
    category: "基础",
    duration: 2.8,
    icon: "squat",
    description: "缓慢屈膝，然后起身",
    required: [
      "hips",
      "leftUpperLeg",
      "rightUpperLeg",
      "leftLowerLeg",
      "rightLowerLeg",
    ],
  },
  {
    id: "rest",
    name: "绑定姿态",
    en: "Rest pose",
    category: "基础",
    duration: 2,
    icon: "rest",
    description: "保持模型原始骨骼姿态",
    required: [],
  },
] as const;
export type PresetId = (typeof PRESETS)[number]["id"];
export type MotionSettings = {
  preset: PresetId;
  duration: number;
  strength: number;
  speed: number;
  mirror: boolean;
  mapping: Mapping;
  keys: PoseKey[];
};

export function autoMap(names: string[]): Mapping {
  const result: Mapping = {};
  const patterns: Record<string, RegExp> = {
    hips: /^(hips?|pelvis|rootpelvis|bip\d*pelvis)$/,
    spine: /^(spine|spine0?1|bip\d*spine)$/,
    chest: /^(chest|upperchest|spine0?[23]|bip\d*spine[12])$/,
    neck: /^(neck\d*|bip\d*neck)$/,
    head: /^(head|bip\d*head)$/,
    UpperArm: /^(upperarm|arm|uparm)$/,
    LowerArm: /^(lowerarm|forearm|loarm)$/,
    Hand: /^hand$/,
    UpperLeg: /^(upperleg|upleg|thigh)$/,
    LowerLeg: /^(lowerleg|leg|calf|shin)$/,
    Foot: /^(foot|ankle)$/,
  };
  for (const [role] of ROLES) {
    const side = role.startsWith("left")
      ? "left"
      : role.startsWith("right")
        ? "right"
        : "";
    const part = side ? role.slice(side.length) : role;
    const found = names.find((name) => {
      let n = name
        .toLowerCase()
        .replace(/^.*:/, "")
        .replace(/mixamorig\d*|armature|bip\d*|def[._-]?|j[._-]?bip[._-]?/g, "")
        .replace(/[\s_.-]/g, "");
      if (side) {
        const s = side === "left" ? "l" : "r";
        if (n.startsWith(side)) n = n.slice(side.length);
        else if (n.endsWith(side)) n = n.slice(0, -side.length);
        else if (n.startsWith(s)) n = n.slice(1);
        else if (n.endsWith(s)) n = n.slice(0, -1);
        else return false;
      }
      return patterns[part]?.test(n);
    });
    if (found) result[role] = found;
  }
  return result;
}

/** Rotations in the character's rest-frame axes; angles are radians. */
export function motion(
  id: PresetId,
  role: Role,
  phase: number,
): [number, number, number] {
  const s = Math.sin(phase * Math.PI * 2),
    c = Math.cos(phase * Math.PI * 2);
  const pulse = (1 - c) / 2;
  const left = role.startsWith("left"),
    sign = left ? 1 : -1;
  const arm = role.endsWith("UpperArm"),
    forearm = role.endsWith("LowerArm");
  const leg = role.endsWith("UpperLeg"),
    knee = role.endsWith("LowerLeg");
  switch (id) {
    case "idle":
      return role === "spine"
        ? [s * 0.025, 0, s * 0.012]
        : role === "head"
          ? [-s * 0.02, s * 0.02, 0]
          : [0, 0, 0];
    case "walk":
    case "run": {
      const run = id === "run";
      if (leg) return [s * sign * (run ? 0.85 : 0.48), 0, 0];
      if (knee) return [Math.max(0, -s * sign) * (run ? 1.5 : 0.65), 0, 0];
      if (arm) return [-s * sign * (run ? 0.65 : 0.35), 0, 0];
      if (forearm) return [run ? -1 : -0.12, 0, 0];
      if (role === "spine") return [run ? 0.16 : 0.025, s * 0.05, 0];
      return [0, 0, 0];
    }
    case "wave": {
      const lift = Math.sin(Math.PI * phase) ** 0.6;
      if (role === "rightUpperArm") return [0, 0, -lift * 2.4];
      if (role === "rightLowerArm")
        return [
          -lift * 0.3,
          0,
          -lift * (0.5 + Math.sin(phase * Math.PI * 8) * 0.35),
        ];
      if (role === "rightHand")
        return [0, lift * Math.sin(phase * Math.PI * 8) * 0.4, 0];
      if (role === "head") return [0, 0, -lift * 0.08];
      return [0, 0, 0];
    }
    case "jump":
    case "squat": {
      const bend =
        id === "squat"
          ? pulse
          : Math.max(0, Math.cos(phase * Math.PI * 4)) *
            Math.sin(Math.PI * phase) ** 2;
      if (leg) return [-bend * 0.7, 0, 0];
      if (knee) return [bend * 1.4, 0, 0];
      if (role.endsWith("Foot")) return [-bend * 0.65, 0, 0];
      if (role === "spine") return [bend * 0.3, 0, 0];
      if (arm) return [id === "jump" ? -pulse * 0.8 : -bend * 0.7, 0, 0];
      return [0, 0, 0];
    }
    case "dance":
      if (role === "spine") return [s * 0.08, s * 0.18, s * 0.15];
      if (role === "head") return [pulse * 0.12, -s * 0.18, -s * 0.12];
      if (arm) return [c * sign * 0.45, 0, -sign * (0.45 + s * 0.25)];
      if (forearm) return [-0.5 + c * 0.25, 0, 0];
      if (leg) return [Math.max(0, s * sign) * -0.22, 0, 0];
      if (knee) return [Math.max(0, s * sign) * 0.3, 0, 0];
      return [0, 0, 0];
    case "bow":
      return role === "spine"
        ? [pulse * 0.65, 0, 0]
        : role === "head"
          ? [pulse * 0.15, 0, 0]
          : [0, 0, 0];
    case "look":
      return role === "head"
        ? [0, s * 0.65, 0]
        : role === "chest"
          ? [0, s * 0.12, 0]
          : [0, 0, 0];
    case "stretch":
      return arm
        ? [0, 0, -sign * pulse * 1.9]
        : role === "spine"
          ? [-pulse * 0.12, 0, 0]
          : [0, 0, 0];
    case "nod":
      return role === "head"
        ? [Math.sin(phase * Math.PI * 4) * 0.2, 0, 0]
        : [0, 0, 0];
    default:
      return [0, 0, 0];
  }
}
