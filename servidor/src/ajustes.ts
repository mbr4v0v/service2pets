import type { Consultable } from './bd.ts';
import { Validador } from './validar.ts';
import { IDS_ZONAS } from './zonas.ts';

export const TIPOS_SERVICIO = ['paseo30', 'paseo60', 'cuidado'] as const;
export type TipoServicio = (typeof TIPOS_SERVICIO)[number];

export interface Ajustes {
  puntoCentralId: string;
  radioKm: number;
  comisionPorcentaje: number;
  serviciosActivos: { paseo: boolean; cuidado: boolean };
  precios: Record<TipoServicio, { min: number; max: number }>;
}

export const servicioActivo = (a: Ajustes, tipo: TipoServicio) =>
  tipo === 'cuidado' ? a.serviciosActivos.cuidado : a.serviciosActivos.paseo;

export async function leerAjustes(bd: Consultable): Promise<Ajustes> {
  const { rows } = await bd.query<{ datos: Ajustes }>('select datos from ajustes');
  return rows[0]!.datos;
}

export async function guardarAjustes(bd: Consultable, ajustes: Ajustes, usuarioId: string): Promise<void> {
  await bd.query('update ajustes set datos = $1, actualizado_por = $2, actualizado_en = now()', [JSON.stringify(ajustes), usuarioId]);
}

export function validarAjustes(cuerpo: unknown): Ajustes {
  const v = new Validador(cuerpo);
  const puntoCentralId = v.opcion('puntoCentralId', IDS_ZONAS);
  const radioKm = v.numero('radioKm', 1, 10);
  if (Math.abs(radioKm * 10 - Math.round(radioKm * 10)) > 1e-9) v.error('radioKm', 'Usa como máximo un decimal.');
  const comisionPorcentaje = v.numero('comisionPorcentaje', 0, 50, true);

  const activos = v.dentro('serviciosActivos');
  const serviciosActivos = { paseo: activos.booleano('paseo'), cuidado: activos.booleano('cuidado') };

  const vp = v.dentro('precios');
  const rango = (tipo: TipoServicio) => {
    const r = vp.dentro(tipo);
    const min = r.numero('min', 1000, 200000, true);
    const max = r.numero('max', 1000, 200000, true);
    if (min && max && min > max) r.error('min', 'El mínimo no puede superar al máximo.');
    return { min, max };
  };
  const precios = { paseo30: rango('paseo30'), paseo60: rango('paseo60'), cuidado: rango('cuidado') };
  v.terminar();
  return { puntoCentralId, radioKm, comisionPorcentaje, serviciosActivos, precios };
}
