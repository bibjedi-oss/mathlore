import {createRuChat,DEFAULT_RU_MODEL} from './privacy/ru-ai.mjs';
try {
 const r=await createRuChat({messages:[{role:'user',content:'Ответь только числом. Сколько будет 17 + 25?'}],max_tokens:100});
 console.log(DEFAULT_RU_MODEL,/^42[.!]?$/.test(r.content[0].text.trim())?'OK 42':'unexpected answer',r.usage);
} catch(e){console.log(/^AI Studio HTTP \d+$/.test(e.message)?e.message:'Request failed');process.exitCode=1}
