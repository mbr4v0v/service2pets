import type { Autor, Conducta, Estado, EstadoSolicitud, Tamano, TipoServicio } from './tipos.ts';

export const SERVICIOS: Record<TipoServicio, string> = {
  paseo30: 'Paseo de 30 minutos',
  paseo60: 'Paseo de 60 minutos',
  cuidado: 'Cuidado en casa del dueño (1 hora)',
};
export const TIPOS_SERVICIO = Object.keys(SERVICIOS) as TipoServicio[];

export const TAMANOS: Record<Tamano, string> = {
  pequeno: 'Pequeño, hasta 10 kg',
  mediano: 'Mediano, más de 10 y hasta 25 kg',
  grande: 'Grande, más de 25 kg',
};

export const CONDUCTAS: Record<Conducta, string> = {
  buena: 'Tranquila',
  temerosa: 'Miedosa o tímida',
  reactiva: 'Reactiva: ladra, tira o gruñe',
};

export const ESTADOS: Record<Estado, string> = {
  pendiente: 'Pendiente',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  suspendido: 'Suspendido',
};

export const numero = (n: number) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(n);
export const pesos = (n: number) => `$${new Intl.NumberFormat('es-CL', { useGrouping: 'always' }).format(n)}`;

/**
 * Convierte lo escrito a número. Si no se puede, devuelve el texto, para que la API explique el error;
 * si está vacío, undefined.
 */
export function leerNumero(texto: string): number | string | undefined {
  const limpio = texto.trim().replace(',', '.');
  if (!limpio) return undefined;
  return /^-?\d+(\.\d+)?$/.test(limpio) ? Number(limpio) : texto;
}

/** Igual que leerNumero, pero acepta puntos de miles y el signo peso: "$12.500". */
export function leerPesos(texto: string): number | string | undefined {
  const limpio = texto.trim().replace(/^\$\s*/, '');
  return leerNumero(/^\d{1,3}(\.\d{3})+$/.test(limpio) ? limpio.replaceAll('.', '') : limpio);
}

/** "hace 12 s", "hace 3 min". */
export function haceTexto(segundos: number): string {
  if (segundos < 60) return `hace ${segundos} s`;
  return `hace ${Math.floor(segundos / 60)} min`;
}

export const ESTADOS_SOLICITUD: Record<EstadoSolicitud, string> = {
  solicitada: 'Esperando respuesta',
  confirmada: 'Aceptada',
  en_camino: 'En camino',
  en_puerta: 'En la puerta',
  en_curso: 'En curso',
  terminada: 'Terminada',
  rechazada: 'Rechazada',
  vencida: 'Vencida',
  cancelada: 'Cancelada',
};

export const AUTORES: Record<Autor, string> = {
  dueno: 'el dueño', proveedor: 'el proveedor', administrador: 'el administrador', sistema: 'el sistema',
};

/** Motivos que pone el sistema, escritos como código en la API. */
export const MOTIVOS_SISTEMA: Record<string, string> = {
  proveedor_ocupado: 'El proveedor ya aceptó otro servicio que coincide con este horario.',
  cliente_no_respondio: 'El cliente no respondió en la puerta.',
  proveedor_suspendido: 'El proveedor fue suspendido.',
  no_realizado: 'El servicio no se realizó: el proveedor no salió a la hora acordada.',
};
export const motivoLegible = (motivo: string) => MOTIVOS_SISTEMA[motivo] ?? motivo;

