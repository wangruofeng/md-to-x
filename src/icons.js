// Paths share a 24 × 24 grid. Use currentColor for theme and button states.
const paths = {
  eraser: "M4 16a2 2 0 0 1 0-3L14 3a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3L11 20H8l-4-4ZM8 9l7 7M11 20h11",
  upload: "M12 15V3m-5 5 5-5 5 5M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14m0 3v.2",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6v6h6M8 12h8m-8 4h6",
  bold: "M6 12h8a4 4 0 0 0 0-8H6v16h9a4 4 0 0 0 0-8h-1",
  italic: "M10 4h10M4 20h10M15 4 9 20",
  heading: "M3 5v14M13 5v14M3 12h10m3.5 1a2.6 2.6 0 1 1 4.5 2L16.5 20H22",
  subheading: "M3 5v14M13 5v14M3 12h10m3.5-1H22l-3.5 4h1a2.6 2.6 0 1 1-3 4",
  quote: "M4 6h5a1 1 0 0 1 1 1v5q0 5-6 7l3-6H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM15 6h5a1 1 0 0 1 1 1v5q0 5-6 7l3-6h-3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z",
  list: "M4 5h.8M4 12h.8M4 19h.8M9 5h12M9 12h12M9 19h12",
  "ordered-list": "M3 5l2-1v5M3 15a2 2 0 1 1 3 1.7L3 20h4M11 5h10M11 12h10M11 19h10",
  link: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  image: "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM21 15l-5-5L5 21M10 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  markdown: "M2 18V6l5 7 5-7v12M19 6v12m-3.5-4 3.5 4 3.5-4",
  eye: "M1.5 12Q12-4 22.5 12Q12 28 1.5 12ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0",
  lock: "M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 14v3",
  folder: "M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 10h20",
  send: "m22 2-7 20-4-9-9-4ZM22 2 11 13",
  close: "M6 6l12 12M18 6 6 18",
  sample: "M4 12h16m-6-6 6 6-6 6",
};

export function renderIcons() {
  for (const el of document.querySelectorAll("[data-icon]")) {
    const name = el.dataset.icon;
    const weight = { bold: 3, italic: 2.3, quote: 1 }[name] ?? 1.9;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = `<svg viewBox="0 0 24 24" fill="${name === "quote" ? "currentColor" : "none"}" stroke="currentColor" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
  }
}
