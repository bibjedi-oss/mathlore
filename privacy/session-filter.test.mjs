import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {installPrivacyFilter} from './render.mjs';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
process.env.FILTER_TICKET_SIGN_KEY=privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
process.env.FILTER_VERIFY_KEY=publicKey.export({format:'der',type:'spki'}).toString('base64');
process.env.FILTER_URL='https://functions.yandexcloud.net/test';
let save;
installPrivacyFilter({post(path,fn){if(path==='/api/sessions')save=fn}});
const content='17+25=42';
const msg={role:'user',content,proof:sign(null,Buffer.from(content),privateKey).toString('base64url')};
function check(messages){
 const req={body:{messages}};let code;
 save(req,{status(n){code=n;return this},json(){}},()=>{code=200});
 return [code,req.body.messages];
}
assert.deepEqual(check([{...msg,image:true,extra:'discard'}]),[200,[{role:'user',content}]]);
for(const history of [[],[msg,{...msg,content:'changed'}],[{...msg,proof:null},msg],[{...msg,image:'raw'}],Array(101).fill(msg)])assert.equal(check(history)[0],422);
console.log('6 session filter checks passed');
