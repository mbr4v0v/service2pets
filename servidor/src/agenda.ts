// Servicios agendados: horas de Chile, intervalos de compromiso, choques (R4), horario y bloqueos (C3).
import type { Consultable } from './bd.ts';
import { validacion } from './errores.ts';
import { SQL_ACTIVOS, sqlEnServicio } from './estados.ts';

export const ZONA_HORARIA = 'America/Santiago';
export const MIN_TRASLADO = 30;
const MS_MIN = 60_000;
/** Un agendado exige al menos 12 horas de anticipación y se agenda hasta 14 días adelante (R3). */
export const SEG_ANTICIPACION = 12 * 3600;
export const SEG_MAXIMO = 14 * 24 * 3600;
/** El proveedor puede salir desde 60 minutos antes de `inicio`. */
export const MIN_SALIDA_ANTES = 60;

export const duracionMin = (servicio: string): number => (servicio === 'paseo30' ? 30 : 60);

// ---------- Fragmentos de SQL del compromiso ----------

const SQL_DURACION = (a: string) => `(case ${a}.servicio when 'paseo30' then 30 else 60 end)`;

/** Inicio del compromiso: el guardado; si es un inmediato aún solicitado, la hora actual. */
export const SQL_COMP_INICIO = (a: string) => `coalesce(${a}.inicio, ahora())`;
/** Fin del compromiso. En servicio ahora nunca queda antes de la hora actual (un servicio puede alargarse). */
export const SQL_COMP_FIN = (a: string) =>
  `coalesce(case when ${sqlEnServicio(a)} then greatest(${a}.fin, ahora()) else ${a}.fin end, ` +
  `ahora() + make_interval(mins => ${MIN_TRASLADO} + ${SQL_DURACION(a)}))`;

/** Condición de choque (R4) de la solicitud `a` con el intervalo `[$ini, $fin]`; el margen de traslado es de 30 minutos. */
export const SQL_CHOCA = (a: string, ini: string, fin: string) =>
  `${SQL_COMP_INICIO(a)} < ${fin}::timestamptz + interval '${MIN_TRASLADO} minutes' and ${ini}::timestamptz < ${SQL_COMP_FIN(a)} + interval '${MIN_TRASLADO} minutes'`;

/** Servicios del proveedor `p` que no caben ahora por chocar con sus compromisos activos (búsqueda inmediata). */
export const SQL_OCUPADOS = (p: string) =>
  `array(select t.tipo from (values ('paseo30', 30), ('paseo60', 60), ('cuidado', 60)) as t(tipo, dur)
     where exists (select 1 from solicitudes s where s.proveedor_id = ${p}.id and s.estado in (${SQL_ACTIVOS})
       and ${SQL_CHOCA('s', 'ahora()', `(ahora() + make_interval(mins => ${MIN_TRASLADO} + t.dur))`)}))`;

// ---------- Horas de Chile ----------

export interface Hueco {
  inicio: Date;
  /** Segundos desde ahora hasta `inicio` (negativo si ya pasó). */
  segHasta: number;
  /** Minutos de reloj de pared (hora de Chile) desde 1970-01-01 00:00: inicio y fin de 30 y de 60 minutos. */
  local: { inicio: number; fin30: number; fin60: number };
}

/**
 * Convierte fecha y hora de Chile a un instante con PostgreSQL (incluye el cambio de hora). Una hora que no existe
 * (por ejemplo, la que se salta al adelantar el reloj) es un error 400.
 */
export async function convertirHora(bd: Consultable, fecha: string, hora: string, campo = 'hora'): Promise<Hueco> {
  const { rows } = await bd.query<{ inicio: Date; existe: boolean; segHasta: number; l0: number; l30: number; l60: number }>(
    `select t.inicio, (t.inicio at time zone '${ZONA_HORARIA}') = t.pared as existe,
       extract(epoch from t.inicio - ahora())::float8 as "segHasta",
       floor(extract(epoch from t.pared) / 60)::int as l0,
       floor(extract(epoch from ((t.inicio + interval '30 minutes') at time zone '${ZONA_HORARIA}')) / 60)::int as l30,
       floor(extract(epoch from ((t.inicio + interval '60 minutes') at time zone '${ZONA_HORARIA}')) / 60)::int as l60
     from (select ($1::date + $2::time) as pared, (($1::date + $2::time) at time zone '${ZONA_HORARIA}') as inicio) t`, [fecha, hora]);
  const r = rows[0]!;
  if (!r.existe) throw validacion({ [campo]: 'Esa hora no existe en Chile por el cambio de hora. Elige otra.' });
  return { inicio: r.inicio, segHasta: r.segHasta, local: { inicio: r.l0, fin30: r.l30, fin60: r.l60 } };
}

export const finLocal = (h: Hueco, servicio: string) => (duracionMin(servicio) === 30 ? h.local.fin30 : h.local.fin60);
export const finInstante = (inicio: Date, servicio: string) => new Date(inicio.getTime() + duracionMin(servicio) * MS_MIN);

// ---------- Horario, bloqueos y choques ----------

export interface Tramo { dia: number; desde: number; hasta: number }
export interface Intervalo { inicio: Date; fin: Date }

