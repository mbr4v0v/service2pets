import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { Datos, Etiqueta, Pagina, ResumenPerfil, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { juntar, useDatos } from '../datos.ts';
import { Casilla, Formulario, Foto, Grupo, Parrafo, Seleccion, Texto } from '../formulario.tsx';
import { SERVICIOS, TAMANOS, TIPOS_SERVICIO, leerNumero, leerPesos, numero, pesos } from '../textos.ts';
import type { Ajustes, Proveedor, Tamano, TipoServicio, Zona } from '../tipos.ts';
import { esAbierta, useSolicitudes } from '../solicitudes.tsx';
import { AvisoSinHorario } from './Agenda.tsx';
import { Disponible, PreguntaVolver } from './Disponible.tsx';
import { ServiciosProveedor } from './ServiciosProveedor.tsx';

const VOLVER = { a: '/proveedor/datos', texto: 'Mi perfil' };

const EXPLICACION = {
  aprobado: 'Tu postulación fue aprobada.',
  rechazado: 'Tu postulación fue rechazada. Puedes corregirla y enviarla de nuevo.',
  suspendido: 'Tu cuenta de proveedor está suspendida. Mientras tanto no puedes editar tu perfil.',
};

/** Solicitudes (modo proveedor): disponibilidad, mapa, solicitudes y servicios. Sin aprobar, el estado y el paso siguiente. */
export function EstadoProveedor() {
  const carga = useDatos<{ proveedor: Proveedor | null }>('/proveedor');
  return (
    <Pagina titulo="Panel del proveedor" enCabecera>
      <Segun carga={carga}>
        {({ proveedor: p }) => (p ? <Panel proveedor={p} /> : (
          <>
            <p className="bajada">Aún no eres proveedor. Postula para pasear y cuidar perros en el centro de Santiago.</p>
            <Link className="boton" to="/proveedor/postulacion">Quiero ser proveedor</Link>
          </>
        ))}
      </Segun>
    </Pagina>
  );
}

function Panel({ proveedor: p }: { proveedor: Proveedor }) {
  const { proveedor: solicitudes } = useSolicitudes();
  const conSolicitudes = Boolean(solicitudes?.some((s) => esAbierta(s.estado)));
  const listo = p.estado === 'aprobado' && p.perfilCompleto;
  const servicios = (p.estado === 'aprobado' || p.estado === 'suspendido') ? <ServiciosProveedor /> : null;
  return (
    <>
      {listo && <PreguntaVolver />}
      {/* Con solicitudes o un servicio activo, el mapa es lo primero; si no, el interruptor. */}
      {conSolicitudes && servicios}
      {listo && <AvisoSinHorario />}
      {listo ? <Disponible /> : <EstadoYPaso proveedor={p} />}
      {!conSolicitudes && servicios}
      {listo && !conSolicitudes && !solicitudes?.length && (
        <p className="ayuda">Todavía no recibes solicitudes. Cuando alguien te pida un servicio, lo verás aquí primero, en el mapa.</p>
      )}
    </>
  );
}

function EstadoYPaso({ proveedor: p }: { proveedor: Proveedor }) {
  const explicacion = p.estado !== 'pendiente' ? EXPLICACION[p.estado]
    : p.perfilCompleto ? 'Recibimos tu postulación y la estamos revisando.'
      : 'Recibimos tu postulación. Completa tu perfil para que podamos aprobarla.';
  const paso = p.estado === 'rechazado' ? { a: '/proveedor/postulacion', texto: 'Volver a postular' }
    : !p.perfilCompleto && p.estado !== 'suspendido' ? { a: '/proveedor/perfil', texto: 'Completar perfil' } : null;
  return (
    <section className={`panel panel-${p.estado}`}>
      <h2>Estado <Etiqueta estado={p.estado} /></h2>
      <p>{explicacion}</p>
      {p.motivo && <p><strong>Motivo:</strong> <span className="multilinea">{p.motivo}</span></p>}
      {paso && <Link className="boton" to={paso.a}>{paso.texto}</Link>}
      {!paso && <Link className="boton boton-claro" to="/proveedor/datos">Ver mi perfil</Link>}
    </section>
  );
}

/** Mi perfil (modo proveedor): estado, perfil con "Editar perfil" y postulación. */
export function MiPerfil() {
  const carga = juntar(useDatos<{ proveedor: Proveedor | null }>('/proveedor'), useDatos<{ zonas: Zona[] }>('/zonas'));
  return (
    <Pagina titulo="Mi perfil">
      <Segun carga={carga}>
        {([{ proveedor: p }, { zonas }]) => (p ? <Resumen proveedor={p} zonas={zonas} /> : (
          <>
            <p className="bajada">Postula para pasear y cuidar perros en el centro de Santiago.</p>
            <ol className="lista-simple">
              <li>Envía tu postulación con una foto y dos referencias.</li>
              <li>Define tus servicios, precios y zona.</li>
              <li>Revisaremos tus datos y verás la respuesta aquí.</li>
            </ol>
            <Link className="boton" to="/proveedor/postulacion">Postular</Link>
          </>
        ))}
      </Segun>
    </Pagina>
  );
}

function Resumen({ proveedor: p, zonas }: { proveedor: Proveedor; zonas: Zona[] }) {
  const explicacion = p.estado !== 'pendiente' ? EXPLICACION[p.estado]
    : p.perfilCompleto ? 'Recibimos tu postulación y la estamos revisando.'
      : 'Recibimos tu postulación. Completa tu perfil para que podamos aprobarla.';
  return (
    <>
      <section className={`panel panel-${p.estado}`}>
        <h2>Estado <Etiqueta estado={p.estado} /></h2>
        <p>{explicacion}</p>
        {p.motivo && <p><strong>Motivo:</strong> <span className="multilinea">{p.motivo}</span></p>}
        {p.estado === 'rechazado' && <Link className="boton" to="/proveedor/postulacion">Volver a postular</Link>}
      </section>
      <section>
        <h2>Mi perfil</h2>
        {p.perfil ? <ResumenPerfil perfil={p.perfil} zonas={zonas} /> : <p className="vacio">Aún no defines tus servicios, precios ni zona.</p>}
        {p.estado !== 'suspendido' && (
          <Link className={`boton${p.perfil ? ' boton-claro' : ''}`} to="/proveedor/perfil">{p.perfil ? 'Editar perfil' : 'Completar perfil'}</Link>
        )}
      </section>
      <section>
        <h2>Mi postulación</h2>
        <img className="foto foto-grande" src={`/api/fotos/${p.fotoId}`} alt="Tu foto" />
        <Datos filas={[
          ['Presentación', <span key="p" className="multilinea">{p.presentacion}</span>],
          ['Experiencia', <span key="e" className="multilinea">{p.experiencia}</span>],
          ...p.referencias.map((r, i): [string, string] => [`Referencia ${i + 1}`, `${r.nombre}, ${r.relacion}, ${r.telefono}`]),
        ]} />
      </section>
    </>
  );
}

export function Postulacion() {
  const carga = useDatos<{ proveedor: Proveedor | null }>('/proveedor');
  return (
    <Pagina titulo="Postular como proveedor" volver={VOLVER}>
      <Segun carga={carga}>
        {({ proveedor }) => (proveedor && proveedor.estado !== 'rechazado'
          ? <Navigate to="/proveedor/datos" replace />
          : <FormularioPostulacion previa={proveedor} />)}
      </Segun>
    </Pagina>
  );
}

const SIN_REFERENCIA = { nombre: '', telefono: '', relacion: '' };

function FormularioPostulacion({ previa }: { previa: Proveedor | null }) {
  const { usuario, setUsuario, avisar } = useApp();
  const navegar = useNavigate();
  const [fotoId, setFotoId] = useState(previa?.fotoId ?? null);
  const [presentacion, setPresentacion] = useState(previa?.presentacion ?? '');
  const [experiencia, setExperiencia] = useState(previa?.experiencia ?? '');
  const [referencias, setReferencias] = useState(previa?.referencias ?? [SIN_REFERENCIA, SIN_REFERENCIA]);

  async function enviar() {
    const { proveedor } = await api<{ proveedor: Proveedor }>('POST', '/proveedor/postulacion', { fotoId, presentacion, experiencia, referencias });
    setUsuario({ ...usuario!, estadoProveedor: proveedor.estado });
    avisar('Enviamos tu postulación.');
    navegar(proveedor.perfilCompleto ? '/proveedor/datos' : '/proveedor/perfil');
  }

  return (
    <Formulario boton="Enviar postulación" enviar={enviar}>
      <Foto campo="fotoId" etiqueta="Tu foto" fotoId={fotoId} cambiar={setFotoId} descripcion="Tu foto" />
      <Parrafo campo="presentacion" etiqueta="Presentación" ayuda="Cuenta quién eres, en 20 a 1000 caracteres." valor={presentacion} cambiar={setPresentacion} />
      <Parrafo campo="experiencia" etiqueta="Experiencia con perros" ayuda="Entre 20 y 1000 caracteres." valor={experiencia} cambiar={setExperiencia} />
      {referencias.map((r, i) => {
        const poner = (campo: keyof typeof r) => (valor: string) =>
          setReferencias((previas) => previas.map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));
        return (
          <Grupo key={i} campo={i === 0 ? 'referencias' : ''} titulo={`Referencia ${i + 1}`}
            ayuda={i === 0 ? 'Personas que puedan hablar de ti, con celulares distintos.' : undefined}>
            <Texto campo={`referencias.${i}.nombre`} etiqueta="Nombre" valor={r.nombre} cambiar={poner('nombre')} />
            <Texto campo={`referencias.${i}.telefono`} etiqueta="Celular" type="tel" valor={r.telefono} cambiar={poner('telefono')} />
            <Texto campo={`referencias.${i}.relacion`} etiqueta="Relación contigo" ayuda="Por ejemplo, vecina o cliente." valor={r.relacion} cambiar={poner('relacion')} />
          </Grupo>
        );
      })}
    </Formulario>
  );
}

