import { servicioActivo, type Ajustes, type TipoServicio } from './ajustes.ts';
import type { Consultable } from './bd.ts';
import { SQL_OCUPADOS } from './agenda.ts';
import { cargarNotas, notaDe, ordenarPorPuntaje } from './calificaciones.ts';
import { sqlEnServicio } from './estados.ts';
import { aproximar, distanciaKm, redondearKm, type Punto } from './geo.ts';
import { zonaPorId } from './zonas.ts';

/** Con más de 120 s la posición es antigua; con más de 300 s no se muestra. */
export const SEG_ANTIGUA = 120;
export const SEG_VIGENTE = 300;
/** El punto público de la búsqueda se renueva como máximo cada 120 s, para no revelar cuándo se cruza de celda. */
export const SEG_PUBLICA = 120;

export type MotivoNoVisible = 'no_disponible' | 'ocupado' | 'sin_posicion' | 'posicion_antigua' | 'sin_servicio_activo' | 'fuera_de_zona';

export interface Disponibilidad {
  disponible: boolean;
  visible: boolean;
  motivoNoVisible: MotivoNoVisible | null;
  posicionHaceSeg: number | null;
  /** Está en servicio ahora: en camino, en la puerta, en curso o con un inmediato confirmado. Un agendado para otro día no cuenta. */
  servicioActivo: boolean;
}

export const centroDe = (ajustes: Ajustes): Punto => {
  const zona = zonaPorId(ajustes.puntoCentralId)!;
  return { lat: zona.lat, lng: zona.lng };
};

/** Nunca se devuelve la posición exacta: el punto aproximado es lo único que sale de aquí. */
export async function leerDisponibilidad(bd: Consultable, usuarioId: string, ajustes: Ajustes): Promise<Disponibilidad> {
  const { rows } = await bd.query<{ disponible: boolean; estado: string; lat: number | null; lng: number | null; haceSeg: number | null; tipos: string[]; ocupado: boolean; choques: string[] }>(
    `select p.disponible, p.estado, pos.publica_lat as lat, pos.publica_lng as lng,
       exists(select 1 from solicitudes s where s.proveedor_id = p.id and ${sqlEnServicio('s')}) as ocupado,
       ${SQL_OCUPADOS('p')} as choques,
       greatest(0, floor(extract(epoch from now() - pos.actualizado_en)))::int as "haceSeg",
       array(select tipo from proveedor_servicios s where s.proveedor_id = p.id) as tipos
     from proveedores p left join proveedor_posiciones pos on pos.proveedor_id = p.id
     where p.usuario_id = $1`, [usuarioId]);
  const p = rows[0];
  if (!p) return { disponible: false, visible: false, motivoNoVisible: 'no_disponible', posicionHaceSeg: null, servicioActivo: false };
  const disponible = p.disponible && p.estado === 'aprobado';
  let motivo: MotivoNoVisible | null = null;
  if (!disponible) motivo = 'no_disponible';
  else if (p.ocupado) motivo = 'ocupado';
  else if (p.lat === null || p.lng === null) motivo = 'sin_posicion';
  else if (p.haceSeg! > SEG_VIGENTE) motivo = 'posicion_antigua';
  else if (!p.tipos.some((t) => servicioActivo(ajustes, t as TipoServicio))) motivo = 'sin_servicio_activo';
  // Ninguno de sus servicios activos cabe por un agendado cercano: no aparece en la búsqueda y ve `ocupado`.
  else if (p.tipos.filter((t) => servicioActivo(ajustes, t as TipoServicio)).every((t) => p.choques.includes(t))) motivo = 'ocupado';
  else if (distanciaKm(centroDe(ajustes), { lat: p.lat, lng: p.lng }) > ajustes.radioKm) motivo = 'fuera_de_zona';
  return { disponible, visible: motivo === null, motivoNoVisible: motivo, posicionHaceSeg: p.lat === null ? null : p.haceSeg, servicioActivo: p.ocupado };
}

/** Guarda la última posición, sin historial (T9). El punto público, ya aproximado, solo cambia si el anterior tiene 120 s o más. */
export async function guardarPosicion(bd: Consultable, proveedorId: string, exacta: Punto): Promise<void> {
  const publica = aproximar(exacta);
  const vencida = `proveedor_posiciones.publicada_en <= now() - interval '${SEG_PUBLICA} seconds'`;
  await bd.query(
    `insert into proveedor_posiciones (proveedor_id, lat, lng, actualizado_en, publica_lat, publica_lng, publicada_en)
     values ($1, $2, $3, now(), $4, $5, now())
     on conflict (proveedor_id) do update set lat = excluded.lat, lng = excluded.lng, actualizado_en = excluded.actualizado_en,
       publica_lat = case when ${vencida} then excluded.publica_lat else proveedor_posiciones.publica_lat end,
       publica_lng = case when ${vencida} then excluded.publica_lng else proveedor_posiciones.publica_lng end,
       publicada_en = case when ${vencida} then excluded.publicada_en else proveedor_posiciones.publicada_en end`,
    [proveedorId, exacta.lat, exacta.lng, publica.lat, publica.lng]);
}

/**
 * Deja al proveedor no disponible y borra su posición (T9). En servicio ahora la posición se conserva:
 * sigue compartiéndose con ese dueño hasta terminar.
 */
