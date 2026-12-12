import {checkedReport} from './privacy/report.mjs';
import {createHash} from 'node:crypto';
const origin=process.env.APP_URL;
const url=process.env.FILTER_URL;
const payload=JSON.stringify({text:'17 + 25 = ?'});
const post=(url,obj,origin)=>fetch(url,{method:'POST',redirect:'error',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(obj)});
const r=await post('http://127.0.0.1:3000/api/privacy-ticket',{digest:createHash('sha256').update(payload).digest('hex')},origin);
console.log('ticket',r.status);
if(!r.ok)process.exit(1);
const {ticket,expires}=await r.json();
for(const [label,o,t,expected] of [['bad origin','https://example.invalid',ticket,403],['bad ticket',origin,'a'.repeat(86),403],['valid',origin,ticket,200]]){
 const res=await post(url,{ticket:t,expires,payload},o);
 console.log(label,res.status);if(res.status!==expected)process.exitCode=1;
}
for(const [s,status] of [['Задача: сколько будет 17 + 25?',200],['Моя почта test@example.invalid',422]]){
 let result=0;
 try{await checkedReport({},s,async()=>{result=200})}catch(e){result=e.status}
 console.log('report',status,result);if(result!==status)process.exitCode=1;
}
