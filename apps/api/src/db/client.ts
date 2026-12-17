import postgres from "postgres";

export type Sql = postgres.Sql;
/** Either the pool or a transaction: anything that can run a tagged query. */
export type Queryable = postgres.Sql | postgres.TransactionSql;

export function createSql(url: string): Sql {
  return postgres(url, {
    max: 10,
    onnotice: () => {},
    // Return timestamps as JS Dates and bigints as numbers for counts.
    types: { bigint: postgres.BigInt },
  });
}
