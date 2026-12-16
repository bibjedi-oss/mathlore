import os,sys,subprocess as sp,base64,re,tempfile
from pathlib import Path
os.umask(0o077)
key=Path('/root/archi-reg-ticket.pem')
if not key.exists():
    with key.open('xb') as f: sp.run(['openssl','genpkey','-algorithm','ED25519'],stdout=f,check=True)
def der(*args):
    return sp.check_output(['openssl','pkey','-in',str(key),'-outform','DER',*args])
pub=der('-pubout')[-32:].hex()
print(pub[:32],pub[32:],sep='\n')
if len(sys.argv)==1: sys.exit()
_,fid,hexkey=sys.argv
assert re.fullmatch('[a-z0-9]{20}',fid) and re.fullmatch('[0-9a-f]{64}',hexkey)
p=Path('app.env')
old=p.read_text()
assert 'FILTER_' not in old and 'APP_URL=https://app.archimath.ru' in old
def b(x): return base64.b64encode(x).decode()
with tempfile.NamedTemporaryFile(mode='w',dir='.',delete=False) as f:
    f.write(old.rstrip()+'\nFILTER_URL=https://functions.yandexcloud.net/'+fid+'\nFILTER_TICKET_SIGN_KEY='+b(der())+'\nFILTER_VERIFY_KEY='+b(bytes.fromhex('302a300506032b6570032100'+hexkey))+'\n')
os.replace(f.name,p)
print('Filter installed')
