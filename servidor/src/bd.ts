import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export type Consultable = pg.Pool | pg.PoolClient;

export function conectar(base = process.env.BD_NOMBRE || 'cuidado_perros'): pg.Pool {
  const contrasena = process.env.BD_CONTRASENA;
  if (!contrasena) throw new Error('Falta BD_CONTRASENA. Revisa el archivo .env.');
  const pool = new pg.Pool({
    host: process.env.BD_HOST || '127.0.0.1',
    port: Number(process.env.BD_PUERTO || 5432),
    user: process.env.BD_USUARIO || 'cuidado',
    password: contrasena,
    database: base,
    max: 10,
  });
  // Sin este aviso, la caída de una conexión inactiva detendría el proceso.
  pool.on('error', (e) => console.error('Conexión con la base interrumpida:', e.message));
  return pool;
}

export async function transaccion<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  let rota: Error | undefined;
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch((error: Error) => { rota = error; });
    throw e;
  } finally {
    c.release(rota);
  }
}

/** Aplica las migraciones que falten. Se puede repetir y ejecutar en paralelo. */
export async function migrar(pool: pg.Pool): Promise<void> {
  const carpeta = new URL('../migraciones/', import.meta.url);
  const archivos = (await readdir(carpeta)).filter((a) => a.endsWith('.sql')).sort();
  await transaccion(pool, async (c) => {
    await c.query(`select pg_advisory_xact_lock(hashtext('migraciones'))`);
    await c.query('create table if not exists migraciones (nombre text primary key, aplicada_en timestamptz not null default now())');
    const { rows } = await c.query<{ nombre: string }>('select nombre from migraciones');
    const aplicadas = new Set(rows.map((r) => r.nombre));
    for (const archivo of archivos) {
      if (aplicadas.has(archivo)) continue;
      await c.query(await readFile(new URL(archivo, carpeta), 'utf8'));
      await c.query('insert into migraciones (nombre) values ($1)', [archivo]);
    }
  });
}
