// Pago simulado (R6, R9, R10): costo de cancelar, creación y cierre del pago, y consultas de ganancias. Todo el dinero son pesos enteros.
import type { Consultable } from './bd.ts';

/** Si el dueño cancela un agendado confirmado con menos de 12 horas de anticipación, se cobra el 50 %. Justo 12 horas es gratis. */
const SEG_CANCELACION_GRATIS = 12 * 3600;

/** Lo mínimo de una solicitud para calcular el costo de cancelar. */
export interface DatosCosto {
  estado: string; modalidad: string; primerEncuentro: boolean; precio: number; comisionPorcentaje: number; segHastaInicio: number | null;
}

/** Porcentaje de comisión sobre un monto, redondeado a entero (mitad hacia arriba), sin números decimales. */
export const comisionDe = (monto: number, porcentaje: number) => Math.floor((monto * porcentaje + 50) / 100);

/**
 * Único cálculo de lo que se cobra al cancelar. Lo usan `costoCancelar`, `costoVisto` y el cierre del pago.
 * Cobra si cancela el dueño, o si `noRespondio`: el proveedor canceló porque nadie abrió tras 10 minutos en la puerta.
 * En lo demás, el proveedor, el administrador y el sistema devuelven todo.
 */
export function cobroCancelacion(f: DatosCosto, por: string, noRespondio = false): number {
  const mitad = Math.round(f.precio / 2);
  if (por === 'proveedor') return noRespondio && f.estado === 'en_puerta' ? mitad : 0;
  if (por !== 'dueno') return 0;
  switch (f.estado) {
    case 'confirmada':
      // Agendado: 50 % si faltan menos de 12 horas; llegada la hora de inicio sin que el proveedor saliera, gratis.
      return f.modalidad === 'agendado' && f.segHastaInicio !== null && f.segHastaInicio > 0 && f.segHastaInicio < SEG_CANCELACION_GRATIS ? mitad : 0;
    case 'en_camino':
      return mitad;
    case 'en_puerta':
      return f.primerEncuentro ? 0 : mitad;
    default:
      return 0;
  }
}

/** Al aceptar: se retiene el precio. Hay que llamarla dentro de la transacción del cambio de estado. */
export async function crearPago(bd: Consultable, solicitudId: string): Promise<void> {
  await bd.query(
    `insert into pagos (solicitud_id, proveedor_id, total) select id, proveedor_id, precio from solicitudes where id = $1`, [solicitudId]);
}

/** Al terminar: se cobra todo con la comisión y el pago ya copiados en la solicitud. */
export async function cerrarPagoTerminado(bd: Consultable, solicitudId: string): Promise<void> {
  await bd.query(
    `update pagos pa set estado = 'cerrado', tipo = 'servicio', cobrado = pa.total, devuelto = 0, comision = s.comision, proveedor = s.pago_proveedor,
       cerrado_en = ahora()
     from solicitudes s where s.id = pa.solicitud_id and pa.solicitud_id = $1 and pa.estado = 'retenido'`, [solicitudId]);
}

/** Al cancelar: se cobra `cobrado` (con el porcentaje copiado) y se devuelve el resto. Sin pago (aún no aceptada), no hace nada. */
export async function cerrarPagoCancelado(bd: Consultable, solicitudId: string, cobrado: number, porcentaje: number): Promise<void> {
  await bd.query(
    `update pagos set estado = 'cerrado', tipo = 'cancelacion', cobrado = $2::int, devuelto = total - $2::int, comision = $3::int,
       proveedor = $2::int - $3::int, cerrado_en = ahora()
     where solicitud_id = $1 and estado = 'retenido'`, [solicitudId, cobrado, comisionDe(cobrado, porcentaje)]);
}

// ---------- Ganancias y transferencias ----------

export interface Movimiento {
  solicitudId: string; servicio: string; tipo: 'servicio' | 'cancelacion'; en: Date; cobrado: number; comision: number; recibir: number; transferido: boolean;
}

export interface Totales { servicios: number; cobrado: number; comision: number; recibir: number; transferido: number; pendiente: number }

/** Totales de todos los pagos cerrados con cobro de un proveedor. */
export async function totalesProveedor(bd: Consultable, proveedorId: string): Promise<Totales> {
  const { rows } = await bd.query<Omit<Totales, 'pendiente'>>(
    `select (count(*) filter (where tipo = 'servicio'))::int as servicios, coalesce(sum(cobrado), 0)::int as cobrado,
       coalesce(sum(comision), 0)::int as comision, coalesce(sum(proveedor), 0)::int as recibir,
       coalesce(sum(proveedor) filter (where transferencia_id is not null), 0)::int as transferido
     from pagos where proveedor_id = $1 and estado = 'cerrado' and cobrado > 0`, [proveedorId]);
  const t = rows[0]!;
  return { ...t, pendiente: t.recibir - t.transferido };
}

export const TOTALES_VACIOS: Totales = { servicios: 0, cobrado: 0, comision: 0, recibir: 0, transferido: 0, pendiente: 0 };

/** Los 50 movimientos más recientes de un proveedor. Sin datos del dueño. */
export async function movimientosProveedor(bd: Consultable, proveedorId: string): Promise<Movimiento[]> {
  const { rows } = await bd.query<Movimiento>(
    `select pa.solicitud_id as "solicitudId", s.servicio, pa.tipo, pa.cerrado_en as en, pa.cobrado, pa.comision, pa.proveedor as recibir,
       (pa.transferencia_id is not null) as transferido
     from pagos pa join solicitudes s on s.id = pa.solicitud_id
     where pa.proveedor_id = $1 and pa.estado = 'cerrado' and pa.cobrado > 0
     order by pa.cerrado_en desc, pa.solicitud_id limit 50`, [proveedorId]);
  return rows;
}
