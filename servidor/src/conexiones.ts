// Registro de IP por 30 días. Solo estos datos: ni cabeceras, ni cuerpo, ni cookies, ni lo que sigue al `?`.
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { usuarioDeSesion } from './sesiones.ts';

export async function anotarConexion(pool: pg.Pool, req: FastifyRequest, estado: number): Promise<void> {
  const ruta = req.url.split('?')[0]!;
  if (req.method === 'GET' && ruta === '/api/salud') return;
  // Las rutas sin sesión obligatoria no cargan el usuario: se busca aquí.
  const usuarioId = req.usuario?.id ?? (await usuarioDeSesion(pool, req))?.id ?? null;
  await pool.query('insert into conexiones (ip, metodo, ruta, estado, usuario_id) values ($1, $2, $3, $4, $5)',
    [req.ipCliente, req.method, ruta.slice(0, 200), estado, usuarioId]);
}
