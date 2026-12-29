import { useState } from 'react';
import { ErrorApi, api, mensajeDe } from './api.ts';
import { useApp } from './contexto.tsx';
import { useSolicitudes } from './solicitudes.tsx';
import { SERVICIOS, TIPOS_MOVIMIENTO, estrellasTexto, fechaHoraChile, pesos } from './textos.ts';
import type { MovimientoPago, SolicitudDueno } from './tipos.ts';

/** Lo que pasa con la plata si el dueño cancela con ese costo (simulado). */
function Cobro({ s, monto }: { s: SolicitudDueno; monto: number }) {
  const quien = s.proveedor.nombre;
  if (s.estado === 'solicitada') return <>Aún no hay pago retenido: no se te cobra nada.</>;
  if (monto === 0) return <>No se te cobra nada y se te devuelven los {pesos(s.precio)} retenidos.</>;
  return (
    <>
      <strong>Esta cancelación tiene costo.</strong>{' '}
      {s.estado === 'confirmada' ? 'Faltan menos de 12 horas para el servicio.' : `${quien} ya salió hacia tu casa.`}{' '}
      Se te cobran <strong>{pesos(monto)}</strong> y se te devuelven <strong>{pesos(s.precio - monto)}</strong> (pago simulado).
    </>
  );
}

/**
 * Cancelar como dueño. Siempre envía `costoVisto`. Si el monto cambia mientras decide (409 `costo_cambio` o aviso del
 * servidor en la próxima consulta), muestra el monto nuevo y pide confirmar otra vez: nunca reintenta solo.
 */
