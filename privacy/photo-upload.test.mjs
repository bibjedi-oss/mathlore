import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {webcrypto} from 'node:crypto';

const source=readFileSync(new URL('../public/photo-upload.js',import.meta.url),'utf8');
function jpeg(width,height,orientation=1) {
  const data=Buffer.alloc(48);
  data.set([255,216,255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,orientation,0,0,0,0,0,0,0,255,192,0,8,8]);
  data.writeUInt16BE(height,43);data.writeUInt16BE(width,45);
  return new Blob([data],{type:'image/jpeg'});
}
function harness({failDraw=false}={}) {
  const bitmaps=[],canvases=[],reads=[];
  const context=vm.createContext({Blob,DataView,Uint8Array,HTMLImageElement:class {},
    createImageBitmap:async(file,opts)=>{
      const b={width:opts.resizeWidth,height:opts.resizeHeight,closed:false,close(){this.closed=true;}};
      bitmaps.push(b);return b;
    },
    document:{createElement:()=>{
      const c={width:0,height:0,getContext:()=>({fillRect(){},drawImage(){if(failDraw)throw new Error('test failure');}}),toBlob:done=>done(new Blob(['encoded-jpeg'],{type:'image/jpeg'}))};
      canvases.push(c);return c;
    }},
    FileReader:class { readAsDataURL(blob){reads.push(blob);this.result='data:image/jpeg;base64,ZW5jb2RlZC1qcGVn';this.onload();} }
  });
  const client=vm.runInContext(source+'\nphotoUpload',context);
  return {client,bitmaps,canvases,reads};
}
test('phone photos resize before base64, preserve EXIF portrait orientation and release buffers',async()=>{
  const h=harness();const original=jpeg(6000,4000,6);
  const result=await h.client.prepare(original);
  const bitmap=h.bitmaps[0];
  assert.ok(bitmap.width<bitmap.height);
  assert.ok(bitmap.width*bitmap.height<=4_000_000);
  assert.ok(Math.max(bitmap.width,bitmap.height)<=2400);
  assert.equal(bitmap.closed,true);
  assert.equal(h.canvases[0].width,1);assert.equal(h.canvases[0].height,1);
  assert.notEqual(h.reads[0],original);assert.equal(h.reads[0].type,'image/jpeg');
  assert.equal(result.mimeType,'image/jpeg');assert.equal(result.data,'ZW5jb2RlZC1qcGVn');
});
test('previews use small bitmaps and cleanup also happens on a drawing error',async()=>{
  const h=harness();await h.client.thumbnail(jpeg(6000,4000));
  assert.ok(h.bitmaps[0].width<=240&&h.bitmaps[0].height<=240);
  const failure=harness({failDraw:true});await assert.rejects(failure.client.prepare(jpeg(6000,4000)));
  assert.equal(failure.bitmaps[0].closed,true);assert.equal(failure.canvases[0].width,1);
});
test('unsupported and overlarge photos fail before decode',async()=>{
  const h=harness();await assert.rejects(h.client.prepare(new Blob(['invalid'])),/JPEG/);
  await assert.rejects(h.client.prepare(jpeg(20000,10000)),/слишком большое/);
  assert.equal(h.bitmaps.length,0);
});
test('prepared OCR pages reuse checked text and never send a photo to Render',async()=>{
  const calls=[];
  const ctx=vm.createContext({crypto:webcrypto,TextEncoder,fetch:async(url,options)=>{
    const body=JSON.parse(options.body);calls.push({url,body});
    if(url==='/api/privacy-ticket')return Response.json({endpoint:'https://functions.yandexcloud.net/test',expires:1,ticket:'stub'});
    if(url.startsWith('https://functions.'))return Response.json({text:'2x=4',proof:'test-proof'});
    return Response.json({ok:true});
  }});
  const client=vm.runInContext(readFileSync(new URL('../public/privacy-filter.js',import.meta.url),'utf8')+'\nprivacyFilter',ctx);
  const page=await client.check({image:{mimeType:'image/jpeg',data:'PHOTO_FIXTURE'}});
  await client.post('/api/child/oge-diagnostic',{body:JSON.stringify({pages:[page]})});
  assert.equal(calls.filter(c=>c.url.startsWith('https:')).length,1);
  assert.equal(calls.filter(c=>c.url.startsWith('/')&&JSON.stringify(c.body).includes('PHOTO_FIXTURE')).length,0);
  assert.deepEqual(calls.at(-1).body,{pages:[{content:'2x=4',proof:'test-proof'}]});
  await assert.rejects(client.check({image:{data:'A'.repeat(6_000_000),mimeType:'image/jpeg'}}),/слишком большое/);
});
