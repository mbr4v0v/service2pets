import type { ConfigMapa, Zona } from '../tipos.ts';
import { crearMapaGoogle } from './google.ts';
import { crearMapaSimulado } from './simulado.ts';
import type { Mapa } from './tipos.ts';

export type { Mapa, MarcadorProveedor, MarcadorServicio, MarcadorSolicitud } from './tipos.ts';

let unico: Promise<Mapa> | null = null;

/**
 * Un solo mapa por visita: se crea la primera vez que alguien abre la búsqueda y se conserva al cambiar de
 * pantalla, de filtro o de lista. Si falla, no se vuelve a intentar hasta recargar la página.
 */
export function obtenerMapa(config: ConfigMapa, zonas: Zona[]): Promise<Mapa> {
  unico ??= config.modo === 'google' && config.clave && config.mapId ? crearMapaGoogle(config) : Promise.resolve(crearMapaSimulado(zonas));
  return unico;
}
