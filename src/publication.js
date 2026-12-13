import { renderIcons } from "./icons.js";
const $ = (id) => document.getElementById(id);
const dialog = $("pub-dialog"),
  root = $("pub-body");
const names = {
  image: "图片",
  video: "视频",
  table: "表格",
  code: "代码块",
  html: "正文段",
};
function line(text, css = "") {
  const item = document.createElement("div");
  item.className = css;
  item.textContent = text;
  root.append(item);
}
function action(label, callback, parent = root) {
  const button = document.createElement("button");
  button.className = "button outline";
  button.textContent = label;
  button.onclick = async () => {
    button.disabled = true;
    try {
      await callback();
    } catch (error) {
      line(error.message, "pub-warn");
    } finally {
      button.disabled = false;
    }
  };
  parent.append(button);
  return button;
}
function recordIcon(name) {
  const icon = document.createElement("span");
  icon.dataset.icon = name;
  return icon;
}
function show(title) {
  dialog.classList.remove("records-view");
  $("pub-title").textContent = title;
  root.replaceChildren();
  if (!dialog.open) dialog.showModal();
}
function draftLink(url, parent = root) {
  if (!/^https:\/\/x\.com\/compose\/articles\/edit\/\d+/.test(url)) return;
  const link = document.createElement("a");
  link.href = url;
  link.textContent = "打开 X 草稿";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  parent.append(link);
  return link;
}
export function describe(article, kind, data, source) {
  const kinds = article.segments.map((s) =>
    s.type === "image" ? kind(s.src) : s.type,
  );
  const counts = {};
  const labels = kinds.map((key, i) => {
    counts[key] = (counts[key] || 0) + 1;
    const segment = article.segments[i];
    const label = segment.src?.startsWith("data:")
      ? "内嵌素材"
      : segment.src?.split(/[?#]/)[0].split("/").pop() || segment.alt;
    return `${names[key]} ${counts[key]}${label ? " · " + label.slice(0, 80) : ""}`;
  });
  const warnings = [...article.warnings];
  const missing = article.images.filter((img) => !data(img.src));
  const duplicates =
    article.images.length - new Set(article.images.map((img) => img.src)).size;
  if (duplicates)
    warnings.push(`有 ${duplicates} 处重复引用素材，仍按原位置写入。`);
  const plain = source
    .replace(/^```[^]*?^```.*$/gm, "")
    .replace(/`[^`]*`/g, "");
  if (
    /<\/?[a-z][^>]*>/i.test(
      plain.replace(/<\/?(?:video|source|audio)\b[^>]*>/gi, ""),
    )
  )
    warnings.push("检测到 HTML 标签，未支持的标签可能被移除。");
  if (/^\s*(?:[-*] \[[ xX]\]|\[\^.+?\]:|\$\$|:::)/m.test(plain))
    warnings.push("任务框、脚注、公式或扩展语法可能无法保留原格式。");
  const template = document.createElement("template");
  template.innerHTML = article.html;
  const anchors = [...template.content.querySelectorAll("a")];
  const urls = anchors.map((a) => a.getAttribute("href") || "");
  for (const href of new Set(urls)) {
    try {
      const url = new URL(href);
      if (!["https:", "http:"].includes(url.protocol)) throw new Error();
    } catch {
      warnings.push("请复核链接：" + (href || "地址为空或已被过滤"));
    }
  }
  return { kinds, counts, labels, missing, warnings, urls };
}
export function summary(kinds, done) {
  return Object.keys(names)
    .filter((k) => kinds.includes(k))
    .map(
      (k) =>
        names[k] +
        " " +
        kinds.slice(0, done).filter((v) => v === k).length +
        "/" +
        kinds.filter((v) => v === k).length,
    )
    .join(" · ");
}
export async function fingerprint(payload) {
  const hash = async (text) => {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(text),
    );
    return Array.from(new Uint8Array(digest)).join(".");
  };
  const parts = [payload.title, payload.draftURL];
  for (const segment of payload.segments)
    parts.push(await hash(JSON.stringify(segment)));
  return hash(JSON.stringify(parts));
}
export function checkPanel({
  info,
  title,
  asImage,
  media,
  cover,
  missingCover,
  inspect,
  write,
  error,
}) {
  show("发布前检查");
  line(`标题 ${[...title].length}/100 · ${title || "未填写"}`);
  line(
    Object.entries(info.counts)
      .map(([key, n]) => names[key] + " " + n)
      .join(" · ") || "正文为空",
  );
  if (info.counts.table)
    line(asImage ? "表格将转为 PNG，链接不可点击" : "表格将使用原生接口");
  if (missingCover) line("封面尚未加载，可在素材中检查。正文可继续写入。", "pub-warn");
  else if (cover) line($("auto-cover").checked ? "正文写入后将自动上传封面" : "封面已准备，自动上传已关闭");
  else line("未选择封面（可选）");
  if (media) line(media, "pub-warn");
  if (error) line(error, "pub-warn");
  for (const img of info.missing)
    line("未加载 · " + (img.alt || img.src).slice(0, 80), "pub-warn");
  for (const warning of info.warnings) line(warning, "pub-warn");
  if (info.urls.length) {
    line(`正文有 ${info.urls.length} 个链接。仅检查地址格式，未联网检测。`);
    action("查看地址", () => {
      for (const href of new Set(info.urls)) {
        if (!/^https?:\/\//i.test(href)) {
          line(href || "空地址");
          continue;
        }
        const a = document.createElement("a");
        a.href = href;
        a.textContent = "手动打开 · " + href;
        a.rel = "noreferrer noopener";
        a.target = "_blank";
        const item = document.createElement("div");
        item.append(a);
        root.append(item);
      }
    });
  }
  const connection = document.createElement("div");
  root.append(connection);
  connection.textContent = "正在检查当前编辑页…";
  inspect().then(
    (text) => {
      connection.textContent = text;
    },
    (e) => {
      connection.textContent = e.message;
    },
  );
  if (!error && !info.missing.length)
    action("继续写入 X", () => {
      dialog.close();
      write();
    });
}
export function journal(storage, restore) {
  let last;
  const read = async (key) => (await storage.get(key))[key] || [];
  async function put(key, item, limit) {
    const list = (await read(key)).filter((row) => row.id !== item.id);
    await storage.set({ [key]: [item, ...list].slice(0, limit) });
  }
  function report(row) {
    show("写入报告");
    line(
      row.title +
        "\n" +
        new Date(row.time).toLocaleString("zh-CN") +
        " · v" +
        row.version,
    );
    line(row.status, row.audit ? "pub-ok" : "pub-warn");
    line(row.progress);
    line(row.mode);
    // 旧版本将接口检测和媒体说明合并保存在同一字段。
    const detail = row.detail?.split("\n").filter(text => !text.startsWith("原生接口检测 ")).join("\n");
    if (detail) line(detail);
    if (row.audit) {
      const a = row.audit;
      const lines = ["标题已核对"];
      if (a.text) lines.push(`正文匹配 ${a.text} 个非空白字符`);
      if (a.expectedLinks)
        lines.push(`正文链接匹配 ${a.links}/${a.expectedLinks}`);
      if (a.images || a.videos || row.images || row.videos)
        lines.push(
          `可见图片节点 ${a.images}${row.tableImages ? "（含表格 PNG）" : ""} · 视频节点 ${a.videos}`,
        );
      line(lines.join("\n"));
      if (
        a.links < a.expectedLinks ||
        a.images < row.images ||
        a.videos < row.videos
      )
        line("可见节点或链接数量不足，请在 X 中复核，勿重复导入。", "pub-warn");
    }
    line("进度表示编辑器已接收，媒体上传和云端保存仍需在 X 确认。");
    if (row.verification) line(row.verification);
    if (row.audit?.snapshot)
      action("复核当前 X 草稿", async () => {
        const [tab] = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        if (tab?.url !== row.url)
          throw new Error("请先打开记录对应的 X 草稿。");
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content.js"],
        });
        const current = await chrome.tabs.sendMessage(tab.id, {
          type: "MDX_VERIFY",
          url: row.url,
        });
        if (current.error) throw new Error(current.error);
        const samePage = current.page === row.audit.snapshot.page;
        const match =
          current.digest === row.audit.snapshot.digest &&
          current.images === row.images &&
          current.videos === row.videos;
        row.verification =
          new Date().toLocaleString("zh-CN") +
          " · " +
          (samePage ? "当前编辑页" : "重新打开后") +
          (match
            ? "可见标题、正文、链接和媒体数量一致"
            : "内容或媒体数量有差异，请检查加载状态和草稿");
        line(row.verification, match ? "pub-ok" : "pub-warn");
        await put("writeRecords", row, 30);
      });
    if (row.cover) line(row.coverResult || "封面未自动上传，可在素材中单独上传或下载。");
    draftLink(row.url);
  }
  $("report").onclick = () => report(last);
  $("records").onclick = async () => {
    const list = await read("writeRecords");
    show("写入记录");
    dialog.classList.add("records-view");
    const count = document.createElement("small");
    count.textContent = list.length;
    $("pub-title").append(count);
    if (!list.length) line("暂无记录。本机保留最近 30 次结果。");
    for (const item of list) {
      const entry = document.createElement("section");
      entry.className = "write-entry";
      const title = document.createElement("strong");
      title.textContent = item.title || "未命名文章";
      const marker = document.createElement("b");
      const stopped = /^已取消|已按要求停止/.test(item.status);
      const written = /^已写入 X 草稿/.test(item.status) && !item.status.includes("需复核");
      marker.textContent = stopped ? (item.status.startsWith("已取消") ? "已取消" : "已停止")
        : written ? "已写入" : "待核对";
      entry.dataset.state = stopped ? "idle" : written ? "written" : "review";
      const meta = document.createElement("small");
      meta.textContent = new Date(item.time).toLocaleString("zh-CN") + " · v" + item.version;
      meta.prepend(marker);
      const status = document.createElement("span");
      status.textContent = item.status;
      const actions = document.createElement("div");
      actions.className = "entry-actions";
      action("查看报告", () => report(item), actions).prepend(recordIcon("file"));
      draftLink(item.url, actions)?.append(recordIcon("external"));
      entry.append(meta, title, status, actions);
      root.append(entry);
    }
    if (list.length) {
      const footer = document.createElement("footer");
      footer.className = "records-footer";
      footer.append("本机保留最近 30 条记录");
      root.append(footer);
      action("清空记录", async () => {
        if (!confirm("清空本机写入记录？不会删除 X 草稿。")) return;
        await storage.set({ writeRecords: [] });
        $("report").hidden = true;
        dialog.close();
      }, footer).prepend(recordIcon("trash"));
      renderIcons(root);
    }
  };
  $("backups").onclick = async () => {
    show("覆盖前备份");
    line(
      "本机保留最近 5 份可读取的文字、链接和原生内容块。无法完整还原排版、媒体或封面。",
    );
    const list = await read("overwriteBackups");
    for (const b of list) {
      const text = [b.text, ...(b.markdown || []), ...b.links]
        .filter(Boolean)
        .join("\n\n");
      line(
        (b.title || "无标题") +
          " · " +
          new Date(b.time).toLocaleString("zh-CN") +
          "\n" +
          b.media +
          " 个媒体节点未备份",
      );
      action("查看", () => {
        show(b.title || "原文");
        line(text || "未读取到文字");
      });
      action("恢复到本地", async () => {
        if (!confirm("恢复文字到本地编辑区？会先保存当前文章，不修改 X 草稿。"))
          return;
        await restore({
          title: b.title,
          source: text || "# " + b.title,
          filename: "恢复备份.md",
        });
        dialog.close();
      });
      draftLink(b.url);
    }
    if (list.length)
      action("清空备份", async () => {
        if (confirm("永久清空本机覆盖备份？")) {
          await storage.set({ overwriteBackups: [] });
          dialog.close();
        }
      });
  };
  return {
    backup: async (target) => {
      const b = await chrome.tabs.sendMessage(target.id, {
        type: "MDX_BACKUP",
        revision: target.revision,
      });
      if (!b || b.error)
        throw new Error(b?.error || "读取备份失败，已停止覆盖");
      await put("overwriteBackups", { ...b, id: crypto.randomUUID() }, 5);
    },
    record: async (row) => {
      last = row;
      $("report").hidden = false;
      await put("writeRecords", row, 30);
    },
  };
}
