import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STUDY, loadStudy, saveStudy, validateStudy, STUDY_KEY } from '../storage';
import { chapterFor, partition, selectionForPassageId, sentencesFor, storyPassages, fivePassages, passagesForAllBooks } from '../model';
afterEach(() => vi.unstubAllGlobals());
describe('Bible progress storage', () => {
  it('uses the requested playback defaults on first entry', () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    expect(loadStudy().data.settings).toMatchObject({ engine: 'edge', rate: 1, repeats: 1, gapMs: 0 });
  });
  it('round trips settings, position, mode and completion without touching legacy keys', () => {
    const memory = new Map([['prompter.script', '保留'], ['prompter.settings', '{"muted":true}']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k), setItem: (k: string, v: string) => memory.set(k, v) });
    const data = { ...DEFAULT_STUDY, mode: 'five' as const, passageId: fivePassages[1].id, sentenceId: '7:0',
      completed: [storyPassages[0].id], settings: { pinyin: false, meanings: true, rate: 0.75, repeats: 5, gapMs: 2000, engine: 'edge' as const, gender: 'female' as const, tone: 'news' as const, primaryLanguage: 'zh' as const, secondaryLanguages: ['ko', 'en'] as ('ko' | 'en')[], fontSize: 'medium' as const, deviceVoiceByLanguage: {} } };
    expect(saveStudy(data)).toBe(true);
    expect(loadStudy()).toEqual({ data, failed: false });
    expect(memory.get('prompter.script')).toBe('保留');
    expect(memory.get('prompter.settings')).toBe('{"muted":true}');
    expect(memory.size).toBe(3);
  });
  it('validates partial corruption and out of range values', () => {
    const data = validateStudy({ version: 1, mode: 'five', passageId: fivePassages[3].id, sentenceId: '999:9',
      settings: { rate: NaN, pinyin: 'yes', repeats: -1, gapMs: Infinity, engine: 'unknown' },
      completed: [null, 'x', storyPassages[0].id, storyPassages[0].id] });
    expect(data.sentenceId).toBe('16:0');
    expect(data.settings).toEqual(DEFAULT_STUDY.settings);
    expect(data.completed).toEqual([storyPassages[0].id]);
  });
  it('preserves a separate translation size and safely handles missing or invalid values', () => {
    for (const size of ['small', 'medium', 'large', 'xlarge']) {
      const loaded = validateStudy({ ...DEFAULT_STUDY, settings: { ...DEFAULT_STUDY.settings, fontSize: 'small', secondaryFontSize: size } });
      expect(loaded.settings.fontSize).toBe('small');
      expect(loaded.settings.secondaryFontSize).toBe(size);
      expect(validateStudy(JSON.parse(JSON.stringify(loaded))).settings.secondaryFontSize).toBe(size);
    }
    expect(validateStudy(DEFAULT_STUDY).settings.secondaryFontSize).toBeUndefined();
    expect(validateStudy({ ...DEFAULT_STUDY, settings: { ...DEFAULT_STUDY.settings, secondaryFontSize: 'invalid' } }).settings.secondaryFontSize).toBeUndefined();
  });
  it('accepts the one-time repeat setting', () => {
    const data = validateStudy({ ...DEFAULT_STUDY, settings: { ...DEFAULT_STUDY.settings, repeats: 1 } });
    expect(data.settings.repeats).toBe(1);
  });
  it('accepts the high-speed reading settings through 3x', () => {
    const data = validateStudy({ ...DEFAULT_STUDY, settings: { ...DEFAULT_STUDY.settings, rate: 3 } });
    expect(data.settings.rate).toBe(3);
  });
  it.each([['GEN', 3, 'story'], ['PSA', 23, 'five'], ['JHN', 3, 'story'], ['REV', 22, 'five']] as const)(
    'restores the last passage for %s chapter %i in %s mode', (book, chapter, mode) => {
      const memory = new Map<string, string>();
      vi.stubGlobal('localStorage', { getItem: (key: string) => memory.get(key), setItem: (key: string, value: string) => memory.set(key, value) });
      const passages = partition(chapterFor(book, chapter), mode);
      const passage = passages[passages.length - 1];
      const sentence = sentencesFor(passage)[0];
      const data = { ...DEFAULT_STUDY, mode, passageId: passage.id, sentenceId: sentence.id, completed: [passage.id] };
      expect(saveStudy(data)).toBe(true);
      const loaded = loadStudy().data;
      expect(loaded.passageId).toBe(passage.id);
      expect(loaded.sentenceId).toBe(sentence.id);
      expect(selectionForPassageId(loaded.passageId)).toEqual({ book, chapter });
      expect(loaded.completed).toEqual([passage.id]);
    },
  );
  it('safely resets an invalid passage while preserving settings and progress', () => {
    const saved = { ...DEFAULT_STUDY, passageId: 'cmn-cu89s:GEN:3:999-1000', completed: [storyPassages[0].id], settings: { ...DEFAULT_STUDY.settings, rate: 1.5 } };
    const loaded = validateStudy(saved);
    expect(loaded.passageId).toBe(DEFAULT_STUDY.passageId);
    expect(loaded.completed).toEqual(saved.completed);
    expect(loaded.settings.rate).toBe(1.5);
  });
  it('preserves completion from a book outside Mark 1', () => {
    const external = passagesForAllBooks('story').find(item => item.id.includes(':JHN:'))!;
    const data = validateStudy({ ...DEFAULT_STUDY, completed: [external.id] });
    expect(data.completed).toEqual([external.id]);
  });
  it('preserves language-specific browser voice choices and discards malformed identifiers', () => {
    const data = validateStudy({ ...DEFAULT_STUDY, settings: { ...DEFAULT_STUDY.settings,
      deviceVoiceByLanguage: { zh: 'voice://mandarin', ko: 'voice://korean', en: 'x'.repeat(513), xx: 'unknown' } } });
    expect(data.settings.deviceVoiceByLanguage).toEqual({ zh: 'voice://mandarin', ko: 'voice://korean' });
  });
  it('round trips selected browser voices per language', () => {
    const memory = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => memory.get(key), setItem: (key: string, value: string) => memory.set(key, value) });
    const data = { ...DEFAULT_STUDY, settings: { ...DEFAULT_STUDY.settings,
      deviceVoiceByLanguage: { zh: 'voice://mandarin', en: 'voice://english' } } };
    expect(saveStudy(data)).toBe(true);
    expect(loadStudy().data.settings.deviceVoiceByLanguage).toEqual(data.settings.deviceVoiceByLanguage);
  });
  it.each([null, [], 'wrong', { version: 99 }])('recovers invalid schema %j', value => {
    expect(validateStudy(value)).toEqual(DEFAULT_STUDY);
  });
  it('reports unavailable storage and malformed JSON', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{', setItem: () => { throw new Error('denied'); } });
    expect(loadStudy().failed).toBe(true);
    expect(saveStudy(DEFAULT_STUDY)).toBe(false);
    expect(STUDY_KEY).not.toMatch(/^prompter/);
  });
  it('migrates only a legacy Google engine while preserving Bible progress and study choices', () => {
    const old = {
      ...DEFAULT_STUDY,
      mode: 'five' as const,
      passageId: fivePassages[1].id,
      sentenceId: '7:0',
      completed: [storyPassages[0].id],
      learningView: 'words' as const,
      wordReviews: { 'cmn-cu89s:MRK:1:1:福音': 'again' as const },
      settings: { ...DEFAULT_STUDY.settings, pinyin: false, meanings: false, rate: 1.15, repeats: 5, gapMs: 3000, engine: 'google' },
    };
    const migrated = validateStudy(old);
    expect(migrated).toEqual({ ...old, settings: { ...old.settings, engine: 'edge' } });
  });
});

