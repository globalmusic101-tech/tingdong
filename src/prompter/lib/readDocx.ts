import JSZip from 'jszip';
import type { FormatSpan } from './scriptFormatting';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const colors: Record<string, string> = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000' };

/** DOCX 직접 런 서식과 원문을 함께 추출한다. */
export async function readFormattedDocx(file: File | Blob): Promise<{ text: string; spans: FormatSpan[]; unsupported: boolean }> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const document = zip.file('word/document.xml');
  if (!document) throw new Error('missing document');
  const xml = new DOMParser().parseFromString(await document.async('string'), 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('invalid document');
  let text = '', unsupported = false;
  const spans: FormatSpan[] = [];
  const paragraphs = Array.from(xml.getElementsByTagNameNS(W, 'p'));
  const attr = (node: Element | undefined, name: string) => node?.getAttributeNS(W, name) || '';
  paragraphs.forEach((paragraph, paragraphIndex) => {
    if (paragraphIndex) text += '\n';
    for (const run of Array.from(paragraph.getElementsByTagNameNS(W, 'r'))) {
      const properties = Array.from(run.children).find(node => node.localName === 'rPr');
      const prop = (name: string) => properties ? Array.from(properties.children).find(node => node.localName === name) : undefined;
      const enabled = (name: string) => { const item = prop(name); return !!item && !['0', 'false', 'off'].includes(attr(item, 'val')); };
      const style: FormatSpan['style'] = {};
      if (enabled('b')) style.fontWeight = 'bold';
      if (enabled('i')) style.fontStyle = 'italic';
      const color = prop('color');
      if (/^[0-9a-f]{6}$/i.test(attr(color, 'val'))) style.color = `#${attr(color, 'val')}`;
      const highlight = attr(prop('highlight'), 'val');
      if (colors[highlight]) style.backgroundColor = colors[highlight];
      if (prop('rStyle') || attr(color, 'themeColor') || (highlight && highlight !== 'none' && !colors[highlight])) unsupported = true;
      const start = text.length;
      for (const item of Array.from(run.children)) {
        if (item.namespaceURI !== W) continue;
        if (item.localName === 't') text += item.textContent || '';
        else if (item.localName === 'tab') text += '\t';
        else if (item.localName === 'br' || item.localName === 'cr') text += '\n';
      }
      if (text.length > start && Object.keys(style).length) spans.push({ start, end: text.length, style });
    }
  });
  return { text, spans, unsupported };
}

/**
 * .docx에서 문단 텍스트만 꺼낸다. 표·이미지·머리말은 무시한다 —
 * 낭독에 필요한 건 문단 순서와 줄바꿈뿐이다.
 */
export async function readDocx(file: File | Blob): Promise<string> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());

  const document = zip.file('word/document.xml');
  if (!document) throw new Error('워드 문서의 본문을 찾지 못했습니다.');

  const xml = await document.async('string');

  const paragraphs = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];

  return paragraphs
    .map((paragraph) => {
      const runs = paragraph.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) ?? [];
      const text = runs
        .map((run) => run.replace(/<[^>]+>/g, ''))
        .join('');
      return unescapeXml(text).trim();
    })
    .join('\n');
}

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');   // 앰퍼샌드는 마지막에 — 먼저 풀면 이중 이스케이프가 깨진다
}
