import {buildReportInput,checkedReport} from './privacy/report.mjs';
import {createRuChat as chatCreate, DEFAULT_RU_MODEL as currentModel} from './privacy/ru-ai.mjs';
const name='TestExample', session={children:{name},topic_label:'Сложение',phase:'theory',messages:[{role:'user',content:'Я сложил 17 и 25 и получил 42. Правильно?'},{role:'assistant',content:'Да, 42. Как ты складывал числа?'}]};
const msgs=session.messages;
const reportInput = buildReportInput([session], { childName: session.children.name, messagesPerSession: msgs.length, period: "одно занятие" });
    const response = await checkedReport({
      model: currentModel,
      max_tokens: 400,
      system: "Ты анализируешь диалог ученика с ИИ-репетитором по математике. Напиши краткий отчёт для родителя (4-5 предложений): понял ли ученик тему, где были трудности, насколько был вовлечён, что стоит повторить. Пиши тепло, без markdown."
    }, reportInput, chatCreate);

    const summary = response.content.find(b => b.type === "text")?.text ?? "";
    
if(!summary.trim()||summary.includes(name))throw Error('invalid report');
console.log('report OK',summary.length);
