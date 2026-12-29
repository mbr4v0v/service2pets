import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, mensajeDe } from '../api.ts';
import { Datos, Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { useDatos } from '../datos.ts';
import { Formulario, Texto } from '../formulario.tsx';
import { fechaHoraChile } from '../textos.ts';
import type { EntregaDatos, Persona } from '../tipos.ts';

/** Buscar a una persona para entregarle o eliminar sus datos (A6). */
export function AdminPersonas() {
  const [texto, setTexto] = useState('');
  const [personas, setPersonas] = useState<Persona[] | null>(null);
  async function buscar() {
    setPersonas((await api<{ personas: Persona[] }>('POST', '/admin/personas/buscar', { texto })).personas);
  }
  return (
    <Pagina titulo="Personas">
      <p className="ayuda">Busca a quien pidió una copia de sus datos o que los eliminemos.</p>
      <Formulario boton="Buscar" enviar={buscar}>
        <Texto campo="texto" etiqueta="Nombre o correo" valor={texto} cambiar={setTexto} />
      </Formulario>
      <div role="status">{personas?.length === 0 && <p className="vacio">No encontramos a nadie con ese nombre o correo.</p>}</div>
      {personas && personas.length > 0 && (
        <ul className="tarjetas">
          {personas.map((p) => (
            <li key={p.id}>
              <Link className="tarjeta" to={`/admin/personas/${p.id}`}>
                <h2 className="titulo-item">{p.nombre}</h2>
                <p>{p.correo}</p>
                {p.proveedorId && <p>También es proveedor</p>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {personas?.length === 50 && <p className="ayuda">Se muestran las primeras 50. Escribe algo más preciso para acotar.</p>}
    </Pagina>
  );
}

export function AdminPersona() {
  const { id = '' } = useParams();
  const carga = useDatos<{ persona: Persona; impedimentos: { codigo: string; mensaje: string }[] }>(`/admin/personas/${encodeURIComponent(id)}`);
  return (
    <Pagina titulo="Datos de una persona" volver={{ a: '/admin/personas', texto: 'Personas' }}>
      <Segun carga={carga}>
        {({ persona: p, impedimentos }) => (
          <>
            <section className="panel">
              <h2>{p.nombre}</h2>
              <Datos filas={[['Correo', p.correo], ['Celular', p.telefono], ['Cuenta creada', new Date(p.creadoEn).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' })], ['Proveedor', p.proveedorId ? 'Sí' : 'No']]} />
            </section>
            {!p.esAdmin && <Contrasena persona={p} />}
            <Entregar persona={p} />
            <section>
              <h2>Eliminar sus datos</h2>
              {impedimentos.length > 0
                ? (
                  <div className="nota">
                    <p><strong>Todavía no se puede:</strong></p>
                    <ul className="lista-simple">{impedimentos.map((i) => <li key={i.codigo}>{i.mensaje}</li>)}</ul>
                  </div>
                )
                : <Eliminar persona={p} />}
            </section>
          </>
        )}
      </Segun>
    </Pagina>
  );
}

/** Enlace de un solo uso para quien olvidó su contraseña. Se muestra solo una vez. */
function Contrasena({ persona }: { persona: Persona }) {
  const { avisar } = useApp();
  const [enlace, setEnlace] = useState<{ url: string; expiraEn: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function crear() {
    setEnviando(true);
    setError(null);
    try {
      const r = await api<{ token: string; expiraEn: string }>('POST', `/admin/personas/${persona.id}/recuperacion`);
      // Después de #: el navegador no lo envía al servidor, así que no queda en los registros.
      setEnlace({ url: `${window.location.origin}/recuperar#${r.token}`, expiraEn: r.expiraEn });
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setEnviando(false);
    }
  }
  async function copiar() {
    try {
      await navigator.clipboard.writeText(enlace!.url);
      avisar('Copiaste el enlace.');
    } catch {
      setError('No pudimos copiarlo. Selecciona el enlace y cópialo a mano.');
    }
  }
  const mensaje = enlace && `Hola. Para poner una contraseña nueva en Service2Pets, abre este enlace. Sirve una sola vez y vence en una hora: ${enlace.url}`;
  return (
    <section>
      <h2>Contraseña olvidada</h2>
      <p>Crea un enlace para que esta persona ponga una contraseña nueva. Sirve una sola vez y vence en una hora.</p>
      <p className="ayuda">Confirma antes que quien lo pide es esa persona: con el enlace se puede entrar a su cuenta.</p>
      {enlace && mensaje && (
        <div className="nota">
          <p><strong>Enlace listo</strong> hasta el {fechaHoraChile(enlace.expiraEn)}. No lo volveremos a mostrar.</p>
          <p className="enlace-largo">{enlace.url}</p>
          <a className="boton" href={`https://wa.me/${persona.telefono.replace(/\D/g, '')}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>{' '}
          <button type="button" className="boton boton-claro" onClick={() => void copiar()}>Copiar el enlace</button>
        </div>
      )}
      <button type="button" className={`boton${enlace ? ' boton-claro' : ''}`} onClick={() => void crear()} disabled={enviando}>
        {enviando ? 'Creando…' : enlace ? 'Crear otro (anula el anterior)' : 'Crear enlace'}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Entregar({ persona }: { persona: Persona }) {
  const { avisar } = useApp();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function descargar() {
    setEnviando(true);
    setError(null);
    try {
      const datos = await api<EntregaDatos>('GET', `/admin/personas/${persona.id}/datos`);
      const url = URL.createObjectURL(new Blob([documento(persona, datos)], { type: 'text/html' }));
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = 'mis-datos-service2pets.html';
      enlace.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      avisar('Descargamos el archivo con sus datos.');
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setEnviando(false);
    }
  }
  return (
    <section>
      <h2>Entregar sus datos</h2>
      <p>Descarga un archivo con todo lo que guardamos de esta persona, con sus fotos. Se abre en cualquier navegador.</p>
      <p className="ayuda">Antes de enviarlo, confirma que quien lo pide es esa persona. Contiene su dirección y teléfonos.</p>
      <button type="button" className="boton" onClick={() => void descargar()} disabled={enviando}>{enviando ? 'Preparando…' : 'Descargar sus datos'}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Eliminar({ persona }: { persona: Persona }) {
  const { avisar } = useApp();
  const ir = useNavigate();
  const [correo, setCorreo] = useState('');
  async function eliminar() {
    await api('POST', `/admin/personas/${persona.id}/eliminar`, { correo });
    avisar('Eliminamos los datos de esa persona.');
    void ir('/admin/personas', { replace: true });
  }
  return (
    <>
      <p>Se borran su nombre, correo, teléfono, perros, direcciones, fotos, notas y, si es proveedor, su postulación y perfil. No podrá volver a entrar.</p>
      <p>Los servicios y montos se conservan, pero sin decir de quién eran. <strong>No se puede deshacer.</strong></p>
      <details>
        <summary>Eliminar los datos…</summary>
        <Formulario boton="Eliminar para siempre" enviar={eliminar} campoPorCodigo={{ correo_distinto: 'correo' }}>
          <Texto campo="correo" etiqueta="Escribe el correo de esta persona para confirmar" type="email" valor={correo} cambiar={setCorreo} autoComplete="off" />
        </Formulario>
      </details>
    </>
  );
}

const ENTIDADES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Todo lo que escribió una persona pasa por aquí: el archivo nunca ejecuta ni interpreta sus textos. */
const escapar = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ENTIDADES[c]!);
const legible = (v: string | number | boolean | null) => (v === null || v === '' ? 'Sin dato' : v === true ? 'Sí' : v === false ? 'No' : escapar(v));

function documento(persona: Persona, { secciones, fotos }: EntregaDatos): string {
  const cuerpo = secciones.map((s) => `<h2>${escapar(s.titulo)}</h2>${s.registros.map((r) =>
    `<table>${Object.entries(r).map(([k, v]) => `<tr><th scope="row">${escapar(k)}</th><td>${legible(v)}</td></tr>`).join('')}</table>`).join('')}`).join('');
  const imagenes = fotos.length
    ? `<h2>Fotos</h2>${fotos.map((f) => `<figure><img alt="${escapar(f.titulo)}" src="data:${escapar(f.tipo)};base64,${escapar(f.datos)}"><figcaption>${escapar(f.titulo)}</figcaption></figure>`).join('')}`
    : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>Datos de ${escapar(persona.nombre)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:48rem;margin:auto;padding:1rem}table{border-collapse:collapse;width:100%;margin:0 0 1rem}th,td{border:1px solid #ccc;padding:.4rem;text-align:left;vertical-align:top;overflow-wrap:anywhere;white-space:pre-line}th{width:35%;font-weight:600}img{max-width:100%}figure{margin:0 0 1rem}</style></head>
<body><h1>Datos de ${escapar(persona.nombre)} en Service2Pets</h1><p>Preparado el ${escapar(fechaHoraChile(new Date().toISOString()))}, hora de Chile.</p>${cuerpo}${imagenes}</body></html>`;
}
