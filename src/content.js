import { uploadCover } from "./x-cover.js";
import { articleBody, articleNodes } from "./editor-body.js";
import { inspectEditor, writeArticle } from "./x-adapter.js";
function celebrate() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const body = articleBody(document);
  if (!body) return;
  const rect = body.getBoundingClientRect();
  const x = Math.max(16, Math.min(innerWidth - 16, rect.left + rect.width / 2));
  const y = Math.max(40, Math.min(innerHeight - 40, rect.top));
  const layer = document.createElement("div");
  layer.className = "mdx-confetti";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    position: "fixed",
    inset: "0",
    pointerEvents: "none",
    zIndex: "2147483647",
    overflow: "hidden",
  });
  const colors = ["#ff6464", "#f4c542", "#45ba9a", "#5997ed", "#b779db"];
  for (let i = 0; i < 48; i++) {
    const piece = document.createElement("span");
    Object.assign(piece.style, {
      position: "absolute",
      left: `${x}px`,
      top: `${y}px`,
      width: "7px",
      height: "13px",
      background: colors[i % colors.length],
      opacity: "0",
    });
    layer.append(piece);
    const drift = (Math.random() - 0.5) * Math.min(rect.width, 600);
    piece.animate(
      [
        { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
        {
          transform: `translate(${drift * 0.55}px, -70px) rotate(200deg)`,
          opacity: 1,
          offset: 0.3,
        },
        {
          transform: `translate(${drift}px, 240px) rotate(620deg)`,
          opacity: 0,
        },
      ],
      {
        duration: 2000,
        delay: Math.random() * 250,
        easing: "ease-out",
        fill: "forwards",
      },
    );
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 2600);
}
async function receiveArticle(message, options) {
  const url = location.href;
  const { payload, transferId } = message;
  if (transferId) {
    for (const [index, segment] of payload.segments.entries()) {
      if (segment.type !== "image") continue;
      segment.dataURL = await chrome.runtime.sendMessage({
        type: "MDX_GET_IMAGE",
        transferId,
        index,
      });
      if (!segment.dataURL) throw new Error("图片传输中断，尚未写入草稿");
    }
    if (location.href !== url) throw new Error("草稿已切换，请重新检查连接");
  }
  return writeArticle(payload, { ...options, nativeTable: request => nativeTable(request, url) });
}

async function nativeTable(request, draftURL) {
  if (location.href !== draftURL) throw new Error("草稿已切换，请重新检查连接");
  const result = await chrome.runtime.sendMessage({
    type: "MDX_NATIVE_TABLE",
    draftURL,
    request,
  });
  if (result?.error) throw new Error(result.error);
  if (!result) throw new Error("X 原生接口未响应");
  return result;
}

async function draftDigest() {
  const { title, body } = articleNodes(document);
  if (!title || !body) throw new Error("请等待草稿加载完成后重新核对");
  const copy = body.cloneNode(true);
  copy
    .querySelectorAll("img,video")
    .forEach((el) => el.replaceWith("[" + el.localName + "]"));
  const parts = [
    title.value,
    copy.textContent.replace(/\s+/g, " ").trim(),
    [...body.querySelectorAll("a")].map((a) => a.getAttribute("href")),
  ];
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(parts)),
  );
  return {
    images: body.querySelectorAll("img").length,
    videos: body.querySelectorAll("video").length,
    digest: Array.from(new Uint8Array(digest)).join("."),
    page: performance.timeOrigin,
  };
}

