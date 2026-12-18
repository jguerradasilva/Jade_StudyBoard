// Drafts multiple-choice cards from a capture (or from pasted text) and records what the spike
// needs to measure: validity, excerpt matches, token usage, cache reads, latency and stop reason.
//
//   node src/draft/draft.mjs --capture results/<capture-dir>
//   node src/draft/draft.mjs --paste notes.txt --count 5
//   node src/draft/draft.mjs --capture <dir> --repeat 2          second call should read the cache
//   node src/draft/draft.mjs --capture <dir> --effort low        compare low, medium and high
//   node src/draft/draft.mjs --capture <dir> --dry-run           build the request, call nothing
//
// Credentials come from the environment (ANTHROPIC_API_KEY, or the profile written by
// `ant auth login`). They are never read from a file here and never written anywhere.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { captureFromPastedText } from '../shared/linearize.mjs';
import { buildSystem, buildUserContent, PROMPT_VERSION } from './prompt.mjs';
import { checkCard, profileSchema, wireOutputSchema } from './schema.mjs';

const spikeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const CHROME_ROLES = new Set(['navigation', 'footer', 'aside', 'header']);

// US$ per million tokens: input, output, cache read. A 5-minute cache write costs 1.25x input.
const PRICES = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

function fail(message) {
  console.error(message);
  process.exit(2);
}

