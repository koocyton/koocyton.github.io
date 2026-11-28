import library from "../../../public/skeletal-animation/motions/library.json";
export { ROLES, autoMap } from "./rig";
export type { Role, Mapping } from "./rig";
import type { Role, Mapping } from "./rig";
export type PoseKey = {
  id: string;
  bone: string;
  time: number;
  rotation: [number, number, number];
};
export type GamePreset = {
  id: string;
  name: string;
  en: string;
  category: string;
  duration: number;
  icon: string;
  description: string;
  required: Role[];
  asset: string;
  source: string;
  pack: string;
  clip: string;
  mode: "loop" | "once" | "hold";
  rate: number;
  events: { name: string; at: number }[];
};
export const PRESETS = library.presets as GamePreset[];
export type PresetId = string;
import type { RigCalibration } from "./calibration";
export type MotionSettings = {
  preset: PresetId;
  duration: number;
  strength: number;
  speed: number;
  mirror: boolean;
  mapping: Mapping;
  keys: PoseKey[];
  rootMotion: boolean;
  footIK: boolean;
  fps: 30 | 60;
  eventPhase?: number;
  calibration?: RigCalibration;
};
export const CATEGORY_NAMES = ["全部", "移动", "战斗", "交互", "采集"];
export const MODE_NAMES = { loop: "循环", once: "单次", hold: "保持末帧" };
export const EVENT_NAMES: Record<string, string> = {
  hit: "命中",
  release: "放箭",
  work: "工具接触",
};
