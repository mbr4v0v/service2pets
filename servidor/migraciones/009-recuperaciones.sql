-- Enlaces de un solo uso para poner una contraseña nueva. Uno vigente por persona; solo se guarda la huella del enlace.
create table recuperaciones (
  usuario_id uuid primary key references usuarios on delete cascade,
  token_hash bytea not null unique,
  expira_en timestamptz not null
);
