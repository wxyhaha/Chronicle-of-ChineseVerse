import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERAS } from '../src/data/eras.ts';
import { EARLY_NODES } from '../src/data/nodes/early.ts';
import { MIDDLE_NODES } from '../src/data/nodes/middle.ts';
import { LATE_NODES } from '../src/data/nodes/late.ts';
import { RECITATION_MANIFEST } from '../src/data/recitationManifest.ts';
import { NARRATIVE_AUDIO_MANIFEST } from '../src/data/narrativeAudioManifest.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');

const nodes = [...EARLY_NODES, ...MIDDLE_NODES, ...LATE_NODES].sort((a, b) => a.order - b.order);
const eraIds = new Set(ERAS.map((e) => e.id));
const nodeIds = new Set();
const poemIds = new Set();

const errors = [];
const warnings = [];

function checkPublicFile(relUrl, label) {
  if (!relUrl || typeof relUrl !== 'string') {
    errors.push(`${label}: missing URL`);
    return;
  }
  if (/^(https?:)?\/\//i.test(relUrl)) return;
  const fullPath = path.join(publicDir, relUrl.replace(/^\//, ''));
  if (!fs.existsSync(fullPath)) {
    errors.push(`${label}: file not found -> public${relUrl}`);
  }
}

function checkTimings(timings, expectedLen, label) {
  if (!Array.isArray(timings)) {
    errors.push(`${label}: timings is not an array`);
    return;
  }
  if (timings.length !== expectedLen) {
    errors.push(`${label}: timings length (${timings.length}) !== expected (${expectedLen})`);
  }
  let prevStart = -1;
  timings.forEach((seg, idx) => {
    if (
      typeof seg.startSec !== 'number' ||
      typeof seg.endSec !== 'number' ||
      !Number.isFinite(seg.startSec) ||
      !Number.isFinite(seg.endSec)
    ) {
      errors.push(`${label}: timing[${idx}] has non-finite values`);
      return;
    }
    if (seg.startSec < 0 || seg.endSec < seg.startSec) {
      errors.push(`${label}: timing[${idx}] invalid range (${seg.startSec}..${seg.endSec})`);
    }
    if (seg.startSec < prevStart) {
      errors.push(`${label}: timing[${idx}] startSec (${seg.startSec}) < previous (${prevStart})`);
    }
    prevStart = seg.startSec;
  });
}

// Check era scene images
for (const era of ERAS) {
  checkPublicFile(`/images/scenes/${era.id}.webp`, `era:${era.id}`);
}

// Check nodes & poems
let totalPoems = 0;
for (const node of nodes) {
  if (nodeIds.has(node.id)) {
    errors.push(`duplicate node id: ${node.id}`);
  }
  nodeIds.add(node.id);

  if (!eraIds.has(node.eraId)) {
    errors.push(`node:${node.id} references unknown eraId: ${node.eraId}`);
  }

  const narr = NARRATIVE_AUDIO_MANIFEST[node.id];
  if (!narr) {
    warnings.push(`node:${node.id} has no narrative audio entry`);
  } else {
    checkPublicFile(narr.audioUrl, `narrative:${node.id}`);
    checkTimings(narr.timings, node.narrative.length, `narrative:${node.id}`);
  }

  for (const poem of node.poems) {
    totalPoems++;
    if (poemIds.has(poem.id)) {
      errors.push(`duplicate poem id: ${poem.id}`);
    }
    poemIds.add(poem.id);

    checkPublicFile(`/images/poems/${poem.id}.webp`, `poem-scene:${poem.id}`);

    const rec = RECITATION_MANIFEST[poem.id];
    if (!rec) {
      warnings.push(`poem:${poem.id} has no recitation audio entry`);
    } else {
      checkPublicFile(rec.audioUrl, `recitation:${poem.id}`);
      checkTimings(rec.timings, poem.lines.length, `recitation:${poem.id}`);
    }
  }
}

// Check orphan manifest keys
for (const id of Object.keys(NARRATIVE_AUDIO_MANIFEST)) {
  if (!nodeIds.has(id)) {
    warnings.push(`orphan narrative manifest key: ${id}`);
  }
}
for (const id of Object.keys(RECITATION_MANIFEST)) {
  if (!poemIds.has(id)) {
    warnings.push(`orphan recitation manifest key: ${id}`);
  }
}

// Check node & poem scene image overrides referenced in src/data/index.ts
const indexSrc = fs.readFileSync(path.join(rootDir, 'src/data/index.ts'), 'utf8');
for (const match of indexSrc.matchAll(/['"](\/images\/scenes\/[^'"]+)['"]/g)) {
  checkPublicFile(match[1], `scene-ref:${match[1]}`);
}
for (const match of indexSrc.matchAll(/['"](\/images\/poems\/[^'"]+\.webp)['"]/g)) {
  checkPublicFile(match[1], `poem-scene-ref:${match[1]}`);
}

console.log(
  `Verified ${ERAS.length} eras, ${nodes.length} nodes, ${totalPoems} poems ` +
    `(${Object.keys(NARRATIVE_AUDIO_MANIFEST).length} narratives, ${Object.keys(RECITATION_MANIFEST).length} recitations).`,
);

if (warnings.length > 0) {
  console.warn(`Warnings (${warnings.length}):`);
  for (const w of warnings) console.warn(`  - ${w}`);
}

if (errors.length > 0) {
  console.error(`Errors (${errors.length}):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log('All data and asset checks passed.');
