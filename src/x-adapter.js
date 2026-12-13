import { editorText, normalizeText, verifyBody } from "./body-check.js";
import { articleNodes as nodes } from "./editor-body.js";

export function inspectEditor(document, url) {
  const location = new URL(url);
  const { title, body } = nodes(document);
  const validPage =
    location.origin === "https://x.com" &&
    /^\/compose\/articles\/edit\/\d+(\/focus)?\/?$/.test(location.pathname);
  const ready = validPage && !!title && !!body;
  const missing = [!title && "标题框", !body && "正文编辑区"].filter(Boolean);
  let reason = "";
  if (!validPage) reason = "请打开 X 文章编辑页";
  else if (!ready)
    reason = "未识别到 X 文章的" + missing.join("和") + "，请刷新编辑页后重试";
  return {
    ready,
    occupied:
      ready &&
      !!(
        title.value.trim() ||
        body.textContent.replace(/[\u200b-\u200d\ufeff]/g, "").trim() ||
        body.querySelector('img,video,[data-block-type="atomic"]')
      ),
    reason,
  };
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await pause(100);
  }
  throw new Error(
    "X 未确认接收内容。可能已有部分写入，请到 X 检查，勿重复导入。",
  );
}
const isMarkdownBlock = (segment) =>
  segment.type === "table" || segment.type === "code";

// 只重试无副作用的 check，绝不重放实际写入。
export async function checkNative(nativeTable, url, retry = true) {
  const delays = retry ? [0, 200, 400, 800, 1200] : [0];
  for (const [index, delay] of delays.entries()) {
    if (delay) await pause(delay);
    const verify = () => {
      if (globalThis.location && location.href !== url)
        throw new Error("草稿已切换，请重新检查连接");
    };
    verify();
    let result;
    try {
      result = await nativeTable({ action: "check" });
      if (typeof result?.ready !== "boolean") throw new Error("未收到有效响应");
    } catch (error) {
      if (index + 1 === delays.length)
        throw new Error(
          `原生接口检测失败（${index + 1} 次）：${error.message}。尚未写入草稿。`,
        );
      continue;
    }
    verify();
    if (result.ready || index + 1 === delays.length)
      return { ...result, attempts: index + 1 };
  }
}

