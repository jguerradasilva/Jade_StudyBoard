/** A write named a record that does not exist or was deleted. */
export class RecordNotFoundError extends Error {
  readonly table: string;
  readonly id: string;

  constructor(table: string, id: string) {
    super(`No ${table} record with id ${id}.`);
    this.name = 'RecordNotFoundError';
    this.table = table;
    this.id = id;
  }
}
