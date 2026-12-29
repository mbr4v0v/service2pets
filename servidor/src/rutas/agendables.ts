import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { TIPOS_SERVICIO, leerAjustes, servicioActivo, type Ajustes, type TipoServicio } from '../ajustes.ts';
import {
  SEG_ANTICIPACION, SEG_MAXIMO, cargarBloqueos, cargarCompromisos, cargarHorarios, chocan, convertirHora, cubreHorario, finInstante, finLocal,
  superpuestos, type Hueco,
} from '../agenda.ts';
import type { Consultable } from '../bd.ts';
import { cargarNotas, notaDe, ordenarPorPuntaje } from '../calificaciones.ts';
import { centroDe, nombrePublico } from '../disponibilidad.ts';
import { ErrorApi, noEncontrado } from '../errores.ts';
import { distanciaKm, redondearKm, type Punto } from '../geo.ts';
import { Validador, esId } from '../validar.ts';
import { zonaPorId } from '../zonas.ts';
import { fichaPublica } from './buscar.ts';
import { cargarDireccion } from './direcciones.ts';

const TAMANOS = ['pequeno', 'mediano', 'grande'] as const;

export const anticipacionMinima = () => new ErrorApi(409, 'anticipacion_minima', 'Un servicio para otro día se agenda con al menos 12 horas de anticipación.');
export const demasiadoLejos = () => new ErrorApi(409, 'demasiado_lejos', 'Solo se puede agendar hasta 14 días hacia adelante.');

/** Lanza el error que corresponda si el inicio está fuera de la ventana de 12 horas a 14 días. Los límites exactos se aceptan. */
export function exigirVentana(hueco: Hueco): void {
  if (hueco.segHasta < SEG_ANTICIPACION) throw anticipacionMinima();
  if (hueco.segHasta > SEG_MAXIMO) throw demasiadoLejos();
}

/** Visible para un agendado: aprobado, con perfil completo y con algún tramo de horario. */
const AGENDABLE = `p.estado = 'aprobado' and p.zona_base_id is not null
  and exists (select 1 from proveedor_horario h where h.proveedor_id = p.id)`;

export interface ProveedorAgendable {
  id: string;
  nombre: string;
  servicios: { tipo: TipoServicio; precio: number }[];
  tamanos: string[];
  calificacion: number | null;
  cantidadCalificaciones: number;
  distanciaKm: number;
  lat: number;
  lng: number;
  zonaBase: string;
}

/**
 * Proveedores que pueden atender un servicio en `hueco`: aprobados, con perfil completo, que ofrecen el servicio activo, con la zona base
 * dentro del radio y a una distancia del punto no mayor que su máxima, con un horario que cubre todo el servicio, sin bloqueos superpuestos
 * y sin choques. No exige "Disponible" ni posición: nunca se usa ni se entrega la posición actual, solo la zona base.
 */
export async function buscarAgendables(
  bd: Consultable, ajustes: Ajustes, desde: Punto, filtros: { servicio: TipoServicio; tamano: string | undefined }, hueco: Hueco,
  usuarioId: string, soloId: string | null = null,
): Promise<ProveedorAgendable[]> {
  const { rows } = await bd.query<{
    id: string; nombre: string; tamanos: string[]; zonaBaseId: string; maximoKm: number; servicios: { tipo: TipoServicio; precio: number }[];
  }>(
    `select p.id, u.nombre, p.tamanos, p.zona_base_id as "zonaBaseId", p.distancia_maxima_km as "maximoKm",
       (select coalesce(jsonb_agg(jsonb_build_object('tipo', s.tipo, 'precio', s.precio)
         order by array_position(array['paseo30', 'paseo60', 'cuidado'], s.tipo)), '[]')
         from proveedor_servicios s where s.proveedor_id = p.id) as servicios
     from proveedores p join usuarios u on u.id = p.usuario_id
     where ${AGENDABLE} and p.usuario_id <> $1 and ($2::uuid is null or p.id = $2::uuid)
       and exists (select 1 from proveedor_servicios s where s.proveedor_id = p.id and s.tipo = $3)`, [usuarioId, soloId, filtros.servicio]);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  // Una tras otra: dentro de una transacción comparten la misma conexión.
  const horarios = await cargarHorarios(bd, ids);
  const bloqueos = await cargarBloqueos(bd, ids);
  const compromisos = await cargarCompromisos(bd, ids);
  const centro = centroDe(ajustes);
  const visibles: ProveedorAgendable[] = [];
  for (const p of rows) {
    const zona = zonaPorId(p.zonaBaseId);
    if (!zona || distanciaKm(centro, zona) > ajustes.radioKm) continue;
    const km = distanciaKm(desde, zona);
    if (km > p.maximoKm) continue;
    if (filtros.tamano && !p.tamanos.includes(filtros.tamano)) continue;
    const servicios = p.servicios.filter((s) => {
      if (!servicioActivo(ajustes, s.tipo)) return false;
      const intervalo = { inicio: hueco.inicio, fin: finInstante(hueco.inicio, s.tipo) };
      return cubreHorario(horarios.get(p.id) ?? [], hueco.local.inicio, finLocal(hueco, s.tipo))
        && !(bloqueos.get(p.id) ?? []).some((b) => superpuestos(b, intervalo))
        && !(compromisos.get(p.id) ?? []).some((c) => chocan(c, intervalo));
    });
    if (!servicios.some((s) => s.tipo === filtros.servicio)) continue;
    visibles.push({
      id: p.id, nombre: nombrePublico(p.nombre), servicios, tamanos: p.tamanos, calificacion: null, cantidadCalificaciones: 0,
      distanciaKm: redondearKm(km), lat: zona.lat, lng: zona.lng, zonaBase: zona.nombre,
    });
  }
  // R12: nota pública y orden combinado de nota y cercanía.
  const notas = await cargarNotas(bd, visibles.map((v) => v.id));
  for (const v of visibles) Object.assign(v, notaDe(notas, v.id));
  return ordenarPorPuntaje(visibles, ajustes.radioKm);
}

