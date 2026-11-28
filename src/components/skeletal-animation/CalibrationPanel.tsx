"use client";
import { useEffect, useRef, useState } from "react";
import { ROLES, type Mapping, type Role } from "@/lib/skeletal-animation/rig";
import {
  GAIN_FIELDS,
  type RigAnalysis,
  type RigCalibration,
} from "@/lib/skeletal-animation/calibration";
import { Icon } from "./Icons";
const GROUPS: [string, string, Role[]][] = [
  ["body", "躯干", ["hips", "spine", "chest", "neck", "head"]],
  ["left-arm", "左臂", ["leftUpperArm", "leftLowerArm", "leftHand"]],
  ["right-arm", "右臂", ["rightUpperArm", "rightLowerArm", "rightHand"]],
  ["left-leg", "左腿", ["leftUpperLeg", "leftLowerLeg", "leftFoot"]],
  ["right-leg", "右腿", ["rightUpperLeg", "rightLowerLeg", "rightFoot"]],
];
const LABELS = Object.fromEntries(ROLES) as Record<Role, string>;
type Props = {
  analysis: RigAnalysis;
  profile: RigCalibration;
  mapping: Mapping;
  bones: { id: string; name: string; depth: number }[];
  onMapping: (mapping: Mapping) => void;
  onProfile: (profile: RigCalibration) => void;
  onSelect: (role: Role, name?: string) => void;
  onAuto: () => void;
  onSave: () => void;
  onCancel: () => void;
  onDownload: () => void;
  onImport: (file: File) => void;
  onPreview: (bind: boolean) => void;
  onReset: () => void;
};
function Slider({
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
    <label className="sa-cal-slider">
      <span>
        {label}
        <output>
          {Number(value.toFixed(2))}
          {suffix}
        </output>
      </span>
      <input
        type="range"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
export default function CalibrationPanel(p: Props) {
  const [tab, setTab] = useState<"mapping" | "proportions" | "pose">("mapping"),
    [group, setGroup] = useState("body"),
    [selected, setSelected] = useState<Role>("hips"),
    [filter, setFilter] = useState(""),
    [bind, setBind] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    p.onSelect(selected, p.mapping[selected]);
    // Highlight the starting joint once, when this character's panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const errors = p.analysis.issues.filter((i) => i.severity === "error"),
    warnings = p.analysis.issues.filter((i) => i.severity === "warning"),
    count = Object.values(p.mapping).filter(Boolean).length;
  const selectRole = (role: Role) => {
    setSelected(role);
    setGroup(GROUPS.find((g) => g[2].includes(role))![0]);
    p.onSelect(role, p.mapping[role]);
  };
  const changeMapping = (role: Role, name: string) => {
    const mapping = { ...p.mapping };
    for (const [other, value] of Object.entries(mapping))
      if (value === name && name) delete mapping[other as Role];
    if (name) mapping[role] = name;
    else delete mapping[role];
    p.onMapping(mapping);
    selectRole(role);
    p.onSelect(role, name);
  };
  const update = (patch: Partial<RigCalibration>) =>
    p.onProfile({ ...p.profile, ...patch, confirmed: false });
  const preview = (value: boolean) => {
    setBind(value);
    p.onPreview(value);
  };
  return (
    <aside className="sa-calibration" aria-label="角色校准面板">
      <header className="sa-cal-header">
        <div>
          <span className="sa-eyebrow">CHARACTER SETUP</span>
          <h2>
            角色校准
            <span className="sa-tag">
              {p.profile.confirmed ? "已保存" : "待确认"}
            </span>
          </h2>
        </div>
        <button
          className="sa-icon-button"
          aria-label="关闭校准并取消修改"
          title="取消本次修改"
          onClick={p.onCancel}
        >
          <Icon name="close" />
        </button>
      </header>
      <div className="sa-cal-tabs" role="tablist" aria-label="校准步骤">
        {[
          ["mapping", "骨骼对应"],
          ["proportions", "身体比例"],
          ["pose", "姿态检查"],
        ].map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id as typeof tab)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="sa-cal-scroll">
        <div className="sa-cal-preview">
          <div>
            <Icon name="bone" size={16} />
            <span>{bind ? "正在查看绑定姿态" : "正在预览当前动作"}</span>
          </div>
          <div className="sa-cal-segment">
            <button
              className={bind ? "active" : ""}
              onClick={() => preview(true)}
            >
              绑定姿态
            </button>
            <button
              disabled={Boolean(errors.length)}
              className={!bind ? "active" : ""}
              onClick={() => preview(false)}
            >
              动作预览
            </button>
          </div>
          <p>
            选择部位会在模型上高亮。也可以直接点模型上的关节，指定给当前部位。左右以角色自身为准。
          </p>
        </div>
        {tab === "mapping" && (
          <>
            <div className="sa-cal-overview">
              <BodyDiagram
                selected={selected}
                mapping={p.mapping}
                issues={p.analysis.issues.flatMap((i) =>
                  i.severity === "error" ? i.roles : [],
                )}
                onSelect={selectRole}
              />
              <div>
                <span className="sa-eyebrow">BONE MATCHING</span>
                <strong>
                  {count}
                  <small> / {ROLES.length}</small>
                </strong>
                <p>部位已对应</p>
                <button className="sa-button sa-small" onClick={p.onAuto}>
                  <Icon name="reset" size={14} />
                  重新自动识别
                </button>
                <span className="sa-cal-legend">
                  名称识别与位置推测
                  <br />
                  均可手动更正
                </span>
              </div>
            </div>
            <div className="sa-cal-group-tabs">
              {GROUPS.map(([id, label, roles]) => (
                <button
                  key={id}
                  className={group === id ? "active" : ""}
                  onClick={() => {
                    setGroup(id);
                    selectRole(roles[0]);
                  }}
                >
                  {label}
                  <small>
                    {roles.filter((r) => p.mapping[r]).length}/{roles.length}
                  </small>
                </button>
              ))}
            </div>
            <div className="sa-cal-search">
              <Icon name="search" size={15} />
              <input
                placeholder="筛选可选骨骼…"
                aria-label="筛选可选骨骼"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
            <div className="sa-cal-mapping-fields">
              {GROUPS.find((g) => g[0] === group)![2].map((role) => (
                <label
                  key={role}
                  className={`${selected === role ? "selected" : ""} ${errors.some((i) => i.roles.includes(role)) ? "has-error" : ""}`}
                >
                  <span>
                    <button type="button" onClick={() => selectRole(role)}>
                      {LABELS[role]}
                      <Icon name="focus" size={13} />
                    </button>
                    <small
                      className={`sa-cal-origin origin-${p.analysis.origins[role] ?? "missing"}`}
                    >
                      {p.analysis.origins[role] === "name"
                        ? "名称识别"
                        : p.analysis.origins[role] === "position"
                          ? "位置推测 · 请核对"
                          : p.analysis.origins[role] === "manual"
                            ? "手动指定"
                            : ["neck", "chest"].includes(role)
                              ? "可选部位"
                              : "未设置"}
                    </small>
                  </span>
                  <select
                    aria-label={`校准${LABELS[role]}骨骼`}
                    value={p.mapping[role] ?? ""}
                    onFocus={() => selectRole(role)}
                    onChange={(e) => changeMapping(role, e.target.value)}
                  >
                    <option value="">不映射此部位</option>
                    {p.bones
                      .filter(
                        (b) =>
                          b.name === p.mapping[role] ||
                          b.name.toLowerCase().includes(filter.toLowerCase()),
                      )
                      .map((b) => (
                        <option key={b.id} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="sa-cal-note">
              <Icon name="info" size={16} />
              <p>
                请对应关节实际控制的部位。上臂对应肩部关节，前臂对应肘关节，小腿对应膝关节；中间的辅助骨可以保留。
              </p>
            </div>
          </>
        )}
        {tab === "proportions" && (
          <>
            <div className="sa-cal-section">
              <h3>自动测量，分别适配</h3>
              <p>
                系统从绑定姿态测量肩宽、髋宽和左右四肢长度。系数用于动作轨迹换算；1×
                使用自动实测结果。
              </p>
              <div className="sa-cal-measure-grid">
                {GAIN_FIELDS.map(([key, label]) => (
                  <div key={key}>
                    <span>{label.split(" / ")[0]}</span>
                    <strong>
                      {p.analysis.metrics[key] === null
                        ? "—"
                        : p.analysis.metrics[key]!.toFixed(3)}
                    </strong>
                    <small>模型单位</small>
                  </div>
                ))}
              </div>
            </div>
            <div className="sa-cal-section">
              <div className="sa-cal-section-title">
                <h3>测量修正系数</h3>
                <button
                  onClick={() =>
                    update({
                      gains: {
                        height: 1,
                        shoulderWidth: 1,
                        hipWidth: 1,
                        leftArm: 1,
                        rightArm: 1,
                        leftLeg: 1,
                        rightLeg: 1,
                      },
                    })
                  }
                >
                  恢复 1×
                </button>
              </div>
              <p>
                自动结果合适时保持默认。动作过宽、步幅或手臂伸展不合适时，分别调整相应部位。
              </p>
              {GAIN_FIELDS.map(([key, label]) => (
                <Slider
                  key={key}
                  label={label}
                  value={p.profile.gains[key]}
                  min={0.5}
                  max={1.5}
                  step={0.01}
                  suffix="×"
                  onChange={(v) =>
                    update({ gains: { ...p.profile.gains, [key]: v } })
                  }
                />
              ))}
            </div>
            <div className="sa-cal-section">
              <button
                className={`sa-toggle-row ${p.profile.armIK ? "active" : ""}`}
                aria-pressed={p.profile.armIK}
                onClick={() => update({ armIK: !p.profile.armIK })}
              >
                <span>双臂 IK 适配</span>
                <i />
              </button>
              <p>
                按各自臂长和肩部位置重算手部轨迹，适合拉弓、双手攻击和交互。肩宽与臂长修正通过此开关生效。
              </p>
            </div>
          </>
        )}
        {tab === "pose" && (
          <>
            <div className="sa-cal-section">
              <h3>角色正面方向</h3>
              <p>
                自动朝向来自左右髋部或肩部。动作前后方向不对时，可手动指定并用视窗“正面”按钮检查。
              </p>
              <label className="sa-cal-field">
                角色朝向
                <select
                  aria-label="角色朝向"
                  value={p.profile.forward}
                  onChange={(e) =>
                    update({
                      forward: e.target.value as RigCalibration["forward"],
                    })
                  }
                >
                  <option value="auto">
                    自动推断
                    {p.analysis.inferredForward
                      ? " · 已找到左右参照"
                      : " · 缺少参照"}
                  </option>
                  <option value="+z">朝向 +Z</option>
                  <option value="-z">朝向 −Z</option>
                  <option value="+x">朝向 +X</option>
                  <option value="-x">朝向 −X</option>
                </select>
              </label>
              <Slider
                label="朝向微调"
                value={p.profile.yaw}
                min={-180}
                max={180}
                step={1}
                suffix="°"
                onChange={(yaw) => update({ yaw })}
              />
            </div>
            <div className="sa-cal-section">
              <h3>落脚高度</h3>
              <p>
                修正整体落脚位置，帮助鞋底对齐视窗地面。数值以角色身高为参照。
              </p>
              <Slider
                label="落脚高度偏移"
                value={p.profile.groundOffset}
                min={-0.25}
                max={0.25}
                step={0.005}
                suffix=" × 身高"
                onChange={(groundOffset) => update({ groundOffset })}
              />
            </div>
            <div className="sa-cal-section">
              <div className="sa-cal-section-title">
                <h3>局部姿态微调</h3>
                <button
                  onClick={() => {
                    const offsets = { ...p.profile.offsets };
                    delete offsets[selected];
                    update({ offsets });
                  }}
                >
                  清除此部位
                </button>
              </div>
              <p>
                修正手掌朝向、肩臂张角或脚掌姿态。修改会跟随该角色应用到各个预设。
              </p>
              <label className="sa-cal-field">
                调整部位
                <select
                  aria-label="姿态微调部位"
                  value={selected}
                  onChange={(e) => selectRole(e.target.value as Role)}
                >
                  {ROLES.map(([role, label]) => (
                    <option disabled={!p.mapping[role]} value={role} key={role}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {["X", "Y", "Z"].map((axis, i) => (
                <Slider
                  key={axis}
                  label={`${LABELS[selected]} ${axis} 校正`}
                  value={p.profile.offsets[selected]?.[i] ?? 0}
                  min={-90}
                  max={90}
                  step={1}
                  suffix="°"
                  onChange={(v) => {
                    const angles: [number, number, number] = [
                      ...(p.profile.offsets[selected] ?? [0, 0, 0]),
                    ];
                    angles[i] = v;
                    update({
                      offsets: { ...p.profile.offsets, [selected]: angles },
                    });
                  }}
                />
              ))}
            </div>
          </>
        )}
        <div className="sa-cal-check">
          <h3>
            <Icon name={errors.length ? "info" : "check"} size={16} />
            {errors.length
              ? `${errors.length} 项对应关系需要修正`
              : "骨骼链检查通过"}
            {warnings.length > 0 && <small>{warnings.length} 条提示</small>}
          </h3>
          {p.analysis.issues.length > 0 ? (
            <ul>
              {p.analysis.issues.map((issue, i) => (
                <li className={issue.severity} key={i}>
                  {issue.message}
                </li>
              ))}
            </ul>
          ) : (
            <p>
              骨骼对应关系和层级未发现异常。建议切换到动作预览，观察脚掌与手臂轨迹。
            </p>
          )}
        </div>
        <div className="sa-cal-section sa-cal-profile">
          <h3>保存为角色配置</h3>
          <label className="sa-cal-field">
            配置名称
            <input
              aria-label="校准配置名称"
              maxLength={80}
              value={p.profile.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <p>
            校准保存在此浏览器。同一骨架再次上传时自动恢复；也可以导出 JSON
            备份或换设备使用。
          </p>
          <div className="sa-cal-file-actions">
            <button className="sa-button sa-small" onClick={p.onDownload}>
              <Icon name="download" size={14} />
              导出配置
            </button>
            <button
              className="sa-button sa-small"
              onClick={() => input.current?.click()}
            >
              <Icon name="upload" size={14} />
              导入配置
            </button>
          </div>
          <input
            ref={input}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) p.onImport(file);
              e.target.value = "";
            }}
          />
          <button className="sa-cal-reset" onClick={p.onReset}>
            重置为自动识别结果
          </button>
        </div>
      </div>
      <footer className="sa-cal-footer">
        <div>
          <Icon name={errors.length ? "info" : "check"} size={15} />
          <span>
            {errors.length
              ? "修正标红的对应关系后可保存"
              : "确认对应关系，将用于所有新制作的动作"}
          </span>
        </div>
        <div>
          <button className="sa-button" onClick={p.onCancel}>
            取消修改
          </button>
          <button
            className="sa-button sa-primary"
            disabled={Boolean(errors.length)}
            onClick={p.onSave}
          >
            <Icon name="check" size={16} />
            保存校准
          </button>
        </div>
      </footer>
    </aside>
  );
}
function BodyDiagram({
  mapping,
  selected,
  issues,
  onSelect,
}: {
  mapping: Mapping;
  selected: Role;
  issues: Role[];
  onSelect: (role: Role) => void;
}) {
  const points: Record<Role, [number, number]> = {
    head: [90, 23],
    neck: [90, 43],
    chest: [90, 65],
    spine: [90, 85],
    hips: [90, 106],
    leftUpperArm: [121, 59],
    leftLowerArm: [137, 89],
    leftHand: [147, 118],
    rightUpperArm: [59, 59],
    rightLowerArm: [43, 89],
    rightHand: [33, 118],
    leftUpperLeg: [105, 116],
    leftLowerLeg: [111, 153],
    leftFoot: [113, 186],
    rightUpperLeg: [75, 116],
    rightLowerLeg: [69, 153],
    rightFoot: [67, 186],
  };
  return (
    <svg
      className="sa-cal-body"
      viewBox="0 0 180 210"
      aria-label="人形骨骼部位示意"
    >
      <path
        d="M90 23v83m-31-47 31 6 31-6M59 59 43 89 33 118m88-59 16 30 10 29M75 116l15-10 15 10M75 116 69 153 67 186m38-70 6 37 2 33"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
      />
      <ellipse
        cx="90"
        cy="23"
        rx="14"
        ry="17"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path d="m57 190 18 2m30 0 18-2" stroke="currentColor" strokeWidth="3" />
      {ROLES.map(([role, label]) => (
        <g
          key={role}
          role="button"
          aria-label={`选择${label}`}
          tabIndex={0}
          className={`sa-cal-node ${mapping[role] ? "mapped" : ""} ${selected === role ? "selected" : ""} ${issues.includes(role) ? "error" : ""}`}
          onClick={() => onSelect(role)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(role);
            }
          }}
        >
          <circle
            cx={points[role][0]}
            cy={points[role][1]}
            r={10}
            className="hit-area"
          />
          <circle cx={points[role][0]} cy={points[role][1]} r={4.5} />
          <title>{label}</title>
        </g>
      ))}
      <text x="17" y="204">
        角色右
      </text>
      <text x="128" y="204">
        角色左
      </text>
    </svg>
  );
}
