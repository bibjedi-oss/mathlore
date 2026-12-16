"""Read-only VPS checks. Never print passwords, session tokens or event contents."""
import getpass
import http.client
import json
from pathlib import Path
import socket
import subprocess
import sys
import warnings

def api(path, body=None, token=None):
    conn = http.client.HTTPConnection('127.0.0.1', 3000, timeout=12)
    try:
        headers = {'Content-Type': 'application/json'}
        if token:
            headers['Authorization'] = 'Bearer ' + token
        conn.request('POST' if body else 'GET', '/api/' + path,
                     json.dumps(body) if body else None, headers)
        res = conn.getresponse()
        data = res.read()
        return res.status, json.loads(data) if res.status == 200 else {}
    finally:
        conn.close()

def main():
    if socket.gethostname().split('.')[0] != 'cv8479445' or not sys.stdin.isatty():
        sys.exit('Use the VPS terminal.')
    warnings.simplefilter('error', getpass.GetPassWarning)
    root = Path(__file__).resolve().parent
    def compose(*args, data=None):
        return subprocess.run(['docker','compose','exec','-T',*args], cwd=root,
                              input=data, capture_output=True, check=True,
                              timeout=30, text=True).stdout.strip()
    digest = compose('db','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','mathlore',
                     data=(root/'compare.sql').read_text())
    print('Database vs 608-row checkpoint:', 'MATCH' if digest=='608|0456202f9d2400671d38b5a36d62ffc4' else 'RECHECK')
    email = compose('app','printenv','ADMIN_EMAIL')
    if not email or api('admin/model')[0] != 401:
        sys.exit('STOP: admin access check failed')
    print('Anonymous access denied: OK')
    password = getpass.getpass('Admin password: ')
    status, result = api('auth/admin-login',{'email':email,'password':password})
    del password
    token = result.get('token')
    if status != 200 or not token or api('admin/model',token=token)[0] != 200:
        sys.exit('Admin check failed. Login HTTP ' + str(status))
    print('Admin login: OK')
    status, events = api('admin/privacy-events',token=token)
    if status != 200:
        sys.exit('Events HTTP ' + str(status))
    print('Events: OK')
    print('Telegram:', 'CONFIGURED' if events.get('telegramConfigured') else 'NOT CONFIGURED')

if __name__ == '__main__':
    try:
        main()
    except (Exception, KeyboardInterrupt) as exc:
        sys.exit('Check stopped: ' + type(exc).__name__)
