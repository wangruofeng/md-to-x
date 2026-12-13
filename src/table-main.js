import { articleNodes } from "./editor-body.js";
// Runs only in the page's MAIN world. No page-message listener is exposed.
globalThis.__mdxNativeTable = function ({ action, marker, markdown, draft }) {
  if (
    location.origin !== "https://x.com" ||
    !/^\/compose\/articles\/edit\/\d+(\/focus)?\/?$/.test(location.pathname)
  )
    throw new Error("当前页面不是 X 长文草稿");
  const { title, body: element } = articleNodes(document);
  const diagnostic = { reason: element ? "正文未找到 React 组件" : "正文编辑区未就绪" };
  const editor = findEditor(element, diagnostic);
  if (!editor) {
    if (action === "check") return { ready: false, reason: diagnostic.reason };
    throw new Error("X 编辑器连接已中断，请检查已写入的内容");
  }
  const state = editor.editorState;
  const State = state.constructor;
  const content = state.getCurrentContent();
  if (
    !content.createEntity ||
    !content.getBlockMap ||
    !State.push ||
    !State.forceSelection
  ) {
    if (action === "check") return { ready: false, reason: "DraftJS 状态接口不完整" };
    throw new Error("X 编辑器版本不兼容，请检查草稿");
  }
  if (action === "check") return { ready: true };
  if (action === "clearBody") {
    if (location.href !== draft.url || title.value !== draft.title || element.innerHTML !== draft.html)
      throw new Error("确认后草稿已变化，请重新确认覆盖");
    const empty = State.createEmpty().getCurrentContent();
    editor.onChange(State.push(state, empty, "remove-range"));
    return { cleared: true };
  }
  if (action === "focus") {
    const last = content.getLastBlock();
    const selection = state.getSelection().merge({
      anchorKey: last.getKey(),
      focusKey: last.getKey(),
      anchorOffset: last.getLength(),
      focusOffset: last.getLength(),
      isBackward: false,
      hasFocus: true,
    });
    editor.onChange(State.forceSelection(state, selection));
    return { focused: true };
  }
  if (action === "read") {
    return {
      text: content
        .getBlockMap()
        .valueSeq()
        .filter((b) => b.getType() !== "atomic")
        .map((b) => b.getText())
        .join("\n"),
      markdown: content
        .getBlockMap()
        .valueSeq()
        .filter((b) => b.getType() === "atomic")
        .map((b) => {
          const key = b.getEntityAt(0);
          return key === null
            ? null
            : content.getEntity(key).getData().markdown;
        })
        .filter(Boolean)
        .toArray(),
    };
  }
  if (
    action !== "insert" ||
    (marker !== undefined && !/^MDXTABLE_[a-f\d-]+$/.test(marker)) ||
    typeof markdown !== "string" ||
    markdown.length > 2 * 1024 * 1024
  )
    throw new Error("无效的Markdown 内容块写入请求");
  const blocks = content.getBlockMap();
  const matches = marker && blocks.filter((b) => b.getText().includes(marker));
  const block = marker
    ? matches.size === 1
      ? matches.first()
      : null
    : content.getLastBlock();
  if (!block)
    throw new Error("Markdown 内容块定位失败。可能已有部分写入，请检查 X 草稿");
  const characters = marker
    ? block.getCharacterList()
    : blocks
        .valueSeq()
        .find((b) => b.getCharacterList().size)
        ?.getCharacterList();
  if (!characters?.size) throw new Error("无法取得Markdown 内容块占位块");
  const next = content.createEntity("MARKDOWN", "MUTABLE", { markdown });
  const entity = next.getLastCreatedEntityKey();
  const offset = marker ? block.getText().indexOf(marker) : 0;
  const before = marker ? block.getText().slice(0, offset) : block.getText();
  const after = marker ? block.getText().slice(offset + marker.length) : "";
  const newKey = () => {
    let key;
    do {
      key = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
    } while (blocks.has(key));
    return key;
  };
  const atomic = block.merge({
    key: before ? newKey() : block.getKey(),
    type: "atomic",
    text: " ",
    depth: 0,
    characterList: characters
      .slice(offset, offset + 1)
      .map((c) => c.set("entity", entity)),
    data: block.getData().clear(),
  });
  const tail = block.merge({
    key: newKey(),
    type: "unstyled",
    text: after,
    depth: 0,
    characterList: marker
      ? characters.slice(offset + marker.length)
      : characters.slice(0, 0),
    data: block.getData().clear(),
  });
  const replacements = [];
  if (before)
    replacements.push(
      block.merge({
        text: before,
        characterList: marker
          ? characters.slice(0, offset)
          : block.getCharacterList(),
      }),
    );
  replacements.push(atomic, tail);
  const entries = [];
  next.getBlockMap().forEach((item, key) => {
    if (key === block.getKey())
      replacements.forEach((b) => entries.push([b.getKey(), b]));
    else entries.push([key, item]);
  });
  const updated = next.set("blockMap", blocks.constructor(entries));
  // Leave the caret in the trailing empty paragraph, so following prose stays outside the Markdown block.
  const last = updated.getLastBlock();
  const selection = state.getSelection().merge({
    anchorKey: last.getKey(),
    focusKey: last.getKey(),
    anchorOffset: last.getLength(),
    focusOffset: last.getLength(),
    isBackward: false,
    hasFocus: true,
  });
  const result = State.forceSelection(
    State.push(
      state,
      updated.set("selectionAfter", selection),
      "insert-fragment",
    ),
    selection,
  );
  editor.onChange(result);
  return { inserted: true, blockKey: atomic.getKey() };
};

function isFiberKey(name) {
  return (
    name.startsWith("__reactFiber$") ||
    name.startsWith("__reactInternalInstance$")
  );
}

function supportsEditor(props, diagnostic) {
  const state = props?.editorState;
  if (!state) return false;
  const missing = [];
  if (typeof props.onChange !== "function") missing.push("onChange");
  if (typeof state.getCurrentContent !== "function") missing.push("getCurrentContent");
  else {
    const content = state.getCurrentContent();
    for (const key of ["createEntity", "getBlockMap"])
      if (typeof content?.[key] !== "function") missing.push(key);
    for (const key of ["push", "forceSelection"])
      if (typeof state.constructor?.[key] !== "function") missing.push(key);
  }
  if (missing.length) diagnostic.reason = "DraftJS 缺少 " + missing.join("、");
  return !missing.length;
}

// 先按 v0.2.8 的顺序从正文向上查找组件实例。函数组件只作为后备，
// 避免中间层的 memoizedProps 遮住真正持有 DraftJS 状态的实例。
function findEditor(body, diagnostic) {
  if (!body) return null;
  const nodes = [
    body,
    body.querySelector('[data-contents="true"]'),
    body.closest(".DraftEditor-root"),
    body.closest(".DraftEditor-editorContainer"),
    body.querySelector('[data-block="true"]'),
    body.closest('[data-testid="composer"]'),
  ];
  let fallback = null;
  for (const node of new Set(nodes)) {
    if (!node) continue;
    const keys = new Set([
      ...Object.keys(node),
      ...Object.getOwnPropertyNames(node),
    ]);
    for (const key of keys) {
      if (!isFiberKey(key)) continue;
      if (diagnostic.reason === "正文未找到 React 组件")
        diagnostic.reason = "React 组件中未找到 editorState";
      let fiber = node[key];
      for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
        const props = fiber.stateNode?.props;
        if (supportsEditor(props, diagnostic)) return props;
        if (!fallback && supportsEditor(fiber.memoizedProps, diagnostic))
          fallback = fiber.memoizedProps;
      }
    }
  }
  return fallback;
}
