import { defineConfig } from 'drizzle-kit';

// Only used to generate SQL migrations from the schema. The apps never load this file.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
