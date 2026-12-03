#!/usr/bin/env bash
set -euo pipefail

# This script uses only a newly initialized loopback cluster. It never reads an
# existing DATABASE_URL and never applies migrations to the configured Supabase.
repo_dir=$(cd "$(dirname "$0")/../.." && pwd)
fixture_dir=$(mktemp -d /tmp/cmid-postgres-regression.XXXXXX)
fixture_port=${CMID_POSTGRES_TEST_PORT:-45439}
if ! [[ "$fixture_port" =~ ^[0-9]{4,5}$ ]] || ((fixture_port < 1024 || fixture_port > 65535)); then
  echo 'Invalid CMID_POSTGRES_TEST_PORT.' >&2
  exit 1
fi
fixture_started=false
cleanup() {
  if [[ "$fixture_started" == true ]]; then
    pg_ctl -D "$fixture_dir/data" -m fast -w stop >/dev/null
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

initdb -D "$fixture_dir/data" -U cmid_test -A trust --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$fixture_dir/data" -l "$fixture_dir/postgres.log" -o "-h 127.0.0.1 -p $fixture_port -k $fixture_dir" -w start >/dev/null
fixture_started=true
createdb -h 127.0.0.1 -p "$fixture_port" -U cmid_test cmid_casso_test_enterprise
fixture_url="postgresql://cmid_test@127.0.0.1:$fixture_port/cmid_casso_test_enterprise"

cd "$repo_dir/apps/backend"
DATABASE_URL="$fixture_url" DIRECT_URL="$fixture_url" "$repo_dir/node_modules/.bin/prisma" migrate deploy
CASSO_TEST_DATABASE_URL="$fixture_url" node --experimental-vm-modules "$repo_dir/node_modules/jest/bin/jest.js" --config ./test/jest-e2e.json --runInBand test/casso-postgres.e2e-spec.ts test/checkout-inventory-postgres.e2e-spec.ts "$@"
echo "Stopped temporary PostgreSQL after tests. Logs and data directory: $fixture_dir"
