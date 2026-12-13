chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(console.error);
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    !sender.tab ||
    sender.frameId !== 0 ||
    message.type !== "MDX_NATIVE_TABLE"
  )
    return;
  // X 站内导航可能复用文档。限定来源和文档，在实际执行时核对草稿。
  if (sender.origin !== "https://x.com" || !sender.documentId ||
      !/^https:\/\/x\.com\/compose\/articles\/edit\/\d+(?:\/focus)?\/?(?:[?#]|$)/.test(message.draftURL)) {
    reply({ error: "请在 X 文章编辑页重新检查连接" });
    return;
  }
  (async () => {
    const target = { tabId: sender.tab.id, documentIds: [sender.documentId] };
    await chrome.scripting.executeScript({
      target,
      world: "MAIN",
      files: ["table-main.js"],
    });
    const [result] = await chrome.scripting.executeScript({
      target,
      world: "MAIN",
      func: async (request, draftURL) => {
        if (location.href !== draftURL)
          return { error: "草稿已切换，请重新检查连接" };
        try {
          return await globalThis.__mdxNativeTable(request);
        } catch (error) {
          return { error: error.message };
        }
      },
      args: [message.request, message.draftURL],
    });
    return result.result || { error: "未收到 X 表格接口响应" };
  })().then(reply, (error) => reply({ error: error.message }));
  return true;
});
