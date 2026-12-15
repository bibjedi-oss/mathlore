"""Interactive reset of the lead dashboard password on the site host."""
import getpass, os, subprocess, tempfile, pathlib, shutil, resource, sys, warnings
from pathlib import Path
warnings.simplefilter('error',getpass.GetPassWarning)
resource.setrlimit(resource.RLIMIT_CORE,(0,0))
root=Path('/opt/archisite')
site=root/'www/archimath.ru'
cfg=site/'config.php'
if not sys.stdin.isatty() or not sys.stdout.isatty() or cfg.is_symlink() or not cfg.is_file():
    sys.exit('Need the site host terminal and a regular config file.')
def php(code,data=b''):
    p=subprocess.run(['docker','compose','exec','-T','archi-landing','php','-d','display_errors=0','-d','log_errors=0','-r',code],cwd=root,input=data,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    if p.returncode: sys.exit('Config check failed, code '+str(p.returncode))
    return p.stdout
base="""$c=require '/var/www/html/config.php';
if(!is_array($c)||!isset($c['admin']['password_hash']))exit(10);
"""
orig=cfg.read_bytes()
import hashlib
if php(base+"echo hash_file('sha256','/var/www/html/config.php');")!=hashlib.sha256(orig).hexdigest().encode():
    sys.exit("Config not mounted as expected")
if 'password_verify' not in (site/'admin.php').read_text():
    sys.exit("Check authentication settings")
print('Site admin only. Use 14-72 English letters, numbers or symbols. Input hidden.')
while True:
    a=getpass.getpass('New admin password: ')
    if not 14<=len(a)<=72 or not a.isascii() or not a.isprintable() or a.strip()!=a:
        print('Use 14-72 printable ASCII characters without leading or trailing spaces.')
        continue
    if a==getpass.getpass('Repeat new password: '):break
    print('Passwords differ. Try again.')
pair=php(base+"""$p=stream_get_contents(STDIN);
$h=password_hash($p,PASSWORD_BCRYPT);
if(!password_verify($p,$h))exit(11);
echo json_encode([$c['admin']['password_hash'],$h]);""",a.encode())
import json
old,h=json.loads(pair)
if not old.startswith('$') or len(old)<50 or orig.count(old.encode())!=1:sys.exit('Unexpected config format')
new=orig.replace(old.encode(),h.encode())
d=Path(tempfile.mkdtemp(dir=root,prefix='admin-backup-'))
shutil.copy2(cfg,d/'config.php')
temp=d/'updated.php'
temp.write_bytes(new)
st=cfg.stat()
os.chown(temp,st.st_uid,st.st_gid)
shutil.copymode(cfg,temp)
if cfg.read_bytes()!=orig:sys.exit('Concurrent change. Stopped.')
os.replace(temp,cfg)
try:
    if php(base+"if(!password_verify(stream_get_contents(STDIN),$c['admin']['password_hash']))exit(12);echo 'OK';",a.encode())!=b'OK':
        sys.exit('Verification failed')
except BaseException:
    if cfg.read_bytes()==new:os.replace(d/'config.php',cfg)
    raise
print('PASSWORD_UPDATED_AND_VERIFIED')
