import type { Punto } from '../tipos.ts';

export interface MarcadorProveedor {
  id: string;
  lat: number;
  lng: number;
  nombre: string;
  /** Posición de más de 2 minutos: se ve atenuado. */
  antigua: boolean;
  elegido: boolean;
  /** Zona base de un proveedor (búsqueda "Otro día"): se dibuja distinto a una posición en vivo. */
  base?: boolean;
  /** Texto para lectores de pantalla y para la ayuda emergente. */
  etiqueta: string;
}

/** Una solicitud recibida (proveedor). Aproximada antes de aceptar; exacta con el servicio activo. */
export interface MarcadorSolicitud {
  id: string;
  lat: number;
  lng: number;
  /** Texto corto dentro del marcador, por ejemplo el número de la solicitud. */
  texto: string;
  exacto: boolean;
  elegido: boolean;
  etiqueta: string;
}

/** El proveedor que va en camino o está en servicio, visto por el dueño. */
export interface MarcadorServicio {
  lat: number;
  lng: number;
  nombre: string;
  antigua: boolean;
  etiqueta: string;
}

/**
 * El mapa se crea una sola vez por visita y vive fuera de React: las pantallas solo lo colocan en su lugar.
 * Los marcadores se mueven y se actualizan sin recrearse.
 */
export interface Mapa {
  montar(contenedor: HTMLElement): void;
  desmontar(): void;
  /** Avisa que el contenedor volvió a verse (por ejemplo, al pasar de la lista al mapa). */
  mostrado(): void;
  configurar(centro: Punto, radioKm: number): void;
  /**
   * Acerca el mapa a esos puntos (sin puntos: la zona completa). Solo actúa si `firma` (el conjunto de marcadores) cambió
   * y la persona no movió el mapa; con `reiniciar` (otra ubicación elegida) actúa siempre. Volver a montar también reinicia.
   */
  encuadrar(puntos: Punto[], firma: string, reiniciar?: boolean): void;
  /** Marcador del punto del servicio, distinto del de los proveedores. */
  fijarPunto(punto: Punto | null, etiqueta: string): void;
  fijarProveedores(lista: MarcadorProveedor[], alElegir: (id: string) => void): void;
  /** Solicitudes recibidas por el proveedor, con un marcador distinto al de los proveedores. */
  fijarSolicitudes(lista: MarcadorSolicitud[], alElegir: (id: string) => void): void;
  /** Posición propia del proveedor (solo la ve él). */
  fijarPosicionPropia(punto: Punto | null, etiqueta: string): void;
  /** Proveedor en camino o en servicio, en movimiento, visto por el dueño. */
  fijarProveedorServicio(marcador: MarcadorServicio | null): void;
  /** Con una función, un toque en el mapa la llama con ese punto. Con null, el mapa solo se mira. */
  alTocar(llamar: ((punto: Punto) => void) | null): void;
  /** Se llama si el mapa deja de servir (Google no carga, rechaza la clave o se agota el límite). */
  alFallar(llamar: (motivo: string) => void): void;
}