const CHILE = 'America/Santiago';
const OPCIONES_HORA = { timeZone: CHILE, hourCycle: 'h23' } as const;
export const horaChile = (iso: string | number | Date) => new Date(iso).toLocaleTimeString('es-CL', { ...OPCIONES_HORA, hour: '2-digit', minute: '2-digit' });
export const fechaHoraChile = (iso: string | number | Date) =>
  new Date(iso).toLocaleString('es-CL', { ...OPCIONES_HORA, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** ": a unos 8 min a pie (aprox.)", o nada si no hay posición vigente. */
export const llegadaTexto = (s: { etaMin: number | null }) => (s.etaMin === null ? '' : `: a unos ${s.etaMin} min a pie (aprox.)`);

/** "4:32" */
export const cuentaRegresiva = (segundos: number) => `${Math.floor(Math.max(0, segundos) / 60)}:${String(Math.max(0, segundos) % 60).padStart(2, '0')}`;

// ---------- Fechas y horas en hora de Chile, aunque el celular tenga otra zona ----------

function partesChile(fecha: Date): Record<string, string> {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: CHILE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(fecha)) o[p.type] = p.value;
  return o;
}

/** "2026-12-23": el día en Chile de un instante. */
export function diaChile(iso: string | number | Date): string {
  const p = partesChile(new Date(iso));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Suma días a un "YYYY-MM-DD". */
export function sumarDias(dia: string, n: number): string {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a!, m! - 1, d! + n, 12)).toISOString().slice(0, 10);
}

/** Fecha y hora en Chile, `minutos` desde ahora y redondeadas hacia arriba a un cuarto de hora. */
export function ahoraChile(minutos = 0): { fecha: string; hora: string } {
  const t = Math.ceil((Date.now() + minutos * 60_000) / 900_000) * 900_000;
  const p = partesChile(new Date(t));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const diaLargo = (dia: string) => {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a!, m! - 1, d!, 12)).toLocaleDateString('es-CL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
};

/** "Hoy", "Mañana" o "martes 23 de diciembre". Con `conFecha`, también la fecha en Hoy y Mañana. */
export function etiquetaDia(dia: string, conFecha = false): string {
  const hoy = diaChile(Date.now());
  const rel = dia === hoy ? 'Hoy' : dia === sumarDias(hoy, 1) ? 'Mañana' : null;
  if (!rel) return mayuscula(diaLargo(dia));
  return conFecha ? `${rel}, ${diaLargo(dia)}` : rel;
}

/** "Mañana, 10:00" o "Martes 23 de diciembre, 10:00". */
export const cuandoTexto = (iso: string) => `${etiquetaDia(diaChile(iso))}, ${horaChile(iso)}`;

/** "Responde antes de las 14:30" y, si no es hoy, el día. */
export function vencimientoTexto(iso: string): string {
  const dia = diaChile(iso);
  return `Responde antes de las ${horaChile(iso)}${dia === diaChile(Date.now()) ? '' : ` (${etiquetaDia(dia).toLowerCase()})`}`;
}

/** Los próximos 14 días, desde hoy, en hora de Chile. */
export function proximosDias(): { id: string; nombre: string }[] {
  const hoy = diaChile(Date.now());
  return Array.from({ length: 15 }, (_, i) => { const d = sumarDias(hoy, i); return { id: d, nombre: etiquetaDia(d, true) }; });
}

/** "00:00", "00:15", … "23:45" (y "24:00" si `conFin`). */
export function horasCadaCuarto(conFin = false): { id: string; nombre: string }[] {
  const l = Array.from({ length: 96 }, (_, i) => { const h = `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`; return { id: h, nombre: h }; });
  return conFin ? [...l, { id: '24:00', nombre: '24:00' }] : l;
}

/** "★ 4,6 (12)" o "Nuevo". */
export const notaTexto = (calificacion: number | null, cantidad?: number) =>
  (calificacion === null ? 'Nuevo' : `★ ${numero(calificacion)}${cantidad === undefined ? '' : ` (${cantidad})`}`);

export const DIAS_SEMANA = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const;

// ---------- Pago simulado y calificaciones ----------

/** Se dice donde se ven montos cobrados, devueltos o transferidos. */
export const AVISO_SIMULADO = 'Todo el dinero es simulado: no se mueve dinero real.';

/** "1 estrella" o "3 estrellas". */
export const estrellasTexto = (n: number) => `${n} ${n === 1 ? 'estrella' : 'estrellas'}`;

export const TIPOS_MOVIMIENTO = { servicio: 'Servicio terminado', cancelacion: 'Cancelación con cobro' } as const;
