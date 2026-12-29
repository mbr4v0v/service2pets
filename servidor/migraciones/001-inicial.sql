create table usuarios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  correo text not null unique check (correo = lower(correo)),
  telefono text not null,
  contrasena_hash text not null,
  es_admin boolean not null default false,
  terminos_version text,
  terminos_aceptados_en timestamptz,
  creado_en timestamptz not null default now()
);

create table sesiones (
  token_hash bytea primary key,
  usuario_id uuid not null references usuarios on delete cascade,
  expira_en timestamptz not null
);
create index on sesiones (usuario_id);
create index on sesiones (expira_en);

create table intentos_acceso (
  correo text not null,
  momento timestamptz not null default now()
);
create index on intentos_acceso (correo);
create index on intentos_acceso (momento);

create table fotos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references usuarios on delete cascade,
  tipo text not null check (tipo in ('image/jpeg', 'image/png', 'image/webp')),
  datos bytea not null,
  creado_en timestamptz not null default now()
);
create index on fotos (usuario_id);

create table perros (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references usuarios on delete cascade,
  nombre text not null,
  raza text not null,
  edad_anios integer not null check (edad_anios between 0 and 30),
  peso_kg double precision not null check (peso_kg between 0.5 and 120),
  foto_id uuid references fotos,
  microchip text,
  vacunas_al_dia boolean not null,
  vacunas_detalle text,
  alergias_medicamentos text,
  conducta_personas text not null check (conducta_personas in ('buena', 'temerosa', 'reactiva')),
  conducta_perros text not null check (conducta_perros in ('buena', 'temerosa', 'reactiva')),
  mordeduras boolean not null,
  mordeduras_detalle text,
  potencialmente_peligroso boolean not null check (not potencialmente_peligroso),
  veterinario_nombre text,
  veterinario_telefono text,
  emergencia_nombre text not null,
  emergencia_telefono text not null,
  creado_en timestamptz not null default now(),
  check (not mordeduras or mordeduras_detalle is not null)
);
create index on perros (usuario_id);

create table proveedores (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null unique references usuarios on delete cascade,
  estado text not null check (estado in ('pendiente', 'aprobado', 'rechazado', 'suspendido')),
  motivo text,
  foto_id uuid not null references fotos,
  presentacion text not null,
  experiencia text not null,
  referencias jsonb not null,
  -- El perfil está completo cuando estas tres columnas tienen valor.
  tamanos text[],
  zona_base_id text,
  distancia_maxima_km double precision,
  creado_en timestamptz not null default now(),
  check (num_nulls(tamanos, zona_base_id, distancia_maxima_km) in (0, 3))
);

create table proveedor_servicios (
  proveedor_id uuid not null references proveedores on delete cascade,
  tipo text not null check (tipo in ('paseo30', 'paseo60', 'cuidado')),
  precio integer not null check (precio > 0),
  primary key (proveedor_id, tipo)
);

create table proveedor_historial (
  id bigint generated always as identity primary key,
  proveedor_id uuid not null references proveedores on delete cascade,
  accion text not null,
  estado text not null,
  motivo text,
  usuario_id uuid references usuarios on delete set null,
  creado_en timestamptz not null default now()
);
create index on proveedor_historial (proveedor_id);

-- Una sola fila.
create table ajustes (
  unica boolean primary key default true check (unica),
  datos jsonb not null,
  actualizado_por uuid references usuarios on delete set null,
  actualizado_en timestamptz not null default now()
);

insert into ajustes (datos) values ('{
  "puntoCentralId": "santa-ana",
  "radioKm": 4,
  "comisionPorcentaje": 20,
  "serviciosActivos": {"paseo": true, "cuidado": true},
  "precios": {
    "paseo30": {"min": 4000, "max": 15000},
    "paseo60": {"min": 7000, "max": 25000},
    "cuidado": {"min": 7000, "max": 30000}
  }
}');
