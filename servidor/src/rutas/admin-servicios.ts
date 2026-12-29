import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { ESTADOS_SOLICITUD, esFinal, type EstadoSolicitud } from '../estados.ts';
import { ErrorApi, noEncontrado, validacion } from '../errores.ts';
import {
  COLUMNAS_REPORTE, cambiarEstado, cargarSolicitud, conBloqueo, estadoInvalido, liberarProveedor, listarParaAdmin, vencerSolicitudes,
  vistaAdmin, type FilaReporte,
} from '../solicitudes.ts';
import { Validador, esId } from '../validar.ts';

/** A3 y A4: servicios y reportes. Nunca devuelve coordenadas. Se registra dentro del plugin que ya exige administrador. */
export function rutasAdminServicios(app: FastifyInstance, pool: pg.Pool): void {
  async function detalle(id: string) {
    const fila = await cargarSolicitud(pool, id);
    if (!fila) throw noEncontrado();
    const { rows } = await pool.query<FilaReporte>(
      `select ${COLUMNAS_REPORTE} from reportes r where r.solicitud_id = $1 order by r.creado_en, r.id`, [id]);
    return { ...vistaAdmin(fila), reportes: rows };
  }

  app.get<{ Querystring: { estado?: unknown } }>('/api/admin/solicitudes', async (req) => {
    const { estado } = req.query;
    if (estado !== undefined && !(ESTADOS_SOLICITUD as readonly unknown[]).includes(estado)) throw validacion({ estado: 'Ese estado no existe.' });
    await vencerSolicitudes(pool);
    return { solicitudes: (await listarParaAdmin(pool, (estado as EstadoSolicitud | undefined) ?? null)).map(vistaAdmin) };
  });

  app.get<{ Params: { id: string } }>('/api/admin/solicitudes/:id', async (req) => {
    if (!esId(req.params.id)) throw noEncontrado();
    await vencerSolicitudes(pool);
    return { solicitud: await detalle(req.params.id) };
  });

  /** Cancelar o terminar: ambas piden un motivo de 3 a 300 caracteres. */
  function accion(ruta: 'cancelar' | 'terminar') {
    app.post<{ Params: { id: string } }>(`/api/admin/solicitudes/:id/${ruta}`, async (req) => {
      const { id } = req.params;
      if (!esId(id) || !(await cargarSolicitud(pool, id))) throw noEncontrado();
      const v = new Validador(req.body);
      const motivo = v.texto('motivo', 3, 300);
      v.terminar();
      await vencerSolicitudes(pool);
      await conBloqueo(pool, id, async (c, f) => {
        if (esFinal(f.estado) || (ruta === 'terminar' && f.estado !== 'en_curso')) throw estadoInvalido();
        if (ruta === 'cancelar') await cambiarEstado(c, id, 'cancelada', 'administrador', { motivo, canceladaPor: 'administrador' });
        else await cambiarEstado(c, id, 'terminada', 'administrador', { motivo });
        await liberarProveedor(c, f.proveedorId);
      });
      return { solicitud: await detalle(id) };
    });
  }
  accion('cancelar');
  accion('terminar');

  app.get<{ Querystring: { estado?: unknown } }>('/api/admin/reportes', async (req) => {
    const { estado } = req.query;
    if (estado !== undefined && estado !== 'abierto' && estado !== 'resuelto') throw validacion({ estado: 'Ese estado no existe.' });
    const { rows } = await pool.query<FilaReporte>(
      `select ${COLUMNAS_REPORTE} from reportes r where ($1::text is null or r.estado = $1)
       order by (r.estado = 'abierto' and r.tipo = 'emergencia') desc, r.creado_en desc, r.id`, [estado ?? null]);
    return { reportes: rows };
  });

  app.post<{ Params: { id: string } }>('/api/admin/reportes/:id/resolver', async (req) => {
    const { id } = req.params;
    if (!esId(id) || !(await pool.query('select 1 from reportes where id = $1', [id])).rowCount) throw noEncontrado();
    const v = new Validador(req.body);
    const nota = v.texto('nota', 3, 500);
    v.terminar();
    const { rows } = await pool.query<FilaReporte>(
      `update reportes r set estado = 'resuelto', nota_resolucion = $2, resuelto_por = $3, resuelto_en = ahora()
       where r.id = $1 and r.estado = 'abierto' returning ${COLUMNAS_REPORTE}`, [id, nota, req.usuario.id]);
    if (!rows[0]) throw new ErrorApi(409, 'estado_invalido', 'Este reporte ya está resuelto.');
    return { reporte: rows[0] };
  });
}
