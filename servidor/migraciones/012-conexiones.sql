-- Registro de conexiones para investigar ataques o abusos. La tarea de cada minuto lo borra a los 30 días.
create table conexiones (
  id bigint generated always as identity primary key,
  creada_en timestamptz not null default now(),
  ip inet not null,
  metodo text not null,
  ruta text not null check (char_length(ruta) <= 200),
  estado int not null,
  usuario_id uuid references usuarios on delete set null
);
create index on conexiones (creada_en);
create index on conexiones (ip);
create index on conexiones (usuario_id);
