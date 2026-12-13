import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { parseArticle } from "../src/article.js";
import { queue, reading, dataSize } from "../src/media-tools.js";

test("MP4 两种语法按位置嵌入，失败后保留链接，代码示例不转为素材", () => {
  const document = new JSDOM("").window.document;
  const url = "https://example.com/a.mp4?ver=1";
  const md =
    '开头\n\n<video controls><source src="' +
    url +
    '"></video>\n\n![演示](./b.mp4)\n\n尾部\n\n`<video src="ignored.mp4">`';
  const a = parseArticle(md, { document, embedVideo: true });
  assert.deepEqual(
    a.images.map((i) => i.src),
    [url, "./b.mp4"],
  );
  assert.equal(a.media.length, 0);
  const b = parseArticle(md, {
    document,
    embedVideo: true,
    failedVideos: new Set([url, "./b.mp4"]),
  });
  assert.equal(b.media[0].href, url);
  assert.equal(b.media[1].editable, true);
  assert.equal(b.images.length, 0);
});
test("资源队列限制并发并跳过已取消任务", async () => {
  const run = queue(4);
  let active = 0,
    max = 0;
  const jobs = Array.from({ length: 12 }, () =>
    run(async () => {
      max = Math.max(max, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    }),
  );
  const abort = new AbortController();
  const cancelled = run(() => assert.fail("不应执行"), abort.signal);
  abort.abort();
  await Promise.all([
    ...jobs,
    assert.rejects(cancelled, { name: "AbortError" }),
  ]);
  assert.equal(max, 4);
});
test("阅读统计与素材去重前的字节数", () => {
  assert.deepEqual(reading("测试 Hello World"), {
    chinese: 2,
    english: 2,
    minutes: 1,
  });
  assert.equal(dataSize("data:image/png;base64,YQ=="), 1);
});
