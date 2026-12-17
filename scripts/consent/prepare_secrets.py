"""Prepare owner-only input for wrangler secret bulk. Run once; retain BOOKING_KEY across releases."""
from argparse import ArgumentParser
import base64
import hashlib
import json
import os
from pathlib import Path
import secrets

parser = ArgumentParser(description=__doc__)
parser.add_argument('--private-dir', type=Path, required=True)
parser.add_argument('--policy', type=Path, required=True, help='POLICY_JSON: named event types, or the legacy 30/60 shape')
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
private = args.private_dir.resolve()
checkout = Path(__file__).resolve().parents[2]  # the repository root
out = args.output.resolve()
if out.is_relative_to(checkout) or out.parent.stat().st_mode & 0o077:
    parser.error('Choose an owner-only directory outside the checkout.')
def read(path):
    return json.loads(path.read_text())
owner = read(private/'owner.json')
google = read(private/'google-client.json')['installed']
ms = read(private/'microsoft-client.json')
clients = {'google': {k: google[k] for k in ('client_id', 'client_secret')},
           'microsoft': {'client_id':ms['BOOKING_MS_CLIENT_ID'], 'tenant_id':ms['BOOKING_MS_TENANT_ID']}}
accounts = [('google', c['account']) for c in owner['google']] + [('outlook', c['mailbox']) for c in owner.get('outlook', [])]
grants = {}
for provider, account in accounts:
    file_id = hashlib.sha256((provider+'\0'+account).encode()).hexdigest()
    g = read(private/'grants'/f'{file_id}.json')
    grants[provider+':'+account] = {k:g[k] for k in ('subject','client','authority','scopes','refresh')}
policy = read(args.policy)
if 'event_types' not in policy and not all(k.isdigit() for k in policy):
    parser.error('POLICY_JSON needs event_types, or policies keyed by length in minutes.')
data = {k:json.dumps(v,separators=(',',':')) for k,v in
        {'OWNER_CONFIG_JSON':owner,'OAUTH_CLIENTS_JSON':clients, 'OAUTH_GRANTS_JSON':grants,'POLICY_JSON':policy}.items()}
data['BOOKING_KEY'] = base64.b64encode(secrets.token_bytes(32)).decode()
with os.fdopen(os.open(out, os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as stream:
    json.dump(data,stream)
print('Prepared five secrets in the owner-only output file.')
