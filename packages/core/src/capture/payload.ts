// What the extraction script returns for one frame. The script runs inside a third-party page,
// so its result is untrusted: the page can tamper with the built-ins the script relies on.
import { z } from 'zod';

/** Limits of one frame. The script stops at the same numbers; the schema refuses more. */
export const CAPTURE_LIMITS = {
  maxBlocks: 4000,
  maxCharsPerFrame: 1_500_000,
  maxImagesPerFrame: 300,
  maxChildFrames: 100,
  maxAttributeTexts: 50,
  maxSrcLength: 3_000_000,
  /** Limits of a whole capture, over all its frames. */
  maxFrames: 40,
  maxChars: 3_000_000,
  maxImages: 300,
} as const;

export const BLOCK_ROLES = ['main', 'navigation', 'aside', 'footer', 'header', 'other'] as const;

/** Why a piece of content was in the page but not visible. */
export const HIDDEN_REASONS = [
  'display-none',
  'content-visibility',
  'opacity-zero',
  'details-closed',
  'backface',
  'collapsed',
  'offscreen',
  'visibility-hidden',
] as const;

const finite = z.number().refine(Number.isFinite, { error: 'must be a finite number' });
const rectSchema = z.strictObject({ x: finite, y: finite, width: finite, height: finite });

export const blockSchema = z.strictObject({
  kind: z.enum(['text', 'heading', 'list-item', 'row']),
  tag: z.string().max(60),
  role: z.enum(BLOCK_ROLES),
  hidden: z.boolean(),
  hiddenReason: z.enum(HIDDEN_REASONS).nullable(),
  /** The heading this block is under. */
  heading: z.string().max(300).nullable(),
  /** Heading level, for a heading. */
  level: z.number().int().min(1).max(6).nullable(),
  text: z.string().min(1).max(CAPTURE_LIMITS.maxCharsPerFrame),
});

export const extractedImageSchema = z.strictObject({
  kind: z.enum(['img', 'svg', 'canvas', 'video']),
  src: z.string().max(CAPTURE_LIMITS.maxSrcLength).nullable(),
  alt: z.string().max(1000).nullable(),
  naturalWidth: finite.nullable(),
  naturalHeight: finite.nullable(),
  /** Position in the page, in CSS pixels from the top left of the document. */
  rect: rectSchema,
  hidden: z.boolean(),
  hiddenReason: z.enum(HIDDEN_REASONS).nullable(),
  role: z.enum(BLOCK_ROLES),
  heading: z.string().max(300).nullable(),
  /** The image comes after this many blocks of its frame. */
  afterBlock: z.number().int().min(0),
  /** The address came from a lazy-loading attribute; the image itself was not loaded. */
  lazy: z.boolean(),
});

export const attributeTextSchema = z.strictObject({
  tag: z.string().max(60),
  attribute: z.string().max(200),
  value: z.string().max(2000),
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
    blocks: z.array(blockSchema).max(CAPTURE_LIMITS.maxBlocks),
    images: z.array(extractedImageSchema).max(CAPTURE_LIMITS.maxImagesPerFrame),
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
      .max(CAPTURE_LIMITS.maxChildFrames),
    attributeTexts: z.array(attributeTextSchema).max(CAPTURE_LIMITS.maxAttributeTexts),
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
  .refine(
    (value) =>
      value.blocks.reduce((sum, block) => sum + block.text.length, 0) <=
      CAPTURE_LIMITS.maxCharsPerFrame,
    { error: 'captured text is larger than the limit' },
  );

export type Block = z.infer<typeof blockSchema>;
export type ExtractedImage = z.infer<typeof extractedImageSchema>;
export type AttributeText = z.infer<typeof attributeTextSchema>;
export type FrameExtraction = z.infer<typeof frameExtractionSchema>;

export type ParsedFrameExtraction =
  { ok: true; value: FrameExtraction } | { ok: false; error: string };

/**
 * Validates what the script returned for a frame. The error is short and safe to log: it names
 * the place and the rule, never the page content.
 */
export function parseFrameExtraction(raw: unknown): ParsedFrameExtraction {
  const result = frameExtractionSchema.safeParse(raw);
  if (result.success) return { ok: true, value: result.data };
  const first = result.error.issues[0];
  const where = first && first.path.length > 0 ? first.path.join('.') : '(root)';
  const code = first?.code ?? 'unknown';
  return {
    ok: false,
    error: `invalid payload at ${where}: ${code} (${String(result.error.issues.length)} issue(s))`,
  };
}
