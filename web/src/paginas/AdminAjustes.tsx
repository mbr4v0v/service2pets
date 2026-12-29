import { useState } from 'react';
import { api } from '../api.ts';
import { Pagina, Segun } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { useDatos } from '../datos.ts';
import { Casilla, Formulario, Grupo, Seleccion, Texto } from '../formulario.tsx';
import { SERVICIOS, TIPOS_SERVICIO, leerNumero, leerPesos } from '../textos.ts';
import type { Ajustes, TipoServicio, Zona } from '../tipos.ts';

export function AdminAjustes() {
  const ajustes = useDatos<{ ajustes: Ajustes }>('/admin/ajustes');
  const zonas = useDatos<{ zonas: Zona[] }>('/zonas');
  return (
    <Pagina titulo="Ajustes">
      <Segun carga={ajustes}>
        {({ ajustes: a }) => <Segun carga={zonas}>{({ zonas: z }) => <FormularioAjustes ajustes={a} zonas={z} />}</Segun>}
      </Segun>
    </Pagina>
  );
}

function FormularioAjustes({ ajustes, zonas }: { ajustes: Ajustes; zonas: Zona[] }) {
  const { avisar } = useApp();
  const [puntoCentralId, setPunto] = useState(ajustes.puntoCentralId);
  const [radio, setRadio] = useState(String(ajustes.radioKm).replace('.', ','));
  const [comision, setComision] = useState(String(ajustes.comisionPorcentaje));
  const [activos, setActivos] = useState(ajustes.serviciosActivos);
  const [precios, setPrecios] = useState(() => Object.fromEntries(TIPOS_SERVICIO.map((t) => [
    t, { min: String(ajustes.precios[t].min), max: String(ajustes.precios[t].max) },
  ])) as Record<TipoServicio, { min: string; max: string }>);

  async function enviar() {
    await api('PUT', '/admin/ajustes', {
      puntoCentralId,
      radioKm: leerNumero(radio),
      comisionPorcentaje: leerNumero(comision),
      serviciosActivos: activos,
      precios: Object.fromEntries(TIPOS_SERVICIO.map((t) => [t, { min: leerPesos(precios[t].min), max: leerPesos(precios[t].max) }])),
    });
    avisar('Guardamos los ajustes.');
  }

  return (
    <Formulario boton="Guardar ajustes" enviar={enviar}>
      <h2>Zona</h2>
      <Seleccion campo="puntoCentralId" etiqueta="Punto central" valor={puntoCentralId} cambiar={setPunto} opciones={zonas} />
      <Texto campo="radioKm" etiqueta="Radio en kilómetros" ayuda="De 1 a 10, con un decimal como máximo." inputMode="decimal" valor={radio} cambiar={setRadio} />
      <h2>Servicios y comisión</h2>
      <Grupo campo="serviciosActivos" titulo="Servicios disponibles">
        <Casilla marcada={activos.paseo} cambiar={(paseo) => setActivos({ ...activos, paseo })}>Paseo</Casilla>
        <Casilla marcada={activos.cuidado} cambiar={(cuidado) => setActivos({ ...activos, cuidado })}>Cuidado en casa del dueño</Casilla>
      </Grupo>
      <Texto campo="comisionPorcentaje" etiqueta="Comisión en porcentaje" ayuda="Entero de 0 a 50." inputMode="numeric" valor={comision} cambiar={setComision} />
      <h2>Rango de precios</h2>
      <p className="ayuda">En pesos, de $1.000 a $200.000. Los precios que ya guardaron los proveedores no cambian.</p>
      {TIPOS_SERVICIO.map((t) => (
        <Grupo key={t} campo={`precios.${t}`} titulo={SERVICIOS[t]}>
          <div className="par">
            {(['min', 'max'] as const).map((lado) => (
              <Texto key={lado} campo={`precios.${t}.${lado}`} etiqueta={lado === 'min' ? 'Mínimo' : 'Máximo'} inputMode="numeric"
                valor={precios[t][lado]} cambiar={(v) => setPrecios((p) => ({ ...p, [t]: { ...p[t], [lado]: v } }))} />
            ))}
          </div>
        </Grupo>
      ))}
    </Formulario>
  );
}
