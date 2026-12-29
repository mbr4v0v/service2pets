import { useEffect, useState, type RefObject } from 'react';
import { useDatos, juntar, type Carga } from '../datos.ts';
import type { ConfigMapa, Zona } from '../tipos.ts';
import { obtenerMapa } from './index.ts';
import type { Mapa } from './tipos.ts';

export const FALLO_MAPA = 'No pudimos mostrar el mapa de Google (no cargó, rechazó la clave o se agotó el límite gratuito). Sigue con la lista: tiene los mismos datos.';

/** Configuración del mapa y zonas, para quien vaya a mostrarlo. */
export const useDatosMapa = (): Carga<[ConfigMapa, { zonas: Zona[] }]> =>
  juntar(useDatos<ConfigMapa>('/mapa/configuracion'), useDatos<{ zonas: Zona[] }>('/zonas'));

/**
 * Pide el mapa único de la visita y lo coloca en `contenedor` mientras la pantalla esté abierta. Buscar, Servicios y Proveedor
 * comparten el mismo: Google se carga una sola vez por visita. Al salir se quitan todos los marcadores de esa pantalla.
 */
export function useMapa(config: ConfigMapa, zonas: Zona[], contenedor: RefObject<HTMLDivElement | null>) {
  const [estado, setEstado] = useState<{ mapa: Mapa | null; fallo: string | null }>({ mapa: null, fallo: null });
  useEffect(() => {
    let vigente = true;
    obtenerMapa(config, zonas).then((mapa) => {
      if (!vigente) return;
      mapa.configurar(config.centro, config.radioKm);
      mapa.alFallar(() => { if (vigente) setEstado({ mapa: null, fallo: FALLO_MAPA }); });
      setEstado((previo) => (previo.fallo ? previo : { mapa, fallo: null }));
    }, () => { if (vigente) setEstado({ mapa: null, fallo: FALLO_MAPA }); });
    return () => { vigente = false; };
  }, [config, zonas]);

  const { mapa } = estado;
  useEffect(() => {
    if (!mapa || !contenedor.current) return;
    mapa.montar(contenedor.current);
    return () => {
      mapa.alTocar(null);
      mapa.fijarProveedores([], () => {});
      mapa.fijarSolicitudes([], () => {});
      mapa.fijarPosicionPropia(null, '');
      mapa.fijarProveedorServicio(null);
      mapa.fijarPunto(null, '');
      mapa.desmontar();
    };
  }, [mapa, contenedor]);
  return estado;
}
