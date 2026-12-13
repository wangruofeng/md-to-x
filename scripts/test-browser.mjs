import { JSDOM } from "jsdom";
import { parseArticle } from "../src/article.js";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { readFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const fixture = await build({
  entryPoints: ["tests/fixture.js"],
  bundle: true,
  write: false,
  define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
});
const profile = await mkdtemp(join(tmpdir(), "md-to-x-test-"));
const extension = resolve("dist");
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
  ],
});
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).host;
  await context.route("https://x.com/**", (route) =>
    route.fulfill({
      contentType: route.request().url().endsWith("fixture.js")
        ? "text/javascript"
        : "text/html",
      body: route.request().url().endsWith("fixture.js")
        ? fixture.outputFiles[0].text
        : '<div id="root"></div><script src="/fixture.js"></script>',
    }),
  );
  const demoURL = "https://cdn.jsdelivr.net/gh/wangruofeng/md-to-x@v0.2.20/public/mdx-assets/demo.mp4";
  await context.route(demoURL, route => route.fulfill({path:"public/mdx-assets/demo.mp4", contentType:"video/mp4"}));
  const panel = await context.newPage();
  const errors = [];
  panel.on("pageerror", (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  await panel.getByText("先试一篇示例").click();
  await panel.locator("#markdown").waitFor();
  const initialSource = await panel.locator("#markdown").inputValue();
  assert.ok(initialSource.includes(demoURL));
  await panel.locator("#markdown").fill(initialSource + "\n历史版本一");
  await panel.locator("#markdown").fill(initialSource + "\n历史版本二");
  await panel.locator("#markdown").press("Meta+z");
  assert.equal(
    await panel.locator("#markdown").inputValue(),
    initialSource + "\n历史版本一",
  );
  await panel.locator("#markdown").press("Meta+s");
  await panel.waitForFunction(
    () => document.querySelector("#save-state").textContent === "已自动保存",
  );
  await panel.reload();
  await panel.locator("#markdown").waitFor();
  assert.equal(
    await panel.locator("#markdown").inputValue(),
    initialSource + "\n历史版本一",
  );
  await panel.locator("#markdown").press("Meta+Shift+z");
  assert.equal(
    await panel.locator("#markdown").inputValue(),
    initialSource + "\n历史版本二",
  );
  await panel.locator("#markdown").press("Meta+z");
  await panel.locator("#markdown").press("Meta+z");
  assert.equal(await panel.locator("#markdown").inputValue(), initialSource);
  await panel.getByRole("button", { name: "插入副标题", exact: true }).click();
  await panel.locator("#markdown").press("Meta+z");
  assert.equal(await panel.locator("#markdown").inputValue(), initialSource);

  await panel.locator("#preview-view").click();
  await panel.locator("#preview strong").waitFor();
  assert.match(initialSource, /\| 环节 \| 主要任务 \| 用时 \|/);
  assert.equal(await panel.locator("#preview table tbody tr").count(), 4);
  assert.equal(await panel.locator("#preview table td").last().textContent(), "45 分钟");
  assert.match(await panel.locator("#stats").textContent(), /1 视频 · 1 表格/);
  await panel.locator("#x-preview").click();
  await panel.locator("#x-result img").evaluate(img => img.decode());
  assert.equal(await panel.locator("#x-result table").count(),0);
  await panel.locator('[data-device="mobile"]').click();
  await panel.screenshot({path:"artifacts/x-preview.png"});
  await panel.keyboard.press("Escape");
  await panel.locator("#stats").click();
  assert.match(await panel.locator("#pub-body").innerText(),/英文/);
  await panel.keyboard.press("Escape");
  await panel.locator("#tools").click();
  await panel.getByText("查找替换",{exact:false}).first().click();
  await panel.locator("#needle").fill("专注内容");
  await panel.locator("#replacement").fill("新标题");
  await panel.locator("#replace-all").click();
  assert.match(await panel.locator("#markdown").inputValue(),/新标题/);
  await panel.locator("#end-find").click();
  await panel.locator("#markdown").press("Meta+z");
  assert.equal(await panel.locator("#markdown").inputValue(),initialSource);
  await panel.locator("#preview-view").click();
  let remoteRequests = 0;
  await context.route("https://images.example.com/**", (route) => {
    remoteRequests++;
    return route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        "base64",
      ),
    });
  });
  const original = await panel.locator("#markdown").inputValue();
  await panel.locator("#file-input").setInputFiles({
    name: "导入测试.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "# 文件导入\n\n正文\n\n![图片](https://images.example.com/a.png)",
    ),
  });
  await panel.getByPlaceholder("文章标题").waitFor();
  await panel.waitForFunction(
    () => document.querySelector("#article-title").value === "文件导入",
  );
  await panel.waitForFunction(() => {
    const img = document.querySelector("#preview img");
    return img?.complete && img.naturalWidth > 0;
  });
  assert.ok(remoteRequests > 0, "预览应自动加载远程图片");
  await panel.waitForFunction(() =>
    document.querySelector("#image-summary").textContent.includes("已就绪 1/1"),
  );
  assert.equal(
    await panel.locator("#load-remote").count(),
    0,
    "网络图片无需手动加载",
  );
  await panel.locator("#file-input").setInputFiles({
    name: "欢迎使用.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(original),
  });
  await panel.waitForFunction(
    () =>
      document.querySelector("#article-title").value ===
      "把写作的时间，还给写作",
  );
  await panel.locator("#save-draft").click();
  await panel.waitForFunction(
    () => document.querySelector("#markdown").value === "",
  );
  assert.equal(await panel.locator("#article-title").inputValue(), "");
  await panel.waitForFunction(
    async () =>
      (await chrome.storage.local.get("current")).current?.source === "",
  );
  await panel.reload();
  await panel.locator('[data-tab="drafts"]').waitFor();
  assert.equal(await panel.locator("#markdown").inputValue(), "");
  await panel.locator('[data-tab="drafts"]').click();
  const draftCount = await panel.locator(".draft-item").count();
  assert.ok(draftCount > 0);
  await panel.locator("#draft-search").fill("不存在的关键词");
  assert.equal(await panel.locator(".draft-item").count(),0);
  await panel.locator("#draft-search").fill("");
  await panel.getByRole("button",{name:"置顶",exact:true}).first().click();
  await panel.getByText("取消置顶",{exact:true}).first().click();
  await panel.getByRole("button",{name:"删除草稿",exact:true}).first().click();
  await panel.locator("#undo-delete").click();
  await panel.waitForFunction(n=>document.querySelectorAll(".draft-item").length===n,draftCount);
  await panel.locator(".draft-item").first().locator("button").first().click();
  assert.match(await panel.locator("#markdown").inputValue(), /专注内容/);
  await panel.locator('[data-tab="drafts"]').click();
  assert.equal(
    await panel.locator(".draft-item").count(),
    draftCount,
    "查看草稿不能新增版本",
  );
  await panel
    .getByRole("button", { name: "删除草稿", exact: true })
    .first()
    .click();
  await panel.waitForFunction(
    (count) => document.querySelectorAll(".draft-item").length === count,
    draftCount - 1,
  );
  await panel.reload();
  await panel.locator('[data-tab="drafts"]').click();
  assert.equal(
    await panel.locator(".draft-item").count(),
    draftCount - 1,
    "删除草稿应持久保存",
  );
  await panel.locator('[data-tab="writing"]').click();
  await panel.setViewportSize({ width: 400, height: 850 });
  await panel.locator("#preview-view").click();
  await mkdir("artifacts", { recursive: true });
  for (const width of [360, 400]) {
    await panel.setViewportSize({ width, height: 850 });
    await panel.emulateMedia({ colorScheme: width === 360 ? "dark" : "light" });
    const buttons = await panel.locator(".format-tools button").evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().top));
    assert.equal(new Set(buttons).size, 1, "格式按钮应在同一行");
    assert.equal(await panel.locator('[data-icon] path[d="undefined"]').count(), 0);
    if (width === 360)
      await panel.screenshot({ path: "artifacts/sidepanel-dark.png" });
  }
  await panel.screenshot({ path: "artifacts/sidepanel.png", fullPage: true });
  assert.equal(
    await panel.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    "窄侧栏不能横向溢出",
  );
  const x = await context.newPage();
  x.on("pageerror", (e) => console.log("fixture error", e.message));
  await x.goto("https://x.com/compose/articles/edit/123456");
  await x.locator('[data-testid="composer"]').waitFor();
  await x.evaluate(() => {
    document.querySelector("main").insertAdjacentHTML("beforeend",
      '<div contenteditable="true" class="public-DraftEditor-content">其他编辑框</div>');
  });
  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const target = tabs.find((t) => t.url?.includes("/edit/123456"));
  await worker.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  }, target.id);
  const result = await worker.evaluate(
    (tabId) =>
      chrome.tabs.sendMessage(tabId, {
        type: "MDX_WRITE",
        payload: {
          title: "集成测试",
          segments: [
            {
              type: "html",
              html: "<h2>小标题</h2><p>正文<strong>粗体</strong></p><ul><li>第一项</li></ul>",
              text: "小标题正文粗体第一项",
            },
          ],
        },
      }),
    target.id,
  );
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.match(await x.locator('[data-testid="composer"]').innerText(), /粗体/);
  assert.equal(await x.locator('main > [contenteditable]').innerText(), "其他编辑框");
  assert.ok(
    await x
      .getByText("粗体", { exact: true })
      .evaluate((el) => Number(getComputedStyle(el).fontWeight) >= 600),
  );
  const again = await worker.evaluate(
    (tabId) =>
      chrome.tabs.sendMessage(tabId, {
        type: "MDX_WRITE",
        payload: { title: "覆盖", segments: [] },
      }),
    target.id,
  );
  assert.match(again.error, /空白草稿/);
  assert.equal(await x.locator("textarea").inputValue(), "集成测试");
  await x.evaluate(() => localStorage.removeItem(location.pathname));
  await x.reload();
  await x.locator('[data-testid="composer"]').waitFor();
  await worker.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  }, target.id);
  const imageResult = await worker.evaluate(
    (tabId) =>
      chrome.tabs.sendMessage(tabId, {
        type: "MDX_WRITE",
        payload: {
          title: "图片测试",
          segments: [
            {
              type: "image",
              dataURL:
                "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0hcAAAAASUVORK5CYII=",
            },
          ],
        },
      }),
    target.id,
  );
  assert.equal(imageResult.error, undefined, JSON.stringify(imageResult));
  assert.equal(await x.locator("[contenteditable] img").count(), 1);
  await x.goto("https://x.com/compose/articles/edit/789012");
  await x.locator('[data-testid="composer"]').waitFor();
  await worker.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  }, target.id);
  const tablePayload = {
    title: "表格测试",
    segments: [
      { type: "html", html: "<p>表格前文</p>", text: "表格前文" },
      {
        type: "table",
        markdown: "| 名称 | 数值 |\n| :--- | ---: |\n| **甲** | 10 |",
      },
      { type: "html", html: "<p>两个表之间</p>", text: "两个表之间" },
      {
        type: "table",
        markdown: "| 第二张 | 内容 |\n| --- | --- |\n| 乙 | 测试 |",
      },
      { type: "html", html: "<p>表格后文</p>", text: "表格后文" },
    ],
  };
  const tableResult = await worker.evaluate(
    ({ tabId, payload }) =>
      chrome.tabs.sendMessage(tabId, { type: "MDX_WRITE", payload }),
    { tabId: target.id, payload: tablePayload },
  );
  assert.equal(tableResult.error, undefined, JSON.stringify(tableResult));
  assert.equal(await x.locator("[data-native-table] table").count(), 2);
  assert.equal(
    await x.locator("[data-native-table] th").nth(1).getAttribute("align"),
    "right",
  );
  assert.equal(await x.locator("[data-native-table] strong").innerText(), "甲");
  const raw = await x.evaluate(() =>
    JSON.parse(localStorage.getItem(location.pathname)),
  );
  assert.equal(
    Object.values(raw.entityMap).filter((e) => e.type === "MARKDOWN").length,
    2,
  );
  const blockOrder = raw.blocks
    .map((b) => (b.type === "atomic" ? "表格" : b.text))
    .filter(Boolean);
  assert.deepEqual(blockOrder, [
    "表格前文",
    "表格",
    "两个表之间",
    "表格",
    "表格后文",
  ]);
  await x.reload();
  await x.locator("[data-native-table] table").first().waitFor();
  assert.equal(await x.locator("[data-native-table] table").count(), 2);
  assert.doesNotMatch(
    await x.locator('[contenteditable="true"]').first().innerText(),
    /MDXTABLE_/,
  );
  await x.screenshot({ path: "artifacts/native-tables.png", fullPage: true });
  await x.goto("https://x.com/compose/articles/edit/345678");
  await x.locator('[data-testid="composer"]').waitFor();
  await worker.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  }, target.id);
  const onlyTable = await worker.evaluate(
    ({ tabId, payload }) =>
      chrome.tabs.sendMessage(tabId, { type: "MDX_WRITE", payload }),
    {
      tabId: target.id,
      payload: {
        title: "仅表格",
        segments: [tablePayload.segments[1], tablePayload.segments[3]],
      },
    },
  );
  assert.equal(onlyTable.error, undefined, JSON.stringify(onlyTable));
  assert.equal(await x.locator("[data-native-table] table").count(), 2);

  await x.goto("https://x.com/compose/articles/edit/987654326");
  await x.locator('[data-testid="composer"]').waitFor();
  await worker.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  }, target.id);
  const codeMarkdown =
    "```javascript\nfunction hello() {\n  const x = 1;\n\n  return x;\n}\n```";
  const mixedResult = await worker.evaluate(
    ({ tabId, payload }) =>
      chrome.tabs.sendMessage(tabId, { type: "MDX_WRITE", payload }),
    {
      tabId: target.id,
      payload: {
        title: "代码混排",
        segments: [
          { type: "html", html: "<p>代码前文</p>", text: "代码前文" },
          { type: "code", markdown: codeMarkdown },
          tablePayload.segments[1],
          { type: "code", markdown: "```python\nprint(1)\n```" },
          { type: "html", html: "<p>代码后文</p>", text: "代码后文" },
        ],
      },
    },
  );
  assert.equal(mixedResult.error, undefined, JSON.stringify(mixedResult));
  assert.equal(await x.locator("pre code").count(), 2);
  assert.equal(
    await x.locator("pre code").first().textContent(),
    "function hello() {\n  const x = 1;\n\n  return x;\n}\n",
  );
  assert.equal(
    await x.locator("pre code").first().getAttribute("class"),
    "language-javascript",
  );
  const mixedRaw = await x.evaluate(() =>
    JSON.parse(localStorage.getItem(location.pathname)),
  );
  const atomicMarkdown = mixedRaw.blocks
    .filter((b) => b.type === "atomic")
    .map((b) => mixedRaw.entityMap[b.entityRanges[0].key].data.markdown);
  assert.deepEqual(atomicMarkdown, [
    codeMarkdown,
    tablePayload.segments[1].markdown,
    "```python\nprint(1)\n```",
  ]);
  const mixedText = mixedRaw.blocks
    .filter((b) => b.type !== "atomic")
    .map((b) => b.text)
    .filter(Boolean);
  assert.deepEqual(mixedText, ["代码前文", "代码后文"]);
  await x.reload();
  await x.locator("pre code").first().waitFor();
  assert.equal(await x.locator("pre code").count(), 2);
  assert.equal(await x.locator("table").count(), 1);

  await x.goto("https://x.com/compose/articles/edit/987654327");
  await x.locator('[data-testid="composer"]').waitFor();
  // 8 × 8 无损动画 WebP，红、蓝两帧分别显示 120 和 240 毫秒。
  const animation =
    "UklGRoQAAABXRUJQVlA4WAoAAAACAAAABwAABwAAQU5JTQYAAAAAAAAAAABBTk1GKAAAAAAAAAAAAAcAAAcAAHgAAAJWUDhMDwAAAC8HwAEABxD9j/4HIqL/AQBBTk1GKAAAAAAAAAAAAAcAAAcAAPAAAABWUDhMDwAAAC8HwAEABxDR//4HIqL/AQA=";
  await context.route("https://images.example.com/motion.webp", (route) =>
    route.fulfill({
      contentType: "image/webp",
      body: Buffer.from(animation, "base64"),
    }),
  );
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16"><rect width="12" height="16" fill="red"/></svg>';
  await context.route(
    "https://images.example.com/progress.svg?rev=1",
    (route) =>
      route.fulfill({ contentType: "application/octet-stream", body: svg }),
  );
  await panel.locator("#source-view").click();
  await panel
    .locator("#markdown")
    .fill(
      `# 进度测试\n\n![本地图](local.svg)\n\n![网络图](https://images.example.com/progress.svg?rev=1)\n\n![动画](motion.webp)\n\n![网络动画](https://images.example.com/motion.webp)\n\n![内嵌动画](data:image/webp;base64,${animation})\n\n| 类型 | 数量 |\n| --- | --- |\n| 视频 | 3 |`,
    );
  await panel.locator("#folder-input").evaluate(
    (input, { svg, animation }) => {
      const bytes = Uint8Array.from(atob(animation), (c) => c.charCodeAt(0));
      const selection = new DataTransfer();
      selection.items.add(
        new File([bytes], "motion.webp", { type: "image/webp" }),
      );
      selection.items.add(
        new File([svg], "local.svg", { type: "image/svg+xml" }),
      );
      input.files = selection.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    },
    { svg, animation },
  );
  await panel.waitForFunction(() =>
    document.querySelector("#image-summary").textContent.includes("已就绪 5/5"),
  );
  const assetsTab = panel.locator('[data-tab="assets"]');
  await assetsTab.click();
  await panel.locator('[data-tab="drafts"]').hover();
  assert.equal(await panel.locator('[data-tab="drafts"]').evaluate(node =>
    getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)");
  await panel.screenshot({ path: "artifacts/assets.png" });
  assert.equal(await panel.locator("#auto-cover").isChecked(), true);
  await panel.locator("#cover-open").click();
  await panel.locator("#cover-select").selectOption("0");
  await panel.locator("#cover-canvas").waitFor();
  const picker = panel.locator("#cover-upload");
  assert.match(await picker.getAttribute("accept"), /image\/svg\+xml/);
  await picker.setInputFiles({name:"bad.svg",mimeType:"image/svg+xml",buffer:Buffer.from("invalid")});
  await panel.getByText("无法解码封面，请选择其他图片。").waitFor({timeout:3000});
  await picker.setInputFiles({name:"cover.SVG",mimeType:"application/octet-stream",
    buffer:Buffer.from(svg.replace('width="24" height="16"', 'viewBox="0 0 24 16"'))});
  await panel.getByText(/保存时优先转为 WebP/).waitFor({timeout:3000});
  await panel.locator("#cover-ratio").selectOption("2");
  assert.deepEqual(await panel.locator("#cover-canvas").evaluate(canvas => {
    const ctx = canvas.getContext("2d");
    return [100,1500].map(x=>[...ctx.getImageData(x,400,1,1).data]);
  }), [[255,0,0,255],[0,0,0,0]]);
  await panel.emulateMedia({colorScheme:"dark"});
  await panel.setViewportSize({width:340,height:720});
  await panel.screenshot({path:"artifacts/cover-dark.png"});
  assert.ok(await panel.locator("#cover-dialog").evaluate(el => el.scrollWidth <= el.clientWidth));
  await panel.emulateMedia({colorScheme:"light"});
  await panel.setViewportSize({width:400,height:850});
  await panel.screenshot({path:"artifacts/cover-crop.png"});
  await panel.locator("#cover-apply").click();
  assert.equal(await panel.locator("#cover-thumb").evaluate(async img => {
    await img.decode();
    return img.naturalWidth / img.naturalHeight;
  }),2);
  assert.match(await panel.locator("#cover-save").getAttribute("href"), /^data:image\/webp/);
  assert.equal(await panel.locator("#asset-count").textContent(), "5");
  await panel.locator(".image-row").first().click();
  await panel.locator("#asset-full img").evaluate(img => img.decode());
  await panel.keyboard.press("Escape");
  await panel.locator(".image-row").nth(2).click();
  await panel.locator("#asset-full video[controls]").waitFor();
  await panel.getByRole("button", { name: "关闭预览" }).click();
  await panel.waitForFunction(() => !document.querySelector("#asset-full video"));
  await panel.locator('[data-tab="writing"]').click();
  await panel.evaluate(() => {
    const line = document.querySelector("#image-progress");
    window.mediaProgress = [];
    new MutationObserver(() => window.mediaProgress.push(line.textContent))
      .observe(line, { childList: true });
  });
  await x.evaluate(() => {
    const cover = document.createElement("section");
    cover.dataset.testid = "articleCover";
    cover.innerHTML = '<button>Add cover image</button><input type="file" accept="image/*" hidden>';
    document.querySelector("textarea").before(cover);
    cover.querySelector("input").onchange = event => {
      const file = event.target.files[0];
      const modal = document.createElement("div");
      modal.setAttribute("role", "dialog");
      modal.innerHTML = 'Crop image<canvas></canvas><button>Apply</button>';
      document.body.append(modal);
      modal.querySelector("button").onclick = () => {
        modal.remove();
        const img = new Image();
        img.src = URL.createObjectURL(file);
        cover.append(img);
      };
    };
    window.celebrated = false;
    new MutationObserver(() => {
      if (document.querySelector(".mdx-confetti")) window.celebrated = true;
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  await worker.evaluate(
    (tabId) => chrome.tabs.update(tabId, { active: true }),
    target.id,
  );
  await panel.evaluate(() => document.querySelector("#write").click());
  await panel.waitForFunction(() =>
    document
      .querySelector("#status-message")
      .textContent.includes("已写入 X 草稿"),
  );
  assert.equal(
    await panel.locator("#image-progress").textContent(),
    "图片 2/2 · 视频 3/3 · 表格转图片 1/1",
  );
  assert.ok(await panel.evaluate(() =>
    window.mediaProgress.includes("图片 2/2 · 视频 1/3 · 表格转图片 0/1")),
    "图片完成后应独立更新视频进度");
  assert.match(await panel.locator("#stats").textContent(), /2 图片 · 3 视频 · 1 表格/);
  await panel.locator("#report").click();
  assert.match(await panel.locator("#pub-body").innerText(), /视频 3\/3/);
  assert.match(await panel.locator("#pub-body").innerText(), /封面 1\/1/);
  assert.equal(await x.locator('[data-testid="articleCover"] img').evaluate(img => img.naturalWidth / img.naturalHeight), 2);
  await panel.screenshot({path:"artifacts/report.png"});
  await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),target.id);
  await panel.getByText("复核当前 X 草稿",{exact:true}).click();
  await panel.getByText(/媒体数量一致/).waitFor({timeout:5000});
  await panel.keyboard.press("Escape");
  const videos = x.locator('[data-testid="composer"] video[data-file-type="video/mp4"]');
  assert.equal(await videos.count(), 3);
  for (const video of await videos.all()) {
    const duration = await video.evaluate(async element => {
      await element.play();
      element.pause();
      return element.duration;
    });
    assert.ok(Math.abs(duration - 0.36) < 0.01, String(duration));
  }
  const importedImages = x.locator('[data-testid="composer"] img[data-file-type="image/webp"]');
  assert.equal(await importedImages.count(), 2);
  for (const imported of await importedImages.all()) {
    await imported.evaluate(async (img) => {
      await img.decode();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      if (img.naturalWidth !== 24 || img.naturalHeight !== 16 ||
          ctx.getImageData(0, 0, 1, 1).data[3] !== 255 ||
          ctx.getImageData(23, 0, 1, 1).data[3] !== 0)
        throw new Error("WebP 应保留 SVG 的尺寸和透明背景");
    });
  }

  assert.equal(await x.evaluate(() => window.celebrated), true);
  assert.equal(await panel.locator(".confetti").count(), 0);
  assert.equal(
    await x.evaluate(() => {
      const rect = document
        .querySelector('[data-testid="composer"]')
        .getBoundingClientRect();
      const piece = document.querySelector(".mdx-confetti span");
      return (
        Math.abs(parseFloat(piece.style.left) - (rect.left + rect.width / 2)) <
        1
      );
    }),
    true,
    "彩带从 X 正文顶部中央播放",
  );
  await x.waitForFunction(() => !document.querySelector(".mdx-confetti"));
  const priorBody = await x.locator('[data-testid="composer"]').innerText();
  const coverInput = x.locator('[data-testid="articleCover"] input');
  assert.equal(await coverInput.evaluate(el => el.files[0].name), "cover.webp");
  for (const [replace, accept, expected] of [[false, "image/*", "image/webp"], [true, ".jpg,.png", "image/png"], [true, "image/jpeg", "image/jpeg"]]) {
    await coverInput.evaluate((el, accept) => el.accept = accept, accept);
    await worker.evaluate(id => chrome.tabs.update(id, {active:true}), target.id);
    panel.once("dialog", dialog => replace ? dialog.accept() : dialog.dismiss());
    await panel.evaluate(() => document.querySelector("#cover-send").click());
    await panel.waitForFunction(() => !document.querySelector("#cover-send").disabled,null,{timeout:6000});
    assert.equal(await x.locator('[data-testid="articleCover"] img').count(), expected === "image/jpeg" ? 3 : replace ? 2 : 1);
    assert.equal(await coverInput.evaluate(el => el.files[0].type), expected);
    assert.equal(await x.locator('[data-testid="composer"]').innerText(), priorBody);
  }
  await x.evaluate(() => {
    window.celebrated = false;
  });
  const originalBody = await x.locator('[data-testid="composer"]').innerHTML();
  panel.once("dialog", dialog => dialog.dismiss());
  await panel.evaluate(() => document.querySelector("#write").click());
  await panel.waitForFunction(() =>
    document.querySelector("#status-message").textContent.includes("已取消导入"),
  );
  assert.equal(await x.locator('[data-testid="composer"]').innerHTML(), originalBody);
  assert.equal(await x.evaluate(() => window.celebrated), false);

  await x.goto("https://x.com/compose/articles/edit/987654328");
  await x.locator('[data-testid="composer"]').waitFor();
  await worker.evaluate(
    async (tabId) =>
      chrome.scripting.executeScript({
        target: { tabId },
        files: ["content.js"],
      }),
    target.id,
  );
  // Reproduce the failure boundary: X accepts ordinary text but a later
  // marker paste cannot be relied on. Native blocks must bypass this path.
  await x.evaluate(() => {
    window.markerPastes = 0;
    document.addEventListener(
      "paste",
      (event) => {
        if (event.clipboardData?.getData("text/plain").includes("MDXTABLE_")) {
          window.markerPastes++;
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      true,
    );
  });
  const longSource = await readFile("tests/fixtures/long-article.md", "utf8");
  const longArticle = parseArticle(longSource, {
    document: new JSDOM("").window.document,
    filename: "技术选型.md",
  });
  const imageData =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  const longResult = await worker.evaluate(
    ({ tabId, payload }) =>
      chrome.tabs.sendMessage(tabId, { type: "MDX_WRITE", payload }),
    {
      tabId: target.id,
      payload: {
        title: longArticle.title,
        segments: longArticle.segments.map((s) =>
          s.type === "image" ? { ...s, dataURL: imageData } : s,
        ),
      },
    },
  );
  assert.equal(longResult.error, undefined, JSON.stringify(longResult));
  assert.equal(await x.evaluate(() => window.markerPastes), 0);
  const longRaw = await x.evaluate(() =>
    JSON.parse(localStorage.getItem(location.pathname)),
  );
  const norm = (text) => text.replace(/\s/g, "");
  assert.equal(
    norm(
      longRaw.blocks
        .filter((b) => b.type !== "atomic")
        .map((b) => b.text)
        .join(""),
    ),
    norm(
      longArticle.segments
        .filter((s) => s.type === "html")
        .map((s) => s.text)
        .join(""),
    ),
  );
  assert.equal(
    longRaw.blocks.filter((b) => b.type === "header-one").length,
    (longSource.match(/^## /gm) || []).length,
  );
  assert.equal(
    longRaw.blocks.filter((b) => b.type === "header-two").length,
    (longSource.match(/^### /gm) || []).length,
  );
  await x.reload();
  await x.getByText(/能够支撑选型的证据/).waitFor();

  await x.goto("https://x.com/compose/articles");
  await x.locator('[data-testid="composer"]').waitFor();
  await x.evaluate(() => {
    const create = document.createElement("button");
    create.textContent = "撰写文章";
    create.onclick = () => {
      history.pushState({}, "", "/compose/articles/edit/2132123771511414784");
      create.remove();
    };
    document.querySelector("main").prepend(create);
  });
  await worker.evaluate(id => chrome.tabs.update(id, {active:true}), target.id);
  await panel.evaluate(() => document.querySelector("#check-editor").click());
  await x.waitForURL("**/edit/2132123771511414784");
  await panel.waitForFunction(() =>
    document.querySelector("#connection-text").textContent.includes("空白草稿就绪"),
  );
  assert.equal(await panel.locator("#status-message").isVisible(), false);
  const tableOption = panel.locator("#table-as-image");
  assert.equal(await tableOption.isChecked(), true);
  await panel.locator("#source-view").click();
  await panel.locator("#markdown").fill(initialSource);
  await panel.evaluate(() => document.querySelector("#write").click());
  const tablePNG = x.locator('[data-file-type="image/png"]');
  await tablePNG.waitFor({timeout: 6000});
  assert.equal(await tablePNG.evaluate(async img => {
    await img.decode();
    return img.naturalWidth;
  }), 1200);
  await panel.waitForFunction(() => document.querySelector("#status-message").textContent.includes("已写入 X 草稿"));
  assert.equal(await panel.locator("#image-progress").textContent(), "视频 1/1 · 表格转图片 1/1");
  await x.waitForFunction(() => document.querySelector('[data-testid="composer"] video[data-file-type="video/mp4"]')?.duration === 5, null, {timeout:6000});
  // 只去掉视频引用，在相同表格模式下对照正文和媒体数量。
  const withVideo = await x.locator('[data-testid="composer"]').innerText();
  await x.goto("https://x.com/compose/articles");
  await x.locator('[data-testid="composer"]').waitFor();
  await x.evaluate(() => history.pushState({}, "", "/compose/articles/edit/2132123771511414785"));
  await worker.evaluate(id => chrome.tabs.update(id, {active:true}), target.id);
  await panel.locator("#markdown").fill(initialSource.replace("![五秒倒计时](" + demoURL + ")", ""));
  await panel.evaluate(() => document.querySelector("#write").click());
  await panel.waitForFunction(() => !document.querySelector("#write").disabled,null,{timeout:8000});
  assert.match(await panel.locator("#status-message").textContent(), /已写入 X 草稿/);
  assert.equal(await panel.locator("#image-progress").textContent(), "表格转图片 1/1");
  assert.equal(await x.locator('[data-testid="composer"] video').count(),0);
  assert.equal((await x.locator('[data-testid="composer"]').innerText()).replace(/\s/g,""),withVideo.replace(/\s/g,""));
  await tableOption.uncheck();
  await panel.waitForFunction(async () => (await chrome.storage.local.get("tableAsImage")).tableAsImage === false);
  await panel.reload();
  await panel.locator("#markdown").waitFor();
  assert.equal(await tableOption.isChecked(), false);
  // 原生表格覆盖用例单独测试文字和表格，模拟器的媒体节点独立于 DraftJS 状态。
  await panel.locator("#markdown").fill(initialSource.replace(/## 视频导入测试[\s\S]*?(?=> 好的工具)/, ""));
  await x.goto("https://x.com/compose/articles/edit/987654329");
  await x.locator('[data-testid="composer"]').waitFor();
  await worker.evaluate(id => chrome.tabs.update(id, {active:true}), target.id);
  await panel.locator("#preflight").click();
  await panel.locator("#pub-body").getByText("已连接 · 空白草稿就绪",{exact:true}).waitFor({timeout:6000});
  assert.match(await panel.locator("#pub-body").innerText(), /表格 1/);
  assert.equal(await x.locator("textarea").inputValue(), "");
  await panel.screenshot({path:"artifacts/preflight.png"});
  await panel.keyboard.press("Escape");
  await worker.evaluate(id => chrome.tabs.update(id, {active:true}), target.id);
  await panel.evaluate(() => document.querySelector("#write").click());
  await x.locator("[data-native-table] table").waitFor({timeout: 6000});
  await panel.waitForFunction(() => document.querySelector("#status-message").textContent.includes("已写入 X 草稿"));
  assert.equal(await panel.locator("#image-progress").textContent(), "表格 1/1");
  const inspected = await worker.evaluate(
    id => chrome.tabs.sendMessage(id, { type: "MDX_INSPECT" }), target.id,
  );
  await x.locator("textarea").fill("确认后修改的标题");
  const stale = await worker.evaluate(({ id, inspected }) =>
    chrome.tabs.sendMessage(id, {
      type: "MDX_WRITE",
      payload: {
        draftURL: inspected.draftURL,
        overwriteRevision: inspected.revision,
        title: "过期的导入",
        segments: [{ type: "html", html: "<p>旧内容</p>", text: "旧内容" }],
      },
    }), { id: target.id, inspected });
  assert.match(stale.error, /草稿已变化/);
  assert.equal(await x.locator("textarea").inputValue(), "确认后修改的标题");
  assert.equal(await x.locator("[data-native-table]").count(), 1);
  await panel.locator("#markdown").fill("# 替换标题\n\n这是新的正文");
  await panel.locator("#article-title").fill("替换标题");
  panel.once("dialog", dialog => dialog.accept());
  await panel.evaluate(() => document.querySelector("#write").click());
  await x.getByText("这是新的正文", { exact: true }).waitFor({timeout: 5000});
  assert.equal(await x.locator("textarea").inputValue(), "替换标题");
  assert.equal(await x.locator("[data-native-table]").count(), 0);
  assert.equal(await x.locator('[data-testid="composer"]').innerText().then(text => text.trim()), "这是新的正文");
  await panel.waitForFunction(() => !document.querySelector("#write").disabled);
  const savedState = await panel.evaluate(() => chrome.storage.local.get(["overwriteBackups","writeRecords"]));
  assert.match(savedState.overwriteBackups[0].text,/专注内容/);
  assert.match(savedState.overwriteBackups[0].markdown[0],/环节/);
  assert.equal(savedState.writeRecords[0].version,await panel.evaluate(() => chrome.runtime.getManifest().version));
  assert.match(savedState.writeRecords[0].url,/987654329/);
  await panel.locator("#backups").click();
  panel.once("dialog", d => d.accept());
  await panel.getByText("恢复到本地",{exact:true}).first().click();
  await panel.waitForFunction(() => document.querySelector("#markdown").value.includes("专注内容"));
  assert.equal(await x.locator("textarea").inputValue(), "替换标题");
  await x.reload();
  await x.getByText("这是新的正文", { exact: true }).waitFor();
  await x.goto("https://x.com/compose/articles/edit/987654330");
  await x.locator('[data-testid="composer"]').waitFor();
  // 模拟只能通过粘贴接收内容、没有原生 Markdown 接口的编辑器。
  await x.evaluate(() => {
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    editor.dataset.testid = "composer";
    editor.addEventListener("paste", event => {
      event.preventDefault();
      editor.append(event.clipboardData.getData("text/plain"));
    });
    document.body.replaceChildren(document.createElement("textarea"), editor);
    document.querySelector("textarea").maxLength = 100;
  });
  // 复现非原生编辑器在表格 PNG 两侧插入控件和占位字符的情况。
  await x.evaluate(() => {
    const body = document.querySelector('[data-testid="composer"]');
    body.addEventListener("paste", event => {
      if (!event.clipboardData.files.length) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const button = document.createElement("button");
      button.textContent = "删除图片";
      body.append("\u200b", document.createElement(event.clipboardData.files[0].type === "video/mp4" ? "video" : "img"), button, "\ufffc");
    }, true);
  });
  await tableOption.check();
  await panel.locator("#markdown").fill(initialSource);
  await panel.locator("#article-title").fill("把写作的时间，还给写作");
  await worker.evaluate(id => chrome.tabs.update(id, {active:true}), target.id);
  await panel.evaluate(() => document.querySelector("#write").click());
  await panel.waitForFunction(() => !document.querySelector("#write").disabled,null,{timeout:6000});
  assert.match(await panel.locator("#status-message").textContent(),/已写入 X 草稿/);
  assert.equal(await x.locator('[data-testid="composer"] img').count(),1);
  assert.match(await x.locator('[data-testid="composer"]').textContent(),/专注内容.*删除图片.*好的工具，让表达更轻松。/s);
  await x.evaluate(() => {
    document.querySelector("textarea").value = "";
    document.querySelector('[data-testid="composer"]').replaceChildren();
  });
  await tableOption.uncheck();
  await panel.locator("#source-view").click();
  await panel.locator("#markdown").fill("# 兼容测试\n\n前文\n\n| 名称 |\n| --- |\n| 甲 |\n\n后文");
  const checkQuietly = async () => {
    await panel.evaluate(() => document.querySelector("#check-editor").click());
    await panel.waitForFunction(() => !document.querySelector("#check-editor").disabled);
    assert.equal(await panel.locator("#status-message").isVisible(),false);
    await panel.evaluate(() => document.querySelector("#preflight").click());
    await panel.locator("#pub-body").getByText(/已连接 · /).waitFor({timeout:3000});
    assert.doesNotMatch(await panel.locator("#pub-body").innerText(),/原生接口检测|React|editorState/);
    await panel.keyboard.press("Escape");
  };
  await checkQuietly();
  let fallbackPrompt;
  panel.once("dialog", dialog => {
    fallbackPrompt = dialog.message();
    return dialog.dismiss();
  });
  await panel.evaluate(() => document.querySelector("#write").click());
  await panel.waitForFunction(() => document.querySelector("#status-message").textContent.includes("已取消"));
  assert.doesNotMatch(fallbackPrompt, /原生接口检测|React|editorState|5 次/);
  assert.match(fallbackPrompt, /原生表格/);
  assert.doesNotMatch(fallbackPrompt, /代码块/);
  assert.equal(await x.locator("textarea").inputValue(), "");
  assert.equal(await x.locator('[data-testid="composer"]').innerText(), "");
  panel.once("dialog", dialog => dialog.accept());
  await panel.evaluate(() => document.querySelector("#write").click());
  await panel.waitForFunction(() => document.querySelector("#status-message").textContent.includes("已写入 X 草稿"));
  assert.match(await x.locator('[data-testid="composer"]').innerText(), /前文.*甲.*后文/s);
  await checkQuietly();
  assert.match(await panel.locator("#connection-text").innerText(),/草稿已有内容/);
  // 停止在已确认的段落边界，检查恢复后无重复，并拒绝用户已修改的目标。
  for (const change of [false,true]) {
    await x.evaluate(() => {
      document.querySelector("textarea").value = "";
      const editor = document.querySelector('[data-testid="composer"]');
      editor.replaceChildren();
      editor.addEventListener("paste", event => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const text = event.clipboardData.getData("text/plain");
        window.pasting = true;
        setTimeout(() => { editor.append(text); window.pasting = false; }, 650);
      }, {capture:true,once:true});
    });
    const first = "开头" + "甲".repeat(1797);
    await panel.locator("#markdown").fill(first+"\n\n第二段文字\n\n"+"乙".repeat(1800));
    await worker.evaluate(id => chrome.tabs.update(id, {active:true}), target.id);
    await panel.evaluate(() => document.querySelector("#write").click());
    await x.waitForFunction(() => window.pasting,null,{timeout:5000});
    await panel.evaluate(() => document.querySelector("#stop").click());
    await panel.waitForFunction(() => !document.querySelector("#resume").hidden && !document.querySelector("#write").disabled,null,{timeout:6000});
    if (change) await x.locator("textarea").fill("后续修改");
    await panel.evaluate(() => document.querySelector("#resume").click());
    await panel.waitForFunction(() => !document.querySelector("#write").disabled,null,{timeout:6000});
    const status = await panel.locator("#status-message").innerText();
    if (change) {
      assert.match(status,/变化/);
      assert.equal(await x.locator("textarea").inputValue(),"后续修改");
    } else {
      assert.match(status,/已写入 X 草稿/);
      const actual = await x.locator('[data-testid="composer"]').innerText();
      assert.equal(actual.split("开头").length,2);
      assert.ok(actual.endsWith("乙".repeat(1800)));
    }
  }
  await panel.locator("#records").click();
  assert.match(await panel.locator("#pub-body").innerText(), /已按要求停止/);
  await panel.keyboard.press("Escape");
  const draftTotal = await panel.locator("#draft-count").textContent();
  const beforeClear = await panel.locator("#markdown").inputValue();
  panel.once("dialog", dialog => dialog.dismiss());
  await panel.locator("#clear-content").click();
  assert.equal(await panel.locator("#markdown").inputValue(), beforeClear);
  panel.once("dialog", dialog => dialog.accept());
  await panel.locator("#clear-content").click();
  await panel.locator("#welcome").waitFor();
  await panel.reload();
  await panel.locator("#welcome").waitFor();
  assert.equal(await panel.locator("#markdown").inputValue(), "");
  assert.equal(await panel.locator("#article-title").inputValue(), "");
  assert.equal(await panel.locator("#draft-count").textContent(), draftTotal);
  let failedRequests = 0;
  await context.route("https://images.example.com/retry.svg", route => {
    failedRequests++;
    return route.fulfill(failedRequests === 1 ? {status:503} : {contentType:"image/svg+xml",body:svg});
  });
  await panel.locator("#file-input").setInputFiles({
    name:"retry.md",mimeType:"text/markdown",
    buffer:Buffer.from("# 重试\n\n![待重试](https://images.example.com/retry.svg)")
  });
  await panel.locator('[data-tab="assets"]').click();
  await panel.locator(".image-row").filter({hasText:"重试"}).getByText("重试",{exact:true}).click({timeout:5000});
  await panel.waitForFunction(() => document.querySelector("#image-summary").textContent.includes("1/1"));
  assert.ok(failedRequests >= 2);
  await panel.locator('[data-tab="writing"]').click();
  await panel.locator("#source-view").click();
  await panel.locator("#markdown").fill("# 视频素材\n\n![动画](data:image/webp;base64,"+animation+")");
  const mp4=await panel.locator("#preview video").evaluate(v=>v.src.split(",")[1]);
  await context.route("https://images.example.com/import.mp4",route=>route.fulfill({body:Buffer.from(mp4,"base64"),contentType:"video/mp4"}));
  await panel.locator("#markdown").fill('# 视频素材\n\n<video src="https://images.example.com/import.mp4"></video>\n\n![本地](./movie.mp4)');
  await panel.locator("#folder-input").evaluate((input,data)=>{
    const files=new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],"movie.mp4",{type:"video/mp4"}));
    input.files=files.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));
  },mp4);
  await panel.waitForFunction(()=>document.querySelectorAll("#preview video").length===2,null,{timeout:6000});
  await panel.locator('[data-tab="assets"]').click();
  await panel.locator('[data-kind="video"]').click();
  assert.equal(await panel.locator(".image-row").count(),2);
  await panel.getByText("定位",{exact:true}).last().click();
  assert.equal(await panel.locator("#markdown").evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),"./movie.mp4");
  await x.goto("https://x.com/compose/articles/edit/987654331");
  await x.locator('[data-testid="composer"]').waitFor();
  await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),target.id);
  await panel.evaluate(()=>document.querySelector("#write").click());
  await panel.waitForFunction(()=>!document.querySelector("#write").disabled,null,{timeout:8000});
  assert.match(await panel.locator("#status-message").innerText(),/已写入 X 草稿/);
  assert.equal(await x.locator('video[data-file-type="video/mp4"]').count(),2);
  assert.equal(await panel.locator("#image-progress").innerText(),"视频 2/2");
  await panel.bringToFront();
  await panel.locator("#markdown").fill("# 大视频\n\n![长视频](large.mp4)");
  await panel.locator("#folder-input").evaluate((input,data)=>{
    const free=new Uint8Array(16*1024*1024);
    new DataView(free.buffer).setUint32(0,free.length);
    free.set([102,114,101,101],4);
    const dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0)),free],"large.mp4",{type:"video/mp4"}));
    input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));
  },mp4);
  await panel.waitForFunction(()=>document.querySelector("#preview video")||document.querySelector("#media-list label"),null,{timeout:12000});
  assert.equal(await panel.locator("#preview video").count(),1,await panel.locator("#status-message").textContent());
  assert.ok(await panel.locator("#preview video").evaluate(v=>v.src.length<15*1024*1024*4/3));
  await context.route("https://images.example.com/broken.mp4",route=>route.fulfill({body:"invalid",contentType:"video/mp4"}));
  await panel.locator("#markdown").fill('<video src="https://images.example.com/broken.mp4"></video>');
  await panel.waitForFunction(()=>document.querySelector("#preview a")?.href.endsWith("broken.mp4"),null,{timeout:5000});
  await panel.locator("#markdown").fill("# 粘贴图片\n\n正文");
  await panel.locator("#markdown").evaluate(el=>{
    const dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII="),c=>c.charCodeAt(0))],"paste.png",{type:"image/png"}));
    el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt,bubbles:true,cancelable:true}));
  });
  await panel.waitForFunction(()=>document.querySelector("#markdown").value.includes("mdx-assets"),null,{timeout:5000});
  await panel.waitForFunction(()=>document.querySelector("#save-state").textContent==="已自动保存");
  assert.ok(await panel.evaluate(async()=> (await chrome.storage.local.get("current")).current.source.includes("mdx-assets")));
  await panel.reload();
  await panel.waitForFunction(()=>document.querySelector("#image-summary").textContent.includes("1/1"),null,{polling:100,timeout:6000}).catch(async error=>{
    console.log(await panel.evaluate(()=>["status-message","image-summary","markdown"].map(id=>{const el=document.getElementById(id);return (el.value||el.textContent).slice(0,180)})),errors);
    throw error;
  });
  await panel.locator("#tools").click();
  await panel.screenshot({path:"artifacts/tools.png"});
  await panel.keyboard.press("Escape");
  const path = (await panel.locator("#markdown").inputValue()).match(/\.\/mdx-assets\/[^)]+/)[0];
  await panel.locator("#markdown").fill("---\ncover: " + path + "\n---\n# 封面测试\n\n只有正文");
  await panel.locator("#article-title").fill("封面测试");
  await panel.evaluate(() => document.querySelector("#auto-cover").click());
  await panel.waitForFunction(async () => (await chrome.storage.local.get("autoCover")).autoCover === false);
  await panel.waitForFunction(() => document.querySelector("#save-state").textContent === "已自动保存");
  await panel.reload();
  await panel.waitForFunction(() => !!document.querySelector("#cover-thumb").getAttribute("src"),null,{timeout:5000});
  assert.equal(await panel.locator("#auto-cover").isChecked(),false);
  await panel.locator("#markdown").fill("---\ncover: https://images.example.com/progress.svg?rev=1\n---\n# 封面测试\n\n只有正文");
  await panel.waitForFunction(()=>document.querySelector("#cover-thumb").src.startsWith("data:image/webp"),null,{timeout:5000});
  const [savedCover] = await Promise.all([
    panel.waitForEvent("download",{timeout:5000}),
    panel.evaluate(()=>document.querySelector("#cover-save").click()),
  ]);
  assert.equal(savedCover.suggestedFilename(),"cover.webp");
  assert.equal((await readFile(await savedCover.path())).subarray(8,12).toString("ascii"),"WEBP");
  await x.goto("https://x.com/compose/articles/edit/987654339");
  await x.locator('[data-testid="composer"]').waitFor();
  await x.evaluate(() => {
    const zone = document.createElement("section");
    zone.innerHTML = '<button>添加封面</button><input type="file" accept="image/*">';
    document.querySelector("textarea").before(zone);
    zone.querySelector("input").onchange = event => {
      const img = new Image();
      img.src = URL.createObjectURL(event.target.files[0]);
      zone.append(img);
    };
  });
  await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),target.id);
  await panel.evaluate(() => document.querySelector("#write").click());
  await panel.waitForFunction(() => !document.querySelector("#write").disabled,null,{timeout:8000});
  assert.match(await panel.locator("#status-message").textContent(), /自动上传已关闭/);
  assert.equal(await x.locator("section img").count(),0);
  await panel.evaluate(() => document.querySelector("#cover-send").click());
  await panel.waitForFunction(() => !document.querySelector("#cover-send").disabled,null,{timeout:6000});
  assert.equal(await x.locator("section img").evaluate(img => img.naturalWidth / img.naturalHeight), 2.5);
  assert.equal(await x.locator("section input[type=file]").evaluate(input => input.files[0].type),"image/webp");
  assert.equal(await x.locator('[data-testid="composer"]').innerText().then(s=>s.trim()),"只有正文");
  await panel.evaluate(() => document.querySelector("#auto-cover").click());
  await x.goto("https://x.com/compose/articles/edit/987654340");
  await x.locator('[data-testid="composer"]').waitFor();
  await x.evaluate(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.id = "unrelated";
    input.accept = "image/*";
    document.querySelector("textarea").before(input);
  });
  await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),target.id);
  await panel.evaluate(() => document.querySelector("#write").click());
  await panel.waitForFunction(() => !document.querySelector("#write").disabled,null,{timeout:8000});
  assert.match(await panel.locator("#status-message").textContent(), /已写入 X 草稿.*封面未确认/);
  assert.equal(await x.locator("#unrelated").evaluate(input => input.files.length),0);
  assert.equal(await x.locator('[data-testid="composer"]').innerText().then(s=>s.trim()),"只有正文");
  assert.deepEqual(errors, []);
  console.log(
    "浏览器检查通过：文件导入、侧栏预览、草稿恢复、400px 布局、网络图片自动加载、真实 DraftJS 富文本和图片传递、多表格顺序/对齐/格式、代码块语言/缩进/空行/混排/保存重载、覆盖保护、封面、检查、报告、备份、停止及续写、单项重试",
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
