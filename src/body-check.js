// 保留标点和 emoji 中的连接符，仅忽略排版空白、零宽空格和对象占位符。
export const normalizeText = (text) => text.replace(/[\s\u200b\ufffc]/gu, "");

export function editorText(body) {
  // 遍历原节点，避免复制或重新加载媒体，也不能修改正在编辑的 DOM。
  const walker = body.ownerDocument.createTreeWalker(body, 5, {
    acceptNode(node) {
      if (node.nodeType === 3) return 1;
      return node.matches(
        'button,[role="button"],[role="toolbar"],[data-block-type="atomic"],video,audio,script,style',
      )
        ? 2
        : 3;
    },
  });
  const parts = [];
  while (walker.nextNode()) parts.push(walker.currentNode.nodeValue);
  return parts.join("");
}

export function textParts(segments) {
  return segments
    .filter((s) => s.type === "html")
    .map((s) => normalizeText(s.text))
    .filter(Boolean);
}

// 每个正文片段只能匹配一次。允许媒体等非正文节点出现在片段之间。
export function firstMismatch(parts, text) {
  const actual = normalizeText(text);
  let cursor = 0;
  for (const [index, part] of parts.entries()) {
    const position = actual.indexOf(part, cursor);
    if (position < 0) {
      let offset = 0;
      while (offset < part.length && part[offset] === actual[cursor + offset])
        offset++;
      const excerpt = Array.from(part.slice(Math.max(0, offset - 6)))
        .slice(0, 24)
        .join("");
      return { index, excerpt };
    }
    cursor = position + part.length;
  }
  return null;
}

export async function verifyBody(segments, read, ensureActive, wait) {
  const parts = textParts(segments);
  const markdown = segments
    .filter((s) => s.type === "table" || s.type === "code")
    .map((s) => s.markdown);
  let mismatch, blocksOK;
  for (const delay of [0, 150, 350, 700]) {
    if (delay) await wait(delay);
    ensureActive();
    // 仅重读状态，绝不重放粘贴或原生插入。
    const result = await read().catch(() => null);
    ensureActive();
    if (typeof result?.text !== "string" || !Array.isArray(result.markdown)) {
      mismatch = undefined;
      continue;
    }
    mismatch = firstMismatch(parts, result.text);
    blocksOK = JSON.stringify(markdown) === JSON.stringify(result.markdown);
    if (!mismatch && blocksOK)
      return { characters: Array.from(parts.join("")).length };
  }
  if (mismatch === undefined)
    return {
      unverified:
        "写入已结束，暂时无法读取 X 草稿进行核对。请先检查草稿，勿重复导入。",
    };
  if (mismatch)
    throw new Error(
      `第 ${mismatch.index + 1} 个正文片段未按顺序匹配，请核对「${mismatch.excerpt}」附近的内容，勿重复导入。`,
    );
  throw new Error("表格或代码块完整性校验失败，请检查 X 草稿，勿重复导入。");
}
