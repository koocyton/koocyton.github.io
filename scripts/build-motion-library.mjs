/**
 * Compile the authors' free CC0 GLBs to compact, canonical-space animation data.
 * Usage: node scripts/build-motion-library.mjs --ual1 <RM.glb> --ual2 <RM.glb> --kaykit <Rig_Medium directory>
 * No meshes, textures or vendor runtime are shipped. See public/skeletal-animation/motions/NOTICE.txt.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { semanticMap, NEXT_JOINT } from "../src/lib/skeletal-animation/rig.ts";
import { CATALOG } from "./motion-catalog.mjs";
if (!globalThis.ProgressEvent)
  globalThis.ProgressEvent = class {
    constructor(type, options) {
      this.type = type;
      Object.assign(this, options);
    }
  };
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce(
      (pairs, v, i, a) =>
        i % 2 === 0 ? [...pairs, [v.slice(2), a[i + 1]]] : pairs,
      [],
    ),
);
if (!args.ual1 || !args.ual2 || !args.kaykit)
  throw Error("Provide --ual1, --ual2 and --kaykit paths.");
const POSITION_STRIDE = 36;
const output = path.resolve("public/skeletal-animation/motions");
fs.mkdirSync(output, { recursive: true });
const rigs = {},
  clips = {},
  files = new Map(),
  sources = {};
function readGLB(file) {
  const b = fs.readFileSync(file);
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  const start = 20 + b.readUInt32LE(12) + 8;
  const bin = b.subarray(start);
  for (const n of j.nodes) {
    delete n.mesh;
    delete n.camera;
  }
  delete j.meshes;
  delete j.materials;
  delete j.textures;
  delete j.images;
  j.buffers[0].uri =
    "data:application/octet-stream;base64," + bin.toString("base64");
  return { j, hash: crypto.createHash("sha256").update(b).digest("hex") };
}
for (const item of CATALOG) {
  const file =
    item.pack === "kaykit"
      ? path.join(args.kaykit, `Rig_Medium_${item.group}.glb`)
      : args[item.pack];
  let source = files.get(file);
  if (!source) {
    const { j, hash } = readGLB(file);
    const gltf = await new GLTFLoader().parseAsync(JSON.stringify(j), "");
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const bones = [];
    root.traverse((o) => {
      if (o.isBone) bones.push(o);
    });
    const mapping = semanticMap(bones.map((b) => b.name));
    if (item.pack !== "kaykit") {
      mapping.spine = "spine_01";
      mapping.upperSpine = "spine_02";
      mapping.chest = "spine_03";
    }
    const mapped = Object.entries(mapping)
      .filter(([role]) => role !== "root")
      .map(([role, name]) => ({
        role,
        bone: bones.find((b) => b.name === name),
      }))
      .filter((j) => j.bone);
    const get = (role) => bones.find((b) => b.name === mapping[role]);
    const hip = get("hips"),
      left = get("leftUpperLeg"),
      right = get("rightUpperLeg");
    if (!hip || !left || !right)
      throw Error("Source rig has no mapped pelvis/legs");
    const lateral = left
      .getWorldPosition(new T.Vector3())
      .sub(right.getWorldPosition(new T.Vector3()));
    lateral.y = 0;
    lateral.normalize();
    const up = new T.Vector3(0, 1, 0);
    const forward = new T.Vector3().crossVectors(lateral, up).normalize();
    const frame = new T.Quaternion().setFromRotationMatrix(
      new T.Matrix4().makeBasis(lateral, up, forward),
    );
    const inverse = frame.clone().invert();
    const hipBind = hip.getWorldPosition(new T.Vector3());
    const legLength =
      get("leftUpperLeg")
        .getWorldPosition(new T.Vector3())
        .distanceTo(get("leftLowerLeg").getWorldPosition(new T.Vector3())) +
      get("leftLowerLeg")
        .getWorldPosition(new T.Vector3())
        .distanceTo(get("leftFoot").getWorldPosition(new T.Vector3()));
    const rootBone = get("root");
    const rootBind = rootBone?.getWorldPosition(new T.Vector3());
    const id = item.pack === "kaykit" ? "kaykit-" + item.group : item.pack;
    const joints = mapped.map(({ role, bone }) => {
      let childRole = NEXT_JOINT[role];
      if (role === "spine" && !get(childRole)) childRole = "chest";
      if (role === "chest" && !get(childRole)) childRole = "head";
      let child = get(childRole);
      if (!child && ["hips", "spine", "upperSpine", "chest", "neck"].includes(role)) {
        const upward = bone.children.filter((c) => c.isBone);
        child = upward.sort(
          (a, b) =>
            b
              .getWorldPosition(new T.Vector3())
              .sub(bone.getWorldPosition(new T.Vector3()))
              .applyQuaternion(inverse).y -
            a
              .getWorldPosition(new T.Vector3())
              .sub(bone.getWorldPosition(new T.Vector3()))
              .applyQuaternion(inverse).y,
        )[0];
      }
      if (!child) child = bone.children.find((c) => c.isBone);
      const dir = child
        ? child
            .getWorldPosition(new T.Vector3())
            .sub(bone.getWorldPosition(new T.Vector3()))
            .applyQuaternion(inverse)
            .normalize()
        : null;
      return {
        role,
        child: childRole ?? null,
        rest: inverse
          .clone()
          .multiply(bone.getWorldQuaternion(new T.Quaternion()))
          .toArray(),
        direction: dir?.toArray() ?? null,
        position: bone
          .getWorldPosition(new T.Vector3())
          .sub(hipBind)
          .applyQuaternion(inverse)
          .divideScalar(legLength)
          .toArray(),
      };
    });
    if (
      rigs[id] &&
      JSON.stringify(rigs[id].joints.map((j) => j.role)) !==
        JSON.stringify(joints.map((j) => j.role))
    )
      throw Error("Source rig role order differs");
    rigs[id] = { joints };
    const rest = [];
    root.traverse((o) =>
      rest.push({
        o,
        p: o.position.clone(),
        q: o.quaternion.clone(),
        s: o.scale.clone(),
      }),
    );
    source = {
      root,
      gltf,
      mapped,
      mapping,
      get,
      hip,
      hipBind,
      rootBone,
      rootBind,
      legLength,
      inverse,
      id,
      rest,
    };
    files.set(file, source);
    sources[path.basename(file)] = { sha256: hash };
  }
  const clip = source.gltf.animations.find((c) => c.name === item.clip);
  if (!clip) throw Error("Missing authored clip: " + item.clip);
  const binaryKey = `${item.pack}-${item.group ?? "body"}-${item.clip}`.replace(
    /[^a-zA-Z0-9_-]/g,
    "_",
  );
  if (!clips[binaryKey]) {
    for (const { o, p, q, s } of source.rest) {
      o.position.copy(p);
      o.quaternion.copy(q);
      o.scale.copy(s);
    }
    source.root.updateMatrixWorld(true);
    const frames = Math.max(2, Math.ceil(clip.duration * 30) + 1),
      jointCount = source.mapped.length;
    const qbytes = frames * jointCount * 4 * 2,
      buffer = new ArrayBuffer(qbytes + frames * POSITION_STRIDE * 4);
    const quaternions = new Int16Array(buffer, 0, frames * jointCount * 4);
    const positions = new Float32Array(
      buffer,
      qbytes,
      frames * POSITION_STRIDE,
    );
    const mixer = new T.AnimationMixer(source.root),
      action = mixer.clipAction(clip);
    action.setLoop(T.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    for (let f = 0; f < frames; f++) {
      action.paused = false;
      action.enabled = true;
      mixer.setTime((f / (frames - 1)) * clip.duration);
      source.root.updateMatrixWorld(true);
      source.mapped.forEach(({ bone }, j) => {
        const q = source.inverse
          .clone()
          .multiply(bone.getWorldQuaternion(new T.Quaternion()))
          .normalize();
        q.toArray().forEach(
          (v, k) =>
            (quaternions[(f * jointCount + j) * 4 + k] = Math.round(
              T.MathUtils.clamp(v, -1, 1) * 32767,
            )),
        );
      });
      [
        "hips",
        "leftFoot",
        "rightFoot",
        "leftLowerLeg",
        "rightLowerLeg",
        null,
        "leftHand",
        "rightHand",
        "leftLowerArm",
        "rightLowerArm",
        "leftUpperArm",
        "rightUpperArm",
      ].forEach((role, j) => {
        if (!role) return;
        const v = source
          .get(role)
          .getWorldPosition(new T.Vector3())
          .sub(source.hipBind)
          .applyQuaternion(source.inverse)
          .divideScalar(source.legLength);
        v.toArray(positions, f * POSITION_STRIDE + j * 3);
      });
      if (source.rootBone) {
        source.rootBone
          .getWorldPosition(new T.Vector3())
          .sub(source.rootBind)
          .applyQuaternion(source.inverse)
          .divideScalar(source.legLength)
          .toArray(positions, f * POSITION_STRIDE + 15);
      }
    }
    // Rigs without a moving root: extract only net horizontal travel, retaining hip sway.
    const travel = new T.Vector3(
      positions[(frames - 1) * POSITION_STRIDE + 15],
      0,
      positions[(frames - 1) * POSITION_STRIDE + 17],
    );
    if (travel.lengthSq() < 1e-8) {
      const dx = positions[(frames - 1) * POSITION_STRIDE] - positions[0],
        dz = positions[(frames - 1) * POSITION_STRIDE + 2] - positions[2];
      for (let f = 0; f < frames; f++) {
        positions[f * POSITION_STRIDE + 15] = (dx * f) / (frames - 1);
        positions[f * POSITION_STRIDE + 17] = (dz * f) / (frames - 1);
      }
    }
    fs.writeFileSync(
      path.join(output, binaryKey + ".bin"),
      Buffer.from(buffer),
    );
    clips[binaryKey] = {
      rig: source.id,
      frames,
      duration: clip.duration,
      file: binaryKey + ".bin",
    };
    mixer.stopAllAction();
    mixer.uncacheRoot(source.root);
  }
  item.asset = binaryKey;
  item.source = item.pack === "kaykit" ? "KayKit" : "Quaternius";
  item.duration = Number((clips[binaryKey].duration / item.rate).toFixed(6));
  item.icon =
    item.category === "移动"
      ? item.id.includes("jump") || item.id === "vault"
        ? "jump"
        : item.id.includes("walk")
          ? "walk"
          : "run"
      : item.category === "战斗"
        ? "combat"
        : item.category === "采集"
          ? "tool"
          : item.id.startsWith("sit")
            ? "sit"
            : item.id === "wave"
              ? "wave"
              : "idle";
  if (item.id === "squat") item.duration = 0.8;
}
fs.writeFileSync(
  path.join(output, "library.json"),
  JSON.stringify({
    version: 3,
    fps: 30,
    positionStride: POSITION_STRIDE,
    rigs,
    clips,
    presets: CATALOG,
  }),
);
fs.writeFileSync(
  path.join(output, "provenance.json"),
  JSON.stringify(
    {
      sources,
      licenses: [
        {
          author: "Quaternius",
          url: "https://quaternius.itch.io/universal-animation-library",
          license: "CC0-1.0",
        },
        {
          author: "Quaternius",
          url: "https://quaternius.itch.io/universal-animation-library-2",
          license: "CC0-1.0",
        },
        {
          author: "Kay Lousberg",
          url: "https://kaylousberg.itch.io/kaykit-character-animations",
          license: "CC0-1.0",
        },
      ],
    },
    null,
    2,
  ),
);
console.log(
  `Compiled ${CATALOG.length} game presets from ${Object.keys(clips).length} authored clips on ${Object.keys(rigs).length} rigs.`,
);
