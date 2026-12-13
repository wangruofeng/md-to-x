import { button, installTools } from "./workbench.js";
import {
  queue,
  prepareMovie,
  maxVideo,
  movie,
  dataSize,
  humanSize,
  download,
  exportMarkdown,
  reading,
  localAsset,
  fileStore,
} from "./media-tools.js";
import { coverManager } from "./cover.js";
import {
  checkPanel,
  describe,
  fingerprint,
  journal,
  summary,
} from "./publication.js";
import { renderIcons } from "./icons.js";
import { tableImage } from "./table-image.js";
import { prepareWebP } from "./webp.js";
import "./sidepanel.css";
import { EditHistory } from "./edit-history.js";
import { parseArticle, resolveLocalImage, MAX_IMAGE_BYTES } from "./article.js";
const $ = (id) => document.getElementById(id);
const extension = !!globalThis.chrome?.runtime?.id;
const storage = extension
  ? chrome.storage.local
  : {
      async get(key) {
        return { [key]: JSON.parse(localStorage.getItem(key) || "null") };
      },
      async set(values) {
        for (const [k, v] of Object.entries(values))
          localStorage.setItem(k, JSON.stringify(v));
      },
    };
let filename = "未命名.md",
  article,
  files = [],
  assets = new Map(),
  drafts = [],
  busy = false,
  timer;
const network = queue(4),
  encoder = queue(1);
let controller = new AbortController();
const originalSizes = new Map(),
  failedVideos = new Set();
let draftURL = "",
  draftId = "",
  removedDraft;
let selectedKind = "all";
const remoteLoads = new Map();
const remoteAttempts = new Set();
let documentGeneration = 0;
let mediaLinks = new Map();
const source = $("markdown");
const autoCover = $("auto-cover");
autoCover.onchange = async () => {
  cover.render();
  try {
    await storage.set({ autoCover: autoCover.checked });
  } catch {
    message("封面设置仅在本次侧栏中生效，未能保存到本机", true);
  }
};
const tableOption = $("table-as-image");
tableOption.onchange = async () => {
  try {
    await storage.set({ tableAsImage: tableOption.checked });
  } catch {
    message("表格设置仅在本次侧栏中生效，未能保存到本机", true);
  }
};
const editValue = () => ({
  source: source.value,
  title: $("article-title").value,
  at: Date.now(),
  start: source.selectionStart,
  end: source.selectionEnd,
});
let history = new EditHistory(editValue());
let recovery = null;
const cover = coverManager({ getArticle: () => article, imageData, save });
const log = journal(storage, async (data) => {
  if (source.value || $("article-title").value) await addDraft();
  load(data);
  view(false);
});
function referencedFiles() {
  const list = [...(article?.images || [])];
  const reference = cover.reference();
  if (reference && !list.some((i) => i.src === reference))
    list.push({ src: reference, alt: "封面", coverOnly: true });
  return list;
}
const message = (text, error = false) => {
  $("status-message").hidden = !text;
  $("status-message").textContent = text;
  $("status-message").classList.toggle("error", error);
};
const snapshot = () => ({
  source: source.value,
  title: $("article-title").value,
  draftURL,
  draftId,
  filename,
  updatedAt: Date.now(),
  history: history.serialize(),
  coverOverride: cover.snapshot(),
  mediaLinks: [...mediaLinks],
  videoFallbacks: [...failedVideos].filter((src) => source.value.includes(src)),
});
function saveStatus(state, label) {
  $("save-state").dataset.state = state;
  $("save-state").textContent = label;
}
async function save() {
  try {
    await storage.set({ current: snapshot() });
    saveStatus("saved", "已自动保存");
  } catch {
    saveStatus("error", "保存失败");
  }
}
function tab(name) {
  for (const id of ["writing", "assets", "drafts"]) $(id).hidden = id !== name;
  document.querySelectorAll("[data-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === name);
    b.setAttribute("aria-current", b.dataset.tab === name ? "page" : "false");
  });
}
function imageData(src) {
  if (/^data:image\/webp;base64,/i.test(src)) return assets.get(src);
  return assets.get(src) || (src.startsWith("data:") ? src : "");
}
function assetKind(src) {
  return movie(src) || imageData(src)?.startsWith("data:video/mp4;")
    ? "video"
    : "image";
}

const assetDialog = $("asset-dialog");
assetDialog.onclose = () => $("asset-full").replaceChildren();

function previewAsset(src, label, video) {
  $("asset-title").textContent = label;
  const media = document.createElement(video ? "video" : "img");
  if (video) {
    media.controls = true;
    media.playsInline = true;
    media.loop = true;
  } else media.alt = label;
  media.onerror = () => {
    if (media.isConnected)
      $("asset-full").textContent = "预览失败，请重新加载素材。";
  };
  media.src = src;
  $("asset-full").replaceChildren(media);
  assetDialog.showModal();
}

for (const b of document.querySelectorAll("[data-kind]"))
  b.onclick = () => {
    selectedKind = b.dataset.kind;
    if (article) imageState();
  };
