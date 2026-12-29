import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { Datos, Etiqueta, Pagina, ResumenPerfil, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { useDatos } from '../datos.ts';
import { Formulario, Parrafo } from '../formulario.tsx';
import { ESTADOS } from '../textos.ts';
import type { Estado, ProveedorConContacto, Zona } from '../tipos.ts';

const FILTROS = [...Object.entries(ESTADOS), ['todos', 'Todos']] as [Estado | 'todos', string][];

export function AdminProveedores() {
  const [parametros, setParametros] = useSearchParams();
  const pedido = parametros.get('estado');
  const filtro = FILTROS.find(([id]) => id === pedido)?.[0] ?? 'pendiente';
  const carga = useDatos<{ proveedores: ProveedorConContacto[] }>(`/admin/proveedores${filtro === 'todos' ? '' : `?estado=${filtro}`}`);
  return (
    <Pagina titulo="Proveedores">
      <div className="campo">
        <label htmlFor="filtro">Estado</label>
        <select id="filtro" value={filtro} onChange={(e) => setParametros({ estado: e.target.value }, { replace: true })}>
          {FILTROS.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
        </select>
      </div>
      <Segun carga={carga}>
        {({ proveedores }) => (proveedores.length === 0
          ? <p className="vacio">No hay proveedores en este estado.</p>
          : (
            <ul className="tarjetas">
              {proveedores.map((p) => (
                <li key={p.id}>
                  <Link className="tarjeta tarjeta-foto" to={`/admin/proveedores/${p.id}`}>
                    <img className="foto" src={`/api/fotos/${p.fotoId}`} alt="" loading="lazy" />
                    <div>
                      <h2>{p.nombre}</h2>
                      <p>{p.correo}</p>
                      <p>{p.telefono}</p>
                      <p><Etiqueta estado={p.estado} /> {!p.perfilCompleto && 'Perfil incompleto'}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ))}
      </Segun>
    </Pagina>
  );
}

export function AdminProveedor() {
  const { id = '' } = useParams();
  const carga = useDatos<{ proveedor: ProveedorConContacto }>(`/admin/proveedores/${encodeURIComponent(id)}`);
  const zonas = useDatos<{ zonas: Zona[] }>('/zonas').datos?.zonas ?? [];
  const p = carga.datos?.proveedor;
  return (
    <Pagina titulo={p?.nombre ?? 'Proveedor'}
      volver={{ a: `/admin/proveedores${p ? `?estado=${p.estado}` : ''}`, texto: 'Proveedores' }}>
      <Segun carga={carga}>
        {({ proveedor }) => (
          <>
            <section className={`panel panel-${proveedor.estado}`}>
              <h2>Estado <Etiqueta estado={proveedor.estado} /></h2>
              {proveedor.motivo && <p><strong>Motivo:</strong> <span className="multilinea">{proveedor.motivo}</span></p>}
              <Acciones key={proveedor.estado} proveedor={proveedor} alCambiar={carga.reintentar} />
            </section>
            <section>
              <h2>Contacto</h2>
              <img className="foto foto-grande" src={`/api/fotos/${proveedor.fotoId}`} alt={`Foto de ${proveedor.nombre}`} />
              <Datos filas={[['Correo', proveedor.correo], ['Celular', proveedor.telefono]]} />
            </section>
            <section>
              <h2>Postulación</h2>
              <Datos filas={[
                ['Presentación', <span key="p" className="multilinea">{proveedor.presentacion}</span>],
                ['Experiencia', <span key="e" className="multilinea">{proveedor.experiencia}</span>],
              ]} />
              <h3>Referencias</h3>
              <Datos filas={proveedor.referencias.map((r, i) => [`${i + 1}. ${r.nombre}`, `${r.relacion}, ${r.telefono}`])} />
            </section>
            <section>
              <h2>Perfil</h2>
              {proveedor.perfil ? <ResumenPerfil perfil={proveedor.perfil} zonas={zonas} /> : <p className="vacio">Aún no completa su perfil.</p>}
            </section>
          </>
        )}
      </Segun>
    </Pagina>
  );
}

const ACCIONES = {
  aprobar: { boton: 'Aprobar', aviso: 'Proveedor aprobado.' },
  reactivar: { boton: 'Reactivar', aviso: 'Proveedor reactivado.' },
  rechazar: { boton: 'Rechazar', aviso: 'Postulación rechazada.' },
  suspender: { boton: 'Suspender', aviso: 'Proveedor suspendido.' },
};

function Acciones({ proveedor: p, alCambiar }: { proveedor: ProveedorConContacto; alCambiar: () => void }) {
  const { usuario, avisar } = useApp();
  const [motivo, setMotivo] = useState('');
  if (p.usuarioId === usuario!.id) return <p>Es tu propia postulación: debe revisarla otra persona.</p>;

  const enviar = (accion: keyof typeof ACCIONES) => async () => {
    await api('POST', `/admin/proveedores/${p.id}/estado`, { accion, motivo });
    avisar(ACCIONES[accion].aviso);
    alCambiar();
  };
  const directa = p.estado === 'suspendido' ? 'reactivar' : p.estado === 'pendiente' && p.perfilCompleto ? 'aprobar' : null;
  const conMotivo = p.estado === 'pendiente' ? 'rechazar' : p.estado === 'aprobado' ? 'suspender' : null;
  return (
    <>
      {p.estado === 'pendiente' && !p.perfilCompleto && <p>No se puede aprobar hasta que complete su perfil.</p>}
      {p.estado === 'rechazado' && <p>Puede volver a postular.</p>}
      {directa && <Formulario boton={ACCIONES[directa].boton} enviar={enviar(directa)}>{null}</Formulario>}
      {conMotivo && (
        <details>
          <summary>{ACCIONES[conMotivo].boton}…</summary>
          <Formulario boton={`${ACCIONES[conMotivo].boton} con este motivo`} enviar={enviar(conMotivo)}>
            <Parrafo campo="motivo" etiqueta="Motivo" ayuda="El proveedor lo verá. Entre 5 y 500 caracteres." valor={motivo} cambiar={setMotivo} />
          </Formulario>
        </details>
      )}
    </>
  );
}