const poner = <T>(mapa: Map<string, T[]>, id: string, valor: T) => {
  const lista = mapa.get(id);
  if (lista) lista.push(valor);
  else mapa.set(id, [valor]);
};

export async function cargarHorarios(bd: Consultable, ids: string[]): Promise<Map<string, Tramo[]>> {
  const { rows } = await bd.query<Tramo & { proveedorId: string }>(
    `select proveedor_id as "proveedorId", dia, desde, hasta from proveedor_horario where proveedor_id = any($1::uuid[]) order by dia, desde`, [ids]);
  const mapa = new Map<string, Tramo[]>();
  for (const r of rows) poner(mapa, r.proveedorId, { dia: r.dia, desde: r.desde, hasta: r.hasta });
  return mapa;
}

/** Bloqueos que aún no terminaron. */
export async function cargarBloqueos(bd: Consultable, ids: string[]): Promise<Map<string, Intervalo[]>> {
  const { rows } = await bd.query<{ proveedorId: string; desde: Date; hasta: Date }>(
    `select proveedor_id as "proveedorId", desde, hasta from proveedor_bloqueos where proveedor_id = any($1::uuid[]) and hasta > ahora()`, [ids]);
  const mapa = new Map<string, Intervalo[]>();
  for (const r of rows) poner(mapa, r.proveedorId, { inicio: r.desde, fin: r.hasta });
  return mapa;
}

/** Intervalos de compromiso de los servicios activos de cada proveedor. */
export async function cargarCompromisos(bd: Consultable, ids: string[]): Promise<Map<string, Intervalo[]>> {
  const { rows } = await bd.query<{ proveedorId: string; inicio: Date; fin: Date }>(
    `select s.proveedor_id as "proveedorId", ${SQL_COMP_INICIO('s')} as inicio, ${SQL_COMP_FIN('s')} as fin
     from solicitudes s where s.proveedor_id = any($1::uuid[]) and s.estado in (${SQL_ACTIVOS})`, [ids]);
  const mapa = new Map<string, Intervalo[]>();
  for (const r of rows) poner(mapa, r.proveedorId, { inicio: r.inicio, fin: r.fin });
  return mapa;
}

/** R4: dos intervalos chocan si cada uno empieza antes de que el otro termine más 30 minutos. Justo 30 minutos no choca. */
export const chocan = (a: Intervalo, b: Intervalo) =>
  a.inicio.getTime() < b.fin.getTime() + MIN_TRASLADO * MS_MIN && b.inicio.getTime() < a.fin.getTime() + MIN_TRASLADO * MS_MIN;

export const superpuestos = (a: Intervalo, b: Intervalo) => a.inicio < b.fin && b.inicio < a.fin;

/**
 * ¿Algún tramo del horario (o varios contiguos) cubre todo el servicio? Todo en hora de pared de Chile: `ini` y `fin`
 * son minutos desde 1970-01-01 00:00. Los tramos "hasta 24:00" y "desde 00:00" del día siguiente se juntan.
 */
export function cubreHorario(tramos: Tramo[], ini: number, fin: number): boolean {
  const huecos: [number, number][] = [];
  for (let d = Math.floor(ini / 1440); d <= Math.floor(fin / 1440); d++) {
    const dia = ((d % 7) + 3) % 7 + 1; // 1970-01-01 fue jueves (4)
    for (const t of tramos) if (t.dia === dia) huecos.push([d * 1440 + t.desde, d * 1440 + t.hasta]);
  }
  huecos.sort((a, b) => a[0] - b[0]);
  let actual: [number, number] | undefined;
  for (const h of huecos) {
    if (actual && h[0] <= actual[1]) actual[1] = Math.max(actual[1], h[1]);
    else {
      if (actual && actual[0] <= ini && fin <= actual[1]) return true;
      actual = [h[0], h[1]];
    }
  }
  return actual !== undefined && actual[0] <= ini && fin <= actual[1];
}

/** ¿Choca el intervalo con algún servicio activo del proveedor? `excluirId` deja fuera una solicitud. Hay que llamarla con el proveedor bloqueado. */
export async function hayChoque(bd: Consultable, proveedorId: string, intervalo: Intervalo, excluirId: string | null): Promise<boolean> {
  const { rowCount } = await bd.query(
    `select 1 from solicitudes s where s.proveedor_id = $1 and s.estado in (${SQL_ACTIVOS})
       and ($4::uuid is null or s.id <> $4::uuid) and ${SQL_CHOCA('s', '$2', '$3')}`,
    [proveedorId, intervalo.inicio, intervalo.fin, excluirId]);
  return (rowCount ?? 0) > 0;
}

/** ¿Se superpone el intervalo con un bloqueo vigente del proveedor? */
export async function hayBloqueo(bd: Consultable, proveedorId: string, intervalo: Intervalo): Promise<boolean> {
  const { rowCount } = await bd.query(
    `select 1 from proveedor_bloqueos where proveedor_id = $1 and desde < $3 and hasta > $2`, [proveedorId, intervalo.inicio, intervalo.fin]);
  return (rowCount ?? 0) > 0;
}

/** "HH:MM" a minutos, y al revés. 1440 es "24:00". */
export const aMinutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
export const aHora = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
