import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  editorText,
  firstMismatch,
  normalizeText,
  verifyBody,
} from "../src/body-check.js";

const segments = [
  { type: "html", text: "开头" },
  { type: "image" },
  { type: "html", text: "结尾" },
];
const noop = () => {};
test("控件和媒体文字不计入正文，保留链接、标点和 emoji", () => {
  const body = new JSDOM(
    '<p>开\u200b头</p><div data-block-type="atomic">占位</div><button>删除图片</button><span role="toolbar">更多</span>\ufffc<a>结尾</a>👩‍💻。',
  ).window.document.body;
  assert.equal(normalizeText(editorText(body)), "开头结尾👩‍💻。");
  assert.ok(body.querySelector("button"));
  assert.equal(firstMismatch(["开头", "结尾"], "开头媒体说明结尾"), null);
});
test("缺段、重复段缺一份、顺序颠倒和标点变化均不通过", () => {
  for (const [parts, text] of [
    [["甲", "乙", "丙"], "甲丙"],
    [["甲", "甲"], "甲"],
    [["甲", "乙"], "乙甲"],
    [["甲。"], "甲！"],
  ])
    assert.ok(firstMismatch(parts, text));
});
test("渲染延迟时只复读到匹配为止", async () => {
  let reads = 0;
  const result = await verifyBody(
    segments,
    async () => ({
      text: ++reads === 1 ? "开头" : "开头\ufffc结尾",
      markdown: [],
    }),
    noop,
    noop,
  );
  assert.equal(reads, 2);
  assert.equal(result.characters, 4);
});
test("读回失败与正文不符分开处理，定位到第一个未匹配片段", async () => {
  const result = await verifyBody(
    segments,
    async () => {
      throw new Error("断开");
    },
    noop,
    noop,
  );
  assert.match(result.unverified, /无法读取/);
  await assert.rejects(
    verifyBody(
      segments,
      async () => ({ text: "开头", markdown: [] }),
      noop,
      noop,
    ),
    /第 2 个正文片段.*结尾/,
  );
});
test("原生内容块缺失仍拦截，切换草稿后立即停止复核", async () => {
  const all = [...segments, { type: "code", markdown: "abc" }];
  await assert.rejects(
    verifyBody(
      all,
      async () => ({ text: "开头结尾", markdown: [] }),
      noop,
      noop,
    ),
    /代码块完整性/,
  );
  let changed = false;
  await assert.rejects(
    verifyBody(
      segments,
      async () => ({ text: "开头", markdown: [] }),
      () => {
        if (changed) throw new Error("草稿切换");
      },
      () => {
        changed = true;
      },
    ),
    /草稿切换/,
  );
});
