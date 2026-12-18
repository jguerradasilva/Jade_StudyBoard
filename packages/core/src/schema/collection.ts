import { z } from 'zod';

import { LIMITS, nonBlankString, timestampSchema } from './common';
import { collectionIdSchema } from './ids';
import { generationProfileSchema } from './profile';

const collectionShape = {
  id: collectionIdSchema,
  name: nonBlankString(LIMITS.maxCollectionNameLength),
  generationProfile: generationProfileSchema,
};

/** A collection as stored on the device. */
export const collectionSchema = z.object({
  ...collectionShape,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable(),
});

/** A collection inside an export file, exactly as in the brief. */
export const exportCollectionSchema = z.object(collectionShape);

export type Collection = z.infer<typeof collectionSchema>;
export type ExportCollection = z.infer<typeof exportCollectionSchema>;
