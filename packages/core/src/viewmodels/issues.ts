import type { z } from 'zod';

/** The problems of a value that broke a rule, as sentences: "options.1.text: must not be blank". */
export function describeIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const where = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    return `${where}${issue.message}`;
  });
}
