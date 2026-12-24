"""Interactive admin password rotation on the REG VPS. Does not restart containers."""
from pathlib import Path
import warnings, getpass, hashlib, os, re, secrets, socket, sys, tempfile

def main():
    path = Path('/opt/mathlore/migration/app.env')
    if socket.gethostname().split('.')[0] != 'cv8479445' or not sys.stdin.isatty() or not sys.stderr.isatty():
        sys.exit('Use the VPS terminal.')
    if path.is_symlink() or not path.is_file() or path.stat().st_uid != 0:
        sys.exit('Unexpected environment file.')
    original = path.read_text()
    pattern = r'(?m)^ADMIN_SCRYPT=[a-f0-9]{32}:[a-f0-9]{128}$'
    if len(re.findall(pattern,original)) != 1 or len(re.findall(r'(?m)^ADMIN_EMAIL=.+$',original)) != 1:
        sys.exit('Unexpected admin settings. No changes.')
    warnings.simplefilter("error", getpass.GetPassWarning)
    password = getpass.getpass('New admin password (14-128 characters): ')
    if not 14 <= len(password) <= 128 or password != getpass.getpass('Repeat password: '):
        sys.exit('Invalid length or passwords differ.')
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=65536, r=8, p=1, maxmem=128*1024*1024, dklen=64)
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as out:
        out.write(re.sub(pattern, 'ADMIN_SCRYPT=' + salt.hex() + ':' + digest.hex(), original))
        out.flush()
        os.fsync(out.fileno())
    try:
        if path.read_text() != original:
            sys.exit('Configuration changed. Retry.')
        os.replace(out.name,path)
    finally:
        Path(out.name).unlink(missing_ok=True)
    print('Password updated. Recreate app to activate.')

if __name__ == '__main__':
    main()
