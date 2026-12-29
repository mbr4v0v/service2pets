import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Cargando, Fallo, Pagina, Segun } from '../componentes.tsx';
import { Datos } from '../componentes.tsx';
import { useMapa, useDatosMapa } from '../mapa/usar.ts';
import { Recibir } from '../llegada.tsx';
import { Calificar, CancelarServicio, PagoDueno } from '../pagos.tsx';
import { esAbierta, esActiva, useSolicitudes } from '../solicitudes.tsx';
import { SERVICIOS, cuandoTexto, fechaHoraChile, haceTexto, llegadaTexto, numero, pesos } from '../textos.ts';
import type { ConfigMapa, SolicitudDueno, Zona } from '../tipos.ts';
import {
  AvisoPrimerEncuentro, BotonWhatsapp, Cuando, Estadito, FormularioReporte, Historial, MotivoDe, Vencimiento,
} from './serviciosComunes.tsx';

/** Dónde está cada servicio, en palabras simples. */
function Explicacion({ s }: { s: SolicitudDueno }) {
  const quien = s.proveedor.nombre;
  switch (s.estado) {
    case 'solicitada': return s.modalidad === 'agendado'
      ? <p>Esperando que <strong>{quien}</strong> acepte. Si no responde a tiempo, la solicitud vence.</p>
      : <p>Esperando que <strong>{quien}</strong> acepte. Si nadie responde en 5 minutos, la solicitud vence.</p>;
    case 'confirmada': return s.inicio
      ? <p><strong>{quien}</strong> aceptó. Irá a buscar a {s.perro.nombre} el día y a la hora indicados.</p>
      : <p><strong>{quien}</strong> aceptó. Pronto saldrá a buscar a {s.perro.nombre}.</p>;
    case 'en_camino': return <p><strong>{quien}</strong> viene en camino{llegadaTexto(s)}. Puedes verlo en el mapa.</p>;
    case 'en_puerta': return null; // Lo dice el aviso con el botón para recibirlo.
    case 'en_curso': return <p>El servicio de {s.perro.nombre} está en curso. Puedes ver a <strong>{quien}</strong> en el mapa.</p>;
    case 'terminada': return <p>El servicio terminó. {quien} dejó una nota y una foto.</p>;
    case 'rechazada': return <p>{quien} no pudo aceptar esta solicitud. Puedes buscar a otro proveedor.</p>;
    case 'vencida': return <p>Nadie respondió a tiempo, así que la solicitud venció. Puedes volver a solicitar.</p>;
    case 'cancelada': return s.motivo === 'no_realizado'
      ? <p>Este servicio no se realizó porque el proveedor no salió a la hora acordada. Lo canceló el sistema, sin costo para ti. Puedes buscar a otro proveedor.</p>
      : <p>Este servicio se canceló.</p>;
  }
}

export function Servicios() {
  const { dueno, error, refrescar } = useSolicitudes();
  const todasAbiertas = dueno?.filter((s) => esAbierta(s.estado)) ?? [];
  // Los agendados ya confirmados esperan su día: van aparte, ordenados por fecha.
  const proximos = todasAbiertas.filter((s) => s.modalidad === 'agendado' && s.estado === 'confirmada')
    .sort((a, b) => new Date(a.inicio ?? 0).getTime() - new Date(b.inicio ?? 0).getTime());
  const abiertas = todasAbiertas.filter((s) => !proximos.includes(s));
  const finales = dueno?.filter((s) => !esAbierta(s.estado)) ?? [];
  const enMarcha = abiertas.filter((s) => s.estado !== 'confirmada' && esActiva(s.estado));
  return (
    <Pagina titulo="Servicios">
      {error && !dueno && <Fallo mensaje={error} reintentar={() => void refrescar()} />}
      {!dueno && !error && <Cargando />}
      {dueno && (
        <>
          {enMarcha.length > 0 && <MapaServicio solicitudes={enMarcha} />}
          {abiertas.length === 0 && proximos.length === 0 && (
            <p className="vacio">No tienes servicios abiertos. <Link to="/buscar">Busca un proveedor</Link> para pedir uno.</p>
          )}
          <ul className="solicitudes">
            {abiertas.map((s) => <li key={s.id}><Tarjeta s={s} /></li>)}
          </ul>
          {proximos.length > 0 && (
            <section aria-labelledby="titulo-proximos">
              <h2 id="titulo-proximos" className="titulo-compacto">Próximos servicios agendados</h2>
              <ul className="solicitudes">
                {proximos.map((s) => <li key={s.id}><Tarjeta s={s} /></li>)}
              </ul>
            </section>
          )}
          {finales.length > 0 && (
            <details className="plegable" open={todasAbiertas.length === 0}>
              <summary>Servicios anteriores ({finales.length})</summary>
              <ul className="solicitudes">
                {finales.map((s) => <li key={s.id}><Tarjeta s={s} /></li>)}
              </ul>
            </details>
          )}
          {error && <p className="nota nota-error" role="alert">{error}</p>}
          <p className="ayuda">Esta pantalla se actualiza sola.</p>
        </>
      )}
    </Pagina>
  );
}

