import { GIFEncoder, quantize, applyPalette } from "gifenc";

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
    let scale = 1;
    for (const colors of [255, 127, 127, 63, 63]) {
      const { blob, estimatedBytes } = await encodeAnimation(
        decoder,
        maxBytes,
        scale,
        colors,
      );
      if (blob) return blob;
      // 像素数随边长平方变化。留出余量，限制单次缩小幅度。
      const ratio = Math.sqrt((maxBytes * 0.9) / estimatedBytes);
      scale *= Math.max(0.4, Math.min(0.9, ratio));
    }
    throw new Error("动画自动压缩后仍超过 15 MB，请缩短动画或降低帧率");
  } finally {
    decoder.close();
  }
}

async function encodeAnimation(decoder, maxBytes, scale, colors) {
  const { frameCount, repetitionCount } = decoder.tracks.selectedTrack;
  const gif = GIFEncoder();
  let ctx;
  for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
    const { image } = await decoder.decode({ frameIndex });
    try {
      const width = Math.max(1, Math.round(image.displayWidth * scale));
      const height = Math.max(1, Math.round(image.displayHeight * scale));
      ctx ??= new OffscreenCanvas(width, height).getContext("2d", {
        willReadFrequently: true,
      });
      ctx.globalCompositeOperation = "copy";
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, width, height);
      // 每帧使用独立调色板，索引 0 留给透明背景。
      const palette = quantize(data, colors, { format: "rgb444" });
      const pixels = applyPalette(data, palette);
      for (let i = 0; i < pixels.length; i++)
        pixels[i] = data[i * 4 + 3] < 128 ? 0 : pixels[i] + 1;
      palette.unshift([0, 0, 0]);
      gif.writeFrame(pixels, width, height, {
        palette,
        transparent: true,
        transparentIndex: 0,
        dispose: 2,
        delay: image.duration / 1000,
        repeat: repetitionCount === Infinity ? 0 : repetitionCount || -1,
      });
      // 预留 GIF 结束字节，超限时按已编码帧的平均体积估算整段大小。
      const bytes = gif.bytesView().length;
      if (bytes >= maxBytes)
        return { estimatedBytes: (bytes * frameCount) / (frameIndex + 1) };
    } finally {
      image.close();
    }
  }
  gif.finish();
  return { blob: new Blob([gif.bytesView()], { type: "image/gif" }) };
}
