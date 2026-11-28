import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import * as T from "three";
// Compile only the pure animation modules to a temporary ESM directory. This
// keeps the checks runnable with the repository's existing Node/TS dependencies.
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "motion-tests-"));
const modules = ["rig", "calibration", "presets", "motion-data", "retarget", "demo"];
try {
  for (const name of modules) {
    const source = fs.readFileSync(
      `src/lib/skeletal-animation/${name}.ts`,
      "utf8",
    );
    let code = ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ES2022,
      },
    }).outputText;
    code = code.replace(
      /from (["'])([^"']+)\1/g,
      (_match, quote, specifier) => {
        const resolved = specifier.startsWith("./")
          ? pathToFileURL(path.join(temporary, specifier.slice(2) + ".mjs"))
              .href
          : specifier.endsWith(".json")
            ? pathToFileURL(
                path.resolve("public/skeletal-animation/motions/library.json"),
              ).href
            : import.meta.resolve(specifier);
        return `from ${quote}${resolved}${quote}${specifier.endsWith(".json") ? ' with {type:"json"}' : ""}`;
      },
    );
    fs.writeFileSync(path.join(temporary, name + ".mjs"), code);
  }
  const { autoMap } = await import(
    pathToFileURL(path.join(temporary, "rig.mjs"))
  );
  const {
    suggestMapping,
    analyzeRig,
    readCalibrationDocument,
    defaultCalibration,
  } = await import(pathToFileURL(path.join(temporary, "calibration.mjs")));
  const { PRESETS } = await import(
    pathToFileURL(path.join(temporary, "presets.mjs"))
  );
  const { LIBRARY, MotionData } = await import(
    pathToFileURL(path.join(temporary, "motion-data.mjs"))
  );
  const { HumanoidRetargeter, solveTwoBoneIK } = await import(
    pathToFileURL(path.join(temporary, "retarget.mjs"))
  );
  const { createDemo } = await import(
    pathToFileURL(path.join(temporary, "demo.mjs"))
  );
  for (const names of [
    [
      "Hips",
      "Spine",
      "Spine2",
      "Neck",
      "Head",
      "LeftArm",
      "LeftForeArm",
      "LeftHand",
      "RightArm",
      "RightForeArm",
      "RightHand",
      "LeftUpLeg",
      "LeftLeg",
      "LeftFoot",
      "RightUpLeg",
      "RightLeg",
      "RightFoot",
    ].map((n) => "mixamorig:" + n),
    [
      "pelvis",
      "spine_01",
      "spine_03",
      "neck_01",
      "Head",
      "upperarm_l",
      "lowerarm_l",
      "hand_l",
      "upperarm_r",
      "lowerarm_r",
      "hand_r",
      "thigh_l",
      "calf_l",
      "foot_l",
      "thigh_r",
      "calf_r",
      "foot_r",
    ],
    [
      "hips",
      "spine",
      "chest",
      "neck",
      "head",
      "upperarm.l",
      "lowerarm.l",
      "hand.l",
      "upperarm.r",
      "lowerarm.r",
      "hand.r",
      "upperleg.l",
      "lowerleg.l",
      "foot.l",
      "upperleg.r",
      "lowerleg.r",
      "foot.r",
    ],
  ])
    assert.equal(
      Object.keys(autoMap(names)).length,
      17,
      "17 human roles should map without left/right collisions",
    );
  const data = new Map();
  for (const [id, descriptor] of Object.entries(LIBRARY.clips)) {
    const b = fs.readFileSync(
      "public/skeletal-animation/motions/" + descriptor.file,
    );
    const clip = new MotionData(
      descriptor,
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
    );
    data.set(id, clip);
    for (const phase of [0, 0.17, 0.5, 0.9, 1])
      for (const joint of clip.rig.joints) {
        const q = clip.rotation(joint.role, phase);
        assert(Math.abs(q.length() - 1) < 1e-5);
        assert(q.toArray().every(Number.isFinite));
      }
  }
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
  assert.notEqual(
    PRESETS.find((p) => p.id === "bow-draw").asset,
    PRESETS.find((p) => p.id === "bow-release").asset,
  );
  assert.notEqual(
    PRESETS.find((p) => p.id === "axe").asset,
    PRESETS.find((p) => p.id === "hammer").asset,
  );
  const target = createDemo(),
    bones = [];
  target.traverse((o) => {
    if (o.isBone) bones.push(o);
  });
  target.rotation.y = Math.PI;
  target.scale.setScalar(0.01);
  target.updateMatrixWorld(true);
  const rest = bones.map((b) => ({
    b,
    q: b.quaternion.clone(),
    p: b.position.clone(),
  }));
  const mapping = autoMap(bones.map((b) => b.name));
  const frame = new T.Quaternion().setFromAxisAngle(
    new T.Vector3(0, 1, 0),
    Math.PI,
  );
  const retarget = new HumanoidRetargeter(target, bones, mapping, frame);
  const idle = data.get(PRESETS.find((p) => p.id === "idle").asset);
  let tested = 0;
  for (const preset of PRESETS) {
    if (preset.id === "rest") continue;
    for (const mirror of [false, true])
      for (const phase of [0, 0.18, 0.5, 0.85, 1]) {
        for (const { b, q, p } of rest) {
          b.quaternion.copy(q);
          b.position.copy(p);
        }
        target.updateMatrixWorld(true);
        retarget.apply(
          data.get(preset.asset),
          phase,
          {
            preset: preset.id,
            mirror,
            strength: 1,
            footIK: true,
            rootMotion: false,
          },
          idle,
        );
        for (const { b, p } of rest) {
          assert(
            b.quaternion.toArray().every(Number.isFinite),
            preset.id + " has invalid rotations",
          );
          assert(Math.abs(b.quaternion.length() - 1) < 1e-4);
          if (b.name !== "Hips")
            assert(
              b.position.distanceTo(p) < 1e-8,
              "Retargeting must preserve target limb lengths",
            );
        }
        tested++;
      }
  }
  // Root motion must change the actual hip trajectory, not merely its metadata.
  const resetTarget = () => {
    for (const { b, q, p } of rest) {
      b.quaternion.copy(q);
      b.position.copy(p);
    }
    target.updateMatrixWorld(true);
  };
  const sprint = data.get(PRESETS.find((p) => p.id === "sprint").asset);
  const hip = bones.find((b) => b.name === "Hips");
  resetTarget();
  retarget.apply(sprint, 0.8, {
    preset: "sprint",
    mirror: false,
    strength: 1,
    footIK: true,
    rootMotion: false,
  });
  const inPlace = hip.getWorldPosition(new T.Vector3());
  resetTarget();
  retarget.apply(sprint, 0.8, {
    preset: "sprint",
    mirror: false,
    strength: 1,
    footIK: true,
    rootMotion: true,
  });
  const moving = hip.getWorldPosition(new T.Vector3());
  const travel = sprint.vector(5, 0.8);
  travel.y = 0;
  travel.multiplyScalar(retarget.length).applyQuaternion(frame);
  assert(
    travel.length() > retarget.length * 0.1,
    "Authored sprint must retain a non-zero travel trajectory",
  );
  assert(
    moving.sub(inPlace).distanceTo(travel) < 1e-6,
    "Root-motion and in-place trajectories must differ by the extracted travel",
  );
  // Bind-pose feet must keep the target rig's own floor height and stance.
  resetTarget();
  const ankle = bones.find((b) => b.name === "LeftFoot");
  const floor = ankle.getWorldPosition(new T.Vector3());
  retarget.apply(data.get(PRESETS.find((p) => p.id === "rest").asset), 0, {
    preset: "idle",
    mirror: false,
    strength: 1,
    footIK: true,
    rootMotion: false,
  });
  assert(
    ankle.getWorldPosition(new T.Vector3()).distanceTo(floor) < 1e-4,
    "Foot adaptation must preserve the target bind-pose floor",
  );
  // A chest aimed at a shoulder used to roll the torso sideways on grounded poses.
  const torsoLean = (id, phase) => {
    resetTarget();
    retarget.apply(data.get(PRESETS.find((p) => p.id === id).asset), phase, {
      preset: id,
      mirror: false,
      strength: 1,
      footIK: true,
      rootMotion: false,
    });
    const inverse = frame.clone().invert();
    const headBone = bones.find((b) => b.name === "Head");
    const hipBone = bones.find((b) => b.name === "Hips");
    const column = headBone
      .getWorldPosition(new T.Vector3())
      .sub(hipBone.getWorldPosition(new T.Vector3()))
      .applyQuaternion(inverse);
    const roll = new T.Vector3(1, 0, 0)
      .applyQuaternion(hipBone.getWorldQuaternion(new T.Quaternion()))
      .applyQuaternion(inverse).y;
    return { column, roll };
  };
  for (const id of [
    "idle",
    "sit-floor",
    "sit-floor-idle",
    "sit-chair",
    "sit-chair-idle",
    "lie",
  ])
    for (const phase of [0, 0.5, 1]) {
      const v = torsoLean(id, phase);
      assert(
        Math.abs(v.column.x) < Math.max(0.0015, v.column.length() * 0.2),
        `${id} at ${phase} leans sideways (${v.column.x.toFixed(3)}, ${v.column.y.toFixed(3)}, ${v.column.z.toFixed(3)})`,
      );
      if (!id.startsWith("lie"))
        assert(
          Math.abs(v.roll) < 0.2,
          `${id} at ${phase} rolls the pelvis (${v.roll.toFixed(3)})`,
        );
    }
  // IK must reach a valid target and preserve the limb's lengths.
  const root = new T.Group(),
    a = new T.Bone(),
    b = new T.Bone(),
    c = new T.Bone();
  root.add(a);
  a.add(b);
  b.add(c);
  b.position.y = -1;
  c.position.y = -1;
  root.updateMatrixWorld(true);
  const goal = new T.Vector3(0.4, -1.5, 0.2);
  solveTwoBoneIK(a, b, c, goal, new T.Vector3(0, -0.5, 1));
  assert(c.getWorldPosition(new T.Vector3()).distanceTo(goal) < 1e-5);
  // Joints without semantic names still need a usable humanoid mapping.
  const unnamed = createDemo();
  const unnamedBones = [];
  unnamed.traverse((o) => {
    if (o.isBone) unnamedBones.push(o);
  });
  unnamed.updateMatrixWorld(true);
  const named = autoMap(unnamedBones.map((b) => b.name));
  const previousNames = unnamedBones.map((b) => b.name);
  unnamedBones.forEach((b, i) => {
    b.name = `joint_${String(i).padStart(2, "0")}`;
  });
  const guessed = suggestMapping(unnamedBones).mapping;
  for (const [role, name] of Object.entries(named)) {
    assert.equal(
      guessed[role],
      unnamedBones[previousNames.indexOf(name)].name,
      `${role} should be inferred from the joint position`,
    );
  }
  const tipped = createDemo();
  const tippedBones = [];
  tipped.traverse((o) => {
    if (o.isBone) tippedBones.push(o);
  });
  const headBone = tippedBones.find((b) => b.name === "Head");
  const headEnd = new T.Bone();
  headEnd.name = "HeadEnd";
  headEnd.position.y = 0.02;
  headBone.add(headEnd);
  tippedBones.push(headEnd);
  tipped.updateMatrixWorld(true);
  const tippedNames = tippedBones.map((b) => b.name);
  const tippedNamed = autoMap(tippedNames);
  tippedBones.forEach((b, i) => {
    b.name = `tip_${i}`;
  });
  const withEnd = suggestMapping(tippedBones).mapping;
  assert.equal(
    withEnd.head,
    tippedBones[tippedNames.indexOf(tippedNamed.head)].name,
    "A short head-end marker must not replace the head joint",
  );
  assert.equal(
    Object.values(withEnd).includes(tippedBones[tippedNames.indexOf("HeadEnd")].name),
    false,
  );
  const mismatched = { ...guessed, leftHand: guessed.rightFoot };
  const broken = analyzeRig(unnamed, unnamedBones, mismatched);
  assert(
    broken.issues.some(
      (issue) => issue.severity === "error" && issue.roles.includes("leftHand"),
    ),
    "A hand placed on the opposite foot must fail the chain check",
  );
  assert.throws(
    () => readCalibrationDocument({ kind: "other" }, []),
    /校准 JSON/,
  );
  const restored = readCalibrationDocument(
    {
      version: 1,
      kind: "motion-lab-calibration",
      fingerprint: "rig-test",
      mapping: { hips: unnamedBones[0].name, nope: "missing" },
      calibration: {
        ...defaultCalibration("测试角色"),
        yaw: 400,
        gains: { ...defaultCalibration().gains, height: 9 },
      },
    },
    unnamedBones.map((b) => b.name),
  );
  assert.equal(restored.mapping.hips, unnamedBones[0].name);
  assert.equal(restored.mapping.spine, undefined);
  assert.equal(restored.calibration.name, "测试角色");
  assert.equal(restored.calibration.yaw, 180);
  assert.equal(restored.calibration.gains.height, 1.5);
  assert.equal(restored.calibration.confirmed, false);
  // Default modes are suitable for a game state machine.
  for (const id of [
    "punch",
    "axe",
    "hammer",
    "sword",
    "bow-release",
    "jump",
    "vault",
  ])
    assert.equal(PRESETS.find((p) => p.id === id).mode, "once");
  for (const id of ["bow-draw", "sit-floor", "sit-chair", "squat", "death"])
    assert.equal(PRESETS.find((p) => p.id === id).mode, "hold");
  console.log(
    `PASS: ${PRESETS.length} presets, ${data.size} assets, ${tested} retargeted poses, 3 naming conventions, mirrored poses, preserved limb lengths and analytic IK.`,
  );
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
