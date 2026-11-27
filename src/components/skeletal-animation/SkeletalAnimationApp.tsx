"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  PRESETS,
  ROLES,
  type Mapping,
  type MotionSettings,
  type PoseKey,
  type PresetId,
} from "@/lib/skeletal-animation/presets";
import type {
  ModelInfo,
  MotionEngine,
  SavedClip,
} from "@/lib/skeletal-animation/engine";
import { Icon, PoseIcon } from "./Icons";
import "./skeletal-animation.css";

type Notice = { message: string; error?: boolean };
const DEFAULT: MotionSettings = {
  preset: "idle",
  duration: 4,
  strength: 1,
  speed: 1,
  mirror: false,
  mapping: {},
  keys: [],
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
  const [mappingOpen, setMappingOpen] = useState(false),
    [helpOpen, setHelpOpen] = useState(false),
    [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState<"current" | "all">("current"),
    [includeOriginal, setIncludeOriginal] = useState(true);
  const [exportName, setExportName] = useState("motion-unit"),
    [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(false),
    [dragging, setDragging] = useState(false),
    [notice, setNotice] = useState<Notice | null>(null);
  const [boneQuery, setBoneQuery] = useState("");
  const duration = activeClip
    ? (engine.current?.duration ?? settings.duration)
    : settings.duration;
  const preset = PRESETS.find((p) => p.id === settings.preset)!;
  const canAnimate = Boolean(info?.bones.length);
  const mapped = Object.keys(settings.mapping).length;
  const notify = useCallback(
    (message: string, error = false) => setNotice({ message, error }),
    [],
  );
  const adopt = useCallback((data: ModelInfo) => {
    setInfo(data);
    setSettings({ ...DEFAULT, mapping: data.mapping });
    setSaved([]);
    setActiveClip("");
    setSelectedBone("");
    setRotation([0, 0, 0]);
    setTime(0);
    setPlaying(true);
    setShowSkeleton(false);
    setWire(false);
    setExportName(
      data.name.endsWith(".glb")
        ? data.name.replace(/\.glb$/i, "")
        : "motion-unit",
    );
  }, []);
  useEffect(() => {
    let cancelled = false;
    import("@/lib/skeletal-animation/engine")
      .then(({ MotionEngine }) => {
        if (cancelled || !viewport.current) return;
        try {
          const e = new MotionEngine(viewport.current);
          engine.current = e;
          e.onTime = (t, p) => {
            setTime(t);
            setPlaying(p);
          };
          adopt(e.demo());
          setReady(true);
        } catch {
          setFatal(
            "三维视窗未能启动。请启用浏览器硬件加速，并使用支持 WebGL 2 的浏览器。",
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
      (k) => k.bone === bone?.name && Math.abs(k.time - time) < 1 / 60,
    );
    setRotation(key?.rotation ?? [0, 0, 0]);
  }, [time, playing, selectedBone, info, settings.keys]);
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
    setLoading(true);
    try {
      const data = await engine.current.load(file);
      adopt(data);
      notify(
        data.bones.length
          ? `已导入 ${data.name}，识别到 ${data.bones.length} 根骨骼。`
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
  const choosePreset = (id: PresetId) => {
    const p = PRESETS.find((p) => p.id === id)!;
    engine.current?.useClip(null);
    setActiveClip("");
    setSettings((s) => ({ ...s, preset: id, duration: p.duration, keys: [] }));
    setRotation([0, 0, 0]);
    setTime(0);
    if (engine.current) {
      engine.current.time = 0;
      engine.current.playing = true;
    }
    setPlaying(true);
  };
  const chooseClip = (id: string) => {
    const e = engine.current;
    if (!e) return;
    const clip = [...e.originalClips, ...saved.map((s) => s.clip)].find(
      (c) => c.uuid === id,
    );
    if (!clip) return;
    e.useClip(clip);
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
      const clip = engine.current!.bake(`${preset.en}_${saved.length + 1}`);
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
    const at = Math.min(duration, Math.round(time * 30) / 30);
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
    <div className="sa-app">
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
            disabled={!ready || loading}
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
              <span className="sa-eyebrow">MOTION LIBRARY</span>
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
                {["全部", "基础", "移动", "表情"].map((c) => (
                  <button
                    key={c}
                    className={category === c ? "active" : ""}
                    onClick={() => setCategory(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="sa-preset-list">
                {PRESETS.filter(
                  (p) => category === "全部" || p.category === category,
                ).map((p) => {
                  const missing = p.required.filter(
                    (r) => !settings.mapping[r as keyof Mapping],
                  );
                  return (
                    <button
                      key={p.id}
                      className={`sa-preset ${settings.preset === p.id && !activeClip ? "active" : ""}`}
                      onClick={() => choosePreset(p.id)}
                      disabled={!canAnimate}
                      title={
                        missing.length
                          ? `${p.description}；缺少 ${missing.length} 个骨骼映射，可在适配面板补充`
                          : p.description
                      }
                    >
                      <div className={`sa-pose sa-pose-${p.id}`}>
                        <PoseIcon pose={p.id} />
                        <span>{p.category}</span>
                      </div>
                      <div className="sa-preset-caption">
                        <strong>{p.name}</strong>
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
              预设为人形骨骼设计
              <br />
              <span>自动适配，也能精细调整</span>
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
              {info?.name.includes("示例角色")
                ? "示例角色 · 随时导入你的 GLB"
                : "模型仅在此浏览器处理"}
            </div>
            {(!ready || loading || fatal) && (
              <div className="sa-loading">
                {!fatal && <span className="sa-spinner" />}
                <strong>
                  {fatal ||
                    (loading ? "正在解析模型与骨骼…" : "正在准备三维工作空间…")}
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
          <section className="sa-timeline" aria-label="动画时间轴">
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
                <small>30 FPS</small>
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
                <input
                  className="sa-scrubber"
                  aria-label="动画进度"
                  type="range"
                  min="0"
                  max={duration}
                  step={1 / 30}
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
            <section className="sa-adjust-section">
              <div className="sa-section-caption">
                当前动作
                <span className="sa-tag">{activeClip ? "已载入" : "预设"}</span>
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
                    label="循环时长"
                    value={settings.duration}
                    min={0.5}
                    max={8}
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
            <section className="sa-adjust-section">
              <button
                className="sa-section-button"
                onClick={() => setMappingOpen(true)}
              >
                <span>
                  <Icon name="bone" size={16} />
                  骨骼适配
                </span>
                <Icon name="chevron" size={15} />
              </button>
              <div className="sa-mapping-status">
                <span>
                  {mapped === ROLES.length ? (
                    <Icon name="check" size={13} />
                  ) : (
                    <Icon name="info" size={13} />
                  )}
                  已映射 {mapped} / {ROLES.length}
                </span>
                <button onClick={() => setMappingOpen(true)}>检查映射</button>
              </div>
              <div className="sa-mapping-bar">
                <i style={{ width: `${(mapped / ROLES.length) * 100}%` }} />
              </div>
              <p className="sa-small-copy">
                {mapped === ROLES.length
                  ? "已识别完整人形骨架，可应用全部预设。"
                  : "未映射的部位保持原姿态。可手动指定骨骼。"}
              </p>
              {!activeClip &&
                preset.required.some(
                  (r) => !settings.mapping[r as keyof Mapping],
                ) && (
                  <p className="sa-warning-copy">
                    当前预设缺少：
                    {preset.required
                      .filter((r) => !settings.mapping[r as keyof Mapping])
                      .map((r) => ROLES.find(([id]) => id === r)?.[1])
                      .join("、")}
                  </p>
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
                          const b = info?.bones.find((b) => b.name === k.bone);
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
                  onChange={(e) => e.target.value && chooseClip(e.target.value)}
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
                disabled={!ready || loading}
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
      {mappingOpen && (
        <Modal
          title="骨骼映射"
          subtitle="自动识别常见命名，也可以为每个部位手动指定骨骼。"
          onClose={() => setMappingOpen(false)}
        >
          <div className="sa-mapping-list">
            {ROLES.map(([role, label]) => (
              <label key={role}>
                <span>
                  {label}
                  <small>{role}</small>
                </span>
                <select
                  value={settings.mapping[role] ?? ""}
                  onChange={(e) => {
                    const mapping = { ...settings.mapping };
                    if (e.target.value) {
                      for (const [key, val] of Object.entries(mapping))
                        if (val === e.target.value)
                          delete mapping[key as keyof Mapping];
                      mapping[role] = e.target.value;
                    } else delete mapping[role];
                    update({ mapping });
                  }}
                >
                  <option value="">未映射</option>
                  {info?.bones.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="sa-modal-note">
            预设适用于 Y 轴向上的人形角色，通过左右腿骨骼推断角色朝向。
            非人形、特殊骨骼轴向或复杂绑定需要手动调整；此工具不会为无骨骼模型自动绑定。
          </p>
          <div className="sa-modal-actions">
            <button
              className="sa-button"
              onClick={() => update({ mapping: info?.mapping ?? {} })}
            >
              恢复自动映射
            </button>
            <button
              className="sa-button sa-primary"
              onClick={() => setMappingOpen(false)}
            >
              完成映射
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
                <h3>选择预设，检查适配</h3>
                <p>
                  支持 Mixamo、VRM
                  和常见人形命名。骨骼适配面板可以补全或更正映射。预设按绑定姿态和骨骼轴向生成，不同模型可能需要微调。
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
                  GLB，可选打包收藏动作，并保留模型原始动画。收藏保存在当前页面内，刷新前请导出。模型不上传服务器。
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
              glTF Binary 2.0<small>30 FPS 烘焙 · 保留模型原始比例</small>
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
