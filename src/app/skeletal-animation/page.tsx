import type { Metadata } from "next";
import SkeletalAnimationApp from "@/components/skeletal-animation/SkeletalAnimationApp";

export const metadata: Metadata = {
  title: "MOTION / LAB · GLB 骨骼动画工作室 - 一洼绿地",
  description:
    "基于 Three.js 的本地 GLB 骨骼动画编辑器。导入角色，应用动作预设，调整骨骼关键帧，导出包含动画的 GLB。",
};
export default function SkeletalAnimationPage() {
  return <SkeletalAnimationApp />;
}