export function PerfilProveedor() {
  const carga = juntar(
    useDatos<{ proveedor: Proveedor | null }>('/proveedor'),
    juntar(useDatos<{ ajustes: Ajustes }>('/ajustes'), useDatos<{ zonas: Zona[] }>('/zonas')));
  return (
    <Pagina titulo="Perfil de proveedor" volver={VOLVER}>
      <Segun carga={carga}>
        {([{ proveedor }, [{ ajustes }, { zonas }]]) => (!proveedor || proveedor.estado === 'suspendido'
          ? <Navigate to="/proveedor/datos" replace />
          : <FormularioPerfil proveedor={proveedor} ajustes={ajustes} zonas={zonas} />)}
      </Segun>
    </Pagina>
  );
}

function FormularioPerfil({ proveedor, ajustes, zonas }: { proveedor: Proveedor; ajustes: Ajustes; zonas: Zona[] }) {
  const { avisar } = useApp();
  const navegar = useNavigate();
  const previo = proveedor.perfil;
  const disponibles = TIPOS_SERVICIO.filter((t) => (t === 'cuidado' ? ajustes.serviciosActivos.cuidado : ajustes.serviciosActivos.paseo));
  const [elegidos, setElegidos] = useState<TipoServicio[]>(
    () => previo?.servicios.map((s) => s.tipo).filter((t) => disponibles.includes(t)) ?? []);
  const [precios, setPrecios] = useState<Partial<Record<TipoServicio, string>>>(
    () => Object.fromEntries(previo?.servicios.map((s) => [s.tipo, String(s.precio)]) ?? []));
  const [tamanos, setTamanos] = useState<Tamano[]>(previo?.tamanos ?? []);
  const [zonaBaseId, setZona] = useState(previo?.zonaBaseId ?? '');
  const [distancia, setDistancia] = useState(previo ? String(previo.distanciaMaximaKm).replace('.', ',') : '');
  const alternar = <T,>(lista: T[], valor: T, incluir: boolean) => (incluir ? [...lista, valor] : lista.filter((x) => x !== valor));
  const orden = disponibles.filter((t) => elegidos.includes(t));
  const retirados = previo?.servicios.filter((s) => !disponibles.includes(s.tipo)) ?? [];

  if (!disponibles.length) return <p className="vacio">Por ahora no hay servicios disponibles para ofrecer. Vuelve a intentarlo más adelante.</p>;

  async function enviar() {
    await api('PUT', '/proveedor/perfil', {
      servicios: orden.map((tipo) => ({ tipo, precio: leerPesos(precios[tipo] ?? '') })),
      tamanos,
      zonaBaseId,
      distanciaMaximaKm: leerNumero(distancia),
    });
    avisar('Guardamos tu perfil.');
    navegar('/proveedor/datos');
  }

  // La API nombra los servicios por su posición; el formulario, por su tipo.
  const traducirCampo = (campo: string) => {
    const tipo = orden[Number(/^servicios\.(\d)/.exec(campo)?.[1])];
    return tipo ? `precio-${tipo}` : campo;
  };

  return (
    <Formulario boton="Guardar perfil" enviar={enviar} traducirCampo={traducirCampo}>
      <Grupo campo="servicios" titulo="Servicios que ofreces" ayuda="Tú fijas el precio, dentro del rango permitido.">
        {disponibles.map((tipo) => {
          const marcado = elegidos.includes(tipo);
          const { min, max } = ajustes.precios[tipo];
          return (
            <div key={tipo}>
              <Casilla marcada={marcado} cambiar={(si) => setElegidos((e) => alternar(e, tipo, si))}>{SERVICIOS[tipo]}</Casilla>
              {marcado && (
                <div className="dentro">
                  <Texto campo={`precio-${tipo}`} etiqueta={`Precio en pesos: ${SERVICIOS[tipo].toLowerCase()}`}
                    ayuda={`Entre ${pesos(min)} y ${pesos(max)}.`} inputMode="numeric" valor={precios[tipo] ?? ''}
                    cambiar={(v) => setPrecios((p) => ({ ...p, [tipo]: v }))} />
                </div>
              )}
            </div>
          );
        })}
      </Grupo>
      {retirados.length > 0 && (
        <p className="nota">
          Ya no está disponible: {retirados.map((s) => SERVICIOS[s.tipo]).join(', ')}. Se quitará de tu perfil al guardar.
        </p>
      )}
      <Grupo campo="tamanos" titulo="Tamaños de perro que recibes">
        {(Object.keys(TAMANOS) as Tamano[]).map((t) => (
          <Casilla key={t} marcada={tamanos.includes(t)} cambiar={(si) => setTamanos((l) => alternar(l, t, si))}>{TAMANOS[t]}</Casilla>
        ))}
      </Grupo>
      <Seleccion campo="zonaBaseId" etiqueta="Zona base" ayuda="El lugar desde donde sueles partir." valor={zonaBaseId} cambiar={setZona} opciones={zonas} />
      <Texto campo="distanciaMaximaKm" etiqueta="Distancia máxima en kilómetros" ayuda={`Desde 0,5 hasta ${numero(ajustes.radioKm)}.`}
        inputMode="decimal" valor={distancia} cambiar={setDistancia} />
    </Formulario>
  );
}
