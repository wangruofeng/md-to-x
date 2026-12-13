import test from "node:test";
import assert from "node:assert/strict";
import { parseArticle } from "../src/article.js";
import { JSDOM } from "jsdom";
import { checkNative, inspectEditor, writeArticle } from "../src/x-adapter.js";

const url = "https://x.com/compose/articles/edit/123456";
function page(body = "") {
  return new JSDOM(
    `<textarea maxlength="100" placeholder="添加标题"></textarea><div contenteditable="true" data-testid="composer" role="textbox">${body}</div>`,
    { url },
  ).window.document;
}

test("只识别 X Articles 的专用编辑器，不把普通推文当成长文", () => {
  assert.equal(inspectEditor(page(), url).ready, true);
  assert.equal(
    inspectEditor(page(), "https://x.com/compose/post").ready,
    false,
  );
  assert.equal(
    inspectEditor(page(), "https://fake-x.com/compose/articles/edit/123456")
      .ready,
    false,
  );
});

test("正文、标题、媒体任意一项有内容都视为非空草稿", () => {
  assert.equal(inspectEditor(page("已有正文"), url).occupied, true);
  assert.equal(inspectEditor(page('<img src="x.png">'), url).occupied, true);
  const doc = page();
  doc.querySelector("textarea").value = "已有标题";
  assert.equal(inspectEditor(doc, url).occupied, true);
});

test("拒绝修改非空草稿，并且保留原始标题和正文", async () => {
  const doc = page("重要内容");
  doc.querySelector("textarea").value = "旧标题";
  await assert.rejects(
    writeArticle(
      {
        title: "新标题",
        segments: [{ type: "html", html: "<p>新正文</p>", text: "新正文" }],
      },
      { document: doc, url },
    ),
    /空白草稿/,
  );
  assert.equal(doc.querySelector("textarea").value, "旧标题");
  assert.equal(doc.querySelector("[contenteditable]").textContent, "重要内容");
});

test("导入前阻止超长标题及未准备好的图片", async () => {
  await assert.rejects(
    writeArticle(
      { title: "长".repeat(101), segments: [] },
      { document: page(), url },
    ),
    /100/,
  );
  const doc = page();
  await assert.rejects(
    writeArticle(
      { title: "标题", segments: [{ type: "image", src: "missing.png" }] },
      { document: doc, url },
    ),
    /图片/,
  );
  assert.equal(doc.querySelector("textarea").value, "");
});

test("原生表格接口不可用时，在修改标题和正文之前停止", async () => {
  const doc = page();
  const payload = {
    title: "表格",
    segments: [{ type: "table", markdown: "| 甲 |\n| --- |\n| 乙 |" }],
  };
  await assert.rejects(
    writeArticle(payload, { document: doc, url }),
    /Markdown 桥接/,
  );
  await assert.rejects(
    writeArticle(payload, {
      document: doc,
      url,
      nativeTable: async () => {
        throw new Error("版本不兼容");
      },
    }),
    /版本不兼容/,
  );
  assert.equal(doc.querySelector("textarea").value, "");
  assert.equal(doc.querySelector("[contenteditable]").textContent, "");
});

test("长 ID 草稿兼容标题长度变化和嵌套正文，保留非空保护", () => {
  const doc = page();
  const draft = "https://x.com/compose/articles/edit/2132123771511414784";
  doc.querySelector("textarea").removeAttribute("maxlength");
  doc.querySelector("div").outerHTML =
    '<div data-testid="composer"><div role="textbox" contenteditable="true">已有内容</div></div>';
  assert.equal(inspectEditor(doc, draft).occupied, true);
  doc.querySelector("textarea").remove();
  assert.match(inspectEditor(doc, draft).reason, /标题框/);
});

test("页面另有 DraftJS 输入框时优先识别文章正文", () => {
  const doc = page("已有正文");
  doc.body.insertAdjacentHTML(
    "afterbegin",
    '<div contenteditable="true" class="public-DraftEditor-content"></div>',
  );
  assert.equal(inspectEditor(doc, url).occupied, true);
});

test("正文标记变化时识别标题所在主栏内的多行编辑器，排除发帖框并拒绝歧义", () => {
  const doc = page();
  doc.body.innerHTML = `<main><textarea placeholder="添加标题"></textarea>
    <div data-testid="tweetTextarea_0" contenteditable="true" class="public-DraftEditor-content"></div>
    <div role="textbox" aria-multiline="true" contenteditable="true">已有内容</div></main>`;
  assert.equal(inspectEditor(doc, url).occupied, true);
  doc
    .querySelector("main")
    .insertAdjacentHTML(
      "beforeend",
      '<div contenteditable="true" class="public-DraftEditor-content"></div>',
    );
  assert.equal(inspectEditor(doc, url).ready, false);
});

test("优先使用 v0.2.8 的标题框和直接标记的 composer", () => {
  const doc = page("已有正文");
  doc.body.insertAdjacentHTML(
    "afterbegin",
    `
    <input type="text" placeholder="Title">
    <div data-testid="composer"><div role="textbox" contenteditable="true"></div></div>`,
  );
  assert.equal(inspectEditor(doc, url).occupied, true);
});

test("原生接口延迟就绪时只重试检测，成功即停止", async () => {
  const actions = [];
  const result = await checkNative(async ({ action }) => {
    actions.push(action);
    return { ready: actions.length === 2 };
  }, url);
  assert.deepEqual(actions, ["check", "check"]);
  assert.deepEqual(result, { ready: true, attempts: 2 });
});

test("1800 字符分段不产生尾部空段，封面独立于正文素材", () => {
  const source = "---\ncover: ./imgs/cover.png\n---\n" + "甲".repeat(1800) + "\n\n结尾\n";
  const article = parseArticle(source, {document:page()});
  assert.equal(article.cover,"./imgs/cover.png");
  assert.equal(article.images.length,0);
  assert.deepEqual(article.segments.map(s => s.text.length), [1800,2]);
  assert.equal(parseArticle("---\ncover: javascript:alert(1)\n---\n正文",{document:page()}).cover,"");
});

test("空白草稿的可选原生检查报错时，普通正文仍可粘贴且只写一次", async () => {
  const doc = page();
  const win = doc.defaultView;
  win.DataTransfer = class extends Map {};
  win.DataTransfer.prototype.setData = Map.prototype.set;
  win.ClipboardEvent = class extends win.Event {
    constructor(type, options) {
      super(type, options);
      this.clipboardData = options.clipboardData;
    }
  };
  const body = doc.querySelector("[contenteditable]");
  let writes = 0;
  body.addEventListener("paste", event => {
    writes++;
    body.append(event.clipboardData.get("text/plain"));
  });
  const result = await writeArticle({
    title: "示例",
    segments: [{ type: "html", text: "正文", html: "<p>正文</p>" }],
  }, {
    document: doc, url,
    nativeTable: async () => { throw new Error("当前页面不是 X 长文草稿"); },
  });
  assert.equal(result.success, true);
  assert.equal(writes, 1);
  assert.equal(body.textContent, "正文");
});
