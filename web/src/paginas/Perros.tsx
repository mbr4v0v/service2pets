import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, mensajeDe } from '../api.ts';
import { Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { useDatos } from '../datos.ts';
import { Formulario, Foto, Opciones, Parrafo, SiNo, Texto } from '../formulario.tsx';
import { CONDUCTAS, leerNumero, numero } from '../textos.ts';
import type { Conducta, Perro } from '../tipos.ts';

export function MisPerros() {
  const carga = useDatos<{ perros: Perro[] }>('/perros');
  return (
    <Pagina titulo="Mis perros">
      <Segun carga={carga}>
        {({ perros }) => (
          <>
            {perros.length === 0
              ? <p className="vacio">Aún no registras perros. Crea la ficha del primero.</p>
              : (
                <ul className="tarjetas">
                  {perros.map((p) => (
                    <li key={p.id}>
                      <Link className="tarjeta tarjeta-foto" to={`/perros/${p.id}`}>
                        {p.fotoId ? <img className="foto" src={`/api/fotos/${p.fotoId}`} alt="" /> : <span className="foto foto-vacia" aria-hidden="true">{p.nombre[0]}</span>}
                        <div>
                          <h2>{p.nombre}</h2>
                          <p>{p.raza}</p>
                          <p>{p.edadAnios === 1 ? '1 año' : `${p.edadAnios} años`}, {numero(p.pesoKg)} kg</p>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            <Link className="boton" to="/perros/nuevo">Agregar perro</Link>
          </>
        )}
      </Segun>
    </Pagina>
  );
}

export function FichaPerro() {
  const { id } = useParams();
  return id ? <EditarPerro key={id} id={id} /> : (
    <Pagina titulo="Agregar perro" volver={{ a: '/perros', texto: 'Mis perros' }}><Ficha /></Pagina>
  );
}

function EditarPerro({ id }: { id: string }) {
  const carga = useDatos<{ perro: Perro }>(`/perros/${encodeURIComponent(id)}`);
  return (
    <Pagina titulo={carga.datos ? `Ficha de ${carga.datos.perro.nombre}` : 'Ficha del perro'} volver={{ a: '/perros', texto: 'Mis perros' }}>
      <Segun carga={carga}>{({ perro }) => <><Ficha perro={perro} /><Eliminar perro={perro} /></>}</Segun>
    </Pagina>
  );
}

function Ficha({ perro }: { perro?: Perro }) {
  const { avisar } = useApp();
  const navegar = useNavigate();
  const [f, setF] = useState({
    nombre: perro?.nombre ?? '',
    raza: perro?.raza ?? '',
    edadAnios: perro ? String(perro.edadAnios) : '',
    pesoKg: perro ? String(perro.pesoKg).replace('.', ',') : '',
    fotoId: perro?.fotoId ?? null,
    microchip: perro?.microchip ?? '',
    vacunasAlDia: perro?.vacunasAlDia ?? null,
    vacunasDetalle: perro?.vacunasDetalle ?? '',
    alergiasMedicamentos: perro?.alergiasMedicamentos ?? '',
    conductaPersonas: perro?.conductaPersonas ?? null as Conducta | null,
    conductaPerros: perro?.conductaPerros ?? null as Conducta | null,
    mordeduras: perro?.mordeduras ?? null,
    mordedurasDetalle: perro?.mordedurasDetalle ?? '',
    potencialmentePeligroso: perro?.potencialmentePeligroso ?? null,
    veterinarioNombre: perro?.veterinarioNombre ?? '',
    veterinarioTelefono: perro?.veterinarioTelefono ?? '',
    emergenciaNombre: perro?.emergenciaNombre ?? '',
    emergenciaTelefono: perro?.emergenciaTelefono ?? '',
  });
  type Campos = typeof f;
  const poner = <C extends keyof Campos>(campo: C) => (valor: Campos[C]) => setF((previo) => ({ ...previo, [campo]: valor }));
  const texto = <C extends keyof Campos>(campo: C) => ({ campo, valor: f[campo], cambiar: poner(campo) });

  async function enviar() {
    const datos = { ...f, edadAnios: leerNumero(f.edadAnios), pesoKg: leerNumero(f.pesoKg) };
    await api(perro ? 'PUT' : 'POST', perro ? `/perros/${perro.id}` : '/perros', datos);
    avisar(perro ? 'Guardamos los cambios.' : `${f.nombre.trim()} ya tiene su ficha.`);
    navegar('/perros');
  }

  return (
    <Formulario boton={perro ? 'Guardar cambios' : 'Guardar ficha'} enviar={enviar}
      campoPorCodigo={{ perro_no_admitido: 'potencialmentePeligroso' }}>
      <h2>Datos básicos</h2>
      <Texto etiqueta="Nombre" {...texto('nombre')} />
      <Texto etiqueta="Raza" ayuda="Si no tiene una raza definida, escribe Mestizo." {...texto('raza')} />
      <Texto etiqueta="Edad en años" ayuda="Si tiene menos de un año, escribe 0." inputMode="numeric" {...texto('edadAnios')} />
      <Texto etiqueta="Peso en kilos" ayuda="Por ejemplo, 12,5." inputMode="decimal" {...texto('pesoKg')} />
      <Foto campo="fotoId" etiqueta="Foto" fotoId={f.fotoId} cambiar={poner('fotoId')} descripcion="Foto del perro" opcional />
      <Texto etiqueta="Número de microchip" ayuda="Tiene 15 dígitos." inputMode="numeric" opcional {...texto('microchip')} />

      <h2>Salud</h2>
      <SiNo campo="vacunasAlDia" titulo="¿Tiene sus vacunas al día?" valor={f.vacunasAlDia} cambiar={poner('vacunasAlDia')} />
      <Parrafo etiqueta="Detalle de vacunas" opcional {...texto('vacunasDetalle')} />
      <Parrafo etiqueta="Alergias o medicamentos" opcional {...texto('alergiasMedicamentos')} />

      <h2>Conducta</h2>
      <Opciones campo="conductaPersonas" titulo="¿Cómo es su conducta con las personas?" opciones={CONDUCTAS}
        valor={f.conductaPersonas} cambiar={poner('conductaPersonas')} />
      <Opciones campo="conductaPerros" titulo="¿Cómo es su conducta con otros perros?" opciones={CONDUCTAS}
        valor={f.conductaPerros} cambiar={poner('conductaPerros')} />
      <SiNo campo="mordeduras" titulo="¿Ha mordido o atacado antes?" ayuda="Declararlo protege a tu perro y a quien lo cuide."
        valor={f.mordeduras} cambiar={poner('mordeduras')} />
      {f.mordeduras && <Parrafo etiqueta="Cuéntanos qué pasó" {...texto('mordedurasDetalle')} />}
      <SiNo campo="potencialmentePeligroso" titulo="¿Está calificado como potencialmente peligroso?"
        ayuda="No podemos recibir perros con esta calificación." valor={f.potencialmentePeligroso}
        cambiar={poner('potencialmentePeligroso')} />

      <h2>Contactos</h2>
      <Texto etiqueta="Nombre del contacto de emergencia" {...texto('emergenciaNombre')} />
      <Texto etiqueta="Celular del contacto de emergencia" ayuda="Por ejemplo, 9 1234 5678." type="tel" {...texto('emergenciaTelefono')} />
      <Texto etiqueta="Veterinario o clínica" opcional {...texto('veterinarioNombre')} />
      <Texto etiqueta="Teléfono del veterinario" type="tel" opcional {...texto('veterinarioTelefono')} />
    </Formulario>
  );
}

function Eliminar({ perro }: { perro: Perro }) {
  const { avisar } = useApp();
  const navegar = useNavigate();
  const [confirmando, setConfirmando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function eliminar() {
    setEliminando(true);
    setError(null);
    try {
      await api('DELETE', `/perros/${perro.id}`);
      avisar(`Eliminamos la ficha de ${perro.nombre}.`);
      navegar('/perros');
    } catch (e) {
      setError(mensajeDe(e));
      setEliminando(false);
    }
  }

  return (
    <section className="zona-eliminar" aria-label="Eliminar ficha">
      {confirmando ? (
        <>
          <p>¿Eliminar la ficha de {perro.nombre}? No se puede recuperar.</p>
          <div className="acciones">
            <button type="button" className="boton boton-peligro" onClick={eliminar} disabled={eliminando}>Sí, eliminar</button>
            <button type="button" className="boton boton-claro" onClick={() => setConfirmando(false)} disabled={eliminando} autoFocus>Cancelar</button>
          </div>
        </>
      ) : <button type="button" className="boton boton-texto-peligro" onClick={() => setConfirmando(true)}>Eliminar ficha</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
