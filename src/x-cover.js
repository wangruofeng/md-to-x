import { articleNodes } from "./editor-body.js";

const coverName = /封面|头图|頭圖|横幅|橫幅|(?:^|[ _-]|article)(?:cover|banner|header[ _-]?(?:image|photo|media))/i;
const label = el => [el.dataset.testid, el.getAttribute("aria-label"), el.title, el.alt,
  el.matches('button,[role="button"],label') ? el.textContent : ""].filter(Boolean).join(" ");
const fileSelector = 'input[type="file"]:not([disabled]):not([multiple])';
const dialogs = () => [...document.querySelectorAll('[role="dialog"],dialog[open]')];
let pending;

function coverFormat(accept) {
  const types = accept.toLowerCase().split(",").map(value => value.trim());
  if (!accept.trim() || types.some(type => ["*/*", "image/*", "image/webp", ".webp"].includes(type)))
    return "image/webp";
  if (types.some(type => ["image/png", ".png"].includes(type))) return "image/png";
  if (types.some(type => ["image/jpeg", "image/jpg", ".jpeg", ".jpg"].includes(type))) return "image/jpeg";
  return null;
}

async function coverFile(data, format) {
  const type = /^data:(image\/(?:webp|png|jpeg));base64,/.exec(data)?.[1];
  if (!type) throw new Error("封面格式有误");
  // 已保存的旧版 JPEG 和只接受指定格式的上传控件均在提交前适配。
  if (type !== format) {
    const image = new Image();
    image.src = data;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (format === "image/jpeg") {
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(image, 0, 0);
    data = canvas.toDataURL(format, 0.95);
    if (!data.startsWith("data:" + format + ";base64,")) throw new Error("浏览器无法生成封面格式");
  }
  const bytes = Uint8Array.from(atob(data.split(",")[1]), c => c.charCodeAt(0));
  const extension = format === "image/jpeg" ? "jpg" : format.slice(6);
  return new File([bytes], "cover." + extension, { type: format });
}

function locate(url) {
  const { title, body } = articleNodes(document);
  if (!title || !body || location.href !== url || !/^\/compose\/articles\/edit\/\d+(?:\/focus)?\/?$/.test(location.pathname))
    throw new Error("草稿已变化，请重新检查");
  const scope = title.closest('[data-testid="primaryColumn"],main,[role="main"]') || document;
  const beforeTitle = el => !el.contains(title) && !el.contains(body) && !body.contains(el) &&
    !el.closest('aside,nav,[hidden],[inert]') && Boolean(el.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING);
  const nodes = [...scope.querySelectorAll('[data-testid],[aria-label],[title],button,label,[role="button"],img[alt]')]
    .filter(el => beforeTitle(el) && coverName.test(label(el)));
  const matches = new Map();
  for (const node of nodes) {
    let zone = node;
    for (let depth = 0; zone && depth < 6 && beforeTitle(zone); depth++, zone = zone.parentElement) {
      const files = zone.matches(fileSelector) ? [zone] : [...zone.querySelectorAll(fileSelector)];
      if (files.length > 1) break;
      if (!files.length) continue;
      const file = files[0];
      if (coverFormat(file.accept)) {
        if (!matches.has(file)) matches.set(file, zone);
      }
      break;
    }
  }
  if (matches.size !== 1) throw new Error("未识别到唯一的封面上传控件");
  const [[file, zone]] = matches;
  const images = [...scope.querySelectorAll('img[src],[style*="background-image"]')]
    .filter(el => beforeTitle(el) && (zone.contains(el) || coverName.test(label(el)) || el.getBoundingClientRect().width > 140));
  const src = el => el.src || el.style.backgroundImage;
  const revision = images.map(src).join("|");
  const empty = !revision && !file.files.length && nodes.some(el => zone.contains(el) &&
    /添加|新增|上傳|上传|\badd\b|upload/i.test(label(el)) && !/更换|替换|更改|change|replace|remove|删除/i.test(label(el)));
  const loaded = images.filter(el => (zone.contains(el) || coverName.test(label(el))) &&
    (el.naturalWidth > 0 || el.style.backgroundImage)).map(src);
  return { file, revision, loaded, empty };
}

export async function uploadCover({ url, data, token }) {
  const state = locate(url);
  const approval = pending;
  pending = null;
  if (token) {
    if (approval?.token !== token || approval.url !== url || approval.file !== state.file ||
        approval.revision !== state.revision) throw new Error("封面已变化，请重新确认");
  } else if (!state.empty) {
    pending = { ...state, url, token: crypto.randomUUID() };
    return { confirm: pending.token };
  }
  const format = coverFormat(state.file.accept);
  const file = await coverFile(data, format);
  const latest = locate(url);
  if (latest.file !== state.file || latest.revision !== state.revision ||
      latest.empty !== state.empty || coverFormat(latest.file.accept) !== format)
    throw new Error("封面已变化，请重新确认");
  const transfer = new DataTransfer();
  transfer.items.add(file);
  const prior = new Set(dialogs());
  const input = state.file;
  input.files = transfer.files;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));

  let applied = false, preview = "";
  for (let n = 0; n < 48; n++) {
    await new Promise(resolve => setTimeout(resolve, 250));
    if (location.href !== url) throw new Error("已切换草稿，请核对原稿封面");
    const modal = dialogs().filter(el => !prior.has(el));
    if (modal.length) {
      const crop = modal[0];
      if (!applied && modal.length === 1 &&
          crop.querySelector('canvas,[data-testid*="crop" i],input[type="range"],[role="slider"]') &&
          /裁剪|裁切|编辑图片|編輯圖片|crop|edit (image|media|photo)/i.test(label(crop) + crop.textContent)) {
        const buttons = [...crop.querySelectorAll('button,[role="button"]')].filter(b =>
          !b.disabled && b.getAttribute("aria-disabled") !== "true" && b.getClientRects().length &&
          /^(应用|套用|完成|保存|儲存|apply|done|save)$/i.test(b.textContent.trim() || b.getAttribute("aria-label")));
        if (buttons.length === 1) {
          applied = true;
          buttons[0].click();
        }
      }
      continue;
    }
    let next;
    try { next = locate(url); } catch { continue; }
    if (next.revision && next.revision !== state.revision &&
        next.loaded.some(src => !state.loaded.includes(src))) {
      if (preview === next.revision) return { ok: true };
      preview = next.revision;
    }
  }
  throw new Error("未确认封面预览，请在 X 检查或完成裁剪");
}
