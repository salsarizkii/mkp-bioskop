"use strict";

// Original flat illustrations for the demo titles, drawn as SVG shapes.
const ART = {
  "Senja di Pelabuhan": ["#f28c38", ["circle", { cx: 50, cy: 82, r: 30, fill: "#ffd166" }], ["rect", { y: 82, width: 100, height: 68, fill: "#1d4e5f" }],
    ["path", { d: "M22 96h56M34 108h32M14 122h40M60 134h28", stroke: "#f28c38", "stroke-width": 3 }], ["path", { d: "M30 78h34l-7 9H36zM46 78V48l17 26z", fill: "#3a1f16" }]],
  "Orbit Terakhir": ["#16213e", ["circle", { cx: 46, cy: 70, r: 27, fill: "#e8563f" }], ["circle", { cx: 37, cy: 61, r: 7, fill: "#f4a259" }],
    ["ellipse", { cx: 46, cy: 70, rx: 46, ry: 13, fill: "none", stroke: "#f6f1e4", "stroke-width": 2, transform: "rotate(-24 46 70)" }], ["circle", { cx: 80, cy: 116, r: 6, fill: "#f6f1e4" }],
    ["path", { d: "M12 20h2M76 26h2M24 126h2M62 140h2M88 68h2", stroke: "#f6f1e4", "stroke-width": 2 }]],
  "Hujan di Kota Lama": ["#8fb8b0", ["path", { d: "M0 92h22V70h20v30h18V62l14-10 14 10v40h12v48H0z", fill: "#2f4b4f" }], ["path", { d: "M8 78h6v8H8zM28 80h8v9h-8zM68 74h10v11H68z", fill: "#f6d365" }],
    ["path", { d: "M14 8l-8 20M42 4l-8 20M70 12l-8 20M96 6l-8 20M28 36l-8 20M82 40l-8 20", stroke: "#f6f1e4", "stroke-width": 1.8 }],
    ["path", { d: "M26 118c4-24 44-24 48 0z", fill: "#e8563f" }], ["path", { d: "M50 118v20c0 6 9 6 9 0", fill: "none", stroke: "#17140f", "stroke-width": 3 }]],
  "Penjaga Mercusuar": ["#f3e3c3", ["path", { d: "M50 44L0 24v42zM50 44l50-20v42z", fill: "#f2b705" }], ["path", { d: "M40 52h20l7 70H33z", fill: "#f6f1e4" }],
    ["path", { d: "M38 70h24l2 16H36zM35 100h30l1 14H34z", fill: "#c8371f" }], ["path", { d: "M38 36h24v16H38zM36 36l14-12 14 12z", fill: "#17140f" }],
    ["path", { d: "M0 122q17-10 34 0t34 0 32 0v28H0z", fill: "#1d4e5f" }]],
  "Kucing Antariksa": ["#f4a6b8", ["circle", { cx: 50, cy: 76, r: 38, fill: "#f6f1e4", stroke: "#17140f", "stroke-width": 3 }], ["path", { d: "M26 76V48l16 12h16l16-12v28c0 26-48 26-48 0z", fill: "#e8833a" }],
    ["path", { d: "M38 74h6M56 74h6", stroke: "#17140f", "stroke-width": 5, "stroke-linecap": "round" }], ["path", { d: "M46 86l4 4 4-4M14 82l18 3M86 82l-18 3", fill: "none", stroke: "#17140f", "stroke-width": 2 }],
    ["path", { d: "M14 18h8M18 14v8M76 130h10M81 125v10M84 24h6M87 21v6", stroke: "#17140f", "stroke-width": 2 }]],
  "Lampu Merah Terakhir": ["#242320", ["path", { d: "M0 150L40 104h20l40 46z", fill: "#3d3b36" }], ["path", { d: "M50 118v10M50 136v14", stroke: "#f2b705", "stroke-width": 3 }],
    ["rect", { x: 32, y: 18, width: 36, height: 88, rx: 18, fill: "#0e0d0b" }], ["circle", { cx: 50, cy: 37, r: 12, fill: "#ff4a2e" }],
    ["circle", { cx: 50, cy: 62, r: 12, fill: "#4a3d16" }], ["circle", { cx: 50, cy: 87, r: 12, fill: "#173a26" }]],
};
const FALLBACK = ["#2f4b4f", ["circle", { cx: 50, cy: 70, r: 30, fill: "#f2b705" }], ["circle", { cx: 50, cy: 70, r: 9, fill: "#2f4b4f" }], ["path", { d: "M0 122h100v12H0z", fill: "#f6f1e4" }]];

function posterArt(title) {
  const ns = "http://www.w3.org/2000/svg";
  const [background, ...shapes] = ART[title] || FALLBACK;
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 100 150");
  svg.setAttribute("class", "art");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of [["rect", { width: 100, height: 150, fill: background }], ...shapes]) {
    const shape = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg;
}
