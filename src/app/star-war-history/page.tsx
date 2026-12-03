import type { Metadata } from "next";
import { loadStarWarHistory } from "@/lib/star-war-history";
import StarWarHistoryApp from "@/components/star-war-history/StarWarHistoryApp";
import "@/components/star-war-history/star-war-history.css";

export const metadata: Metadata = {
  title: "星球大战编年史 - 一洼绿地",
  description: "结构化时间轴重排的星球大战大事件，含光剑灼烧文字特效。",
};

export default function StarWarHistoryPage() {
  const doc = loadStarWarHistory();

  return (
    <div>
      <style>{`
        .sw-page {
          font-family: "PingFang SC", "Hiragino Sans GB", "Segoe UI", sans-serif;
        }
        .sw-title,
        .sw-eyebrow,
        .sw-era-kicker,
        .sw-rail-title,
        .sw-rail-idx,
        .sw-event-head h3,
        .sw-crawl-lead,
        .sw-markers h2 {
          font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
        }
      `}</style>
      <StarWarHistoryApp doc={doc} />
    </div>
  );
}
