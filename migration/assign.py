from pathlib import Path
import tempfile,subprocess as sp,shutil,re,sys
def rep(s,a,b):
    if s.count(a)!=1: raise ValueError((a,s.count(a)))
    return s.replace(a,b)
def git(rev,path):
    return sp.check_output(['git','show',rev+':'+path]).decode()
rev=sys.argv[1]
src={}
for p in ['server.js','public/tutor.html']:
    if Path(p).read_text()!=git('515b9fd291e3',p): raise ValueError(p+' differs')
    src[p]=git(rev,p)
a=Path('public/app.js').read_text()
s=Path('public/student.js').read_text()
s=rep(s,'const latest = await getProgress();','''const [latest, lessons] = await Promise.all([getProgress(),fetch("/api/child/assigned",{headers:apiHeaders(),cache:"no-store"}).then(r=>{if(!r.ok)throw Error();return r.json()}).catch(()=>null)]);''')
s=rep(s,'progress = latest;','''progress = latest;
      window.assignedTopics=lessons||[];
      if(!lessons) Student.note("Не удалось загрузить занятия репетитора. Обновите страницу.");''')
s=rep(s,'return sets.flatMap','''if(window.assignedTopics?.length) sets.unshift({rows:[{custom:true,chapter:"От репетитора",label:"Мои занятия",topics:window.assignedTopics}]});
    return sets.flatMap''')
s=rep(s,'(q.grade != null ||','(q.custom || q.grade != null ||')
a=rep(a,'function findTopicById(id) {','''function findTopicById(id) {
  if(id?.startsWith("lesson-")) return window.assignedTopics?.find(x=>x.id===id);''')
s=rep(s,'function choose() {','''function choose() {
    if(currentTopicId?.startsWith("lesson-")) return start("hard");''')
s=rep(s,'localStorage.setItem(key, String((offset + 1) % total));','''if(currentTopicId.startsWith("lesson-")) window.lessonIndex=ordinal-1;
      else localStorage.setItem(key, String((offset + 1) % total));''')
s=rep(s,'passed = passed ||','''if(currentTopicId?.startsWith("lesson-") && data.taskDone && total) {
        localStorage.setItem("archi_task_offset_"+currentUser.id+"_"+currentTopicId+"_"+level,String(ordinal%total));
      }
      passed = passed ||''')
s=rep(s,'level = currentPhase;','''level = currentPhase;
      if(currentTopicId?.startsWith("lesson-")){
        total=findTopicById(currentTopicId).count;
        window.lessonIndex=Number(localStorage.getItem("archi_task_offset_"+currentUser.id+"_"+currentTopicId+"_"+level))||0;
        ordinal=window.lessonIndex+1;
      }''')
s=rep(s,'btn("levels", "Уровень", "plain")','(currentTopicId?.startsWith("lesson-")?"":btn("levels", "Уровень", "plain"))')
a=rep(a,'if (!check) data.taskDone','''if(currentTopicId?.startsWith("lesson-") && check && data.taskDone) data.levelPassed=window.lessonIndex===findTopicById(currentTopicId).count-1;
      if (!check) data.taskDone''')
i=a.index('privacyFilter.post("/api/chat"')
j=a.index('JSON.stringify({',i)+len('JSON.stringify({')
a=a[:j]+'lessonIndex:window.lessonIndex||0,'+a[j:]
src.update({'public/student.js':s,'public/app.js':a})
for path in ['public/index.html','public/sw.js']:
    v=rep(Path(path).read_text(),'student.js?v=3','student.js?v=4')
    v=rep(v,'app.js?v=34','app.js?v=35')
    src[path]=v.replace('archimath-v18','archimath-v19')
for path,body in src.items():
    if path.endswith('index.html'): continue
    if path.endswith('.html'): body='\n'.join(re.findall(r'<script>(.*?)</script>',body,re.S))
    sp.run(['docker','exec','-i','migration-app-1','node','--input-type=module','--check'],input=body,text=True,check=True)
print('Syntax OK')
backup=Path(tempfile.mkdtemp(dir='/opt',prefix='lesson-backup-'))
for path in src: shutil.copy2(path,backup)
print(backup)
sql="""BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.tutor_plan_items ADD COLUMN IF NOT EXISTS material jsonb;
NOTIFY pgrst, 'reload schema';
COMMIT;"""
sp.run(['docker','exec','-i','migration-db-1','psql','-U','postgres','-d','mathlore','-v','ON_ERROR_STOP=1'],input=sql,text=True,check=True)
for path,body in src.items(): Path(path).write_text(body)
print('READY')
