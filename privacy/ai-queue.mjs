// One FIFO per Node process. Only explicit rate-limit responses are replayed.
export function makeQueue({parallel=6, spacing=100, capacity=100, waitMs=20000}={}) {
  const pending=[];
  let active=0, next=0, wake;
  const busy=()=>Object.assign(new Error('AI queue busy'),{code:'AI_BUSY'});
  function pump(){
    clearTimeout(wake);
    while(pending.length && active<parallel){
      const now=Date.now();
      if(next>now){
        wake=setTimeout(pump,Math.min(next-now,waitMs));
        return;
      }
      const job=pending.shift();
      clearTimeout(job.timer);
      if(now>=job.deadline){job.reject(busy());continue}
      next=now+spacing;
      active++;
      Promise.resolve().then(job.work).then(job.resolve,job.reject).finally(()=>{active--;pump()});
    }
  }
  function submit(work,deadline){
    return new Promise((resolve,reject)=>{
      if(pending.length>=capacity || next>=deadline || Date.now()>=deadline)return reject(busy());
      const job={work,resolve,reject,deadline};
      job.timer=setTimeout(()=>{
        const i=pending.indexOf(job);
        if(i>=0){pending.splice(i,1);reject(busy());pump()}
      },deadline-Date.now());
      pending.push(job);
      pump();
    });
  }
  return async function run(send){
    const deadline=Date.now()+waitMs;
    for(let attempt=0;attempt<3;attempt++){
      const data=await submit(async()=>{
        const r=await send();
        if(r.status===429){
          const value=r.headers?.get?.('retry-after')?.trim();
          const ms=value && /^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-Date.now();
          const delay=Math.max(1000*2**attempt,Number.isFinite(ms)?ms:0);
          next=Math.max(next,Date.now()+delay);
          await r.body?.cancel?.().catch(()=>{});
          return {retry:true};
        }
        if(!r.ok){
          await r.body?.cancel?.().catch(()=>{});
          throw new Error('AI Studio HTTP '+r.status);
        }
        return {result:await r.json()};
      },deadline);
      if(!data.retry)return data.result;
    }
    throw Object.assign(new Error("AI Studio HTTP 429"),{code:"AI_BUSY"});
  };
}
export const enqueue=makeQueue();
