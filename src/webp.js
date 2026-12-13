import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  canEncodeVideo,
} from "mediabunny";

export async function prepareWebP(file, maxBytes) {
  const header = new DataView(await file.slice(0, 21).arrayBuffer());
  // RIFF / WEBP / VP8X，扩展标志的第 1 位表示动画。
  if (
    header.byteLength < 12 ||
    header.getUint32(0) !== 0x52494646 ||
    header.getUint32(8) !== 0x57454250
  )
    throw new Error("WebP 文件头无效");
  if (
    header.byteLength < 21 ||
    header.getUint32(12) !== 0x56503858 ||
    !(header.getUint8(20) & 2)
  )
    return file.slice(0, file.size, "image/webp");

  if (!globalThis.ImageDecoder)
    throw new Error("当前浏览器无法解码动画 WebP，请升级 Chrome");
  const decoder = new ImageDecoder({
    type: "image/webp",
    data: await file.arrayBuffer(),
    preferAnimation: true,
  });
  try {
    await decoder.tracks.ready;
    if (!globalThis.VideoEncoder)
      throw new Error(
        "当前浏览器缺少 H.264 视频编码器，请使用支持视频编码的 Chrome",
      );
    const { frameCount } = decoder.tracks.selectedTrack;
    let scale = 1;
    for (let attempt = 0; attempt < 4; attempt++) {
      const buffer = await encodeAnimation(decoder, frameCount, scale);
      if (buffer.byteLength <= maxBytes)
        return new Blob([buffer], { type: "video/mp4" });
      scale *= Math.max(0.4, Math.sqrt((0.85 * maxBytes) / buffer.byteLength));
    }
    throw new Error("动画转为 MP4 后仍超过 15 MB，请缩短动画");
  } finally {
    decoder.close();
  }
}

async function encodeAnimation(decoder, frameCount, scale) {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  let ctx, source;
  let timestamp = 0;
  try {
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex });
      try {
        if (!source) {
          const { displayWidth, displayHeight } = image;
          // H.264 的 4:2:0 编码需要偶数宽高。
          const ratio = Math.min(
            1920 / Math.max(displayWidth, displayHeight),
            Math.max(scale, 64 / Math.min(displayWidth, displayHeight)),
          );
          const width = Math.max(
            64,
            2 * Math.round((displayWidth * ratio) / 2),
          );
          const height = Math.max(
            64,
            2 * Math.round((displayHeight * ratio) / 2),
          );
          const bitrate = Math.max(250000, Math.round(width * height * 4));
          if (!(await canEncodeVideo("avc", { width, height, bitrate })))
            throw new Error(
              "当前浏览器无法编码此尺寸的 H.264 视频，请检查 Chrome 视频编码支持",
            );
          const canvas = new OffscreenCanvas(width, height);
          ctx = canvas.getContext("2d", { alpha: false });
          source = new CanvasSource(canvas, { codec: "avc", bitrate });
          output.addVideoTrack(source);
          await output.start();
        }
        const { width, height } = ctx.canvas;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, width, height);
        const fit = Math.min(
          width / image.displayWidth,
          height / image.displayHeight,
        );
        const w = image.displayWidth * fit;
        const h = image.displayHeight * fit;
        ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
        const duration = image.duration || 100000;
        await source.add(timestamp / 1e6, duration / 1e6);
        timestamp += duration;
      } finally {
        image.close();
      }
    }
    await output.finalize();
    return target.buffer;
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  }
}