function readOptions() {
  const { values } = parseArgs({
    options: {
      capture: { type: 'string' },
      paste: { type: 'string' },
      profile: { type: 'string', default: path.join(spikeRoot, 'profiles/example-profile.json') },
      count: { type: 'string', default: '10' },
      options: { type: 'string' },
      focus: { type: 'string' },
      adjustment: { type: 'string' },
      model: { type: 'string', default: 'claude-sonnet-5-5' },
      effort: { type: 'string', default: 'medium' },
      'max-tokens': { type: 'string', default: '16000' },
      'max-images': { type: 'string', default: '8' },
      'no-images': { type: 'boolean', default: false },
      tiles: { type: 'boolean', default: false },
      'include-chrome': { type: 'boolean', default: false },
      'no-fallback': { type: 'boolean', default: false },
      repeat: { type: 'string', default: '1' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  if (Boolean(values.capture) === Boolean(values.paste)) {
    fail('Give exactly one of --capture <dir> or --paste <file>.');
  }
  const int = (name, min, max) => {
    const number = Number(values[name]);
    if (!Number.isInteger(number) || number < min || number > max) {
      fail(`--${name} must be a whole number from ${String(min)} to ${String(max)}.`);
    }
    return number;
  };
  if (!['low', 'medium', 'high'].includes(values.effort)) {
    fail('--effort must be low, medium or high.');
  }
  return {
    ...values,
    count: int('count', 1, 30),
    options: values.options === undefined ? undefined : int('options', 2, 5),
    maxTokens: int('max-tokens', 1000, 64000),
    maxImages: int('max-images', 0, 20),
    repeat: int('repeat', 1, 5),
  };
}

function loadImages(capture, captureDir, options) {
  if (options['no-images'] || !captureDir) return [];
  const images = [];
  const mediaType = (file) =>
    ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' })[
      path.extname(file)
    ];
  for (const image of capture.images) {
    if (images.length >= options.maxImages) break;
    if (!image.file || image.duplicateOf) continue;
    if (!options['include-chrome'] && CHROME_ROLES.has(image.role)) continue;
    images.push({
      id: image.id,
      label: image.alt ? `alt text: ${image.alt}` : '',
      inPage: true,
      mediaType: mediaType(image.file),
      base64: readFileSync(path.join(captureDir, image.file)).toString('base64'),
    });
  }
  if (options.tiles) {
    capture.tiles.forEach((tile, index) => {
      images.push({
        id: `S${String(index + 1)}`,
        label: `screenshot of the page, part ${String(index + 1)} of ${String(capture.tiles.length)}`,
        inPage: false,
        mediaType: 'image/jpeg',
        base64: readFileSync(path.join(captureDir, tile.file)).toString('base64'),
      });
    });
  }
  return images;
}

function estimateCost(model, usage) {
  const price = PRICES[model];
  if (!price) return null;
  const million = 1_000_000;
  return (
    (usage.input_tokens * price.input) / million +
    ((usage.cache_creation_input_tokens ?? 0) * price.input * 1.25) / million +
    ((usage.cache_read_input_tokens ?? 0) * price.cacheRead) / million +
    (usage.output_tokens * price.output) / million
  );
}

function renderDrafts({ cards, capture, header }) {
  const lines = [
    `# Drafts for: ${capture.title}`,
    '',
    header,
    '',
    'Rate every card by putting an x in one box. "Keep" means you would save it without editing.',
    '',
  ];
  cards.forEach((entry, index) => {
    const { card, issues, excerptFound } = entry;
    lines.push(`## Card ${String(index + 1)}`, '', '- [ ] keep  - [ ] edit  - [ ] discard', '');
    lines.push(`**Question:** ${card.question}`, '');
    for (const option of card.options ?? []) {
      const correct = (card.correctOptionIds ?? []).includes(option.id);
      lines.push(
        `- ${correct ? '**' : ''}(${option.id}) ${option.text}${correct ? '** ← correct' : ''}`,
      );
    }
    lines.push(
      '',
      `**Explanation:** ${card.explanation}`,
      '',
      `**Source:** ${card.source?.section || '(no section)'} — “${card.source?.excerpt ?? ''}”`,
      '',
      `Excerpt found in the capture: ${excerptFound ? 'yes' : 'NO'} · Checks: ${issues.length === 0 ? 'pass' : issues.join('; ')}`,
      `Tags: ${(card.tags ?? []).join(', ')}`,
      '',
      'Notes (wrong answer, contradicts the source, too easy…):',
      '',
    );
  });
  return lines.join('\n');
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function appendMetrics(file, row) {
  const columns = Object.keys(row);
  if (!existsSync(file)) appendFileSync(file, columns.join(',') + '\n');
  appendFileSync(file, columns.map((column) => csvCell(row[column])).join(',') + '\n');
}

async function main() {
  const options = readOptions();
  const captureDir = options.capture ? path.resolve(options.capture) : null;
  const capture = captureDir
    ? JSON.parse(readFileSync(path.join(captureDir, 'capture.json'), 'utf8'))
    : captureFromPastedText(readFileSync(options.paste, 'utf8'), {
        title: path.basename(options.paste),
      });
  const profile = profileSchema.parse(JSON.parse(readFileSync(options.profile, 'utf8')));
  const settings = {
    count: options.count,
    optionsPerCard: options.options ?? profile.defaultOptionsPerCard,
    focus: options.focus,
    adjustment: options.adjustment,
  };

  const images = loadImages(capture, captureDir, options);
  const system = buildSystem(profile);
  const { content, pageText } = buildUserContent({
    capture,
    images,
    includeChrome: options['include-chrome'],
    settings,
  });
  if (pageText.length < 200 && images.length === 0) {
    fail('The capture has almost no text and no images. Nothing to draft from.');
  }
  const useFallback = !options['no-fallback'];
  const request = {
    model: options.model,
    max_tokens: options.maxTokens,
    system,
    messages: [{ role: 'user', content }],
  };

  const runId = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const resultsDir = captureDir ? path.dirname(captureDir) : path.join(spikeRoot, 'results');
  const outDir = path.join(captureDir ?? path.join(resultsDir, 'pasted'), 'drafts', runId);
  mkdirSync(outDir, { recursive: true });
  console.log(
    `Model ${options.model}, effort ${options.effort}, ${String(settings.count)} cards with ` +
      `${String(settings.optionsPerCard)} options, ${String(pageText.length)} characters of page text, ` +
      `${String(images.length)} image(s), fallback ${useFallback ? 'on' : 'off'}.`,
  );

  if (options['dry-run']) {
    const stub = JSON.stringify(
      { ...request, output_config: { effort: options.effort, format: '<wire schema>' } },
      (key, value) =>
        key === 'data' && typeof value === 'string'
          ? `<${String(value.length)} base64 chars>`
          : value,
      2,
    );
    writeFileSync(path.join(outDir, 'request.json'), stub);
    console.log(`Dry run: request written to ${path.join(outDir, 'request.json')}. No API call.`);
    return;
  }

  const client = new Anthropic({ maxRetries: 0 });
  for (let run = 1; run <= options.repeat; run += 1) {
    const started = Date.now();
    let message = null;
    let error = null;
    try {
      // The refusal fallback is a beta: a model that declines hands over to another one on the
      // server. Sonnet 5.5 only accepts the "default" chain.
      message = useFallback
        ? await client.beta.messages.parse({
            ...request,
            betas: [FALLBACK_BETA],
            fallbacks: 'default',
            output_config: {
              effort: options.effort,
              format: betaZodOutputFormat(wireOutputSchema),
            },
          })
        : await client.messages.parse({
            ...request,
            output_config: { effort: options.effort, format: zodOutputFormat(wireOutputSchema) },
          });
    } catch (caught) {
      error = caught;
    }
    const latencyMs = Date.now() - started;

    const usage = message?.usage ?? {};
    const rawCards = message?.parsed_output?.cards ?? [];
    const checked = rawCards.map((card) => ({
      card,
      ...checkCard(card, { optionsPerCard: settings.optionsPerCard, capturedText: pageText }),
    }));
    const valid = checked.filter((entry) => entry.issues.length === 0).length;
    const excerptsFound = checked.filter((entry) => entry.excerptFound).length;
    const fallbackUsed = Array.isArray(usage.iterations)
      ? usage.iterations.some((iteration) => iteration.type === 'fallback_message')
      : false;
    const cost = message ? estimateCost(message.model, usage) : null;
    const errorText = error
      ? error instanceof Anthropic.APIError
        ? `HTTP ${String(error.status)}: ${error.message}`
        : error instanceof Error
          ? error.message
          : String(error)
      : '';

    const suffix = options.repeat > 1 ? `-${String(run)}` : '';
    if (message) {
      writeFileSync(path.join(outDir, `response${suffix}.json`), JSON.stringify(message, null, 2));
      writeFileSync(path.join(outDir, `cards${suffix}.json`), JSON.stringify(checked, null, 2));
      writeFileSync(
        path.join(outDir, `drafts${suffix}.md`),
        renderDrafts({
          cards: checked,
          capture,
          header: `Model ${message.model} · effort ${options.effort} · prompt ${PROMPT_VERSION} · ${String(valid)}/${String(checked.length)} cards pass the checks`,
        }),
      );
    }
    appendMetrics(path.join(resultsDir, 'metrics.csv'), {
      run_id: `${runId}${suffix}`,
      capture: captureDir ? path.basename(captureDir) : 'pasted',
      prompt_version: PROMPT_VERSION,
      model_requested: options.model,
      model_served: message?.model ?? '',
      fallback_enabled: useFallback,
      fallback_used: fallbackUsed,
      effort: options.effort,
      images: images.length,
      page_chars: pageText.length,
      cards_requested: settings.count,
      cards_returned: checked.length,
      cards_valid: valid,
      excerpts_found: excerptsFound,
      stop_reason: message?.stop_reason ?? 'error',
      refusal_category: message?.stop_details?.category ?? '',
      input_tokens: usage.input_tokens ?? '',
      cache_creation_input_tokens: usage.cache_creation_input_tokens ?? '',
      cache_read_input_tokens: usage.cache_read_input_tokens ?? '',
      output_tokens: usage.output_tokens ?? '',
      latency_ms: latencyMs,
      cost_usd: cost === null ? '' : cost.toFixed(4),
      error: errorText,
    });

    if (error) {
      console.error(`Run ${String(run)} failed after ${String(latencyMs)} ms: ${errorText}`);
      if (useFallback && error instanceof Anthropic.APIError && error.status === 400) {
        console.error(
          'If the message is about "fallbacks" or the beta, try again with --no-fallback.',
        );
      }
      process.exitCode = 1;
      continue;
    }
    console.log(
      `Run ${String(run)}: stop_reason=${message.stop_reason}, served by ${message.model}` +
        `${fallbackUsed ? ' (fallback)' : ''}, ${String(valid)}/${String(checked.length)} cards valid, ` +
        `${String(excerptsFound)}/${String(checked.length)} excerpts found, ${String(latencyMs)} ms, ` +
        `input ${String(usage.input_tokens)} + cache write ${String(usage.cache_creation_input_tokens ?? 0)} + ` +
        `cache read ${String(usage.cache_read_input_tokens ?? 0)}, output ${String(usage.output_tokens)}` +
        `${cost === null ? '' : `, about US$${cost.toFixed(4)}`}`,
    );
    if (message.stop_reason === 'refusal') {
      console.log('The model declined this content. No cards were drafted.');
    } else if (message.stop_reason === 'max_tokens') {
      console.log(
        'The answer was cut off at max_tokens. Ask for fewer cards or raise --max-tokens.',
      );
    }
    for (const [index, entry] of checked.entries()) {
      if (entry.issues.length > 0) {
        console.log(`  Card ${String(index + 1)}: ${entry.issues.join('; ')}`);
      }
    }
  }
  console.log(`Drafts in ${outDir}. Metrics appended to ${path.join(resultsDir, 'metrics.csv')}.`);
}

await main();
