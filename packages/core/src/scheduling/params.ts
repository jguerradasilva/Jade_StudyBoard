import { z } from 'zod';

/** A learning step such as `10m`, `2h` or `1d`. */
const stepSchema = z.string().regex(/^[1-9][0-9]{0,3}[mhd]$/, {
  error: 'A step is a number and a unit, like 10m, 2h or 1d',
});

/** Number of weights of the FSRS-6 model. */
export const FSRS6_WEIGHT_COUNT = 21;

/**
 * Everything that decides a schedule. Two devices with the same parameters and the same review
 * logs compute the same card state, so the parameters are stored in the database and synced
 * (ADR 003, ADR 005). Fuzz is not a parameter: it is always off.
 */
export const schedulingParamsSchema = z.strictObject({
  model: z.literal('FSRS-6'),
  /** The chance of recalling a card that the schedule aims for. */
  desiredRetention: z.number().min(0.7).max(0.97),
  /** Longest interval, in days. */
  maximumInterval: z.number().int().min(1).max(36500),
  learningSteps: z.array(stepSchema).max(8),
  relearningSteps: z.array(stepSchema).max(8),
  weights: z.array(z.number()).length(FSRS6_WEIGHT_COUNT),
});

export type SchedulingParams = z.infer<typeof schedulingParamsSchema>;

/**
 * The defaults of the app. The weights are the FSRS-6 defaults of `ts-fsrs` 6.0, copied here so
 * that an upgrade of the library cannot change schedules without a change in this file.
 */
export const DEFAULT_SCHEDULING_PARAMS: SchedulingParams = {
  model: 'FSRS-6',
  desiredRetention: 0.9,
  maximumInterval: 36500,
  learningSteps: ['1m', '10m'],
  relearningSteps: ['10m'],
  weights: [
    0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
    0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
  ],
};

/** Key of the parameters in the `settings` table. */
export const SCHEDULING_PARAMS_KEY = 'scheduling.params';
