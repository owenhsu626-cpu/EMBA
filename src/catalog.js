import {isDepositExempt,requiresDeposit,fees,tableAttendeeTypes,individualAttendeeTypes} from '../public/fees.js';
export const groups=['企業管理組','財務金融組','會計與管理決策組','行銷組','科技創新健康管理組','企業領袖組','兩岸台商組（上海班）','境外專班 越南台商組','越南農業管理境外專班','事業經營組','師長','貴賓','其他'];
export const alumniGroups=groups.filter(group=>!['師長','貴賓'].includes(group));
export const depositChoices=['全額現場退還（現金）','轉作公益愛心（全數代捐至社福公益團體）','支持會務推動（全數捐贈主辦單位「EMBA學生會」作為會務發展基金）'];
export const plans=[
 {id:'title',name:'獨家冠名',amount:300000,benefits:['活動主視覺企業 LOGO：最大版位','活動背板／拍照牆 LOGO：最大版位','電子邀請函／宣傳圖卡：主要版位','現場 LED 主螢幕：全程重點露出','企業形象影片：60 秒','主持人口播感謝：3 次','舞台公開致謝：重點致謝','企業代表上台致詞：3 分鐘','優先安排貴賓桌','餐桌企業識別／桌卡：100 桌','回憶長廊展架：6 組','感謝狀：1 張']},
 {id:'gold',name:'金級贊助',amount:200000,benefits:['活動主視覺企業 LOGO：次要版位','活動背板／拍照牆 LOGO：次要版位','電子邀請函／宣傳圖卡：次要版位','現場 LED 主螢幕：重點輪播','企業形象影片：30 秒','主持人口播感謝：3 次','舞台公開致謝：重點致謝','招待桌','餐桌企業識別／桌卡：50 桌','回憶長廊展架：4 組','感謝狀：1 張']},
 {id:'silver',name:'銀級贊助',amount:100000,benefits:['活動主視覺企業 LOGO：標準版位','活動背板／拍照牆 LOGO：標準版位','電子邀請函／宣傳圖卡：標準版位','現場 LED 主螢幕：一般輪播','主持人口播感謝：2 次','舞台公開致謝','招待桌','餐桌企業識別／桌卡：25 桌','回憶長廊展架：2 組','感謝狀：1 張']},
 {id:'product',name:'商品贊助',amount:100000,product:true,benefits:['商品價值 NT$100,000 以上','活動背板／拍照牆：品牌名稱露出','現場 LED 主螢幕：一般輪播','主持人口播感謝：2 次','舞台公開致謝','招待桌','回憶長廊展架：2 組','感謝狀：1 張']},
 {id:'bronze',name:'銅級贊助',amount:50000,benefits:['主持人口播感謝：1 次','舞台公開致謝','回憶長廊展架：1 組','感謝狀：1 張']},
 {id:'iron',name:'鐵級贊助',amount:20000,benefits:['主持人口播感謝：1 次','舞台公開致謝','感謝狀：1 張']},
 {id:'custom',name:'小額贊助／自行填寫金額',amount:null,benefits:['自行填寫贊助金額','感謝狀：1 張']}
];
export function validateData(d){
 if(!d||typeof d!=='object')throw Error('報名資料格式錯誤');
 const text=k=>typeof d[k]==='string'?d[k].trim():'';
 const out={},type=d.registrationType||'individual',table=type==='table',legacyTable=table&&!text('grade')&&text('group')==='認桌方案';if(!['individual','guest','table'].includes(type))throw Error('報名方式錯誤');out.registrationType=type;
 for(const k of ['name','grade','gradeOther','group','groupOther','unitName','title','phone','email','remittance','transferDate','note'])out[k]=text(k);
 for(const k of ['name','phone','email'])if(!out[k])throw Error('請填寫所有必填欄位');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)||out.email.length>254)throw Error('電子郵件格式不正確');
 const attendeeType=text('attendeeType'),legacySpecial=!attendeeType&&type==='individual'&&isDepositExempt(out.group)&&out.group!=='認桌方案';
 if(table&&!legacyTable&&!tableAttendeeTypes.includes(attendeeType))throw Error('請選擇認桌人身分');
 if(type==='guest'&&!individualAttendeeTypes.includes(attendeeType))throw Error('請選擇貴賓／師長身分');
 if(type==='individual'&&attendeeType&&attendeeType!=='alumni')throw Error('報名身分錯誤');
 if(attendeeType)out.attendeeType=attendeeType;
 const needsAcademic=legacyTable?false:legacySpecial?true:table||type==='individual'?attendeeType==='alumni'||!attendeeType:attendeeType==='alumni';
 if(needsAcademic){
  if(!out.grade||!out.group)throw Error('請填寫級別與組別');
  if(!(out.grade==='其他'||(Number(out.grade)>=91&&Number(out.grade)<=115&&/^\d+$/.test(out.grade))))throw Error('請選擇正確級別');
  if(out.grade==='其他'&&!out.gradeOther)throw Error('請填寫其他級別');
  if(!(legacySpecial?groups:alumniGroups).includes(out.group)||(out.group==='其他'&&!out.groupOther&&!(table&&out.unitName)))throw Error('請填寫正確組別');
  if(table&&out.group==='其他'&&!out.unitName)throw Error('其他組別請填寫單位名稱');
 }else if(!legacyTable){out.grade='';out.gradeOther='';out.group='';out.groupOther='';}
 if(type==='guest'&&!out.unitName)throw Error('請填寫單位名稱');
 if(type==='guest'&&!out.title)throw Error('請填寫職稱');
 if(table&&attendeeType==='teacher'&&!out.unitName)throw Error('請填寫單位名稱');
 if(type!=='guest')out.title='';
 if(out.transferDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(out.transferDate)||Number.isNaN(Date.parse(out.transferDate))||new Date(out.transferDate).toISOString().slice(0,10)!==out.transferDate))throw Error('匯款日期不正確');
 if(typeof d.companion!=='boolean'||typeof d.sponsor!=='boolean')throw Error('請選擇是否攜伴及贊助');
 out.diet=d.diet;if(!['葷食','素食'].includes(out.diet))throw Error('請選擇葷食或素食');
 out.companion=table?false:d.companion;out.companionCount=!table&&d.companion?Number(d.companionCount):0;
 if(!Number.isSafeInteger(out.companionCount)||(out.companion&&out.companionCount<1))throw Error('攜伴人數須為正整數');
 if(table){
  out.registrationType='table';out.tableCount=Number(d.tableCount??1);if(!Number.isSafeInteger(out.tableCount)||out.tableCount<1||out.tableCount>50)throw Error('認桌桌數須為 1 至 50 桌');
  if(!['pending','complete'].includes(d.rosterStatus))throw Error('請選擇名單提供方式');out.rosterStatus=d.rosterStatus;out.participants=[];
  if(d.rosterStatus==='complete'){
   if(!Array.isArray(d.participants)||d.participants.length!==out.tableCount*10)throw Error('請提供完整 '+out.tableCount*10+' 人名單（含家屬）');
   out.participants=d.participants.map(member=>{
    if(!member||!tableAttendeeTypes.includes(member.role))throw Error('名單身份錯誤');
    const name=typeof member.name==='string'?member.name.trim():'',phone=typeof member.phone==='string'?member.phone.trim():'';
    if(!name||!phone)throw Error('請填寫每位出席者姓名與電話');
    const unitName=typeof member.unitName==='string'?member.unitName.trim():'';
    if(member.role==='alumni'){
     const grade=typeof member.grade==='string'?member.grade.trim():'',group=typeof member.group==='string'?member.group.trim():'';
     if(!grade||!group)throw Error('校友名單須包含級別、組別、姓名與電話');
     if(!alumniGroups.includes(group))throw Error('請填寫正確組別');
     if(group==='其他'&&!unitName)throw Error('其他組別請填寫單位名稱');
     return {role:'alumni',name,phone,grade,group,unitName};
    }
    if(member.role==='teacher'&&!unitName)throw Error('師長請填寫單位名稱');
    return {role:member.role,name,phone,grade:'',group:'',unitName};
   });
  }
 }
 out.depositChoice=requiresDeposit(out)?d.depositChoice:'免收保證金';if(requiresDeposit(out)&&!depositChoices.includes(out.depositChoice))throw Error('請選擇保證金處理方式');
 out.sponsor=d.sponsor;out.sponsorPlan=d.sponsor?d.sponsorPlan:'';out.sponsorAmount=0;
 if(d.sponsor){const p=plans.find(p=>p.id===d.sponsorPlan);if(!p)throw Error('請選擇贊助方案');out.sponsorAmount=p.amount??Number(d.sponsorAmount);if(!Number.isSafeInteger(out.sponsorAmount)||out.sponsorAmount<=0)throw Error('贊助金額須為正整數');}
 if(fees(out).total>0&&(!out.remittance||!out.transferDate))throw Error('請填寫匯款資訊');
 if(d.agree!==true)throw Error('請勾選繳費及退款規定確認');out.agree=true;
 return out;
}
export function registrationState(s,now=Date.now()){if(s.opens_at&&now<Date.parse(s.opens_at))return 'upcoming';if(s.closes_at&&now>=Date.parse(s.closes_at))return 'closed';return 'open';}
