const { copyFileSync } = require('node:fs');
const { resolve } = require('node:path');

const backendRoot = resolve(__dirname, '..');
const caName = 'supabase-prod-ca-2021.crt';
copyFileSync(resolve(backendRoot, caName), resolve(backendRoot, 'dist', caName));