function locate(path, index, select = true, table = false) {
  const raw = source.value;
  const refs = table
    ? article.segments.filter((s) => s.type === "table").map((s) => s.markdown)
    : article.images.map((i) => i.src);
  let offset =
    raw.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0].length || 0;
  let start = -1;
  for (let i = 0; i <= index; i++) {
    const target = refs[i];
    start = raw.indexOf(target, offset);
    while (
      start >= 0 &&
      !table &&
      !/(?:!\[[^\]\n]*\]\(<?|src=["']|\]:\s*)$/i.test(
        raw.slice(Math.max(0, start - 4096), start),
      )
    )
      start = raw.indexOf(target, start + target.length);
    if (start < 0) throw new Error("无法准确定位此引用，请在源码中搜索");
    offset = start + target.length;
  }
  if (!table && !/(?:\]\(<?|src=["']|\]:\s*)$/i.test(raw.slice(0, start)))
    throw new Error("无法准确定位此地址，请在源码中搜索");
  if (select) {
    tab("writing");
    view(false);
    source.focus();
    source.setSelectionRange(start, start + path.length);
    source.scrollTop = Math.max(
      0,
      (source.scrollHeight * start) / raw.length - source.clientHeight / 2,
    );
  }
  return [start, start + path.length];
}
function imageState() {
  $("image-list").replaceChildren();
  document
    .querySelectorAll("[data-kind]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.kind === selectedKind)),
    );
  for (const [index, img] of article.images.entries()) {
    if (selectedKind !== "all" && assetKind(img.src) !== selectedKind) continue;
    const src = imageData(img.src);
    const video = assetKind(img.src) === "video";
    const kind = video ? "视频" : "图片";
    const label = img.alt || `${kind} ${index + 1}`;
    const row = document.createElement("button");
    row.className = "image-row";
    const retryable =
      !src &&
      /^https?:/i.test(img.src) &&
      remoteAttempts.has(img.src) &&
      !remoteLoads.has(img.src);
    row.disabled = (!src && !retryable) || busy;
    row.innerHTML =
      '<span class="thumbnail"></span><span class="image-info"><strong></strong><small></small></span><span class="image-state"></span>';
    row.querySelector("strong").textContent = label;
    row.querySelector("small").textContent =
      `${kind} · ${img.src.startsWith("data:") ? "内嵌素材" : img.src.split(/[?#]/)[0].split("/").pop()}`;
    const state = row.querySelector(".image-state");
    state.textContent = src ? "预览" : retryable ? "重试" : "待加载";
    if (retryable)
      row.onclick = async () => {
        row.disabled = true;
        state.textContent = "加载中";
        try {
          await prepareRemoteImages(true, img.src);
          message("已重新加载素材");
        } catch (error) {
          message(error.message, true);
        }
      };
    if (src) {
      const thumb = document.createElement(video ? "video" : "img");
      if (video) {
        thumb.muted = true;
        thumb.preload = "metadata";
      } else {
        thumb.alt = "";
        thumb.loading = "lazy";
      }
      thumb.src = src;
      row.querySelector(".thumbnail").append(thumb);
      row.setAttribute("aria-haspopup", "dialog");
      row.onclick = () => previewAsset(src, label, video);
    }
    $("image-list").append(row);
    const actions = document.createElement("div");
    actions.className = "asset-actions";
    const info = document.createElement("small");
    const size = dataSize(src);
    const original = originalSizes.get(img.src);
    const sizes =
      (original && original !== size ? humanSize(original) + " → " : "") +
      humanSize(size);
    info.textContent = src ? sizes : "";
    if (src) {
      const thumb = row.querySelector("img,video");
      const meta = () => {
        const w = video ? thumb.videoWidth : thumb.naturalWidth,
          h = video ? thumb.videoHeight : thumb.naturalHeight;
        if (w)
          info.textContent =
            sizes +
            " · " +
            w +
            " × " +
            h +
            (video ? " · " + thumb.duration.toFixed(1) + " 秒" : "");
      };
      thumb.addEventListener(video ? "loadedmetadata" : "load", meta);
      meta();
      actions.append(info);
    }
    actions.append(
      button("定位", () => locate(img.src, index)),
      button("替换", () => {
        const range = locate(img.src, index, false);
        $("swap-file").onchange = async (e) => {
          const file = e.target.files[0];
          e.target.value = "";
          if (file)
            try {
              await insertFiles([file], range);
            } catch (e) {
              message(e.message, true);
            }
        };
        $("swap-file").click();
      }),
      button("复制地址", () => navigator.clipboard.writeText(img.src)),
    );
    if (src)
      actions.append(
        button("下载", () =>
          download(
            src,
            localAsset.test(img.src)
              ? img.src.split("/").pop()
              : "asset-" + (index + 1) + "." + src.split(";")[0].split("/")[1],
          ),
        ),
      );
    if (movie(img.src))
      actions.append(
        button("改用链接", () => {
          failedVideos.add(img.src);
          render();
          save();
          tab("writing");
          $("checks").open = true;
        }),
      );
    if (/^https?:/i.test(img.src) && src)
      actions.append(
        button("重载", async () => {
          const generation = documentGeneration;
          assets.delete(img.src);
          try {
            await prepareRemoteImages(true, img.src);
          } catch (e) {
            if (generation === documentGeneration) {
              assets.set(img.src, src);
              render();
              throw e;
            }
          }
        }),
      );
    $("image-list").append(actions);
  }
  if (selectedKind === "all" || selectedKind === "table") {
    const tables = $("preview").querySelectorAll("table[data-mdx-table]");
    const blocks = article.segments.filter((s) => s.type === "table");
    tables.forEach((table, i) => {
      const png = () => tableImage(table);
      const name = "表格 " + (i + 1);
      const row = document.createElement("div");
      row.className = "asset-actions";
      row.append(
        button(name + " · 预览", () => previewAsset(png(), name, false)),
        button("定位", () => locate(blocks[i].markdown, i, true, true)),
        button("下载 PNG", () => download(png(), "table-" + (i + 1) + ".png")),
      );
      $("image-list").append(row);
    });
  }
  const videos = article.images.filter(
    (img) => assetKind(img.src) === "video",
  ).length;
  const images = article.images.length - videos;
  const ready = article.images.filter((img) => imageData(img.src)).length;
  if (!$("image-list").children.length) {
    const empty = document.createElement("p");
    empty.className = "muted small";
    empty.textContent = "当前分类暂无素材。";
    $("image-list").append(empty);
  }
  $("image-summary").textContent =
    `图片 ${images} · 视频 ${videos} · 已就绪 ${ready}/${article.images.length}`;
  $("stats").textContent =
    `${article.stats.characters} 字符 · ${images} 图片 · ${videos} 视频 · ${article.stats.tables} 表格 · 约 ${reading(article.text).minutes} 分钟`;
}
function mediaSummary(media) {
  const linked = media.filter((item) => item.href).length;
  return `${media.length} 个音视频无法内嵌，${linked} 个转为链接，${media.length - linked} 个缺少链接`;
}

function renderMedia(media) {
  const list = $("media-list");
  list.replaceChildren();
  for (const item of media) {
    const row = document.createElement("label");
    row.textContent =
      item.kind + " · " + (item.src || item.label).slice(0, 100);
    if (item.editable) {
      const input = document.createElement("input");
      input.type = "url";
      input.placeholder = "填入 https:// 地址后按回车应用";
      input.value = mediaLinks.get(item.src) || "";
      input.onkeydown = (event) => {
        if (event.key === "Enter") input.blur();
      };
      input.onchange = () => {
        mediaLinks.set(item.src, input.value.trim());
        render();
        save();
      };
      row.append(input);
    }
    const status = document.createElement("span");
    status.textContent = item.href ? "将转为链接" : "仅保留文字提示";
    row.append(status);
    list.append(row);
  }
}

function render() {
  $("clear-content").disabled =
    busy || !(source.value || $("article-title").value);
  try {
    article = parseArticle(source.value, {
      document,
      title: $("article-title").value,
      filename,
      mediaLinks,
      embedVideo: true,
      failedVideos,
    });
    if (!$("article-title").value && source.value.trim())
      $("article-title").value = article.title;
    $("welcome").hidden = !!source.value;
    $("document").hidden = !source.value;
    $("filename").textContent = filename;
    $("asset-count").textContent = article.images.length;
    const template = document.createElement("template");
    template.innerHTML = article.html;
    template.content.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src");
      const asset = assets.get(src);
      if (asset?.startsWith("data:video/mp4;")) {
        const video = document.createElement("video");
        video.src = asset;
        video.controls = video.loop = video.muted = video.playsInline = true;
        video.preload = "metadata";
        video.setAttribute("aria-label", img.alt || "动画视频");
        img.replaceWith(video);
      } else if (asset) img.src = asset;
      else if (/^https?:\/\//i.test(src)) {
        // 复用素材加载结果，避免预览和转换各发一次请求。
        if (!img.closest("table")) {
          img.removeAttribute("src");
          img.alt = (img.alt || "图片") + " · 等待加载";
        } else img.referrerPolicy = "no-referrer";
      } else if (!src.startsWith("data:")) {
        const placeholder = document.createElement("p");
        placeholder.className = "image-placeholder";
        placeholder.textContent = `▧ ${img.alt || "图片"} · 请在「素材」中加载`;
        img.replaceWith(placeholder);
      }
    });
    $("preview").replaceChildren(template.content);
    $("checks").hidden = !article.warnings.length && !article.media.length;
    $("checks-summary").textContent = article.media.length
      ? mediaSummary(article.media)
      : `${article.warnings.length} 项格式提示`;
    renderMedia(article.media);
    $("check-list").replaceChildren(
      ...article.warnings.map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      }),
    );
    imageState();
    cover.render();
    $("retry-assets").hidden =
      ![...failedVideos].some((src) => /^https?:/i.test(src)) &&
      !referencedFiles().some(
        (i) => /^https?:/i.test(i.src) && !imageData(i.src),
      );
    queueMicrotask(() =>
      prepareRemoteImages().catch((e) =>
        message(`图片未全部加载：${e.message}`, true),
      ),
    );
    $("write").disabled = !source.value || busy;
    $("save-draft").disabled = !source.value || busy;
  } catch (error) {
    article = null;
    message(error.message, true);
    $("write").disabled = true;
  }
}
function load(data) {
  $("finder").hidden = true;
  $("image-progress").hidden = true;
  assetDialog.close();
  cover.load(data.coverOverride);
  recovery = null;
  $("new-draft").hidden = $("resume").hidden = $("report").hidden = true;
  clearTimeout(timer);
  documentGeneration++;
  controller.abort();
  controller = new AbortController();
  failedVideos.clear();
  for (const src of data.videoFallbacks || []) failedVideos.add(src);
  originalSizes.clear();
  draftURL = data.draftURL || "";
  draftId = data.id || data.draftId || "";
  selectedKind = "all";
  remoteLoads.clear();
  updateQueue();
  remoteAttempts.clear();
  mediaLinks = new Map(data.mediaLinks || []);
  $("checks").open = false;
  filename = data.filename || "未命名.md";
  source.value = data.source || "";
  $("article-title").value = data.title || "";
  assets.clear();
  files = [];
  render();
  history = new EditHistory(editValue(), data.history);
  save();
  tab("writing");
}
async function importFile(file) {
  if (!file) return;
  if (!/\.(md|markdown)$/i.test(file.name))
    return message("请选择 .md 或 .markdown 文件", true);
  if (file.size > 2 * 1024 * 1024)
    return message("Markdown 文件不能超过 2 MB", true);
  if (source.value.trim()) await addDraft();
  load({ source: await file.text(), filename: file.name });
  message("已导入，检查预览后即可写入 X");
}
async function storeDrafts(next) {
  await storage.set({ drafts: next });
  drafts = next;
  renderDrafts();
}
$("draft-search").oninput = renderDrafts;
$("undo-delete").onclick = async () => {
  if (!removedDraft) return;
  if (drafts.length >= 20) return message("请先腾出一个草稿位置", true);
  const next = [...drafts];
  next.splice(removedDraft.index, 0, removedDraft.item);
  try {
    await storeDrafts(next);
    removedDraft = null;
    $("undo-delete").hidden = true;
  } catch (e) {
    message(e.message, true);
  }
};
function renderDrafts() {
  $("draft-count").textContent = drafts.length;
  const list = $("draft-list");
  list.replaceChildren();
  const query = $("draft-search").value.trim().toLowerCase();
  for (const d of drafts
    .filter((d) =>
      [d.title, d.filename, d.source].some((t) =>
        t?.toLowerCase().includes(query),
      ),
    )
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))) {
    const row = document.createElement("div");
    row.className = "draft-item";
    const update = (values) =>
      storeDrafts(
        drafts.map((item) =>
          d.id === item.id ? { ...item, ...values } : item,
        ),
      );
    const open = button(
      (d.pinned ? "置顶 · " : "") + (d.title || d.filename),
      () => {
        if (
          source.value &&
          source.value !== d.source &&
          !confirm("打开草稿将替换当前编辑内容，是否继续？")
        )
          return;
        load(d);
        view(false);
      },
      "text-button",
    );
    const meta = document.createElement("div");
    meta.className = "draft-meta";
    meta.textContent =
      new Date(d.updatedAt).toLocaleString("zh-CN") +
      " · " +
      d.source.length +
      " 字符";
    if (/^https:\/\/x\.com\/compose\/articles\/edit\/\d+/.test(d.draftURL)) {
      const link = document.createElement("a");
      link.href = d.draftURL;
      link.textContent = "打开关联草稿";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      meta.append(" · ", link);
    } else meta.append(" · 仅本地");
    const remove = button(
      "删除",
      async () => {
        const index = drafts.indexOf(d);
        await storeDrafts(drafts.filter((item) => item !== d));
        removedDraft = { index, item: d };
        $("undo-delete").hidden = false;
      },
      "draft-delete",
    );
    remove.setAttribute("aria-label", "删除草稿");
    const actions = document.createElement("div");
    actions.className = "draft-actions";
    actions.append(
      button(d.pinned ? "取消置顶" : "置顶", () =>
        update({ pinned: !d.pinned }),
      ),
      button("重命名", () => {
        const title = prompt("草稿标题", d.title)?.trim();
        if (title) return update({ title, updatedAt: Date.now() });
      }),
      button("导出", () => exportMarkdown(d)),
      remove,
    );
    ["pin", "pencil", "download", "trash"].forEach((name, index) => {
      const icon = document.createElement("span");
      icon.dataset.icon = name;
      actions.children[index].prepend(icon);
    });
    row.append(open, meta, actions);
    list.append(row);
  }
  renderIcons(list);
  if (!list.children.length)
    list.textContent = query ? "没有匹配的草稿" : "还没有保存的版本。";
}
async function addDraft() {
  const next = [...drafts];
  if (next.length >= 20) {
    const i = next.findLastIndex((d) => !d.pinned);
    if (i === -1) throw new Error("草稿已满，请取消置顶或删除一份草稿");
    if (!confirm("草稿已满，将替换最早的未置顶草稿，继续吗？"))
      throw new Error("已取消保存");
    next.splice(i, 1);
  }
  await storeDrafts([{ ...snapshot(), id: crypto.randomUUID() }, ...next]);
}
const readData = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("无法读取图片"));
    reader.readAsDataURL(blob);
  });