export function CancelarServicio({ s, etiqueta = 'Cancelar', sinCosto = false }: { s: SolicitudDueno; etiqueta?: string; sinCosto?: boolean }) {
  const { avisar } = useApp();
  const { refrescar } = useSolicitudes();
  /** El monto que la persona vio y confirma; null mientras el panel está cerrado. */
  const [visto, setVisto] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const actual = s.costoCancelar;

  if (visto === null) {
    return (
      <>
        <button type="button" className="boton boton-claro boton-borde-peligro" disabled={enviando || actual === null}
          onClick={() => { setError(null); setVisto(actual ?? 0); }}>{sinCosto && actual === 0 ? 'Cancelar sin costo' : etiqueta}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </>
    );
  }

  async function cancelar() {
    setEnviando(true);
    setError(null);
    try {
      await api('POST', `/solicitudes/${s.id}/cancelar`, { costoVisto: visto });
      avisar('Cancelamos el servicio.');
      setVisto(null);
    } catch (e) {
      // En costo_cambio la tarjeta se actualiza y se pide confirmar el monto nuevo; en otros errores, se explica.
      if (!(e instanceof ErrorApi && e.codigo === 'costo_cambio')) setError(mensajeDe(e));
    } finally {
      await refrescar();
      setEnviando(false);
    }
  }

  const cambio = actual !== null && actual !== visto;
  return (
    <div className="confirmar" role="group" aria-label={etiqueta}>
      {actual === null
        ? <p role="alert">Este servicio ya no se puede cancelar.</p>
        : cambio
          ? (
            <>
              <p role="alert"><strong>El monto cambió.</strong> Antes se cobraban {pesos(visto)}; ahora se cobrarían {pesos(actual)}.</p>
              <button type="button" className="boton" onClick={() => { setError(null); setVisto(actual); }} disabled={enviando} autoFocus>Ver el monto nuevo</button>
            </>
          )
          : (
            <>
              <p>¿Cancelar este servicio? <Cobro s={s} monto={visto} /></p>
              {visto > 0 && <p className="ayuda">Pago simulado: no se mueve dinero real.</p>}
              <button type="button" className="boton boton-peligro" onClick={() => void cancelar()} disabled={enviando} autoFocus>
                {visto > 0 ? `Sí, cancelar y pagar ${pesos(visto)}` : 'Sí, cancelar'}
              </button>
            </>
          )}
      <button type="button" className="boton boton-claro" onClick={() => setVisto(null)} disabled={enviando}>No, volver</button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** El pago simulado de un servicio, en palabras simples. */
export function PagoDueno({ s }: { s: SolicitudDueno }) {
  const p = s.pago;
  if (!p) {
    return s.estado === 'cancelada' && s.conCosto
      ? <p className="nota">Esta cancelación tuvo costo, pero se hizo antes del pago simulado: no hay un monto registrado.</p>
      : null;
  }
  if (p.estado === 'retenido') {
    return <p className="nota"><strong>Pago simulado:</strong> {pesos(p.total)} retenidos. Se cobran cuando el servicio termina. Si se cancela, se devuelve lo que corresponda.</p>;
  }
  const cobrado = p.cobrado ?? 0;
  const devuelto = p.devuelto ?? 0;
  return (
    <p className="nota">
      <strong>Pago simulado:</strong>{' '}
      {cobrado > 0 ? `se cobraron ${pesos(cobrado)}` : 'no se cobró nada'}
      {devuelto > 0 ? `${cobrado > 0 ? ' y' : ';'} se devolvieron ${pesos(devuelto)}` : ''}.
    </p>
  );
}

/** Calificar un servicio terminado: 5 estrellas, un solo envío. Después muestra la nota puesta. */
export function Calificar({ s }: { s: SolicitudDueno }) {
  const { avisar } = useApp();
  const { refrescar } = useSolicitudes();
  const [elegida, setElegida] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recienEnviada, setRecienEnviada] = useState(false);

  if (s.calificacion !== null) {
    return (
      <p className={recienEnviada ? 'nota nota-ok' : undefined} role="status">
        {recienEnviada ? 'Gracias, enviamos tu calificación. ' : ''}Tu calificación: <strong aria-label={estrellasTexto(s.calificacion)}>{'★'.repeat(s.calificacion)}{'☆'.repeat(5 - s.calificacion)}</strong> ({s.calificacion} de 5).
      </p>
    );
  }

  async function enviar() {
    if (enviando || elegida === 0) return;
    setEnviando(true);
    setError(null);
    try {
      await api('POST', `/solicitudes/${s.id}/calificar`, { estrellas: elegida });
      avisar('Enviamos tu calificación.');
      setRecienEnviada(true);
    } catch (e) {
      // Si ya estaba calificada, la consulta siguiente muestra la nota que quedó.
      if (!(e instanceof ErrorApi && e.codigo === 'ya_calificada')) setError(mensajeDe(e));
    } finally {
      await refrescar();
      setEnviando(false);
    }
  }

  return (
    <div className="calificar" role="group" aria-label={`Califica el servicio de ${s.perro.nombre}`}>
      <p><strong>¿Cómo estuvo el servicio?</strong></p>
      <div className="estrellas">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" className={`estrella${n <= elegida ? ' estrella-puesta' : ''}`} aria-pressed={n === elegida}
            aria-label={estrellasTexto(n)} onClick={() => setElegida(n)} disabled={enviando}>
            <span aria-hidden="true">{n <= elegida ? '★' : '☆'}</span>
          </button>
        ))}
      </div>
      <button type="button" className="boton" onClick={() => void enviar()} disabled={enviando || elegida === 0}>
        {enviando ? 'Enviando…' : elegida === 0 ? 'Elige las estrellas' : `Enviar ${estrellasTexto(elegida)}`}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** Movimientos de pago (proveedor: ganancias; administrador: detalle). Siempre sin la nota del servicio. */
export function Movimientos({ lista, persona }: { lista: MovimientoPago[]; persona: 'proveedor' | 'administrador' }) {
  return (
    <ul className="movimientos">
      {lista.map((m) => (
        <li key={`${m.solicitudId}-${m.tipo}`}>
          <p className="movimiento-titulo">
            <strong>{TIPOS_MOVIMIENTO[m.tipo]}</strong>
            <span className={`estado ${m.transferido ? 'estado-transferido' : 'estado-pendiente-pago'}`}>{m.transferido ? 'Transferido' : 'Pendiente'}</span>
          </p>
          <p>{SERVICIOS[m.servicio]} · {fechaHoraChile(m.en)}</p>
          <p>
            {persona === 'proveedor' ? 'Recibes' : 'Recibe el proveedor'} <strong>{pesos(m.recibir)}</strong>{' '}
            <span className="suave">(cobrado {pesos(m.cobrado)}, comisión {pesos(m.comision)})</span>
          </p>
        </li>
      ))}
    </ul>
  );
}

