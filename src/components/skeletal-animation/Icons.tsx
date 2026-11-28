import type { CSSProperties } from "react";
export function Icon({
  name,
  size = 18,
  style,
}: {
  name: string;
  size?: number;
  style?: CSSProperties;
}) {
  const paths: Record<string, React.ReactNode> = {
    upload: (
      <>
        <path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5" />
      </>
    ),
    play: <path d="m8 4 12 8-12 8Z" />,
    pause: (
      <>
        <path d="M8 5v14M16 5v14" strokeWidth="4" />
      </>
    ),
    reset: (
      <>
        <path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" />
      </>
    ),
    bone: (
      <>
        <path d="m8 6 10 10M6 8l10 10" />
        <path d="M8 6a3 3 0 1 0-5-3 3 3 0 1 0 3 5m10 10a3 3 0 1 0 5 3 3 3 0 1 0-3-5" />
      </>
    ),
    cube: (
      <>
        <path d="m12 3 9 5v9l-9 5-9-5V8Zm0 10 9-5M12 13 3 8m9 5v9M7.5 5.5l9 5" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
      </>
    ),
    focus: (
      <>
        <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    plus: <path d="M12 4v16M4 12h16" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m8 10 4 4 4-4" />,
    loop: (
      <>
        <path d="m17 2 4 4-4 4M3 10V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4m14 0v2a2 2 0 0 1-2 2H3" />
      </>
    ),
    mirror: (
      <>
        <path d="M12 2v20M8 5 2 18h6ZM16 5l6 13h-6Z" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6m0-10v1" />
      </>
    ),
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 6 6" />
      </>
    ),
    file: (
      <>
        <path d="M14 2H5v20h14V7Zm0 0v5h5M8 12h8m-8 4h6" />
      </>
    ),
    trash: (
      <>
        <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
      </>
    ),
    layers: (
      <>
        <path d="m12 3 10 5-10 5L2 8Zm-9 10 9 5 9-5M3 18l9 5 9-5" />
      </>
    ),
    stop: (
      <>
        <path d="M5 4v16m14-16L7 12l12 8Z" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      aria-hidden="true"
    >
      {paths[name] ?? paths.cube}
    </svg>
  );
}
export function PoseIcon({ pose }: { pose: string }) {
  const poses: Record<string, string> = {
    combat:
      "m29 22 4 16m-3-12-12 2-3-9m15 7 11-6 3-8m-11 26-13 15m13-15 10 15M43 8l9-6",
    tool: "m29 22 3 17m-2-13 10 5 7-13m-17 8-5 8 16 3m-9 2-12 14m12-14 10 14M46 12l-8 5m5-8 8 9",
    sit: "M27 22v16h13v14m-13-14-11 7 5 8m6-27-10 8m10-8 12 8M16 55h30",
    idle: "M30 22v17m0-13-10 8m10-8 10 8m-10 5-7 15m7-15 7 15",
    walk: "m29 22 3 16m-2-12-11 9m11-9 10 5m-8 7-12 13m12-13 10 12",
    run: "m33 22-6 14m3-10-11-4-4 6m15-2 8 9 9-3m-20 4-9 4-5 11m14-15 10 8 9-4",
    wave: "M30 22v17m0-13-10 8m10-8 10-4 3-13m-13 30-7 15m7-15 7 15",
    jump: "M30 22v17m0-13L18 15m12 11 12-11M30 39l-12 5 5 7m7-12 12 5-5 7",
    dance: "m28 22 5 17m-4-13-12 3-4-9m16 6 12 4 5-9m-13 18-13 9m13-9 9 13",
    bow: "m23 26 11 8m-7-5-9 10m9-10 8 11m-1-6-5 10-2 10m2-10 10 10",
    look: "M30 22v17m0-13-10 8m10-8 10 8m-10 5-7 15m7-15 7 15M39 15h9",
    stretch: "M30 22v17m0-13L15 15m15 11 15-11m-15 24-7 15m7-15 7 15",
    nod: "M30 22v17m0-13-10 8m10-8 10 8m-10 5-7 15m7-15 7 15m9-39 3 4 3-4",
    squat: "M30 22v15m0-11L17 23m13 3 13-3m-13 14-12 6 7 10m5-16 12 6-7 10",
    rest: "M30 22v17M14 26h32M30 39l-7 15m7-15 7 15",
  };
  return (
    <svg
      viewBox="0 0 60 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <ellipse
        cx="30"
        cy="57"
        rx="17"
        ry="2"
        fill="currentColor"
        opacity=".06"
        stroke="none"
      />
      <circle
        cx={pose === "bow" ? 18 : pose === "run" ? 35 : 30}
        cy={pose === "bow" ? 22 : 15}
        r="4.3"
      />
      <path d={poses[pose] || poses.idle} />
    </svg>
  );
}
