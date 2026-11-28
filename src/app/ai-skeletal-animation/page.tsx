import type { Metadata } from "next";
import AiSkeletalAnimationApp from "@/components/ai-skeletal-animation/AiSkeletalAnimationApp";
export const metadata: Metadata = {
  title: "MOTION / LAB AI · AI 骨骼动画制作 - 一洼绿地",
  description: "用对话制作 GLB 骨骼动画。AI 从 58 个 CC0 动作中选择参考，生成新关键帧，实时预览并导出 GLB。",
};
export default function AiSkeletalAnimationPage() { return <AiSkeletalAnimationApp />; }