export async function apagarProveedor(bd: Consultable, proveedorId: string, incluirServicioActivo = false): Promise<void> {
  await bd.query('update proveedores set disponible = false where id = $1', [proveedorId]);
  await borrarPosicionSiLibre(bd, proveedorId, incluirServicioActivo);
}

/** Borra la posición si el proveedor no está disponible ni está en servicio ahora (o sin mirar el servicio, si `siempre`). */
export async function borrarPosicionSiLibre(bd: Consultable, proveedorId: string, siempre = false): Promise<void> {
  await bd.query(
    `delete from proveedor_posiciones pos using proveedores p
     where pos.proveedor_id = p.id and p.id = $1 and not p.disponible
       and ($2 or not exists (select 1 from solicitudes s where s.proveedor_id = p.id and ${sqlEnServicio('s')}))`, [proveedorId, siempre]);
}

/** Nombre que queda al eliminar los datos de una persona (A6). */
export const NOMBRE_ELIMINADO = 'Cuenta eliminada';

/** Primer nombre e inicial de la segunda palabra: "María José Soto" es "María J.". */
export function nombrePublico(nombre: string): string {
  if (nombre === NOMBRE_ELIMINADO) return nombre;
  const [primero = '', segunda] = nombre.trim().split(/\s+/);
  return segunda ? `${primero} ${[...segunda][0]!.toUpperCase()}.` : primero;
}

export interface ProveedorVisible {
  id: string;
  nombre: string;
  servicios: { tipo: TipoServicio; precio: number }[];
  tamanos: string[];
  calificacion: number | null;
  cantidadCalificaciones: number;
  distanciaKm: number;
  lat: number;
  lng: number;
  antigua: boolean;
}

export interface Filtros { servicio: TipoServicio | undefined; tamano: string | undefined }

/**
 * Proveedores aprobados, disponibles, con posición vigente, en la zona y a una distancia de ellos menor que
 * su máximo, sin servicio en curso y con al menos un servicio que no choque con sus compromisos. Zona, distancia y orden usan
 * solo el punto público (aproximado y renovado cada 2 minutos): la posición exacta no se lee aquí.
 */
export async function buscarProveedores(
  bd: Consultable, ajustes: Ajustes, desde: Punto, filtros: Filtros, usuarioId: string, soloId: string | null = null,
): Promise<ProveedorVisible[]> {
  const { rows } = await bd.query<{
    id: string; nombre: string; lat: number; lng: number; haceSeg: number; tamanos: string[]; maximoKm: number;
    servicios: { tipo: TipoServicio; precio: number }[]; ocupados: string[];
  }>(
    `select p.id, u.nombre, pos.publica_lat as lat, pos.publica_lng as lng, greatest(0, floor(extract(epoch from now() - pos.actualizado_en)))::int as "haceSeg",
       p.tamanos, p.distancia_maxima_km as "maximoKm",
       (select coalesce(jsonb_agg(jsonb_build_object('tipo', s.tipo, 'precio', s.precio)
         order by array_position(array['paseo30', 'paseo60', 'cuidado'], s.tipo)), '[]')
         from proveedor_servicios s where s.proveedor_id = p.id) as servicios,
       ${SQL_OCUPADOS('p')} as ocupados
     from proveedores p join usuarios u on u.id = p.usuario_id join proveedor_posiciones pos on pos.proveedor_id = p.id
     where p.estado = 'aprobado' and p.disponible and p.usuario_id <> $1
       and pos.actualizado_en >= now() - make_interval(secs => $2)
       and ($3::uuid is null or p.id = $3::uuid)
       and not exists (select 1 from solicitudes s where s.proveedor_id = p.id and ${sqlEnServicio('s')})`, [usuarioId, SEG_VIGENTE, soloId]);
  const centro = centroDe(ajustes);
  const visibles: ProveedorVisible[] = [];
  for (const p of rows) {
    const publica: Punto = { lat: p.lat, lng: p.lng };
    // Solo los servicios activos que no chocan con sus compromisos (por ejemplo, un agendado que empieza pronto).
    const servicios = p.servicios.filter((s) => servicioActivo(ajustes, s.tipo) && !p.ocupados.includes(s.tipo));
    if (!servicios.length || distanciaKm(centro, publica) > ajustes.radioKm) continue;
    const km = distanciaKm(desde, publica);
    if (km > p.maximoKm) continue;
    if (filtros.servicio && !servicios.some((s) => s.tipo === filtros.servicio)) continue;
    if (filtros.tamano && !p.tamanos.includes(filtros.tamano)) continue;
    visibles.push({
      id: p.id, nombre: nombrePublico(p.nombre), servicios, tamanos: p.tamanos, calificacion: null, cantidadCalificaciones: 0,
      distanciaKm: redondearKm(km), ...publica, antigua: p.haceSeg > SEG_ANTIGUA,
    });
  }
  // R12: nota pública y orden combinado de nota y cercanía.
  const notas = await cargarNotas(bd, visibles.map((v) => v.id));
  for (const v of visibles) Object.assign(v, notaDe(notas, v.id));
  return ordenarPorPuntaje(visibles, ajustes.radioKm);
}
