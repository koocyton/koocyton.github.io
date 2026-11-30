import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createMotionProxy } from "./ai-motion-proxy.mjs";
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "ai-motion-tests-"));
const modules = ["skeletal-animation/rig", "skeletal-animation/calibration", "skeletal-animation/presets", "skeletal-animation/motion-data", "skeletal-animation/retarget", "skeletal-animation/demo", "skeletal-animation/engine", "ai-skeletal-animation/motion", "ai-skeletal-animation/response", "ai-skeletal-animation/api"];
const originalFetch = globalThis.fetch;
let proxy;
try {
  for (const name of modules) {
    let code = ts.transpileModule(fs.readFileSync(`src/lib/${name}.ts`, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
    code = code.replace(/from (["'])([^"']+)\1/g, (_match, quote, specifier) => {
      const resolved = specifier.endsWith(".json") ? pathToFileURL(path.resolve("public/skeletal-animation/motions/library.json")).href : specifier.startsWith(".") ? pathToFileURL(path.resolve(temporary, path.dirname(name), specifier + ".mjs")).href : import.meta.resolve(specifier);
      return `from ${quote}${resolved}${quote}${specifier.endsWith(".json") ? ' with {type:"json"}' : ""}`;
    });
    fs.mkdirSync(path.dirname(path.join(temporary, name)), { recursive: true });
    fs.writeFileSync(path.join(temporary, name + ".mjs"), code);
  }
  const load = (name) => import(pathToFileURL(path.join(temporary, name + ".mjs")));
  const { MOTION_DATA_CONTRACT, validateAnimation, animationClip, referenceData, demonstrationData, frameDelta, localMotionQuery, rigContext } = await load("ai-skeletal-animation/motion");
  const { completionsUrl, modelsUrl, isDeepSeek, targetAddressSpace, listModels, planMotion, generateMotion, produceMotion } = await load("ai-skeletal-animation/api");
  const { parseAnimationJson } = await load("ai-skeletal-animation/response");
  const wrapped = { name: 'brace } [ and escaped "quote"', times: [0,1], nested: { text: "test" } };
  for (const content of [JSON.stringify(wrapped), `\uFEFF${JSON.stringify(wrapped)}\n`, `\`\`\`json\n${JSON.stringify(wrapped)}\n\`\`\``, `结果如下：\n${JSON.stringify(wrapped)}\n以上是结果。`, `<think>分析 {"unused":true}</think>\n${JSON.stringify(wrapped)}`]) assert.deepEqual(parseAnimationJson(content), wrapped);
  assert.deepEqual(parseAnimationJson(`<think>示例：\n\`\`\`json\n{"unused":true}\n\`\`\`\n</think>\n${JSON.stringify(wrapped)}`), wrapped);
  assert.throws(() => parseAnimationJson('{"name":"incomplete","tracks":[{"bone":"Head"}]'), /截断|未闭合/);
  assert.throws(() => parseAnimationJson('{"value":1,}'), /不是合法 JSON/);
  assert.throws(() => parseAnimationJson('{"first":1}\n{"second":2}'), /多个 JSON/);
  assert.throws(() => parseAnimationJson('```json\n{"first":1}\n```\n```json\n{"second":2}\n```'), /多个 JSON/);
  assert.throws(() => parseAnimationJson('```json\n{"first":1}\n```\n{"second":2}'), /其他 JSON/);
  assert.throws(() => parseAnimationJson('这是动作的解释，没有动画 JSON。'), /不是合法 JSON/);
  const { MotionEngine } = await load("skeletal-animation/engine");
  const { createDemo } = await load("skeletal-animation/demo");
  const { autoMap, PRESETS } = await load("skeletal-animation/presets");
  const { MotionData, LIBRARY } = await load("skeletal-animation/motion-data");
  const { defaultCalibration } = await load("skeletal-animation/calibration");
  assert.equal(completionsUrl("https://api.openai.com/v1/"), "https://api.openai.com/v1/chat/completions");
  assert.equal(completionsUrl("/api/ai/v1"), "http://localhost/api/ai/v1/chat/completions");
  assert.equal(completionsUrl("https://example.com"), "https://example.com/v1/chat/completions");
  assert.throws(() => completionsUrl("javascript:alert(1)"));
  assert.throws(() => completionsUrl("https://example.com/?key=secret"));
  assert.equal(modelsUrl("https://api.openai.com/v1/"), "https://api.openai.com/v1/models");
  assert.equal(modelsUrl("/api/ai/v1/chat/completions"), "http://localhost/api/ai/v1/models");
  assert.equal(modelsUrl("https://example.com"), "https://example.com/v1/models");
  assert.equal(completionsUrl("https://api.deepseek.com"), "https://api.deepseek.com/v1/chat/completions");
  assert.equal(completionsUrl("https://api.deepseek.com/v1/"), "https://api.deepseek.com/v1/chat/completions");
  assert.equal(isDeepSeek("https://api.deepseek.com"), true);
  assert.equal(isDeepSeek("https://api.deepseek.com.example.com"), false);
  assert.equal(isDeepSeek("https://api.openai.com/v1"), false);
  assert.equal(targetAddressSpace("http://127.0.0.1:3000/v1/chat/completions"), "loopback");
  assert.equal(targetAddressSpace("http://localhost:8787/v1/models"), "loopback");
  assert.equal(targetAddressSpace("http://[::1]:3000/v1/models"), "loopback");
  assert.equal(targetAddressSpace("http://192.168.1.8:8787/v1/models"), "local");
  assert.equal(targetAddressSpace("http://10.1.2.3/v1"), "local");
  assert.equal(targetAddressSpace("https://api.openai.com/v1/models"), undefined);
  assert.equal(targetAddressSpace("https://127.0.0.1.example.com/v1"), undefined);
  assert.equal(targetAddressSpace("https://fdroid.example.com/v1"), undefined);
  assert.equal(targetAddressSpace("http://[fd12::1]/v1"), "local");
  const modelSettings = { baseUrl: "https://example.com/v1", apiKey: "test-key" };
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://example.com/v1/models");
    assert.equal(init.method, "GET"); assert.equal(init.headers.Authorization, "Bearer test-key");
    assert.equal(init.cache, "no-store"); assert.equal(init.headers["Content-Type"], undefined);
    assert.equal(init.targetAddressSpace, undefined);
    return Response.json({ data: [{ id: "z-model" }, { id: "a-model" }, { id: "a-model" }, {}, null, { id: " " }] });
  };
  assert.deepEqual(await listModels(modelSettings, new AbortController().signal), ["a-model", "z-model"]);
  globalThis.fetch = async () => Response.json({ data: [] });
  assert.deepEqual(await listModels(modelSettings, new AbortController().signal), []);
  globalThis.fetch = async () => Response.json({ choices: [] });
  await assert.rejects(listModels(modelSettings, new AbortController().signal), /有效的模型列表/);
  globalThis.fetch = async () => Response.json({ error: { message: "Invalid key test-key" } }, { status: 401 });
  await assert.rejects(listModels(modelSettings, new AbortController().signal), (error) => error.message.includes("401") && !error.message.includes("test-key"));
  globalThis.fetch = async () => { throw new TypeError("network"); };
  await assert.rejects(listModels(modelSettings, new AbortController().signal), /跨域/);
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "http://127.0.0.1:3000/v1/models");
    assert.equal(init.targetAddressSpace, "loopback");
    assert.equal(init.headers.Authorization, undefined);
    return Response.json({ data: [{ id: "gpt-5.6-sol" }] });
  };
  assert.deepEqual(await listModels({ baseUrl: "http://127.0.0.1:3000/v1", apiKey: "" }, new AbortController().signal), ["gpt-5.6-sol"]);
  globalThis.fetch = async () => { throw new Error("Failed to fetch"); };
  await assert.rejects(listModels({ baseUrl: "http://127.0.0.1:3000/v1", apiKey: "" }, new AbortController().signal), /回环/);
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "http://127.0.0.1:3000/v1/chat/completions");
    assert.equal(init.method, "POST");
    assert.equal(init.targetAddressSpace, "loopback");
    assert.equal(JSON.parse(init.body).model, "gpt-5.6-sol");
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ intent: "chat", message: "已连通本机转发", references: [] }) } }] });
  };
  const loopbackPlan = await planMotion({ baseUrl: "http://127.0.0.1:3000/v1", apiKey: "", model: "gpt-5.6-sol" }, [{ role: "user", content: "你好" }], { bones: [] }, new AbortController().signal);
  assert.equal(loopbackPlan.intent, "chat");
  assert.equal(loopbackPlan.references.length, 0);
  const modelAbort = new AbortController();
  globalThis.fetch = async (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
  const pendingModels = listModels(modelSettings, modelAbort.signal); modelAbort.abort();
  await assert.rejects(pendingModels, { name: "AbortError" });
  globalThis.fetch = originalFetch;
  // Use the real animation/export engine without allocating a WebGL renderer.
  const e = Object.create(MotionEngine.prototype);
  e.model = createDemo(); e.wrapper = new T.Group(); e.wrapper.add(e.model); e.modelHeight = 2;
  e.bones = []; e.rest = new Map(); e.objectRest = new Map(); e.clipBase = new Map(); e.motionCache = new Map(); e.characterFrame = new T.Quaternion(); e.poseVersion = 0; e.fingerprint = "test-rig";
  e.model.traverse((o) => {
    e.objectRest.set(o, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
    if (o.isBone) { e.bones.push(o); e.rest.set(o.uuid, { p: o.position.clone(), q: o.quaternion.clone() }); }
  });
  e.originalClips = [new T.AnimationClip("Original", 1, [new T.QuaternionKeyframeTrack("Head.quaternion", [0, 1], [0,0,0,1,0,0,0,1])])];
  const base = { preset: "idle", duration: 2, strength: 1, speed: 1, mirror: false, mapping: autoMap(e.bones.map((b) => b.name)), calibration: defaultCalibration(), keys: [], rootMotion: false, footIK: true, fps: 30 };
  for (const [asset, descriptor] of Object.entries(LIBRARY.clips)) {
    const buffer = fs.readFileSync("public/skeletal-animation/motions/" + descriptor.file);
    e.motionCache.set(asset, new MotionData(descriptor, buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)));
  }
  // Preset loading is local in this test; the bake/retarget/sample paths are real.
  e.preparePreset = async (id) => { assert(PRESETS.some((p) => p.id === id)); };
  e.configure(base); e.useClip(e.originalClips[0]); e.time = 0.35; e.playing = false; e.loop = false;
  const references = await referenceData(e, ["idle", "walk"]);
  assert.equal(references.length, 2);
  assert(references.every((r) => r.tracks.length === 17 && r.times.length === 17 && r.frameCount === 17));
  assert(references.every((r) => r.tracks.every((t) => t.rotations.length === 68 && t.positions.length === 51 && t.fromRestDegrees.length === 51) && r.rootPositions.length === 51));
  const walkLeg = references[1].tracks.find((t) => t.bone === "LeftUpperLeg");
  assert.equal(walkLeg.role, "leftUpperLeg"); assert.equal(walkLeg.part, "左大腿"); assert.equal(walkLeg.region, "左腿");
  assert.equal(references[1].tracks[0].role, "hips");
  assert.equal(references[1].partMotion.find((part) => part.role === "leftUpperLeg").part, "左大腿");
  assert.notDeepEqual(references[0].tracks, references[1].tracks);
  assert.equal(e.activeClip, e.originalClips[0]); assert.equal(e.settings, base); assert.equal(e.time, .35); assert.equal(e.playing, false); assert.equal(e.loop, false);
  const rig = rigContext(e), boneNames = rig.bones.map((b) => b.name);
  assert.equal(rig.units, "model-native; seconds; absolute local xyzw quaternions");
  assert.equal(rig.bones.find((b) => b.name === "LeftLowerLeg").lengthToParentModel, .43);
  assert.equal(rig.bones.find((b) => b.name === "LeftUpperLeg").boneLengthModel, .43);
  assert.equal(rig.bones.find((b) => b.name === "Chest").boneLengthModel, null, "branched bones must describe each segment, not invent one length");
  assert.equal(rig.bones.find((b) => b.name === "LeftFoot").boneLengthModel, null, "terminal bone length is unknown");
  assert(rig.restNodes.some((node) => node.name === e.model.name));
  const head = e.bones.find((b) => b.name === "Head"), currentHead = { p: head.position.clone(), q: head.quaternion.clone() };
  head.position.set(2, 3, 4); head.quaternion.setFromAxisAngle(new T.Vector3(1,0,0), 1);
  const previewScale = e.wrapper.scale.clone(); e.wrapper.scale.setScalar(17);
  const posedRig = rigContext(e);
  assert.deepEqual(posedRig.bones, rig.bones, "playing pose and preview scale must not alter default geometry");
  assert.deepEqual(posedRig.restNodes, rig.restNodes); assert.equal(posedRig.rootLocalHeight, rig.rootLocalHeight);
  head.position.copy(currentHead.p); head.quaternion.copy(currentHead.q); e.wrapper.scale.copy(previewScale);
  const rootRest = e.objectRest.get(e.model), savedRootScale = rootRest.s.clone();
  rootRest.s.set(2,3,4);
  const scaledRig = rigContext(e);
  assert.equal(scaledRig.bones.find((b) => b.name === "LeftLowerLeg").lengthToParentModel, 1.29, "model-space lengths must include non-bone ancestor scale");
  rootRest.s.copy(savedRootScale);
  const headRest = e.objectRest.get(head), savedHeadPosition = headRest.p.clone(); headRest.p.x = .0000001;
  assert.equal(rigContext(e).bones.find((b) => b.name === "Head").position[0], .0000001, "small local units must not round to zero");
  headRest.p.copy(savedHeadPosition);
  const movingReferences = await referenceData(e, ["idle", "sprint"], new AbortController().signal);
  const sprint = movingReferences[1];
  assert.equal(sprint.frameCount, sprint.times.length); assert.equal(sprint.sampling.bakedFPS, 30);
  assert.equal(sprint.times[0], 0); assert.equal(sprint.times.at(-1), sprint.duration);
  assert(sprint.tracks.every((track) => track.positions.length === sprint.times.length * 3));
  assert.deepEqual(sprint.rootPositions, sprint.tracks.find((track) => track.bone === base.mapping.hips).positions);
  assert.equal(sprint.rootMotion.enabled, true); assert.equal(sprint.rootMotion.space, "root-parent-local");
  assert.deepEqual(sprint.rootMotion.displacements.slice(0,3), [0,0,0]);
  assert(Math.hypot(sprint.rootMotion.netDisplacement[0], sprint.rootMotion.netDisplacement[2]) > .01, "references must retain authored horizontal travel instead of stripping it into in-place motion");
  let pathLength = 0;
  for (let i = 3; i < sprint.rootPositions.length; i += 3) pathLength += new T.Vector3().fromArray(sprint.rootPositions, i).distanceTo(new T.Vector3().fromArray(sprint.rootPositions, i - 3));
  assert(Math.abs(pathLength - sprint.rootMotion.pathLength) < 1e-5);
  assert.equal(e.settings, base); assert.equal(e.settings.rootMotion, false, "reference baking must restore the user's original movement setting");
  const value = { name: "AI Nod", duration: 1, loop: false, times: [0, .5, 1], tracks: [{ bone: "Head", rotations: [0,0,0,2,.2,0,0,1.99,0,0,0,-1] }], rootPositions: [] };
  const validated = validateAnimation(value, boneNames, 2, "Hips");
  assert.equal(validated.tracks[0].rotations[3], 1);
  assert.equal(value.tracks[0].rotations[3], 2, "validation must not mutate API output");
  const rounded = validateAnimation({ ...value, times: [-0.00001, .5, 1.0001] }, boneNames, 2, "Hips");
  assert.deepEqual(rounded.times, [0, .5, 1]); assert.equal(rounded.normalization.length, 2);
  const times17 = Array.from({ length: 17 }, (_, i) => i / 16);
  const shortQuats = Array.from({ length: 16 }, (_, i) => new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), i * .04).toArray());
  assert.throws(() => validateAnimation({ name: "Arm", duration: 1, loop: false, times: times17, tracks: [{ bone: "LeftUpperLeg", rotations: shortQuats.flat() }], rootPositions: [] }, boneNames, 2, "Hips"), /LeftUpperLeg 的旋转帧数不匹配：时间轴 17 帧，需要 68 个旋转数值，实际 64 个/);
  const roles = Object.fromEntries(Object.entries(base.mapping).filter(([, name]) => name));
  assert.throws(() => validateAnimation(value, boneNames, 2, "Hips", [0, 0, 0], roles), /Head 是头部，role 必须为 head/);
  const labeled = validateAnimation({ ...value, tracks: [{ ...value.tracks[0], role: "head" }] }, boneNames, 2, "Hips", [0, 0, 0], roles);
  assert.equal(labeled.tracks[0].bone, "Head");
  const missingEndpoints = { ...value, times: [.1, .5, .9], rootPositions: [0,1,0, .5,1,0, 1,1,0] };
  const untouched = JSON.stringify(missingEndpoints);
  const padded = validateAnimation(missingEndpoints, boneNames, 2, "Hips");
  assert.deepEqual(padded.times, [0, .1, .5, .9, 1]);
  assert.equal(padded.tracks[0].rotations.length, 20); assert.equal(padded.rootPositions.length, 15);
  assert.deepEqual(padded.tracks[0].rotations.slice(0, 4), padded.tracks[0].rotations.slice(4, 8));
  assert.deepEqual(padded.tracks[0].rotations.slice(-4), padded.tracks[0].rotations.slice(-8, -4));
  assert.deepEqual(padded.rootPositions.slice(0, 3), [0,1,0]); assert.deepEqual(padded.rootPositions.slice(-3), [1,1,0]);
  assert.equal(JSON.stringify(missingEndpoints), untouched, "timeline repair must not mutate raw AI arrays");
  const denseTimes = Array.from({ length: 131 }, (_, i) => i * 2 / 130);
  const dense = {
    ...value, duration: 2, times: denseTimes,
    tracks: [{ bone: "Head", rotations: denseTimes.flatMap((t) => new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0), t * .3).toArray()) }],
    rootPositions: denseTimes.flatMap((t) => [t, 1, 0]),
  };
  const sampled = validateAnimation(dense, boneNames, 2, "Hips");
  assert.equal(sampled.times.length, 65); assert.equal(sampled.times[0], 0); assert.equal(sampled.times.at(-1), 2);
  assert.equal(sampled.tracks[0].rotations.length, 65 * 4); assert.equal(sampled.rootPositions.length, 65 * 3);
  const sampledClip = animationClip(sampled, "Hips");
  const rotationSampler = sampledClip.tracks[0].createInterpolant(), positionSampler = sampledClip.tracks[1].createInterpolant();
  for (const t of [0, .23, .99, 1.61, 2]) {
    const actual = new T.Quaternion().fromArray(rotationSampler.evaluate(t));
    const expected = new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0), t * .3);
    assert(actual.angleTo(expected) < .001, "dense quaternion sampling must preserve interpolated rotation");
    assert(Math.abs(positionSampler.evaluate(t)[0] - t) < 1e-6, "root position must use the same sampled timeline");
  }
  for (const patch of [
    { duration: NaN }, { times: [0, .5, .5, 1] }, { times: [0, .5] },
    { times: [0, .7, .5] }, { times: [-.2, .5, 1] }, { times: [0, .5, 1.2] },
    { times: [0] }, { times: Array.from({ length: 2050 }, (_, i) => i / 2049) },
    { tracks: [{ bone: "fake", rotations: value.tracks[0].rotations }] },
    { tracks: [value.tracks[0], value.tracks[0]] },
    { tracks: [{ bone: "Head", rotations: [0,0,0,0,0,0,0,1,0,0,0,1] }] },
    { tracks: [{ bone: "Head", rotations: [0,0,0,1] }] },
    { rootPositions: [0,0,0] }, { rootPositions: [100,0,0,100,0,0,100,0,0] },
  ]) assert.throws(() => validateAnimation({ ...value, ...patch }, boneNames, 2, "Hips"), /AI 动画数据无效/);
  assert.throws(() => validateAnimation({ ...value, rootPositions: [0,1,0,0,1,0,0,1,0] }, boneNames, 2), /根骨骼/);
  const clip = animationClip(validated, "Hips");
  e.useClip(clip); e.evaluate(.5);
  assert(e.bones.find((b) => b.name === "Head").quaternion.x > .09);
  assert.equal(e.bones.find((b) => b.name === "LeftLowerLeg").position.y, -.43, "generated rotation must preserve bone lengths");
  // Mock API validates the two separate requests and the actual reference payload.
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body);
    assert.equal(init.headers.Authorization, "Bearer test-key");
    assert.equal(init.targetAddressSpace, undefined);
    assert.equal(body.response_format.json_schema.strict, true);
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(calls.length === 1 ? { intent: "create", message: "参考待机与行走", references: ["idle", "walk"] } : value) } }] });
  };
  const config = { baseUrl: "https://api.openai.com/v1", apiKey: "test-key", model: "gpt-4.1" };
  const history = [{ role: "user", content: "生成点头动画" }], signal = new AbortController().signal;
  const plan = await planMotion(config, history, rig, signal);
  const generated = await generateMotion(config, history, rig, references, null, signal);
  assert.deepEqual(plan.references, ["idle", "walk"]);
  assert.equal(validateAnimation(generated, boneNames, 2, "Hips").name, "AI Nod");
  const sent = JSON.parse(calls[1].messages.at(-1).content);
  assert.deepEqual(sent.motionDataContract, MOTION_DATA_CONTRACT);
  assert(sent.motionDataContract.coordinates.rotation.includes("[x,y,z,w]"));
  assert(sent.motionDataContract.referenceAnimations.tracks.includes("positions[3*i..3*i+2]"));
  assert(sent.referenceAnimations.every((reference) => reference.frameCount === 17 && reference.tracks.every((track) => track.rotations.length === 68 && track.positions.length === 51 && track.fromRestDegrees.length === 51 && track.part && track.region)));
  assert.deepEqual(sent.outputRequirements.bodyParts.find((part) => part.role === "leftUpperLeg"), { role: "leftUpperLeg", part: "左大腿", region: "左腿", bone: "LeftUpperLeg" });
  assert.equal(sent.outputRequirements.frameCount, 17); assert.equal(sent.outputRequirements.rotationsLength, 68);
  const motionSchema = calls[1].response_format.json_schema.schema.properties.animation.anyOf[0];
  assert.equal(motionSchema.properties.times.minItems, 17); assert.equal(motionSchema.properties.times.maxItems, 17);
  assert.equal(motionSchema.properties.tracks.items.properties.rotations.minItems, 68);
  assert.equal(motionSchema.properties.tracks.items.properties.rotations.maxItems, 68);
  assert.equal(motionSchema.properties.tracks.items.required.includes("role"), true);
  assert(motionSchema.properties.tracks.items.properties.role.enum.includes("leftUpperLeg"));
  assert.deepEqual(motionSchema.properties.rootPositions.anyOf.map((branch) => branch.minItems), [0, 51]);
  assert(calls[1].messages.at(-1).content.includes("68"));
  assert(sent.referenceAnimations[1].tracks.length === 17);
  assert(sent.targetRig.bones.length === 17); assert.equal(sent.task, "create"); assert.equal(sent.currentAnimation, null);
  assert.equal(JSON.parse(calls[0].messages.filter((message) => message.role === "user").at(-1).content).userRequest, "生成点头动画");
  const demonstration = demonstrationData(e);
  assert.equal(demonstration.frameCount, 17);
  assert(demonstration.tracks.every((track) => track.rotations.length === 68 && track.part && track.region));
  let revisedBody;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.response_format.json_schema.schema.properties?.intent) return Response.json({ choices: [{ message: { content: JSON.stringify({ intent: "revise", message: "抬高当前演示的手臂", references: ["walk"] }) } }] });
    revisedBody = body;
    const payload = JSON.parse(body.messages.at(-1).content);
    assert.equal(payload.task, "revise"); assert.equal(payload.userRequest, "把手抬高一点");
    assert.equal(payload.currentDemonstration.frameCount, 17); assert.equal(payload.referenceAnimations, undefined);
    return Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
  };
  const revision = await planMotion(config, [{ role: "user", content: "把手抬高一点" }], rig, signal, undefined, { name: demonstration.name, source: "当前演示" });
  assert.equal(revision.intent, "revise"); assert.deepEqual(revision.references, []);
  assert.equal((await generateMotion(config, [{ role: "user", content: "上一轮做过挥手" }, { role: "user", content: "把手抬高一点" }], rig, [], null, signal, undefined, undefined, { demonstration, userRequest: "把手抬高一点" })).name, "AI Nod");
  assert(!JSON.stringify(revisedBody.messages).includes("上一轮做过挥手"));
  const speeds = frameDelta(references[1]);
  assert.equal(speeds.parts.length, references[1].tracks.length);
  assert(speeds.parts.every((part) => part.degreesPerSecond.length === 16));
  const cache = new Map([["walk", references[1]]]);
  let calculations = 0;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body); calculations++;
    if (calculations === 1) {
      assert(!JSON.stringify(body.messages).includes("旧的创建对话"));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ action: "compute", message: "先看角速度", requests: [{ op: "frameDelta", source: "walk", ids: [] }], animation: {} }) } }] });
    }
    const followUp = JSON.parse(body.messages.at(-1).content);
    assert(followUp.localResults[0].parts.length > 0);
    return Response.json({ choices: [{ message: { content: JSON.stringify({ action: "animate", message: "可以生成", requests: [], animation: value }) } }] });
  };
  const produced = await produceMotion(config, [{ role: "user", content: "旧的创建对话" }], rig, [], null, signal, undefined, {
    revision: { demonstration, userRequest: "把手抬高一点" },
    execute: (requests) => localMotionQuery(e, requests, cache, signal),
  });
  assert.equal(produced.name, "AI Nod"); assert.equal(calculations, 2);
  let wrappedRequests = 0;
  const planObject = { intent: "create", message: "使用两个参考", references: ["idle", "walk"] };
  globalThis.fetch = async () => { wrappedRequests++; return Response.json({ choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(planObject)}\n\`\`\`` } }] }); };
  assert.deepEqual((await planMotion(config, history, rig, signal)).references, ["idle", "walk"]);
  assert.equal(wrappedRequests, 1, "complete fenced JSON must not cost another API request");
  const malformed = JSON.stringify(value).slice(0, -8), formatProgress = [];
  let formatRequests = 0;
  globalThis.fetch = async (_url, init) => {
    formatRequests++; const body = JSON.parse(init.body);
    assert(body.messages[0].content.includes('"properties"'), "all compatible providers need the JSON contract in the actual prompt");
    if (formatRequests === 2) {
      assert(body.messages.some((message) => message.role === "assistant" && message.content === malformed));
      assert(body.messages.at(-1).content.includes("不要只补发结尾"));
    }
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: formatRequests === 1 ? malformed : `动画如下：\n${JSON.stringify(value)}` } }] });
  };
  assert.equal(validateAnimation(await generateMotion(config, history, rig, references, null, signal, undefined, (message) => formatProgress.push(message)), boneNames, 2, "Hips").name, "AI Nod");
  assert.equal(formatRequests, 2); assert.equal(formatProgress.length, 1);
  let invalidFormats = 0;
  globalThis.fetch = async () => { invalidFormats++; return Response.json({ choices: [{ message: { content: malformed } }] }); };
  await assert.rejects(generateMotion(config, history, rig, references, null, signal), /动画生成：AI 修正 JSON 格式后仍未能解析/);
  assert.equal(invalidFormats, 2, "invalid JSON must stop after one corrective request");
  const cancelFormat = new AbortController(); let cancelledFormats = 0;
  globalThis.fetch = async () => { cancelledFormats++; cancelFormat.abort(); return Response.json({ choices: [{ message: { content: malformed } }] }); };
  await assert.rejects(generateMotion(config, history, rig, references, null, cancelFormat.signal), { name: "AbortError" });
  assert.equal(cancelledFormats, 1, "cancellation must prevent the corrective request");
  const deepseekConfig = { baseUrl: "https://api.deepseek.com", apiKey: "deepseek-test-key", model: "deepseek-flash" };
  const deepseekCalls = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://api.deepseek.com/v1/chat/completions");
    assert.equal(init.headers.Authorization, "Bearer deepseek-test-key");
    const body = JSON.parse(init.body); deepseekCalls.push(body);
    assert.equal(body.model, "deepseek-flash"); assert.equal(body.response_format.type, "json_object");
    assert.equal(body.max_completion_tokens, undefined); assert.equal(body.response_format.json_schema, undefined);
    assert.equal(body.thinking.type, "disabled"); assert(body.messages[0].content.includes('"properties"'));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(deepseekCalls.length === 1 ? { intent: "create", message: "参考待机与行走", references: ["idle", "walk"] } : value) } }] });
  };
  assert.deepEqual((await planMotion(deepseekConfig, history, rig, signal)).references, ["idle", "walk"]);
  assert.equal(validateAnimation(await generateMotion(deepseekConfig, history, rig, references, null, signal), boneNames, 2, "Hips").name, "AI Nod");
  assert.equal(deepseekCalls[0].max_tokens, 2000); assert.equal(deepseekCalls[1].max_tokens, 16000);
  const badOutput = { ...value, times: [0, .5, 1.2] };
  let repairError;
  try { validateAnimation(badOutput, boneNames, 2, "Hips"); } catch (error) { repairError = error.message; }
  assert(repairError.includes("末帧 1.2"));
  await generateMotion(deepseekConfig, history, rig, references, null, signal, { error: repairError, animation: badOutput });
  const correction = JSON.parse(deepseekCalls[2].messages.at(-1).content).correction;
  assert.equal(correction.validationError, repairError); assert.deepEqual(correction.previousInvalidAnimation, badOutput);
  assert(deepseekCalls[2].messages.some((message) => message.content.includes("恰好 17")));
  assert(correction.instruction.includes("68"));
  const approximateIds = ["idle", "walk", "run", "jump", "wave", "punch"];
  const approximateMessage = "没有完整匹配的预置，将结合移动、重心变化和手臂姿态制作目标动作。";
  let approximatePlanCalls = 0;
  globalThis.fetch = async (_url, init) => {
    approximatePlanCalls++;
    const body = JSON.parse(init.body);
    assert(body.messages.some((message) => message.content.includes("即使没有完全匹配") && message.content.includes("references 由你决定") && message.content.includes("motion-lab-ai-animation")));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ intent: "create", message: approximateMessage, references: approximateIds }) } }] });
  };
  const approximatePlan = await planMotion(deepseekConfig, [{ role: "user", content: "生成目录中没有的骑行迎风动作" }], rig, signal);
  assert.deepEqual(approximatePlan.references, approximateIds); assert.equal(approximatePlanCalls, 1);
  const approximateData = await referenceData(e, approximatePlan.references, signal);
  assert.equal(approximateData.length, 6);
  assert(approximateData.every((reference) => reference.tracks.length === 17 && reference.description && reference.category && reference.mode && reference.sourceClip));
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body), payload = JSON.parse(body.messages.at(-1).content);
    assert.deepEqual(payload.referenceAnimations.map((reference) => reference.id), approximateIds, "all selected references must be uploaded, including references beyond the previous three-item limit");
    assert(payload.referenceAnimations.every((reference) => reference.tracks.every((track) => track.rotations.length === reference.times.length * 4 && track.positions.length === reference.times.length * 3)));
    assert.equal(payload.motionDataContract.format, "motion-lab-ai-animation");
    assert(payload.targetRig.bones.every((bone) => Array.isArray(bone.childSegmentsModel)));
    assert(body.messages.some((message) => message.role === "assistant" && message.content === approximateMessage));
    assert(body.messages.some((message) => message.content.includes("不要对全部四元数求平均")));
    assert(body.messages.some((message) => message.content.includes("与 motionDataContract、outputRequirements 冲突时以合同为准")));
    assert(body.messages.some((message) => message.content.includes("不能拉长或缩短骨段")));
    assert(payload.instruction.includes("不能拉伸骨长"));
    return Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
  };
  await generateMotion(deepseekConfig, [...history, { role: "assistant", content: approximatePlan.message }], rig, approximateData, null, signal);
  for (const initialIds of [[], ["idle"], ["idle", "idle"], PRESETS.slice(0, 7).map((preset) => preset.id)]) {
    let selections = 0;
    globalThis.fetch = async () => {
      selections++;
      return Response.json({ choices: [{ message: { content: JSON.stringify({ intent: "create", message: "由模型决定参考数量", references: initialIds }) } }] });
    };
    assert.deepEqual((await planMotion(deepseekConfig, history, rig, signal)).references, [...new Set(initialIds)]);
    assert.equal(selections, 1, "zero, one, duplicate or seven references are the model's choice");
  }
  const tooManyIds = PRESETS.slice(0, 13).map((preset) => preset.id);
  let narrowed = 0;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body); narrowed++;
    if (narrowed === 2) assert(body.messages.at(-1).content.includes("一次最多采样 12 个") && body.messages.at(-1).content.includes("references=[]"));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ intent: "create", message: "收窄或改为直接生成", references: narrowed === 1 ? tooManyIds : [] }) } }] });
  };
  assert.deepEqual((await planMotion(deepseekConfig, history, rig, signal)).references, []);
  assert.equal(narrowed, 2, "more than twelve references may be narrowed once, including down to none");
  let invalidSelections = 0;
  globalThis.fetch = async () => { invalidSelections++; return Response.json({ choices: [{ message: { content: JSON.stringify({ intent: "create", message: "仍然太多", references: tooManyIds }) } }] }); };
  await assert.rejects(planMotion(deepseekConfig, history, rig, signal), /一次最多选择 12 个预置动作/);
  assert.equal(invalidSelections, 2, "reselection must stop after one retry");
  globalThis.fetch = async (_url, init) => {
    const payload = JSON.parse(JSON.parse(init.body).messages.at(-1).content);
    assert.deepEqual(payload.referenceAnimations, []);
    assert(payload.instruction.includes("不参考动作库"));
    return Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
  };
  await generateMotion(deepseekConfig, history, rig, [], null, signal);
  let ordinaryChatCalls = 0;
  globalThis.fetch = async () => { ordinaryChatCalls++; return Response.json({ choices: [{ message: { content: JSON.stringify({ intent: "chat", message: "这是一个动画概念问题", references: [] }) } }] }); };
  assert.deepEqual((await planMotion(deepseekConfig, [{ role: "user", content: "什么是四元数？" }], rig, signal)).references, []);
  assert.equal(ordinaryChatCalls, 1, "ordinary questions must not request reference data");
  let failedRequests = 0;
  globalThis.fetch = async (url) => {
    failedRequests++; assert.equal(url, "https://api.deepseek.com/v1/chat/completions");
    return Response.json({ error: { message: "You have no credits remaining. https://platform.openai.com/settings/organization/billing/" } }, { status: 429 });
  };
  await assert.rejects(planMotion(deepseekConfig, history, rig, signal), (error) => error.message.includes("请求地址：https://api.deepseek.com/v1/chat/completions") && error.message.includes("不一致") && error.message.includes("不能据此判断"));
  assert.equal(failedRequests, 1, "DeepSeek errors must never trigger a fallback to OpenAI");
  globalThis.fetch = async () => Response.json({ error: { message: "Insufficient Balance" } }, { status: 402 });
  await assert.rejects(planMotion(deepseekConfig, history, rig, signal), /DeepSeek 平台/);
  globalThis.fetch = async () => Response.json({ error: { message: "Rate Limit Reached" } }, { status: 429 });
  await assert.rejects(planMotion(deepseekConfig, history, rig, signal), /请求频率或并发限制/);
  globalThis.fetch = async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: "   " } }] });
  await assert.rejects(planMotion(deepseekConfig, history, rig, signal), /空的 JSON/);
  globalThis.fetch = async () => Response.json({ choices: [{ finish_reason: "length", message: { content: "{}" } }] });
  await assert.rejects(planMotion(config, history, rig, signal), /长度上限/);
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(planMotion(config, history, rig, signal), /跨域/);
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: JSON.stringify({ intent: "create", message: "x", references: ["invented"] }) } }] });
  await assert.rejects(planMotion(config, history, rig, signal), /无效的动作任务/);
  const cancelled = new AbortController(); cancelled.abort();
  await assert.rejects(referenceData(e, ["idle"], cancelled.signal));
  globalThis.fetch = originalFetch;
  // GLTFExporter relies on browser FileReader; a Blob-backed shim is enough here.
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { blob.arrayBuffer().then((result) => { this.result = result; this.onloadend?.(); }); }
    readAsDataURL(blob) { blob.arrayBuffer().then((result) => { this.result = `data:${blob.type};base64,${Buffer.from(result).toString("base64")}`; this.onloadend?.(); }); }
  };
  const glb = await e.export([clip], true);
  const view = new DataView(glb); assert.equal(view.getUint32(0, true), 0x46546c67);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, view.getUint32(12, true))).trim());
  assert.equal(json.animations.length, 2); assert.equal(json.animations[0].name, "Original"); assert.equal(json.animations[1].name, "AI Nod");
  assert.equal(json.animations[1].extras.motionLab.source, "AI Motion Lab"); assert(json.skins.length);
  const movingData = validateAnimation({ ...value, name: "AI Move", rootPositions: [0,1.02,0, .5,1.02,0, 1,1.02,0] }, boneNames, 2, "Hips");
  const movingClip = animationClip(movingData, "Hips");
  const combined = await e.export([clip, movingClip], true);
  const parsed = await new GLTFLoader().parseAsync(combined, "");
  assert.deepEqual(parsed.animations.map((c) => c.name), ["Original", "AI Nod", "AI Move"]);
  const parsedMove = parsed.animations[2], hipsTrack = parsedMove.tracks.find((track) => track.name === "Hips.position");
  assert(hipsTrack); assert.equal(hipsTrack.values.at(-3), 1);
  const mixer = new T.AnimationMixer(parsed.scene); mixer.clipAction(parsedMove).play(); mixer.setTime(.5);
  assert(Math.abs(parsed.scene.getObjectByName("Hips").position.x - .5) < 1e-6, "new root movement must remain playable after being appended to and reimported from GLB");
  assert(parsed.scene.getObjectByName("Head").quaternion.x > .09);
  mixer.stopAllAction(); mixer.uncacheRoot(parsed.scene);
  // Actual HTTP proxy, with a fake upstream. Covers CORS preflight and token auth.
  assert.throws(() => createMotionProxy({ apiKey: "server-secret", accessToken: "" }), /MOTION_PROXY_TOKEN/);
  let upstreamCall;
  proxy = createMotionProxy({ origins: ["https://5163.xyz"], apiKey: "server-secret", accessToken: "proxy-token", fetchImpl: async (url, init) => { upstreamCall = { url, init }; return Response.json(url.endsWith("/models") ? { data: [{ id: "test-model" }] } : { choices: [] }); } });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${proxy.address().port}/v1/chat/completions`;
  const preflight = await fetch(url, { method: "OPTIONS", headers: { Origin: "https://5163.xyz", "Access-Control-Request-Headers": "authorization,content-type" } });
  assert.equal(preflight.status, 204); assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "https://5163.xyz");
  assert.equal((await fetch(url, { headers: { Origin: "https://evil.example" } })).status, 403);
  const post = (token, body) => fetch(url, { method: "POST", headers: { Origin: "https://5163.xyz", Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  assert.equal((await post("wrong", {})).status, 401);
  assert.equal((await post("proxy-token", "{" )).status, 400);
  assert.equal((await post("proxy-token", { model: "gpt-4.1", messages: history, max_completion_tokens: 100000, upstream: "https://evil.example" })).status, 200);
  assert.equal(upstreamCall.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(upstreamCall.init.headers.Authorization, "Bearer server-secret");
  assert.equal(JSON.parse(upstreamCall.init.body).max_completion_tokens, 16000);
  const modelUrl = url.replace("/chat/completions", "/models");
  const modelsPreflight = await fetch(modelUrl, { method: "OPTIONS", headers: { Origin: "https://5163.xyz", "Access-Control-Request-Method": "GET" } });
  assert.equal(modelsPreflight.status, 204); assert(modelsPreflight.headers.get("Access-Control-Allow-Methods").includes("GET"));
  assert.equal((await fetch(modelUrl)).status, 401);
  const modelResponse = await fetch(modelUrl, { headers: { Origin: "https://5163.xyz", Authorization: "Bearer proxy-token" } });
  assert.equal(modelResponse.status, 200); assert.deepEqual(await modelResponse.json(), { data: [{ id: "test-model" }] });
  assert.equal(upstreamCall.url, "https://api.openai.com/v1/models"); assert.equal(upstreamCall.init.method, "GET");
  assert.equal(upstreamCall.init.headers.Authorization, "Bearer server-secret"); assert.equal(upstreamCall.init.body, undefined);
  assert.equal((await fetch(modelUrl, { method: "POST", headers: { Authorization: "Bearer proxy-token" } })).status, 405);
  assert.equal((await fetch(modelUrl + "/other", { headers: { Authorization: "Bearer proxy-token" } })).status, 404);
  assert.equal((await post("proxy-token", " ".repeat(2 * 1024 * 1024 + 1))).status, 413);
  const traced = [];
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: JSON.stringify({ intent: "chat", message: "好", references: [] }) } }] });
  await planMotion(config, [{ role: "user", content: "看请求" }], rig, signal, undefined, undefined, (exchange) => traced.push(exchange));
  assert.equal(traced.length, 1);
  assert.equal(traced[0].url, "https://api.openai.com/v1/chat/completions");
  assert(traced[0].request.includes("看请求"));
  assert(traced[0].response.includes("好"));
  console.log("PASS: core-data protocol, rest geometry/ancestor scales, authored root trajectories, position/quaternion sampling, GLB append/reimport playback, timeline correction, provider protocols and proxy checks.");
} finally {
  globalThis.fetch = originalFetch;
  if (proxy) { proxy.closeAllConnections(); await new Promise((resolve) => proxy.close(resolve)); }
  fs.rmSync(temporary, { recursive: true, force: true });
}
