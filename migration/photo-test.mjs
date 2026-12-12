import {deflateSync,crc32} from 'node:zlib';
import {createHash} from 'node:crypto';
const glyphs={'1':[4,12,4,4,4,4,14],'2':[14,17,1,2,4,8,31],'5':[31,16,30,1,1,17,14],'7':[31,1,2,4,8,8,8],'0':[14,17,17,17,17,17,14],'+':[0,4,4,31,4,4,0],'=':[0,0,31,0,31,0,0],'?':[14,17,1,2,4,0,4]};
function png(s){
 const w=80+56*s.length,h=136;
 const pixels=Buffer.alloc((w+1)*h,255);
 for(let y=0;y<h;y++)pixels[y*(w+1)]=0;
 [...s].forEach((ch,i)=>{for(let y=0;y<56;y++)for(let x=0;x<40;x++)
 if(glyphs[ch][y>>3]&(16>>(x>>3)))pixels[(40+y)*(w+1)+41+i*56+x]=0});
 const num=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
 const chunk=(tag,d)=>{const a=Buffer.concat([Buffer.from(tag),d]);return Buffer.concat([num(d.length),a,num(crc32(a))])};
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([num(w),num(h),Buffer.from([8,0,0,0,0])])),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]).toString('base64')
}
const post=(url,obj)=>fetch(url,{method:'POST',redirect:'error',headers:{Origin:process.env.APP_URL,'Content-Type':'application/json'},body:JSON.stringify(obj)});
for(const [s,status] of [['17+25=?',200],['+70000000000',422]]){
 const payload=JSON.stringify({text:'',image:{mimeType:'image/png',data:png(s)}});
 const {ticket,expires}=await (await post('http://127.0.0.1:3000/api/privacy-ticket',{digest:createHash('sha256').update(payload).digest('hex')})).json();
 const res=await post(process.env.FILTER_URL,{ticket,expires,payload});
 const body=await res.json();
 console.log(status,res.status,body.status||body.text?.slice(0,40));
 if(res.status!==status || status===200 && !/17.*25/s.test(body.text))process.exitCode=1;
}