export async function writeArticle(
  payload,
  {
    document = globalThis.document,
    url = globalThis.location.href,
    onProgress = () => {},
    nativeTable,
    overwrite,
    resume,
    stopped = () => false,
    checkpoint = () => {},
    beforeMutation = () => {},
    onCapability = () => {},
  } = {},
) {
  const state = inspectEditor(document, url);
  if (!state.ready) throw new Error(state.reason);
  if (payload.draftURL && payload.draftURL !== url)
    throw new Error("草稿已切换，请重新确认");
  if (state.occupied && !overwrite && !resume)
    throw new Error("请新建空白草稿，现有内容不会被覆盖");
  if (!payload.title?.trim() || [...payload.title].length > 100)
    throw new Error("请填写不超过 100 字的标题");
  if (
    payload.segments.some(
      (s) =>
        s.type === "image" &&
        !/^data:(?:image\/(png|jpeg|webp|gif)|video\/mp4);base64,/.test(
          s.dataURL || "",
        ),
    )
  )
    throw new Error("图片尚未准备好");
  const hasBlocks = payload.segments.some(isMarkdownBlock);
  if (payload.compatibleDraft && payload.compatibleDraft !== url)
    throw new Error("草稿已切换，请重新检查连接");
  if (nativeTable) {
    let capability;
    try {
      capability = await checkNative(nativeTable, url, hasBlocks && !payload.compatibleDraft);
    } catch (error) {
      // 普通空白草稿可以直接粘贴。覆盖、续写和原生块仍须通过原有检查。
      if (hasBlocks || overwrite || resume || document.defaultView.location.href !== url ||
          !inspectEditor(document, url).ready || /草稿已切换/.test(error.message))
        throw error;
      capability = { ready: false, reason: error.message, attempts: 1 };
    }
    onCapability(capability);
    if (resume && resume.native !== capability.ready)
      throw new Error("原生接口状态已变化，无法安全续写");
    if (capability?.ready === false) {
      if (hasBlocks && !payload.compatibleDraft)
        return { needsTextFallback: true, draft: url, capability };
      nativeTable = null;
    }
  }
  if (hasBlocks && !nativeTable) {
    if (!payload.compatibleDraft)
      throw new Error("X 原生 Markdown 桥接不可用，尚未写入草稿");
    payload = {
      ...payload,
      segments: payload.segments.map((segment) => {
        if (!isMarkdownBlock(segment)) return segment;
        const text = segment.markdown;
        const html = text
          .split("\n")
          .map((line) => {
            const paragraph = document.createElement("p");
            paragraph.textContent = line || "\u00a0";
            return paragraph.outerHTML;
          })
          .join("");
        return { type: "html", text, html };
      }),
    };
  }
  const latest = inspectEditor(document, globalThis.location?.href || url);
  if (
    !latest.ready ||
    (latest.occupied && !overwrite && !resume) ||
    new URL(globalThis.location?.href || url).pathname !== new URL(url).pathname
  )
    throw new Error("草稿已变化，请重新检查空白草稿");
  const { title, body } = nodes(document);
  const win = document.defaultView;
  const ensureActive = () => {
    if (stopped()) throw new Error("已按要求停止写入");
    if (win.location.href !== url || !body.isConnected || !title.isConnected)
      throw new Error("编辑器已切换，已停止写入");
  };
  ensureActive();
  if (
    resume &&
    (resume.url !== url ||
      resume.title !== title.value ||
      resume.html !== body.innerHTML ||
      resume.title !== payload.title)
  )
    throw new Error("草稿已变化，无法安全续写");
  if (!resume) {
    if (overwrite) {
      if (
        overwrite.url !== url ||
        title.value !== overwrite.title ||
        body.innerHTML !== overwrite.html
      )
        throw new Error("确认后草稿已变化，请重新确认覆盖");
      const hasBody = () =>
        body.textContent.replace(/[\u200b-\u200d\ufeff]/g, "").trim() ||
        body.querySelector('img,video,[data-block-type="atomic"]');
      if (hasBody()) {
        if (nativeTable) {
          await nativeTable({ action: "clearBody", draft: overwrite });
        } else {
          body.focus();
          if (
            document.activeElement !== body ||
            title.value !== overwrite.title ||
            body.innerHTML !== overwrite.html ||
            win.location.href !== url
          )
            throw new Error("编辑器状态已变化，请重新确认覆盖");
          const selection = win.getSelection();
          selection.selectAllChildren(body);
          if (!document.execCommand("delete"))
            throw new Error("编辑器无法清除原正文，请检查草稿");
        }
        await until(() => !hasBody());
        if (
          !body.isConnected ||
          !title.isConnected ||
          title.value !== overwrite.title ||
          win.location.href !== url
        )
          throw new Error("编辑器已变化，已停止覆盖，请检查原草稿");
      }
    }
    Object.getOwnPropertyDescriptor(
      title instanceof win.HTMLInputElement
        ? win.HTMLInputElement.prototype
        : win.HTMLTextAreaElement.prototype,
      "value",
    ).set.call(title, payload.title);
    title.dispatchEvent(new win.Event("input", { bubbles: true }));
    title.dispatchEvent(new win.Event("change", { bubbles: true }));
  }
  const mark = (done) =>
    checkpoint({
      done,
      url,
      title: title.value,
      html: body.innerHTML,
      native: !!nativeTable,
    });
  if (!resume) mark(0);
  for (const [i, segment] of payload.segments.entries()) {
    if (i < (resume?.done || 0)) continue;
    if (i) await pause(20);
    ensureActive();
    onProgress({
      done: i,
      total: payload.segments.length,
    });
    if (
      !body.isConnected ||
      !inspectEditor(document, globalThis.location?.href || url).ready ||
      new URL(globalThis.location?.href || url).pathname !==
        new URL(url).pathname
    )
      throw new Error("编辑器已切换，请检查已写入的内容");
    if (nativeTable) {
      await nativeTable({ action: "focus" });
      await pause(0);
    }
    body.focus();
    const range = document.createRange();
    range.selectNodeContents(body);
    range.collapse(false);
    win.getSelection().removeAllRanges();
    win.getSelection().addRange(range);
    ensureActive();
    beforeMutation();
    if (segment.type === "table" || segment.type === "code") {
      // Append directly to the current DraftJS state. Only an entirely empty
      // editor needs a seed character to obtain DraftJS character metadata.
      let marker;
      if (!body.textContent.trim()) {
        marker = `MDXTABLE_${win.crypto.randomUUID()}`;
        const transfer = new win.DataTransfer();
        transfer.setData("text/html", `<p>${marker}</p>`);
        transfer.setData("text/plain", marker);
        body.dispatchEvent(
          new win.ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: transfer,
          }),
        );
        await until(() => body.textContent.includes(marker));
      }
      const previousMarkdown = (await nativeTable({ action: "read" })).markdown
        .length;
      await nativeTable({
        action: "insert",
        marker,
        markdown: segment.markdown,
      });
      // Wait for the editor's committed state, not just rendered placeholder text.
      let confirmed = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        const current = await nativeTable({ action: "read" });
        if (
          current.markdown.length === previousMarkdown + 1 &&
          current.markdown.at(-1) === segment.markdown &&
          (!marker || !current.text.includes(marker))
        ) {
          confirmed = true;
          break;
        }
        await pause(100);
      }
      if (!confirmed)
        throw new Error(
          "X 未确认保存 Markdown 内容块，请检查草稿，勿重复导入。",
        );
      mark(i + 1);
      onProgress({
        done: i + 1,
        total: payload.segments.length,
      });
      continue;
    }
    const transfer = new win.DataTransfer();
    const expectedPart =
      segment.type === "html" ? normalizeText(segment.text) : "";
    const previous = expectedPart ? normalizeText(editorText(body)) : "";
    const rules = body.querySelectorAll("hr").length;
    const media = body.querySelectorAll(
      'img,video,[data-block-type="atomic"]',
    ).length;
    if (segment.type === "html") {
      transfer.setData("text/html", segment.html);
      transfer.setData("text/plain", segment.text);
    } else {
      const [header, encoded] = segment.dataURL.split(",");
      const bytes = Uint8Array.from(win.atob(encoded), (c) => c.charCodeAt(0));
      transfer.items.add(
        new win.File(
          [bytes],
          `article-${i}.${header.includes("jpeg") ? "jpg" : header.match(/\/(\w+)/)[1]}`,
          { type: header.match(/data:([^;]+)/)[1] },
        ),
      );
    }
    body.dispatchEvent(
      new win.ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
    await until(() => {
      if (segment.type !== "html")
        return (
          body.querySelectorAll('img,video,[data-block-type="atomic"]').length >
          media
        );
      if (!expectedPart) return body.querySelectorAll("hr").length > rules;
      const actual = normalizeText(editorText(body));
      return actual !== previous && actual.includes(expectedPart);
    });
    mark(i + 1);
    onProgress({
      done: i + 1,
      total: payload.segments.length,
    });
  }
  const verification = await verifyBody(
    payload.segments,
    async () =>
      nativeTable
        ? nativeTable({ action: "read" })
        : { text: editorText(body), markdown: [] },
    ensureActive,
    pause,
  );
  if (verification.unverified) return verification;
  if (title.value !== payload.title)
    throw new Error("标题校验失败，请检查 X 草稿");
  const expectedLinks = payload.segments.flatMap((segment) => {
    if (segment.type !== "html") return [];
    const template = document.createElement("template");
    template.innerHTML = segment.html;
    return [...template.content.querySelectorAll("a[href]")].map((a) =>
      a.getAttribute("href"),
    );
  });
  const links = [...body.querySelectorAll("a[href]")].map((a) =>
    a.getAttribute("href"),
  );
  let matched = 0;
  for (const href of expectedLinks) {
    const index = links.indexOf(href);
    if (index !== -1) {
      matched++;
      links.splice(index, 1);
    }
  }
  return {
    success: true,
    audit: {
      text: verification.characters,
      links: matched,
      expectedLinks: expectedLinks.length,
      images: body.querySelectorAll("img").length,
      videos: body.querySelectorAll("video").length,
      native: !!nativeTable,
    },
  };
}
