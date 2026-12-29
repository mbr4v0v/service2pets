import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { guardarAjustes, leerAjustes, validarAjustes } from '../ajustes.ts';
import { transaccion } from '../bd.ts';
import { apagarProveedor } from '../disponibilidad.ts';
import { cambiarEstado } from '../solicitudes.ts';
import { ErrorApi, noAutorizado, noEncontrado, validacion } from '../errores.ts';
import { ESTADOS, anotarHistorial, listarProveedores, proveedorPorId, type Estado } from '../proveedores.ts';
import { Validador, esId } from '../validar.ts';
import { rutasAdminServicios } from './admin-servicios.ts';
import { rutasAdminPagos } from './pagos.ts';
import { rutasAdminPersonas } from './admin-personas.ts';

const ACCIONES: Record<string, { desde: Estado; hasta: Estado; exigeMotivo: boolean }> = {
  aprobar: { desde: 'pendiente', hasta: 'aprobado', exigeMotivo: false },
  rechazar: { desde: 'pendiente', hasta: 'rechazado', exigeMotivo: true },
  suspender: { desde: 'aprobado', hasta: 'suspendido', exigeMotivo: true },
  reactivar: { desde: 'suspendido', hasta: 'aprobado', exigeMotivo: false },
};

export async function rutasAdmin(app: FastifyInstance, { pool }: { pool: pg.Pool }): Promise<void> {
  app.addHook('onRequest', async (req) => {
    if (!req.usuario.esAdmin) throw noAutorizado();
  });
  rutasAdminServicios(app, pool);
  rutasAdminPagos(app, pool);
  rutasAdminPersonas(app, pool);

  app.get<{ Querystring: { estado?: unknown } }>('/api/admin/proveedores', async (req) => {
    const { estado } = req.query;
    if (estado !== undefined && !ESTADOS.includes(estado as Estado)) throw validacion({ estado: 'Ese estado no existe.' });
    return { proveedores: await listarProveedores(pool, (estado as Estado | undefined) ?? null) };
  });

  app.get<{ Params: { id: string } }>('/api/admin/proveedores/:id', async (req) => {
    const proveedor = esId(req.params.id) ? await proveedorPorId(pool, req.params.id) : undefined;
    if (!proveedor) throw noEncontrado();
    return { proveedor };
  });

  app.post<{ Params: { id: string } }>('/api/admin/proveedores/:id/estado', async (req) => {
    const { id } = req.params;
    if (!esId(id)) throw noEncontrado();
    const proveedor = await transaccion(pool, async (c) => {
      await c.query('select 1 from proveedores where id = $1 for update', [id]);
      const actual = await proveedorPorId(c, id);
      if (!actual) throw noEncontrado();
      if (actual.usuarioId === req.usuario.id) throw noAutorizado('No puedes cambiar el estado de tu propia postulación.');

      const v = new Validador(req.body);
      const accion = v.opcion('accion', Object.keys(ACCIONES));
      const { desde, hasta, exigeMotivo } = ACCIONES[accion]!;
      const motivo = exigeMotivo ? v.texto('motivo', 5, 500) : null;
      v.terminar();

      if (actual.estado !== desde) {
        throw new ErrorApi(409, 'transicion_invalida', `No se puede ${accion} a un proveedor en estado ${actual.estado}.`);
      }
      if (accion === 'aprobar' && !actual.perfilCompleto) {
        throw new ErrorApi(409, 'perfil_incompleto', 'El proveedor aún no completa su perfil.');
      }
      await c.query('update proveedores set estado = $2, motivo = $3 where id = $1', [id, hasta, motivo]);
      await anotarHistorial(c, id, accion, hasta, motivo, req.usuario.id);
      // Suspender cancela lo que aún no empezó, lo saca del mapa y borra su posición; reactivar no lo vuelve disponible.
      // Un servicio en curso sigue hasta terminar, porque el proveedor tiene al perro consigo: su posición se conserva.
      if (accion === 'suspender') {
        const { rows } = await c.query<{ id: string }>(
          `select id from solicitudes where proveedor_id = $1 and estado in ('solicitada', 'confirmada', 'en_camino', 'en_puerta') order by id for update`, [id]);
        for (const s of rows) {
          await cambiarEstado(c, s.id, 'cancelada', 'administrador', { motivo: 'proveedor_suspendido', canceladaPor: 'administrador' });
        }
        await apagarProveedor(c, id);
      }
      return proveedorPorId(c, id);
    });
    return { proveedor };
  });

  app.get('/api/admin/ajustes', async () => ({ ajustes: await leerAjustes(pool) }));

  app.put('/api/admin/ajustes', async (req) => {
    const ajustes = validarAjustes(req.body);
    await guardarAjustes(pool, ajustes, req.usuario.id);
    return { ajustes };
  });
}
