import { MAX_IMAGE_BYTES } from "./article.js";

function wrapText(ctx, text, width) {
  const lines = [];
  let line = "";
  for (const char of text) {
    if (char === "\n" || ctx.measureText(line + char).width > width) {
      lines.push(line);
      line = "";
    }
    if (char !== "\n") line += char;
  }
  lines.push(line);
  return lines;
}

// 只使用已清洗的预览节点，在本地按列对齐生成 PNG。
export function tableImage(table) {
  if (!table?.rows.length || table.querySelector("img"))
    throw new Error("表格为空或含图片，请关闭「表格转图片」后使用原生表格");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const columns = table.rows[0].cells.length;
  const width = Math.max(1200, columns * 240);
  if (width > 4096) throw new Error("表格列数过多，请拆分或关闭「表格转图片」");
  const font = bold => (bold ? "600" : "400") + " 28px system-ui, sans-serif";
  const rows = [];
  let top = 0;
  for (const row of table.rows) {
    let left = 0;
    let height = 0;
    const cells = Array.from(row.cells, cell => {
      const size = columns === 2 ? (left === 0 ? 400 : 800) : width / columns;
      const bold = cell.tagName === "TH" || !!cell.querySelector("strong");
      ctx.font = font(bold);
      const copy = cell.cloneNode(true);
      for (const br of copy.querySelectorAll("br")) br.replaceWith("\n");
      const lines = wrapText(ctx, copy.textContent.trim(), size - 44);
      height = Math.max(height, lines.length * 42 + 32);
      const rect = { left, size, lines, bold, align: cell.align || "left" };
      left += size;
      return rect;
    });
    rows.push({ top, height, cells });
    top += height;
    if (top > 8192 || top * width > 16000000)
      throw new Error("表格过大，请拆分或关闭「表格转图片」");
  }
  canvas.width = width;
  canvas.height = top;
  ctx.textBaseline = "middle";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 2;
  for (const row of rows) {
    for (const { left, size, lines, bold, align } of row.cells) {
      ctx.fillStyle = row.top === 0 ? "#e8eef6" : "#fff";
      ctx.fillRect(left, row.top, size, row.height);
      ctx.strokeRect(left, row.top, size, row.height);
      ctx.fillStyle = "#152235";
      ctx.font = font(bold);
      ctx.textAlign = align;
      const offset = align === "right" ? size - 22 : align === "center" ? size / 2 : 22;
      lines.forEach((line, i) => ctx.fillText(line, left + offset, row.top + 37 + i * 42));
    }
  }
  const url = canvas.toDataURL("image/png");
  if (!url.startsWith("data:image/png;") || url.length > MAX_IMAGE_BYTES * 4 / 3)
    throw new Error("无法生成表格图片，请拆分或关闭「表格转图片」");
  return url;
}
