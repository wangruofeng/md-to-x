export function articleBody(doc) {
  const editors = [
    ...doc.querySelectorAll(
      '[contenteditable="true"]:is([data-testid="composer"], .public-DraftEditor-content, [data-testid="composer"] [role="textbox"])',
    ),
  ].filter(
    (element) => !element.closest('[aria-hidden="true"], [hidden], [inert]'),
  );
  return editors.length === 1 ? editors[0] : null;
}
