import { EXTRACT_SCRIPT_SOURCE } from './extract-script.generated';
import { CAPTURE_LIMITS } from './payload';

/**
 * The JavaScript expression a host evaluates in each frame of the capture browser. Its value is
 * the frame extraction, which the host passes, unread, to `assembleCapture`.
 */
export function buildExtractExpression(): string {
  const options = {
    maxBlocks: CAPTURE_LIMITS.maxBlocks,
    maxChars: CAPTURE_LIMITS.maxCharsPerFrame,
    maxImages: CAPTURE_LIMITS.maxImagesPerFrame,
    maxFrames: CAPTURE_LIMITS.maxChildFrames,
    maxAttributeTexts: CAPTURE_LIMITS.maxAttributeTexts,
    maxSrcLength: CAPTURE_LIMITS.maxSrcLength,
  };
  return `(${EXTRACT_SCRIPT_SOURCE})(${JSON.stringify(options)})`;
}