if (!globalThis.__mdToX) {
  globalThis.__mdToX = true;
  let busy = false;
  let inspectedDraft, interrupted, activeTransfer;
  let stop = false;
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "MDX_COVER") {
      if (busy) {
        reply({ error: "正在写入，请稍候" });
        return;
      }
      busy = true;
      uploadCover(message).finally(() => { busy = false; })
        .then(reply, error => reply({ error: error.message }));
      return true;
    }
    if (message.type === "MDX_VERIFY") {
      if (busy || location.href !== message.url) {
        reply({ error: "请打开记录对应的草稿，等待写入结束后核对" });
        return;
      }
      draftDigest().then(reply, (error) => reply({ error: error.message }));
      return true;
    }
    if (message.type === "MDX_STOP") {
      if (busy && activeTransfer && activeTransfer === message.transferId)
        stop = true;
      reply({ stopped: stop });
      return;
    }
    if (message.type === "MDX_BACKUP") {
      const { title, body } = articleNodes(document);
      if (
        !inspectedDraft ||
        message.revision !== inspectedDraft.revision ||
        location.href !== inspectedDraft.url ||
        body?.innerHTML !== inspectedDraft.html ||
        title?.value !== inspectedDraft.title
      ) {
        reply({ error: "草稿已变化，无法备份，请重新检查" });
        return;
      }
      const backup = {
        title: title.value,
        text: body.innerText,
        links: [...body.querySelectorAll("a[href]")]
          .map((a) => a.href)
          .filter((href) => /^https?:/.test(href)),
        media: body.querySelectorAll("img,video").length,
        url: location.href,
        time: Date.now(),
      };
      nativeTable({ action: "read" }, inspectedDraft.url).then(
        (data) => {
          backup.markdown = data.markdown;
          reply(backup);
        },
        () => reply(backup),
      );
      return true;
    }
    if (message.type === "MDX_INSPECT") {
      const state = inspectEditor(document, location.href);
      const draftURL = location.href;
      inspectedDraft = null;
      if (state.occupied) {
        const { title, body } = articleNodes(document);
        inspectedDraft = {
          revision: crypto.randomUUID(),
          url: draftURL,
          title: title.value,
          html: body.innerHTML,
        };
      }
      reply({ ...state, draftURL, revision: inspectedDraft?.revision });
      return;
    }
    if (message.type !== "MDX_WRITE") return;
    if (busy) {
      reply({ error: "正在写入，请稍候" });
      return;
    }
    const revision = message.payload.overwriteRevision;
    if (revision && revision !== inspectedDraft?.revision) {
      reply({ error: "草稿已变化，请重新确认覆盖" });
      return;
    }
    const resume = message.payload.resumeKey ? interrupted : null;
    if (
      message.payload.resumeKey &&
      (!resume ||
        resume.key !== message.payload.resumeKey ||
        resume.signature !== message.payload.signature ||
        revision)
    ) {
      reply({ error: "续写记录已失效，请检查原稿" });
      return;
    }
    busy = true;
    stop = false;
    activeTransfer = message.transferId;
    let point = resume,
      capability,
      pendingMutation = false;
    receiveArticle(message, {
      resume,
      stopped: () => stop,
      beforeMutation: () => {
        pendingMutation = true;
      },
      checkpoint: (value) => {
        point = value;
        pendingMutation = false;
      },
      onCapability: (value) => {
        capability = value;
      },
      overwrite: revision ? inspectedDraft : null,
      onProgress: (progress) =>
        chrome.runtime
          .sendMessage({
            type: "MDX_PROGRESS",
            transferId: message.transferId,
            ...progress,
          })
          .catch(() => {}),
    })
      .then(
        async (result) => {
          try {
            if (result.success) {
              if (result.audit)
                result.audit.snapshot = await draftDigest().catch(() => null);
              inspectedDraft = null;
              interrupted = null;
              celebrate();
            }
          } catch {
            /* Decoration must not turn a successful import into a failure. */
          }
          reply({ ...result, capability });
        },
        (error) => {
          const { title, body } = articleNodes(document);
          const safe =
            !pendingMutation &&
            point &&
            point.done < message.payload.segments.length &&
            point.url === location.href &&
            title?.value === point.title &&
            body?.innerHTML === point.html &&
            message.payload.signature;
          if (safe)
            interrupted = {
              ...point,
              key: crypto.randomUUID(),
              signature: message.payload.signature,
            };
          reply({
            error: error.message,
            done: point?.done,
            capability,
            resumeKey: safe ? interrupted.key : null,
          });
        },
      )
      .finally(() => {
        busy = false;
      });
    return true;
  });
}
