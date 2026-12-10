import {api} from './shared.js';

const form=document.querySelector('#registration-lookup-form');
const result=document.querySelector('#registration-lookup-result');
const button=form.querySelector('button[type="submit"]');
let requestId=0;

function show(message,state){
 result.textContent=message;
 result.dataset.state=state;
 result.hidden=false;
 result.focus({preventScroll:true});
 result.scrollIntoView?.({behavior:'smooth',block:'center'});
}

form.addEventListener('input',()=>{requestId++;result.hidden=true;});
form.addEventListener('change',()=>{requestId++;result.hidden=true;});
form.addEventListener('submit',async event=>{
 event.preventDefault();
 const current=++requestId;
 const name=form.elements.name.value.trim(),grade=form.elements.grade.value,group=form.elements.group.value;
 button.disabled=true;
 button.textContent='查詢中…';
 result.hidden=true;
 try{
  const answer=await api('/api/registration-status','POST',{name,grade,group});
  if(current===requestId)show(answer.registered?'已查到報名資料':'未查到報名資料',answer.registered?'found':'missing');
 }catch(error){
  if(current===requestId)show(error.status===429?'查詢次數過多，請稍後再試。':'目前無法查詢，請稍後再試。','error');
 }finally{
  button.disabled=false;
  button.textContent='查詢是否已報名';
 }
});

async function init(){
 try{
  const config=await api('/api/config');
  const grade=form.elements.grade,group=form.elements.group;
  for(let number=91;number<=115;number++)grade.add(new Option(number+' 級',String(number)));
  grade.add(new Option('其他','其他'));
  grade.add(new Option('不適用（師長／貴賓）','不適用'));
  for(const name of config.groups)group.add(new Option(name,name));
  group.add(new Option('不適用（師長／貴賓）','不適用'));
  button.disabled=false;
 }catch{
  show('目前無法載入查詢選項，請重新整理後再試。','error');
 }
}
init();
