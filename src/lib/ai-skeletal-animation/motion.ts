import * as T from "three";
import { PRESETS, ROLES, type MotionSettings } from "../skeletal-animation/presets";
import type { GameClip, MotionEngine } from "../skeletal-animation/engine";

export type AnimationData = {
  name: string;
  duration: number;
  loop: boolean;
  times: number[];
  tracks: { bone: string; rotations: number[] }[];
  rootPositions: number[];
  normalization?: string[];
};
// Significant digits preserve tiny imported units; fixed decimal places can
// collapse a small character's offsets and motion into zeros.
const round = (n: number) => Number(n.toPrecision(7));
/** Shared by reference samples and the animation the model must return. */
export const OUTPUT_FRAME_COUNT = 17;
/** One upload stays readable. Zero is allowed; the model chooses the count up to this ceiling. */
export const MAX_REFERENCE_COUNT = 12;
const PART_NAMES = Object.fromEntries(ROLES) as Record<string, string>;
export function bodyRegion(role: string | null) {
  if (role === "hips" || role === "spine" || role === "chest") return "躯干";
  if (role === "neck" || role === "head") return "头颈";
  if (role === "leftUpperArm" || role === "leftLowerArm" || role === "leftHand") return "左臂";
  if (role === "rightUpperArm" || role === "rightLowerArm" || role === "rightHand") return "右臂";
  if (role === "leftUpperLeg" || role === "leftLowerLeg" || role === "leftFoot") return "左腿";
  if (role === "rightUpperLeg" || role === "rightLowerLeg" || role === "rightFoot") return "右腿";
  return "其他";
}
/** Degrees of the animated local rotation relative to the imported rest pose. */
function gestureFromRest(rest: number[], rotations: number[]) {
  const restRotation = new T.Quaternion().fromArray(rest);
  const rotation = new T.Quaternion();
  const euler = new T.Euler();
  const fromRestDegrees: number[] = [];
  let maxDegreesFromRest = 0;
  for (let i = 0; i < rotations.length; i += 4) {
    rotation.fromArray(rotations, i).normalize();
    const delta = restRotation.clone().invert().multiply(rotation);
    maxDegreesFromRest = Math.max(maxDegreesFromRest, 2 * Math.acos(Math.min(1, Math.abs(delta.w))) * 180 / Math.PI);
    euler.setFromQuaternion(delta, "XYZ");
    fromRestDegrees.push(round(euler.x * 180 / Math.PI), round(euler.y * 180 / Math.PI), round(euler.z * 180 / Math.PI));
  }
  return { fromRestDegrees, maxDegreesFromRest: round(maxDegreesFromRest) };
}
export const MOTION_DATA_CONTRACT = {
  format: "motion-lab-ai-animation", version: 1,
  coordinates: {
    handedness: "right-handed", upAxis: "+Y",
    distanceUnit: "模型原始数值单位，不推断为米或厘米。模型根节点的变换已计入 Model 坐标；编辑器预览用的 wrapper 缩放、居中、相机均不计入。",
    localSpace: "position/positions/rootPositions 均为相对实际父节点的绝对局部坐标，不是逐帧增量。父节点可能不是骨骼，需结合 restNodes 的层级、旋转和缩放理解。",
    rotation: "rotation/rotations 使用绝对局部单位四元数 [x,y,z,w]，不是欧拉角、角度数值或相对于基准姿态的增量；q 与 -q 表示同一旋转。",
    restPose: "targetRig 中的姿态来自导入时记录的默认姿态，不保证为 T/A pose，不受当前播放帧影响。",
  },
  skeleton: {
    restNodes: "骨骼及必要祖先节点的 id、parentId、position、rotation、scale。使用父矩阵 × T(position) × R(rotation) × S(scale) 还原模型空间变换。",
    bones: "name 是返回轨道必须使用的精确名称，role 是人形语义；parent 为最近父骨骼，parentNodeId 为实际父节点，position/rotation/scale 为默认局部变换。",
    lengths: "restPositionModel、lengthToParentModel、childSegmentsModel 的 length/direction 使用模型空间。boneLengthModel 仅在恰有一条直接子骨骼连线时给出；分叉或末端为 null，不凭空猜测长度。",
  },
  referenceAnimations: {
    duration: "秒；times 是共用的秒制时间轴，0 到 duration，frameCount = times.length。参考和返回都固定 17 帧。",
    sampling: "由当前角色重定向后的真实预置动画按 bakedFPS 烘焙，再采样为恰好 17 帧：times[i] = duration * i / 16，末帧等于 duration。因此每条 rotations 恰好 68 个数，positions 与 rootPositions 恰好 51 个数。sampledFPS 是该参考的采样率，不是返回动画要抄的数组长度以外的另一套帧数。",
    tracks: "每项包含 bone、role、part、region、parent、restRotation、rotations、fromRestDegrees 和 positions。role/part/region 标明这条轨道是哪个部位，例如 role=leftUpperLeg、part=左大腿、region=左腿；只把同一 role 的动作用到同一部位。rotations[4*i..4*i+3] 与 positions[3*i..3*i+2] 都对应 times[i]。fromRestDegrees[3*i..3*i+2] 是该部位相对默认姿态的 XYZ 欧拉角（度），用来阅读这个部位怎么动；精确姿态仍是 rotations。positions 是父节点局部坐标，除根骨骼外通常接近默认位置，不是该部位的动作幅度。partMotion 列出每个部位相对默认姿态的最大摆动角度。旋转插值用四元数 SLERP，位置插值用线性插值。",
    rootMotion: "rootPositions 是 rootBone 的绝对局部坐标；rootMotion.displacements 是各帧减去首帧坐标，netDisplacement 是末帧减首帧，pathLength 是采样路径累计长度，三者都在根骨骼父节点局部空间。enabled 表示保留源轨迹，不保证每个动作存在水平位移。",
  },
  output: {
    fields: "只返回 {name,duration,loop,times,tracks:[{bone,role,rotations}],rootPositions}。每条轨道的 role 与 bone 必须是 outputRequirements.bodyParts 里的同一部位，不能把一个部位的旋转写到另一个部位。times 必须恰好 17 个数，每条 rotations 必须恰好 68 个数，rootPositions 必须为 0 或 51 个数。参考数据已经是这个长度；返回时按新 duration 重写时间值，不能少最后一帧变成 16 帧或 64 个数。",
    constraints: "保持骨长、默认缩放和父子关节连接。运动中不能拉伸骨段，不能让关节错位或断开链接。仅 rootBone 可以平移；其他骨骼保留默认局部位置，不输出缩放轨道。无需根移动时 rootPositions=[]；需要移动时返回绝对局部坐标，不要把 displacements 直接当作 rootPositions。新动画以参考动画中的连接关系为基准，并按现实中的支撑、接触和屈伸推导。",
    application: "客户端校验后创建新的 Three.js AnimationClip，加入当前角色动画列表；导出 GLB 时保留原动画并追加新动画。",
  },
} as const;
export function rigContext(engine: MotionEngine) {
  const root = engine.bones.find((bone) => bone.name === engine.settings?.mapping.hips);
  const included = new Set<T.Object3D>();
  for (const bone of engine.bones) {
    let node: T.Object3D | null = bone;
    while (node && node !== engine.wrapper) {
      included.add(node);
      if (node === engine.model) break;
      node = node.parent;
    }
  }
  const nodes: T.Object3D[] = [];
  engine.model?.traverse((node) => { if (included.has(node)) nodes.push(node); });
  const indices = new Map(nodes.map((node, index) => [node, index]));
  const transforms = new Map(nodes.map((node) => [node, engine.restTransform(node)]));
  const matrices = new Map<T.Object3D, T.Matrix4>();
  const matrix = (node: T.Object3D): T.Matrix4 => {
    const cached = matrices.get(node);
    if (cached) return cached;
    const transform = transforms.get(node)!;
    const result = new T.Matrix4().compose(new T.Vector3().fromArray(transform.position), new T.Quaternion().fromArray(transform.rotation), new T.Vector3().fromArray(transform.scale));
    if (node.parent && included.has(node.parent)) result.premultiply(matrix(node.parent));
    matrices.set(node, result);
    return result;
  };
  const position = (node: T.Object3D) => new T.Vector3().setFromMatrixPosition(matrix(node));
  const boneSet = new Set<T.Object3D>(engine.bones);
  const parentBone = (node: T.Object3D) => {
    let parent = node.parent;
    while (parent && included.has(parent)) { if (boneSet.has(parent)) return parent; parent = parent.parent; }
    return null;
  };
  const parents = new Map(engine.bones.map((bone) => [bone, parentBone(bone)]));
  const parentScale = root?.parent && included.has(root.parent) ? new T.Vector3().setFromMatrixScale(matrix(root.parent)).toArray().map(Math.abs) : [1, 1, 1];
  return {
    coordinates: "glTF: right-handed, Y up. All transforms are LOCAL to parent. Quaternions are absolute local [x,y,z,w], NOT additive Euler angles. Preserve limb lengths.",
    height: engine.modelHeight,
    units: "model-native; seconds; absolute local xyzw quaternions",
    rootLocalHeight: engine.modelHeight / Math.max(0.000001, Math.min(...parentScale)),
    rootRestPosition: root ? [...transforms.get(root)!.position] : [0, 0, 0],
    rootBone: engine.settings?.mapping.hips ?? null,
    mapping: engine.settings?.mapping,
    restNodes: nodes.map((node) => {
      const transform = transforms.get(node)!;
      return { id: indices.get(node)!, name: node.name, parentId: node.parent ? indices.get(node.parent) ?? null : null, position: transform.position.map(round), rotation: transform.rotation.map(round), scale: transform.scale.map(round) };
    }),
    bones: engine.bones.map((bone) => {
      const rest = transforms.get(bone)!, parent = parents.get(bone);
      const childSegmentsModel = engine.bones.filter((child) => parents.get(child) === bone).map((child) => {
        const delta = position(child).sub(position(bone));
        return { child: child.name, length: round(delta.length()), direction: delta.normalize().toArray().map(round) };
      });
      return {
        name: bone.name,
        role: Object.entries(engine.settings?.mapping ?? {}).find(([, name]) => name === bone.name)?.[0] ?? null,
        nodeId: indices.get(bone)!, parentNodeId: bone.parent ? indices.get(bone.parent) ?? null : null,
        parent: parent?.name ?? null,
        rotation: rest.rotation.map(round), position: rest.position.map(round), scale: rest.scale.map(round),
        restPositionModel: position(bone).toArray().map(round),
        lengthToParentModel: parent ? round(position(bone).distanceTo(position(parent))) : null,
        boneLengthModel: childSegmentsModel.length === 1 ? childSegmentsModel[0].length : null,
        childSegmentsModel,
      };
    }),
  };
}
function sampleCore(engine: MotionEngine, clip: T.AnimationClip, settings: MotionSettings, identity: { id: string; name: string; category: string; description: string; mode: "loop" | "once" | "hold"; sourceClip: string }) {
  const chosen = new Set(Object.values(settings.mapping));
  if (!chosen.size) engine.bones.slice(0, 32).forEach((bone) => chosen.add(bone.name));
  const intervals = OUTPUT_FRAME_COUNT - 1;
  const times = Array.from({ length: OUTPUT_FRAME_COUNT }, (_, i) => i === intervals ? clip.duration : round(i / intervals * clip.duration));
  const sample = (track: T.KeyframeTrack, size: number) => {
    const interpolant = (track as T.KeyframeTrack & { createInterpolant(): T.Interpolant }).createInterpolant();
    return times.flatMap((t) => Array.from(interpolant.evaluate(t)).slice(0, size).map(round));
  };
  const roleByBone = new Map(Object.entries(settings.mapping).flatMap(([role, name]) => name ? [[name, role] as const] : []));
  const roleOrder = new Map<string, number>(ROLES.map(([role], index) => [role, index]));
  const rootPositions = clip.tracks.filter((t) => t.name === `${settings.mapping.hips}.position`).flatMap((t) => sample(t, 3));
  const rootVectors = times.flatMap((_, i) => rootPositions.length ? [new T.Vector3().fromArray(rootPositions, i * 3)] : []);
  const start = rootVectors[0];
  const tracks = clip.tracks.filter((t) => t.name.endsWith(".quaternion") && chosen.has(t.name.slice(0, -11))).map((t) => {
    const bone = t.name.slice(0, -11), positions = clip.tracks.find((track) => track.name === `${bone}.position`)!;
    const node = engine.bones.find((item) => item.name === bone);
    const role = roleByBone.get(bone) ?? null;
    const restRotation = node ? engine.restTransform(node).rotation.map(round) : [0, 0, 0, 1];
    const rotations = sample(t, 4);
    return {
      bone, role, part: role ? PART_NAMES[role] ?? role : bone, region: bodyRegion(role),
      parent: node?.parent && engine.bones.includes(node.parent as T.Bone) ? node.parent.name : null,
      restRotation, rotations, ...gestureFromRest(restRotation, rotations), positions: sample(positions, 3),
    };
  }).sort((a, b) => (roleOrder.get(a.role ?? "") ?? 100) - (roleOrder.get(b.role ?? "") ?? 100));
  return {
    ...identity,
    duration: clip.duration, loop: identity.mode === "loop", times, frameCount: times.length,
    sampling: { bakedFPS: settings.fps, sampledFPS: intervals / clip.duration, frameCount: OUTPUT_FRAME_COUNT, includesEndpoints: true },
    partMotion: tracks.map(({ role, part, region, bone, maxDegreesFromRest }) => ({ role, part, region, bone, maxDegreesFromRest })),
    tracks, rootPositions,
    rootMotion: {
      enabled: settings.rootMotion, space: "root-parent-local", rootBone: settings.mapping.hips ?? null,
      displacements: rootVectors.flatMap((p) => p.clone().sub(start).toArray().map(round)),
      netDisplacement: start ? rootVectors.at(-1)!.clone().sub(start).toArray().map(round) : null,
      pathLength: start ? round(rootVectors.slice(1).reduce((sum, p, i) => sum + p.distanceTo(rootVectors[i]), 0)) : null,
    },
  };
}
/** Bake the same retargeted presets used in 51, then sample a small reference. */
export async function referenceData(engine: MotionEngine, ids: string[], signal?: AbortSignal) {
  // Load before changing playback. Cancellation never leaves a different pose active.
  for (const id of ids) {
    signal?.throwIfAborted();
    await engine.preparePreset(id);
  }
  signal?.throwIfAborted();
  const previous = { settings: engine.settings!, clip: engine.activeClip, time: engine.time, playing: engine.playing, loop: engine.loop };
  try {
    return ids.map((id) => {
      const preset = PRESETS.find((p) => p.id === id)!;
      engine.useClip(null);
      const settings: MotionSettings = { ...previous.settings, preset: id, duration: preset.duration, speed: 1, strength: 1, mirror: false, keys: [], rootMotion: true, fps: 30 };
      engine.configure(settings);
      return sampleCore(engine, engine.bake(preset.name), settings, { id, name: preset.name, category: preset.category, description: preset.description, mode: preset.mode, sourceClip: preset.clip });
    });
  } finally {
    engine.useClip(previous.clip);
    engine.configure(previous.settings);
    engine.time = previous.time;
    engine.playing = previous.playing;
    engine.loop = previous.loop;
  }
}
/** Sample the animation currently playing in the viewport, without changing which clip is selected. */
export function demonstrationData(engine: MotionEngine) {
  if (!engine.settings || !engine.bones.length) throw Error("当前没有可修改的演示动画。请先播放一个预置、模型原有动画或已生成的动画。");
  const preset = PRESETS.find((item) => item.id === engine.settings!.preset);
  const clip = engine.activeClip as GameClip | null;
  const meta = clip?.gameMetadata;
  const name = meta?.name || clip?.name || preset?.name || "当前演示";
  const baked = engine.bake(name) as GameClip;
  const sampled = sampleCore(engine, baked, engine.settings, {
    id: clip ? "current-demonstration" : engine.settings.preset,
    name, category: clip ? "当前演示" : preset?.category ?? "当前演示",
    description: clip ? "用户当前正在预览的动画。" : preset?.description ?? "用户当前正在预览的动画。",
    mode: meta?.mode ?? (engine.loop ? "loop" : "once"),
    sourceClip: meta?.sourceClip || clip?.name || preset?.clip || name,
  });
  sampled.rootMotion.enabled = Boolean(baked.gameMetadata?.rootMotion);
  return sampled;
}
export type LocalRequest = { op?: string; source?: string; ids?: string[] };
export type SampledMotion = { id: string; duration: number; tracks: { role: string | null; part: string; region: string; rotations: number[] }[]; rootPositions: number[] };
/** Angular speed between the 17 sampled frames. The model asks for this instead of inventing the arithmetic. */
export function frameDelta(sample: SampledMotion) {
  const interval = sample.duration / (OUTPUT_FRAME_COUNT - 1);
  const parts = sample.tracks.map((track) => {
    const degreesPerSecond: number[] = [];
    for (let i = 1; i < OUTPUT_FRAME_COUNT; i++) {
      const previous = new T.Quaternion().fromArray(track.rotations, (i - 1) * 4);
      const current = new T.Quaternion().fromArray(track.rotations, i * 4);
      degreesPerSecond.push(round(2 * Math.acos(Math.min(1, Math.abs(previous.dot(current)))) * 180 / Math.PI / interval));
    }
    return { role: track.role, part: track.part, region: track.region, degreesPerSecond, maxDegreesPerSecond: round(Math.max(...degreesPerSecond)) };
  });
  const rootSpeed: number[] = [];
  for (let i = 1; i < OUTPUT_FRAME_COUNT && sample.rootPositions.length >= OUTPUT_FRAME_COUNT * 3; i++) {
    rootSpeed.push(round(new T.Vector3().fromArray(sample.rootPositions, i * 3).distanceTo(new T.Vector3().fromArray(sample.rootPositions, (i - 1) * 3)) / interval));
  }
  return { parts, rootSpeed };
}
/** Run only the named local queries. Never execute text or code returned by the model. */
export async function localMotionQuery(engine: MotionEngine, requests: LocalRequest[], cache: Map<string, SampledMotion>, signal?: AbortSignal) {
  const results = [];
  for (const request of requests.slice(0, 4)) {
    signal?.throwIfAborted();
    const op = request?.op;
    try {
      if (op === "references") {
        const ids = [...new Set(request.ids ?? [])].filter((id) => PRESETS.some((preset) => preset.id === id)).slice(0, MAX_REFERENCE_COUNT);
        if (!ids.length) { results.push({ op, error: "没有可采样的预置动作。" }); continue; }
        const animations = await referenceData(engine, ids, signal);
        animations.forEach((animation) => cache.set(animation.id, animation));
        results.push({ op, ids, animations });
      } else if (op === "demonstration") {
        const animation = demonstrationData(engine);
        cache.set("demonstration", animation);
        results.push({ op, animation });
      } else if (op === "frameDelta") {
        const sample = cache.get(request.source ?? "");
        if (!sample) { results.push({ op, source: request.source ?? "", error: "尚未采样该动画。请先请求 references 或 demonstration。" }); continue; }
        results.push({ op, source: request.source, name: sample.id, ...frameDelta(sample) });
      } else results.push({ op: op ?? "", error: "不支持的本地操作。" });
    } catch (error) {
      results.push({ op: op ?? "", error: error instanceof Error ? error.message : "本地计算失败。" });
    }
  }
  return results;
}
function fail(message: string): never { throw new Error(`AI 动画数据无效：${message}`); }
function numbers(value: unknown, label: string): number[] {
  if (!Array.isArray(value) || value.some((n) => typeof n !== "number" || !Number.isFinite(n))) fail(`${label} 必须是有限数值数组`);
  return value as number[];
}
/** Treat model output as untrusted data; never execute generated code. */
export function validateAnimation(value: unknown, boneNames: string[], height: number, rootBone?: string, rootOrigin = [0, 0, 0], roles?: Record<string, string>): AnimationData {
  if (!value || typeof value !== "object") fail("需要 JSON 对象");
  const d = value as AnimationData;
  if (typeof d.name !== "string" || !d.name.trim() || d.name.length > 80) fail("名称应为 1–80 个字符");
  if (typeof d.duration !== "number" || !Number.isFinite(d.duration) || d.duration < 0.2 || d.duration > 12) fail("时长应为 0.2–12 秒");
  if (typeof d.loop !== "boolean") fail("缺少循环标记");
  let times = numbers(d.times, "时间").slice();
  if (times.length < 2 || times.length > 2049) fail(`时间轴需要 2–2049 个输入帧，当前为 ${times.length} 帧`);
  const tolerance = Math.max(0.0001, d.duration * 0.001);
  const normalization: string[] = [];
  // Only snap endpoint rounding errors. Never reorder frames or guess a new unit.
  for (let i = 1; i < times.length; i++)
    if (times[i] <= times[i - 1]) fail(`第 ${i + 1} 帧时间 ${times[i]} 秒不晚于前一帧 ${times[i - 1]} 秒，时间必须严格递增`);
  if (Math.abs(times[0]) <= tolerance && times[0] !== 0) {
    times[0] = 0; normalization.push("已校正起始时间精度");
  }
  if (Math.abs(times.at(-1)! - d.duration) <= tolerance && times.at(-1) !== d.duration) {
    times[times.length - 1] = d.duration; normalization.push("已校正结束时间精度");
  }
  if (times.some((t, i) => t < 0 || t > d.duration || (i > 0 && t <= times[i - 1]))) fail(`时间必须递增且位于 0–${d.duration} 秒内（首帧 ${times[0]} 秒，末帧 ${times.at(-1)} 秒）`);
  if (!Array.isArray(d.tracks) || !d.tracks.length || d.tracks.length > Math.min(256, boneNames.length)) fail("骨骼轨道数量不正确");
  const seen = new Set<string>();
  const tracks = d.tracks.map((track) => {
    if (!track || !boneNames.includes(track.bone) || seen.has(track.bone)) fail("存在未知或重复骨骼");
    seen.add(track.bone);
    if (roles && Object.keys(roles).length) {
      const role = (track as { role?: unknown }).role;
      const expected = Object.entries(roles).find(([, name]) => name === track.bone)?.[0];
      if (typeof role !== "string" || roles[role] !== track.bone) fail(expected ? `${track.bone} 是${PART_NAMES[expected] ?? expected}，role 必须为 ${expected}` : `${track.bone} 不是已映射的身体部位`);
    }
    const rotations = numbers(track.rotations, "四元数").slice();
    if (rotations.length !== times.length * 4) fail(`${track.bone} 的旋转帧数不匹配：时间轴 ${times.length} 帧，需要 ${times.length * 4} 个旋转数值，实际 ${rotations.length} 个`);
    for (let i = 0; i < rotations.length; i += 4) {
      const q = new T.Quaternion().fromArray(rotations, i);
      if (q.length() < 0.25 || q.length() > 4) fail("存在零四元数或异常旋转");
      q.normalize();
      if (i && q.dot(new T.Quaternion().fromArray(rotations, i - 4)) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      q.toArray(rotations, i);
    }
    return { bone: track.bone, rotations };
  });
  let positions = numbers(d.rootPositions, "根位移").slice();
  if (positions.length && (!rootBone || !boneNames.includes(rootBone))) fail("当前骨架未指定根骨骼，不能应用根位移");
  if (positions.length && positions.length !== times.length * 3) fail(`根位移帧数不匹配：时间轴 ${times.length} 帧，需要 ${times.length * 3} 个位移数值，实际 ${positions.length} 个`);
  if (positions.some((p, i) => Math.abs(p - rootOrigin[i % 3]) > Math.max(height * 5, 0.01))) fail("根位移超出模型尺度");
  // Match standard track extrapolation: hold the nearest authored pose outside
  // its key range. Pad all tracks together after validating their original size.
  if (times[0] > 0) {
    times.unshift(0);
    tracks.forEach((track) => track.rotations.unshift(...track.rotations.slice(0, 4)));
    if (positions.length) positions.unshift(...positions.slice(0, 3));
    normalization.push("已补齐首帧");
  }
  if (times.at(-1)! < d.duration) {
    times.push(d.duration);
    tracks.forEach((track) => track.rotations.push(...track.rotations.slice(-4)));
    if (positions.length) positions.push(...positions.slice(-3));
    normalization.push("已补齐末帧");
  }
  if (times.length > 65) {
    const sampledTimes = Array.from({ length: 65 }, (_, i) => i === 64 ? d.duration : d.duration * i / 64);
    const sample = (track: T.KeyframeTrack, size: number) => {
      const interpolant = (track as T.KeyframeTrack & { createInterpolant(): T.Interpolant }).createInterpolant();
      return sampledTimes.flatMap((t) => Array.from(interpolant.evaluate(t)).slice(0, size));
    };
    tracks.forEach((track) => { track.rotations = sample(new T.QuaternionKeyframeTrack("rotation", times, track.rotations), 4); });
    if (positions.length) positions = sample(new T.VectorKeyframeTrack("position", times, positions), 3);
    times = sampledTimes;
    normalization.push("已将密集关键帧采样为 65 帧");
  }
  return { name: d.name.trim(), duration: d.duration, loop: d.loop, times, tracks, rootPositions: positions, ...(normalization.length ? { normalization } : {}) };
}
export function animationClip(data: AnimationData, rootBone?: string): GameClip {
  const tracks: T.KeyframeTrack[] = data.tracks.map((track) => new T.QuaternionKeyframeTrack(`${track.bone}.quaternion`, data.times, track.rotations));
  if (data.rootPositions.length && rootBone) tracks.push(new T.VectorKeyframeTrack(`${rootBone}.position`, data.times, data.rootPositions));
  const clip = new T.AnimationClip(data.name, data.duration, tracks) as GameClip;
  clip.gameMetadata = { name: data.name, duration: data.duration, fps: 30, loop: data.loop, endBehavior: data.loop ? "repeat" : "hold", mode: data.loop ? "loop" : "hold", rootMotion: Boolean(data.rootPositions.length), rootMotionBone: rootBone, source: "AI Motion Lab", events: [] };
  return clip;
}
