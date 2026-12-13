import {
  Input,
  MP4,
  BlobSource,
  Conversion,
  Output,
  Mp4OutputFormat,
  BufferTarget,
} from "mediabunny";

export const movie = (path) => /\.mp4(?:[?#]|$)/i.test(path);
export const maxVideo = 96 * 1024 * 1024;
export const dataSize = (url) =>
  url
    ? Math.max(
        0,
        Math.floor((url.length - url.indexOf(",") - 1) * 0.75) -
          (url.endsWith("==") ? 2 : url.endsWith("=") ? 1 : 0),
      )
    : 0;
export const humanSize = (size) =>
  size >= 1048576
    ? (size / 1048576).toFixed(1) + " MB"
    : Math.ceil(size / 1024) + " KB";

// Network work is bounded independently of the single video encoder.
export function queue(limit) {
  let active = 0;
  const tasks = [];
  function run() {
    if (active >= limit || !tasks.length) return;
    const { work, resolve, reject, signal } = tasks.shift();
    active++;
    Promise.resolve()
      .then(() => {
        signal?.throwIfAborted();
        return work();
      })
      .then(resolve, reject)
      .finally(() => {
        active--;
        run();
      });
  }
  return (work, signal) =>
    new Promise((resolve, reject) => {
      tasks.push({ work, resolve, reject, signal });
      run();
    });
}

export async function prepareMovie(blob, limit, signal) {
  if (blob.size > maxVideo) throw new Error("MP4 超过 96 MB，请先压缩");
  const input = new Input({ formats: [MP4], source: new BlobSource(blob) });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video) throw new Error("MP4 缺少视频轨道");
    const duration = await input.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0)
      throw new Error("无法确定视频时长");
    const compatible =
      (await video.getCodec()) === "avc" &&
      (!audio || (await audio.getCodec()) === "aac");
    if (compatible && blob.size <= limit)
      return blob.slice(0, blob.size, "video/mp4");
    const bitrate = Math.floor(
      (limit * 8 * 0.85) / duration - (audio ? 128000 : 0),
    );
    if (bitrate < 150000) throw new Error("视频过长，请缩短后重试");
    const width = await video.getDisplayWidth(),
      height = await video.getDisplayHeight();
    const scale = Math.min(
      1,
      (bitrate < 900000 ? 854 : 1280) / Math.max(width, height),
    );
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat(), target }),
      video: {
        codec: "avc",
        width: Math.max(2, 2 * Math.floor((width * scale) / 2)),
        bitrate: Math.min(bitrate, 4000000),
        forceTranscode: true,
      },
      audio: { codec: "aac", bitrate: 128000 },
    });
    if (!conversion.isValid || conversion.discardedTracks.length)
      throw new Error("无法保留所有音视频轨道");
    signal?.throwIfAborted();
    const cancel = () => conversion.cancel().catch(() => {});
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      await conversion.execute();
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
    if (!target.buffer || target.buffer.byteLength > limit)
      throw new Error("压缩后仍超过 15 MB");
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    input.dispose();
  }
}

export function download(url, name) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}
export function exportMarkdown(value) {
  const url = URL.createObjectURL(
    new Blob([value.source], { type: "text/markdown;charset=utf-8" }),
  );
  download(
    url,
    (value.title || value.filename || "文章")
      .replace(/[\\/:*?"<>|]/g, "-")
      .replace(/\.md$/i, "") + ".md",
  );
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function reading(text) {
  const chinese = (text.match(/\p{Script=Han}/gu) || []).length;
  const english = (text.match(/[a-z]+(?:[-'][a-z]+)*/gi) || []).length;
  return {
    chinese,
    english,
    minutes: text ? Math.max(1, Math.ceil(chinese / 400 + english / 220)) : 0,
  };
}

// Pasted files are local to this browser profile; Markdown only contains a relative path.
export const localAsset = /^\.\/mdx-assets\/[\da-f-]{36}\.[a-z0-9]+$/i;
export async function fileStore(key, blob) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("mdx-assets", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("files", blob ? "readwrite" : "readonly");
      const store = tx.objectStore("files");
      const request = blob ? store.put(blob, key) : store.get(key);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
