"""One-time staging setup. Run inside migration/ as the operator."""
import os,subprocess as sp,secrets,re,base64,hashlib,hmac
from pathlib import Path
os.umask(0o077)
def run(*args,sql=None):
    return sp.run(['docker','compose',*args],input=sql,text=True,check=True)
env=dict(line.split('=',1) for line in Path('.env').read_text().splitlines() if '=' in line)
password=re.fullmatch(r'postgres://archi_authenticator:([a-f0-9]{64})@db:5432/mathlore',env['PGRST_DB_URI']).group(1)
assert all(re.fullmatch('[a-f0-9]{64}',env[k]) for k in ('POSTGRES_PASSWORD','DB_API_JWT_SECRET'))
def b64(x):return base64.b64encode(x).decode()
salt=os.urandom(16)
key=hashlib.pbkdf2_hmac('sha256',password.encode(),salt,4096)
stored=hashlib.sha256(hmac.digest(key,b'Client Key','sha256')).digest()
verifier=f"SCRAM-SHA-256$4096:{b64(salt)}${b64(stored)}:{b64(hmac.digest(key,b'Server Key','sha256'))}"
sql=Path('db-roles.sql').read_text().split('COMMIT;')[0]
sql+="ALTER ROLE archi_authenticator PASSWORD '"+verifier+"';\nCOMMIT;\n"
app=Path('app.env')
if app.stat().st_size==0:
    app.write_text('JWT_SECRET='+secrets.token_hex(48)+'\nAPP_URL=https://app.archimath.ru\nSEED_TASKS=false\n')
run('exec','-T','db','psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','mathlore',sql=sql)
run('up','-d','db-api')
