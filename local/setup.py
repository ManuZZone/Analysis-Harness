#!/usr/bin/env python3
"""Configure an empty or existing workspace without starting any service."""
import argparse
import getpass
import logging
import os
from pathlib import Path
import re
import secrets
import tempfile
from urllib.parse import urlsplit
from typing import Dict

LOCAL = 'http://127.0.0.1:3480'
KEYS = 'LOCAL_ACCESS_KEY DB_ADMIN_PASS RAW_ADMIN_PASS APP_PASS READER_PASS MART_PASS IMPORT_PASS INTERNAL_KEY N8N_KEY'.split()


def configure(path: Path, defaults: bool) -> None:
    previous = path.read_text() if path.exists() else ''
    current = dict(re.findall(r'^([A-Z][A-Z_0-9]*)=(.*)$', previous, re.M))
    changes: Dict[str, str] = {k: secrets.token_hex(32) for k in KEYS if k not in current}
    if previous and changes:
        raise ValueError('Configurazione esistente incompleta: ripristina le chiavi originali prima del setup.')
    mode = '' if defaults else input('Accesso [invio: mantieni configurazione, nuova installazione: locale; local/cloudflare]: ').strip()
    if mode == 'local':
        changes.update(AUTH_ORIGIN=LOCAL, OIDC_ISSUER='', OIDC_CLIENT_ID='', OIDC_CLIENT_SECRET='', OIDC_EMAIL_DOMAIN='', WORKSPACE_OPERATOR_EMAIL='')
    elif mode == 'cloudflare':
        origin = input('Origine HTTPS pubblica del workspace: ').strip().rstrip('/')
        url = urlsplit(origin)
        if not re.fullmatch(r'https://[a-zA-Z0-9.-]+(:[0-9]+)?', origin) or not url.hostname:
            raise ValueError('Attesa una origine HTTPS senza percorso.')
        logging.info('Callback da registrare in Cloudflare Access (SaaS OIDC): %s/api/auth/callback/cloudflare', origin)
        issuer = input('Issuer HTTPS fornito da Cloudflare: ').strip().rstrip('/')
        client = input('Client ID: ').strip()
        secret = getpass.getpass('Client secret: ')
        domain = input('Dominio email ammesso: ').strip().lower()
        admin = input('Email verificata del proprietario: ').strip().lower()
        if not re.fullmatch(r'https://[a-zA-Z0-9.-]+/cdn-cgi/access/sso/oidc/[\w-]+', issuer) or not client or not secret:
            raise ValueError('Issuer o credenziali OIDC non validi.')
        if not re.fullmatch(r'[a-z0-9.-]+', domain) or not re.fullmatch(r'[^\s@]+@' + re.escape(domain), admin):
            raise ValueError('Il proprietario deve appartenere al dominio ammesso.')
        changes.update(AUTH_ORIGIN=origin, OIDC_ISSUER=issuer, OIDC_CLIENT_ID=client, OIDC_CLIENT_SECRET=secret, OIDC_EMAIL_DOMAIN=domain, WORKSPACE_OPERATOR_EMAIL=admin)
    elif mode:
        raise ValueError('Modalità non riconosciuta.')
    upload = '' if defaults else input('Endpoint caricamento snapshot [invio: mantieni, predefinito spento; si/no]: ').strip().lower()
    if upload == 'si' and not current.get('SOURCE_UPLOAD_KEY'):
        changes['SOURCE_UPLOAD_KEY'] = secrets.token_hex(32)
    elif upload == 'no':
        changes['SOURCE_UPLOAD_KEY'] = ''
    elif upload not in ('', 'si'):
        raise ValueError('Scelta endpoint non valida.')
    lines = [line for line in previous.splitlines() if line.partition('=')[0] not in changes]
    for k, v in changes.items():
        if any(c in v for c in "'\\\r\n\x00"):
            raise ValueError('Valore non rappresentabile nel file Compose .env.')
        lines.append(k + '=' + (v if re.fullmatch(r'[A-Za-z0-9_:/@.\-]*', v) else "'" + v + "'"))
    with tempfile.NamedTemporaryFile(mode='w', prefix='.env.', dir=path.parent, delete=False) as out:
        out.write('\n'.join(lines) + '\n')
    os.replace(out.name, path)
    logging.info('Configurazione salvata. Avvia con ./local/start.sh. Nessun dato importato.')


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO, format='%(message)s')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--defaults', action='store_true', help='Avvio locale non interattivo, senza nuove integrazioni.')
    args = parser.parse_args()
    try:
        configure(Path(__file__).resolve().parents[1] / '.env', args.defaults)
    except (ValueError, EOFError) as exc:
        parser.exit(1, f'Setup non completato: {exc}\n')
