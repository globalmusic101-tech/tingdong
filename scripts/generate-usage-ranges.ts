import { writeFileSync } from 'node:fs';
import { bibleBooks, chapterFor, partition } from '../src/bible/model';

const ranges = new Set<string>();
for (const book of bibleBooks) {
  for (const chapter of book.chapters) {
    const data = chapterFor(book.id, chapter.chapter);
    for (const mode of ['story', 'five'] as const) {
      for (const p of partition(data, mode)) ranges.add(`${book.id}:${chapter.chapter}:${p.start}-${p.end}`);
    }
  }
}
writeFileSync('server/usage-ranges.json', JSON.stringify([...ranges].sort()));
