import { describe, expect, it } from 'vitest';
import { splitSentences } from '../splitSentences';
import { bracketNotes } from '../bracketNotes';

describe('읽기 연습의 대괄호 줄', () => {
  it('모든 읽기 방식에서 완전한 대괄호 줄을 건너뛰며 뒤의 원문 위치를 보존한다', () => {
    const raw = ' [中文内容] \r\n[Please skip this sentence.]\r\n[]\r\n[[内容]]\r\n你好世界。';
    for (const readMode of ['raw', 'chinese', 'chinese-english'] as const) {
      const result = splitSentences(raw, { readMode, skipBracketedLines: true });
      expect(result.sentences.map(sentence => sentence.text)).toEqual(['你好世界。']);
      expect(result.skippedLines).toBe(4);
      expect(raw.slice(result.sentences[0].sourceStart, result.sentences[0].sourceEnd).trim()).toBe('你好世界。');
    }
  });
  it('다른 화면과 부분 괄호 및 여러 줄 미완성 괄호는 기존처럼 처리한다', () => {
    expect(splitSentences('[你好世界。]', { readMode: 'raw' }).sentences.length).toBeGreaterThan(0);
    const result = splitSentences('正文 [注释]\n[未完成\n接下来。', { readMode: 'raw', skipBracketedLines: true });
    expect(result.sentences.map(sentence => sentence.text)).toEqual(['正文 [注释]', '[未完成', '接下来。']);
  });
  it('읽지 않는 줄을 처음, 문장 사이, 마지막의 원래 순서대로 배치한다', () => {
    const raw = '[처음]\n你好。\n[하나]\n[둘]\n世界。\n[마지막]';
    const sentences = splitSentences(raw, { readMode: 'raw', skipBracketedLines: true }).sentences;
    expect(bracketNotes(raw, sentences).map(group => group.map(note => note.text))).toEqual([['[처음]'], ['[하나]', '[둘]'], ['[마지막]']]);
    expect(sentences.map(sentence => sentence.text)).toEqual(['你好。', '世界。']);
  });
});
