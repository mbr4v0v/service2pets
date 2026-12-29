export type Estado = 'pendiente' | 'aprobado' | 'rechazado' | 'suspendido';
export type TipoServicio = 'paseo30' | 'paseo60' | 'cuidado';
export type Tamano = 'pequeno' | 'mediano' | 'grande';
export type Conducta = 'buena' | 'temerosa' | 'reactiva';

export interface Usuario {
  id: string;
  nombre: string;
  correo: string;
  telefono: string;
  esAdmin: boolean;
  estadoProveedor: Estado | null;
}

export interface Perro {
  id: string;
  nombre: string;
  raza: string;
  edadAnios: number;
  pesoKg: number;
  fotoId: string | null;
  microchip: string | null;
  vacunasAlDia: boolean;
  vacunasDetalle: string | null;
  alergiasMedicamentos: string | null;
  conductaPersonas: Conducta;
  conductaPerros: Conducta;
  mordeduras: boolean;
  mordedurasDetalle: string | null;
  potencialmentePeligroso: boolean;
  veterinarioNombre: string | null;
  veterinarioTelefono: string | null;
  emergenciaNombre: string;
  emergenciaTelefono: string;
}

export interface Referencia { nombre: string; telefono: string; relacion: string }

export interface Perfil {
  servicios: { tipo: TipoServicio; precio: number }[];
  tamanos: Tamano[];
  zonaBaseId: string;
  distanciaMaximaKm: number;
}

export interface Proveedor {
  id: string;
  estado: Estado;
  motivo: string | null;
  fotoId: string;
  presentacion: string;
  experiencia: string;
  referencias: Referencia[];
  perfil: Perfil | null;
  perfilCompleto: boolean;
}

export interface ProveedorConContacto extends Proveedor {
  usuarioId: string;
  nombre: string;
  correo: string;
  telefono: string;
}

export interface Ajustes {
  puntoCentralId: string;
  radioKm: number;
  comisionPorcentaje: number;
  serviciosActivos: { paseo: boolean; cuidado: boolean };
  precios: Record<TipoServicio, { min: number; max: number }>;
}

export interface Zona { id: string; nombre: string; lat: number; lng: number }

export interface Punto { lat: number; lng: number }

export type MotivoNoVisible = 'no_disponible' | 'ocupado' | 'sin_posicion' | 'posicion_antigua' | 'sin_servicio_activo' | 'fuera_de_zona';

export interface Disponibilidad {
  disponible: boolean;
  visible: boolean;
  motivoNoVisible: MotivoNoVisible | null;
  posicionHaceSeg: number | null;
  servicioActivo: boolean;
}

export interface ConfigMapa {
  modo: 'google' | 'simulado';
  clave: string | null;
  mapId: string | null;
  buscaDirecciones: boolean;
  centro: Punto;
  radioKm: number;
}

export interface Direccion {
  id: string;
  nombre: string;
  texto: string;
  detalle: string | null;
  lat: number | null;
  lng: number | null;
  origen: 'google' | 'gps' | 'mapa';
  placeId: string | null;
  dentroDeZona: boolean;
  distanciaCentroKm: number | null;
}

export interface ResultadoGeo { texto: string; lat: number; lng: number; placeId: string }

export interface ProveedorCercano {
  id: string;
  nombre: string;
  servicios: { tipo: TipoServicio; precio: number }[];
  tamanos: Tamano[];
  calificacion: number | null;
  cantidadCalificaciones?: number;
  distanciaKm: number;
  lat: number;
  lng: number;
  antigua: boolean;
}

/** Proveedor de la búsqueda "Otro día": se ubica en su zona base, nunca por su posición. */
export interface ProveedorAgendable {
  id: string;
  nombre: string;
  servicios: { tipo: TipoServicio; precio: number }[];
  tamanos: Tamano[];
  calificacion: number | null;
  cantidadCalificaciones?: number;
  /** Distancia de su zona base al punto elegido. */
  distanciaKm: number;
  lat: number;
  lng: number;
  zonaBase: string;
}

export interface TramoHorario { dia: number; desde: string; hasta: string }
export interface Bloqueo { id: string; desde: string; hasta: string; motivo: string | null }
export interface HorarioProveedor { dias: TramoHorario[]; bloqueos: Bloqueo[] }

export interface PerfilPublico {
  id: string;
  nombre: string;
  servicios: { tipo: TipoServicio; precio: number }[];
  tamanos: Tamano[];
  presentacion: string;
  experiencia: string;
  calificacion: number | null;
  cantidadCalificaciones?: number;
}

// ---------- Servicios ----------

export type EstadoSolicitud = 'solicitada' | 'confirmada' | 'en_camino' | 'en_puerta' | 'en_curso' | 'terminada' | 'rechazada' | 'vencida' | 'cancelada';
export type Autor = 'dueno' | 'proveedor' | 'administrador' | 'sistema';

interface SolicitudComun {
  id: string;
  estado: EstadoSolicitud;
  servicio: TipoServicio;
  modalidad: 'inmediato' | 'agendado';
  /** Hora del servicio agendado (ISO); null si es inmediato. */
  inicio: string | null;
  fin: string | null;
  precio: number;
  nota: string | null;
  primerEncuentro: boolean;
  creadaEn: string;
  venceEn: string;
  venceEnSeg: number | null;
  motivo: string | null;
  canceladaPor: 'dueno' | 'proveedor' | 'administrador' | 'sistema' | null;
  conCosto: boolean;
  /** En la puerta: segundos que faltan para cumplir 10 minutos de espera. */
  esperaPuertaSeg: number | null;
  historial: { estado: EstadoSolicitud; por: Autor; en: string }[];
  notaFinal: string | null;
  tieneFotoFinal: boolean;
  emergencia: boolean;
}

