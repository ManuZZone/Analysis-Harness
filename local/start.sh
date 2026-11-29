#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ ! -e .env ]; then
 if [ -t 0 ]; then python3 local/setup.py; else python3 local/setup.py --defaults; fi
fi
if ! docker compose config >/dev/null; then
 printf 'Invalid .env or Compose configuration. Run: python3 local/setup.py\n' >&2
 exit 2
fi
docker compose build web
if grep -Eq '^SOURCE_UPLOAD_KEY=.+$' .env; then
 docker compose --profile upload up -d --no-build web upload
else
 docker compose --profile upload stop upload
 docker compose up -d --no-build web
fi
origin=$(awk -F= '$1=="AUTH_ORIGIN"{print $2}' .env)
printf 'Open %s\n' "${origin:-http://127.0.0.1:3480}"