function MapaServicio({ solicitudes }: { solicitudes: SolicitudDueno[] }) {
  const carga = useDatosMapa();
  return (
    <Segun carga={carga}>
      {([config, { zonas }]) => <MapaListo config={config} zonas={zonas} solicitudes={solicitudes} />}
    </Segun>
  );
}

function MapaListo({ config, zonas, solicitudes }: { config: ConfigMapa; zonas: Zona[]; solicitudes: SolicitudDueno[] }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const { mapa, fallo } = useMapa(config, zonas, contenedor);
  const seguido = solicitudes.find((s) => s.posicionProveedor) ?? solicitudes[0] ?? null;
  const posicion = seguido?.posicionProveedor ?? null;
  const nombre = seguido?.proveedor.nombre ?? '';
  useEffect(() => {
    if (!mapa) return;
    mapa.fijarProveedorServicio(posicion ? {
      lat: posicion.lat, lng: posicion.lng, nombre, antigua: posicion.antigua,
      etiqueta: `${nombre}${posicion.antigua ? ', posición antigua' : ''}`,
    } : null);
  }, [mapa, posicion, nombre]);
  useEffect(() => { mapa?.mostrado(); }, [mapa]);
  const idSeguido = seguido?.id ?? '';
  const lugar = seguido?.lugar ?? null;
  const lugarLat = lugar?.lat;
  const lugarLng = lugar?.lng;
  const hayLugar = lugar !== null;
  const hayPosicion = posicion !== null;
  const ultima = useRef<{ lat: number; lng: number } | null>(null);
  if (posicion) ultima.current = { lat: posicion.lat, lng: posicion.lng };
  useEffect(() => {
    if (!mapa) return;
    mapa.fijarPunto(hayLugar ? { lat: lugarLat!, lng: lugarLng! } : null, 'Tu dirección, donde se hace el servicio');
  }, [mapa, hayLugar, lugarLat, lugarLng]);
  useEffect(() => {
    if (!mapa) return;
    // Solo cuando aparece o cambia lo que se muestra, no en cada movimiento del proveedor.
    const puntos = [...(hayPosicion && ultima.current ? [ultima.current] : []), ...(hayLugar ? [{ lat: lugarLat!, lng: lugarLng! }] : [])];
    mapa.encuadrar(puntos, puntos.length ? `servicio:${idSeguido}:${hayPosicion}:${hayLugar}` : '');
  }, [mapa, idSeguido, hayPosicion, hayLugar, lugarLat, lugarLng]);
  return (
    <section aria-labelledby="titulo-mapa-servicio" className="seccion-mapa">
      <h2 id="titulo-mapa-servicio" className="solo-lector">Mapa del servicio</h2>
      {fallo && <p className="nota" role="status">{fallo}</p>}
      <div ref={contenedor} className="mapa" hidden={!mapa} />
      {mapa && config.modo === 'simulado' && <p className="ayuda">Mapa esquemático de la zona de cobertura, sin conexión a Google.</p>}
      <p className="nota" role="status">
        {posicion
          ? <>Estás viendo a <strong>{nombre}</strong>, {haceTexto(posicion.haceSeg)}{posicion.antigua ? '. Su posición es antigua: puede que ya no esté ahí.' : '.'}
            {seguido?.estado === 'en_camino' && lugar?.distanciaKm != null && <> Está a unos {numero(lugar.distanciaKm)} km.</>}</>
          : <>Aún no recibimos la posición de {nombre || 'tu proveedor'}. Aparecerá aquí apenas la comparta.</>}
      </p>
    </section>
  );
}

