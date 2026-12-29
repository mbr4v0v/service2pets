import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Consultable } from './bd.ts';
import { apagarProveedor } from './disponibilidad.ts';

const DIAS = 7;
const COOKIE = 'sesion';

export interface Usuario {
  id: string;
  nombre: string;
  correo: string;
  telefono: string;
  esAdmin: boolean;
  estadoProveedor: string | null;
}

const CAMPOS_USUARIO = `u.id, u.nombre, u.correo, u.telefono, u.es_admin as "esAdmin", p.estado as "estadoProveedor"`;

const hash = (token: string) => createHash('sha256').update(token).digest();

function tokenDe(req: FastifyRequest): string | undefined {
  for (const parte of (req.headers.cookie ?? '').split(';')) {
    const [nombre, ...valor] = parte.trim().split('=');
    if (nombre === COOKIE) return valor.join('=');
  }
  return undefined;
}

function ponerCookie(res: FastifyReply, valor: string, segundos: number): void {
  // Por HTTPS (a través del servicio https de Compose) la cookie solo viaja cifrada.
  const seguro = res.request.seguro ? '; Secure' : '';
  res.header('set-cookie', `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${segundos}${seguro}`);
}

export async function leerUsuario(bd: Consultable, id: string): Promise<Usuario> {
  const { rows } = await bd.query<Usuario>(
    `select ${CAMPOS_USUARIO} from usuarios u left join proveedores p on p.usuario_id = u.id where u.id = $1`, [id]);
  return rows[0]!;
}

export async function abrirSesion(bd: Consultable, usuarioId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await bd.query('delete from sesiones where expira_en < now()');
  await bd.query('insert into sesiones (token_hash, usuario_id, expira_en) values ($1, $2, now() + make_interval(days => $3))',
    [hash(token), usuarioId, DIAS]);
  return token;
}

export const entregarSesion = (res: FastifyReply, token: string) => ponerCookie(res, token, DIAS * 86400);

export async function usuarioDeSesion(bd: Consultable, req: FastifyRequest): Promise<Usuario | undefined> {
  const token = tokenDe(req);
  if (!token) return undefined;
  const { rows } = await bd.query<Usuario>(
    `select ${CAMPOS_USUARIO} from sesiones s join usuarios u on u.id = s.usuario_id
     left join proveedores p on p.usuario_id = u.id
     where s.token_hash = $1 and s.expira_en > now()`, [hash(token)]);
  return rows[0];
}

/** Cierra todas las sesiones de la cuenta de quien hace la petición, salvo la actual. */
export async function cerrarOtrasSesiones(bd: Consultable, req: FastifyRequest): Promise<void> {
  const token = tokenDe(req);
  await bd.query('delete from sesiones where usuario_id = $1 and ($2::bytea is null or token_hash <> $2::bytea)',
    [req.usuario.id, token ? hash(token) : null]);
}

export async function cerrarSesion(bd: Consultable, req: FastifyRequest, res: FastifyReply): Promise<void> {
  const token = tokenDe(req);
  if (token) {
    const { rows } = await bd.query<{ usuario_id: string }>('delete from sesiones where token_hash = $1 returning usuario_id', [hash(token)]);
    const usuarioId = rows[0]?.usuario_id;
    // Al cerrar la última sesión, el proveedor deja de estar disponible y se borra su posición (M4, T9).
    if (usuarioId && !(await bd.query('select 1 from sesiones where usuario_id = $1 and expira_en > now()', [usuarioId])).rowCount) {
      const { rows: proveedor } = await bd.query<{ id: string }>('select id from proveedores where usuario_id = $1', [usuarioId]);
      if (proveedor[0]) await apagarProveedor(bd, proveedor[0].id, true); // aunque tenga un servicio activo
    }
  }
  ponerCookie(res, '', 0);
}
