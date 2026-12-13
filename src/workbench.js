import { exportMarkdown, reading, humanSize, dataSize } from "./media-tools.js";
import { tableImage } from "./table-image.js";
const $ = (id) => document.getElementById(id);
export function button(text, run, css = "") {
  const node = document.createElement("button");
  node.type = "button";
  node.className = css;
  node.textContent = text;
  node.onclick = async () => {
    try {
      await run();
    } catch (error) {
      const status = $("status-message");
      status.hidden = false;
      status.classList.add("error");
      status.textContent = error.message;
    }
  };
  return node;
}
export function sheet(title) {
  $("pub-title").textContent = title;
  const root = $("pub-body");
  root.replaceChildren();
  if (!$("pub-dialog").open) $("pub-dialog").showModal();
  return root;
}
function row(root, text) {
  const div = document.createElement("div");
  div.textContent = text;
  root.append(div);
  return div;
}
export function installTools({
  getArticle,
  getHistory,
  source,
  view,
  snapshot,
  format,
  cover,
  imageData,
  message,
  isBusy,
}) {
  const insert = (text) => {
    view(false);
    source.setRangeText(
      text,
      source.selectionStart,
      source.selectionEnd,
      "end",
    );
    source.oninput();
    source.focus();
  };
  const find = () => {
    view(false);
    $("finder").hidden = false;
    if (source.selectionStart !== source.selectionEnd)
      $("needle").value = source.value.slice(
        source.selectionStart,
        source.selectionEnd,
      );
    $("needle").focus();
    $("needle").select();
    count();
  };
  function count() {
    const q = $("needle").value;
    $("matches").textContent = q
      ? source.value.split(q).length - 1 + " 处"
      : "";
  }
  function next() {
    const q = $("needle").value;
    if (!q) return;
    let index = source.value.indexOf(q, source.selectionEnd);
    if (index < 0) index = source.value.indexOf(q);
    if (index < 0) return;
    source.focus();
    source.setSelectionRange(index, index + q.length);
    const ratio =
      source.value.slice(0, index).split("\n").length /
      source.value.split("\n").length;
    source.scrollTop = Math.max(
      0,
      ratio * source.scrollHeight - source.clientHeight / 2,
    );
  }
  $("needle").oninput = count;
  $("needle").onkeydown = (e) => {
    if (e.key === "Enter") next();
  };
  $("next").onclick = next;
  $("end-find").onclick = () => {
    $("finder").hidden = true;
    source.focus();
  };
  $("replace").onclick = () => {
    const q = $("needle").value;
    if (!q) return;
    if (source.value.slice(source.selectionStart, source.selectionEnd) !== q)
      next();
    if (source.value.slice(source.selectionStart, source.selectionEnd) === q)
      insert($("replacement").value);
    count();
    next();
  };
  $("replace-all").onclick = () => {
    const q = $("needle").value;
    if (!q) return;
    const chunks = source.value.split(q);
    if (chunks.length === 1) return;
    if (
      source.value.length +
        ($("replacement").value.length - q.length) * (chunks.length - 1) >
      2097152
    )
      return message("替换后文章过大", true);
    source.value = chunks.join($("replacement").value);
    source.oninput();
    count();
  };
  const clean = () => {
    let fence = null,
      empty = false;
    source.value = source.value
      .split("\n")
      .filter((line) => {
        const token = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
        if (fence) {
          if (token?.startsWith(fence) && line.trim() === token) fence = null;
          return true;
        }
        if (token) fence = token;
        const skip = empty && !line.trim();
        empty = !line.trim();
        return !skip;
      })
      .join("\n");
    source.oninput();
  };
  const commands = [
    ["查找替换", find, "F"],
    ["插入链接", () => format("link"), "K"],
    [
      "插入表格",
      () => insert("\n\n| 标题 | 说明 |\n| --- | --- |\n| 内容 | 内容 |\n\n"),
    ],
    ["插入代码块", () => format("code"), "⇧C"],
    ["切换预览", () => view($("preview").hidden), "⇧P"],
    ["整理空行", clean],
    [
      "复制正文",
      async () => {
        await navigator.clipboard.writeText(source.value);
        message("已复制 Markdown");
      },
    ],
    ["导出 .md", () => exportMarkdown(snapshot())],
    ["文章统计", () => stats()],
    ["历史版本", () => versions(getHistory())],
  ];
  $("tools").onclick = () => {
    const grid = row(sheet("编辑工具"), "");
    grid.className = "tool-grid";
    for (const [label, run, key] of commands) {
      const b = button(
        label,
        () => {
          $("pub-dialog").close();
          return run();
        },
        "button outline",
      );
      if (key) {
        const hint = document.createElement("kbd");
        hint.textContent =
          (navigator.platform.includes("Mac") ? "⌘" : "Ctrl+") + key;
        b.append(hint);
      }
      grid.append(b);
    }
  };
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      !$("finder").hidden &&
      !document.querySelector("dialog[open]")
    )
      $("end-find").click();
    if (
      e.target.closest("input") ||
      isBusy() ||
      e.isComposing ||
      !(e.ctrlKey || e.metaKey) ||
      e.altKey ||
      $("writing").hidden ||
      document.querySelector("dialog[open]") ||
      !source.value
    )
      return;
    const key = e.key.toLowerCase();
    if (!["k", "f"].includes(key) && !(e.shiftKey && ["p", "c"].includes(key)))
      return;
    e.preventDefault();
    commands.find(
      (c) => c[2] === (["c", "p"].includes(key) ? "⇧" : "") + key.toUpperCase(),
    )?.[1]();
  });
  function stats() {
    const a = getArticle();
    if (!a) return;
    const root = sheet("文章统计");
    const { minutes, chinese, english } = reading(a.text);
    row(root, `预计阅读 ${minutes} 分钟 · 共 ${a.stats.characters} 字符`);
    row(root, `中文 ${chinese} 字 · 英文 ${english} 词`);
    row(
      root,
      `正文标题 ${$("preview").querySelectorAll("h1,h2,h3,h4,h5,h6").length} · 链接 ${$("preview").querySelectorAll("a").length} · 表格 ${a.stats.tables} · 代码块 ${a.stats.codeBlocks}`,
    );
    const unique = [...new Set(a.images.map((img) => img.src))]
      .map(imageData)
      .filter(Boolean);
    row(
      root,
      `已加载素材（去重） ${unique.length} 项 · ${humanSize(unique.reduce((sum, data) => sum + dataSize(data), 0))}`,
    );
    row(root, "按每分钟 400 个汉字或 220 个英文单词估算，不含视频播放时间。");
  }
  $("stats").onclick = stats;
  function versions(history) {
    const root = sheet("文章历史版本");
    const entries = history.entries || [];
    if (entries.length < 2) row(root, "暂无更早的版本。");
    entries
      .map((v, i) => ({ v, i }))
      .reverse()
      .forEach(({ v, i }) => {
        const label = v.at
          ? new Date(v.at).toLocaleString("zh-CN")
          : "版本 " + (i + 1);
        const el = row(
          root,
          label + " · " + v.source.length + " 字符\n" + v.source.slice(0, 65),
        );
        if (i !== history.index)
          el.append(
            button("恢复", () => {
              if (!confirm("将此版本恢复到当前编辑区？可撤销。")) return;
              $("pub-dialog").close();
              $("article-title").value = v.title;
              source.value = v.source;
              source.oninput();
              document.querySelector('[data-tab="writing"]').click();
              view(false);
            }),
          );
      });
  }
  $("versions").onclick = () => versions(getHistory());
  let mobile = false;
  const layout = () => {
    const width = mobile ? 375 : 680;
    const out = $("x-result");
    out.classList.toggle("mobile", mobile);
    out.style.width = width + "px";
    out.style.zoom = Math.min(1, $("x-frame").clientWidth / width);
    for (const b of document.querySelectorAll("[data-device]"))
      b.setAttribute(
        "aria-pressed",
        String((b.dataset.device === "mobile") === mobile),
      );
  };
  for (const b of document.querySelectorAll("[data-device]"))
    b.onclick = () => {
      mobile = b.dataset.device === "mobile";
      layout();
    };
  new ResizeObserver(() => {
    if ($("x-dialog").open) layout();
  }).observe($("x-frame"));
  function preview() {
    const a = getArticle();
    if (!a || !source.value) return message("请先导入文章", true);
    const out = $("x-result");
    out.replaceChildren();
    const coverSrc = cover.currentCover();
    if (coverSrc) {
      const img = new Image();
      img.src = coverSrc;
      img.alt = "封面示意，需手动设置";
      out.append(img);
    }
    const title = document.createElement("h1");
    title.textContent = $("article-title").value;
    out.append(title);
    const body = $("preview").cloneNode(true);
    for (const h of body.querySelectorAll("h4,h5,h6")) {
      const el = document.createElement("h3");
      el.append(...h.childNodes);
      h.replaceWith(el);
    }
    const blocks = a.segments.filter((s) => ["table", "code"].includes(s.type));
    const errors = [];
    let index = 0;
    for (const el of body.querySelectorAll("table,pre")) {
      if (el.parentElement.closest("table,pre")) continue;
      const block = blocks[index++];
      if (el.matches("table") && $("table-as-image").checked) {
        try {
          const img = new Image();
          img.src = tableImage(el);
          img.alt = "表格 PNG";
          el.replaceWith(img);
        } catch (e) {
          errors.push(e.message);
        }
      } else if ($("raw-blocks").checked && block) {
        const pre = document.createElement("pre");
        pre.textContent = block.markdown;
        el.replaceWith(pre);
      }
    }
    if (a.images.some((i) => !imageData(i.src)))
      errors.push("部分素材尚未就绪");
    $("x-hint").textContent = [
      "本地近似效果，最终排版以 X 为准。",
      ...errors,
    ].join(" ");
    out.append(...body.childNodes);
    if (!$("x-dialog").open) $("x-dialog").showModal();
    layout();
  }
  $("x-preview").onclick = preview;
  $("raw-blocks").onchange = preview;
  $("x-dialog").onclose = () => $("x-result").replaceChildren();
}
