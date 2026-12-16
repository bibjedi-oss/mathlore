import {checkedReport} from './privacy/report.mjs';
import {createRuChat,DEFAULT_RU_MODEL} from './privacy/ru-ai.mjs';
if(process.env.CONFIRMBENCH!=='50')throw Error('Explicit paid run required');
const timings={filter:[],ai:[],total:[]},errors={};
let input=0,output=0,correct=0;
await Promise.all(Array.from({length:50},async(_,i)=>{
 const start=performance.now();
 let stage='filter';
 try{
 const r=await checkedReport({model:DEFAULT_RU_MODEL,max_tokens:50,system:'Ответь только числом.'},'Сколько будет '+(17+i)+' + 25?',async params=>{
 const now=performance.now();
 timings.filter.push(now-start);stage='ai';
 const result=await createRuChat(params);
 timings.ai.push(performance.now()-now);
 return result;
 });
 timings.total.push(performance.now()-start);
 input+=r.usage.input_tokens;output+=r.usage.output_tokens;
 if(r.content[0].text.trim().replace(/[.!]$/,'')===String(i+42))correct++;
 }catch(e){const code=stage+' '+(e.message.match(/HTTP \d+/)?.[0]||e.status||e.name);errors[code]=(errors[code]||0)+1}
}));
for(const [stage,t] of Object.entries(timings)){
 t.sort((a,b)=>a-b);
 console.log(stage,t.length,'median p95 max ms',...[.5,.95,1].map(q=>Math.round(t[Math.ceil(q*t.length)-1]||0)));
}
console.log({correct,input,output,errors});
