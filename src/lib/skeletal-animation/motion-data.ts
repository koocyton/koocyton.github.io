import * as T from "three";
import manifest from "../../../public/skeletal-animation/motions/library.json";
export type SourceJoint = {
  role: string;
  position: number[];
  child: string | null;
  rest: number[];
  direction: number[] | null;
};
export type SourceRig = { joints: SourceJoint[] };
export type MotionDescriptor = {
  rig: string;
  frames: number;
  duration: number;
  file: string;
};
export const LIBRARY = manifest as unknown as {
  version: number;
  fps: number;
  positionStride: number;
  rigs: Record<string, SourceRig>;
  clips: Record<string, MotionDescriptor>;
};
export class MotionData {
  readonly rig: SourceRig;
  readonly rotations: Int16Array;
  readonly positions: Float32Array;
  readonly indices = new Map<string, number>();
  constructor(
    readonly descriptor: MotionDescriptor,
    buffer: ArrayBuffer,
  ) {
    this.rig = LIBRARY.rigs[descriptor.rig];
    const qcount = descriptor.frames * this.rig.joints.length * 4;
    if (
      buffer.byteLength !==
      qcount * 2 + descriptor.frames * LIBRARY.positionStride * 4
    )
      throw Error("动作数据不完整，请重新加载动作。");
    this.rotations = new Int16Array(buffer, 0, qcount);
    this.positions = new Float32Array(
      buffer,
      qcount * 2,
      descriptor.frames * LIBRARY.positionStride,
    );
    this.rig.joints.forEach((j, i) => this.indices.set(j.role, i));
  }
  rotation(role: string, phase: number, out = new T.Quaternion()) {
    const i = this.indices.get(role);
    if (i === undefined) return out.identity();
    const f = T.MathUtils.clamp(phase, 0, 1) * (this.descriptor.frames - 1),
      a = Math.floor(f),
      b = Math.min(a + 1, this.descriptor.frames - 1);
    const at = (frame: number) =>
      new T.Quaternion()
        .fromArray(this.rotations, (frame * this.rig.joints.length + i) * 4)
        .normalize();
    return out.copy(at(a)).slerp(at(b), f - a);
  }
  vector(index: number, phase: number, out = new T.Vector3()) {
    const f = T.MathUtils.clamp(phase, 0, 1) * (this.descriptor.frames - 1),
      a = Math.floor(f),
      b = Math.min(a + 1, this.descriptor.frames - 1);
    return out
      .fromArray(this.positions, a * LIBRARY.positionStride + index * 3)
      .lerp(
        new T.Vector3().fromArray(
          this.positions,
          b * LIBRARY.positionStride + index * 3,
        ),
        f - a,
      );
  }
}
const pending = new Map<string, Promise<MotionData>>();
export async function loadMotion(asset: string) {
  let request = pending.get(asset);
  if (!request) {
    request = (async () => {
      const descriptor = LIBRARY.clips[asset];
      if (!descriptor) throw Error("找不到动作资源。");
      const response = await fetch(
        "/skeletal-animation/motions/" +
          descriptor.file +
          `?v=${LIBRARY.version}`,
      );
      if (!response.ok) throw Error("动作资源加载失败，请重试。");
      return new MotionData(descriptor, await response.arrayBuffer());
    })();
    pending.set(asset, request);
    request.catch(() => pending.delete(asset));
  }
  return request;
}
export function oppositeRole(role: string) {
  return role.startsWith("left")
    ? role.replace("left", "right")
    : role.startsWith("right")
      ? role.replace("right", "left")
      : role;
}
export function reflectQuaternion(q: T.Quaternion) {
  q.y *= -1;
  q.z *= -1;
  return q;
}
