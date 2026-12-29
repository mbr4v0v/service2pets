import { Link } from 'react-router';
import { Datos, Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { useDatos } from '../datos.ts';
import { Movimientos } from '../pagos.tsx';
import { AVISO_SIMULADO, pesos } from '../textos.ts';
import type { Ganancias } from '../tipos.ts';

/** Ganancias del proveedor (C8): totales y movimientos. Todo simulado. */
export function GananciasProveedor() {
  const { usuario } = useApp();
  const carga = useDatos<Ganancias>('/proveedor/ganancias');
  if (usuario?.estadoProveedor === null) {
    return (
      <Pagina titulo="Ganancias">
        <p className="vacio">Aún no eres proveedor, así que no tienes ganancias.</p>
        <Link className="boton" to="/proveedor/postulacion">Quiero ser proveedor</Link>
      </Pagina>
    );
  }
  return (
    <Pagina titulo="Ganancias">
      <p className="ayuda">{AVISO_SIMULADO}</p>
      <Segun carga={carga}>
        {({ totales: t, movimientos }) => (
          <>
            <section aria-labelledby="titulo-totales">
              <h2 id="titulo-totales" className="titulo-compacto">Totales</h2>
              <Datos filas={[
                ['Servicios terminados', String(t.servicios)],
                ['Cobrado', pesos(t.cobrado)],
                ['Comisión de la plataforma', pesos(t.comision)],
                ['A recibir', pesos(t.recibir)],
                ['Ya transferido', pesos(t.transferido)],
                ['Pendiente de transferir', <strong key="p">{pesos(t.pendiente)}</strong>],
              ]} />
            </section>
            <section aria-labelledby="titulo-movimientos">
              <h2 id="titulo-movimientos" className="titulo-compacto">Movimientos</h2>
              {movimientos.length === 0
                ? <p className="vacio">Aún no tienes movimientos. Aparecerán aquí cuando termines un servicio o cuando un dueño cancele con cobro.</p>
                : (
                  <>
                    <p className="ayuda">Fechas en hora de Chile. Se muestran los 50 más recientes; los totales incluyen todo.</p>
                    <Movimientos lista={movimientos} persona="proveedor" />
                  </>
                )}
            </section>
          </>
        )}
      </Segun>
    </Pagina>
  );
}
