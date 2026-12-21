"""Run from a root-owned file with python3 -I. No lead fields are read."""
import os, re, sys, ssl, json, getpass, fcntl, shutil, tempfile, subprocess, smtplib
from pathlib import Path
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

base = Path('/opt/archisite')
site = base/'www/archimath.ru/send-lead.php'
private = base/'mail-alert'
queue = base/'fallback/mail-queue'
config = private/'smtp.json'
hook = """try {
    $mailDir = '/var/archi-private-leads/mail-queue';
    $marker = @fopen($mailDir.'/'.bin2hex(random_bytes(16)), 'x');
    if ($marker) fclose($marker);
    else error_log('Mail queue unavailable');
} catch (Throwable $e) { error_log('Mail queue unavailable'); }
"""

def deliver(cfg, test=False):
    m = EmailMessage()
    m['From'], m['To'] = cfg['from'], cfg['to']
    m['Date'], m['Message-ID'] = formatdate(), make_msgid(domain=cfg['from'].split('@')[1])
    m['Subject'] = 'Архи — проверка почты' if test else 'Новая заявка на сайте Архи'
    m.set_content(('Проверка уведомлений. Заявка не создавалась.' if test else 'Поступила новая заявка.') +
                  '\nhttps://archimath.ru/admin.php\n')
    s = smtplib.SMTP_SSL('smtp.yandex.ru',465,timeout=12,context=ssl.create_default_context())
    try:
        s.login(cfg['from'], cfg['password'])
        s.send_message(m)
    finally:
        s.close()

def docker(*args, data=None):
    return subprocess.check_output(['docker','compose','exec','-T',*args[:2],'archi-landing',*args[2:]],cwd=base,input=data)

def setup(recipient):
    if not re.fullmatch('[a-z0-9.-]+',recipient): sys.exit('Invalid recipient')
    if not sys.stdin.isatty() or not (base/'fallback').is_dir(): sys.exit('Check terminal and mounts')
    subprocess.run(['systemctl','is-active','cron'],check=True)
    src = site.read_text()
    anchor = '$notified = false;'
    if src.count(anchor)!=1 or 'pleads();' not in src: sys.exit('Check handler')
    updated = src if hook in src else src.replace(anchor,hook+anchor)
    docker('--user','www-data','php','-l',data=updated.encode())
    if not queue.exists():
        queue.mkdir(mode=0o700)
        os.chown(queue,int(docker('--user','www-data','id','-u','www-data')), -1)
    if queue.is_symlink(): sys.exit('Invalid queue')
    docker('--user','www-data','php','-r',"if(!is_writable('/var/archi-private-leads/mail-queue'))exit(1);")
    addr = recipient+'@yandex.ru'
    sender = input('Yandex sender (Enter for '+addr+'): ').strip() or addr
    if not re.fullmatch(r'[a-zA-Z0-9._+-]+@yandex\.ru',sender): sys.exit('Invalid sender')
    secret = getpass.getpass('Yandex mail app password: ').replace(' ','')
    if not secret: sys.exit('Empty')
    cfg = {'from':sender,'to':addr,'password':secret}
    deliver(cfg,True)
    print('SMTP accepted test')
    if input('Test received? Type yes to activate: ').strip()!='yes': return
    with tempfile.TemporaryDirectory(dir=private) as d:
        tmp = Path(d)
        (tmp/'cfg').write_text(json.dumps(cfg))
        (tmp/'cfg').replace(config)
        shutil.copyfile(__file__,tmp/'worker')
        (tmp/'worker').replace(private/'worker.py')
        (tmp/'handler').write_text(updated)
        st = site.stat()
        os.chown(tmp/'handler',st.st_uid,st.st_gid)
        shutil.copymode(site,tmp/'handler')
        if src!=site.read_text(): sys.exit('Handler changed')
        shutil.copy2(site,private/('backup-'+os.urandom(8).hex()))
        cron = Path('/etc/cron.d/archi-lead-mail')
        with tempfile.NamedTemporaryFile(mode='w',dir=cron.parent,delete=False) as out:
            out.write('* * * * * root /usr/bin/python3 -I /opt/archisite/mail-alert/worker.py run\n')
        os.replace(out.name,cron)
        (tmp/'handler').replace(site)
    print('Mail alerts enabled')

def work():
    if queue.is_symlink(): sys.exit('Invalid queue')
    for p in sorted(queue.iterdir())[:20]:
        if re.fullmatch('[0-9a-f]{32}',p.name) and not p.is_symlink() and p.is_file():
            deliver(json.loads(config.read_text()))
            p.unlink()

if __name__=='__main__':
    os.umask(0o077)
    private.mkdir(mode=0o700,exist_ok=True)
    with (private/'lock').open('a') as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            if sys.argv[1]=='run': work()
            else: setup(sys.argv[1])
        except Exception as e:
            print('Stopped:',type(e).__name__,getattr(e,'smtp_code',''))
            sys.exit(1)
