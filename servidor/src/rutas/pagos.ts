import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { transaccion } from '../bd.ts';
import { ErrorApi, noEncontrado } from '../errores.ts';
import { TOTALES_VACIOS, movimientosProveedor, totalesProveedor } from '../pagos.ts';
import { Validador, esId } from '../validar.ts';

/** C8: ganancias del propio proveedor. Nunca incluye datos del dueño. */
export function rutasGanancias(app: FastifyInstance, pool: pg.Pool): void {
  app.get('/api/proveedor/ganancias', async (req) => {
    const { rows } = await pool.query<{ id: string }>('select id from proveedores where usuario_id = $1', [req.usuario.id]);
    const id = rows[0]?.id;
    if (!id) return { totales: TOTALES_VACIOS, movimientos: [] };
    const totales = await totalesProveedor(pool, id);
    return { totales, movimientos: await movimientosProveedor(pool, id) };
  });
}

/** A5: pagos simulados y transferencias. Se registra dentro del plugin que ya exige administrador. */
export function rutasAdminPagos(app: FastifyInstance, pool: pg.Pool): void {
  app.get('/api/admin/pagos', async () => {
    const { rows: [resumen] } = await pool.query<Record<string, number>>(
      `select coalesce(sum(total) filter (where estado = 'retenido'), 0)::int as retenido,
         coalesce(sum(cobrado) filter (where estado = 'cerrado'), 0)::int as cobrado,
         coalesce(sum(comision) filter (where estado = 'cerrado'), 0)::int as comision,
         coalesce(sum(devuelto) filter (where estado = 'cerrado'), 0)::int as devuelto,
         coalesce(sum(proveedor) filter (where estado = 'cerrado' and cobrado > 0 and transferencia_id is not null), 0)::int as transferido,
         coalesce(sum(proveedor) filter (where estado = 'cerrado' and cobrado > 0 and transferencia_id is null), 0)::int as pendiente
       from pagos`);
    const { rows: proveedores } = await pool.query(
      `select pa.proveedor_id as "proveedorId", u.nombre,
         sum(pa.proveedor)::int as recibir,
         coalesce(sum(pa.proveedor) filter (where pa.transferencia_id is not null), 0)::int as transferido,
         coalesce(sum(pa.proveedor) filter (where pa.transferencia_id is null), 0)::int as pendiente
       from pagos pa join proveedores p on p.id = pa.proveedor_id join usuarios u on u.id = p.usuario_id
       where pa.estado = 'cerrado' and pa.cobrado > 0
       group by pa.proveedor_id, u.nombre
       order by pendiente desc, u.nombre, pa.proveedor_id`);
    return { resumen, proveedores };
  });

  app.get<{ Params: { proveedorId: string } }>('/api/admin/pagos/:proveedorId', async (req) => {
    const { proveedorId } = req.params;
    if (!esId(proveedorId)) throw noEncontrado();
    const { rows } = await pool.query<{ id: string; nombre: string }>(
      'select p.id, u.nombre from proveedores p join usuarios u on u.id = p.usuario_id where p.id = $1', [proveedorId]);
    if (!rows[0]) throw noEncontrado();
    const totales = await totalesProveedor(pool, proveedorId);
    const movimientos = await movimientosProveedor(pool, proveedorId);
    const { rows: transferencias } = await pool.query(
      `select id, monto, referencia, en from transferencias where proveedor_id = $1 order by en desc, id limit 50`, [proveedorId]);
    return { proveedor: rows[0], pendiente: totales.pendiente, movimientos, transferencias };
  });

  app.post<{ Params: { proveedorId: string } }>('/api/admin/pagos/:proveedorId/transferencias', async (req, res) => {
    const { proveedorId } = req.params;
    if (!esId(proveedorId) || !(await pool.query('select 1 from proveedores where id = $1', [proveedorId])).rowCount) throw noEncontrado();
    const v = new Validador(req.body);
    const montoVisto = v.numero('montoVisto', 0, 2_000_000_000, true);
    const referencia = v.textoOpcional('referencia', 100);
    v.terminar();

    const transferencia = await transaccion(pool, async (c) => {
      // Se bloquea al proveedor: de dos transferencias a la vez gana una y la otra ve que ya no hay nada pendiente.
      if (!(await c.query('select 1 from proveedores where id = $1 for update', [proveedorId])).rowCount) throw noEncontrado();
      const { rows: pagos } = await c.query<{ solicitudId: string; recibir: number }>(
        `select solicitud_id as "solicitudId", proveedor as recibir from pagos
         where proveedor_id = $1 and estado = 'cerrado' and cobrado > 0 and transferencia_id is null order by solicitud_id for update`, [proveedorId]);
      const pendiente = pagos.reduce((suma, p) => suma + p.recibir, 0);
      if (pendiente <= 0) throw new ErrorApi(409, 'nada_pendiente', 'Este proveedor no tiene nada pendiente de transferir.');
      if (montoVisto !== pendiente) {
        throw new ErrorApi(409, 'monto_cambio', 'El monto pendiente cambió. Revisa el nuevo monto y confirma de nuevo.');
      }
      const { rows: [creada] } = await c.query<{ id: string }>(
        `insert into transferencias (proveedor_id, monto, referencia, administrador_id) values ($1, $2, $3, $4) returning id, monto, referencia, en`,
        [proveedorId, pendiente, referencia, req.usuario.id]);
      // Se marcan exactamente los pagos que se sumaron.
      await c.query('update pagos set transferencia_id = $1 where solicitud_id = any($2::uuid[])', [creada!.id, pagos.map((p) => p.solicitudId)]);
      return creada;
    });
    return res.code(201).send({ transferencia });
  });
}
