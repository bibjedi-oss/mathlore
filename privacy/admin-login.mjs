import {scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
export function adminLogin(issue,env=process.env){
  let failures=[];
  let checking=false;
  return async (req,res)=>{
    res.set('Cache-Control','no-store');
    const {email,password}=req.body||{};
    const record=env.ADMIN_SCRYPT||'';
    const unavailable=()=>res.status(503).json({error:'Вход администратора не настроен'});
    if(!env.ADMIN_EMAIL||!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(record))return unavailable();
    const denied=()=>res.status(401).json({error:'Неверные данные'});
    if(typeof email!=='string'||typeof password!=='string'||password.length>256||!password)return denied();
    failures=failures.filter(t=>Date.now()-t<60000);
    if(checking||failures.length>=10)return res.status(429).json({error:'Повторите вход через минуту'});
    checking=true;
    try{
      const [salt,expected]=record.split(':');
      const hash=await derive(password,Buffer.from(salt,'hex'),64,{N:65536,r:8,p:1,maxmem:128*1024*1024});
      if(!timingSafeEqual(hash,Buffer.from(expected,'hex'))||email.trim().toLowerCase()!==env.ADMIN_EMAIL.toLowerCase()){
        failures.push(Date.now());return denied();
      }
      failures=[];
      return res.json({token:issue()});
    }catch{return unavailable()}finally{checking=false}
  };
}