describe('Learning material migration and review state', () => {
  const id = 'cmn-cu89s:MRK:1:1:福音';
  it('loads pre-F13 progress while filling new fields without resetting old study settings', () => {
    const old = {version:1,mode:'story',passageId:storyPassages[1].id,sentenceId:'10:0',completed:[storyPassages[0].id],
      settings:{pinyin:false,rate:0.75,repeats:5,gapMs:2000,engine:'edge'}};
    const migrated = validateStudy(old);
    expect(migrated.passageId).toBe(old.passageId); expect(migrated.sentenceId).toBe('10:0');
    expect(migrated.completed).toEqual(old.completed);
    expect(migrated.settings).toEqual({...old.settings,meanings:true,gender:'female',tone:'news',primaryLanguage:'zh',secondaryLanguages:['ko','en'],fontSize:'medium',deviceVoiceByLanguage:{}});
    expect(migrated.learningView).toBe('read'); expect(migrated.wordReviews).toEqual({});
  });
  it('persists the study view, meaning visibility and self-assessed word status', () => {
    const memory = new Map<string,string>();
    vi.stubGlobal('localStorage',{getItem:(k:string)=>memory.get(k),setItem:(k:string,v:string)=>memory.set(k,v)});
    const data={...DEFAULT_STUDY,learningView:'words' as const,wordReviews:{[id]:'known' as const},settings:{...DEFAULT_STUDY.settings,meanings:false}};
    expect(saveStudy(data)).toBe(true); expect(loadStudy().data).toEqual(data);
  });
  it('drops corrupt card state without losing valid progress', () => {
    const value=validateStudy({...DEFAULT_STUDY,learningView:'invalid',wordReviews:{[id]:'again','fake':'known','cmn-cu89s:MRK:1:2:预备':'invalid'},settings:{...DEFAULT_STUDY.settings,meanings:'yes'}});
    expect(value.wordReviews).toEqual({[id]:'again'}); expect(value.learningView).toBe('read');
    expect(value.settings.meanings).toBe(true); expect(value.passageId).toBe(DEFAULT_STUDY.passageId);
  });
});
