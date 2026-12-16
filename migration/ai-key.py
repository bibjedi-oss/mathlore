"""Receive the AI key via a non-echoing tty, never via argv."""
import getpass, hashlib, os, re, tempfile, sys
from pathlib import Path
assert sys.stdin.isatty()
p=Path('app.env')
assert p.is_file() and not p.is_symlink() and p.stat().st_mode & 0o077 == 0
old=p.read_text()
assert 'YANDEX_API_KEY=' not in old and 'YANDEX_FOLDER_ID=' not in old
raw=getpass.getpass('Key (hidden): ')
if not re.fullmatch('[a-f0-9]{64,256}',raw): sys.exit('Invalid input')
data=bytes.fromhex(raw)
if hashlib.sha256(data[:-8]).digest()[:8]!=data[-8:]: sys.exit('Check failed')
key=data[:-8].decode('ascii')
if not re.fullmatch('[A-Za-z0-9_-]{30,100}',key): sys.exit('Invalid format')
with tempfile.NamedTemporaryFile(mode='w',dir='.',delete=False) as f:
    f.write(old.rstrip()+'\nYANDEX_FOLDER_ID=b1gjv6lmpe50b4vo1j4d\nYANDEX_API_KEY='+key+'\n')
    f.flush()
    os.fsync(f.fileno())
os.replace(f.name,p)
print('Saved')