/** M6, D4, R3 y R5: búsqueda de proveedores para otro día y su ficha pública. */
export function rutasAgendables(app: FastifyInstance, pool: pg.Pool): void {
  app.post('/api/agendables/buscar', async (req) => {
    const v = new Validador(req.body);
    const conDireccion = v.valor('direccionId') !== undefined;
    const conCoordenadas = v.valor('lat') !== undefined || v.valor('lng') !== undefined;
    if (conDireccion === conCoordenadas) {
      v.error(conDireccion ? 'direccionId' : 'lat', 'Indica la ubicación con coordenadas o con una dirección guardada, pero no ambas.');
    }
    let punto = { lat: 0, lng: 0 };
    if (conCoordenadas) punto = { lat: v.numero('lat', -90, 90), lng: v.numero('lng', -180, 180) };
    const servicio: TipoServicio = v.opcion('servicio', TIPOS_SERVICIO);
    const fecha = v.fecha('fecha');
    const hora = v.hora('hora', 15);
    const tamano = v.valor('tamano') === undefined ? undefined : v.opcion('tamano', TAMANOS);
    v.terminar();
    const hueco = await convertirHora(pool, fecha, hora); // una hora que no existe es 400

    if (conDireccion) {
      const id = v.valor('direccionId');
      const direccion = esId(id) ? await cargarDireccion(pool, id, req.usuario.id) : undefined;
      if (!direccion) throw noEncontrado();
      if (direccion.lat === null || direccion.lng === null) {
        throw new ErrorApi(409, 'direccion_vencida', 'Las coordenadas de esta dirección caducaron. Vuelve a ubicarla.');
      }
      punto = { lat: direccion.lat, lng: direccion.lng };
    }
    exigirVentana(hueco);
    const ajustes = await leerAjustes(pool);
    if (distanciaKm(centroDe(ajustes), punto) > ajustes.radioKm) return { dentroDeZona: false, proveedores: [] };
    return { dentroDeZona: true, proveedores: await buscarAgendables(pool, ajustes, punto, { servicio, tamano }, hueco, req.usuario.id) };
  });

  app.get<{ Params: { id: string } }>('/api/agendables/:id', async (req) => {
    if (!esId(req.params.id)) throw noEncontrado();
    return { proveedor: await fichaPublica(pool, req.params.id, AGENDABLE, false) };
  });

  app.get<{ Params: { id: string } }>('/api/agendables/:id/foto', async (req, res) => {
    if (!esId(req.params.id)) throw noEncontrado();
    const { rows } = await pool.query<{ tipo: string; datos: Buffer }>(
      `select f.tipo, f.datos from proveedores p join fotos f on f.id = p.foto_id where p.id = $1 and ${AGENDABLE}`, [req.params.id]);
    if (!rows[0]) throw noEncontrado();
    return res.type(rows[0].tipo).send(rows[0].datos);
  });
}
