import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { IncomingMessage } from 'node:http';
import type pg from 'pg';
import { ErrorApi, noEncontrado } from '../errores.ts';
import type { Consultable } from '../bd.ts';
import { Validador, esId } from '../validar.ts';

const MAX_BYTES = 5 * 1024 * 1024;

function tipoReal(b: Buffer): string | undefined {
  const texto = (desde: number, hasta: number) => b.toString('latin1', desde, hasta);
  if (texto(0, 8) === '\x89PNG\r\n\x1a\n' && texto(12, 16) === 'IHDR') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (texto(0, 4) === 'RIFF' && texto(8, 12) === 'WEBP' && texto(12, 15) === 'VP8') return 'image/webp';
  return undefined;
}

/** Lee el cuerpo completo, aunque exceda el máximo, para poder responder 413 sin cortar la conexión. */
async function leerFoto(cuerpo: IncomingMessage): Promise<Buffer> {
  const partes: Buffer[] = [];
  let total = 0;
  for await (const parte of cuerpo as AsyncIterable<Buffer>) {
    total += parte.length;
    if (total <= MAX_BYTES) partes.push(parte);
    else if (total > MAX_BYTES * 10) break;
  }
  if (total > MAX_BYTES) throw new ErrorApi(413, 'foto_muy_grande', 'La foto pesa más de 5 MB. Elige una más liviana.');
  return Buffer.concat(partes);
}

/** Comprueba que el campo sea una foto de la misma persona. */
export async function validarFoto(v: Validador, bd: Consultable, usuarioId: string): Promise<string | null> {
  if (v.vacio('fotoId')) return null;
  const id = v.valor('fotoId');
  if (esId(id) && (await bd.query('select 1 from fotos where id = $1 and usuario_id = $2', [id, usuarioId])).rowCount) return id;
  v.error('fotoId', 'No encontramos esa foto. Súbela de nuevo.');
  return null;
}

/** Elimina la foto si ningún perro, postulación ni servicio terminado la usa. Si otra petición la asocia al mismo tiempo, se conserva. */
export async function borrarFotoSinUso(bd: Consultable, id: string | null): Promise<void> {
  if (!id) return;
  try {
    await bd.query(
      `delete from fotos f where f.id = $1 and not exists (select 1 from perros where foto_id = f.id)
         and not exists (select 1 from proveedores where foto_id = f.id)
         and not exists (select 1 from solicitudes where foto_final_id = f.id)`, [id]);
  } catch (e) {
    if ((e as { code?: string }).code !== '23503') throw e;
  }
}

export async function rutasFotos(app: FastifyInstance, { pool }: { pool: pg.Pool }): Promise<void> {
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', (_req: FastifyRequest, cuerpo: IncomingMessage) => leerFoto(cuerpo));

  app.post('/api/fotos', async (req, res) => {
    const declarado = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    const datos = req.body;
    if (!Buffer.isBuffer(datos) || !declarado || tipoReal(datos) !== declarado) {
      throw new ErrorApi(400, 'foto_invalida', 'El archivo no es una foto JPG, PNG o WebP válida.');
    }
    const { rows } = await pool.query<{ id: string }>(
      'insert into fotos (usuario_id, tipo, datos) values ($1, $2, $3) returning id', [req.usuario.id, declarado, datos]);
    return res.code(201).send({ id: rows[0]!.id });
  });

  app.get<{ Params: { id: string } }>('/api/fotos/:id', async (req, res) => {
    if (!esId(req.params.id)) throw noEncontrado();
    const { rows } = await pool.query<{ tipo: string; datos: Buffer }>(
      'select tipo, datos from fotos where id = $1 and (usuario_id = $2 or $3)',
      [req.params.id, req.usuario.id, req.usuario.esAdmin]);
    if (!rows[0]) throw noEncontrado();
    return res.type(rows[0].tipo).send(rows[0].datos);
  });
}
