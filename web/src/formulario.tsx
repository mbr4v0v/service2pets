import { createContext, use, useId, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { ErrorApi, mensajeDe, subirFoto } from './api.ts';

const Errores = createContext<Record<string, string>>({});

interface PropsFormulario {
  children: ReactNode;
  boton: string;
  enviar: () => Promise<void>;
  /** Campo junto al que se muestra un error que no es de validación, según su código. */
  campoPorCodigo?: Record<string, string>;
  /** Traduce los nombres de campo de la API a los del formulario. */
  traducirCampo?: (campo: string) => string;
}

export function Formulario({ children, boton, enviar, campoPorCodigo = {}, traducirCampo = (c) => c }: PropsFormulario) {
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ref = useRef<HTMLFormElement>(null);

  async function alEnviar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setErrores({});
    setGeneral(null);
    try {
      await enviar();
    } catch (error) {
      const campo = error instanceof ErrorApi ? campoPorCodigo[error.codigo] : undefined;
      const nuevos: Record<string, string> = campo ? { [campo]: mensajeDe(error) } : {};
      if (error instanceof ErrorApi) {
        for (const [c, mensaje] of Object.entries(error.campos)) nuevos[traducirCampo(c)] = mensaje;
      }
      setErrores(nuevos);
      setGeneral(campo ? 'Revisa los datos marcados.' : mensajeDe(error));
      // Lleva al primer error, una vez que está en pantalla.
      requestAnimationFrame(() => {
        const primero = ref.current?.querySelector<HTMLElement>('[aria-invalid="true"], .con-error input');
        (primero ?? ref.current?.querySelector<HTMLElement>('[role="alert"]'))?.focus();
      });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form ref={ref} onSubmit={alEnviar} noValidate aria-busy={enviando}>
      <Errores value={errores}>{children}</Errores>
      {general && <p className="nota nota-error" role="alert" tabIndex={-1}>{general}</p>}
      <button className="boton" type="submit" disabled={enviando}>{enviando ? 'Enviando…' : boton}</button>
    </form>
  );
}

export function ErrorDe({ campo, id }: { campo: string; id?: string }) {
  const error = use(Errores)[campo];
  return error ? <p className="error" id={id}>{error}</p> : null;
}

interface PropsCampo {
  campo: string;
  etiqueta: string;
  valor: string;
  cambiar: (valor: string) => void;
  ayuda?: string;
  opcional?: boolean;
}

function useCampo(campo: string, ayuda?: string) {
  const id = useId();
  const error = use(Errores)[campo];
  const descripcion = [ayuda && `${id}-ayuda`, error && `${id}-error`].filter(Boolean).join(' ');
  return { id, error, aria: { 'aria-invalid': error ? true : undefined, 'aria-describedby': descripcion || undefined } };
}

function Marco({ id, campo, etiqueta, ayuda, opcional, children }: Omit<PropsCampo, 'valor' | 'cambiar'> & { id: string; children: ReactNode }) {
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}{opcional && <span className="opcional"> (opcional)</span>}</label>
      {ayuda && <p className="ayuda" id={`${id}-ayuda`}>{ayuda}</p>}
      {children}
      <ErrorDe campo={campo} id={`${id}-error`} />
    </div>
  );
}

type Atributos = Pick<InputHTMLAttributes<HTMLInputElement>, 'type' | 'autoComplete' | 'inputMode'>;

export function Texto({ valor, cambiar, type = 'text', autoComplete = 'off', inputMode, ...marco }: PropsCampo & Atributos) {
  const { id, aria } = useCampo(marco.campo, marco.ayuda);
  return (
    <Marco id={id} {...marco}>
      <input id={id} type={type} autoComplete={autoComplete} inputMode={inputMode} value={valor}
        required={!marco.opcional} onChange={(e) => cambiar(e.target.value)} {...aria} />
    </Marco>
  );
}

export function Parrafo({ valor, cambiar, ...marco }: PropsCampo) {
  const { id, aria } = useCampo(marco.campo, marco.ayuda);
  return (
    <Marco id={id} {...marco}>
      <textarea id={id} rows={4} value={valor} required={!marco.opcional} onChange={(e) => cambiar(e.target.value)} {...aria} />
    </Marco>
  );
}

