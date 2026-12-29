// Estados de una solicitud (R1). Sin importaciones: lo usan la disponibilidad, la limpieza y las rutas.
export const ESTADOS_SOLICITUD = ['solicitada', 'confirmada', 'en_camino', 'en_puerta', 'en_curso', 'terminada', 'rechazada', 'vencida', 'cancelada'] as const;
export type EstadoSolicitud = (typeof ESTADOS_SOLICITUD)[number];

/**
 * Activo: se ven los datos exactos (S4, M8). No significa que el proveedor esté ocupado ahora:
 * un agendado confirmado para otro día es activo, pero no está "en servicio ahora" (ver `enServicioAhora`).
 */
export const ACTIVOS: readonly EstadoSolicitud[] = ['confirmada', 'en_camino', 'en_puerta', 'en_curso'];
export const ABIERTOS: readonly EstadoSolicitud[] = ['solicitada', ...ACTIVOS];
export const FINALES: readonly EstadoSolicitud[] = ['terminada', 'rechazada', 'vencida', 'cancelada'];

export const esActivo = (e: string) => (ACTIVOS as readonly string[]).includes(e);
/** En servicio ahora: con él se decide la búsqueda inmediata, aceptar posición, borrar posición, `servicioActivo` y `ocupado`. */
export const enServicioAhora = (estado: string, modalidad: string) =>
  estado === 'en_camino' || estado === 'en_puerta' || estado === 'en_curso' || (estado === 'confirmada' && modalidad === 'inmediato');
export const esFinal = (e: string) => (FINALES as readonly string[]).includes(e);

/** Listas fijas para SQL. Nunca incluyen datos de la persona. */
const sql = (lista: readonly string[]) => lista.map((e) => `'${e}'`).join(', ');
export const SQL_ACTIVOS = sql(ACTIVOS);
export const SQL_ABIERTOS = sql(ABIERTOS);
export const SQL_FINALES = sql(FINALES);
/** Lo mismo que `enServicioAhora`, para SQL, con el alias de la tabla de solicitudes. */
export const sqlEnServicio = (a: string) =>
  `(${a}.estado in ('en_camino', 'en_puerta', 'en_curso') or (${a}.estado = 'confirmada' and ${a}.modalidad = 'inmediato'))`;

/** La solicitud inmediata vence a los 5 minutos; la agendada, a las 4 horas o al llegar su inicio (R2). */
export const MINUTOS_VENCIMIENTO = 5;
export const HORAS_VENCIMIENTO_AGENDADO = 4;

/** Si el dueño no responde en la puerta en este plazo, el proveedor puede cancelar sin perjuicio (R14). */
export const SEG_ESPERA_PUERTA = 600;

/** Con esta ficha se queda el proveedor al terminar: sin peso, salud, veterinario ni contacto de emergencia. */
export const SQL_PERRO_PUBLICO = `perro - 'pesoKg' - 'vacunasAlDia' - 'alergiasMedicamentos' - 'tieneFoto' - 'veterinario' - 'emergencia'`;
