import { useEffect, useRef } from 'react';
import { useCompartir } from '../compartir.tsx';
import { direccionHttps, sinHttps } from '../ubicacion.ts';
import type { MotivoNoVisible } from '../tipos.ts';

const MOTIVOS: Record<MotivoNoVisible, string> = {
  no_disponible: 'Estás desactivado: nadie te ve.',
  ocupado: 'Tienes un servicio activo: no recibes solicitudes nuevas hasta terminarlo.',
  sin_posicion: 'Aún no recibimos tu posición. Espera unos segundos.',
  posicion_antigua: 'Tu última posición es muy antigua, así que no apareces. Mantén esta página abierta.',
  sin_servicio_activo: 'Ninguno de tus servicios está activo por ahora, así que no apareces.',
  fuera_de_zona: 'Estás fuera de la zona de cobertura, así que no apareces.',
};

/** Aviso de que la ubicación solo se comparte por HTTPS. */
export function AvisoHttps() {
  if (!sinHttps()) return null;
  return (
    <p className="nota" role="note">
      Para compartir tu ubicación debes usar la dirección segura: <a href={direccionHttps()}>{direccionHttps()}</a>.
      Si el navegador advierte del certificado, instala el de esta app (las instrucciones están en el manual de instalación local).
    </p>
  );
}

/** Tras cerrar un servicio: no vuelve al mapa hasta que lo decida. Se muestra arriba y a la vista, para que no lo olvide. */
export function PreguntaVolver() {
  const { preguntarVolver, noVolver, cambiando, problema, error, cambiar } = useCompartir();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { if (preguntarVolver) panel.current?.scrollIntoView({ block: 'center' }); }, [preguntarVolver]);
  if (!preguntarVolver) return null;
  return (
    <section ref={panel} className="panel" role="status" aria-labelledby="titulo-volver">
      <h2 id="titulo-volver" className="titulo-compacto">¿Quieres volver a estar disponible?</h2>
      <p>El servicio se cerró y ya no apareces en el mapa. Mientras no lo actives, no recibes solicitudes para ahora. Tus servicios agendados siguen igual.</p>
      <button type="button" className="boton" onClick={() => void cambiar(true)} disabled={cambiando}>{cambiando ? 'Activando…' : 'Sí, volver al mapa'}</button>
      <button type="button" className="boton boton-texto" onClick={noVolver} disabled={cambiando}>Ahora no</button>
      {(problema || error) && <p className="error" role="alert">{problema?.message ?? error}</p>}
    </section>
  );
}

/** Botón "Disponible" del proveedor aprobado. */
export function Disponible() {
  const { estado, cambiando, error, problema, ultimoEnvio, cambiar } = useCompartir();
  const activo = estado?.disponible === true;
  return (
    <section aria-labelledby="titulo-disponible">
      <h2 id="titulo-disponible" className="titulo-compacto">Aparecer en el mapa</h2>
      <AvisoHttps />
      <button type="button" role="switch" aria-checked={activo} className={`interruptor${activo ? ' interruptor-activo' : ''}`}
        onClick={() => void cambiar(!activo)} disabled={cambiando || estado === null}>
        <span>Disponible</span>
        <span className="interruptor-estado">{estado === null ? 'Cargando…' : activo ? 'Sí' : 'No'}</span>
      </button>
      {activo && estado && (
        <p className={estado.visible ? 'nota nota-ok' : 'nota'} role="status">
          {estado.visible ? 'Los dueños cercanos te ven en el mapa.' : estado.motivoNoVisible ? MOTIVOS[estado.motivoNoVisible] : ''}
          {ultimoEnvio !== null && <> Último envío: {new Date(ultimoEnvio).toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour12: false })}</>}
        </p>
      )}
      {estado?.servicioActivo && !activo && (
        <p className="nota" role="status">
          Tienes un servicio activo: sigues compartiendo tu posición exacta con ese dueño, y solo con él, hasta que lo termines. Mantén esta página abierta.
        </p>
      )}
      {problema && (
        <div className="nota nota-error" role="alert">
          <p><strong>No pudimos usar tu ubicación.</strong> {problema.message}</p>
          {problema.codigo === 'sin_https' && <p><a href={direccionHttps()}>Abrir la dirección segura</a></p>}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <details className="plegable">
        <summary>Cómo funciona</summary>
        <p>
          Mientras estés <strong>disponible</strong>, los dueños cercanos ven tu nombre y la inicial de tu apellido, tu foto, tus servicios
          y precios, y <strong>un punto aproximado</strong> (unos 150 metros) que cambia cada 2 minutos, nunca tu posición exacta.
        </p>
        <p>
          Mientras vas a un servicio o lo haces, solo te ve ese cliente. <strong>Al terminar no vuelves solo al mapa</strong>: te preguntamos si quieres estar disponible.
        </p>
        <p>
          Tu posición se envía cada 30 segundos. <strong>La página debe quedar abierta</strong> y con la pantalla encendida: si la cierras
          o el celular se bloquea, dejas de aparecer. No guardamos tu recorrido, solo la última posición.
        </p>
      </details>
    </section>
  );
}
