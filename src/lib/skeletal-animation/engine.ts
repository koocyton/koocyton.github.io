import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { createDemo } from "./demo";
import { loadMotion, type MotionData } from "./motion-data";
import { HumanoidRetargeter } from "./retarget";
import {
  analyzeRig,
  characterFrame,
  defaultCalibration,
  readCalibrationDocument,
  applyPoseOffsets,
  type RigCalibration,
  type RigAnalysis,
  type CalibrationDocument,
} from "./calibration";
import {
  autoMap,
  PRESETS,
  type Mapping,
  type MotionSettings,
  type PoseKey,
} from "./presets";

type Rest = { q: THREE.Quaternion; p: THREE.Vector3 };
export type ModelInfo = {
  name: string;
  bones: { id: string; name: string; depth: number }[];
  mapping: Mapping;
  analysis: RigAnalysis;
  calibration: RigCalibration;
  embeddedCalibration?: CalibrationDocument;
  meshes: number;
  vertices: number;
  originalClips: { id: string; name: string; duration: number }[];
};
export type GameMetadata = {
  name: string;
  duration: number;
  fps: number;
  loop: boolean;
  endBehavior: string;
  rootMotion: boolean;
  source?: string;
  sourceClip?: string;
  license?: string;
  sourceUrl?: string;
  mode?: "loop" | "once" | "hold";
  rootMotionBone?: string;
  events: { name: string; time: number }[];
};
export type GameClip = THREE.AnimationClip & { gameMetadata?: GameMetadata };
export type SavedClip = { id: string; name: string; clip: THREE.AnimationClip };
export class MotionEngine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, 1, 0.01, 1000);
  controls: OrbitControls;
  model: THREE.Group | null = null;
  wrapper = new THREE.Group();
  bones: THREE.Bone[] = [];
  rest = new Map<string, Rest>();
  private objectRest = new Map<
    THREE.Object3D,
    {
      p: THREE.Vector3;
      q: THREE.Quaternion;
      s: THREE.Vector3;
      morph?: number[];
    }
  >();
  private clipBase = new Map<string, THREE.Quaternion>();
  originalClips: THREE.AnimationClip[] = [];
  helper: THREE.SkeletonHelper | null = null;
  grid: THREE.GridHelper;
  settings: MotionSettings | null = null;
  activeClip: THREE.AnimationClip | null = null;
  mixer: THREE.AnimationMixer | null = null;
  action: THREE.AnimationAction | null = null;
  playing = true;
  loop = true;
  time = 0;
  duration = 4;
  modelHeight = 2;
  onTime?: (time: number, playing: boolean) => void;
  private frame = 0;
  private observer: ResizeObserver;
  private draco: DRACOLoader;
  private disposed = false;
  private environment: THREE.WebGLRenderTarget;
  private requestId = 0;
  private selection = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xc1f17c, depthTest: false }),
  );
  private selected = "";
  private motionCache = new Map<string, MotionData>();
  private retargeter: HumanoidRetargeter | null = null;
  private calibrationPreview = false;
  private poseVersion = 0;
  private fingerprint = "";
  private characterFrame = new THREE.Quaternion();

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.35;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.65;
    room.dispose();
    pmrem.dispose();
    this.renderer.domElement.setAttribute(
      "aria-label",
      "三维模型视窗，可拖动旋转、滚轮缩放",
    );
    host.appendChild(this.renderer.domElement);
    this.camera.position.set(3.1, 2.1, 4.7);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 20;
    this.scene.add(new THREE.HemisphereLight(0xc8e2f3, 0x3a4446, 2.5));
    const key = new THREE.DirectionalLight(0xfff5e9, 4);
    key.position.set(3, 6, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.normalBias = 0.025;
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xb6efca, 3);
    rim.position.set(-3, 3, -2);
    this.scene.add(rim);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.ShadowMaterial({ opacity: 0.24 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.015;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.grid = new THREE.GridHelper(20, 80, 0x56635a, 0x36413e);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.4;
    this.grid.position.y = -0.01;
    this.scene.add(this.grid, this.wrapper);
    this.selection.visible = false;
    this.selection.renderOrder = 10;
    this.scene.add(this.selection);
    this.draco = new DRACOLoader().setDecoderPath("/skeletal-animation/draco/");
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    let last = performance.now(),
      emitted = 0;
    let lastPoseTime = Number.NaN;
    let lastPoseSettings: MotionSettings | null = null;
    let lastPoseClip: THREE.AnimationClip | null = null;
    let lastPoseVersion = -1;
    const tick = (now: number) => {
      if (this.disposed) return;
      const dt = Math.max(0, Math.min((now - last) / 1000, 0.25));
      last = now;
      if (this.playing) {
        this.time += dt * (this.settings?.speed ?? 1);
        if (this.time > this.duration) {
          if (this.loop) this.time %= this.duration;
          else {
            this.time = this.duration;
            this.playing = false;
          }
        }
      }
      if (
        this.time !== lastPoseTime ||
        this.settings !== lastPoseSettings ||
        this.activeClip !== lastPoseClip ||
        this.poseVersion !== lastPoseVersion
      ) {
        this.evaluate(this.time);
        lastPoseTime = this.time;
        lastPoseSettings = this.settings;
        lastPoseClip = this.activeClip;
        lastPoseVersion = this.poseVersion;
      }
      if (this.selected) {
        const b = this.bones.find((b) => b.uuid === this.selected);
        if (b) b.getWorldPosition(this.selection.position);
      }
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      if (now - emitted > 65) {
        this.onTime?.(this.time, this.playing);
        emitted = now;
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }
  private resize() {
    const { width, height } = this.host.getBoundingClientRect();
    this.renderer.setSize(width, height);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }
  demo() {
    ++this.requestId;
    return this.install(createDemo(), [], "MOTION Unit · 示例角色");
  }
  async load(file: File): Promise<ModelInfo> {
    const request = ++this.requestId;
    if (!/\.glb$/i.test(file.name))
      throw new Error("请选择 .glb 格式的模型文件。");
    if (file.size > 100 * 1024 * 1024)
      throw new Error("模型超过 100 MB，请先压缩纹理或简化网格。");
    const data = await file.arrayBuffer();
    const loader = new GLTFLoader(new THREE.LoadingManager())
      .setDRACOLoader(this.draco)
      .setMeshoptDecoder(MeshoptDecoder);
    // GLB imports stay local; reject external resource requests from the container.
    loader.manager.setURLModifier((url) => {
      if (/^(data:|blob:)/.test(url)) return url;
      throw new Error("模型引用了外部资源，请导出为包含纹理的独立 GLB。");
    });
    const gltf = await loader.parseAsync(data, "");
    if (this.disposed || request !== this.requestId) {
      this.disposeObject(gltf.scene);
      throw new Error("加载已取消");
    }
    gltf.animations.forEach((clip, i) => {
      const metadata = gltf.parser.json.animations?.[i]?.extras?.motionLab;
      if (metadata) (clip as GameClip).gameMetadata = metadata;
    });
    return this.install(gltf.scene, gltf.animations, file.name);
  }
  private install(
    model: THREE.Group,
    animations: THREE.AnimationClip[],
    name: string,
  ): ModelInfo {
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    if (
      box.isEmpty() ||
      !Number.isFinite(size.length()) ||
      size.length() < 1e-8
    ) {
      this.disposeObject(model);
      throw new Error("模型没有可显示的网格。");
    }
    this.mixer?.stopAllAction();
    this.mixer?.uncacheRoot(this.model!);
    this.mixer = null;
    this.action = null;
    this.activeClip = null;
    if (this.helper) {
      this.scene.remove(this.helper);
      this.helper.dispose();
    }
    if (this.model) {
      this.wrapper.remove(this.model);
      this.disposeObject(this.model);
    }
    this.model = model;
    this.originalClips = animations;
    this.bones = [];
    this.rest.clear();
    this.objectRest.clear();
    this.clipBase.clear();
    this.settings = null;
    this.retargeter = null;
    this.wrapper.position.set(0, 0, 0);
    this.wrapper.scale.setScalar(1);
    this.wrapper.add(model);
    model.updateMatrixWorld(true);
    let meshes = 0,
      vertices = 0;
    const attributes = new Set<
      THREE.BufferAttribute | THREE.InterleavedBufferAttribute
    >();
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.push(o as THREE.Bone);
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        meshes++;
        const position = m.geometry.getAttribute("position");
        if (position && !attributes.has(position)) {
          vertices += position.count;
          attributes.add(position);
        }
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    const used = new Set<string>();
    // Unique track-safe names make clips portable after GLTFExporter assigns node indices.
    this.bones.forEach((b, i) => {
      const base = THREE.PropertyBinding.sanitizeNodeName(
        b.name || `Bone_${i}`,
      );
      let name = base;
      let n = 1;
      while (used.has(name)) name = `${base}_${n++}`;
      if (name !== b.name) {
        const old = b.name;
        for (const clip of animations)
          for (const track of clip.tracks)
            if (track.name.startsWith(old + "."))
              track.name = name + track.name.slice(old.length);
        b.name = name;
      }
      used.add(name);
    });
    model.traverse((o) =>
      this.objectRest.set(o, {
        p: o.position.clone(),
        q: o.quaternion.clone(),
        s: o.scale.clone(),
        morph: (o as THREE.Mesh).morphTargetInfluences?.slice(),
      }),
    );
    this.modelHeight = size.y || size.length();
    const scale = 2 / Math.max(size.y, size.x * 0.65, size.z * 0.65, 0.001);
    this.wrapper.scale.setScalar(scale);
    this.wrapper.position.set(
      -center.x * scale,
      -box.min.y * scale,
      -center.z * scale,
    );
    this.wrapper.updateMatrixWorld(true);
    for (const b of this.bones)
      this.rest.set(b.uuid, { q: b.quaternion.clone(), p: b.position.clone() });
    const analysis = analyzeRig(
      model,
      this.bones,
      undefined,
      defaultCalibration(),
      this.wrapper.scale.x,
      this.modelHeight * this.wrapper.scale.x,
    );
    const mapping = analysis.mapping;
    this.fingerprint = analysis.fingerprint;
    let embeddedCalibration: CalibrationDocument | undefined;
    model.traverse((o) => {
      if (!embeddedCalibration && o.userData.motionLab?.calibration) {
        try {
          const doc = readCalibrationDocument(
            o.userData.motionLab.calibration,
            this.bones.map((b) => b.name),
          );
          if (doc.fingerprint === analysis.fingerprint)
            embeddedCalibration = doc;
        } catch {
          /* A malformed optional profile must not prevent model import. */
        }
      }
    });
    const profile = defaultCalibration(name.replace(/\.glb$/i, ""));
    this.calibrationPreview = false;
    this.poseVersion++;
    this.characterFrame.copy(characterFrame(this.bones, mapping, profile));
    this.helper = new THREE.SkeletonHelper(model);
    this.helper.visible = false;
    (this.helper.material as THREE.LineBasicMaterial).depthTest = false;
    this.helper.renderOrder = 9;
    this.scene.add(this.helper);
    this.time = 0;
    this.playing = true;
    this.selected = "";
    this.selection.visible = false;
    this.focus();
    return {
      name,
      bones: this.bones.map((b) => {
        let depth = 0,
          p = b.parent;
        while (p && p !== model) {
          if ((p as THREE.Bone).isBone) depth++;
          p = p.parent;
        }
        return { id: b.uuid, name: b.name, depth };
      }),
      mapping,
      analysis,
      calibration: profile,
      embeddedCalibration,
      meshes,
      vertices,
      originalClips: animations.map((c) => ({
        id: c.uuid,
        name: c.name || "未命名动作",
        duration: c.duration,
      })),
    };
  }
  async preparePreset(id: string) {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) throw Error("未找到动作预设。");
    if (preset.id === "rest") return;
    const data = await loadMotion(preset.asset);
    this.motionCache.set(preset.asset, data);
    if (id === "squat") {
      const idle = PRESETS.find((p) => p.id === "idle")!;
      this.motionCache.set(idle.asset, await loadMotion(idle.asset));
    }
  }
  configure(settings: MotionSettings) {
    const mappingChanged =
      JSON.stringify(this.settings?.mapping) !==
        JSON.stringify(settings.mapping) ||
      this.settings?.calibration?.forward !== settings.calibration?.forward ||
      this.settings?.calibration?.yaw !== settings.calibration?.yaw;
    this.settings = settings;
    if (mappingChanged) {
      const previous = [...this.objectRest.keys()].map((o) => ({
        o,
        p: o.position.clone(),
        q: o.quaternion.clone(),
        s: o.scale.clone(),
        morph: (o as THREE.Mesh).morphTargetInfluences?.slice(),
      }));
      this.restoreObjects();
      this.model?.updateMatrixWorld(true);
      this.characterFrame.copy(
        characterFrame(this.bones, settings.mapping, settings.calibration),
      );
      this.retargeter = this.model
        ? new HumanoidRetargeter(
            this.model,
            this.bones,
            settings.mapping,
            this.characterFrame,
            this.modelHeight * this.wrapper.scale.x,
          )
        : null;
      for (const { o, p, q, s, morph } of previous) {
        o.position.copy(p);
        o.quaternion.copy(q);
        o.scale.copy(s);
        if (morph) (o as THREE.Mesh).morphTargetInfluences = morph;
      }
      this.model?.updateMatrixWorld(true);
    }
    if (!this.activeClip) this.duration = settings.duration;
    this.time = Math.min(this.time, this.duration);
  }
  analyze(mapping: Mapping, profile?: RigCalibration): RigAnalysis {
    if (!this.model) throw Error("请先导入角色。");
    const previous = [...this.objectRest.keys()].map((o) => ({
      o,
      p: o.position.clone(),
      q: o.quaternion.clone(),
      s: o.scale.clone(),
      morph: (o as THREE.Mesh).morphTargetInfluences?.slice(),
    }));
    try {
      this.restoreObjects();
      this.model.updateMatrixWorld(true);
      return analyzeRig(
        this.model,
        this.bones,
        mapping,
        profile,
        this.wrapper.scale.x,
        this.modelHeight * this.wrapper.scale.x,
      );
    } finally {
      for (const { o, p, q, s, morph } of previous) {
        o.position.copy(p);
        o.quaternion.copy(q);
        o.scale.copy(s);
        if (morph) (o as THREE.Mesh).morphTargetInfluences = morph;
      }
      this.model.updateMatrixWorld(true);
    }
  }
  setCalibrationPreview(bindPose: boolean) {
    this.calibrationPreview = bindPose;
    this.poseVersion++;
  }
  /** Imported default transforms, independent of the currently displayed pose. */
  restTransform(object: THREE.Object3D) {
    const rest = this.objectRest.get(object);
    return {
      position: (rest?.p ?? object.position).toArray(),
      rotation: (rest?.q ?? object.quaternion).toArray(),
      scale: (rest?.s ?? object.scale).toArray(),
    };
  }
  calibrationDocument(): CalibrationDocument {
    return {
      version: 1,
      kind: "motion-lab-calibration",
      fingerprint: this.fingerprint,
      mapping: { ...this.settings?.mapping },
      calibration: this.settings?.calibration ?? defaultCalibration(),
    };
  }
  useClip(clip: THREE.AnimationClip | null) {
    this.mixer?.stopAllAction();
    if (this.model) this.mixer?.uncacheRoot(this.model);
    this.activeClip = clip;
    if (clip) this.loop = (clip as GameClip).gameMetadata?.loop ?? true;
    this.mixer =
      clip && this.model ? new THREE.AnimationMixer(this.model) : null;
    this.clipBase.clear();
    this.restoreObjects();
    this.action = clip && this.mixer ? this.mixer.clipAction(clip) : null;
    this.action?.setLoop(THREE.LoopOnce, 1);
    if (this.action) {
      this.action.clampWhenFinished = true;
      this.action.play();
    }
    this.duration = clip?.duration || this.settings?.duration || 4;
    this.time = 0;
  }
  private keyRotation(
    keys: PoseKey[],
    bone: string,
    time: number,
    duration: number,
  ) {
    const points = keys
      .filter((k) => k.bone === bone)
      .sort((a, b) => a.time - b.time);
    if (!points.length) return new THREE.Quaternion();
    const first = points[0],
      last = points[points.length - 1];
    const zero: PoseKey = { id: "", bone, time: 0, rotation: [0, 0, 0] };
    const end = { ...zero, time: duration };
    const a = [...points].reverse().find((k) => k.time <= time) ?? zero;
    const b = points.find((k) => k.time > time) ?? end;
    if (time <= first.time && first.time === 0)
      return this.eulerQ(first.rotation);
    if (time >= last.time && last.time >= duration)
      return this.eulerQ(last.rotation);
    return this.eulerQ(a.rotation).slerp(
      this.eulerQ(b.rotation),
      Math.max(
        0,
        Math.min(1, (time - a.time) / Math.max(0.0001, b.time - a.time)),
      ),
    );
  }
  private eulerQ(rotation: [number, number, number]) {
    return new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        ...(rotation.map(THREE.MathUtils.degToRad) as [number, number, number]),
      ),
    );
  }
  private restoreObjects() {
    for (const [o, r] of this.objectRest) {
      o.position.copy(r.p);
      o.quaternion.copy(r.q);
      o.scale.copy(r.s);
      if (r.morph) (o as THREE.Mesh).morphTargetInfluences = r.morph.slice();
    }
  }
  evaluate(time: number) {
    if (!this.model || !this.settings) return;
    if (this.calibrationPreview) {
      this.restoreObjects();
      this.model.updateMatrixWorld(true);
      const profile = this.settings.calibration,
        hip = this.bones.find((b) => b.name === this.settings?.mapping.hips);
      if (hip?.parent && profile?.groundOffset) {
        const pos = hip
          .getWorldPosition(new THREE.Vector3())
          .add(
            new THREE.Vector3(
              0,
              profile.groundOffset * this.modelHeight * this.wrapper.scale.x,
              0,
            ),
          );
        hip.position.copy(hip.parent.worldToLocal(pos));
      }
      applyPoseOffsets(this.bones, this.settings.mapping, profile);
      this.model.updateMatrixWorld(true);
      return;
    }
    if (this.mixer) {
      // Remove only the previous additive edit. Mixer caches unchanged properties,
      // so resetting every node to bind pose here would erase paused animations.
      for (const b of this.bones)
        b.quaternion.copy(
          this.clipBase.get(b.uuid) ?? this.rest.get(b.uuid)!.q,
        );
      this.action?.reset().play();
      this.mixer.setTime(time);
      for (const b of this.bones)
        this.clipBase.set(b.uuid, b.quaternion.clone());
    } else {
      this.restoreObjects();
      const preset = PRESETS.find((p) => p.id === this.settings!.preset);
      const data = preset && this.motionCache.get(preset.asset);
      if (preset?.id !== "rest" && data)
        this.retargeter?.apply(
          data,
          time / this.duration,
          this.settings,
          this.motionCache.get(PRESETS.find((p) => p.id === "idle")!.asset),
        );
    }
    for (const b of this.bones)
      b.quaternion.multiply(
        this.keyRotation(this.settings.keys, b.name, time, this.duration),
      );
    this.model.updateMatrixWorld(true);
  }
  bake(name: string): THREE.AnimationClip {
    if (this.calibrationPreview) throw Error("请先完成角色校准，再制作动画。");
    if (!this.model || !this.bones.length || !this.settings)
      throw new Error("模型需要已有骨骼，才能生成动画。");
    const preset = PRESETS.find((p) => p.id === this.settings!.preset);
    if (
      !this.activeClip &&
      preset?.id !== "rest" &&
      !this.motionCache.has(preset!.asset)
    )
      throw Error("动作还在加载，请稍后再导出。");
    const count = Math.max(
      2,
      Math.ceil((this.duration / this.settings.speed) * this.settings.fps),
    );
    const times = Array.from(
      { length: count + 1 },
      (_, i) => ((i / count) * this.duration) / this.settings!.speed,
    );
    const rotations = this.bones.map(() => [] as number[]),
      positions = this.bones.map(() => [] as number[]);
    for (let i = 0; i <= count; i++) {
      this.evaluate((i / count) * this.duration);
      this.bones.forEach((b, j) => {
        b.quaternion.toArray(rotations[j], rotations[j].length);
        b.position.toArray(positions[j], positions[j].length);
      });
    }
    const boneTracks = new Set(
      this.bones.flatMap((b) => [`${b.name}.quaternion`, `${b.name}.position`]),
    );
    const tracks: THREE.KeyframeTrack[] = this.activeClip
      ? this.activeClip.tracks
          .filter((t) => !boneTracks.has(t.name))
          .map((t) => {
            const copy = t.clone();
            copy.scale(1 / this.settings!.speed);
            return copy;
          })
      : [];
    this.bones.forEach((b, i) => {
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${b.name}.quaternion`,
          times,
          rotations[i],
        ),
        new THREE.VectorKeyframeTrack(
          `${b.name}.position`,
          times,
          positions[i],
        ),
      );
    });
    this.evaluate(this.time);
    const clip = new THREE.AnimationClip(
      name,
      this.duration / this.settings.speed,
      tracks,
    ).optimize();
    const previous =
      this.activeClip && (this.activeClip as GameClip).gameMetadata;
    (clip as GameClip).gameMetadata = {
      name,
      duration: clip.duration,
      fps: this.settings.fps,
      loop: this.activeClip
        ? (previous?.loop ?? this.loop)
        : preset?.mode === "loop",
      mode: this.activeClip
        ? (previous?.mode ?? (this.loop ? "loop" : "once"))
        : preset?.mode,
      rootMotionBone: this.activeClip
        ? previous?.rootMotionBone
        : this.settings.mapping.hips,
      license: this.activeClip ? previous?.license : "CC0-1.0",
      sourceUrl: this.activeClip
        ? previous?.sourceUrl
        : preset?.pack === "kaykit"
          ? "https://kaylousberg.itch.io/kaykit-character-animations"
          : preset?.pack === "ual2"
            ? "https://quaternius.itch.io/universal-animation-library-2"
            : "https://quaternius.itch.io/universal-animation-library",
      endBehavior: this.activeClip
        ? (previous?.endBehavior ?? "hold")
        : preset?.mode === "loop"
          ? "repeat"
          : preset?.mode === "hold"
            ? "hold"
            : "transition",
      rootMotion: this.activeClip
        ? (previous?.rootMotion ?? this.settings.rootMotion)
        : this.settings.rootMotion,
      source: this.activeClip
        ? (previous?.source ?? "Imported")
        : preset?.source,
      sourceClip: this.activeClip
        ? (previous?.sourceClip ?? this.activeClip.name)
        : preset?.clip,
      events: !this.activeClip
        ? (preset?.events ?? []).map((e) => ({
            name: e.name,
            time: (this.settings!.eventPhase ?? e.at) * clip.duration,
          }))
        : (previous?.events ?? []).map((event) => ({
            ...event,
            time: (event.time * clip.duration) / this.activeClip!.duration,
          })),
    };
    return clip;
  }
  async export(
    clips: THREE.AnimationClip[],
    includeOriginal: boolean,
  ): Promise<ArrayBuffer> {
    if (!this.model) throw new Error("请先导入模型。");
    const current = this.time;
    // Export an isolated clone at bind pose; playback never leaks into exported defaults.
    const copy = clone(this.model);
    const originals: THREE.Object3D[] = [];
    const copies: THREE.Object3D[] = [];
    this.model.traverse((o) => originals.push(o));
    copy.traverse((o) => copies.push(o));
    copies.forEach((o, i) => {
      const r = this.objectRest.get(originals[i]);
      if (r) {
        o.quaternion.copy(r.q);
        o.position.copy(r.p);
        o.scale.copy(r.s);
        if (r.morph) (o as THREE.Mesh).morphTargetInfluences = r.morph.slice();
      }
    });
    copy.updateMatrixWorld(true);
    const all = [...(includeOriginal ? this.originalClips : []), ...clips];
    const names = new Set<string>();
    const animations = all.map((c) => {
      const clip = c.clone() as GameClip;
      clip.gameMetadata = (c as GameClip).gameMetadata;
      let name = clip.name || "Animation",
        i = 2;
      while (names.has(name)) name = `${clip.name}_${i++}`;
      clip.name = name;
      names.add(name);
      return clip;
    });
    try {
      const metadata = animations.map((clip, i) => ({
        ...(clip as GameClip).gameMetadata,
        name: clip.name,
        index: i,
      }));
      copy.userData.motionLab = {
        version: 2,
        coordinateSystem: "glTF",
        boneMap: this.settings?.mapping,
        calibration: this.calibrationDocument(),
        clips: metadata,
      };
      const exporter = new GLTFExporter().register((writer) => ({
        afterParse: () => {
          const json = (
            writer as unknown as {
              json: { animations?: { extras?: unknown }[] };
            }
          ).json;
          json.animations?.forEach((a, i) => {
            if ((animations[i] as GameClip).gameMetadata)
              a.extras = { motionLab: metadata[i] };
          });
        },
      }));
      const data = await exporter.parseAsync(copy, {
        binary: true,
        animations,
        onlyVisible: false,
      });
      if (!(data instanceof ArrayBuffer)) throw new Error("GLB 导出失败");
      return data;
    } finally {
      this.evaluate(current);
    }
  }
  focus(view: "perspective" | "front" | "side" = "perspective") {
    this.controls.target.set(0, 1, 0);
    this.camera.position.set(
      ...((view === "front"
        ? [0, 1.1, 5.6]
        : view === "side"
          ? [5.6, 1.1, 0]
          : [3.1, 2.1, 4.7]) as [number, number, number]),
    );
    this.camera.position.applyQuaternion(this.characterFrame);
    this.controls.update();
  }
  select(id: string) {
    this.selected = id;
    this.selection.visible = Boolean(id);
    const radius = Math.max(
      0.045,
      this.modelHeight * this.wrapper.scale.x * 0.03,
    );
    this.selection.scale.setScalar(radius / 0.018);
  }
  /** Nearest joint under a viewport click. Empty when the click misses every bone. */
  pickBone(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || !this.bones.length) return "";
    const px = clientX - rect.left,
      py = clientY - rect.top;
    let best = "",
      bestDistance = 28 ** 2,
      bestDepth = Infinity;
    for (const bone of this.bones) {
      const projected = bone
        .getWorldPosition(new THREE.Vector3())
        .project(this.camera);
      if (projected.z < -1 || projected.z > 1) continue;
      const x = (projected.x * 0.5 + 0.5) * rect.width,
        y = (-projected.y * 0.5 + 0.5) * rect.height,
        distance = (x - px) ** 2 + (y - py) ** 2;
      if (
        distance <= 28 ** 2 &&
        (distance < bestDistance - 36 ||
          (Math.abs(distance - bestDistance) <= 36 && projected.z < bestDepth))
      ) {
        best = bone.uuid;
        bestDistance = distance;
        bestDepth = projected.z;
      }
    }
    return best;
  }
  skeleton(visible: boolean) {
    if (this.helper) this.helper.visible = visible;
  }
  wireframe(visible: boolean) {
    this.model?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = (o as THREE.Mesh).material;
        for (const material of Array.isArray(m) ? m : [m])
          if ("wireframe" in material)
            (material as THREE.MeshStandardMaterial).wireframe = visible;
      }
    });
  }
  private disposeObject(root: THREE.Object3D) {
    const textures = new Set<THREE.Texture>();
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.geometry.dispose();
        const materials = Array.isArray(m.material) ? m.material : [m.material];
        materials.forEach((material) => {
          for (const value of Object.values(material))
            if (value instanceof THREE.Texture) textures.add(value);
          material.dispose();
        });
        if ((m as THREE.SkinnedMesh).isSkinnedMesh)
          (m as THREE.SkinnedMesh).skeleton.dispose();
      }
    });
    textures.forEach((t) => t.dispose());
  }
  dispose() {
    this.disposed = true;
    ++this.requestId;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls.dispose();
    this.mixer?.stopAllAction();
    this.draco.dispose();
    this.helper?.dispose();
    this.environment.dispose();
    this.disposeObject(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
export { PRESETS };
