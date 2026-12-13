"""REG VPS: rehearse HTTPS routing before cutover, retaining the maintenance page."""
import os, subprocess, sys, json, ssl, http.client, socket, time
from pathlib import Path

HOST = 'app.archimath.ru'
ROOT = Path('/opt/mathlore/migration')
EXPECTED = '608|0456202f9d2400671d38b5a36d62ffc4'
PREVIEW = ['docker','compose','-p','archipreview','-f','preview.yaml']
ROUTE = PREVIEW + ['-f','route.yaml']
APP = ['docker','compose','-p','migration','-f','compose.yml','exec','-T']

def run(args, source=None, timeout=100):
    proc = subprocess.run(args,input=source,capture_output=True,text=True,timeout=timeout)
    if proc.returncode:
        raise RuntimeError('command failed: '+args[0]+' '+str(proc.returncode))
    return proc.stdout.strip()

def sql(query):
    return run(APP+['db','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','mathlore'],query)

def digest():
    value=sql((ROOT/'compare.sql').read_text())
    if value != EXPECTED:
        raise RuntimeError('database changed; stop and reconcile')
    print('Database MATCH',value,flush=True)

class LocalTLS(http.client.HTTPSConnection):
    def connect(self):
        raw=socket.create_connection(('127.0.0.1',443),timeout=6)
        self.sock=ssl.create_default_context().wrap_socket(raw,server_hostname=HOST)

def get(path):
    conn=LocalTLS(HOST,timeout=6)
    try:
        conn.request('GET',path)
        resp=conn.getresponse()
        return resp.status,resp.read()
    finally:
        conn.close()

def check():
    status,body=get('/health')
    if status!=200 or json.loads(body).get('ok') is not True:
        raise RuntimeError('health')
    if get('/')[0]!=503 or get('/api/admin/users')[0]!=503:
        raise RuntimeError('preview guard')

def main():
    if socket.gethostname().split('.')[0]!='cv8479445' or Path.cwd().resolve()!=ROOT:
        sys.exit('Wrong host or directory')
    if get('/')[0]!=503:
        sys.exit('Maintenance page not active')
    digest()
    if sql("select tgenabled from pg_trigger where tgrelid='public.topic_sessions'::regclass and tgname='mathlore_pause_topic_session_writes'")!='D':
        sys.exit('Lesson writes not enabled')
    run(APP+['app','node','--input-type=module'],(ROOT/'check.mjs').read_text())
    print('Local assets, isolated account, sign-in and database OK',flush=True)
    digest()
    run(ROUTE+['run','--rm','--no-deps','preview','caddy','validate','--config','/etc/caddy/Caddyfile','--adapter','caddyfile'])
    print('Caddy configuration OK',flush=True)
    try:
        run(ROUTE+['up','-d','--no-build','preview'])
        for i in range(12):
            try:
                check()
                break
            except Exception:
                if i==11: raise
                time.sleep(2)
    except BaseException:
        print('Restoring previous preview configuration',flush=True)
        run(PREVIEW+['up','-d','--no-build','preview'])
        raise
    print('HTTPS health OK. Maintenance page active. READY FOR FINAL SYNC.')

if __name__=='__main__':
    try: main()
    except Exception as e:
        sys.exit('STOP: '+(str(e) if isinstance(e,RuntimeError) else type(e).__name__))
