function articleTitle(doc) {
  const fields = [
    ...doc.querySelectorAll('textarea, input[type="text"]'),
  ].filter(
    (field) =>
      !field.closest('[aria-hidden="true"], [hidden], [inert]') &&
      !field.disabled &&
      !field.readOnly,
  );
  const named = fields.filter((field) =>
    /^(添加标题|新增標題|新增標題文字|標題|标题|add (a )?title|title)$/i.test(
      (field.placeholder || field.getAttribute("aria-label") || "").trim(),
    ),
  );
  const candidates = named.length
    ? named
    : fields.filter((field) => field.matches('textarea[maxlength="100"]'));
  return candidates.length === 1 ? candidates[0] : null;
}

function visibleEditor(element) {
  if (
    element.closest(
      '[aria-hidden="true"], [hidden], [inert], [aria-readonly="true"], [data-testid^="tweetTextarea"], [role="search"], nav, aside',
    )
  )
    return false;
  return (
    !element.checkVisibility ||
    element.checkVisibility({ visibilityProperty: true, checkOpacity: true })
  );
}

function findBody(doc, title) {
  if (!title) return null;
  const scope =
    title.closest(
      '[role="dialog"], [data-testid="primaryColumn"], main, [role="main"]',
    ) || doc;
  const editors = [
    ...scope.querySelectorAll('[contenteditable="true"], [contenteditable=""]'),
  ].filter(
    (element) =>
      visibleEditor(element) &&
      element.closest('[role="dialog"]') === title.closest('[role="dialog"]') &&
      !element.parentElement?.closest(
        '[contenteditable="true"], [contenteditable=""]',
      ),
  );

  // 优先匹配文章专用标记，避免其他 DraftJS 输入框干扰。
  const composers = editors.filter((element) =>
    element.closest('[data-testid="composer"]'),
  );
  if (composers.length) return composers.length === 1 ? composers[0] : null;

  const bodies = editors.filter(
    (element) =>
      element.matches(
        '.public-DraftEditor-content, .ProseMirror, [data-lexical-editor="true"], [role="textbox"][aria-multiline="true"]',
      ) ||
      element.closest(".DraftEditor-root") ||
      element.querySelector('[data-contents="true"]'),
  );
  return bodies.length === 1 ? bodies[0] : null;
}

export function articleNodes(doc) {
  const title = articleTitle(doc);
  return { title, body: findBody(doc, title) };
}

export function articleBody(doc) {
  return articleNodes(doc).body;
}
