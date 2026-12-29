import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { leerAjustes } from '../ajustes.ts';
import { transaccion } from '../bd.ts';
import { apagarProveedor, guardarPosicion, leerDisponibilidad } from '../disponibilidad.ts';
import { sqlEnServicio } from '../estados.ts';
import { ErrorApi } from '../errores.ts';
import { Validador } from '../validar.ts';

/** M4 y M5: "Disponible" y la última posición del proveedor. La posición exacta nunca se devuelve. En servicio ahora se acepta aunque no esté disponible. */
export function rutasDisponibilidad(app: FastifyInstance, pool: pg.Pool): void {
  const estado = async (usuarioId: string) => leerDisponibilidad(pool, usuarioId, await leerAjustes(pool));

  app.get('/api/proveedor/disponibilidad', async (req) => estado(req.usuario.id));

  app.put('/api/proveedor/disponibilidad', async (req) => {
    const v = new Validador(req.body);
    const disponible = v.booleano('disponible');
    v.terminar();
    await transaccion(pool, async (c) => {
      const { rows } = await c.query<{ id: string; estado: string }>('select id, estado from proveedores where usuario_id = $1 for update', [req.usuario.id]);
      const proveedor = rows[0];
      if (disponible) {
        if (proveedor?.estado !== 'aprobado') {
          throw new ErrorApi(409, 'proveedor_no_aprobado', 'Solo los proveedores aprobados pueden aparecer en el mapa.');
        }
        await c.query('update proveedores set disponible = true where id = $1', [proveedor.id]);
      } else if (proveedor) {
        await apagarProveedor(c, proveedor.id);
      }
    });
    return estado(req.usuario.id);
  });

  app.put('/api/proveedor/posicion', async (req, res) => {
    const v = new Validador(req.body);
    const lat = v.numero('lat', -90, 90);
    const lng = v.numero('lng', -180, 180);
    v.numero('precisionM', 0, 10000);
    v.terminar();
    // La fila del proveedor se bloquea para que desactivarlo no deje una posición huérfana.
    const guardada = await transaccion(pool, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `select id from proveedores p where usuario_id = $1 and ((estado = 'aprobado' and disponible)
           or exists (select 1 from solicitudes s where s.proveedor_id = p.id and ${sqlEnServicio('s')})) for update`, [req.usuario.id]);
      if (!rows[0]) return false;
      await guardarPosicion(c, rows[0].id, { lat, lng });
      return true;
    });
    if (!guardada) throw new ErrorApi(409, 'no_disponible', 'Activa "Disponible" para compartir tu posición.');
    return res.code(204).send();
  });
}
