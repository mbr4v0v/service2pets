import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ErrorApi, api } from '../api.ts';
import { Fallo, Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { juntar, useDatos } from '../datos.ts';
import { Casilla, Formulario, Grupo, Parrafo, Seleccion, Texto } from '../formulario.tsx';
import { esAbierta, useSolicitudes } from '../solicitudes.tsx';
import { SERVICIOS, TAMANOS, diaChile, etiquetaDia, leerPesos, notaTexto, numero, pesos, sumarDias } from '../textos.ts';
import type { Autorizacion, Direccion, Perro, PerfilPublico, Punto, Tamano, TipoServicio } from '../tipos.ts';

/** Lo que Buscar deja elegido: el punto del servicio que todavía puede no estar guardado. */
export interface EleccionBuscar {
  punto: Punto;
  etiqueta: string;
  texto: string;
  origen: 'google' | 'gps' | 'mapa' | 'guardada';
  placeId?: string;
  direccionId?: string;
}

const tamanoDe = (kg: number): Tamano => (kg <= 10 ? 'pequeno' : kg <= 25 ? 'mediano' : 'grande');
const NUEVA = 'nueva';

/** Para otro día, Buscar manda la fecha y la hora en la dirección: `?fecha=2026-12-23&hora=10:00`. */
interface Agendado { fecha: string; hora: string }
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;
const DURACION: Record<TipoServicio, number> = { paseo30: 30, paseo60: 60, cuidado: 60 };

export function Solicitar() {
  const { id = '' } = useParams();
  const [buscar] = useSearchParams();
  const fecha = buscar.get('fecha') ?? '';
  const hora = buscar.get('hora') ?? '';
  const agendado: Agendado | null = FECHA.test(fecha) && HORA.test(hora) ? { fecha, hora } : null;
  const carga = juntar(
    useDatos<{ proveedor: PerfilPublico }>(`/${agendado ? 'agendables' : 'disponibles'}/${encodeURIComponent(id)}`),
    juntar(useDatos<{ perros: Perro[] }>('/perros'),
      juntar(useDatos<{ direcciones: Direccion[] }>('/direcciones'), useDatos<{ autorizacion: Autorizacion | null }>('/autorizacion-veterinaria'))));
  return (
    <Pagina titulo="Solicitar un servicio" volver={{ a: '/buscar', texto: 'Buscar proveedores' }}>
      {carga.error && !carga.datos
        ? <SinProveedor mensaje={carga.error} reintentar={carga.reintentar} />
        : (
          <Segun carga={carga}>
            {([{ proveedor }, [{ perros }, [{ direcciones }, { autorizacion }]]]) => (
              perros.length === 0
                ? (
                  <>
                    <p className="vacio">Para solicitar un servicio necesitas registrar a tu perro. Crea su ficha primero.</p>
                    <Link className="boton" to="/perros/nuevo">Crear la ficha de mi perro</Link>
                  </>
                )
                : <FormularioSolicitud proveedor={proveedor} perros={perros} direcciones={direcciones} autorizacion={autorizacion} agendado={agendado} />
            )}
          </Segun>
        )}
    </Pagina>
  );
}

function SinProveedor({ mensaje, reintentar }: { mensaje: string; reintentar: () => void }) {
  return (
    <>
      <Fallo mensaje={`${mensaje} Puede que el proveedor ya no esté disponible.`} reintentar={reintentar} />
      <Link className="boton boton-claro" to="/buscar">Volver a Buscar</Link>
    </>
  );
}

function FormularioSolicitud({ proveedor, perros, direcciones: iniciales, autorizacion, agendado }: {
  proveedor: PerfilPublico; perros: Perro[]; direcciones: Direccion[]; autorizacion: Autorizacion | null; agendado: Agendado | null;
}) {
  const { avisar } = useApp();
  const { refrescar, dueno } = useSolicitudes();
  const navegar = useNavigate();
  const eleccion = (useLocation().state as { eleccion?: EleccionBuscar; servicio?: TipoServicio } | null)?.eleccion ?? null;
  const servicioInicial = (useLocation().state as { servicio?: TipoServicio } | null)?.servicio;

  const [servicios, setServicios] = useState(proveedor.servicios);
  const [servicio, setServicio] = useState<TipoServicio | ''>(
    servicioInicial && proveedor.servicios.some((s) => s.tipo === servicioInicial) ? servicioInicial : proveedor.servicios[0]?.tipo ?? '');
  // Cada perro: por qué no sirve (o null). Se preselecciona el primero que este proveedor recibe y no tiene una solicitud abierta.
  const motivoDe = (p: Perro): string | null => {
    // Para otro día, el servidor revisa si el horario del perro se cruza con otro servicio; aquí solo se revisa lo inmediato.
    if (!agendado && dueno?.some((s) => s.perro.id === p.id && esAbierta(s.estado) && (s.modalidad === 'inmediato' || seCruzaAhora(s, servicio)))) return 'ya tiene una solicitud abierta';
    if (!proveedor.tamanos.includes(tamanoDe(p.pesoKg))) return `${proveedor.nombre} no recibe perros de su tamaño`;
    return null;
  };
  const [perroId, setPerroId] = useState(() => (perros.find((p) => motivoDe(p) === null) ?? perros[0])?.id ?? '');
  const usables = iniciales.filter((d) => d.lat !== null);
  const sinGuardar = eleccion !== null && !eleccion.direccionId;
  const [direccionId, setDireccionId] = useState(
    sinGuardar ? NUEVA : eleccion?.direccionId ?? usables.find((d) => d.dentroDeZona)?.id ?? usables[0]?.id ?? '');
  const [nombre, setNombre] = useState('Mi ubicación');
  const [detalle, setDetalle] = useState('');
  const [nota, setNota] = useState('');
  const [autoriza, setAutoriza] = useState(false);
  const [cambiaMonto, setCambiaMonto] = useState(false);
  const [monto, setMonto] = useState(autorizacion ? String(autorizacion.montoMaximo) : '100000');

  const oferta = servicios.find((s) => s.tipo === servicio);
  const perro = perros.find((p) => p.id === perroId);
  const tamano = perro ? tamanoDe(perro.pesoKg) : null;
  const noRecibe = tamano !== null && !proveedor.tamanos.includes(tamano);
  const motivoPerro = perro ? motivoDe(perro) : null;
  const ninguno = perros.every((p) => motivoDe(p) !== null);
  const guardada = usables.find((d) => d.id === direccionId);
  const fuera = guardada ? !guardada.dentroDeZona : false;
  const pedirAutorizacion = autorizacion === null || cambiaMonto;
  const [visto, setVisto] = useState<number | null>(null);
  const precioVisto = visto ?? oferta?.precio ?? 0;

  async function enviar() {
    if (!oferta) throw new ErrorApi(0, 'sin_servicio', 'Elige un servicio.');
    if (motivoPerro) throw new ErrorApi(0, 'perro_no_sirve', `${perro!.nombre} ${motivoPerro}. Elige otro perro.`);
    if (pedirAutorizacion) {
      await api('PUT', '/autorizacion-veterinaria', { autoriza, montoMaximo: leerPesos(monto) });
    }
    let idDireccion = direccionId;
    if (direccionId === NUEVA && eleccion) {
      const origen = eleccion.origen === 'guardada' ? 'mapa' : eleccion.origen;
      const { direccion } = await api<{ direccion: Direccion }>('POST', '/direcciones', {
        nombre, texto: eleccion.texto, ...(detalle.trim() && { detalle }), lat: eleccion.punto.lat, lng: eleccion.punto.lng, origen,
        ...(origen === 'google' && { placeId: eleccion.placeId }),
      });
      idDireccion = direccion.id;
      setDireccionId(direccion.id);
    }
    try {
      await api('POST', '/solicitudes', {
        proveedorId: proveedor.id, perroId, servicio: oferta.tipo, direccionId: idDireccion, precioVisto, ...(nota.trim() && { nota }),
        ...(agendado && { modalidad: 'agendado', fecha: agendado.fecha, hora: agendado.hora }),
      });
    } catch (e) {
      if (e instanceof ErrorApi && e.codigo === 'precio_cambio') {
        // Se muestra el precio nuevo y se pide confirmar de nuevo.
        try {
          const { proveedor: actual } = await api<{ proveedor: PerfilPublico }>('GET', `/${agendado ? 'agendables' : 'disponibles'}/${encodeURIComponent(proveedor.id)}`);
          setServicios(actual.servicios);
          setVisto(actual.servicios.find((s) => s.tipo === oferta.tipo)?.precio ?? null);
        } catch { /* Si ya no está disponible, el aviso del error lo explica. */ }
      }
      throw e;
    }
    avisar(agendado ? 'Enviamos tu solicitud. Verás aquí hasta qué hora tiene el proveedor para responder.' : 'Enviamos tu solicitud. Tienes la respuesta aquí en unos minutos.');
    await refrescar();
    navegar('/servicios');
  }

  const traducir = (campo: string) => (campo === 'nombre' || campo === 'detalle' ? campo : campo === 'montoMaximo' ? 'monto' : campo);

  return (
    <>
      <section className="panel panel-aprobado" aria-label="Proveedor">
        <h2>{proveedor.nombre}</h2>
        <p>{notaTexto(proveedor.calificacion, proveedor.cantidadCalificaciones)}</p>
        <p className="ayuda">Recibe perros {proveedor.tamanos.map((t) => TAMANOS[t].split(',')[0]!.toLowerCase()).join(', ')}.</p>
      </section>

      {agendado && <Cuando agendado={agendado} />}

      <Formulario boton={oferta ? `Solicitar por ${pesos(precioVisto)}` : 'Solicitar'} enviar={enviar} traducirCampo={traducir}
        campoPorCodigo={{ falta_autorizacion: 'autoriza' }}>
        <Seleccion campo="perroId" etiqueta="¿Para qué perro?" valor={perroId} cambiar={setPerroId}
          opciones={perros.map((p) => ({ id: p.id, nombre: `${p.nombre} (${numero(p.pesoKg)} kg)${motivoDe(p) ? `: ${motivoDe(p)}` : ''}` }))} />
        {ninguno && <p className="nota nota-error" role="alert">Ninguno de tus perros puede solicitar a {proveedor.nombre} ahora: {perros.map((p) => `${p.nombre} ${motivoDe(p)}`).join('; ')}.</p>}
        {!ninguno && motivoPerro && !noRecibe && <p className="nota nota-error" role="alert">{perro!.nombre} {motivoPerro}. Elige otro perro.</p>}
        {noRecibe && <p className="nota nota-error" role="alert">{proveedor.nombre} no recibe perros de tamaño {TAMANOS[tamano!].split(',')[0]!.toLowerCase()}. Elige otro perro u otro proveedor.</p>}

        <Seleccion campo="servicio" etiqueta="Servicio" valor={servicio} cambiar={(v) => { setServicio(v as TipoServicio); setVisto(null); }}
          opciones={servicios.map((s) => ({ id: s.tipo, nombre: `${SERVICIOS[s.tipo]}: ${pesos(s.precio)}` }))} />

        <Grupo campo="direccionId" titulo="¿Dónde?" ayuda="Solo ve la zona aproximada hasta que acepte. Después le mostramos la dirección exacta.">
          {sinGuardar && (
            <label className="opcion">
              <input type="radio" name="direccion" checked={direccionId === NUEVA} onChange={() => setDireccionId(NUEVA)} />
              <span>La ubicación que elegiste: {eleccion.etiqueta}</span>
            </label>
          )}
          {usables.map((d) => (
            <label key={d.id} className="opcion">
              <input type="radio" name="direccion" checked={direccionId === d.id} onChange={() => setDireccionId(d.id)} />
              <span>{d.nombre}: {d.texto}{!d.dentroDeZona && ' (fuera de la zona)'}</span>
            </label>
          ))}
          {!sinGuardar && usables.length === 0 && (
            <p className="vacio">Aún no tienes direcciones guardadas. <Link to="/buscar">Elige una ubicación en Buscar</Link> y vuelve a solicitar.</p>
          )}
        </Grupo>
        {direccionId === NUEVA && (
          <div className="dentro">
            <Texto campo="nombre" etiqueta="Nombre para guardar esta dirección" ayuda="Por ejemplo: Casa." valor={nombre} cambiar={setNombre} />
            <Texto campo="detalle" etiqueta="Departamento o referencia" opcional valor={detalle} cambiar={setDetalle} />
          </div>
        )}
        {fuera && <p className="nota nota-error" role="alert">Esta dirección está fuera de la zona de cobertura. Elige otra.</p>}

        <Parrafo campo="nota" etiqueta="Nota para el proveedor" opcional ayuda="Hasta 300 caracteres. Por ejemplo, dónde está la correa." valor={nota} cambiar={setNota} />

        {pedirAutorizacion
          ? (
            <Grupo campo="autoriza" titulo="Atención veterinaria urgente" ayuda="Si el perro necesita un veterinario durante el servicio, ¿hasta cuánto autorizas?">
              <Casilla marcada={autoriza} cambiar={setAutoriza}>Autorizo la atención veterinaria urgente de mi perro</Casilla>
              <Texto campo="monto" etiqueta="Monto máximo en pesos" ayuda="Entre $10.000 y $2.000.000." inputMode="numeric" valor={monto} cambiar={setMonto} />
            </Grupo>
          )
          : (
            <div className="campo">
              <p>Autorizaste atención veterinaria urgente hasta <strong>{pesos(autorizacion.montoMaximo)}</strong>.</p>
              <button type="button" className="boton boton-texto" onClick={() => { setCambiaMonto(true); setAutoriza(true); }}>Cambiar el monto</button>
            </div>
          )}

        <section className="total" aria-label="Precio total">
          <p>Total a pagar <strong>{pesos(precioVisto)}</strong></p>
          <p className="ayuda">El precio no cambia después de que el proveedor acepte. En esta versión de prueba el pago es simulado: no se cobra dinero real.
            {agendado
            ? 'La solicitud vence si el proveedor no responde en 4 horas o antes de la hora del servicio.'
            : 'La solicitud vence si nadie responde en 5 minutos.'}</p>
          {agendado && <p className="ayuda">Cancelar es gratis hasta 12 horas antes del servicio; después, tiene un costo del 50 %.</p>}
        </section>
      </Formulario>
    </>
  );
}

/** Un servicio inmediato pedido ahora se cruza con un agendado si ese ocupa el rato del paseo (sin margen de traslado). */
function seCruzaAhora(s: { inicio: string | null; fin: string | null }, servicio: TipoServicio | ''): boolean {
  if (!s.inicio || !s.fin) return false;
  const desde = Date.now();
  const hasta = desde + ((servicio ? DURACION[servicio] : 60) + 30) * 60_000;
  return new Date(s.inicio).getTime() < hasta && desde < new Date(s.fin).getTime();
}

/** Fecha, hora y regla de cancelación del servicio para otro día, a la vista antes de confirmar. */
function Cuando({ agendado }: { agendado: Agendado }) {
  const dia = etiquetaDia(agendado.fecha, true);
  const lejos = agendado.fecha > sumarDias(diaChile(Date.now()), 14);
  return (
    <section className="panel" aria-label="Cuándo es el servicio">
      <h2>Para otro día</h2>
      <p className="cuando"><span>Día y hora (hora de Chile)</span><strong>{dia}, {agendado.hora}</strong></p>
      <p><strong>Regla de cancelación:</strong> es gratis hasta 12 horas antes del servicio. Si cancelas con menos de 12 horas de anticipación, tiene un costo del 50 %.</p>
      {lejos && <p className="nota nota-error" role="alert">Solo puedes agendar hasta 14 días hacia adelante. <Link to="/buscar">Elige otra fecha</Link>.</p>}
      <Link className="boton boton-claro" to="/buscar">Cambiar fecha u hora</Link>
    </section>
  );
}
