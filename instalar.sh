#!/usr/bin/env bash
# Instala Service2Pets y la deja funcionando. Crea .env con contraseñas propias de esta instalación.
#
#   ./instalar.sh                          En tu equipo o red local
#   ./instalar.sh --nube app.tudominio.cl  En un servidor con dominio propio
#
# Opciones: --correo tu@correo.cl (administrador) y --ip 192.168.1.20 (si no la detecta bien).
# Se puede repetir: si .env ya existe, no lo cambia.
set -euo pipefail
cd "$(dirname "$0")"

falla() { echo "No se pudo instalar: $*" >&2; exit 1; }
ayuda() { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; }

dominio=; correo=admin@service2pets.local; ip=
while [ $# -gt 0 ]; do
  case "$1" in
    --nube) dominio="${2:-}"; [ -n "$dominio" ] || falla "falta el dominio después de --nube"; shift ;;
    --correo) correo="${2:-}"; [ -n "$correo" ] || falla "falta el correo después de --correo"; shift ;;
    --ip) ip="${2:-}"; [ -n "$ip" ] || falla "falta la dirección después de --ip"; shift ;;
    -h|--help|--ayuda) ayuda; exit 0 ;;
    *) ayuda; falla "no conozco la opción $1" ;;
  esac
  shift
done
[[ -z "$dominio" || "$dominio" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] || falla "escribe el dominio sin https:// ni barras, por ejemplo app.tudominio.cl"
[[ "$correo" =~ ^[^[:space:]@\&\|\\\"\'\$]+@[^[:space:]@\&\|\\\"\'\$]+$ ]] || falla "el correo no es válido"

command -v docker >/dev/null || falla "falta Docker. Los pasos están en docs/manuales/"
docker info >/dev/null 2>&1 || falla "Docker no responde. Revisa que esté encendido y que tu usuario tenga permiso (grupo docker)"
version="$(docker compose version --short 2>/dev/null | sed 's/^v//')" || true
[ -n "$version" ] || falla "falta Docker Compose"
[ "$(printf '%s\n2.24.4\n' "$version" | sort -V | head -1)" = 2.24.4 ] || falla "Docker Compose $version es antiguo; se necesita 2.24.4 o posterior"

clave() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
poner() { # variable, valor
  if grep -q "^$1=" "$nuevo"; then sed -i "s|^$1=.*|$1=$2|" "$nuevo"; else printf '%s=%s\n' "$1" "$2" >> "$nuevo"; fi
}

if [ -e .env ]; then
  if [ -n "$dominio" ] && ! { grep -q '^COMPOSE_FILE=.*compose\.nube\.yaml' .env && grep -qx "HTTPS_HOST=\"\{0,1\}$dominio\"\{0,1\}" .env; }; then
    falla "ya existe .env y no es de una instalación en la nube para $dominio. En .env deja HTTPS_HOST=$dominio y agrega COMPOSE_FILE=compose.yaml:compose.nube.yaml, y repite"
  fi
  echo "Ya existe .env: uso esa configuración, sin cambiarla."
else
  if [ -n "$dominio" ]; then host="$dominio"; else
    host="${ip:-$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1)}"
    host="${host:-localhost}"
  fi
  umask 077
  nuevo="$(mktemp .env.XXXXXX)"; trap 'rm -f "$nuevo"' EXIT
  cat .env.example > "$nuevo"
  poner BD_CONTRASENA "$(clave)"
  poner ADMIN_CORREO "$correo"
  poner ADMIN_CONTRASENA "$(clave)"
  poner HTTPS_HOST "$host"
  poner CORREO_BUZON_USUARIO buzon
  poner CORREO_BUZON_CONTRASENA "$(clave)"
  [ -z "$dominio" ] || poner COMPOSE_FILE compose.yaml:compose.nube.yaml
  mv "$nuevo" .env
  echo "Configuración creada en .env, con contraseñas nuevas."
fi

! grep -q '^[^#]*="\{0,1\}\*\*\*' .env || falla "en .env todavía hay valores ***. Cámbialos por contraseñas propias: openssl rand -hex 24"

valor() { sed -n "s/^$1=//p" .env | tail -1 | sed 's/^"\(.*\)"$/\1/'; }

echo "Construyo y enciendo la app. La primera vez tarda unos minutos."
docker compose up -d --build --wait
docker compose run --rm --no-deps --env-from-file .env app node servidor/src/crear-admin.ts

host="$(valor HTTPS_HOST)"; host="${host:-localhost}"
echo
echo "Listo. Service2Pets está funcionando."
if [[ "$(valor COMPOSE_FILE)" == *compose.nube.yaml* ]]; then
  echo "  App:            https://$host  (el certificado puede tardar un minuto)"
else
  echo "  En este equipo: http://localhost:8080"
  echo "  En celulares:   https://$host:8443  (antes, instala el certificado: docs/manuales/instalacion-local.md)"
  echo "  Correos:        https://$host:8025"
fi
echo "  Administrador:  $(valor ADMIN_CORREO)"
echo "Las contraseñas están en el archivo .env. No lo compartas ni lo subas a GitHub."
echo "  Para ver la del administrador: grep '^ADMIN_CONTRASENA=' .env"
