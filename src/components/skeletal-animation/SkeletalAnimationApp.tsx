"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  PRESETS,
  CATEGORY_NAMES,
  MODE_NAMES,
  EVENT_NAMES,
  ROLES,
  type Mapping,
  type MotionSettings,
  type Role,
  type PoseKey,
  type PresetId,
} from "@/lib/skeletal-animation/presets";
import type {
  GameClip,
  ModelInfo,
  MotionEngine,
  SavedClip,
} from "@/lib/skeletal-animation/engine";
import { Icon, PoseIcon } from "./Icons";
import CalibrationPanel from "./CalibrationPanel";
import {
  defaultCalibration,
  readCalibrationDocument,
  type RigCalibration,
  type CalibrationDocument,
} from "@/lib/skeletal-animation/calibration";
import {
  loadSavedCalibration,
  saveCalibration,
} from "@/lib/skeletal-animation/calibration-storage";
import "./skeletal-animation.css";

type Notice = { message: string; error?: boolean };
const DEFAULT: MotionSettings = {
  preset: "idle",
  duration: PRESETS.find((p) => p.id === "idle")!.duration,
  strength: 1,
  speed: 1,
  mirror: false,
  mapping: {},
  keys: [],
  rootMotion: false,
  footIK: true,
  fps: 30,
};
function Range({
  label,
  value,
  min,
  max,
  step = 0.01,
  suffix = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="sa-range">
      <span>
        {label}
        <output>
          {Number(value.toFixed(2))}
          {suffix}
        </output>
      </span>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
export default function SkeletalAnimationApp() {
  const viewport = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    engine = useRef<MotionEngine | null>(null);
  const [ready, setReady] = useState(false),
    [fatal, setFatal] = useState("");
  const [info, setInfo] = useState<ModelInfo | null>(null),
    [settings, setSettings] = useState<MotionSettings>(DEFAULT);
  const [time, setTime] = useState(0),
    [playing, setPlaying] = useState(true),
    [loop, setLoop] = useState(true);
  const [category, setCategory] = useState("全部"),
    [tab, setTab] = useState<"presets" | "saved">("presets");
  const [saved, setSaved] = useState<SavedClip[]>([]),
    [activeClip, setActiveClip] = useState("");
  const [showSkeleton, setShowSkeleton] = useState(false),
    [wire, setWire] = useState(false),
    [showGrid, setShowGrid] = useState(true);
  const [selectedBone, setSelectedBone] = useState(""),
    [rotation, setRotation] = useState<[number, number, number]>([0, 0, 0]);
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [calRole, setCalRole] = useState<Role>("hips");
  const pickPointer = useRef<{ x: number; y: number } | null>(null);
  const calibrationSnapshot = useRef<{
    settings: MotionSettings;
    time: number;
    playing: boolean;
    loop: boolean;
    skeleton: boolean;
    selected: string;
    clip: GameClip | null;
  } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false),
    [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState<"current" | "all">("current"),
    [includeOriginal, setIncludeOriginal] = useState(true);
  const [exportName, setExportName] = useState("motion-unit"),
    [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(false),
    [dragging, setDragging] = useState(false),
    [notice, setNotice] = useState<Notice | null>(null);
  const [boneQuery, setBoneQuery] = useState("");
  const [motionQuery, setMotionQuery] = useState("");
  const [presetLoading, setPresetLoading] = useState("");
  const [batchOpen, setBatchOpen] = useState(false),
    [batchIds, setBatchIds] = useState<string[]>([]),
    [batchProgress, setBatchProgress] = useState("");
  const batchCancel = useRef(false);

  const duration = activeClip
    ? (engine.current?.duration ?? settings.duration)
    : settings.duration;
  const preset = PRESETS.find((p) => p.id === settings.preset)!;
  const canAnimate =
    Boolean(info?.bones.length) &&
    ready &&
    !presetLoading &&
    !batchProgress &&
    !calibrationOpen;
  const mapped = Object.keys(settings.mapping).length;
  const analysis = useMemo(() => {
    if (!info || !engine.current) return info?.analysis;
    try {
      return engine.current.analyze(settings.mapping, settings.calibration);
    } catch {
      return info.analysis;
    }
  }, [info, settings.mapping, settings.calibration]);
  const notify = useCallback(
    (message: string, error = false) => setNotice({ message, error }),
    [],
  );
  const adopt = useCallback((data: ModelInfo) => {
    setInfo(data);
    const restored =
      loadSavedCalibration(
        data.analysis.fingerprint,
        data.bones.map((b) => b.name),
      ) ?? data.embeddedCalibration;
    const next: MotionSettings = {
      ...DEFAULT,
      mapping: restored?.mapping ?? data.mapping,
      calibration: restored?.calibration ?? data.calibration,
    };
    setSettings(next);
    setSaved([]);
    setActiveClip("");
    setSelectedBone("");
    setRotation([0, 0, 0]);
    setTime(0);
    setPlaying(true);
    setLoop(true);
    setShowSkeleton(false);
    setWire(false);
    setExportName(
      data.name.endsWith(".glb")
        ? data.name.replace(/\.glb$/i, "")
        : "motion-unit",
    );
    return {
      settings: next,
      restored: Boolean(restored?.calibration.confirmed),
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    import("@/lib/skeletal-animation/engine")
      .then(async ({ MotionEngine }) => {
        if (cancelled || !viewport.current) return;
        try {
          const e = new MotionEngine(viewport.current);
          engine.current = e;
          e.onTime = (t, p) => {
            setTime(t);
            setPlaying(p);
          };
          const data = e.demo();
          await e.preparePreset("idle");
          if (cancelled) return;
          adopt(data);
          setReady(true);
        } catch (error) {
          setFatal(
            error instanceof Error
              ? error.message
              : "三维视窗未能启动，请检查 WebGL 2 支持或刷新重试。",
          );
        }
      })
      .catch(() => setFatal("编辑器加载失败，请刷新页面重试。"));
    return () => {
      cancelled = true;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [adopt]);
  useEffect(() => {
    engine.current?.configure(settings);
  }, [settings, ready]);
  useEffect(() => {
    if (playing || !selectedBone) return;
    const bone = info?.bones.find((b) => b.id === selectedBone);
    const key = settings.keys.find(
      (k) =>
        k.bone === bone?.name &&
        Math.abs(k.time - time) < 1 / (settings.fps * 2),
    );
    setRotation(key?.rotation ?? [0, 0, 0]);
  }, [time, playing, selectedBone, info, settings.keys, settings.fps]);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => setNotice(null), notice.error ? 9000 : 4000);
      return () => clearTimeout(id);
    }
  }, [notice]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, button, [role="dialog"]'))
        return;
      if (calibrationSnapshot.current) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (engine.current) {
          engine.current.playing = !engine.current.playing;
          setPlaying(engine.current.playing);
        }
      }
      if (event.code === "KeyF") engine.current?.focus();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  const load = async (file?: File) => {
    if (!file || !engine.current || loading) return;
    if (calibrationOpen) {
      notify("请先保存或取消当前校准，再导入其他角色。", true);
      return;
    }
    setLoading(true);
    try {
      const data = await engine.current.load(file);
      const adopted = adopt(data);
      if (data.bones.length && !adopted.restored)
        beginCalibration(adopted.settings, true);
      notify(
        data.bones.length
          ? adopted.restored
            ? `已导入 ${data.name}，并恢复该角色保存的校准。`
            : `已导入 ${data.name}，请在右侧核对自动识别结果。`
          : "模型已导入，但没有骨骼。请先在 Blender 等工具中完成绑定。",
        !data.bones.length,
      );
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "模型加载失败，请检查文件是否完整。",
        true,
      );
    } finally {
      setLoading(false);
      if (input.current) input.current.value = "";
    }
  };
  const update = (patch: Partial<MotionSettings>) =>
    setSettings((s) => ({ ...s, ...patch }));
  const assignBone = (role: Role, name: string) => {
    setCalRole(role);
    setSettings((s) => {
      const mapping = { ...s.mapping };
      for (const [other, value] of Object.entries(mapping))
        if (value === name && name) delete mapping[other as Role];
      if (name) mapping[role] = name;
      else delete mapping[role];
      return {
        ...s,
        mapping,
        calibration: {
          ...(s.calibration ?? defaultCalibration()),
          confirmed: false,
        },
      };
    });
    engine.current?.select(
      info?.bones.find((b) => b.name === name)?.id ?? "",
    );
  };
  const beginCalibration = (basis = settings, fresh = false) => {
    const e = engine.current;
    if (!e || calibrationSnapshot.current) return;
    calibrationSnapshot.current = {
      settings: basis,
      time: fresh ? 0 : e.time,
      playing: fresh ? true : e.playing,
      loop: fresh ? true : e.loop,
      skeleton: fresh ? false : showSkeleton,
      selected: fresh ? "" : selectedBone,
      clip: e.activeClip as GameClip | null,
    };
    e.playing = false;
    e.setCalibrationPreview(true);
    e.skeleton(true);
    e.select("");
    e.renderer.domElement.setAttribute(
      "aria-label",
      "校准视窗。点击关节可指定给当前部位，拖动可旋转视角",
    );
    setCalRole("hips");
    setPlaying(false);
    setShowSkeleton(true);
    setCalibrationOpen(true);
  };
  const finishCalibration = (next: MotionSettings) => {
    const e = engine.current,
      snapshot = calibrationSnapshot.current;
    if (!e || !snapshot) return;
    e.setCalibrationPreview(false);
    e.useClip(snapshot.clip);
    e.configure(next);
    e.time = snapshot.time;
    e.playing = snapshot.playing;
    e.loop = snapshot.loop;
    e.skeleton(snapshot.skeleton);
    e.select(snapshot.selected);
    e.renderer.domElement.setAttribute(
      "aria-label",
      "三维模型视窗，可拖动旋转、滚轮缩放",
    );
    setSettings(next);
    setTime(snapshot.time);
    setPlaying(snapshot.playing);
    setLoop(snapshot.loop);
    setShowSkeleton(snapshot.skeleton);
    setCalibrationOpen(false);
    calibrationSnapshot.current = null;
  };
  const calibrationDocument = (
    profile = settings.calibration ?? defaultCalibration(),
    mapping = settings.mapping,
  ): CalibrationDocument => ({
    version: 1,
    kind: "motion-lab-calibration",
    fingerprint: info!.analysis.fingerprint,
    mapping,
    calibration: profile,
  });
  const confirmCalibration = () => {
    if (!analysis || analysis.issues.some((i) => i.severity === "error"))
      return;
    const profile = {
      ...(settings.calibration ?? defaultCalibration()),
      confirmed: true,
    };
    let stored = true;
    try {
      saveCalibration(calibrationDocument(profile));
    } catch {
      stored = false;
    }
    finishCalibration({ ...settings, calibration: profile });
    notify(
      stored
        ? "角色校准已保存，将用于后续制作的动作。"
        : "校准已应用；本地存储不可用，可导出配置备份。",
    );
  };
  const exportCalibration = () => {
    if (!info) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(calibrationDocument(), null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(settings.calibration?.name || "character").replace(/[\/:*?"<>|]/g, "_")}.calibration.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  const importCalibration = async (file: File) => {
    try {
      if (file.size > 1024 * 1024)
        throw Error("校准配置超过 1 MB，请检查文件。");
      const document = readCalibrationDocument(
        JSON.parse(await file.text()),
        info!.bones.map((b) => b.name),
      );
      setSettings((s) => ({
        ...s,
        mapping: document.mapping,
        calibration: { ...document.calibration, confirmed: false },
      }));
      notify(
        document.fingerprint === info!.analysis.fingerprint
          ? "已载入校准配置，请检查后保存。"
          : "已载入同名骨骼的配置，骨架尺寸不同，请重新检查比例与对应关系。",
      );
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "校准配置无法读取。",
        true,
      );
    }
  };
  const choosePreset = async (id: PresetId) => {
    const p = PRESETS.find((p) => p.id === id)!;
    const e = engine.current;
    if (!e) return;
    setPresetLoading(p.name);
    try {
      await e.preparePreset(id);
      e.useClip(null);
      e.time = 0;
      e.playing = true;
      e.loop = p.mode === "loop";
      setActiveClip("");
      setSettings((s) => ({
        ...s,
        preset: id,
        duration: p.duration,
        speed: 1,
        strength: 1,
        keys: [],
        eventPhase: undefined,
      }));
      setLoop(e.loop);
      setRotation([0, 0, 0]);
      setTime(0);
      setPlaying(true);
    } catch (error) {
      notify(error instanceof Error ? error.message : "动作加载失败", true);
    } finally {
      setPresetLoading("");
    }
  };
  const chooseClip = (id: string) => {
    const e = engine.current;
    if (!e) return;
    const clip = [...e.originalClips, ...saved.map((s) => s.clip)].find(
      (c) => c.uuid === id,
    );
    if (!clip) return;
    e.useClip(clip);
    setLoop(e.loop);
    setActiveClip(id);
    update({ keys: [] });
    setRotation([0, 0, 0]);
    setTime(0);
  };
  const seek = (v: number) => {
    if (engine.current) {
      engine.current.time = v;
      engine.current.playing = false;
    }
    setTime(v);
    setPlaying(false);
  };
  const reset = () => {
    if (engine.current) {
      engine.current.time = 0;
      engine.current.playing = false;
    }
    setTime(0);
    setPlaying(false);
  };
  const saveClip = () => {
    try {
      const clip = engine.current!.bake(
        `${activeClip ? activeName : preset.en}_${saved.length + 1}`,
      );
      setSaved((s) => [...s, { id: clip.uuid, name: clip.name, clip }]);
      notify("动作已加入收藏。可以继续制作其他动作，再一起导出。");
    } catch (error) {
      notify(error instanceof Error ? error.message : "生成失败", true);
    }
  };
  const selectBone = (id: string) => {
    setSelectedBone(id);
    engine.current?.select(id);
    setRotation([0, 0, 0]);
  };
  const changeRotation = (axis: number, value: number) => {
    const next: [number, number, number] = [...rotation];
    next[axis] = value;
    setRotation(next);
    const bone = info?.bones.find((b) => b.id === selectedBone);
    if (!bone) return;
    const at = Math.min(
      duration,
      Math.round(time * settings.fps) / settings.fps,
    );
    const key: PoseKey = {
      id: `${bone.name}@${at.toFixed(3)}`,
      bone: bone.name,
      time: at,
      rotation: next,
    };
    setSettings((s) => ({
      ...s,
      keys: [...s.keys.filter((k) => k.id !== key.id), key],
    }));
    seek(at);
  };
  const batchSave = async () => {
    const e = engine.current;
    if (!e) return;
    batchCancel.current = false;
    const previous = { time: e.time, playing: e.playing, clip: e.activeClip };
    const made: SavedClip[] = [];
    e.playing = false;
    try {
      for (let i = 0; i < batchIds.length; i++) {
        if (batchCancel.current) break;
        const p = PRESETS.find((p) => p.id === batchIds[i])!;
        setBatchProgress(`${i + 1} / ${batchIds.length} · ${p.name}`);
        await e.preparePreset(p.id);
        e.useClip(null);
        e.configure({
          ...settings,
          preset: p.id,
          duration: p.duration,
          speed: 1,
          strength: 1,
          keys: [],
          eventPhase: undefined,
        });
        const clip = e.bake(p.en);
        made.push({ id: clip.uuid, name: p.name, clip });
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
      }
      setSaved((list) => [...list, ...made]);
      setTab("saved");
      setBatchOpen(false);
      notify(`已制作 ${made.length} 个游戏动作，可一起导出。`);
    } catch (error) {
      if (made.length) setSaved((list) => [...list, ...made]);
      notify(error instanceof Error ? error.message : "批量制作失败", true);
    } finally {
      e.useClip(previous.clip);
      e.configure(settings);
      e.time = previous.time;
      e.playing = previous.playing;
      setTime(previous.time);
      setPlaying(previous.playing);
      setBatchProgress("");
    }
  };
  const downloadConfiguration = () => {
    try {
      const e = engine.current!;
      const current = e.bake(
        activeClip ? "Edited_animation" : preset.en,
      ) as GameClip;
      const clips =
        exportMode === "all"
          ? [...saved.map((s) => s.clip), current]
          : [current];
      const names = new Set<string>();
      const all = [...(includeOriginal ? e.originalClips : []), ...clips].map(
        (c) => {
          let name = c.name || "Animation",
            i = 2;
          while (names.has(name)) name = `${c.name}_${i++}`;
          names.add(name);
          return {
            ...(c as GameClip).gameMetadata,
            name,
            duration: c.duration,
          };
        },
      );
      const url = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              {
                version: 2,
                model: `${exportName}.glb`,
                coordinateSystem: "glTF",
                boneMap: settings.mapping,
                calibration: info ? calibrationDocument() : undefined,
                clips: all,
              },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exportName || "animation"}.animations.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) {
      notify(error instanceof Error ? error.message : "配置导出失败", true);
    }
  };
  const download = async () => {
    const e = engine.current;
    if (!e) return;
    setExporting(true);
    try {
      const current = e.bake(activeClip ? "Edited_animation" : preset.en);
      const clips =
        exportMode === "all"
          ? [...saved.map((s) => s.clip), current]
          : [current];
      const buffer = await e.export(clips, includeOriginal);
      const url = URL.createObjectURL(
        new Blob([buffer], { type: "model/gltf-binary" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exportName.replace(/[^\p{L}\p{N}_ .-]/gu, "_").trim() || "animated-model"}.glb`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setExportOpen(false);
      notify("GLB 已导出，包含模型、材质与动画。");
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "导出失败，请重试。",
        true,
      );
    } finally {
      setExporting(false);
    }
  };
  const activeName = activeClip
    ? ([
        ...saved.map((s) => s.clip),
        ...(engine.current?.originalClips ?? []),
      ].find((c) => c.uuid === activeClip)?.name ?? "原始动作")
    : preset.name;
  return (
    <div className={`sa-app ${calibrationOpen ? "is-calibrating" : ""}`}>
      <header className="sa-header">
        <Link className="sa-brand" href="/" aria-label="返回一洼绿地">
          <span className="sa-brand-mark">
            <Icon name="bone" size={23} />
          </span>
          <span>
            MOTION<span className="sa-brand-light"> / LAB</span>
            <small>骨骼动画工作室</small>
          </span>
        </Link>
        <div className="sa-header-center">
          <span className="sa-local-dot" />
          本地工作空间
          <span className="sa-divider" />
          Three.js 驱动
        </div>
        <div className="sa-header-actions">
          <button
            className="sa-button sa-quiet"
            aria-label="使用指南"
            onClick={() => setHelpOpen(true)}
          >
            <Icon name="info" />
            <span>使用指南</span>
          </button>
          <button
            className="sa-button"
            disabled={
              !ready ||
              loading ||
              Boolean(presetLoading) ||
              Boolean(batchProgress) ||
              calibrationOpen
            }
            onClick={() => input.current?.click()}
          >
            <Icon name="upload" />
            <span>导入 GLB</span>
          </button>
          <button
            className="sa-button sa-primary"
            disabled={!canAnimate || loading}
            onClick={() => setExportOpen(true)}
          >
            <Icon name="download" />
            <span>导出动画</span>
          </button>
        </div>
        <input
          ref={input}
          type="file"
          accept=".glb,model/gltf-binary"
          hidden
          onChange={(e) => void load(e.target.files?.[0])}
        />
      </header>
      <div className="sa-workspace">
        <aside className="sa-library">
          <div className="sa-panel-heading">
            <div>
              <span className="sa-eyebrow">GAME MOTION LIBRARY</span>
              <h1>
                让角色动起来<span className="sa-accent">.</span>
              </h1>
            </div>
            <span className="sa-count">{PRESETS.length}</span>
          </div>
          <div className="sa-tabs">
            <button
              className={tab === "presets" ? "active" : ""}
              onClick={() => setTab("presets")}
            >
              动作预设
            </button>
            <button
              className={tab === "saved" ? "active" : ""}
              onClick={() => setTab("saved")}
            >
              我的动作<span>{saved.length}</span>
            </button>
          </div>
          {tab === "presets" ? (
            <>
              <div className="sa-filters">
                {CATEGORY_NAMES.map((c) => (
                  <button
                    key={c}
                    className={category === c ? "active" : ""}
                    onClick={() => setCategory(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="sa-motion-search">
                <Icon name="search" size={15} />
                <input
                  aria-label="搜索动作"
                  placeholder="搜索动作、武器、工具…"
                  value={motionQuery}
                  onChange={(e) => setMotionQuery(e.target.value)}
                />
              </div>
              <button
                className="sa-batch-button"
                disabled={!canAnimate}
                onClick={() => {
                  setBatchIds(
                    PRESETS.filter(
                      (p) => category === "全部" || p.category === category,
                    ).map((p) => p.id),
                  );
                  setBatchOpen(true);
                }}
              >
                <Icon name="layers" size={15} />
                批量制作游戏动作
              </button>
              <div className="sa-preset-list">
                {PRESETS.filter(
                  (p) =>
                    (category === "全部" || p.category === category) &&
                    `${p.name} ${p.en} ${p.description}`
                      .toLowerCase()
                      .includes(motionQuery.toLowerCase()),
                ).map((p) => {
                  const missing = p.required.filter(
                    (r) => !settings.mapping[r as keyof Mapping],
                  );
                  return (
                    <button
                      key={p.id}
                      className={`sa-preset ${settings.preset === p.id && !activeClip ? "active" : ""}`}
                      onClick={() => void choosePreset(p.id)}
                      disabled={!canAnimate}
                      title={
                        missing.length
                          ? `${p.description}；缺少 ${missing.length} 个骨骼映射，可在适配面板补充`
                          : p.description
                      }
                    >
                      <div className={`sa-pose sa-pose-${p.id}`}>
                        <PoseIcon pose={p.icon} />
                        <span>{MODE_NAMES[p.mode]}</span>
                      </div>
                      <div className="sa-preset-caption">
                        <strong>{p.name}</strong>
                        <span className="sa-source-label">{p.source}</span>
                        <small>
                          {p.en}
                          <span>{p.duration.toFixed(1)}s</span>
                        </small>
                      </div>
                      {settings.preset === p.id && !activeClip && (
                        <span className="sa-preset-selected">
                          <Icon name="check" size={12} />
                        </span>
                      )}
                      {missing.length > 0 && (
                        <span className="sa-preset-warning">部分适配</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="sa-saved-list">
              {saved.length === 0 && (
                <div className="sa-empty">
                  <Icon name="layers" size={32} />
                  <strong>收集你的动作</strong>
                  <p>
                    调整好动作后，点击“收藏动作”。多个动作可以打包到同一个 GLB。
                  </p>
                </div>
              )}
              {saved.map((s) => (
                <div className="sa-saved" key={s.id}>
                  <button
                    onClick={() => chooseClip(s.clip.uuid)}
                    className={activeClip === s.clip.uuid ? "active" : ""}
                  >
                    <Icon name="play" />
                    <span>
                      {s.name}
                      <small>{s.clip.duration.toFixed(2)} 秒</small>
                    </span>
                  </button>
                  <button
                    className="sa-icon-button"
                    aria-label={`删除 ${s.name}`}
                    onClick={() => {
                      setSaved((list) => list.filter((i) => i.id !== s.id));
                      if (activeClip === s.clip.uuid)
                        choosePreset(settings.preset);
                    }}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="sa-library-footer">
            <Icon name="info" size={16} />
            <p>
              CC0 原始关键帧动作
              <br />
              <span>绑定姿态校正 · 双腿 IK</span>
            </p>
          </div>
        </aside>
        <section className="sa-center">
          <div
            className={`sa-viewport ${dragging ? "is-dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node))
                setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void load(e.dataTransfer.files[0]);
            }}
            onPointerDown={(e) => {
              if (e.target !== engine.current?.renderer.domElement) return;
              pickPointer.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              const start = pickPointer.current;
              pickPointer.current = null;
              const view = engine.current;
              if (
                !start ||
                !calibrationOpen ||
                !view ||
                e.target !== view.renderer.domElement ||
                (e.clientX - start.x) ** 2 + (e.clientY - start.y) ** 2 > 25
              )
                return;
              const id = view.pickBone(e.clientX, e.clientY);
              const bone = info?.bones.find((b) => b.id === id);
              if (bone) assignBone(calRole, bone.name);
            }}
          >
            <div ref={viewport} className="sa-canvas" />
            <div className="sa-viewport-heading">
              <span className="sa-viewport-title">
                <Icon name="cube" size={16} />
                场景预览
              </span>
              <span className="sa-view-badge">透视 · 实时渲染</span>
            </div>
            <div className="sa-model-label">
              <strong>{info?.name ?? "准备工作空间…"}</strong>
              <span>
                {info
                  ? `${info.meshes} 个网格 · ${info.bones.length} 根骨骼 · ${(info.vertices / 1000).toFixed(1)}k 顶点`
                  : "正在启动 Three.js"}
              </span>
            </div>
            <div className="sa-view-tools">
              <button
                title="显示骨骼"
                aria-label="显示骨骼"
                aria-pressed={showSkeleton}
                className={showSkeleton ? "active" : ""}
                onClick={() => {
                  setShowSkeleton(!showSkeleton);
                  engine.current?.skeleton(!showSkeleton);
                }}
              >
                <Icon name="bone" />
              </button>
              <button
                title="线框模式"
                aria-label="线框模式"
                aria-pressed={wire}
                className={wire ? "active" : ""}
                onClick={() => {
                  setWire(!wire);
                  engine.current?.wireframe(!wire);
                }}
              >
                <Icon name="cube" />
              </button>
              <button
                title="地面网格"
                aria-label="地面网格"
                aria-pressed={showGrid}
                className={showGrid ? "active" : ""}
                onClick={() => {
                  setShowGrid(!showGrid);
                  if (engine.current) engine.current.grid.visible = !showGrid;
                }}
              >
                <Icon name="grid" />
              </button>
              <span />
              <button
                title="居中模型（F）"
                aria-label="居中模型"
                onClick={() => engine.current?.focus()}
              >
                <Icon name="focus" />
              </button>
            </div>
            <div className="sa-axis">
              <span className="sa-axis-y">Y</span>
              <span className="sa-axis-z">Z</span>
              <span className="sa-axis-x">X</span>
              <i />
            </div>
            <div className="sa-view-bottom">
              <span>
                拖动旋转<span>·</span>右键平移<span>·</span>滚轮缩放
              </span>
              <div>
                <button onClick={() => engine.current?.focus("front")}>
                  正面
                </button>
                <button onClick={() => engine.current?.focus("side")}>
                  侧面
                </button>
                <button onClick={() => engine.current?.focus()}>透视</button>
              </div>
            </div>
            <div className="sa-demo-pill">
              <span />{" "}
              {calibrationOpen
                ? `点选关节，对应${ROLES.find((r) => r[0] === calRole)?.[1] ?? "当前部位"}`
                : info?.name.includes("示例角色")
                  ? "示例角色 · 随时导入你的 GLB"
                  : "模型仅在此浏览器处理"}
            </div>
            {(!ready || loading || presetLoading || fatal) && (
              <div className="sa-loading">
                {!fatal && <span className="sa-spinner" />}
                <strong>
                  {fatal ||
                    (loading
                      ? "正在解析模型与骨骼…"
                      : presetLoading
                        ? `正在加载 ${presetLoading}…`
                        : "正在准备三维工作空间…")}
                </strong>
                {fatal && (
                  <button
                    className="sa-button"
                    onClick={() => window.location.reload()}
                  >
                    重新加载
                  </button>
                )}
              </div>
            )}
            {dragging && (
              <div className="sa-drop-overlay">
                <Icon name="upload" size={40} />
                <strong>松开，开始创作</strong>
                <span>导入 .glb 模型 · 最大 100 MB</span>
              </div>
            )}
          </div>
          <section
            inert={calibrationOpen}
            className="sa-timeline"
            aria-label="动画时间轴"
          >
            <div className="sa-transport">
              <div className="sa-transport-left">
                <button
                  className="sa-icon-button"
                  title="回到开头"
                  aria-label="回到开头"
                  onClick={reset}
                >
                  <Icon name="stop" size={16} />
                </button>
                <button
                  className="sa-play"
                  disabled={!ready}
                  aria-label={playing ? "暂停" : "播放"}
                  onClick={() => {
                    if (engine.current) {
                      if (engine.current.time >= duration)
                        engine.current.time = 0;
                      engine.current.playing = !playing;
                      setPlaying(!playing);
                    }
                  }}
                >
                  <Icon name={playing ? "pause" : "play"} size={15} />
                </button>
                <button
                  className={`sa-icon-button ${loop ? "active" : ""}`}
                  aria-label="循环播放"
                  aria-pressed={loop}
                  onClick={() => {
                    setLoop(!loop);
                    if (engine.current) engine.current.loop = !loop;
                  }}
                >
                  <Icon name="loop" size={17} />
                </button>
                <span className="sa-time">
                  <b>{time.toFixed(2)}</b> / {duration.toFixed(2)} s
                </span>
              </div>
              <div className="sa-timeline-name">
                <span />
                {activeName}
              </div>
              <button
                className="sa-button sa-small"
                disabled={!canAnimate}
                onClick={saveClip}
              >
                <Icon name="plus" size={14} />
                收藏动作
              </button>
            </div>
            <div className="sa-track-area">
              <div className="sa-track-label">
                <Icon name="bone" size={15} />
                <span>骨骼动作</span>
                <small>{settings.fps} FPS</small>
              </div>
              <div className="sa-track">
                <div className="sa-ruler">
                  {Array.from({ length: 5 }, (_, i) => (
                    <span key={i}>{((duration * i) / 4).toFixed(1)}s</span>
                  ))}
                </div>
                <div className="sa-clip-bar">
                  <span>{activeName}</span>
                  <div className="sa-waveform">
                    {Array.from({ length: 50 }, (_, i) => (
                      <i
                        key={i}
                        style={{
                          height: `${Math.round(15 + Math.abs(Math.sin(i * 0.62) * Math.cos(i * 0.13)) * 70)}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>
                <div
                  className="sa-playhead"
                  style={{ left: `${Math.min(100, (time / duration) * 100)}%` }}
                >
                  <i />
                </div>
                {settings.keys.map((k) => (
                  <button
                    key={k.id}
                    title={`${k.bone} · ${k.time.toFixed(2)}s`}
                    aria-label={`跳到 ${k.bone} 关键帧`}
                    className="sa-key-marker"
                    style={{
                      left: `${Math.min(100, (k.time / duration) * 100)}%`,
                    }}
                    onClick={() => {
                      seek(k.time);
                      setRotation(k.rotation);
                      const b = info?.bones.find((b) => b.name === k.bone);
                      if (b) selectBone(b.id);
                      setRotation(k.rotation);
                    }}
                  />
                ))}
                {!activeClip &&
                  preset.events.map((event) => (
                    <button
                      className="sa-event-marker"
                      key={event.name}
                      style={{
                        left: `${(settings.eventPhase ?? event.at) * 100}%`,
                      }}
                      title={`${EVENT_NAMES[event.name] ?? event.name} · ${((settings.eventPhase ?? event.at) * duration).toFixed(2)}s`}
                      onClick={() =>
                        seek((settings.eventPhase ?? event.at) * duration)
                      }
                    >
                      {EVENT_NAMES[event.name] ?? event.name}
                    </button>
                  ))}
                <input
                  className="sa-scrubber"
                  aria-label="动画进度"
                  type="range"
                  min="0"
                  max={duration}
                  step="any"
                  value={Math.min(time, duration)}
                  onChange={(e) => seek(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="sa-timeline-footer">
              <span>
                <kbd>Space</kbd> 播放 / 暂停 <kbd>F</kbd> 居中视图
              </span>
              <span>
                {settings.keys.length} 个调整关键帧
                <span className="sa-accent"> · </span>
                {(duration / settings.speed).toFixed(2)}s 导出时长
              </span>
            </div>
          </section>
        </section>
        {calibrationOpen && info && analysis ? (
          <CalibrationPanel
            key={info.analysis.fingerprint}
            analysis={analysis}
            profile={settings.calibration ?? defaultCalibration()}
            mapping={settings.mapping}
            bones={info.bones}
            onMapping={(mapping) =>
              setSettings((s) => ({
                ...s,
                mapping,
                calibration: {
                  ...(s.calibration ?? defaultCalibration()),
                  confirmed: false,
                },
              }))
            }
            onProfile={(calibration) => update({ calibration })}
            onSelect={(role, name) => {
              setCalRole(role);
              engine.current?.select(
                info.bones.find((b) => b.name === name)?.id ?? "",
              );
            }}
            onAuto={() =>
              setSettings((s) => ({
                ...s,
                mapping: analysis.suggestedMapping,
                calibration: {
                  ...(s.calibration ?? defaultCalibration()),
                  confirmed: false,
                },
              }))
            }
            onSave={confirmCalibration}
            onCancel={() => {
              const snapshot = calibrationSnapshot.current;
              if (snapshot) finishCalibration(snapshot.settings);
            }}
            onDownload={exportCalibration}
            onImport={(file) => void importCalibration(file)}
            onPreview={(bind) => {
              const e = engine.current;
              if (!e) return;
              e.setCalibrationPreview(bind);
              e.playing = !bind;
              if (!bind && e.time >= e.duration) e.time = 0;
              setPlaying(!bind);
            }}
            onReset={() =>
              setSettings((s) => ({
                ...s,
                mapping: info.analysis.suggestedMapping,
                calibration: info.calibration,
              }))
            }
          />
        ) : (
          <aside className="sa-inspector">
            <div className="sa-inspector-title">
              <Icon name="layers" size={17} />
              <h2>动作调整</h2>
              <button
                className="sa-icon-button"
                title="重置当前动作参数与关键帧"
                aria-label="重置动作调整"
                onClick={() => {
                  update({
                    strength: 1,
                    speed: 1,
                    duration: preset.duration,
                    mirror: false,
                    keys: [],
                  });
                  setRotation([0, 0, 0]);
                }}
              >
                <Icon name="reset" size={16} />
              </button>
            </div>
            <div className="sa-inspector-scroll">
              <section
                className={`sa-character-card ${settings.calibration?.confirmed ? "is-confirmed" : ""}`}
              >
                <div className="sa-character-card-title">
                  <span>
                    <Icon name="bone" size={18} />
                    角色校准
                  </span>
                  <small>
                    {settings.calibration?.confirmed ? "已校准" : "待核对"}
                  </small>
                </div>
                <strong>{settings.calibration?.name ?? "新角色"}</strong>
                <p>
                  {settings.calibration?.confirmed
                    ? "已使用保存的骨骼与比例配置。"
                    : "已完成自动识别，核对骨骼与比例可改善动作适配。"}
                </p>
                <div className="sa-character-card-stats">
                  <span>
                    {mapped}/{ROLES.length} 骨骼对应
                  </span>
                  <span>
                    {analysis?.issues.filter((i) => i.severity === "error")
                      .length
                      ? `${analysis.issues.filter((i) => i.severity === "error").length} 项需修正`
                      : "自动测量比例"}
                  </span>
                </div>
                <button
                  className="sa-button"
                  disabled={
                    !info?.bones.length ||
                    Boolean(presetLoading) ||
                    Boolean(batchProgress)
                  }
                  onClick={() => beginCalibration()}
                >
                  <Icon name="focus" size={16} />
                  {settings.calibration?.confirmed
                    ? "编辑角色校准"
                    : "检查并校准角色"}
                </button>
              </section>

              <section className="sa-adjust-section">
                <div className="sa-section-caption">
                  当前动作
                  <span className="sa-tag">
                    {activeClip ? "已载入" : MODE_NAMES[preset.mode]}
                  </span>
                </div>
                <h3>{activeName}</h3>
                <p>
                  {activeClip
                    ? "预览已有动作，可叠加骨骼调整关键帧。"
                    : preset.description}
                </p>
                <div className="sa-parameters">
                  <Range
                    label="播放速度"
                    value={settings.speed}
                    min={0.25}
                    max={2}
                    step={0.05}
                    suffix="×"
                    onChange={(v) => update({ speed: v })}
                  />
                  <Range
                    label="动作幅度"
                    value={settings.strength}
                    min={0}
                    max={1.8}
                    step={0.05}
                    suffix="×"
                    onChange={(v) => update({ strength: v })}
                  />
                  {!activeClip && (
                    <Range
                      label="动作时长"
                      value={settings.duration}
                      min={0.5}
                      max={Math.max(12, preset.duration * 2)}
                      step={0.1}
                      suffix=" s"
                      onChange={(v) => {
                        update({
                          duration: v,
                          keys: settings.keys.filter((k) => k.time <= v),
                        });
                      }}
                    />
                  )}
                </div>
                <button
                  className={`sa-toggle-row ${settings.mirror ? "active" : ""}`}
                  disabled={Boolean(activeClip)}
                  onClick={() => update({ mirror: !settings.mirror })}
                  aria-pressed={settings.mirror}
                >
                  <span>
                    <Icon name="mirror" size={16} />
                    镜像动作
                  </span>
                  <i />
                </button>
                {activeClip && (
                  <small className="sa-muted">
                    幅度与镜像适用于生成预设；原始动作保持原轨道。
                  </small>
                )}
              </section>
              <section className="sa-adjust-section sa-game-settings">
                <div className="sa-section-caption">
                  游戏适配<span className="sa-tag">{settings.fps} FPS</span>
                </div>
                {!activeClip && (
                  <div className="sa-motion-credit">
                    {preset.source} · CC0 <small>{preset.clip}</small>
                  </div>
                )}
                <button
                  className={`sa-toggle-row ${settings.rootMotion ? "active" : ""}`}
                  disabled={Boolean(activeClip)}
                  aria-pressed={settings.rootMotion}
                  onClick={() => update({ rootMotion: !settings.rootMotion })}
                >
                  <span>保留根位移</span>
                  <i />
                </button>
                <p className="sa-small-copy">
                  {settings.rootMotion
                    ? "保留原始轨迹，交由游戏根运动驱动。"
                    : "移除水平行进，保留跳跃、下蹲的高度变化。"}
                </p>
                <button
                  className={`sa-toggle-row ${settings.footIK ? "active" : ""}`}
                  disabled={Boolean(activeClip)}
                  aria-pressed={settings.footIK}
                  onClick={() => update({ footIK: !settings.footIK })}
                >
                  <span>双腿 IK 适配</span>
                  <i />
                </button>
                <p className="sa-small-copy">
                  按目标腿长调整落脚点，保留原动作膝盖方向。
                </p>
                <label className="sa-fps-label">
                  导出采样率
                  <select
                    aria-label="导出采样率"
                    value={settings.fps}
                    onChange={(e) =>
                      update({ fps: Number(e.target.value) as 30 | 60 })
                    }
                  >
                    <option value={30}>30 FPS · 常规游戏</option>
                    <option value={60}>60 FPS · 高速战斗</option>
                  </select>
                </label>
                {!activeClip && preset.events[0] && (
                  <Range
                    label={`${EVENT_NAMES[preset.events[0].name] ?? "事件"}时刻`}
                    min={0}
                    max={1}
                    value={settings.eventPhase ?? preset.events[0].at}
                    step={0.01}
                    suffix=" × 动作时长"
                    onChange={(eventPhase) => update({ eventPhase })}
                  />
                )}
                {!activeClip && preset.events[0] && (
                  <small className="sa-muted">
                    事件位置是建议值，可按武器长度和判定调整。会随 GLB
                    和游戏配置一起导出。
                  </small>
                )}
              </section>
              <section className="sa-adjust-section sa-bone-section">
                <div className="sa-section-caption">
                  精细调整<span className="sa-tag">关键帧</span>
                </div>
                <p className="sa-small-copy">
                  暂停在目标时刻，选中骨骼并调整旋转。
                </p>
                <div className="sa-bone-search">
                  <Icon name="search" size={14} />
                  <input
                    aria-label="搜索骨骼"
                    placeholder="搜索骨骼…"
                    value={boneQuery}
                    onChange={(e) => setBoneQuery(e.target.value)}
                  />
                </div>
                <div className="sa-bone-tree">
                  {info?.bones
                    .filter((b) =>
                      b.name.toLowerCase().includes(boneQuery.toLowerCase()),
                    )
                    .map((b) => (
                      <button
                        key={b.id}
                        onClick={() => selectBone(b.id)}
                        className={selectedBone === b.id ? "active" : ""}
                        style={{
                          paddingLeft: `${12 + Math.min(b.depth, 5) * 11}px`,
                        }}
                      >
                        <Icon name="bone" size={12} />
                        <span>{b.name}</span>
                        {settings.keys.some((k) => k.bone === b.name) && <i />}
                      </button>
                    ))}
                  {info && !info.bones.length && <p>模型中没有骨骼</p>}
                </div>
                {selectedBone && (
                  <div className="sa-bone-rotation">
                    <div className="sa-section-caption">
                      局部旋转偏移<span>{time.toFixed(2)} s</span>
                    </div>
                    {["X", "Y", "Z"].map((axis, i) => (
                      <Range
                        key={axis}
                        label={`${axis} 轴`}
                        value={rotation[i]}
                        min={-120}
                        max={120}
                        step={1}
                        suffix="°"
                        onChange={(v) => changeRotation(i, v)}
                      />
                    ))}
                    <small className="sa-muted">
                      调整自动保存为此时刻的关键帧。
                    </small>
                  </div>
                )}
                {settings.keys.length > 0 && (
                  <div className="sa-key-list">
                    {settings.keys.map((k) => (
                      <div key={k.id}>
                        <button
                          onClick={() => {
                            const b = info?.bones.find(
                              (b) => b.name === k.bone,
                            );
                            if (b) selectBone(b.id);
                            seek(k.time);
                            setRotation(k.rotation);
                          }}
                        >
                          <span>{k.bone}</span>
                          <small>{k.time.toFixed(2)}s</small>
                        </button>
                        <button
                          className="sa-icon-button"
                          aria-label={`删除 ${k.bone} 关键帧`}
                          onClick={() => {
                            update({
                              keys: settings.keys.filter(
                                (item) => item.id !== k.id,
                              ),
                            });
                            setRotation([0, 0, 0]);
                          }}
                        >
                          <Icon name="close" size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              {Boolean(info?.originalClips.length) && (
                <section className="sa-adjust-section">
                  <div className="sa-section-caption">模型原始动画</div>
                  <select
                    aria-label="模型原始动画"
                    value={
                      info!.originalClips.some((c) => c.id === activeClip)
                        ? activeClip
                        : ""
                    }
                    onChange={(e) =>
                      e.target.value && chooseClip(e.target.value)
                    }
                  >
                    <option value="">选择原始动画</option>
                    {info!.originalClips.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.duration.toFixed(2)}s
                      </option>
                    ))}
                  </select>
                </section>
              )}
              <div className="sa-import-card">
                <Icon name="upload" size={22} />
                <strong>换上你的角色</strong>
                <p>
                  拖入带骨骼的 GLB
                  <br />
                  让灵感直接变成动作
                </p>
                <button
                  disabled={
                    !ready ||
                    loading ||
                    Boolean(presetLoading) ||
                    Boolean(batchProgress) ||
                    calibrationOpen
                  }
                  onClick={() => input.current?.click()}
                >
                  选择 GLB 文件
                </button>
                {info && !info.name.includes("示例角色") && (
                  <button
                    className="sa-demo-reset"
                    onClick={() => {
                      if (engine.current) adopt(engine.current.demo());
                    }}
                  >
                    恢复示例角色
                  </button>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
      <footer className="sa-statusbar">
        <span>
          <span className="sa-local-dot" />
          {loading ? "正在导入" : ready ? "工作空间已就绪" : "启动中"}
          <span className="sa-status-sep" />
          所有模型在本地处理
        </span>
        <span>
          GLB 2.0
          <span className="sa-status-sep" />
          MOTION / LAB
        </span>
      </footer>
      {notice && (
        <div
          className={`sa-notice ${notice.error ? "error" : ""}`}
          role={notice.error ? "alert" : "status"}
        >
          <Icon name={notice.error ? "info" : "check"} size={18} />
          <span>{notice.message}</span>
          <button
            className="sa-icon-button"
            aria-label="关闭提示"
            onClick={() => setNotice(null)}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      {batchOpen && (
        <Modal
          title="批量制作游戏动作"
          subtitle="共享当前骨骼映射、镜像、IK 与根位移设置。每个动作使用原始节奏和完整关键帧。"
          onClose={() => !batchProgress && setBatchOpen(false)}
        >
          <div className="sa-batch-filters">
            {CATEGORY_NAMES.map((c) => (
              <button
                className="sa-button sa-small"
                disabled={Boolean(batchProgress)}
                key={c}
                onClick={() =>
                  setBatchIds(
                    PRESETS.filter((p) => c === "全部" || p.category === c).map(
                      (p) => p.id,
                    ),
                  )
                }
              >
                {c}
              </button>
            ))}
          </div>
          <div className="sa-batch-list">
            {PRESETS.map((p) => (
              <label key={p.id}>
                <input
                  type="checkbox"
                  disabled={Boolean(batchProgress)}
                  checked={batchIds.includes(p.id)}
                  onChange={(e) =>
                    setBatchIds((ids) =>
                      e.target.checked
                        ? [...ids, p.id]
                        : ids.filter((id) => id !== p.id),
                    )
                  }
                />
                <span>
                  {p.name}
                  <small>
                    {p.source} · {MODE_NAMES[p.mode]}
                  </small>
                </span>
              </label>
            ))}
          </div>
          {batchProgress && (
            <p className="sa-batch-progress" role="status">
              正在制作 {batchProgress}
            </p>
          )}
          <div className="sa-modal-actions">
            <button
              className="sa-button"
              onClick={() =>
                batchProgress
                  ? (batchCancel.current = true)
                  : setBatchOpen(false)
              }
            >
              {batchProgress ? "停止后续制作" : "取消"}
            </button>
            <button
              className="sa-button sa-primary"
              disabled={!batchIds.length || Boolean(batchProgress)}
              onClick={() => void batchSave()}
            >
              制作 {batchIds.length} 个动作
            </button>
          </div>
        </Modal>
      )}
      {helpOpen && (
        <Modal
          title="从模型，到动作"
          subtitle="在浏览器里完成一个轻量的骨骼动画工作流。"
          onClose={() => setHelpOpen(false)}
        >
          <div className="sa-help">
            <article>
              <Icon name="upload" />
              <div>
                <h3>导入角色</h3>
                <p>
                  选择或拖入不超过 100 MB 的独立
                  GLB。模型应已有骨骼与蒙皮；纹理需嵌入文件。
                </p>
              </div>
            </article>
            <article>
              <Icon name="bone" />
              <div>
                <h3>校准新角色</h3>
                <p>
                  导入后会打开角色校准。骨骼名称能识别的自动对应，其余按关节位置推测，并标成待核对。可在示意图或下拉列表里改，也可以直接点模型上的关节。比例、朝向和局部姿态会用于之后的动作换算，并保存在这个浏览器。
                </p>
              </div>
            </article>
            <article>
              <Icon name="play" />
              <div>
                <h3>选择预设，检查适配</h3>
                <p>
                  支持 Mixamo、VRM 和常见人形命名。预设来自 Quaternius 与 KayKit
                  的 CC0
                  关键帧动画；按绑定姿态与腿长重定向。不同体型、武器握点和椅子高度仍需按场景调整。
                </p>
              </div>
            </article>
            <article>
              <Icon name="layers" />
              <div>
                <h3>调整与收藏</h3>
                <p>
                  设置速度、幅度与时长。暂停时间轴后选择骨骼，拖动旋转滑块会自动生成关键帧；关键帧之间平滑插值。“收藏动作”会保存当前动作快照，切换动作会清空当前调整。
                </p>
              </div>
            </article>
            <article>
              <Icon name="download" />
              <div>
                <h3>导出使用</h3>
                <p>
                  下载包含模型与动画的
                  GLB，可选批量制作并打包收藏动作。循环类型、根位移和建议事件写入
                  GLB 的 animation.extras.motionLab，并可单独下载
                  JSON。收藏仅保存在当前页面，刷新前请导出。武器、杯子、椅子等道具需在游戏中独立挂接，动画不包含道具。
                </p>
              </div>
            </article>
            <article>
              <Icon name="file" />
              <div>
                <h3>动作来源与游戏接入</h3>
                <p>
                  预设使用{" "}
                  <a
                    href="https://quaternius.itch.io/universal-animation-library"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Quaternius
                  </a>{" "}
                  与{" "}
                  <a
                    href="https://kaylousberg.itch.io/kaykit-character-animations"
                    target="_blank"
                    rel="noreferrer"
                  >
                    KayKit
                  </a>{" "}
                  免费 CC0
                  动作。建议循环、单次与保持末帧由游戏状态机应用；根位移轨道为映射的骨盆，元数据包含对应骨骼名称。原始关键帧为
                  30 FPS，60 FPS 导出使用插值。
                </p>
              </div>
            </article>
          </div>
        </Modal>
      )}
      {exportOpen && (
        <Modal
          title="带走你的动作"
          subtitle="模型、材质和动画，一起打包为 GLB。"
          onClose={() => !exporting && setExportOpen(false)}
        >
          <label className="sa-export-name">
            文件名称
            <div>
              <input
                value={exportName}
                onChange={(e) => setExportName(e.target.value)}
                aria-label="导出文件名称"
                maxLength={80}
              />
              <span>.glb</span>
            </div>
          </label>
          <div className="sa-export-options">
            <label className={exportMode === "current" ? "active" : ""}>
              <input
                type="radio"
                name="exportMode"
                checked={exportMode === "current"}
                onChange={() => setExportMode("current")}
              />
              <div>
                <strong>当前动作</strong>
                <span>
                  {activeName} · {(duration / settings.speed).toFixed(2)}s
                </span>
              </div>
            </label>
            <label className={exportMode === "all" ? "active" : ""}>
              <input
                type="radio"
                name="exportMode"
                checked={exportMode === "all"}
                onChange={() => setExportMode("all")}
              />
              <div>
                <strong>当前动作 + 收藏</strong>
                <span>共 {saved.length + 1} 个动作，打包到同一模型</span>
              </div>
            </label>
          </div>
          <label className="sa-checkbox">
            <input
              type="checkbox"
              checked={includeOriginal}
              onChange={(e) => setIncludeOriginal(e.target.checked)}
            />
            同时保留模型原始动画（{info?.originalClips.length ?? 0} 个）
          </label>
          <div className="sa-export-summary">
            <Icon name="file" size={24} />
            <span>
              glTF Binary 2.0
              <small>{settings.fps} FPS 烘焙 · 含游戏动作元数据</small>
            </span>
            <span className="sa-tag">.GLB</span>
          </div>
          <div className="sa-modal-actions">
            <button
              className="sa-button"
              disabled={exporting}
              onClick={() => setExportOpen(false)}
            >
              取消
            </button>
            <button
              className="sa-button"
              disabled={exporting}
              onClick={downloadConfiguration}
            >
              下载游戏配置
            </button>
            <button
              className="sa-button sa-primary"
              disabled={exporting}
              onClick={() => void download()}
            >
              <Icon name="download" size={16} />
              {exporting ? "正在打包…" : "下载 GLB"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
function Modal({
  title,
  subtitle,
  children,
  onClose,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
      if (event.key === "Tab") {
        const nodes = ref.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input, select, [tabindex="0"]',
        );
        if (!nodes?.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === ref.current)
        ) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="sa-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sa-modal"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div className="sa-modal-heading">
          <div>
            <span className="sa-eyebrow">MOTION / LAB</span>
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
          <button
            className="sa-icon-button"
            aria-label="关闭对话框"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
