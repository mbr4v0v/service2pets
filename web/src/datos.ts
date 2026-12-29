import { useCallback, useEffect, useState } from 'react';
import { api, mensajeDe } from './api.ts';

export interface Carga<T> {
  datos: T | null;
  error: string | null;
  reintentar: () => void;
}

/** Consulta una ruta de la API al mostrar la pantalla y cada vez que cambia la ruta. */
export function useDatos<T>(ruta: string): Carga<T> {
  const [estado, setEstado] = useState<{ ruta: string; datos: T | null; error: string | null }>({ ruta, datos: null, error: null });
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    let vigente = true;
    api<T>('GET', ruta).then(
      (datos) => vigente && setEstado({ ruta, datos, error: null }),
      (e: unknown) => vigente && setEstado({ ruta, datos: null, error: mensajeDe(e) }),
    );
    return () => { vigente = false; };
  }, [ruta, vuelta]);

  const reintentar = useCallback(() => {
    setEstado({ ruta, datos: null, error: null });
    setVuelta((v) => v + 1);
  }, [ruta]);

  // Al cambiar de ruta no se muestran los datos de la anterior.
  const actual = estado.ruta === ruta ? estado : { datos: null, error: null };
  return { datos: actual.datos, error: actual.error, reintentar };
}

/** Reúne dos consultas en una sola carga. */
export function juntar<A, B>(a: Carga<A>, b: Carga<B>): Carga<[A, B]> {
  return {
    datos: a.datos && b.datos ? [a.datos, b.datos] : null,
    error: a.error ?? b.error,
    reintentar: () => { a.reintentar(); b.reintentar(); },
  };
}
