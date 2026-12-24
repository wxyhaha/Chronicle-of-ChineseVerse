import assert from 'node:assert/strict';
import test from 'node:test';
import { splitLineByAnnotations } from '../src/utils/annotations.ts';
import { formatHashRoute, parseHashRoute } from '../src/utils/hashRoute.ts';
import { computeWeightedRevealedChars } from '../src/utils/narrativeSync.ts';
import {
  collectAllAssetUrls,
  collectNodeAssetUrls,
  collectSceneImageUrls,
} from '../src/utils/assetPreloader.ts';

test('splitLineByAnnotations: returns single plain segment when annotations missing or empty', () => {
  assert.deepEqual(splitLineByAnnotations('床前明月光', undefined), [{ text: '床前明月光' }]);
  assert.deepEqual(splitLineByAnnotations('床前明月光', []), [{ text: '床前明月光' }]);
});

test('splitLineByAnnotations: matches longest term first without overlapping', () => {
  const result = splitLineByAnnotations('长安一片月，万户捣衣声', [
    { term: '长安', note: '唐代都城' },
    { term: '长安一', note: '更长词条优先' },
    { term: '月', note: '秋月' },
    { term: '捣衣', note: '砧声' },
  ]);
  assert.deepEqual(
    result.map((seg) => ({ text: seg.text, hasAnnot: Boolean(seg.annotation) })),
    [
      { text: '长安一', hasAnnot: true },
      { text: '片', hasAnnot: false },
      { text: '月', hasAnnot: true },
      { text: '，万户', hasAnnot: false },
      { text: '捣衣', hasAnnot: true },
      { text: '声', hasAnnot: false },
    ],
  );
});

test('splitLineByAnnotations: matches repeated occurrences and skips blank terms', () => {
  const result = splitLineByAnnotations('春风又绿江南岸，春风不度玉门关', [
    { term: '   ', note: 'ignored' },
    { term: '春风', note: '比喻和风或恩泽' },
  ]);
  assert.equal(result.filter((s) => s.annotation?.term === '春风').length, 2);
});

test('hashRoute: parses valid node and poem routes', () => {
  assert.deepEqual(parseHashRoute('#/sui-tang-libai'), { nodeId: 'sui-tang-libai' });
  assert.deepEqual(parseHashRoute('#/sui-tang-libai/li-bai-jiang-jin-jiu'), {
    nodeId: 'sui-tang-libai',
    poemId: 'li-bai-jiang-jin-jiu',
  });
  assert.deepEqual(parseHashRoute('#sui-tang-libai/poem%201'), {
    nodeId: 'sui-tang-libai',
    poemId: 'poem 1',
  });
});

test('hashRoute: returns null for empty or slash-only hashes', () => {
  assert.equal(parseHashRoute(''), null);
  assert.equal(parseHashRoute('#'), null);
  assert.equal(parseHashRoute('#/'), null);
  assert.equal(parseHashRoute('#///'), null);
});

test('hashRoute: formats canonical routes', () => {
  assert.equal(formatHashRoute('pre-qin-shijing'), '#/pre-qin-shijing');
  assert.equal(
    formatHashRoute('pre-qin-shijing', 'shijing-guanju'),
    '#/pre-qin-shijing/shijing-guanju',
  );
});

test('computeWeightedRevealedChars: aligns unequal paragraphs exactly', () => {
  const paragraphs = [
    Array.from('一二三四五六七八九十'), // 10 chars
    Array.from('甲乙丙'), // 3 chars
  ];
  // Start of paragraph 0
  assert.equal(computeWeightedRevealedChars(paragraphs, 0, 0), 0);
  // End of paragraph 0 = 10 chars exactly
  assert.equal(computeWeightedRevealedChars(paragraphs, 0, 1), 10);
  // Start of paragraph 1 = still 10 chars (no overshoot into paragraph 1)
  assert.equal(computeWeightedRevealedChars(paragraphs, 1, 0), 10);
  // End of paragraph 1 = 13 chars
  assert.equal(computeWeightedRevealedChars(paragraphs, 1, 1), 13);
});

test('computeWeightedRevealedChars: gives punctuation pauses higher weight', () => {
  // With strong pause '。' at the end, midpoint time should reveal more than half the plain chars
  const paragraphs = [Array.from('春眠不觉晓。')]; // weights: 1+1+1+1+1+3.2 = 8.2
  const half = computeWeightedRevealedChars(paragraphs, 0, 0.5); // target = 4.1 -> index 5
  assert.equal(half, 5);
});

test('computeWeightedRevealedChars: handles fallback without paragraph timings and edge bounds', () => {
  const paragraphs = [Array.from('山水'), Array.from('诗心')];
  assert.equal(computeWeightedRevealedChars([], 0, 0.5), 0);
  assert.equal(computeWeightedRevealedChars(paragraphs, -1, 0), 0);
  assert.equal(computeWeightedRevealedChars(paragraphs, -1, 0.5), 2);
  assert.equal(computeWeightedRevealedChars(paragraphs, -1, 1), 4);
  assert.equal(computeWeightedRevealedChars(paragraphs, 5, 1), 4);
});

test('assetPreloader URL collectors: deduplicate and include images, narratives, and poems', () => {
  const sampleNodes = [
    {
      backgroundImageUrl: '/images/scenes/pre-qin.webp',
      narrativeAudioUrl: '/audio/narratives/a.mp3',
      poems: [
        { audioUrl: '/audio/recitations/p1.mp3', backgroundImageUrl: '/images/poems/p1.webp' },
        { audioUrl: '/audio/recitations/p2.mp3', backgroundImageUrl: '/images/poems/p1.webp' },
        { audioUrl: undefined, backgroundImageUrl: undefined },
      ],
    },
    {
      backgroundImageUrl: '/images/scenes/pre-qin.webp',
      narrativeAudioUrl: '/audio/narratives/b.mp3',
      poems: [{ audioUrl: '/audio/recitations/p2.mp3', backgroundImageUrl: '/images/poems/p2.webp' }],
    },
  ];
  assert.deepEqual(collectSceneImageUrls(sampleNodes), ['/images/scenes/pre-qin.webp']);
  assert.deepEqual(collectNodeAssetUrls(sampleNodes[0]), [
    '/images/scenes/pre-qin.webp',
    '/audio/narratives/a.mp3',
    '/audio/recitations/p1.mp3',
    '/images/poems/p1.webp',
    '/audio/recitations/p2.mp3',
  ]);
  assert.deepEqual(collectAllAssetUrls(sampleNodes), [
    '/images/scenes/pre-qin.webp',
    '/audio/narratives/a.mp3',
    '/audio/recitations/p1.mp3',
    '/images/poems/p1.webp',
    '/audio/recitations/p2.mp3',
    '/audio/narratives/b.mp3',
    '/images/poems/p2.webp',
  ]);
});
