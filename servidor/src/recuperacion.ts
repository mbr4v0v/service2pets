// Recuperar una contraseña olvidada con un enlace de un solo uso, que crea el administrador y dura una hora.
import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { transaccion, type Consultable } from './bd.ts';
import { cifrar } from './contrasenas.ts';
import { apagarProveedor } from './disponibilidad.ts';
import { ErrorApi } from './errores.ts';
import { limpiarIntentos } from './limiteIntentos.ts';

const MINUTOS = 60;
const hash = (token: string) => createHash('sha256').update(token).digest();
// La misma respuesta si no existe, ya se usó o venció.
const enlaceInvalido = () => new ErrorApi(409, 'enlace_invalido', 'Este enlace ya se usó o venció. Pide uno nuevo a quien administra.');

/** Crea el enlace de esa persona y anula el anterior. El token solo se conoce aquí: no se puede volver a consultar. */
export async function crearRecuperacion(bd: Consultable, usuarioId: string): Promise<{ token: string; expiraEn: Date }> {
  const token = randomBytes(32).toString('base64url');
  const { rows } = await bd.query<{ expiraEn: Date }>(
    `insert into recuperaciones (usuario_id, token_hash, expira_en) values ($1, $2, ahora() + make_interval(mins => $3))
     on conflict (usuario_id) do update set token_hash = excluded.token_hash, expira_en = excluded.expira_en returning expira_en as "expiraEn"`,
    [usuarioId, hash(token), MINUTOS]);
  return { token, expiraEn: rows[0]!.expiraEn };
}

export async function anularRecuperacion(bd: Consultable, usuarioId: string): Promise<void> {
  await bd.query('delete from recuperaciones where usuario_id = $1', [usuarioId]);
}

/** Pone la contraseña nueva, gasta el enlace y cierra todas las sesiones de esa cuenta. */
export async function usarRecuperacion(pool: pg.Pool, token: string, nueva: string): Promise<void> {
  const huella = hash(token);
  // Se mira antes de cifrar, que es costoso.
  if (!(await pool.query('select 1 from recuperaciones where token_hash = $1 and expira_en > ahora()', [huella])).rowCount) throw enlaceInvalido();
  const nuevoHash = await cifrar(nueva);
  await transaccion(pool, async (c) => {
    // De dos usos a la vez, solo uno borra la fila.
    const { rows } = await c.query<{ id: string }>(
      'delete from recuperaciones where token_hash = $1 and expira_en > ahora() returning usuario_id as id', [huella]);
    const id = rows[0]?.id;
    if (!id) throw enlaceInvalido();
    const { rows: [u] } = await c.query<{ correo: string }>('update usuarios set contrasena_hash = $2 where id = $1 returning correo', [id, nuevoHash]);
    await c.query('delete from sesiones where usuario_id = $1', [id]);
    await limpiarIntentos(c, u!.correo);
    // Sin sesiones, el proveedor deja de estar disponible y se borra su posición (M4, T9).
    const { rows: [p] } = await c.query<{ id: string }>('select id from proveedores where usuario_id = $1', [id]);
    if (p) await apagarProveedor(c, p.id, true);
  });
}
