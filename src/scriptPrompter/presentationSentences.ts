import { splitSentences, type Sentence } from '../prompter/lib/splitSentences';

const korean = /[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]/g;

/** 원고는 보존하고 발표와 낭독에서만 한국어를 제외한다. */
export function presentationSentences(text: string): Sentence[] {
  return splitSentences(text, { readMode: 'raw' }).sentences.flatMap(sentence => {
    const cleaned = sentence.text.replace(korean, '').trim();
    if (/[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]/.test(sentence.text) && !/\p{L}/u.test(cleaned)) return [];
    if (!/[\p{L}\p{N}]/u.test(cleaned)) return [];
    return [{ ...sentence, text: cleaned }];
  }).map((sentence, index) => ({ ...sentence, index }));
}
