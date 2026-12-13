<div align="center">

<img src="public/icons/128.png" width="72" alt="MD to X">

# MD to X · 长文工作台

在 Chrome 侧边栏编辑、预览 Markdown，将正文、图片、表格和代码块一起写入 X Articles 草稿。

<a href="https://github.com/wangruofeng/md-to-x/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/wangruofeng/md-to-x?style=flat-square&amp;label=Release"></a>
<a href="#安装"><img alt="Chrome 116+" src="https://img.shields.io/badge/Chrome-116%2B-4285F4?style=flat-square"></a>
<a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-238636?style=flat-square"></a>

**[下载 v0.2.17 扩展包](https://github.com/wangruofeng/md-to-x/releases/download/v0.2.17/md-to-x-0.2.17.zip)** · [安装](#安装) · [导入文章](#导入文章) · [图片处理](#图片处理) · [开发与测试](#开发与测试)

</div>

## 安装

需要 Chrome 116 或更新版本。写入草稿时，X 账号需具备 Articles 创作权限。

1. 打开 [最新 Release](https://github.com/wangruofeng/md-to-x/releases/latest)，下载附件中以 `md-to-x-` 开头的 ZIP，解压到准备长期保留的目录。
2. 在 Chrome 地址栏打开 `chrome://extensions`，开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。
4. 点击扩展图标打开侧边栏。首次使用可点击「先试一篇示例」，切换源码和预览，查看示例表格的左对齐、居中和右对齐效果。

## 导入文章

<table>
<tr>
<td width="50%" align="center" valign="top">
<img src="docs/images/source.png" alt="侧栏源码视图，显示 Markdown 标题、粗体和链接" width="100%"><br>
<strong>编辑 Markdown</strong><br>
用工具栏插入标题、引用、列表和链接。
</td>
<td width="50%" align="center" valign="top">
<img src="docs/images/preview.png" alt="同一篇示例的预览，显示标题、列表和引用排版" width="100%"><br>
<strong>预览文章</strong><br>
写入前检查标题层级、强调和段落排版。
</td>
</tr>
</table>

1. **准备正文。** 拖入 `.md` 或 `.markdown` 文件（最大 2 MB），也可以直接粘贴 Markdown。检查自动提取的标题，必要时手动修改。
2. **准备图片。** 网络图片自动加载。有本地图片时，打开「素材」→「选择图片文件夹」，选中文章所在目录，等所有图片就绪。点击已加载的素材可预览大图或播放转换后的视频，按 Esc 关闭。
3. **写入草稿。** 打开 [X 文章主页](https://x.com/compose/articles)，点击「检查连接」会自动新建空白草稿，确认连接后点击「写入 X」。也可在主页直接点击「写入 X」完成新建和导入。若已打开编辑页，插件会检查当前草稿。
4. **检查并发布。** 插件会分段写入并校验正文、表格和代码块。等 X 完成图片上传和草稿保存后，检查排版并手动发布。

> [!IMPORTANT]
> 当前 X 草稿已有内容时，点击「写入 X」会弹出覆盖确认。确认后替换原有标题、正文及正文媒体，取消则终止导入。如果导入中断，部分内容可能已经写入。先检查原稿，无法安全续写时请新建空白草稿。

## 发布前后

- **发布前检查**会核对标题、正文、素材就绪情况、重复引用、表格模式、部分格式风险、链接格式和当前草稿。链接只在本机检查格式，不探测目标页面。此检查不会新建草稿。
- **封面**可在「素材」中管理。支持读取 frontmatter 的 `cover`、从已加载的正文图片选取或上传本地 PNG、JPEG、WebP。可以缩放、移动并按 16:9、5:2 或 2:1 裁剪。保存的裁剪图为 JPEG，跟随本地草稿。下载后请在 X 手动设置，封面不会插入正文。
- **覆盖前备份**在确认覆盖后、修改前保存在本机。备份失败会停止覆盖。最近 5 份可在「备份」中查看或恢复到本地。可读取的正文、原生内容块和链接分组保留，原排版、块的位置、图片、视频和封面不能完整恢复。取消覆盖后可点「新建草稿」。
- **停止写入**在段落边界生效。若出现「检查并继续」，请保持原侧栏和 X 编辑页打开。插件核对文章、素材、目标地址、标题和编辑区快照，条件一致才从下一段继续。刷新、切换文档、编辑原稿或无法确定最后一段是否已接收时，不应自动重试。
- **写入报告**显示分项进度、正文非空白字符匹配、链接和可见媒体节点。图片节点可能包含表格 PNG。写入编辑器不代表媒体已经上传或草稿已在 X 服务器保存。请到 X 确认后再发布。
- **写入记录**在本机保留最近 30 次写入尝试的时间、标题、目标地址、扩展版本、表格模式和结果。可以重新打开草稿，或清空记录。旧版未记录的写入无法追溯。

## 格式支持

| Markdown 内容 | 写入 X 后的效果 |
| --- | --- |
| 文章标题 | 依次从 frontmatter 的 `title`、首个 H1、文件名中提取，可手动修改 |
| 正文标题 | H2 对应标题，H3 及更深层级对应副标题 |
| 富文本 | 支持粗体、斜体、引用、链接、有序列表和无序列表 |
| [管道表格示例](examples/examples/table-demo.md) | 默认转为 PNG 图片，关闭「表格转图片」后可导入原生表格。HTML 表格需先转换 |
| 围栏代码块 | 转为原生代码块，保留语言、缩进和空行 |

侧栏按图片、视频和表格分别统计。动画 WebP 转为 MP4 后计为视频，封面不另计。仅保留链接的音视频不计入上传数量。表格转成 PNG 后仍只计为表格。

侧栏底部的「表格转图片」默认开启，选择会保存在本机。写入时，插件按原文顺序将表格转换为 PNG，保留行列和对齐。图片中的文字无法直接编辑，链接无法点击。含图片的表格请关闭此开关。

原生表格和代码块依赖 X 未公开的 DraftJS 编辑器接口。点击「检查连接」可查看原生接口的检测次数和结果。写入原生内容块前，插件最多检测 5 次，首次成功即停止。检测失败时会提示缺少的组件或方法，写入操作不会自动重试。若原生接口不可用，普通正文仍可导入。文章含表格或代码块时，插件会询问是否将这些内容按 Markdown 原文导入。点击取消会保留原草稿。

## 图片处理

每张图片在转换前后都需控制在 **15 MB** 以内。格式转换在浏览器本地完成。动画 WebP 在本地转为无声 MP4，需要浏览器支持 H.264 编码。超限时会降低分辨率重试。

| 输入格式 | 写入格式 | 处理方式 |
| --- | --- | --- |
| PNG、JPEG、GIF、静态 WebP | 原格式 | 直接导入 |
| 动画 WebP | MP4 | 支持本地、网络及 Base64 内嵌图片。透明区域填充白色，保留一轮动画时长。侧栏预览循环播放，发布后的播放方式由 X 决定 |
| SVG | WebP | 支持本地和网络图片，保留透明背景，最长边最多 4096 像素 |

例如，文章 `notes/post.md` 引用了以下图片，选择图片文件夹时应选 `notes/`，插件会按相对路径查找子目录中的文件。

```markdown
![操作演示](./imgs/demo.webp)
![架构图](./imgs/architecture.svg)
```

- **本地图片找不到**：检查相对路径和同名文件冲突。关闭侧栏后，重新打开文章需再次选择图片文件夹。
- **网络图片加载失败**：使用可直接访问的图片地址。下载请求不携带 Cookie，也不跟随重定向。需要登录或启用了防盗链的图片可先保存到本地再引用。

插件逐张传输图片，避免多图文章的 Base64 数据超过 Chrome 单条消息的 64 MiB 上限。

## 音频和视频

插件会在写入前提示文章中的 HTML `<audio>` 和 `<video>` 数量。网络音视频会转换成可点击的收听或观看链接。本地文件可展开编辑区下方的音视频提示，填写对应的线上地址并按回车，地址会随草稿保存。

缺少链接的项目会保留文字提示。插件不会上传音视频文件。

## 本地草稿与快捷键

侧栏自动保存当前文章，关闭后可恢复正文、标题和编辑历史。点击「存草稿」会另存一个版本并清空编辑区，可在「草稿」中打开或删除，最多保留 20 份。点击「清空内容」并确认后，当前标题、正文、图片和编辑历史会被清空，已存草稿及 X 上的文章会保留。

| 操作 | macOS | Windows / Linux |
| --- | --- | --- |
| 撤销 | ⌘ Z | Ctrl Z |
| 重做 | ⌘ Shift Z | Ctrl Shift Z / Ctrl Y |
| 保存当前文章 | ⌘ S | Ctrl S |
| 加粗 | ⌘ B | Ctrl B |
| 斜体 | ⌘ I | Ctrl I |

撤销与重做覆盖正文、标题和工具栏操作。历史最多保留 100 步，长文达到约 4 MiB 的历史文本预算时会提前移除旧记录。旧版草稿从升级后开始记录历史。

## 权限与隐私

插件没有项目后端，不会将文章发送到项目服务器。草稿、编辑历史、封面裁剪图、写入记录和覆盖前备份保存在 `chrome.storage.local`。

| 权限 | 用途 |
| --- | --- |
| `sidePanel` | 显示浏览器原生侧边栏 |
| `storage` | 保存文章、封面、草稿、备份和写入历史 |
| `scripting` | 用户操作后检查、写入 X 编辑器 |
| HTTP / HTTPS 站点权限 | 下载文章引用的网络图片，以及访问 X 编辑器 |

预览会向原图片地址发送请求；下载图片不携带 Cookie。写入 X 后，内容由 X 平台处理。

## 开发与测试

从源码构建需要 Node.js 22 或更新版本。

```bash
git clone https://github.com/wangruofeng/md-to-x.git
cd md-to-x
npm ci
npm run build               # 生成可加载的 dist 目录
npm run dev                 # 侧栏界面预览，不连接 X 编辑器
npm run check               # 单元测试及扩展构建
npx playwright install chromium
npm run test:e2e            # 独立浏览器端到端测试
```

开发时在扩展管理页加载 `dist/`。更新代码后重新构建，点击扩展的重新加载按钮并刷新 X 页面。已有 Chromium 时，可使用 `CHROMIUM_PATH` 指定其可执行文件。

浏览器测试使用独立临时用户目录，将 X 请求拦截到本地 DraftJS 测试编辑器，不使用个人登录信息。覆盖编辑预览、草稿、撤销与重做持久化、语法快捷入口、非空保护、富文本、表格和代码块顺序，以及附件长文的全文比对、保存与重载。图片测试验证本地和网络 SVG 均以保留尺寸和透明背景的 WebP 传入测试编辑器。动画 WebP 测试会从本地、网络和 Base64 三种来源导入图片，播放生成的 MP4 并核对总时长。

```text
src/                 编辑、解析、历史、X 适配与原生内容块桥接
public/              扩展清单、后台脚本和图标
scripts/             构建和浏览器测试脚本
tests/               单元测试、DraftJS 测试编辑器及回归文档
examples/            示例 Markdown
docs/                设计和实现调研记录
```

## 参考与致谢

交互参考 [XXD xPoster](https://chromewebstore.google.com/detail/xxd-xposter-drop-in-markd/iimkimodgdjnnmdopeolboakhjmhfbbj) 的原生侧栏体验。本项目独立实现，不包含其源码或品牌资产，也不代表与其存在关联。

依赖 [Marked](https://github.com/markedjs/marked)、[DOMPurify](https://github.com/cure53/DOMPurify)、[yaml](https://github.com/eemeli/yaml) 和 [Mediabunny](https://github.com/Vanilagy/mediabunny)；开发测试使用 DraftJS、React、Playwright 和 esbuild。依赖各自遵循其许可证。

## 许可证

[MIT](LICENSE) © 2026 Wang Ruofeng
