import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://autoshop:autoshop_dev@localhost:5432/autoshop',
});

export const db = drizzle(pool, { schema });
export { schema };
