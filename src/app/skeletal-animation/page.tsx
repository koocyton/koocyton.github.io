import type { Metadata } from "next";
import SkeletalAnimationApp from "@/components/skeletal-animation/SkeletalAnimationApp";

export const metadata: Metadata = {
  title: "MOTION / LAB · GLB 骨骼动画工作室 - 一洼绿地",
  description:
    "基于 Three.js 的本地游戏骨骼动画工作室。58 个 CC0 关键帧动作，支持骨骼重定向、双腿 IK、根位移、战斗事件与批量 GLB 导出。",
};
export default function SkeletalAnimationPage() {
  return <SkeletalAnimationApp />;
}
