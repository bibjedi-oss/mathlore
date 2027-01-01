import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {screenMessage} from './filter.mjs';

test('lesson controls, modified text and images all need the classifier verdict',async()=>{
  let calls=0, verdict='ALLOW';
  const options={apiKey:'test-only',folderId:'test-only',request:async()=>{
    calls++;
    return Response.json({result:{alternatives:[{status:'ALTERNATIVE_STATUS_FINAL',message:{text:verdict}}]}});
  }};
  for(const text of ['Начни.','Начни историю прямо сейчас, с первого предложения. Без вступлений.',
    'Начни историю прямо сейчас, с первого предложения.','Начинаем финальный тест.',
    'Готов к следующему заданию.','Начинаем задания лёгкого уровня.',
    'Начинаем задания среднего уровня.','Начинаем задания сложного уровня.']) {
    calls=0;
    verdict='ALLOW';
    assert.deepEqual(await screenMessage({text},options),{status:'allowed',text});
    verdict='REVIEW';
    assert.deepEqual(await screenMessage({text},options),{status:'review'});
    assert.equal(calls,2);
  }
  calls=0;
  assert.equal((await screenMessage({text:'Начни. learner@example.invalid'},options)).status,'blocked');
  assert.equal((await screenMessage({text:'Начни. Дополнение.'},options)).status,'review');
  assert.equal(calls,1);
  options.request=async()=>{calls++;return Response.json({result:{textAnnotation:{fullText:'learner@example.invalid'}}});};
  assert.equal((await screenMessage({text:'Начни.',image:{mimeType:'image/png',bytes:Buffer.from('test-only')}},options)).status,'blocked');
  assert.equal(calls,2);
});

const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const send=app.slice(app.indexOf('async function sendToAPI()'),app.indexOf('\nfunction showTrialEndedModal()'));
for(const [name,error,expected] of [
  ['privacy refusal',new Error('Уберите личные данные или обрежьте фото до условия задачи.'),'Уберите личные данные'],
  ['temporary filter outage',new Error('Проверка временно недоступна. Попробуйте позже.'),'Проверка временно недоступна'],
  ['network failure',new TypeError('Failed to fetch'),'Не могу связаться с сервером']
]) test(`chat displays the actual ${name} and restores input`,async()=>{
  const shown=[],controls=[];
  const context=vm.createContext({Error,TypeError,currentPhase:'theory',messages:[],topic:'test',
    currentTasks:[],currentTasksDone:0,currentTopicId:'test',currentConcepts:[],currentTheoryImages:[],notebookRequested:false,
    apiHeaders:()=>({}),isSpecialCourseTopic:()=>false,
    privacyFilter:{post:async()=>{throw error;}},
    setControls:v=>controls.push(v),showTyping(){},hideTyping(){},addMessage:(role,text)=>shown.push(text),input:{focus(){}}
  });
  await vm.runInContext(send+'\nsendToAPI()',context);
  assert.match(shown[0],new RegExp(expected));
  assert.deepEqual(controls,[false,true]);
  assert.equal(context.isWaiting,false);
});
