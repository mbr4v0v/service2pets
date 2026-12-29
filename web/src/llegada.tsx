import { Link, useLocation } from 'react-router';
import { Confirmar, useAccion, useRestante } from './paginas/serviciosComunes.tsx';
import { CancelarServicio } from './pagos.tsx';
import { useSolicitudes } from './solicitudes.tsx';
import { llegadaTexto } from './textos.ts';
import type { SolicitudDueno } from './tipos.ts';

/** El proveedor está en la puerta: el dueño lo recibe y recién ahí comienza el servicio (R14). */
export function Recibir({ s }: { s: SolicitudDueno }) {
  const { recibidoEn } = useSolicitudes();
  const { enviando, error, ejecutar } = useAccion();
  const restante = useRestante(s.esperaPuertaSeg, recibidoEn);
  const quien = s.proveedor.nombre;
  return (
    <div className="llegada-puerta">
      <p><strong>{quien} está en la puerta.</strong>{restante === 0 ? ' Lleva más de 10 minutos esperando: puede cancelar y se te cobraría el 50 %.' : ' Si nadie lo recibe en 10 minutos, puede cancelar y se te cobraría el 50 %.'}</p>
      <Confirmar etiqueta="Recibir y comenzar" confirmar="Sí, comenzar" peligro={false} principal enviando={enviando}
        pregunta={<>¿Ya estás con {quien} y le entregas a {s.perro.nombre}? Al aceptar comienza el servicio.</>}
        alConfirmar={() => void ejecutar(`/solicitudes/${s.id}/iniciar`, undefined, 'Comenzó el servicio.')} />
      {s.primerEncuentro && (
        <CancelarServicio s={s} sinCosto />
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** En cualquier pantalla del cliente: por dónde viene el proveedor y, al llegar, el botón para recibirlo (R13). */
export function FranjaLlegada() {
  const { dueno } = useSolicitudes();
  const { pathname } = useLocation();
  // En "Servicios" ya está en la tarjeta; en el modo proveedor basta la franja de avisos.
  if (pathname.startsWith('/servicios') || pathname.startsWith('/proveedor')) return null;
  const lista = dueno?.filter((s) => s.estado === 'en_camino' || s.estado === 'en_puerta') ?? [];
  if (!lista.length) return null;
  return (
    <section className="franja franja-llegada" aria-label="Llegada del proveedor">
      {lista.map((s) => (s.estado === 'en_puerta'
        ? <Recibir key={s.id} s={s} />
        : <Link key={s.id} to="/servicios">{s.proveedor.nombre} viene en camino{llegadaTexto(s)}. <span>Ver en el mapa</span></Link>))}
    </section>
  );
}
