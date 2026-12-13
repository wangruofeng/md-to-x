import { articleBody } from "./editor-body.js";
// Runs only in the page's MAIN world. No page-message listener is exposed.
globalThis.__mdxNativeTable = function ({ action, marker, markdown }) {
  if (
    location.origin !== "https://x.com" ||
    !/^\/compose\/articles\/edit\/\d+(\/focus)?\/?$/.test(location.pathname)
  )
    throw new Error("当前页面不是 X 长文草稿");
  const element = articleBody(document);
  const editor = findEditor(element);
  if (!editor) {
    if (action === "check") return { ready: false };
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
    if (action === "check") return { ready: false };
    throw new Error("X 编辑器版本不兼容，请检查草稿");
  }
  if (action === "check") return { ready: true };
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

function supportsEditor(props) {
  const state = props?.editorState;
  if (
    typeof state?.getCurrentContent !== "function" ||
    typeof props.onChange !== "function"
  )
    return false;
  const content = state.getCurrentContent();
  return !!(
    content?.createEntity &&
    content.getBlockMap &&
    state.constructor.push &&
    state.constructor.forceSelection
  );
}

// 先按 v0.2.8 的顺序从正文向上查找组件实例。函数组件只作为后备，
// 避免中间层的 memoizedProps 遮住真正持有 DraftJS 状态的实例。
function findEditor(body) {
  if (!body) return null;
  const nodes = [
    body,
    body.querySelector('[data-contents="true"]'),
    body.closest(".DraftEditor-root"),
  ];
  let fallback = null;
  for (const node of nodes) {
    if (!node) continue;
    const keys = new Set([
      ...Object.keys(node),
      ...Object.getOwnPropertyNames(node),
    ]);
    for (const key of keys) {
      if (!isFiberKey(key)) continue;
      let fiber = node[key];
      for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
        const props = fiber.stateNode?.props;
        if (supportsEditor(props)) return props;
        if (!fallback && supportsEditor(fiber.memoizedProps))
          fallback = fiber.memoizedProps;
      }
    }
  }
  return fallback;
}
