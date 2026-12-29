import type pg from 'pg';
import { transaccion } from './bd.ts';
import type { Consultable } from './bd.ts';
import { ErrorApi } from './errores.ts';

const MAX_FALLOS = 10;

/**
 * Anota un intento de comprobar una contraseña, o responde 429 si ya hubo demasiados en 15 minutos. Se anota antes de
 * comprobarla, para que los envíos simultáneos no eludan el límite. Lo comparten el inicio de sesión y el cambio de contraseña.
 */
export async function anotarIntento(pool: pg.Pool, correo: string): Promise<void> {
  await transaccion(pool, async (c) => {
    await c.query('select pg_advisory_xact_lock(hashtext($1))', [correo]);
    await c.query(`delete from intentos_acceso where correo = $1 and momento < now() - interval '15 minutes'`, [correo]);
    const { rows } = await c.query<{ fallos: number }>('select count(*)::int as fallos from intentos_acceso where correo = $1', [correo]);
    if (rows[0]!.fallos >= MAX_FALLOS) {
      throw new ErrorApi(429, 'demasiados_intentos', 'Hubo demasiados intentos. Espera 15 minutos y vuelve a probar.');
    }
    await c.query('insert into intentos_acceso (correo) values ($1)', [correo]);
  });
}

/** Un acierto limpia los intentos de ese correo. */
export async function limpiarIntentos(bd: Consultable, correo: string): Promise<void> {
  await bd.query(`delete from intentos_acceso where correo = $1 or momento < now() - interval '15 minutes'`, [correo]);
}
