import type { Consultable } from './bd.ts';
import type { TipoServicio } from './ajustes.ts';

export const ESTADOS = ['pendiente', 'aprobado', 'rechazado', 'suspendido'] as const;
export type Estado = (typeof ESTADOS)[number];

export interface Proveedor {
  id: string;
  estado: Estado;
  motivo: string | null;
  fotoId: string;
  presentacion: string;
  experiencia: string;
  referencias: { nombre: string; telefono: string; relacion: string }[];
  perfil: {
    servicios: { tipo: TipoServicio; precio: number }[];
    tamanos: string[];
    zonaBaseId: string;
    distanciaMaximaKm: number;
  } | null;
  perfilCompleto: boolean;
}

export interface ProveedorConContacto extends Proveedor {
  usuarioId: string;
  nombre: string;
  correo: string;
  telefono: string;
}

const CAMPOS = `p.id, p.estado, p.motivo, p.foto_id as "fotoId", p.presentacion, p.experiencia, p.referencias,
  case when p.zona_base_id is null then null else jsonb_build_object(
    'servicios', (select coalesce(jsonb_agg(jsonb_build_object('tipo', s.tipo, 'precio', s.precio)
      order by array_position(array['paseo30', 'paseo60', 'cuidado'], s.tipo)), '[]')
      from proveedor_servicios s where s.proveedor_id = p.id),
    'tamanos', to_jsonb(p.tamanos),
    'zonaBaseId', p.zona_base_id,
    'distanciaMaximaKm', p.distancia_maxima_km
  ) end as perfil,
  p.zona_base_id is not null as "perfilCompleto"`;

export async function proveedorDe(bd: Consultable, usuarioId: string): Promise<Proveedor | null> {
  const { rows } = await bd.query<Proveedor>(`select ${CAMPOS} from proveedores p where p.usuario_id = $1`, [usuarioId]);
  return rows[0] ?? null;
}

const CON_CONTACTO = `select ${CAMPOS}, u.id as "usuarioId", u.nombre, u.correo, u.telefono
  from proveedores p join usuarios u on u.id = p.usuario_id and u.eliminado_en is null`;

export async function proveedorPorId(bd: Consultable, id: string): Promise<ProveedorConContacto | undefined> {
  return (await bd.query<ProveedorConContacto>(`${CON_CONTACTO} where p.id = $1`, [id])).rows[0];
}

export async function listarProveedores(bd: Consultable, estado: Estado | null): Promise<ProveedorConContacto[]> {
  const sql = `${CON_CONTACTO} where ($1::text is null or p.estado = $1) order by p.creado_en, p.id`;
  return (await bd.query<ProveedorConContacto>(sql, [estado])).rows;
}

export async function anotarHistorial(
  bd: Consultable, proveedorId: string, accion: string, estado: Estado, motivo: string | null, usuarioId: string | null,
): Promise<void> {
  await bd.query('insert into proveedor_historial (proveedor_id, accion, estado, motivo, usuario_id) values ($1, $2, $3, $4, $5)',
    [proveedorId, accion, estado, motivo, usuarioId]);
}
