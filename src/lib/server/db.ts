import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';

let cachedPool: Pool | null = null;

function getPool(): Pool {
  if (cachedPool) return cachedPool;

  const url = process.env.POSTGRES_URL || process.env.DATABASE_URL;
  if (!url) {
    throw new Error('POSTGRES_URL/DATABASE_URL tidak diset.');
  }

  // `sslmode` di connection string menimpa opsi `ssl` eksplisit di pg
  // (require dianggap verify-full) sehingga rantai sertifikat pooler
  // Supabase ditolak; hapus param itu agar opsi `ssl` di bawah yang berlaku.
  const parsed = new URL(url);
  parsed.searchParams.delete('sslmode');
  const cleanUrl = parsed.toString();

  const hostname = new URL(url).hostname;
  const isLocalHost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]';

  cachedPool = new Pool({
    connectionString: cleanUrl,
    // Pooler Supabase mewajibkan SSL (sslmode=require); Postgres lokal tidak.
    ssl: isLocalHost ? false : { rejectUnauthorized: false },
    // Pooler Supabase mode transaksi: koneksi kecil sesuai untuk serverless.
    max: 2,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
    query_timeout: 15_000,
    application_name: 'naranusa-api-fase1',
  });

  return cachedPool;
}

export function getSchema(): string {
  const s = process.env.DB_SCHEMA;
  // Default produksi 'naranusa'; staging eksplisit lewat env.
  const schema = (s && s.trim()) || 'naranusa';
  // Validasi ringan: hanya identifier sederhana yang boleh.
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) {
    throw new Error('DB_SCHEMA tidak valid.');
  }
  return schema;
}

// Quote identifier dengan aman (validasi sudah di getSchema()).
function q(ident: string): string {
  return '"' + ident.replace(/"/g, '""') + '"';
}

/**
 * Semua query memakai parameter $1, $2, dst. Nama skema disisipkan dari
 * DB_SCHEMA yang sudah divalidasi — bukan dari input user.
 * Skema di-set lokal per sesi via search_path agar tidak perlu prefix
 * tabel di setiap query.
 */
async function withClient<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const schema = getSchema();
    await client.query(`SET search_path TO ${q(schema)}`);
    return await fn(client);
  } finally {
    client.release();
  }
}

export async function query<R extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<QueryResult<R>> {
  return withClient((c) => c.query<R>(sql, params));
}

export async function withTransaction<T>(
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
  return withClient(async (client) => {
    try {
      await client.query('BEGIN');
      const res = await fn(client);
      await client.query('COMMIT');
      return res;
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // diabaikan; error asli yang dilaporkan
      }
      throw e;
    }
  });
}
