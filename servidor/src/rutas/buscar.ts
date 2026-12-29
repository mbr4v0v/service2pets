import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { TIPOS_SERVICIO, leerAjustes, servicioActivo, type TipoServicio } from '../ajustes.ts';
import { SQL_OCUPADOS } from '../agenda.ts';
import type { Consultable } from '../bd.ts';
import { cargarNotas, notaDe } from '../calificaciones.ts';
import { SEG_VIGENTE, buscarProveedores, centroDe, nombrePublico } from '../disponibilidad.ts';
import { sqlEnServicio } from '../estados.ts';
import { ErrorApi, noEncontrado } from '../errores.ts';
import { distanciaKm } from '../geo.ts';
import { Validador, esId } from '../validar.ts';
import { cargarDireccion } from './direcciones.ts';

const TAMANOS = ['pequeno', 'mediano', 'grande'] as const;

/** Condición común de lo que se puede mostrar ahora: aprobado, disponible, con posición vigente y sin servicio en curso. */
const PUBLICO = `p.estado = 'aprobado' and p.disponible and exists
  (select 1 from proveedor_posiciones pos where pos.proveedor_id = p.id and pos.actualizado_en >= now() - make_interval(secs => ${SEG_VIGENTE}))
  and not exists (select 1 from solicitudes s where s.proveedor_id = p.id and ${sqlEnServicio('s')})`;

/**
 * Ficha pública de un proveedor que cumple `condicion` (alias `p`). Nunca incluye su posición. Con `soloQueCaben`, solo se listan
 * los servicios que no chocan con sus compromisos y, si ninguno cabe, no existe (404).
 */
export async function fichaPublica(bd: Consultable, id: string, condicion: string, soloQueCaben: boolean) {
  const ajustes = await leerAjustes(bd);
  const { rows } = await bd.query<{
    id: string; nombre: string; presentacion: string; experiencia: string; tamanos: string[];
    servicios: { tipo: TipoServicio; precio: number }[]; ocupados: string[];
  }>(
    `select p.id, u.nombre, p.presentacion, p.experiencia, p.tamanos,
       (select coalesce(jsonb_agg(jsonb_build_object('tipo', s.tipo, 'precio', s.precio)
         order by array_position(array['paseo30', 'paseo60', 'cuidado'], s.tipo)), '[]')
         from proveedor_servicios s where s.proveedor_id = p.id) as servicios,
       ${soloQueCaben ? SQL_OCUPADOS('p') : `'{}'::text[]`} as ocupados
     from proveedores p join usuarios u on u.id = p.usuario_id where p.id = $1 and ${condicion}`, [id]);
  const p = rows[0];
  if (!p) throw noEncontrado();
  const servicios = p.servicios.filter((s) => servicioActivo(ajustes, s.tipo) && !p.ocupados.includes(s.tipo));
  if (soloQueCaben && !servicios.length) throw noEncontrado();
  const nota = notaDe(await cargarNotas(bd, [p.id]), p.id);
  return {
    id: p.id, nombre: nombrePublico(p.nombre), servicios, tamanos: p.tamanos, presentacion: p.presentacion,
    experiencia: p.experiencia, ...nota,
  };
}

/** M1, M2, M7, M9 y D5: búsqueda de proveedores y su ficha pública. */
export function rutasBuscar(app: FastifyInstance, pool: pg.Pool): void {
  // POST y no GET: las coordenadas no deben quedar en la URL ni en los registros.
  app.post('/api/disponibles/buscar', async (req) => {
    const v = new Validador(req.body);
    const conDireccion = v.valor('direccionId') !== undefined;
    const conCoordenadas = v.valor('lat') !== undefined || v.valor('lng') !== undefined;
    if (conDireccion === conCoordenadas) {
      v.error(conDireccion ? 'direccionId' : 'lat', 'Indica la ubicación con coordenadas o con una dirección guardada, pero no ambas.');
    }
    let punto = { lat: 0, lng: 0 };
    if (conCoordenadas) punto = { lat: v.numero('lat', -90, 90), lng: v.numero('lng', -180, 180) };
    const servicio = v.valor('servicio') === undefined ? undefined : v.opcion('servicio', TIPOS_SERVICIO);
    const tamano = v.valor('tamano') === undefined ? undefined : v.opcion('tamano', TAMANOS);
    v.terminar();

    if (conDireccion) {
      const id = v.valor('direccionId');
      const direccion = esId(id) ? await cargarDireccion(pool, id, req.usuario.id) : undefined;
      if (!direccion) throw noEncontrado();
      if (direccion.lat === null || direccion.lng === null) {
        throw new ErrorApi(409, 'direccion_vencida', 'Las coordenadas de esta dirección caducaron. Vuelve a ubicarla.');
      }
      punto = { lat: direccion.lat, lng: direccion.lng };
    }
    const ajustes = await leerAjustes(pool);
    if (distanciaKm(centroDe(ajustes), punto) > ajustes.radioKm) return { dentroDeZona: false, proveedores: [] };
    return { dentroDeZona: true, proveedores: await buscarProveedores(pool, ajustes, punto, { servicio, tamano }, req.usuario.id) };
  });

  app.get<{ Params: { id: string } }>('/api/disponibles/:id', async (req) => {
    if (!esId(req.params.id)) throw noEncontrado();
    return { proveedor: await fichaPublica(pool, req.params.id, PUBLICO, true) };
  });

  app.get<{ Params: { id: string } }>('/api/disponibles/:id/foto', async (req, res) => {
    if (!esId(req.params.id)) throw noEncontrado();
    const { rows } = await pool.query<{ tipo: string; datos: Buffer }>(
      `select f.tipo, f.datos from proveedores p join fotos f on f.id = p.foto_id where p.id = $1 and ${PUBLICO}`, [req.params.id]);
    if (!rows[0]) throw noEncontrado();
    return res.type(rows[0].tipo).send(rows[0].datos);
  });
}
