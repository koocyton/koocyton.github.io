"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import Link from "next/link";
import { Icon } from "../skeletal-animation/Icons";
import { PRESETS, ROLES, type MotionSettings } from "@/lib/skeletal-animation/presets";
import type { ModelInfo, MotionEngine, GameClip } from "@/lib/skeletal-animation/engine";
import { loadSavedCalibration } from "@/lib/skeletal-animation/calibration-storage";
import { animationClip, demonstrationData, localMotionQuery, referenceData, rigContext, validateAnimation, type AnimationData, type SampledMotion } from "@/lib/ai-skeletal-animation/motion";
import { completionsUrl, isDeepSeek, listModels, planMotion, produceMotion, type ApiExchange, type ApiSettings, type ChatMessage } from "@/lib/ai-skeletal-animation/api";
import "./ai-skeletal-animation.css";

type Message = ChatMessage & { id: string; error?: boolean; references?: string[]; exchanges?: ApiExchange[] };
function formatBody(text: string) {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}
function ExchangeTrace({ items, onOpen }: { items: ApiExchange[]; onOpen: (title: string, text: string) => void }) {
  if (!items.length) return null;
  return <pre className="aim-trace">{items.map((item, index) => {
    const last = index === items.length - 1, only = items.length === 1;
    const head = index === 0 ? "» ┳ " : last ? "└ " : "├ ";
    const tail = only || last ? "    └ " : "│   └ ";
    return <div key={`${item.url}-${index}`}><div>{head}post  {item.url.replace(/^https?:\/\//, "")} <button type="button" className="aim-trace-body" onClick={() => onOpen("request body", item.request)}>{"{request_body}"}</button></div><div>{tail}<button type="button" className="aim-trace-body" onClick={() => onOpen("response body", item.response)}>{"{response_body}"}</button></div></div>;
  })}</pre>;
}
type Created = { id: string; clip: GameClip; data: AnimationData; references: string[] };
const INITIAL: ApiSettings = { baseUrl: "https://api.openai.com/v1", apiKey: "", model: "gpt-4.1" };
const SUGGESTIONS = ["生成一个轻松的招手动画", "制作一个蓄力后向前挥剑的动作", "生成一个小心翼翼的潜行动画"];
const errorText = (error: unknown) => error instanceof Error ? error.message : "操作失败，请重试。";
function download(data: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name.replace(/[\\/:*?"<>|]/g, "_"); a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export default function AiSkeletalAnimationApp() {
  const viewport = useRef<HTMLDivElement>(null), layout = useRef<HTMLDivElement>(null), fileInput = useRef<HTMLInputElement>(null), chatEnd = useRef<HTMLDivElement>(null);
  const engine = useRef<MotionEngine | null>(null), request = useRef<AbortController | null>(null), locked = useRef(false);
  const [info, setInfo] = useState<ModelInfo | null>(null), [fatal, setFatal] = useState("");
  const [settings, setSettings] = useState<ApiSettings>(INITIAL), [panel, setPanel] = useState<"chat" | "settings">("chat");
  const modelsRequest = useRef<AbortController | null>(null), modelsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [models, setModels] = useState<string[]>([]), [modelsStatus, setModelsStatus] = useState<"idle" | "loading" | "loaded" | "error">("idle"), [modelsError, setModelsError] = useState("");
  const [input, setInput] = useState(""), [messages, setMessages] = useState<Message[]>([]), [phase, setPhase] = useState(""), [liveExchanges, setLiveExchanges] = useState<ApiExchange[]>([]), [bodyView, setBodyView] = useState<{ title: string; text: string } | null>(null);
  const exchanges = useRef<ApiExchange[]>([]);
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [exporting, setExporting] = useState(false), [notice, setNotice] = useState("");
  const [created, setCreated] = useState<Created[]>([]), [active, setActive] = useState(""), [selectedRefs, setSelectedRefs] = useState<string[]>([]);
  const [playing, setPlaying] = useState(true), [loop, setLoop] = useState(true), [time, setTime] = useState(0), [duration, setDuration] = useState(4), [skeleton, setSkeleton] = useState(false), [grid, setGrid] = useState(true);
  const [share, setShare] = useState(70), [libraryOpen, setLibraryOpen] = useState(false), [query, setQuery] = useState(""), [rigOpen, setRigOpen] = useState(false);
  const [mapping, setMapping] = useState<MotionSettings["mapping"]>({});
  const activity = busy || loading || exporting;
  const current = created.find((c) => c.id === active);
  let connectionEndpoint = "", deepseekConnection = false;
  try { connectionEndpoint = completionsUrl(settings.baseUrl); deepseekConnection = isDeepSeek(settings.baseUrl); } catch { /* Show invalid addresses in settings without interrupting rendering. */ }
  const addMessage = (content: string, extra: Partial<Message> = {}) => setMessages((m) => [...m, { id: crypto.randomUUID(), role: "assistant", content, ...extra }]);
  function adopt(data: ModelInfo, e: MotionEngine) {
    const restored = loadSavedCalibration(data.analysis.fingerprint, data.bones.map((b) => b.name)) ?? data.embeddedCalibration;
    const base: MotionSettings = { preset: "idle", duration: PRESETS.find((p) => p.id === "idle")!.duration, strength: 1, speed: 1, mirror: false, mapping: restored?.mapping ?? data.mapping, calibration: restored?.calibration ?? data.calibration, keys: [], rootMotion: false, footIK: true, fps: 30 };
    e.configure(base); e.useClip(null); e.playing = true; e.loop = true; e.grid.visible = true; e.skeleton(false);
    setMapping(base.mapping); setInfo(data); setCreated([]); setActive(""); setSelectedRefs([]); setMessages([]); setTime(0); setPlaying(true); setLoop(true); setDuration(e.duration); setSkeleton(false); setGrid(true);
  }
  useEffect(() => {
    let disposed = false;
    import("@/lib/skeletal-animation/engine").then(async ({ MotionEngine }) => {
      if (disposed || !viewport.current) return;
      try {
        const e = new MotionEngine(viewport.current); engine.current = e;
        e.onTime = (t, p) => { if (!disposed) { setTime(t); setPlaying(p); } };
        const data = e.demo(); await e.preparePreset("idle");
        if (!disposed) adopt(data, e);
      } catch (error) { if (!disposed) setFatal(errorText(error)); }
    }).catch((error) => { if (!disposed) setFatal(errorText(error)); });
    try {
      const saved = JSON.parse(localStorage.getItem("ai-motion-connection") || "null");
      if (typeof saved?.baseUrl === "string" && typeof saved?.model === "string") setSettings({ baseUrl: saved.baseUrl, model: saved.model, apiKey: "" });
    } catch { /* Optional connection preferences; keys never persist. */ }
    return () => { disposed = true; request.current?.abort(); engine.current?.dispose(); engine.current = null; };
  }, []);
  useEffect(() => {
    const chat = chatEnd.current?.parentElement;
    chat?.scrollTo({ top: chat.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, [messages, phase]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 9000); return () => clearTimeout(timer);
  }, [notice]);
  const refreshModels = useCallback(async () => {
    if (modelsTimer.current) { clearTimeout(modelsTimer.current); modelsTimer.current = null; }
    modelsRequest.current?.abort();
    const controller = new AbortController();
    modelsRequest.current = controller;
    setModelsStatus("loading"); setModelsError("");
    try {
      const available = await listModels({ baseUrl: settings.baseUrl, apiKey: settings.apiKey }, controller.signal);
      if (controller.signal.aborted || modelsRequest.current !== controller) return;
      setModels(available); setModelsStatus("loaded");
    } catch (error) {
      if (controller.signal.aborted || modelsRequest.current !== controller) return;
      setModelsStatus("error"); setModelsError(errorText(error));
    } finally { if (modelsRequest.current === controller) modelsRequest.current = null; }
  }, [settings.baseUrl, settings.apiKey]);
  useEffect(() => {
    setModels([]); setModelsStatus("idle"); setModelsError("");
    // Wait until typing settles; changing credentials invalidates older results.
    if (settings.apiKey.trim() && settings.baseUrl.trim()) {
      modelsTimer.current = setTimeout(() => void refreshModels(), 700);
    }
    return () => {
      if (modelsTimer.current) { clearTimeout(modelsTimer.current); modelsTimer.current = null; }
      modelsRequest.current?.abort(); modelsRequest.current = null;
    };
  }, [refreshModels, settings.apiKey, settings.baseUrl]);
  function updateConnection(patch: Partial<ApiSettings>) {
    const next = { ...settings, ...patch }; setSettings(next);
    try { localStorage.setItem("ai-motion-connection", JSON.stringify({ baseUrl: next.baseUrl, model: next.model })); } catch { /* Memory still works. */ }
  }
  async function load(file?: File) {
    const e = engine.current; if (!file || !e || locked.current) return;
    locked.current = true; setLoading(true); setNotice("");
    try {
      const data = await e.load(file); adopt(data, e);
      if (!data.bones.length) setNotice("模型已导入，但没有骨骼。请先在 Blender 等工具中完成骨骼与蒙皮绑定。");
      else if (data.analysis.issues.some((i) => i.severity === "error")) { setRigOpen(true); setNotice("请核对骨骼映射；复杂角色可先在 51 工作室校准、导出后再导入。"); }
    } catch (error) { setNotice(errorText(error)); }
    finally { locked.current = false; setLoading(false); if (fileInput.current) fileInput.current.value = ""; }
  }
  async function preview(id: string) {
    const e = engine.current; if (!e?.settings || locked.current) return;
    locked.current = true; setLoading(true);
    try {
      await e.preparePreset(id);
      const p = PRESETS.find((preset) => preset.id === id)!;
      e.useClip(null); e.configure({ ...e.settings, preset: id, duration: p.duration, keys: [], speed: 1 }); e.time = 0; e.playing = true; e.loop = p.mode === "loop";
      setActive(`preset:${id}`); setTime(0); setPlaying(true); setLoop(e.loop); setDuration(e.duration);
    } catch (error) { setNotice(errorText(error)); }
    finally { locked.current = false; setLoading(false); }
  }
  function useClip(clip: GameClip, id: string) {
    const e = engine.current; if (!e || locked.current) return;
    e.useClip(clip); e.playing = true; setActive(id); setTime(0); setPlaying(true); setLoop(e.loop); setDuration(clip.duration);
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    const e = engine.current, text = input.trim();
    if (!text || !e || !info || locked.current) return;
    if (!info.bones.length) { setNotice("需要先导入带骨骼和蒙皮的 GLB。"); return; }
    if (!settings.baseUrl.trim() || !settings.model.trim()) { setPanel("settings"); setNotice("请先填写 API 地址和模型。"); return; }
    let endpoint: URL;
    try { endpoint = new URL(completionsUrl(settings.baseUrl)); }
    catch (error) { setPanel("settings"); setNotice(errorText(error)); return; }
    if (endpoint.hostname === "api.openai.com" && !settings.apiKey.trim()) { setPanel("settings"); setNotice("请先填写 OpenAI API Key。"); return; }
    const analysis = e.analyze(mapping, e.settings?.calibration);
    if (analysis.issues.some((issue) => issue.severity === "error")) { setRigOpen(true); setNotice("请先修正骨骼映射中的错误，再生成动画。"); return; }
    locked.current = true; setBusy(true); setPanel("chat"); setInput(""); setSelectedRefs([]); setBodyView(null);
    exchanges.current = []; setLiveExchanges([]);
    const onExchange = (exchange: ApiExchange) => { exchanges.current = [...exchanges.current, exchange]; setLiveExchanges(exchanges.current); };
    const takeExchanges = () => { const snapshot = exchanges.current; exchanges.current = []; setLiveExchanges([]); return snapshot; };
    const controller = new AbortController(); request.current = controller;
    const history: ChatMessage[] = [...messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content })), { role: "user", content: text }];
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: "user", content: text }]);
    try {
      const preset = PRESETS.find((item) => item.id === e.settings?.preset);
      const original = info.originalClips.find((clip) => clip.id === active);
      const demonstrating = current ? { name: current.data.name, source: "已生成动画" } : active.startsWith("preset:") ? { name: PRESETS.find((item) => `preset:${item.id}` === active)?.name ?? "预置预览", source: "预置预览" } : original ? { name: original.name, source: "模型原有动画" } : { name: preset?.name ?? "当前演示", source: "正在播放的动作" };
      setPhase("AI 正在判断这是新创建还是修改当前演示…");
      const rig = rigContext(e);
      const plan = await planMotion({ ...settings }, history, rig, controller.signal, setPhase, demonstrating, onExchange);
      controller.signal.throwIfAborted();
      addMessage(plan.message, { references: plan.references, ...(plan.intent === "chat" ? { exchanges: takeExchanges() } : {}) });
      if (plan.intent === "chat") return;
      const generationHistory: ChatMessage[] = [...history, { role: "assistant", content: plan.message }];
      let refs: Awaited<ReturnType<typeof referenceData>> = [];
      let revision: { demonstration: unknown; userRequest: string } | undefined;
      const cache = new Map<string, SampledMotion>();
      if (plan.intent === "revise") {
        setPhase("正在读取当前演示动画的核心数据…");
        const demonstration = demonstrationData(e);
        cache.set("demonstration", demonstration);
        revision = { demonstration, userRequest: text };
        controller.signal.throwIfAborted();
        setPhase("正在把当前需求发给 AI 修改，不携带之前的对话…");
      } else if (plan.references.length) {
        setSelectedRefs(plan.references); setPhase(`正在读取并发送 ${plan.references.length} 个参考动作的关键帧…`);
        refs = await referenceData(e, plan.references, controller.signal);
        refs.forEach((reference) => cache.set(reference.id, reference));
        controller.signal.throwIfAborted(); setPhase(`正在发送 ${refs.length} 个参考动作的骨架、位移和旋转数据，AI 正在制作新动画…`);
      } else {
        setSelectedRefs([]);
        setPhase("AI 决定不参考动作库，正在把角色骨架发给 AI 直接制作…");
      }
      const execute = async (requests: Parameters<typeof localMotionQuery>[1]) => {
        setPhase("AI 需要更多判断，正在本地计算…");
        return localMotionQuery(e, requests, cache, controller.signal);
      };
      const output = await produceMotion({ ...settings }, plan.intent === "revise" ? [] : generationHistory, rig, refs, null, controller.signal, setPhase, { revision, execute, onExchange });
      controller.signal.throwIfAborted();
      const roles = Object.fromEntries(Object.entries(e.settings?.mapping ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
      const validate = (value: unknown) => validateAnimation(value, info.bones.map((b) => b.name), rig.rootLocalHeight, e.settings?.mapping.hips, rig.rootRestPosition, roles);
      let data: AnimationData;
      try { data = validate(output); }
      catch (error) {
        if (!errorText(error).startsWith("AI 动画数据无效：")) throw error;
        controller.signal.throwIfAborted();
        setPhase("动画数据未通过校验，AI 正在修正一次…");
        const corrected = await produceMotion({ ...settings }, plan.intent === "revise" ? [] : generationHistory, rig, refs, null, controller.signal, setPhase, { revision, repair: { error: errorText(error), animation: output }, execute, onExchange });
        controller.signal.throwIfAborted();
        try { data = validate(corrected); }
        catch (correctionError) { throw Error(`AI 修正后仍未通过校验：${errorText(correctionError)}。本次未添加动画，请调整描述后重试。`); }
      }
      const clip = animationClip(data, e.settings?.mapping.hips), id = crypto.randomUUID();
      setCreated((clips) => [...clips, { id, clip, data, references: plan.references }]);
      e.useClip(clip); e.playing = true; setActive(id); setTime(0); setDuration(clip.duration); setPlaying(true); setLoop(e.loop);
      const summary = `${data.duration.toFixed(2)} 秒，${data.tracks.length} 条骨骼轨道，${data.loop ? "循环播放" : "单次播放"}。${data.normalization?.length ? `${data.normalization.join("；")}。` : ""}`;
      addMessage(plan.intent === "revise" ? `已按当前演示修改为「${data.name}」：${summary}可以继续说明要改的地方，或下载包含此动画的 GLB。` : `已新建「${data.name}」：${summary}可以继续描述新动作或修改，或下载包含此动画的 GLB。`, { exchanges: takeExchanges() });
    } catch (error) {
      addMessage(controller.signal.aborted ? "已停止生成，本次未添加动画。可以修改描述后重试。" : errorText(error), { error: true, exchanges: takeExchanges() });
    } finally { if (request.current === controller) request.current = null; locked.current = false; setBusy(false); setPhase(""); }
  }
  async function exportGlb() {
    const e = engine.current; if (!e || locked.current || !created.length) return;
    locked.current = true; setExporting(true);
    try {
      const data = await e.export(created.map((c) => c.clip), true);
      download(data, "model/gltf-binary", `${info?.name.replace(/\.glb$/i, "") || "character"}-ai.glb`);
      setNotice(`已导出 ${created.length} 个 AI 动画，并保留模型原有动画。`);
    } catch (error) { setNotice(errorText(error)); }
    finally { locked.current = false; setExporting(false); }
  }
  function changeMapping(role: (typeof ROLES)[number][0], name: string) {
    const e = engine.current; if (!e?.settings || activity) return;
    const next = { ...mapping };
    for (const [key, value] of Object.entries(next)) if (value === name && name) delete next[key as keyof typeof next];
    if (name) next[role] = name; else delete next[role];
    e.configure({ ...e.settings, mapping: next }); setMapping(next);
  }
  const clips = [...(info?.originalClips.map((c) => ({ id: c.id, name: c.name, original: true })) ?? []), ...created.map((c) => ({ id: c.id, name: c.data.name, original: false }))];
  const activeName = current?.data.name ?? (active.startsWith("preset:") ? PRESETS.find((p) => `preset:${p.id}` === active)?.name : clips.find((c) => c.id === active)?.name) ?? "待机 · 预置预览";
  return <div className="aim-app">
    <header className="aim-header">
      <Link href="/" className="aim-brand"><span className="aim-brand-icon"><Icon name="bone" size={23} /></span><span>MOTION <span className="aim-muted">/</span> LAB <b>AI</b><small>用语言，赋予角色动作</small></span></Link>
      <div className="aim-header-actions"><Link href="/skeletal-animation/">手动工作室</Link><button className="aim-button aim-primary" onClick={exportGlb} disabled={!created.length || activity}><Icon name="download" />{exporting ? "正在导出…" : "导出 GLB"}<span className="aim-count">{created.length}</span></button></div>
    </header>
    <div className="aim-layout" ref={layout} style={{ "--preview-share": `${share}%` } as CSSProperties}>
      <section className="aim-preview" aria-label="3D 动画预览">
        <div className="aim-preview-bar"><div><span className="aim-eyebrow">VIEWPORT</span><strong title={info?.name}>{loading ? "正在加载…" : info?.name || "正在启动三维视窗…"}</strong></div><button className="aim-button" disabled={!info || activity} onClick={() => fileInput.current?.click()}><Icon name="upload" />导入 GLB</button><input ref={fileInput} type="file" accept=".glb" hidden onChange={(event) => void load(event.target.files?.[0])} /></div>
        <div className="aim-stage" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void load(e.dataTransfer.files[0]); }}>
          <div className="aim-canvas" ref={viewport} />
          {fatal && <div className="aim-fatal" role="alert"><Icon name="info" /><p>{fatal}</p><button className="aim-button" onClick={() => window.location.reload()}>重新加载</button></div>}
          <div className="aim-stage-label"><span className="aim-eyebrow">PERSPECTIVE</span><span>{info ? `${info.bones.length} 骨骼 · ${info.meshes} 网格` : "THREE.JS"}</span></div>
          <div className="aim-view-tools">
            <button title="显示骨骼" aria-label="显示骨骼" aria-pressed={skeleton} disabled={!info} onClick={() => { engine.current?.skeleton(!skeleton); setSkeleton(!skeleton); }}><Icon name="bone" /></button>
            <button title="显示网格" aria-label="显示网格" aria-pressed={grid} onClick={() => { if (engine.current) engine.current.grid.visible = !grid; setGrid(!grid); }}><Icon name="grid" /></button>
            <button title="聚焦角色" aria-label="聚焦角色" onClick={() => engine.current?.focus()}><Icon name="focus" /></button>
          </div>
          {!created.length && <div className="aim-stage-hint"><span>你的角色，下一个动作。</span><p>导入 GLB，或用示例角色开始创作</p></div>}
          <div className="aim-orbit-hint">拖动旋转 · 滚轮缩放 · 右键平移</div>
        </div>
        <div className="aim-transport"><button aria-label={playing ? "暂停" : "播放"} disabled={!info || activity} onClick={() => { if (engine.current) engine.current.playing = !playing; setPlaying(!playing); }}><Icon name={playing ? "pause" : "play"} /></button><button aria-label="回到起点" disabled={!info || activity} onClick={() => { if (engine.current) engine.current.time = 0; setTime(0); }}><Icon name="stop" /></button><span className="aim-clip-name">{activeName}</span><span className="aim-time">{time.toFixed(2)} / {duration.toFixed(2)}s</span><button aria-label="循环播放" aria-pressed={loop} disabled={!info || activity} onClick={() => { if (engine.current) engine.current.loop = !loop; setLoop(!loop); }}><Icon name="loop" /></button></div>
        <div className="aim-scrubber"><input aria-label="动画时间轴" type="range" min="0" max={duration} step="0.001" value={Math.min(time, duration)} disabled={!info || activity} onChange={(event) => { const t = Number(event.target.value); if (engine.current) { engine.current.time = t; engine.current.playing = false; } setTime(t); setPlaying(false); }} /><div><span>0s</span><span>{(duration / 2).toFixed(1)}s</span><span>{duration.toFixed(1)}s</span></div></div>
        <div className="aim-animation-shelf"><div className="aim-shelf-title"><span>角色动画 <b>{clips.length}</b></span><button aria-expanded={libraryOpen} onClick={() => setLibraryOpen(!libraryOpen)}><Icon name="layers" size={16} />预置参考库 · {PRESETS.length}<Icon name="chevron" size={14} /></button></div>
          <div className="aim-clip-list">{clips.length ? clips.map((clip) => <button key={clip.id} className={active === clip.id ? "is-active" : ""} disabled={activity} onClick={() => { const c = clip.original ? engine.current?.originalClips.find((c) => c.uuid === clip.id) : created.find((c) => c.id === clip.id)?.clip; if (c) useClip(c, clip.id); }}><Icon name="play" size={14} /><span>{clip.name}</span><small>{clip.original ? "GLB" : "AI"}</small></button>) : <p className="aim-empty-clips">生成的动画会出现在这里，并随 GLB 一起导出。</p>}</div>
          {libraryOpen && <div className="aim-library"><input aria-label="搜索预置动作" placeholder="搜索动作、分类…" value={query} onChange={(e) => setQuery(e.target.value)} /><div>{PRESETS.filter((p) => `${p.name} ${p.en} ${p.category}`.toLowerCase().includes(query.toLowerCase())).map((p) => <button key={p.id} disabled={!info?.bones.length || activity} className={active === `preset:${p.id}` ? "is-active" : ""} title={p.description} onClick={() => void preview(p.id)}>{p.name}<small>{p.category}</small></button>)}</div><p>与 51 工作室共享的 CC0 动作。点击可预览；参考由 AI 按需求选择。</p></div>}
        </div>
      </section>
      <div className="aim-divider" role="separator" aria-label="调整预览与对话宽度" aria-orientation="vertical" tabIndex={0} aria-valuenow={Math.round(share)} aria-valuemin={35} aria-valuemax={80} onDoubleClick={() => setShare(70)} onKeyDown={(event) => { if (["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) { event.preventDefault(); setShare((v) => event.key === "Home" ? 70 : Math.min(80, Math.max(35, v + (event.key === "ArrowRight" ? 2 : -2)))); } }} onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }} onPointerMove={(event) => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) return; const rect = layout.current!.getBoundingClientRect(); setShare(Math.max(35, Math.min(80, (event.clientX - rect.left) / rect.width * 100))); }} onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}><span /></div>
      <aside className="aim-assistant" aria-label="AI 对话和配置">
        <div className="aim-tabs"><button className={panel === "chat" ? "is-active" : ""} onClick={() => setPanel("chat")}>创作对话</button><button className={panel === "settings" ? "is-active" : ""} onClick={() => setPanel("settings")}>连接设置</button><span>AI ASSISTANT</span></div>
        {panel === "settings" ? <div className="aim-settings">
          <span className="aim-eyebrow">CONNECTION</span><h2>连接你的 AI</h2><p>支持 OpenAI、DeepSeek 和 OpenAI 兼容服务。</p>
          <label>API Base URL<input type="text" value={settings.baseUrl} disabled={busy} onChange={(e) => updateConnection({ baseUrl: e.target.value })} placeholder="https://api.openai.com/v1" /></label>
          <p className="aim-endpoint" role="status">{connectionEndpoint ? <>本次请求将发送至 <code>{connectionEndpoint}</code><span>{deepseekConnection ? "DeepSeek · JSON Output" : "Structured Outputs"}</span></> : "请填写有效的 API 地址。"}</p>
          <label>API Key / 代理访问令牌<input type="password" autoComplete="off" spellCheck={false} value={settings.apiKey} disabled={busy} onChange={(e) => updateConnection({ apiKey: e.target.value })} placeholder="sk-…" /></label><p className="aim-field-note">密钥仅保留在当前页面内存中，刷新后清除；请求发送至上方地址。</p>
          <div className="aim-model-settings">
            <div className="aim-model-heading"><label htmlFor="aim-model-select">模型</label><button type="button" disabled={busy || modelsStatus === "loading" || !settings.baseUrl.trim()} onClick={() => void refreshModels()}><Icon name="reset" size={14} />{modelsStatus === "loading" ? "正在刷新…" : "刷新模型"}</button></div>
            <select id="aim-model-select" aria-label="可用模型" value={models.includes(settings.model) ? settings.model : ""} disabled={busy || !models.length} onChange={(e) => { if (e.target.value) updateConnection({ model: e.target.value }); }}>
              <option value="">{models.length ? "选择接口返回的模型" : "暂无模型列表，可手动输入"}</option>
              {models.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
            <input aria-label="模型名称（可手动输入）" value={settings.model} disabled={busy} onChange={(e) => updateConnection({ model: e.target.value })} placeholder="输入或选择模型名" />
            <p className={`aim-model-status ${modelsStatus === "error" ? "is-error" : ""}`} role="status">{modelsStatus === "loading" ? "正在读取当前 Key 可访问的模型…" : modelsStatus === "loaded" ? models.length ? `已获取 ${models.length} 个模型${models.includes(settings.model) ? "" : "；当前模型未在列表中，仍可手动填写"}。` : "接口返回的模型列表为空，可手动填写模型名。" : modelsStatus === "error" ? modelsError : "填写 Key 后自动获取模型，也可点击刷新。"}</p>
            <p className="aim-model-note">{deepseekConnection ? "请从列表选择 DeepSeek 模型；直连会使用 JSON Output，生成数据仍经过客户端校验。" : "列表由当前接口返回；生成动画需要模型支持 Structured Outputs。"}</p>
          </div>
          <button className="aim-button aim-primary" onClick={() => setPanel("chat")}>完成，开始创作</button>
          <details className="aim-help"><summary>跨域如何解决？</summary><p>不同域名可以通过 CORS 通信，前提是 API 服务允许当前网站来源，以及 Authorization、Content-Type 请求头。网页端无法自行关闭 CORS。</p><p>推荐：由 Nginx 将同域 /api/ai/ 转发到自己的代理；Base URL 填 /api/ai/v1。静态站也可以单独部署代理，允许本站 Origin，再填写代理的 HTTPS 地址。</p><p>本仓库提供 <code>npm run proxy:ai-motion</code> 和部署文档 <code>docs/ai-skeletal-animation.md</code>。不要使用 no-cors，它无法读取响应。</p><p>从 HTTPS 网站调用本机 <code>http://127.0.0.1</code> 转发时，浏览器会先拦截混合内容。页面向回环地址声明了目标地址空间；若仍失败，请在该网站的权限中允许回环网络。</p><p>API Key 必须与当前服务商对应；DeepSeek Key 用于 DeepSeek，OpenAI Key 用于 OpenAI。ChatGPT 订阅不等同于这里的 API 额度。生产环境可将 Key 放代理服务端，并用独立令牌验证访问。</p><a href="https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety" target="_blank" rel="noreferrer">OpenAI 密钥安全说明</a></details>
        </div> : <>
          <div className="aim-connection-summary"><span className="aim-model">{settings.model || "未设置模型"}</span><button onClick={() => setPanel("settings")}>{settings.apiKey ? "调整连接" : "配置 API Key"}<Icon name="chevron" size={13} /></button></div>
          <div className="aim-chat" aria-live="polite" aria-relevant="additions text">
            {!messages.length && <div className="aim-welcome"><div className="aim-spark">✧</div><span className="aim-eyebrow">FROM WORDS TO MOTION</span><h1>想让角色<br />做些什么？</h1><p>描述一段新动作时，AI 自己决定要不要参考动作库、参考哪几个。不参考时，会按当前角色骨架直接制作。若是在改当前演示，AI 会读取这份动画的核心数据后再修改。</p><div className="aim-suggestions">{SUGGESTIONS.map((text) => <button key={text} onClick={() => setInput(text)} disabled={activity}><Icon name="plus" size={15} />{text}</button>)}</div><div className="aim-flow">新创建或修改 <span>·</span> 读取核心数据 <span>·</span> 生成动作</div></div>}
            {messages.map((m) => <div key={m.id} className={`aim-message ${m.role === "user" ? "is-user" : ""} ${m.error ? "is-error" : ""}`}><span className="aim-message-role">{m.role === "user" ? "你" : "MOTION AI"}</span><div>{m.content}</div>{Boolean(m.references?.length) && <div className="aim-reference-tags">{m.references!.map((id) => <span key={id}><Icon name="layers" size={12} />{PRESETS.find((p) => p.id === id)?.name}</span>)}</div>}{m.exchanges && <ExchangeTrace items={m.exchanges} onOpen={(title, text) => setBodyView({ title, text })} />}</div>)}
            {liveExchanges.length > 0 && <ExchangeTrace items={liveExchanges} onOpen={(title, text) => setBodyView({ title, text })} />}
            {phase && <div className="aim-progress" role="status"><span className="aim-spinner" />{phase}</div>}<div ref={chatEnd} />
          </div>
          <div className="aim-compose-area">{selectedRefs.length > 0 && <div className="aim-active-refs">本次新建参考：{selectedRefs.map((id) => PRESETS.find((p) => p.id === id)?.name).join("、")}</div>}<div className="aim-editing">正在演示「{activeName}」。新动作会新建；说明要改哪里，则会修改这份演示。</div><form onSubmit={(event) => void send(event)} className="aim-composer"><textarea aria-label="描述你想制作或修改的动画" placeholder="例如：让角色开心地挥手；或把当前动作改慢一点…" value={input} maxLength={4000} disabled={busy || loading} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} /><div><span>Enter 发送 · Shift + Enter 换行</span>{busy ? <button type="button" className="aim-send" onClick={() => request.current?.abort()}>停止</button> : <button className="aim-send" type="submit" disabled={!input.trim() || !info?.bones.length || activity}>发送</button>}</div></form><p className="aim-privacy">仅发送骨架与动作数据，模型网格和纹理留在本地。</p></div>
        </>}
        <details className="aim-rig" open={rigOpen} onToggle={(event) => setRigOpen(event.currentTarget.open)}><summary>骨骼映射 <span>{Object.keys(mapping).length} / {ROLES.length}</span></summary><div><p>自动识别当前人形骨架。复杂比例可先在 <Link href="/skeletal-animation/">手动工作室</Link> 校准。</p>{ROLES.map(([role, label]) => <label key={role}>{label}<select aria-label={`${label}骨骼`} disabled={!info || activity || created.length > 0} value={mapping[role] ?? ""} onChange={(event) => changeMapping(role, event.target.value)}><option value="">未映射</option>{info?.bones.map((b) => <option value={b.name} key={b.id}>{b.name}</option>)}</select></label>)}{created.length > 0 && <p>已有生成动画，重新导入模型后可调整映射。</p>}</div></details>
      </aside>
    </div>
    {notice && <div className="aim-toast" role="status"><Icon name="info" /><span>{notice}</span><button aria-label="关闭提示" onClick={() => setNotice("")}><Icon name="close" size={16} /></button></div>}
    {bodyView && <div className="aim-body-window" role="dialog" aria-label={bodyView.title}><header><strong>{bodyView.title}</strong><button type="button" onClick={() => setBodyView(null)}>关闭</button></header><pre>{formatBody(bodyView.text)}</pre></div>}
  </div>;
}