function Tarjeta({ s }: { s: SolicitudDueno }) {
  const { recibidoEn } = useSolicitudes();
  const [problema, setProblema] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const abierta = esAbierta(s.estado);
  const activa = esActiva(s.estado);
  const confirmoAlgunaVez = s.historial.some((h) => h.estado === 'confirmada');
  const puedeProblema = activa || s.estado === 'terminada' || (s.estado === 'cancelada' && confirmoAlgunaVez);
  // En la puerta y en el primer encuentro, cancelar está junto al botón para recibir.
  const puedeCancelar = s.estado === 'solicitada' || s.estado === 'confirmada' || s.estado === 'en_camino' || (s.estado === 'en_puerta' && !s.primerEncuentro);

  return (
    <article className={`solicitud${abierta ? ' solicitud-abierta' : ''}`} aria-label={`${SERVICIOS[s.servicio]} de ${s.perro.nombre}`}>
      <div className="solicitud-cabecera">
        <h2>{s.perro.nombre}</h2>
        <Estadito estado={s.estado} />
      </div>
      <Explicacion s={s} />
      {s.estado === 'en_puerta' && <Recibir s={s} />}
      {abierta && <Cuando inicio={s.inicio} fin={s.fin} />}
      {s.estado === 'solicitada' && <Vencimiento s={s} recibidoEn={recibidoEn} />}
      {s.emergencia && <p className="nota nota-error" role="status">El proveedor informó una emergencia durante el servicio. {s.proveedor.telefono && 'Llámalo cuanto antes. '}El administrador la verá al entrar a la app.</p>}
      {abierta && s.primerEncuentro && <AvisoPrimerEncuentro quien={s.proveedor.nombre} />}
      <Datos filas={[
        ['Servicio', SERVICIOS[s.servicio]],
        ...(s.inicio && !abierta ? [['Día y hora', cuandoTexto(s.inicio)] as [string, React.ReactNode]] : []),
        ['Proveedor', s.proveedor.nombre],
        ...(s.proveedor.telefono ? [['Teléfono', <a key="t" href={`tel:${s.proveedor.telefono}`}>{s.proveedor.telefono}</a>] as [string, React.ReactNode]] : []),
        ['Dirección', <span key="d" className="multilinea">{s.direccion.texto}{s.direccion.detalle ? `\n${s.direccion.detalle}` : ''}</span>],
        ['Precio total', pesos(s.precio)],
        ...(s.nota ? [['Tu nota', <span key="n" className="multilinea">{s.nota}</span>] as [string, React.ReactNode]] : []),
        ['Pedido', fechaHoraChile(s.creadaEn)],
      ]} />
      <BotonWhatsapp s={s} perro={s.perro.nombre} />
      {!abierta && s.estado !== 'terminada' && <MotivoDe motivo={s.motivo} canceladaPor={s.canceladaPor} />}
      <PagoDueno s={s} />
      {s.estado === 'terminada' && (
        <>
          {s.notaFinal && <p><strong>Nota del proveedor:</strong> <span className="multilinea">{s.notaFinal}</span></p>}
          <Calificar s={s} />
          {s.tieneFotoFinal && <img className="foto-final" src={`/api/solicitudes/${s.id}/foto-final`} alt={`Foto del servicio de ${s.perro.nombre}`} loading="lazy" />}
        </>
      )}

      {puedeCancelar && <CancelarServicio s={s} />}
      {puedeProblema && !enviado && (
        problema
          ? (
            <div className="confirmar">
              <FormularioReporte ruta={`/solicitudes/${s.id}/problema`} etiqueta="¿Qué pasó?" ayuda="Entre 5 y 1000 caracteres. El administrador lo revisará."
                boton="Enviar el problema" aviso="Enviamos tu reporte al administrador." alEnviado={() => { setProblema(false); setEnviado(true); }} />
              <button type="button" className="boton boton-texto" onClick={() => setProblema(false)}>Cancelar</button>
            </div>
          )
          : <button type="button" className="boton boton-texto" onClick={() => setProblema(true)}>Informar un problema</button>
      )}
      {enviado && <p className="nota nota-ok" role="status">Enviamos tu reporte al administrador.</p>}
      <Historial historial={s.historial} />
    </article>
  );
}
