const $ = (id) => document.getElementById(id);

export function coverManager({ getArticle, imageData, save }) {
  let override,
    image,
    choices,
    sequence = 0;
  const dialog = $("cover-dialog");
  const canvas = $("cover-canvas");
  const crop = () => {
    if (!image) return;
    canvas.height = Math.round(canvas.width / Number($("cover-ratio").value));
    const ctx = canvas.getContext("2d");
    const scale =
      Math.max(canvas.width / image.width, canvas.height / image.height) *
      Number($("cover-scale").value);
    const w = image.width * scale,
      h = image.height * scale;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      image,
      ((canvas.width - w) * $("cover-x").value) / 100,
      ((canvas.height - h) * $("cover-y").value) / 100,
      w,
      h,
    );
  };
  async function select(src) {
    const current = ++sequence;
    image = null;
    canvas.hidden = $("crop-controls").hidden = true;
    if (!src) return;
    const next = new Image();
    next.src = src;
    try {
      await next.decode();
      if (sequence !== current) return;
      image = next;
      $("cover-scale").value = 1;
      $("cover-x").value = $("cover-y").value = 50;
      canvas.hidden = $("crop-controls").hidden = false;
      $("crop-note").textContent = "保存后将优先使用此裁剪图。";
      crop();
    } catch {
      if (sequence === current)
        $("crop-note").textContent = "无法解码封面，请选择其他图片。";
    }
  }
  function currentCover() {
    const data = override ?? imageData(getArticle()?.cover || "");
    return data?.startsWith("data:image/") ? data : "";
  }
  async function uploadData() {
    const src = currentCover();
    if (!src) throw new Error("封面未加载，请检查图片或选择文章文件夹");
    if (override) return src;
    const img = new Image();
    img.src = src;
    await img.decode();
    const frame = document.createElement("canvas");
    frame.width = 1600;
    frame.height = 640;
    const ctx = frame.getContext("2d");
    const scale = Math.max(frame.width / img.width, frame.height / img.height);
    const w = img.width * scale, h = img.height * scale;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, frame.width, frame.height);
    ctx.drawImage(img, (frame.width - w) / 2, (frame.height - h) / 2, w, h);
    return frame.toDataURL("image/jpeg", 0.9);
  }
  function render() {
    const src = currentCover();
    const thumb = $("cover-thumb"),
      download = $("cover-save");
    thumb.hidden = download.hidden = $("cover-send").hidden = !src;
    $("cover-remove").hidden = !src && !getArticle()?.cover;
    if (src) {
      if (thumb.getAttribute("src") !== src) thumb.src = src;
      download.href = src;
      download.download = "cover." + src.split(";")[0].split("/")[1];
    } else {
      thumb.removeAttribute("src");
      download.removeAttribute("href");
    }
    $("cover-note").textContent = src
      ? $("auto-cover").checked ? "正文写入后自动上传，已有封面会先确认。" : "自动上传已关闭，可单独上传或下载。"
      : getArticle()?.cover && override == null
        ? "已识别 cover，等待加载。可选择文章所在文件夹。"
        : "可从正文选图或上传本地图片。";
  }
  $("cover-open").onclick = () => {
    choices = [];
    const menu = $("cover-select");
    menu.replaceChildren(new Option("从正文选择图片…", ""));
    for (const img of getArticle()?.images || []) {
      const data = imageData(img.src);
      if (!data?.startsWith("data:image/")) continue;
      menu.add(new Option(img.alt || "图片", String(choices.length)));
      choices.push(data);
    }
    $("crop-note").textContent = "仅列出已加载的图片。";
    dialog.showModal();
    select(currentCover());
  };
  dialog.onclose = () => {
    sequence++;
    image = choices = null;
  };
  $("cover-select").onchange = (e) => select(choices[e.target.value]);
  $("pick-cover").onclick = () => $("cover-upload").click();
  $("cover-upload").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    if (
      file.size > 15 * 1024 * 1024 ||
      !/^image\/(png|jpeg|webp)$/.test(file.type)
    ) {
      $("crop-note").textContent = "请选择 15 MB 以内的 PNG、JPEG 或 WebP。";
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      await select(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  $("crop-controls").oninput = crop;
  $("cover-apply").onclick = () => {
    if (!image) return;
    override = canvas.toDataURL("image/jpeg", 0.9);
    dialog.close();
    render();
    save();
  };
  $("cover-remove").onclick = () => {
    override = "";
    render();
    save();
  };
  return {
    render,
    currentCover,
    uploadData,
    snapshot: () => override,
    load: (value) => {
      override = value;
    },
    reference: () => (override == null ? getArticle()?.cover : ""),
  };
}