export function Seleccion({ valor, cambiar, opciones, ...marco }: PropsCampo & { opciones: { id: string; nombre: string }[] }) {
  const { id, aria } = useCampo(marco.campo, marco.ayuda);
  return (
    <Marco id={id} {...marco}>
      <select id={id} value={valor} required onChange={(e) => cambiar(e.target.value)} {...aria}>
        <option value="" disabled>Elige una opción</option>
        {opciones.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
      </select>
    </Marco>
  );
}

/** Grupo de opciones con título y error propios. */
export function Grupo({ campo, titulo, ayuda, children }: { campo: string; titulo: string; ayuda?: string; children: ReactNode }) {
  const { id, error, aria } = useCampo(campo, ayuda);
  return (
    <fieldset className={`campo${error ? ' con-error' : ''}`} aria-describedby={aria['aria-describedby']}>
      <legend>{titulo}</legend>
      {ayuda && <p className="ayuda" id={`${id}-ayuda`}>{ayuda}</p>}
      {children}
      <ErrorDe campo={campo} id={`${id}-error`} />
    </fieldset>
  );
}

interface PropsOpciones<T extends string> {
  campo: string;
  titulo: string;
  ayuda?: string;
  valor: T | null;
  cambiar: (valor: T) => void;
  opciones: Record<T, string>;
}

export function Opciones<T extends string>({ campo, titulo, ayuda, valor, cambiar, opciones }: PropsOpciones<T>) {
  const nombre = useId();
  return (
    <Grupo campo={campo} titulo={titulo} ayuda={ayuda}>
      {(Object.keys(opciones) as T[]).map((o) => (
        <label key={o} className="opcion">
          <input type="radio" name={nombre} checked={valor === o} onChange={() => cambiar(o)} />
          <span>{opciones[o]}</span>
        </label>
      ))}
    </Grupo>
  );
}

export function SiNo({ valor, cambiar, ...resto }: {
  campo: string; titulo: string; ayuda?: string; valor: boolean | null; cambiar: (valor: boolean) => void;
}) {
  return (
    <Opciones {...resto} opciones={{ si: 'Sí', no: 'No' }} valor={valor === null ? null : valor ? 'si' : 'no'}
      cambiar={(v) => cambiar(v === 'si')} />
  );
}

export function Casilla({ marcada, cambiar, children, campo }: {
  marcada: boolean; cambiar: (marcada: boolean) => void; children: ReactNode; campo?: string;
}) {
  const { id, error, aria } = useCampo(campo ?? '');
  return (
    <>
      <label className="opcion">
        <input type="checkbox" checked={marcada} onChange={(e) => cambiar(e.target.checked)} {...aria} />
        <span>{children}</span>
      </label>
      {campo && error && <ErrorDe campo={campo} id={`${id}-error`} />}
    </>
  );
}

export function Foto({ campo, etiqueta, fotoId, cambiar, descripcion, opcional }: {
  campo: string; etiqueta: string; fotoId: string | null; cambiar: (id: string | null) => void; descripcion: string; opcional?: boolean;
}) {
  const ayuda = 'Antes de subirla la reducimos y le quitamos datos como la ubicación.';
  const { id, aria } = useCampo(campo, ayuda);
  const [subiendo, setSubiendo] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);

  async function elegir(archivo: File | undefined) {
    if (!archivo) return;
    setSubiendo(true);
    setProblema(null);
    try {
      cambiar(await subirFoto(archivo));
    } catch (e) {
      setProblema(mensajeDe(e));
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <div className="campo">
      <span className="etiqueta">{etiqueta}{opcional && <span className="opcional"> (opcional)</span>}</span>
      <p className="ayuda" id={`${id}-ayuda`}>{ayuda}</p>
      <div className="foto-campo">
        {fotoId && <img className="foto" src={`/api/fotos/${fotoId}`} alt={descripcion} />}
        <div className="foto-acciones">
          <input id={id} className="solo-lector" type="file" accept="image/*" disabled={subiendo}
            onChange={(e) => { void elegir(e.target.files?.[0]); e.target.value = ''; }} {...aria} />
          <label htmlFor={id} className="boton boton-claro">
            {subiendo ? 'Subiendo…' : fotoId ? 'Cambiar foto' : 'Elegir foto'}
          </label>
          {opcional && fotoId && <button type="button" className="boton boton-texto" onClick={() => cambiar(null)}>Quitar foto</button>}
        </div>
      </div>
      {problema && <p className="error" role="alert">{problema}</p>}
      <ErrorDe campo={campo} id={`${id}-error`} />
    </div>
  );
}
