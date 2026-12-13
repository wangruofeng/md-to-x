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
    const { frameCount, repetitionCount } = decoder.tracks.selectedTrack;
    const gif = GIFEncoder();
    let ctx;
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex });
      try {
        const { displayWidth: width, displayHeight: height } = image;
        ctx ??= new OffscreenCanvas(width, height).getContext("2d", {
          willReadFrequently: true,
        });
        ctx.globalCompositeOperation = "copy";
        ctx.drawImage(image, 0, 0);
        const { data } = ctx.getImageData(0, 0, width, height);
        // 每帧使用独立调色板，索引 0 留给透明背景。
        const palette = quantize(data, 255);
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
        if (gif.bytesView().length >= maxBytes)
          throw new Error("动画 WebP 转成 GIF 后超过 15 MB");
      } finally {
        image.close();
      }
    }
    gif.finish();
    return new Blob([gif.bytesView()], { type: "image/gif" });
  } finally {
    decoder.close();
  }
}
