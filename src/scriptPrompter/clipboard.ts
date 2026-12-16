/** 클립보드의 서식을 허용된 속성만 가진 새 요소로 복사합니다. */
export function clipboardHtml(html: string, plain: string): string | null {
  if (!html || !plain) return null;
  const template = document.createElement('template');
  const fragment = html.match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i);
  template.innerHTML = fragment ? fragment[1].trim() : html;
  const output = document.createElement('div');
  const blocks = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  const omitted = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'IMG', 'SVG', 'VIDEO', 'AUDIO', 'LINK', 'META']);
  let hasBlock = false;
  const appendBreak = () => output.appendChild(document.createElement('br'));
  const walk = (node: Node, inherited: Record<string, string>) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const span = document.createElement('span');
      Object.assign(span.style, inherited);
      span.textContent = node.textContent;
      output.appendChild(span);
      return;
    }
    if (!(node instanceof HTMLElement) || omitted.has(node.tagName)) return;
    if (node.tagName === 'BR') { appendBreak(); return; }
    if (blocks.has(node.tagName)) {
      if (hasBlock || output.childNodes.length) appendBreak();
      hasBlock = true;
    }
    const mark = { ...inherited };
    if (node.tagName === 'B' || node.tagName === 'STRONG') mark.fontWeight = 'bold';
    if (node.tagName === 'I' || node.tagName === 'EM') mark.fontStyle = 'italic';
    if (node.tagName === 'U') mark.textDecoration = 'underline';
    if (node instanceof HTMLFontElement && node.color) mark.color = node.color;
    const style = node.style;
    if (style.color) mark.color = style.color;
    if (style.backgroundColor && style.backgroundColor !== 'transparent') mark.backgroundColor = style.backgroundColor;
    if (style.fontWeight) mark.fontWeight = style.fontWeight;
    if (style.fontStyle) mark.fontStyle = style.fontStyle;
    if (style.textDecorationLine || style.textDecoration) mark.textDecoration = style.textDecorationLine || style.textDecoration;
    for (const child of node.childNodes) walk(child, mark);
  };
  for (const child of template.content.childNodes) walk(child, {});
  const converted = Array.from(output.childNodes, node => node instanceof HTMLBRElement ? '\n' : node.textContent || '').join('');
  const normalize = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  return normalize(converted) === normalize(plain) ? output.innerHTML : null;
}
