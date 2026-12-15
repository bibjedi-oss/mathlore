from pathlib import Path
import os,subprocess as sp,tempfile,shutil
root=Path('/opt/archisite')
assert Path.cwd()==root/'www/archimath.ru'
a=Path('admin.php'); b=Path('send-lead.php')
s=a.read_text(); t=b.read_text()
assert s.count('$pdo = db();')==1 and s.count('</header>')==1 and 'leadEnable' in s
assert t.count('$notified = false;')==1, 'Check notify anchor'
private=root/'fallback'
assert private.is_dir()
lib=r"""<?php
const PHONE_DIR='/var/archi-private-leads/push/';
function p64($x){return rtrim(strtr(base64_encode($x),'+/','-_'),'=');}
function pkeyinfo(){
 $k=openssl_pkey_get_private(file_get_contents(PHONE_DIR.'key.pem'));
 $ec=openssl_pkey_get_details($k)['ec'];
 return [$k,p64(chr(4).str_pad($ec['x'],32,chr(0),STR_PAD_LEFT).str_pad($ec['y'],32,chr(0),STR_PAD_LEFT))];
}
function pvalid($url){
 return is_string($url)&&strlen($url)<2048&&preg_match('~\Ahttps://(?:fcm\.googleapis\.com/(?:fcm/send|wp)|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com/wpush/v2)/[a-zA-Z0-9_:=/-]+\z~D',$url);
}
function psignal($url){
 if(!pvalid($url))return 0;
 [$key,$pub]=pkeyinfo();
 $jwt=p64('{"typ":"JWT","alg":"ES256"}').'.'.p64(json_encode(['aud'=>'https://'.parse_url($url,PHP_URL_HOST),'exp'=>time()+3600,'sub'=>'https://archimath.ru/']));
 if(!openssl_sign($jwt,$sig,$key,OPENSSL_ALGO_SHA256))return 0;
 $i=2;$raw='';
 for($j=0;$j<2;$j++){
  if(ord($sig[$i++])!==2)return 0;
  $len=ord($sig[$i++]);$raw.=substr(str_repeat(chr(0),32).substr($sig,$i,$len),-32);$i+=$len;
 }
 $c=curl_init($url);
 curl_setopt_array($c,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>'',CURLOPT_TIMEOUT=>4,CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_HTTPHEADER=>['TTL: 86400','Content-Length: 0','Content-Type:','Authorization: vapid t='.$jwt.'.'.p64($raw).', k='.$pub]]);
 curl_exec($c);return curl_getinfo($c,CURLINFO_HTTP_CODE);
}
function pcurrent(){return @file_get_contents(PHONE_DIR.'device')?:'';}
function pstore($value){
 $tmp=tempnam(PHONE_DIR,'push');
 if(file_put_contents($tmp,$value)!==strlen($value)||!rename($tmp,PHONE_DIR.'device'))throw new Exception();
}
function pleads(){
 $url=pcurrent();if(!$url)return;
 $code=psignal($url);
 if($code<200||$code>=300)error_log('Web Push status '.(int)$code);
}
"""
api=r"""
if(!empty($_SESSION['leads_admin'])){
 require_once '/var/archi-private-leads/phone.php';
 $_SESSION['push_csrf']??=bin2hex(random_bytes(24));
 if(isset($_GET['phone'])){
  header('Cache-Control: no-store');
  header('Content-Type: application/json');
  if($_SERVER['REQUEST_METHOD']!=='POST'||($_SERVER['HTTP_ORIGIN']??'')!=='https://archimath.ru'||!hash_equals($_SESSION['push_csrf'],$_SERVER['HTTP_X_PUSH']??'')){http_response_code(403);exit;}
  session_write_close();
  $url=$_POST['endpoint']??'';
  if(!pvalid($url)){http_response_code(400);exit;}
  if($_GET['phone']==='off'){
   if(pcurrent()===$url)pstore('');
   exit('true');
  }
  if($_GET['phone']==='check')exit(json_encode(pcurrent()===$url));
  $code=psignal($url);
  if($code>=200&&$code<300){pstore($url);exit('true');}
  exit(json_encode(['code'=>$code]));
 }
}
"""
ui=r"""
<div style="margin:12px 0;max-width:95vw">
<button class="btn" type="button" id="phoneOn">Подключить телефон</button>
<button class="btn" type="button" id="phoneOff" hidden>Отключить на этом устройстве</button>
<div role="status" id="phoneMsg" style="margin:8px 0;white-space:normal">Один телефон. При подключении придёт тест «Новая заявка на сайте Архи».</div>
</div>
<script>
(()=>{
const on=document.getElementById('phoneOn'),off=document.getElementById('phoneOff'),msg=document.getElementById('phoneMsg');
const say=t=>msg.textContent=t;
const show=b=>{window.phoneActive=b;off.style.display=b?'inline-block':'none';off.hidden=!b;on.textContent=b?'Проверить push':'Подключить телефон'};
show(false);
if(!('PushManager' in window)||!('Notification' in window)||!navigator.serviceWorker){
 on.style.display='none';say('На iPhone добавьте страницу на экран «Домой» через Safari и откройте с иконки. На Android используйте Chrome.');return;
}
async function call(action,sub){
 const res=await fetch('/admin.php?phone='+action,{method:'POST',headers:{'X-Push':<?=json_encode($_SESSION['push_csrf'])?>},body:new URLSearchParams({endpoint:sub.endpoint})});
 if(!res.ok)throw Error();
 return res.json();
}
let manager;
async function init(){
 await navigator.serviceWorker.register('/lead-push-sw.js',{scope:'/admin.php'});
 manager=(await navigator.serviceWorker.ready).pushManager;
 const sub=await manager.getSubscription();
 if(sub&&await call('check',sub)){show(true);say('Push подключены на этом устройстве.')}
}
on.disabled=true;
init().then(()=>on.disabled=false).catch(()=>say('Не удалось подготовить push. Обновите страницу и войдите снова.'));
on.onclick=async()=>{
 if(!window.phoneActive&&<?=pcurrent()!==''?'true':'false'?>&&!confirm('Заменить ранее подключённый телефон?'))return;
 on.disabled=true;
 try{
 if(await Notification.requestPermission()!=='granted')return say('Разрешите уведомления в настройках сайта.');
 say('Проверяем доставку…');
 const key=<?=json_encode(pkeyinfo()[1])?>;
 const sub=await manager.getSubscription()||await manager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0))});
 const result=await call('on',sub);
 if(result!==true){if([404,410].includes(result.code))await sub.unsubscribe();return say('Служба push не приняла тест. Код '+result.code+'. Повторите подключение.');}
 show(true);say('Служба приняла тест. Проверьте уведомления телефона.');
 }catch{say('Не удалось подключить push. Обновите страницу и проверьте разрешения.')}finally{on.disabled=false}
};
off.onclick=async()=>{try{const sub=await manager.getSubscription();if(sub){await call('off',sub);await sub.unsubscribe()}show(false);say('Push отключены на этом устройстве.')}catch{say('Обновите страницу и повторите отключение.')}};
})();
</script>
"""
sw="""self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('Архи',{body:'Новая заявка на сайте Архи'})));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow('/admin.php'))});
"""
manifest='{"name":"Архи · Заявки","short_name":"Архи","start_url":"/admin.php","scope":"/","display":"standalone"}'
sa=s.replace('</head>','<link rel="manifest" href="/leads.webmanifest"></head>').replace('$pdo = db();',api+'\n$pdo = db();').replace('</header>','</header>'+ui).replace("if('Notification' in window &&","if(!window.phoneActive && 'Notification' in window &&")
assert 'leads.webmanifest' in sa
tb=t.replace('$notified = false;',"""try { require_once '/var/archi-private-leads/phone.php'; pleads(); } catch(Throwable $pushError){error_log('Web Push unavailable');}
$notified = false;""")
def run(*cmd,data=''):
 return sp.run(cmd,input=data.encode(),stdout=sp.PIPE,check=True).stdout
