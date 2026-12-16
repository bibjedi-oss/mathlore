"""Connect an existing Telegram bot to its previously linked private chat."""
import getpass, http.client, json, os, re, socket, subprocess, sys, tempfile, warnings
from pathlib import Path

stage = 'startup'
def preflight():
    global stage
    stage = 'Telegram DNS'
    socket.getaddrinfo('api.telegram.org',443,type=socket.SOCK_STREAM)
    stage = 'Telegram HTTPS'
    conn = http.client.HTTPSConnection('api.telegram.org',timeout=10)
    try:
        conn.request('GET','/')
        print('Telegram HTTPS:',conn.getresponse().status)
    finally:
        conn.close()

def main():
    global stage
    if socket.gethostname().split('.')[0] != 'cv8479445' or not sys.stdin.isatty():
        sys.exit('Use VPS console')
    warnings.simplefilter('error', getpass.GetPassWarning)
    root = Path('/opt/mathlore/migration')
    os.chdir(root)
    path = root/'app.env'
    if path.is_symlink() or not path.is_file() or path.stat().st_uid != 0:
        sys.exit('Unexpected configuration')
    stage = 'read configuration'
    original = path.read_text()
    if '--check' in sys.argv:
        print('Bot settings present:', bool(re.search(r'(?m)^TELEGRAM_BOT_TOKEN=.+',original)))
        preflight()
        return
    if re.search(r'(?m)^\s*(?:export\s+)?TELEGRAM_\w+\s*=', original):
        sys.exit('Existing settings found. No changes.')
    def cmd(*args):
        return subprocess.run(['docker','compose',*args],check=True,capture_output=True,text=True,timeout=100).stdout.strip()
    def sql(query):
        return cmd('exec','-T','db','psql','-XAtq','-U','postgres','-d','mathlore','-c',query)
    stage = 'check pending events'
    if sql("select count(*) from public.privacy_events where notification_state in ('pending','sending')") != '0':
        sys.exit('Pending notifications found. No changes.')
    preflight()
    stage = 'terminal input'
    token = getpass.getpass('Telegram bot token: ').strip()
    if not re.fullmatch(r'[0-9]+:[A-Za-z0-9_-]+',token):
        sys.exit('Invalid token format')
    bot = token.split(':')[0]
    stage = 'recipient lookup'
    saved = sql("select value from public.app_settings where key='privacy_telegram_recipient_"+bot+"'")
    if not saved:
        sys.exit('No saved recipient for this bot. No changes.')
    chat = str(json.loads(saved)['chatId'])
    if not re.fullmatch('[1-9][0-9]*',chat):
        sys.exit('No private chat')
    def telegram(method,body):
        global stage
        stage = 'Telegram '+method
        conn=http.client.HTTPSConnection('api.telegram.org',timeout=10)
        try:
            conn.request('POST','/bot'+token+'/'+method,json.dumps(body),{'Content-Type':'application/json'})
            response=conn.getresponse()
            if response.status!=200: sys.exit('Telegram rejected '+method)
            return json.loads(response.read())['result']
        finally:
            conn.close()
    if str(telegram('getMe',{})['id'])!=bot:
        sys.exit('Bot mismatch')
    info=telegram('getChat',{'chat_id':chat})
    if info.get('type')!='private' or str(info.get('id'))!=chat:
        sys.exit('Recipient mismatch')
    def write(value):
        with tempfile.NamedTemporaryFile(mode='w',dir=root,delete=False) as out:
            out.write(value)
        os.replace(out.name,path)
    if path.read_text()!=original: sys.exit('Settings changed. Retry.')
    stage = 'save configuration'
    write(original+'\nTELEGRAM_BOT_TOKEN='+token+'\nTELEGRAM_CHAT_ID='+chat+'\n')
    def restart():
        cmd('up','-d','--no-deps','--no-build','app')
    stage = 'restart app'
    try:
        restart()
        cmd('exec','-T','app','node','-e',"if(!process.env.TELEGRAM_BOT_TOKEN||!process.env.TELEGRAM_CHAT_ID)process.exit(1)")
    except BaseException:
        write(original)
        restart()
        raise
    print('Telegram configured. Private chat verified. No test message sent.')

if __name__=='__main__':
    try: main()
    except (Exception, KeyboardInterrupt) as exc: sys.exit('Stopped: '+stage+' / '+type(exc).__name__+' / errno='+str(getattr(exc,'errno',None)))