async function svgToWebP(file) {
  const url = URL.createObjectURL(file.slice(0, file.size, "image/svg+xml"));
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error("无法读取 SVG 图片");
    }
    const canvas = document.createElement("canvas");
    const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
    const scale = Math.min(1, 4096 / longestSide);
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const webp = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.95),
    );
    if (webp?.type !== "image/webp") throw new Error("无法将 SVG 转换为 WebP");
    return webp;
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function prepareFile(file, path, signal = controller.signal) {
  signal.throwIfAborted();
  if (movie(path) || file.type === "video/mp4")
    return readData(
      await encoder(() => prepareMovie(file, MAX_IMAGE_BYTES, signal), signal),
    );
  const isSvg =
    file.type === "image/svg+xml" ||
    ((!file.type || file.type === "application/octet-stream") &&
      /\.svg$/i.test(path.split(/[?#]/)[0]));
  if (file.size > MAX_IMAGE_BYTES) throw new Error("图片不能超过 15 MB");
  if (isSvg) file = await svgToWebP(file);
  else if (
    file.type === "image/webp" ||
    ((!file.type || file.type === "application/octet-stream") &&
      /\.webp$/i.test(path.split(/[?#]/)[0]))
  )
    return readData(
      await encoder(() => prepareWebP(file, MAX_IMAGE_BYTES), signal),
    );
  if (
    !/^image\/(png|jpeg|webp|gif)$/.test(file.type) ||
    file.size > MAX_IMAGE_BYTES
  )
    throw new Error("图片仅支持 PNG/JPEG/WebP/GIF/SVG，且不能超过 15 MB");
  return readData(file);
}
// 在 X 文章主页的隔离环境中运行，只点击唯一可见的新建入口。
async function clickNewArticle() {
  const labels =
    /^(?:新建文章|撰写文章|写文章|创建文章|新增文章|撰寫文章|寫文章|建立文章|撰写|撰寫|write|write (?:an )?article|new article|create (?:an )?article)$/i;
  for (let attempt = 0; attempt < 12; attempt++) {
    if (
      location.origin !== "https://x.com" ||
      !/^\/compose\/articles\/?$/.test(location.pathname)
    )
      return false;
    const controls = document.querySelectorAll(
      'main :is(button, [role="button"], a[href]), [data-testid="primaryColumn"] :is(button, [role="button"], a[href])',
    );
    const buttons = [...controls].filter((el) => {
      if (
        !el.getClientRects().length ||
        el.closest(
          '[hidden], [aria-hidden="true"], [aria-disabled="true"], :disabled, article, [role="listitem"]',
        )
      )
        return false;
      const link = el.closest("a[href]");
      if (
        link &&
        !/^https:\/\/x\.com\/compose\/articles\/new\/?$/.test(link.href)
      )
        return false;
      return [el.innerText, el.getAttribute("aria-label"), el.title].some(
        (label) => labels.test(label?.trim()),
      );
    });
    if (buttons.length > 1) return false;
    if (buttons.length === 1) {
      buttons[0].click();
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

let openingDraft = false;
async function openDraft(tabId) {
  if (openingDraft) throw new Error("正在新建文章，请稍候");
  openingDraft = true;
  try {
    message("正在 X 文章主页新建空白草稿…");
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: clickNewArticle,
    });
    if (!result)
      throw new Error("未能确定新建入口，请在 X 中手动新建文章后重试");
    for (let attempt = 0; attempt < 40; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      const tab = await chrome.tabs.get(tabId);
      if (!tab.active) throw new Error("请切回 X 文章标签页后重试");
      if (
        tab.url?.startsWith("https://x.com/compose/articles/edit/") &&
        tab.status === "complete"
      )
        return;
    }
    throw new Error("尚未进入编辑页，请确认 X 中的草稿状态后重试");
  } finally {
    openingDraft = false;
  }
}

async function editor(allowNew = true) {
  if (!extension) throw new Error("请先在 Chrome 加载 dist 文件夹中的扩展");
  const [active] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  if (/^https:\/\/x\.com\/compose\/articles\/?(?:[?#]|$)/.test(active?.url)) {
    if (!allowNew) throw new Error("请先打开目标草稿。检查不会自动新建文章。");
    await openDraft(active.id);
  } else if (!active?.url?.startsWith("https://x.com/compose/articles/edit/"))
    throw new Error("请在当前标签页打开 X 文章草稿");
  await chrome.scripting.executeScript({
    target: { tabId: active.id },
    files: ["content.js"],
  });
  for (let attempt = 0; ; attempt++) {
    const result = await chrome.tabs.sendMessage(active.id, {
      type: "MDX_INSPECT",
    });
    if (result.ready) return { id: active.id, ...result };
    if (attempt >= 12) throw new Error(result.reason);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
$("demo-banner").hidden = extension;
document
  .querySelectorAll("[data-tab]")
  .forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
$("import").onclick = $("welcome-import").onclick = () =>
  $("file-input").click();
$("file-input").onchange = (e) =>
  importFile(e.target.files[0]).catch((e) => message(e.message, true));
const sampleVideo = "https://cdn.jsdelivr.net/gh/wangruofeng/md-to-x@v0.2.20/public/mdx-assets/demo.mp4";
const bundledVideo = "./mdx-assets/demo.mp4";
$("sample").onclick = () =>
  load({
    filename: "欢迎使用.md",
    source: `# 把写作的时间，还给写作

从 Markdown 到 X 长文，只需要一份文档。

## 专注内容

保留 **重要观点**、*语气*和[参考链接](https://example.com)。

- 导入 Markdown
- 检查文章预览
- 写入空白草稿

## 一篇文章的时间分配

| 环节 | 主要任务 | 用时 |
| :--- | :---: | ---: |
| 构思 | 列提纲 | 10 分钟 |
| 写作 | 完成初稿 | 30 分钟 |
| 校对 | 核对引用 | 5 分钟 |
| 合计 | — | 45 分钟 |

## 视频导入测试

播放下面的 5 秒无声视频，看看倒计时是否流畅。

![五秒倒计时](${sampleVideo})

> 好的工具，让表达更轻松。`,
  });
source.oninput = () => {
  $("image-progress").hidden = true;
  render();
  history.record(editValue());
  saveStatus("saving", "正在保存…");
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    save();
  }, 400);
};
$("article-title").oninput = source.oninput;
document.addEventListener("visibilitychange", () => {
  if (document.hidden && timer) {
    clearTimeout(timer);
    timer = null;
    save();
  }
});
$("welcome").addEventListener("paste", (e) => {
  if (e.defaultPrevented) return;
  const text = e.clipboardData.getData("text/plain");
  if (text) {
    e.preventDefault();
    load({ source: text });
  }
});
for (const event of ["dragenter", "dragover"])
  $("drop-zone").addEventListener(event, (e) => {
    e.preventDefault();
    if (!busy) $("drop-overlay").hidden = false;
  });
$("drop-zone").addEventListener("dragleave", (e) => {
  if (!$("drop-zone").contains(e.relatedTarget))
    $("drop-overlay").hidden = true;
});
$("drop-zone").addEventListener("drop", (e) => {
  e.preventDefault();
  $("drop-overlay").hidden = true;
  if (busy) return;
  const list = [...e.dataTransfer.files];
  if (list.length && list.every(isAttachment))
    insertFiles(list).catch((e) => message(e.message, true));
  else importFile(list[0]).catch((e) => message(e.message, true));
});
function isAttachment(f) {
  return f.type.startsWith("image/") || movie(f.name) || f.type === "video/mp4";
}
document.addEventListener(
  "paste",
  (e) => {
    if (
      busy ||
      $("writing").hidden ||
      document.querySelector("dialog[open]") ||
      e.target.closest("input")
    )
      return;
    const list = [...e.clipboardData.files].filter(isAttachment);
    if (!list.length) return;
    e.preventDefault();
    insertFiles(list).catch((e) => message(e.message, true));
  },
  true,
);
async function insertFiles(list, range = null) {
  const original = source.value;
  const signal = controller.signal;
  const start = range?.[0] ?? source.selectionStart,
    end = range?.[1] ?? source.selectionEnd;
  const lines = [];
  for (const file of list) {
    const data = await prepareFile(file, file.name, signal);
    const ext = data.split(";")[0].split("/")[1];
    const path = "./mdx-assets/" + crypto.randomUUID() + "." + ext;
    const blob = await (await fetch(data)).blob();
    signal.throwIfAborted();
    await fileStore(path, blob);
    signal.throwIfAborted();
    if (source.value !== original || busy)
      throw new Error("编辑内容已变化，请重新插入");
    assets.set(path, data);
    originalSizes.set(path, file.size);
    lines.push(
      range
        ? path
        : "![" +
            (file.name || "素材").replace(/[\[\]\r\n]/g, "-") +
            "](" +
            path +
            ")",
    );
  }
  tab("writing");
  view(false);
  source.setRangeText(
    range ? lines[0] : "\n\n" + lines.join("\n\n") + "\n\n",
    start,
    end,
    "end",
  );
  source.oninput();
  source.focus();
  clearTimeout(timer);
  await save();
}
function view(preview) {
  if (preview) $("finder").hidden = true;
  $("preview").hidden = !preview;
  $("source-container").hidden = preview;
  $("source-view").classList.toggle("selected", !preview);
  $("preview-view").classList.toggle("selected", preview);
  $("source-view").setAttribute("aria-pressed", String(!preview));
  $("preview-view").setAttribute("aria-pressed", String(preview));
}
$("source-view").onclick = () => view(false);
$("preview-view").onclick = () => view(true);
function format(kind) {
  if (busy) return;
  view(false);
  const [before, after] = {
    bold: ["**", "**"],
    italic: ["*", "*"],
    heading: ["\n## ", "\n"],
    subheading: ["\n### ", "\n"],
    quote: ["\n> ", "\n"],
    list: ["\n- ", "\n"],
    "ordered-list": ["\n", "\n"],
    link: ["[", "](https://example.com)"],
    image: ["![", "](imgs/image.png)"],
    code: ["\n```\n", "\n```\n"],
  }[kind];
  const start = source.selectionStart,
    end = source.selectionEnd;
  const selected = source.value.slice(start, end) || "内容";
  const content =
    kind === "ordered-list"
      ? selected
          .split("\n")
          .map((line, i) => `${i + 1}. ${line}`)
          .join("\n")
      : selected;
  source.setRangeText(before + content + after, start, end, "select");
  source.focus();
  source.oninput();
}
document
  .querySelectorAll("[data-format]")
  .forEach((b) => (b.onclick = () => format(b.dataset.format)));
source.onkeydown = (e) => {
  if ((e.metaKey || e.ctrlKey) && ["b", "i"].includes(e.key.toLowerCase())) {
    e.preventDefault();
    format(e.key.toLowerCase() === "b" ? "bold" : "italic");
  }
};
document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.isComposing) return;
  const key = e.key.toLowerCase();
  if (key === "s") {
    e.preventDefault();
    clearTimeout(timer);
    save();
    return;
  }
  if (
    busy ||
    (![source, $("article-title")].includes(e.target) &&
      !(e.target === document.body && !$("writing").hidden))
  )
    return;
  if (key !== "z" && !(key === "y" && e.ctrlKey)) return;
  e.preventDefault();
  const value = history.move(e.shiftKey || key === "y" ? 1 : -1);
  if (!value) return;
  source.value = value.source;
  $("article-title").value = value.title;
  render();
  source.setSelectionRange(value.start ?? 0, value.end ?? 0);
  clearTimeout(timer);
  save();
});
$("clear-content").onclick = () => {
  if (
    busy ||
    !confirm(
      "清空当前标题、正文和图片？此操作无法撤销。已保存的草稿和 X 上的文章会保留。",
    )
  )
    return;
  $("file-input").value = "";
  $("folder-input").value = "";
  $("image-progress").hidden = true;
  load({});
  view(false);
  message("已清空当前内容");
};
$("save-draft").onclick = () =>
  addDraft().then(
    () => {
      clearTimeout(timer);
      load({});
      message("已存入草稿，编辑区已清空");
    },
    (e) => message(e.message, true),
  );
$("choose-folder").onclick = () => $("folder-input").click();
$("folder-input").onchange = async (e) => {
  const selectedFiles = [...e.target.files];
  for (const src of failedVideos)
    if (resolveLocalImage(src, selectedFiles) && !/^https?:/i.test(src))
      failedVideos.delete(src);
  render();
  files = selectedFiles;
  try {
    for (const image of new Map(
      referencedFiles().map((item) => [item.src, item]),
    ).values()) {
      if (/^(https?:|data:)/.test(image.src)) continue;
      const file = resolveLocalImage(image.src, selectedFiles);
      if (!file) continue;
      try {
        const dataURL = await prepareFile(file, file.name);
        if (files !== selectedFiles) return;
        originalSizes.set(image.src, file.size);
        assets.set(image.src, dataURL);
      } catch (error) {
        if (files !== selectedFiles) return;
        if (!movie(image.src)) throw error;
        assets.delete(image.src);
        failedVideos.add(image.src);
        message(file.name + " · " + error.message + "，请填写视频链接", true);
      }
    }
    $("folder-state").textContent =
      `已选择 ${files.length} 个文件；仅载入文章引用的素材`;
    render();
  } catch (e) {
    if (files === selectedFiles) {
      render();
      message(e.message, true);
    }
  }
};
async function prepareRemoteImages(retry = false, only = null) {
  const generation = documentGeneration;
  const signal = controller.signal;
  const images =
    Array.from(
      new Map(referencedFiles().map((item) => [item.src, item])).values(),
    ).filter(
      (i) =>
        (!only || i.src === only) &&
        (i.src === bundledVideo || localAsset.test(i.src) ||
          /^(https?:|data:image\/webp;base64,)/i.test(i.src)) &&
        !assets.has(i.src),
    ) || [];
  if (!images.length) return;
  const visible = new Set(
    [...$("preview").querySelectorAll("img,video")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.height && r.top < innerHeight && r.bottom > 0;
      })
      .map((el) => el.getAttribute("aria-label") || el.alt?.split(" · ")[0]),
  );
  images.sort(
    (a, b) => Number(visible.has(b.alt)) - Number(visible.has(a.alt)),
  );
  const results = await Promise.allSettled(
    images.map((img) => {
      if (remoteLoads.has(img.src)) return remoteLoads.get(img.src);
      if (!retry && remoteAttempts.has(img.src)) return;
      remoteAttempts.add(img.src);
      const pending = network(async () => {
        if (localAsset.test(img.src)) {
          const file = await fileStore(img.src);
          if (!file)
            throw new Error("本机找不到此素材，请替换或重新选择文件夹");
          const dataURL = await prepareFile(file, img.src, signal);
          signal.throwIfAborted();
          assets.set(img.src, dataURL);
          originalSizes.set(img.src, file.size);
          return;
        }
        const limit = movie(img.src) ? maxVideo : MAX_IMAGE_BYTES;
        const bundled = () => fetch(chrome.runtime.getURL(bundledVideo.slice(2)), { signal });
        const options = {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
          signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(img.src === sampleVideo ? 5000 : movie(img.src) ? 90000 : 20000),
          ]),
        };
        let response;
        if (img.src === bundledVideo) response = await bundled();
        else if (img.src === sampleVideo) {
          // 网络受限时使用同一份随包资源，不改变导出的公开地址。
          response = await fetch(img.src, options).catch(() => null);
          signal.throwIfAborted();
          if (!response?.ok || !response.headers.get("content-type")?.startsWith("video/mp4"))
            response = await bundled();
        } else response = await fetch(img.src, options);
        if (!response.ok) throw new Error(`素材加载失败：${response.status}`);
        const length = Number(response.headers.get("content-length"));
        if (length > limit) throw new Error("网络素材超过大小限制");
        const reader = response.body.getReader();
        const chunks = [];
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > limit) {
            await reader.cancel();
            throw new Error("网络素材超过大小限制");
          }
          chunks.push(value);
        }
        const dataURL = await prepareFile(
          new Blob(chunks, {
            type:
              response.headers.get("content-type")?.split(";")[0].trim() || "",
          }),
          img.src,
          signal,
        );
        if (generation === documentGeneration) {
          originalSizes.set(img.src, size);
          assets.set(img.src, dataURL);
        }
      }, signal);
      remoteLoads.set(img.src, pending);
      updateQueue();
      pending
        .finally(() => {
          if (remoteLoads.get(img.src) === pending) {
            remoteLoads.delete(img.src);
            updateQueue();
          }
        })
        .catch(() => {});
      return pending;
    }),
  );
  if (generation !== documentGeneration) return;
  const failed = images.filter(
    (img, i) =>
      movie(img.src) && results[i].status === "rejected" && !img.coverOnly,
  );
  for (const img of failed) failedVideos.add(img.src);
  if (failed.length)
    message("MP4 无法加载或转换，已改为链接或文字提示，请检查后写入。", true);
  if (failed.length || images.some((i) => assets.has(i.src))) render();
  else if (article && results.some((r) => r.status === "rejected"))
    imageState();
  const index = results.findIndex(
    (r, i) =>
      r.status === "rejected" && !images[i].coverOnly && !movie(images[i].src),
  );
  if (index >= 0)
    throw new Error(
      `${images[index].alt || "素材"} · ${results[index].reason.message}`,
    );
}
function updateQueue() {
  const el = $("asset-progress");
  el.hidden = !remoteLoads.size;
  el.textContent = remoteLoads.size
    ? "准备素材 · 剩余 " + remoteLoads.size + " 项"
    : "";
}
function connectionText(target) {
  return target.occupied ? "已连接 · 草稿已有内容" : "已连接 · 空白草稿就绪";
}
$("check-editor").onclick = async () => {
  $("check-editor").disabled = true;
  $("write").disabled = true;
  $("connection-dot").classList.remove("connected");
  message("正在连接 X 编辑器…");
  try {
    const result = await editor();
    $("connection-text").textContent = connectionText(result);
    $("connection-dot").classList.add("connected");
    message("");
  } catch (e) {
    message(e.message, true);
    $("connection-dot").classList.remove("connected");
    $("connection-text").textContent = "尚未连接 X 编辑器";
  } finally {
    $("check-editor").disabled = busy;
    $("write").disabled = busy || !article || !source.value;
  }
};
// 每张图片最多 15 MiB。单独响应图片请求，避免整篇 Base64 超过 Chrome 的消息上限。
// 表格转 PNG 和原文回退都保持段落顺序，按转换前的类型统计。
function importProgress(kinds, tableLabel) {
  const labels = { image: "图片", video: "视频", table: tableLabel };
  const totals = { image: 0, video: 0, table: 0 };
  const done = { ...totals };
  for (const kind of kinds) if (kind) totals[kind]++;
  const visible = Object.keys(labels).filter((kind) => totals[kind]);
  let cursor = 0;
  return (count) => {
    while (cursor < count && cursor < kinds.length) {
      const kind = kinds[cursor++];
      if (kind) done[kind]++;
    }
    const line = $("image-progress");
    line.hidden = !visible.length;
    line.textContent = visible
      .map((kind) => `${labels[kind]} ${done[kind]}/${totals[kind]}`)
      .join(" · ");
  };
}

async function transferArticle(tabId, payload, update) {
  const transferId = crypto.randomUUID();
  const segments = payload.segments.map((segment) =>
    segment.type === "image" ? { type: "image" } : segment,
  );
  function provideImage(request, sender, reply) {
    if (
      request.type === "MDX_PROGRESS" &&
      request.transferId === transferId &&
      sender.tab?.id === tabId
    ) {
      $("progress").value = (request.done / request.total) * 100;
      update(request.done);
      return;
    }
    if (
      request.type !== "MDX_GET_IMAGE" ||
      request.transferId !== transferId ||
      sender.id !== chrome.runtime.id ||
      sender.tab?.id !== tabId ||
      sender.frameId !== 0
    )
      return;
    const segment = payload.segments[request.index];
    if (segment?.type === "image") reply(segment.dataURL);
  }
  chrome.runtime.onMessage.addListener(provideImage);
  $("stop").hidden = false;
  $("stop").disabled = false;
  $("stop").onclick = async () => {
    $("stop").disabled = true;
    message("将在当前段落结束后停止…");
    try {
      await chrome.tabs.sendMessage(tabId, { type: "MDX_STOP", transferId });
    } catch {
      message("无法确认停止状态，请检查 X 草稿", true);
    }
  };
  try {
    return await chrome.tabs.sendMessage(tabId, {
      type: "MDX_WRITE",
      transferId,
      payload: { ...payload, segments },
    });
  } finally {
    $("stop").hidden = true;
    chrome.runtime.onMessage.removeListener(provideImage);
  }
}

function publishingError(title) {
  if (!title.trim() || [...title].length > 100)
    return "请填写不超过 100 字的标题";
  if (!article.segments.length) return "正文为空，请先添加内容";
  if (tableOption.checked) {
    try {
      for (const t of $("preview").querySelectorAll("table[data-mdx-table]"))
        tableImage(t);
    } catch (e) {
      return e.message;
    }
  }
  return "";
}
$("retry-assets").onclick = () => {
  for (const src of failedVideos)
    if (/^https?:/i.test(src)) failedVideos.delete(src);
  render();
  save();
  prepareRemoteImages(true).catch((e) => message(e.message, true));
};
$("preflight").onclick = () => {
  if (!article) return message("请先修复 Markdown 解析错误", true);
  const title = $("article-title").value;
  checkPanel({
    title,
    info: describe(article, assetKind, imageData, source.value),
    asImage: tableOption.checked,
    error: publishingError(title),
    media: article.media.length ? mediaSummary(article.media) : "",
    cover: !!cover.currentCover(),
    missingCover: !!cover.reference() && !cover.currentCover(),
    write: () => publish(),
    inspect: async () => connectionText(await editor(false)),
  });
};
function freeze(disabled) {
  document.querySelectorAll("button,input,textarea,select").forEach((el) => {
    el.disabled = disabled;
  });
}

async function sendCover(target) {
  const data = await cover.uploadData();
  const send = token => chrome.tabs.sendMessage(target.id, {
    type: "MDX_COVER", url: target.draftURL, data, token,
  });
  let result = await send();
  if (result?.confirm) {
    if (!confirm("X 草稿已有封面或无法确认是否为空。要替换封面吗？取消将保留原封面，不影响正文。"))
      return "已跳过封面，原封面已保留";
    result = await send(result.confirm);
  }
  if (!result?.ok) throw new Error(result?.error || "未收到封面确认，请在 X 核对");
  return "封面 1/1 · 已检测到预览";
}

$("cover-send").onclick = async () => {
  if (busy || !cover.currentCover()) return;
  busy = true;
  freeze(true);
  try {
    const target = await editor(false);
    if (draftURL && draftURL !== target.draftURL &&
        !confirm("当前 X 草稿与本地关联的草稿不同。仍要上传到当前草稿吗？")) return;
    message("正在单独上传封面…");
    message(await sendCover(target));
  } catch (error) {
    message("封面未确认：" + error.message, true);
  } finally {
    busy = false;
    freeze(false);
    render();
  }
};
$("write").onclick = () => publish();
$("resume").onclick = () => publish(recovery);
async function publish(previous = null) {
  if (busy || !article || $("check-editor").disabled) return;
  busy = true;
  $("image-progress").hidden = true;
  const generation = documentGeneration;
  let entry,
    info,
    done = previous?.done || 0;
  let result;
  freeze(true);
  try {
    const title = $("article-title").value.trim();
    const error = publishingError(title);
    if (error) throw new Error(error);
    message("正在检查素材和目标草稿…");
    try {
      await prepareRemoteImages(true);
    } catch (e) {
      tab("assets");
      throw e;
    }
    if (generation !== documentGeneration) return;
    const asImage = tableOption.checked;
    info = describe(article, assetKind, imageData, source.value);
    if (info.missing.length) {
      tab("assets");
      throw new Error(
        "未加载：" +
          info.missing
            .map((i) => i.alt || i.src)
            .join("、")
            .slice(0, 200),
      );
    }
    const issues = [...info.warnings];
    if (article.media.length) issues.push(mediaSummary(article.media));
    if (
      issues.length &&
      !previous &&
      !confirm(issues.join("\n") + "\n继续写入？")
    ) {
      message("已取消导入");
      return;
    }
    const tables = $("preview").querySelectorAll("table[data-mdx-table]");
    let tableIndex = 0;
    const payload = {
      title,
      segments: article.segments.map((segment) => {
        if (segment.type === "table" && asImage)
          return { type: "image", dataURL: tableImage(tables[tableIndex++]) };
        if (segment.type === "image")
          return { ...segment, dataURL: imageData(segment.src) };
        return segment;
      }),
    };
    const target = await editor(!previous);
    if (generation !== documentGeneration) return;
    payload.draftURL = target.draftURL;
    payload.signature = await fingerprint(payload);
    if (previous) {
      if (
        payload.signature !== previous.signature ||
        target.id !== previous.tabId
      )
        throw new Error("文章、素材或目标已变化，不能续写");
      payload.resumeKey = previous.resumeKey;
      payload.compatibleDraft = previous.compatibleDraft;
    } else if (target.occupied) {
      if (!target.revision) throw new Error("请刷新 X 编辑页后重试");
      if (
        !confirm(
          "当前 X 草稿已有内容。确认后将备份可读取的文字并覆盖原稿，媒体和排版无法完整恢复。取消可保留原稿并选择新建草稿。",
        )
      ) {
        $("new-draft").hidden = false;
        message("已取消导入，原草稿已保留");
        return;
      }
      await log.backup(target);
      payload.overwriteRevision = target.revision;
    }
    const mode = info.counts.table
      ? asImage
        ? "表格转图片"
        : "原生表格"
      : "无表格";
    entry = {
      id: crypto.randomUUID(),
      time: Date.now(),
      title,
      url: target.draftURL,
      version: chrome.runtime.getManifest().version,
      mode,
      status: "写入中断或未收到结果，请检查 X 草稿",
      progress: summary(info.kinds, done),
      cover: !!(cover.currentCover() || cover.reference()),
      tableImages: asImage && !!info.counts.table,
      images: (info.counts.image || 0) + (asImage ? info.counts.table || 0 : 0),
      videos: info.counts.video || 0,
    };
    await log.record(entry);
    $("progress").hidden = false;
    $("progress").value = 0;
    const kinds = info.kinds.map((k) =>
      ["video", "image", "table"].includes(k) ? k : null,
    );
    let update = importProgress(kinds, asImage ? "表格转图片" : "表格");
    update(done);
    message("正在写入，请保持当前 X 编辑器打开…");
    const send = () =>
      transferArticle(target.id, payload, (count) => {
        done = Math.max(done, count);
        update(done);
      });
    result = await send();
    if (result.needsTextFallback) {
      const affected = [
        payload.segments.some((s) => s.type === "table") && "表格",
        payload.segments.some((s) => s.type === "code") && "代码块",
      ]
        .filter(Boolean)
        .join("和");
      if (
        !confirm(
          `当前无法插入原生${affected}。是否改用 Markdown 原文？取消会保留原草稿。`,
        )
      ) {
        $("image-progress").hidden = true;
        entry.status = "已取消，尚未写入 X 草稿";
        message(entry.status);
        return;
      }
      payload.compatibleDraft = target.draftURL;
      if (!asImage) update = importProgress(kinds, "表格原文");
      result = await send();
    }
    if (article.media.length)
      entry.detail = [entry.detail, mediaSummary(article.media)]
        .filter(Boolean)
        .join("\n");
    if (payload.compatibleDraft && !result.capability?.ready)
      entry.mode = asImage
        ? "表格转图片 · 代码块按原文写入"
        : "原生内容块按 Markdown 原文写入";
    if (result.error) {
      done = result.done ?? done;
      recovery = result.resumeKey
        ? {
            tabId: target.id,
            done,
            signature: payload.signature,
            resumeKey: result.resumeKey,
            compatibleDraft: payload.compatibleDraft,
          }
        : null;
      throw new Error(result.error);
    }
    if (result.unverified) {
      done = kinds.length;
      recovery = null;
      entry.status = result.unverified;
      message(entry.status);
      return;
    }
    if (!result.success) throw new Error("未收到写入确认，请检查原稿");
    draftURL = target.draftURL;
    await save();
    if (draftId && drafts.some((d) => d.id === draftId)) {
      const updated = drafts.map((d) =>
        d.id === draftId ? { ...d, draftURL } : d,
      );
      try {
        await storage.set({ drafts: updated });
        drafts = updated;
        renderDrafts();
      } catch {
        entry.detail += " · 地址关联未保存";
      }
    }
    recovery = null;
    $("new-draft").hidden = true;
    done = kinds.length;
    update(done);
    entry.audit = result.audit;
    entry.status = "已写入 X 草稿，云端保存待确认";
    if (
      result.audit &&
      (result.audit.images < entry.images ||
        result.audit.videos < entry.videos ||
        result.audit.links < result.audit.expectedLinks)
    )
      entry.status += "。媒体或链接数量需复核，请查看报告";
    if (entry.cover) {
      entry.coverResult = "自动上传已关闭";
      if (autoCover.checked) {
        message("正文已写入，正在上传封面…");
        try {
          entry.coverResult = await sendCover(target);
        } catch (error) {
          entry.coverResult = "封面未确认：" + error.message + "。可在素材中单独上传或下载";
        }
      }
    }
    message(entry.status + (entry.coverResult ? "。" + entry.coverResult : ""));
  } catch (e) {
    const location =
      entry && !/尚未写入/.test(e.message) && info.labels[done] ? " · 待核对 " + info.labels[done] : "";
    if (entry) entry.status = e.message + location;
    message(e.message + location, true);
  } finally {
    if (entry) {
      entry.progress = summary(info.kinds, done);
      try {
        await log.record(entry);
      } catch {
        message(entry.status + "。记录未保存，请检查本机空间", true);
      }
    }
    busy = false;
    freeze(false);
    $("progress").hidden = true;
    $("resume").hidden = !recovery;
    render();
  }
}
$("new-draft").onclick = async () => {
  try {
    const tab = await chrome.tabs.create({
      url: "https://x.com/compose/articles",
    });
    for (let i = 0; i < 40; i++) {
      if ((await chrome.tabs.get(tab.id)).status === "complete") break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await openDraft(tab.id);
    $("new-draft").hidden = true;
    message("已新建空白草稿，请确认后写入");
  } catch (e) {
    message(e.message, true);
  }
};
installTools({
  getArticle: () => article,
  getHistory: () => history.serialize(),
  source,
  view,
  snapshot,
  format,
  cover,
  imageData,
  message,
  isBusy: () => busy,
});
$("help").onclick = () => $("help-dialog").showModal();
renderIcons();
try {
  const preferences = await storage.get("tableAsImage");
  autoCover.checked = (await storage.get("autoCover")).autoCover !== false;
  tableOption.checked = preferences.tableAsImage !== false;
  const result = await storage.get("current");
  const saved = await storage.get("drafts");
  drafts = saved.drafts || [];
  if (result.current) load(result.current);
  else render();
  renderDrafts();
} catch (e) {
  render();
  message(`无法恢复本地草稿：${e.message}`, true);
}
