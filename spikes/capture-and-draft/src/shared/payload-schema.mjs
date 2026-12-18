// Validation of what the extraction script returns. The script runs inside a third-party page,
// so its result is untrusted: the page can tamper with built-ins the script relies on.
import { z } from 'zod';

const ROLES = ['main', 'navigation', 'aside', 'footer', 'header', 'other'];
const HIDDEN_REASONS = [
  'display-none',
  'content-visibility',
  'opacity-zero',
  'details-closed',
  'backface',
  'collapsed',
  'offscreen',
  'visibility-hidden',
];

const finite = z.number().refine(Number.isFinite);
const rectSchema = z.strictObject({ x: finite, y: finite, width: finite, height: finite });
const urlText = z.string().max(3_000_000);

export const blockSchema = z.strictObject({
  kind: z.enum(['text', 'heading', 'list-item', 'row']),
  tag: z.string().max(60),
  role: z.enum(ROLES),
  hidden: z.boolean(),
  hiddenReason: z.enum(HIDDEN_REASONS).nullable(),
  heading: z.string().max(300).nullable(),
  level: z.number().int().min(1).max(6).nullable(),
  text: z.string().min(1).max(1_500_000),
});

export const imageSchema = z.strictObject({
  kind: z.enum(['img', 'svg', 'canvas', 'video']),
  src: urlText.nullable(),
  alt: z.string().max(1000).nullable(),
  naturalWidth: finite.nullable(),
  naturalHeight: finite.nullable(),
  rect: rectSchema,
  hidden: z.boolean(),
  hiddenReason: z.enum(HIDDEN_REASONS).nullable(),
  role: z.enum(ROLES),
  heading: z.string().max(300).nullable(),
  afterBlock: z.number().int().min(0),
  lazy: z.boolean(),
});

export const frameExtractionSchema = z
  .strictObject({
    version: z.literal(1),
    url: z.string().max(8000),
    title: z.string().max(2000),
    lang: z.string().max(60).nullable(),
    isTopFrame: z.boolean(),
    viewport: z.strictObject({
      width: finite,
      height: finite,
      scrollX: finite,
      scrollY: finite,
      scrollWidth: finite,
      scrollHeight: finite,
      devicePixelRatio: finite,
    }),
    blocks: z.array(blockSchema).max(4000),
    images: z.array(imageSchema).max(300),
    frames: z
      .array(
        z.strictObject({
          src: z.string().max(8000).nullable(),
          title: z.string().max(500).nullable(),
          rect: rectSchema,
          hidden: z.boolean(),
          sameOrigin: z.boolean(),
        }),
      )
      .max(100),
    attributeTexts: z
      .array(
        z.strictObject({
          tag: z.string().max(60),
          attribute: z.string().max(200),
          value: z.string().max(2000),
        }),
      )
      .max(50),
    stats: z.strictObject({
      blocks: z.number().int().min(0),
      chars: z.number().int().min(0),
      hiddenChars: z.number().int().min(0),
      images: z.number().int().min(0),
      frames: z.number().int().min(0),
      truncated: z.boolean(),
      durationMs: finite,
    }),
  })
  .refine((value) => value.blocks.reduce((sum, block) => sum + block.text.length, 0) <= 1_500_000, {
    message: 'captured text is larger than the limit',
  });

/** Returns { ok: true, value } or { ok: false, error } with a short, loggable reason. */
export function parseFrameExtraction(raw) {
  const result = frameExtractionSchema.safeParse(raw);
  if (result.success) return { ok: true, value: result.data };
  const first = result.error.issues[0];
  const where = first && first.path.length > 0 ? first.path.join('.') : '(root)';
  return {
    ok: false,
    error: `invalid payload at ${where}: ${first ? first.message : 'unknown'} (${String(result.error.issues.length)} issue(s))`,
  };
}
