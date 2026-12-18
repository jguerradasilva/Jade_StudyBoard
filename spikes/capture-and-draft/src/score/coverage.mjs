// Coverage of a capture against a gold checklist written by hand.
//
// Checklist format: one sentence per line, copied from the page. Lines starting with "#" are
// comments. Prefix a line with "[back]" when the sentence is on the hidden side of a flip card
// (or any content the page only shows after a click).
//
// Usage: node src/score/coverage.mjs <capture-dir> <checklist.txt>
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listBlocks } from '../shared/linearize.mjs';

export function normalize(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function parseChecklist(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const back = /^\[back\]/i.test(line);
      return { text: back ? line.replace(/^\[back\]\s*/i, '') : line, back };
    });
}

function trigrams(words) {
  const out = [];
  for (let index = 0; index + 2 < words.length; index += 1) {
    out.push(`${words[index]} ${words[index + 1]} ${words[index + 2]}`);
  }
  return out;
}

/**
 * A sentence is "exact" when its normalized form is in the normalized capture, "fuzzy" when at
 * least 90% of its word trigrams are, and "missing" otherwise.
 */
export function scoreCoverage(capture, checklist) {
  const entries = listBlocks(capture).map((entry) => ({
    ...entry,
    normalized: normalize(entry.block.text),
  }));
  const whole = entries.map((entry) => entry.normalized).join(' ');
  const wholeTrigrams = new Set(trigrams(whole.split(' ')));

  const lines = checklist.map((item) => {
    const wanted = normalize(item.text);
    const holder = entries.find((entry) => entry.normalized.includes(wanted));
    let status = 'missing';
    if (holder || whole.includes(wanted)) {
      status = 'exact';
    } else {
      const grams = trigrams(wanted.split(' '));
      const hits = grams.filter((gram) => wholeTrigrams.has(gram)).length;
      if (grams.length > 0 && hits / grams.length >= 0.9) status = 'fuzzy';
    }
    return {
      ...item,
      status,
      hidden: holder ? holder.block.hidden : null,
      hiddenReason: holder ? holder.block.hiddenReason : null,
      role: holder ? holder.block.role : null,
      mainFrame: holder ? holder.isMainFrame : null,
    };
  });

  const found = (list) => list.filter((line) => line.status !== 'missing').length;
  const backs = lines.filter((line) => line.back);
  return {
    lines,
    total: lines.length,
    found: found(lines),
    backTotal: backs.length,
    backFound: found(backs),
    backFlaggedHidden: backs.filter((line) => line.hidden === true).length,
  };
}

function percent(part, whole) {
  return whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(1)}%`;
}

export function formatReport(score) {
  const rows = score.lines.map((line) => {
    const flags = [line.back ? 'back' : '', line.hidden ? `hidden:${line.hiddenReason}` : '']
      .filter(Boolean)
      .join(',');
    return `${line.status.padEnd(7)} ${flags.padEnd(24)} ${line.text.slice(0, 90)}`;
  });
  rows.push(
    '',
    `Sentences: ${String(score.found)}/${String(score.total)} (${percent(score.found, score.total)})`,
    `Flip-card backs: ${String(score.backFound)}/${String(score.backTotal)} (${percent(score.backFound, score.backTotal)}), flagged hidden: ${String(score.backFlaggedHidden)}`,
  );
  return rows.join('\n');
}

function main() {
  const [captureDir, checklistFile] = process.argv.slice(2);
  if (!captureDir || !checklistFile) {
    console.error('Usage: node src/score/coverage.mjs <capture-dir> <checklist.txt>');
    process.exit(2);
  }
  const capture = JSON.parse(readFileSync(path.join(captureDir, 'capture.json'), 'utf8'));
  const score = scoreCoverage(capture, parseChecklist(readFileSync(checklistFile, 'utf8')));
  console.log(formatReport(score));

  const images = capture.images ?? [];
  const captured = images.filter((image) => image.file).length;
  console.log(`Images saved: ${String(captured)}/${String(images.length)} found in the page`);

  const resultsDir = path.resolve(captureDir, '..');
  mkdirSync(resultsDir, { recursive: true });
  const csv = path.join(resultsDir, 'coverage.csv');
  if (!existsSync(csv)) {
    appendFileSync(
      csv,
      'capture,url,sentences,found,found_pct,backs,backs_found,backs_flagged_hidden,images_found,images_saved\n',
    );
  }
  appendFileSync(
    csv,
    [
      path.basename(captureDir),
      JSON.stringify(capture.url),
      score.total,
      score.found,
      percent(score.found, score.total),
      score.backTotal,
      score.backFound,
      score.backFlaggedHidden,
      images.length,
      captured,
    ].join(',') + '\n',
  );
  console.log(`Row appended to ${csv}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
