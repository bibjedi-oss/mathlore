"""Install the optional, authenticated lead watcher from the site's web root."""
from pathlib import Path
import tempfile, subprocess, shutil, os

src = Path('admin.php')
s = src.read_text()
assert s.count('</header>') == 1
assert s.count('$pdo = db();') == 1 and s.index('$pdo = db();') > s.index('</body>')
assert 'leads_admin' in s and 'FROM leads ORDER BY id DESC LIMIT 200' in s
api = """
if (isset($_GET['lead_watch'])) {
    header('Cache-Control: private, no-store');
    if (empty($_SESSION['leads_admin'])) { http_response_code(403); exit; }
    session_write_close();
    header('Content-Type: application/json');
    echo json_encode(['latest'=>(int)$pdo->query('SELECT MAX(id) FROM leads')->fetchColumn()]);
    exit;
}
"""
ui = """
<div style="margin-bottom:16px" aria-live="polite">
<span class="muted" id="leadStatus">Проверка заявок каждые 30 секунд</span>
<a class="btn" id="leadNew" style="display:none" href="admin.php">Новая заявка · Обновить список</a>
<span class="muted" id="leadPermission"></span>
<button type="button" class="btn" id="leadEnable" style="display:none">Включить уведомления</button>
</div>
<script>
(()=>{
let last=<?= (int)($rows[0]['id'] ?? 0) ?>, busy=false;
const status=document.getElementById('leadStatus'), link=document.getElementById('leadNew'), button=document.getElementById('leadEnable');
const info=document.getElementById('leadPermission');
function refresh(){
 const p='Notification' in window ? Notification.permission : 'unsupported';
 button.style.display=['default','granted'].includes(p)?'inline-block':'none';
 button.textContent=p==='granted'?'Проверить уведомления':'Включить уведомления';
 info.textContent=({default:'Браузер ещё не получил разрешение.',granted:'Уведомления разрешены. Оставьте вкладку открытой.',denied:'Уведомления заблокированы в настройках сайта.',unsupported:'Доступны только оповещения на странице.'})[p];
}
refresh();
window.addEventListener('focus',refresh);
button.onclick=async()=>{
 try{
 if(Notification.permission==='default')await Notification.requestPermission();
 refresh();
 if(Notification.permission==='granted'){
 const test=new Notification('Архи · Проверка уведомлений',{tag:'archi-test'});
 test.onerror=()=>{info.textContent='Не удалось показать уведомление.'};
 test.onshow=()=>{info.textContent='Браузер показал тестовое уведомление.'};
 }
 }catch{info.textContent='Не удалось показать уведомление. Проверьте настройки браузера.'}
};
async function poll(){
 if(busy)return;
 busy=true;
 try{
 const r=await fetch('admin.php?lead_watch=1',{cache:'no-store',mode:'same-origin',signal:AbortSignal.timeout(10000)});
 if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))throw Error();
 const {latest}=await r.json();
 if(!Number.isSafeInteger(latest))throw Error();
 status.textContent='Проверено в '+new Date().toLocaleTimeString('ru-RU');
 if(latest>last){
 last=latest;link.style.display='inline-block';document.title='● Новая заявка — Архи';
 if('Notification' in window && Notification.permission==='granted'){
 try{new Notification('Новая заявка на сайте Архи',{tag:'archi-lead'})}catch{}
 }
 }
 }catch{status.textContent='Нет связи. Обновите страницу и проверьте вход.'}finally{busy=false}
}
setInterval(poll,30000);window.addEventListener('focus',poll);poll();
})();
</script>"""
if 'lead_watch' in s:
    assert s.count(api)==1 and s.count('id="leadStatus"')==1
    pos=s.index('</header>')+len('</header>')
    end=s.index('</script>',pos)+len('</script>')
    assert s.index('id="leadStatus"') in range(pos,end)
    new=s[:pos]+ui+s[end:]
else:
    new=s.replace('$pdo = db();','$pdo = db();'+api).replace('</header>','</header>'+ui)
root=Path.cwd().parents[1]
def php(body, *args):
    return subprocess.run(['docker','compose','exec','-T','archi-landing','php',*args],
        cwd=root,input=body.encode(),stdout=subprocess.PIPE,check=True).stdout
php(new,'-l')
print('PHP syntax OK')
mock="""<?php
session_start();
$_GET['lead_watch']=1;
$pdo=new class {
function query($q){return $this;}
function fetchColumn(){return 12;}
};
"""
assert php(mock+api)==b''
assert php(mock+"$_SESSION['leads_admin']=true;"+api)==b'{"latest":12}'
print('Access guard and synthetic lead OK')
js=ui.split('<script>')[1].split('</script>')[0].replace("<?= (int)($rows[0]['id'] ?? 0) ?>","11")
test="""const nodes={};global.document={getElementById:id=>nodes[id]={style:{}}};
global.Notification=class {static permission='granted';constructor(title){global.testTitle=title}};
global.window={Notification,addEventListener(){}};
global.setInterval=()=>{};
global.fetch=async()=>({ok:true,headers:{get:()=>'application/json'},json:async()=>({latest:12})});
"""
subprocess.run(['docker','exec','-i','migration-app-1','node'],input=(test+js+
"\nsetImmediate(()=>{if(nodes.leadNew.style.display!=='inline-block'||!global.testTitle.includes('Новая заявка'))process.exit(1);nodes.leadEnable.onclick();if(!global.testTitle.includes('Проверка'))process.exit(1)})").encode(),check=True)
print('Browser logic OK')
backup=Path(tempfile.mkdtemp(prefix='archi-alert-',dir=root))
shutil.copy2(src,backup/'original.php')
tmp=backup/'new.php'
tmp.write_text(new)
shutil.copymode(src,tmp)
assert src.read_text()==s
os.replace(tmp,src)
print('Installed. Backup:',backup)
