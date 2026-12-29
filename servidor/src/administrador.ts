import type pg from 'pg';
import { transaccion } from './bd.ts';
import { cifrar } from './contrasenas.ts';
import { normalizarCorreo } from './validar.ts';

/**
 * Crea el administrador o restablece su contraseña. Si el correo ya tenía una cuenta, la convierte en
 * administradora y cierra sus sesiones, para que nadie conserve acceso por haberla registrado antes.
 */
export async function crearAdministrador(pool: pg.Pool, correo: string, contrasena: string): Promise<void> {
  if (!/^[^\s@]+@[^\s@]+$/.test(correo.trim())) throw new Error('ADMIN_CORREO no es un correo válido.');
  if (contrasena.length < 10 || contrasena.length > 128) throw new Error('ADMIN_CONTRASENA debe tener entre 10 y 128 caracteres.');
  const hash = await cifrar(contrasena);
  await transaccion(pool, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `insert into usuarios (nombre, correo, telefono, contrasena_hash, es_admin)
       values ('Administrador', $1, '+56900000000', $2, true)
       on conflict (correo) do update set contrasena_hash = excluded.contrasena_hash, es_admin = true returning id`,
      [normalizarCorreo(correo), hash]);
    await c.query('delete from sesiones where usuario_id = $1', [rows[0]!.id]);
    await c.query('delete from recuperaciones where usuario_id = $1', [rows[0]!.id]);
  });
}
