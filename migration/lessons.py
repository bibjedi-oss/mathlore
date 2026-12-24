from pathlib import Path
import tempfile, shutil, subprocess, os
pub=Path('public')
names=['student.js','app.js','index.html','sw.js']
old={k:(pub/k).read_text() for k in names}
def rep(s,a,b):
    if s.count(a)!=1: raise ValueError(a[:42])
    return s.replace(a,b)
def cut(s,a,b,r=''):
    i=s.index(a)
    return rep(s,s[i:s.index(b,i+len(a))],r)
s=cut(old['student.js'],'  function sections()','  const topics =')
s=cut(s,'  function subject()', '  function allowed', '''  function lessonList() {
    const sets = [];
    for (const g of curriculum) {
      if (!isGradeUnlocked(g.grade)) continue;
      for (const sub of g.subjects || []) {
        if (sub.hidden || sub.locked) continue;
        sets.push({path: "/" + g.grade, rows: sub.chapters.map(q => ({
          ...q, grade:g.grade, chapter:q.chapter || sub.label
        }))});
      }
    }
    const logic = specialCourses.find(c => c.id === "logic");
    const ready = logic?.chapters.every(q => q.topics.every(t => progress.completed.has(t.id)));
    for (const c of specialCourses) {
      if (c.id === "triz" && !ready) continue;
      sets.push({path:"/" + c.id, rows:c.chapters.map(q => ({
        ...q, special:c.id, chapter:c.label
      }))});
    }
    const priority = location.pathname;
    sets.sort((a,b) => Number(b.path === priority) - Number(a.path === priority));
    return sets.flatMap(a => a.rows).filter(q => q.topics.length);
  }
''')
s=rep(s,'isTopicUnlocked(q.topics, i, progress, selectedGrade ?? undefined)','(q.grade != null || isTopicUnlocked(q.topics, i, progress, undefined))')
s=cut(s,'  function tree(id, keep = false)', '    const map = new Map();','''  function tree(keep = false) {
    const id = "lessons";
    course = {label:"Выбор занятия", chapters:lessonList()};
    if (!course.chapters.length) {
      screen("topics");
      lobbyScreen.innerHTML = '<div class="panel">Пока нет доступных занятий.</div>';
      return;
    }
''')
s=rep(s,'screen("topics", "Раздел " + (section.grade || section.name));','screen("topics");')
s=cut(s,'<span class="tag">Раздел ', '<h1>')
s=cut(s,'      if (fromOge) return oge();','    } catch {','      fromOge = false;\n      tree(true);\n')
s=cut(s,'    if (page === "topics") subject();','  }\n  function diagnosis()', '    lobby();\n')
s=rep(s,'      home();','      lobby();')
s=cut(s,'    if (d.go === "oge")','    if (d.chapter != null')
s=cut(s,'      case "list":','      case "retry":')
s=rep(s,'      if (allowed(q, +d.topic)) openTopic(q.topics[+d.topic]);','''      if (allowed(q, +d.topic)) {
        selectedGrade = q.grade ?? null;
        selectedSpecialCourse = q.special ?? null;
        openTopic(q.topics[+d.topic]);
      }''')
a=cut(old['app.js'],'    const welcomeKey = '+chr(96)+'mathlore_welcomed_', '  } catch {')
new={'student.js':s,'app.js':a}
for name in ['index.html','sw.js']:
    v=rep(old[name],'student.js?v=2','student.js?v=3')
    v=rep(v,'app.js?v=33','app.js?v=34')
    if name=='sw.js':
        v=rep(v,'archimath-v17','archimath-v18').replace('  "/assets/art/map.webp",\n','')
    new[name]=v
if any(t in s for t in ['home();','subject();','pick(d.section)','Выбери раздел']):
    raise ValueError('Legacy navigation remains')
def run(cmd,code):
    subprocess.run(cmd,input=code.encode(),check=True)
node=['docker','exec','-i','migration-app-1','node']
for name in ('student.js','app.js','sw.js'): run(node+['--check'],new[name])
test=s[s.index('  function lessonList()'):s.index('  function tree(')]
run(node,(pub/'curriculum.js').read_text()+'\n'+test+'''
const location={pathname:"/app"}, progress={completed:new Set()};
function isGradeUnlocked(n){return curriculum.some(g=>g.grade===n&&!g.locked)}
const assert=require("node:assert/strict");
for(const path of ["/app","/logic","/9"]){
 location.pathname=path;
 const rows=lessonList();
 assert(rows.length && !rows.some(q=>q.special==="triz"||q.grade===8));
 if(path==="/logic")assert.equal(rows[0].special,"logic");
 if(path==="/9")assert.equal(rows[0].grade,9);
 assert(rows.some(q=>q.grade===7 && allowed(q,0)));
}
console.log("LESSON TESTS OK");
''')
archive=Path(tempfile.mkdtemp(prefix='archi-ui-',dir='/opt'))
print('Backup:',archive)
for k in names:
    shutil.copy2(pub/k,archive/k)
    if (pub/k).read_text()!=old[k]: raise RuntimeError('Source changed')
    f=archive/(k+'.new')
    f.write_text(new[k])
    shutil.copymode(pub/k,f)
    st=(pub/k).stat()
    os.chown(f,st.st_uid,st.st_gid)
for k in names: os.replace(archive/(k+'.new'),pub/k)
print('STUDENT UI STAGED')
