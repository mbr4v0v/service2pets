-- T6: cola de avisos por correo. Cada aviso se anota en la misma transacción que el cambio que lo causa.
create table correos (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references usuarios on delete cascade,
  tipo text not null check (tipo in ('solicitud_nueva', 'respuesta', 'cancelacion', 'recordatorio')),
  solicitud_id uuid not null references solicitudes on delete cascade,
  asunto text not null,
  texto text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'fallido')),
  intentos int not null default 0,
  creado_en timestamptz not null default now(),
  intentado_en timestamptz,
  -- Cuándo quedó enviado o fallido: 7 días después se borra.
  cerrado_en timestamptz
);
create index on correos (id) where estado = 'pendiente';
create index on correos (usuario_id);
create index on correos (solicitud_id);

-- El recordatorio se anota una sola vez por servicio, aunque la fila de la cola ya se haya borrado.
alter table solicitudes add column recordatorio_en timestamptz;
