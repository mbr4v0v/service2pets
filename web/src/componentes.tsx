import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import type { Carga } from './datos.ts';
import { ESTADOS, SERVICIOS, TAMANOS, numero, pesos } from './textos.ts';
import type { Estado, Perfil, Zona } from './tipos.ts';

const TITULO = 'Service2Pets';
let tituloBase = TITULO;
let pendientes = 0;
function aplicarTitulo(): void {
  document.title = `${pendientes > 0 ? `(${pendientes}) ` : ''}${tituloBase}`;
}
/** Con algo por atender, el título de la pestaña lleva el número entre paréntesis. */
export function fijarPendientes(n: number): void {
  pendientes = n;
  aplicarTitulo();
}

/** Título de cada pantalla. Recibe el foco al entrar, para que los lectores de pantalla anuncien el cambio. */
export function Pagina({ titulo, volver, enCabecera = false, children }: {
  titulo: string; volver?: { a: string; texto: string }; /** El h1 se muestra en el encabezado de color (pantalla principal del proveedor). */ enCabecera?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [ranura, setRanura] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { if (enCabecera) setRanura(document.getElementById('ranura-h1')); }, [enCabecera]);
  useEffect(() => {
    tituloBase = `${titulo} · ${TITULO}`;
    aplicarTitulo();
    window.scrollTo(0, 0);
    ref.current?.focus({ preventScroll: true });
  }, [titulo, ranura]);
  const h1 = <h1 ref={ref} tabIndex={-1}>{titulo}</h1>;
  return (
    <>
      {volver && <Link className="volver" to={volver.a}>← {volver.texto}</Link>}
      {enCabecera && ranura ? createPortal(h1, ranura) : h1}
      {children}
    </>
  );
}

export const Cargando = () => <p className="cargando" role="status">Cargando…</p>;

export function Fallo({ mensaje, reintentar }: { mensaje: string; reintentar: () => void }) {
  return (
    <div className="nota nota-error" role="alert">
      <p>{mensaje}</p>
      <button type="button" className="boton boton-claro" onClick={reintentar}>Reintentar</button>
    </div>
  );
}

/** Muestra la carga o el error de una consulta y, cuando hay datos, el contenido. */
export function Segun<T>({ carga, children }: { carga: Carga<T>; children: (datos: T) => ReactNode }) {
  if (carga.error) return <Fallo mensaje={carga.error} reintentar={carga.reintentar} />;
  return carga.datos ? children(carga.datos) : <Cargando />;
}

export const Etiqueta = ({ estado }: { estado: Estado }) => <span className={`estado estado-${estado}`}>{ESTADOS[estado]}</span>;

export function Datos({ filas }: { filas: [string, ReactNode][] }) {
  return (
    <dl>
      {filas.map(([nombre, valor]) => <div key={nombre}><dt>{nombre}</dt><dd>{valor}</dd></div>)}
    </dl>
  );
}

export function ResumenPerfil({ perfil, zonas }: { perfil: Perfil; zonas: Zona[] }) {
  return (
    <Datos filas={[
      ...perfil.servicios.map((s): [string, ReactNode] => [SERVICIOS[s.tipo], pesos(s.precio)]),
      ['Tamaños que recibe', <ul key="t">{perfil.tamanos.map((t) => <li key={t}>{TAMANOS[t]}</li>)}</ul>],
      ['Zona base', zonas.find((z) => z.id === perfil.zonaBaseId)?.nombre ?? 'Sin información'],
      ['Distancia máxima', `${numero(perfil.distanciaMaximaKm)} km`],
    ]} />
  );
}