dc=['docker','compose','exec','-T','archi-landing']
for body in (lib,sa,tb):run(*dc,'php','-l',data=body)
import re
for js in (sw,re.sub(r'<\?=.*?\?>','"mock"',ui.split('<script>')[1].split('</script>')[0])):
 run('docker','exec','-i','migration-app-1','node','--check',data=js)
print('Syntax OK')
backup=Path(tempfile.mkdtemp(prefix='phone-',dir=root))
print('Backup',backup)
d=private/'push'
uid=int(run(*dc,'id','-u','www-data'))
if not d.exists():
 d.mkdir(mode=0o700)
 (d/'key.pem').write_bytes(run('openssl','ecparam','-genkey','-name','prime256v1','-noout'))
 (d/'key.pem').chmod(0o600)
 for f in [d/'key.pem',d]:os.chown(f,uid,-1)
check=lib+"""
if(strlen(pkeyinfo()[1])!==87||!is_writable(PHONE_DIR)||!function_exists('curl_init')||pvalid('https://web.push.apple.com.bad/test')||!pvalid('https://fcm.googleapis.com/fcm/send/a:b'))exit(1);
"""
run('docker','compose','exec','-T','--user','www-data','archi-landing','php',data=check)
print('Key and endpoint checks OK')
for host in ('fcm.googleapis.com','web.push.apple.com'):
 print(host,sp.run(['curl','-sS','-o','/dev/null','-w','%{http_code}','--max-time','5','https://'+host],stdout=sp.PIPE).stdout)
files={private/'phone.php':lib,Path('lead-push-sw.js'):sw,Path('leads.webmanifest'):manifest,a:sa,b:tb}
assert s==a.read_text() and t==b.read_text()
for f,body in files.items():
 if f.exists():shutil.copy2(f,backup/f.name)
 tmp=backup/(f.name+'.new')
 tmp.write_text(body)
 tmp.chmod(0o644)
 os.replace(tmp,f)
print('Installed')
