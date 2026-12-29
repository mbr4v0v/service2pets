// Calificaciones (R11, R12): nota pública de cada proveedor y orden de las búsquedas. Un solo lugar para ambas cosas.
import type { Consultable } from './bd.ts';

/** Con menos de 3 calificaciones no se muestra promedio ("Nuevo"). */
const MINIMO_CALIFICACIONES = 3;
/** Nota que se usa para ordenar a quien aún es nuevo. */
const NOTA_NUEVO = 4;

export interface Nota { calificacion: number | null; cantidadCalificaciones: number }

/** Promedio con un decimal (mitad hacia arriba, con enteros) desde 3 calificaciones; con menos, null. `cantidadCalificaciones` es el total. */
export async function cargarNotas(bd: Consultable, ids: string[]): Promise<Map<string, Nota>> {
  const mapa = new Map<string, Nota>();
  if (!ids.length) return mapa;
  const { rows } = await bd.query<{ proveedorId: string; n: number; suma: number }>(
    `select proveedor_id as "proveedorId", count(*)::int as n, sum(estrellas)::int as suma
     from calificaciones where proveedor_id = any($1::uuid[]) group by proveedor_id`, [ids]);
  for (const r of rows) {
    const decimas = Math.floor((r.suma * 20 + r.n) / (2 * r.n));
    mapa.set(r.proveedorId, { calificacion: r.n >= MINIMO_CALIFICACIONES ? decimas / 10 : null, cantidadCalificaciones: r.n });
  }
  return mapa;
}

export const notaDe = (mapa: Map<string, Nota>, id: string): Nota => mapa.get(id) ?? { calificacion: null, cantidadCalificaciones: 0 };

/** 0,6 × nota/5 + 0,4 × (1 − min(km/radioKm, 1)); `nota` es el promedio o 4 si es nuevo y `km` ya viene redondeado. */
const puntaje = (calificacion: number | null, km: number, radioKm: number) =>
  Math.round((0.6 * (calificacion ?? NOTA_NUEVO) / 5 + 0.4 * (1 - Math.min(km / (radioKm > 0 ? radioKm : 1), 1))) * 1e9);

/** Orden de ambas búsquedas: mayor puntaje primero; empate, menor distancia y luego id. */
export function ordenarPorPuntaje<T extends { id: string; calificacion: number | null; distanciaKm: number }>(lista: T[], radioKm: number): T[] {
  return lista.sort((a, b) =>
    puntaje(b.calificacion, b.distanciaKm, radioKm) - puntaje(a.calificacion, a.distanciaKm, radioKm)
    || a.distanciaKm - b.distanciaKm || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
