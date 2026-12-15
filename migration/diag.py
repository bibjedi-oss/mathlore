from pathlib import Path
import tempfile,shutil,os,subprocess,re
root=Path('/opt/archisite')
assert Path.cwd()==root/'www/archimath.ru'
a=Path('admin.php');w=Path('lead-push-sw.js');p=root/'fallback/phone.php'
s=a.read_text();l=p.read_text()
assert 'phoneLocal' not in s and 'id="phoneOn"' in s and "'TTL: 86400'" in l
sw="""self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>e.waitUntil((async()=>{
 let ok=true;
 try{await self.registration.showNotification('Архи',{body:'Новая заявка на сайте Архи'})}catch{ok=false}
 for(const c of await clients.matchAll({type:'window',includeUncontrolled:true})){
  if(new URL(c.url).pathname==='/admin.php')c.postMessage({kind:'lead-received',ok});
 }
})()));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow('/admin.php'))});
"""
extra="""let receipt=false,timer;
navigator.serviceWorker.addEventListener('message',e=>{
 if(e.data?.kind!=='lead-received')return;
 receipt=true;clearTimeout(timer);
 say(e.data.ok?'Chrome получил push и принял запрос на показ. Проверьте шторку.':'Push получен, но Chrome отклонил показ.');
});
const local=document.getElementById('phoneLocal');
local.onclick=async()=>{
 try{
 const reg=await navigator.serviceWorker.ready;
 await reg.showNotification('Архи · Проверка экрана',{body:'Локальный тест без отправки с сервера',tag:'archi-local'});
 say('Chrome принял запрос на показ. Проверьте шторку уведомлений.');
 }catch(e){say('Ошибка показа в Chrome — '+e.name)}
};
"""
s2=s.replace('<div role="status" id="phoneMsg"','<button class="btn" type="button" id="phoneLocal" disabled>Проверить показ</button><div role="status" id="phoneMsg"').replace('let manager;',extra+'let manager;').replace('init().then(()=>on.disabled=false)','init().then(()=>{on.disabled=false;local.disabled=false})').replace("say('Проверяем доставку…');","clearTimeout(timer);receipt=false;say('Проверяем доставку…');").replace("say('Служба приняла тест. Проверьте уведомления телефона.');","""if(!receipt){
 say('Запрос принят. Оставьте страницу открытой на 20 секунд.');
 timer=setTimeout(()=>say('За 20 секунд Chrome не подтвердил получение push.'),20000);
 }""")
assert 'timer=setTimeout' in s2 and 'local.disabled=false' in s2 and extra in s2
lib=l.replace("'TTL: 86400'","'TTL: 86400','Urgency: high'")
for body in (lib,s2):subprocess.run(['docker','compose','exec','-T','archi-landing','php','-l'],input=body.encode(),check=True)
js=s2.split('id="phoneMsg"')[1].split('<script>')[1].split('</script>')[0]
for body in (sw,re.sub(r'<\?=.*?\?>','"mock"',js)):
 subprocess.run(['docker','exec','-i','migration-app-1','node','--check'],input=body.encode(),check=True)
backup=Path(tempfile.mkdtemp(dir=root,prefix='diag-'))
print('Backup',backup)
for f,body in [(w,sw),(p,lib),(a,s2)]:
 shutil.copy2(f,backup/f.name)
 tmp=backup/(f.name+'.new')
 tmp.write_text(body)
 shutil.copymode(f,tmp)
 os.replace(tmp,f)
print('Installed')
