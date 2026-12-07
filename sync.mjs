// Pulls every linked card from Plaid and writes an encrypted snapshot to
// _site/data.enc. Prints nothing but a one-line status, because the logs of a
// public repo's workflow runs are public.
import fs from 'node:fs';
import { Configuration, PlaidApi, PlaidEnvironments } from 'plaid';
import { normalize, buildPayload, encrypt } from './lib.mjs';

function need(name) {
  const v = process.env[name];
  if (!v) { console.error(`Missing secret: ${name}`); process.exit(1); }
  return v;
}

async function fetchAll(plaid, accessToken) {
  let cursor;
  let hasMore = true;
  const added = [];
  while (hasMore) {
    const res = await plaid.transactionsSync({ access_token: accessToken, cursor });
    added.push(...res.data.added);
    hasMore = res.data.has_more;
    cursor = res.data.next_cursor;
  }
  return added;
}

async function main() {
  const env = need('PLAID_ENV');
  if (!PlaidEnvironments[env]) { console.error('PLAID_ENV must be sandbox or production.'); process.exit(1); }
  const plaid = new PlaidApi(new Configuration({
    basePath: PlaidEnvironments[env],
    baseOptions: { headers: { 'PLAID-CLIENT-ID': need('PLAID_CLIENT_ID'), 'PLAID-SECRET': need('PLAID_SECRET') } },
  }));

  const parsed = JSON.parse(need('PLAID_ITEMS'));
  const items = Array.isArray(parsed) ? parsed : parsed.items;
  const config = process.env.SPEND_CONFIG ? JSON.parse(process.env.SPEND_CONFIG) : {};

  const rows = [];
  for (const item of items) {
    const label = item.institutionName || 'linked account';
    for (const tx of await fetchAll(plaid, item.accessToken)) rows.push(normalize(tx, label, config));
  }

  const blob = encrypt(buildPayload(rows), need('DATA_KEY'));
  fs.mkdirSync('_site', { recursive: true });
  fs.writeFileSync('_site/data.enc', JSON.stringify(blob));
  console.log(`ok: ${items.length} accounts synced`);
}

main().catch((err) => {
  // Only the error code: response bodies can contain account details.
  console.error('sync failed:', err.response?.data?.error_code || err.code || 'unknown error');
  process.exit(1);
});