/** Pago simulado visto por el dueño. `cobrado` y `devuelto` son null mientras está retenido. */
export interface PagoDueno { estado: 'retenido' | 'cerrado'; total: number; cobrado: number | null; devuelto: number | null }
export interface PagoProveedor { estado: 'retenido' | 'cerrado'; cobrado: number | null; comision: number | null; recibe: number | null }
export interface PagoAdmin { estado: 'retenido' | 'cerrado'; total: number; cobrado: number | null; devuelto: number | null; comision: number | null; recibe: number | null }

export interface SolicitudDueno extends SolicitudComun {
  rol: 'dueno';
  /** Lo que se cobraría si cancela ahora: entero; null si ya no puede cancelar. */
  costoCancelar: number | null;
  /** Estrellas que puso (1 a 5); null si aún no califica. */
  calificacion: number | null;
  /** null en lo cancelado antes del pago simulado, y en rechazadas y vencidas. */
  pago: PagoDueno | null;
  /** Teléfono de la otra persona para wa.me; solo con el servicio confirmado o en marcha. */
  contactoWhatsapp: string | null;
  /** Minutos a pie, aproximados; solo mientras viene en camino. */
  etaMin: number | null;
  perro: { id: string | null; nombre: string };
  direccion: { texto: string; detalle: string | null };
  proveedor: { id: string; nombre: string; telefono?: string };
  posicionProveedor: { lat: number; lng: number; haceSeg: number; antigua: boolean } | null;
  lugar: { lat: number; lng: number; distanciaKm: number | null } | null;
}

export interface SolicitudProveedor extends SolicitudComun {
  rol: 'proveedor';
  sinPerjuicio: boolean;
  contactoWhatsapp: string | null;
  pago: PagoProveedor | null;
  pagoProveedor: number;
  comision: number;
  dueno: { nombre: string; telefono?: string };
  perro: {
    nombre: string; raza: string; edadAnios: number; tamano: Tamano; conductaPersonas: Conducta; conductaPerros: Conducta;
    mordeduras: boolean; mordedurasDetalle: string | null;
    pesoKg?: number; vacunasAlDia?: boolean; alergiasMedicamentos?: string | null; tieneFoto?: boolean;
    veterinario?: { nombre: string | null; telefono: string | null }; emergencia?: { nombre: string; telefono: string };
  };
  lugar: { lat: number; lng: number; distanciaKm: number | null; aproximado: boolean; texto?: string; detalle?: string | null } | null;
  autorizacionVeterinaria?: { montoMaximo: number };
}

export interface SolicitudAdmin {
  id: string;
  estado: EstadoSolicitud;
  servicio: TipoServicio;
  modalidad: 'inmediato' | 'agendado';
  inicio: string | null;
  fin: string | null;
  precio: number;
  comision: number;
  pagoProveedor: number;
  canceladaPor: 'dueno' | 'proveedor' | 'administrador' | 'sistema' | null;
  destacado: boolean;
  sinPerjuicio?: boolean;
  pago?: PagoAdmin | null;
  emergencia: boolean;
  creadaEn: string;
  motivo: string | null;
  conCosto: boolean;
  primerEncuentro: boolean;
  nota: string | null;
  notaFinal: string | null;
  perro: { nombre: string };
  direccion: { texto: string; detalle: string | null };
  dueno: { id: string; nombre: string; telefono: string };
  proveedor: { id: string; nombre: string; telefono: string };
  historial: { estado: EstadoSolicitud; por: Autor; en: string }[];
  reportes?: Reporte[];
}

export interface Reporte {
  id: string;
  solicitudId: string;
  tipo: 'emergencia' | 'problema';
  descripcion: string;
  estado: 'abierto' | 'resuelto';
  creadoEn: string;
  notaResolucion: string | null;
}

export interface Autorizacion { montoMaximo: number; autorizadaEn: string }

// ---------- Ganancias y pagos (todo simulado) ----------

export interface MovimientoPago {
  solicitudId: string;
  servicio: TipoServicio;
  tipo: 'servicio' | 'cancelacion';
  en: string;
  cobrado: number;
  comision: number;
  recibir: number;
  transferido: boolean;
}

export interface Ganancias {
  totales: { servicios: number; cobrado: number; comision: number; recibir: number; transferido: number; pendiente: number };
  movimientos: MovimientoPago[];
}

export interface ResumenPagos {
  resumen: { retenido: number; cobrado: number; comision: number; devuelto: number; transferido: number; pendiente: number };
  proveedores: { proveedorId: string; nombre: string; recibir: number; transferido: number; pendiente: number }[];
}

export interface Transferencia { id: string; monto: number; referencia: string | null; en: string }

export interface PagosDeProveedor {
  proveedor: { id: string; nombre: string };
  pendiente: number;
  movimientos: MovimientoPago[];
  transferencias: Transferencia[];
}

// ---------- Datos de una persona (administrador) ----------

export interface Persona {
  id: string;
  nombre: string;
  correo: string;
  telefono: string;
  esAdmin: boolean;
  creadoEn: string;
  proveedorId: string | null;
}

export interface EntregaDatos {
  secciones: { titulo: string; registros: Record<string, string | number | boolean | null>[] }[];
  fotos: { titulo: string; tipo: string; datos: string }[];
}
