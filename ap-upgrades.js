
(function(){
'use strict';
const $=id=>document.getElementById(id);
const safe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayNames=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const cloud=()=>typeof CLOUD!=='undefined'&&CLOUD&&typeof db!=='undefined'&&!!db;
const notify=msg=>{if(typeof toast==='function')toast(msg);};
const fmt=day=>String(day||'').split('-').reverse().join('/');
const HHMM=t=>String(t||'').slice(0,5);
const minutes=t=>{const x=HHMM(t).split(':').map(Number);return x[0]*60+x[1];};
const hhmm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const stamp=a=>new Date(String(a.date)+'T'+HHMM(a.time)+':00-03:00').getTime();
let cfg={max_advance_days:60,max_open_bookings:3,min_notice_minutes:30,slot_step:15};
let workdays=[],closures=[],catalog=[],notificationsEnabled=false;
let catalogReady=false;
window.apScheduleState={date:'',closed:false,openMin:480,closeMin:1200,step:15,minNotice:30,maxDays:60};

async function readOperational(){
  if(!cloud())return;
  const queries=await Promise.all([
    db.from('ap_services').select('id,name,price,duration,active').order('id'),
    db.from('ap_schedule_settings').select('*').eq('id',1).single(),
    db.from('ap_working_hours').select('*').order('weekday'),
    db.from('ap_closures').select('day,reason').order('day')
  ]);
  if(queries.some(q=>q.error))throw Error('Não foi possível carregar serviços e horários.');
  catalog=queries[0].data||[];
  cfg=queries[1].data;
  workdays=queries[2].data||[];
  closures=queries[3].data||[];
  const active=catalog.filter(s=>s.active).map(s=>({id:Number(s.id),name:s.name,price:Number(s.price),duration:Number(s.duration)}));
  // Reaproveita a lista da aplicação; o servidor continua sendo a fonte de preços e duração.
  // O ADM deve continuar capaz de reativar serviços mesmo se todos estiverem inativos.
  services.splice(0,services.length,...active);
  state.services=state.services.map(s=>{
    const fresh=active.find(x=>x.id===s.id);
    return fresh?{id:fresh.id,n:fresh.name,p:fresh.price,duration:fresh.duration}:null;
  }).filter(Boolean);
  catalogReady=active.length>0;
  window.apCatalogReady=catalogReady;
  renderServices();
  document.querySelectorAll('[data-sid]').forEach(el=>
    el.classList.toggle('selected',state.services.some(x=>x.id===Number(el.dataset.sid))));
  const total=state.services.reduce((sum,s)=>sum+s.p,0);
  $('total').textContent=money(total);
  $('durationTotal').textContent=state.services.length?'Duração estimada: '+durationOf(state.services)+' minutos':'Duração estimada';
  paintHours();paintAdmin();refreshBookingLimits();
  if(state.services.length&&state.date)await renderSlots();
}
function refreshBookingLimits(){
  const notice=$('apBookingRules');
  if(notice)notice.textContent='Antecedência mínima: '+cfg.min_notice_minutes+' min. Reservas até '+cfg.max_advance_days+' dias. Máximo de '+cfg.max_open_bookings+' agendamentos futuros por cliente.';
  const date=$('datePick');
  if(date){date.min=dateRecife();const max=new Date(dateRecife()+'T12:00:00-03:00');max.setUTCDate(max.getUTCDate()+Number(cfg.max_advance_days));date.max=dateRecife(max);}
}
function paintHours(){
  const x=$('apShopHours');if(!x)return;
  x.replaceChildren();
  const list=document.createElement('ul');list.style.paddingLeft='20px';
  for(const day of workdays){
    const li=document.createElement('li');
    li.textContent=dayNames[day.weekday]+': '+(day.is_open?HHMM(day.open_time)+' às '+HHMM(day.close_time):'Fechado');
    list.append(li);
  }
  x.append(list);
}
function adminVisible(){return $('adminApp')&&!$('adminApp').classList.contains('hidden');}
function paintAdmin(){
  if(!adminVisible())return;
  const rows=$('apServiceRows');
  if(rows)rows.innerHTML=catalog.map(s=>{
    const id=Number(s.id);
    return '<article class="card ap-editor-row" data-ap-sid="'+id+'">'+
      '<div class="field"><label>Serviço #'+id+'</label><input data-col="name" maxlength="110" value="'+safe(s.name)+'"></div>'+
      '<div class="field"><label>Preço (R$)</label><input data-col="price" type="number" min="0" step="0.01" value="'+Number(s.price)+'"></div>'+
      '<div class="field"><label>Duração (min)</label><input data-col="duration" type="number" min="5" max="480" step="5" value="'+Number(s.duration)+'"></div>'+
      '<label><input data-col="active" type="checkbox" '+(s.active?'checked':'')+'> Ativo</label>'+
      '<button class="ghost" type="button" onclick="apSaveService('+id+')">Salvar serviço</button></article>';
  }).join('');
  const hrs=$('apHoursRows');
  if(hrs)hrs.innerHTML=workdays.map(d=>{
    return '<div class="ap-hour-row" data-ap-day="'+Number(d.weekday)+'">'+
      '<b>'+dayNames[d.weekday]+'</b><label><input data-col="open" type="checkbox" '+(d.is_open?'checked':'')+'> Atende</label>'+
      '<input aria-label="Abertura '+dayNames[d.weekday]+'" data-col="begin" type="time" value="'+HHMM(d.open_time)+'">'+
      '<input aria-label="Fechamento '+dayNames[d.weekday]+'" data-col="finish" type="time" value="'+HHMM(d.close_time)+'">'+
      '<button class="ghost" type="button" onclick="apSaveDay('+Number(d.weekday)+')">Salvar</button></div>';
  }).join('');
  for(const col of ['max_advance_days','max_open_bookings','min_notice_minutes','slot_step']){
    const x=$('apRule_'+col);if(x)x.value=cfg[col];
  }
  const list=$('apClosuresList');
  if(list)list.innerHTML=closures.length?closures.map(x=>
    '<div class="switch"><span>'+fmt(x.day)+' — '+safe(x.reason)+'</span><button class="ghost" onclick="apRemoveClosure(\''+safe(x.day)+'\')">Reabrir dia</button></div>'
  ).join(''):'<p class="muted">Nenhuma data excepcionalmente fechada.</p>';
}
window.apSaveService=async function(id){
  if(!cloud())return notify('Configuração disponível somente no servidor.');
  const el=$('apServiceRows').querySelector('[data-ap-sid="'+id+'"]');
  if(!el)return;
  const get=k=>el.querySelector('[data-col="'+k+'"]');
  const item={name:get('name').value.trim(),price:Number(get('price').value),duration:Number(get('duration').value),active:get('active').checked};
  if(!item.name||item.name.length>110||!Number.isFinite(item.price)||item.price<0||
    !Number.isInteger(item.duration)||item.duration<5||item.duration>480)return notify('Confira nome, preço e duração.');
  const {data,error}=await db.from('ap_services').update(item).eq('id',id).select('id').maybeSingle();
  if(error||!data)return notify('Não foi possível salvar. Entre no ADM e confirme o 2FA.');
  await readOperational();notify('Serviço atualizado.');
};
window.apCreateService=async function(){
  if(!cloud())return;
  const name=$('apNewServiceName').value.trim(),price=Number($('apNewServicePrice').value),duration=Number($('apNewServiceDuration').value);
  if(!name||name.length>110||!Number.isFinite(price)||price<0||
     !Number.isInteger(duration)||duration<5||duration>480)return notify('Preencha um serviço válido.');
  const {data,error}=await db.from('ap_services').insert({name,price,duration,active:true}).select('id').maybeSingle();
  if(error||!data)return notify('Não foi possível cadastrar o serviço. Confirme sua sessão ADM com 2FA.');
  $('apNewServiceName').value='';$('apNewServicePrice').value='';$('apNewServiceDuration').value='30';
  await readOperational();notify('Serviço adicionado ao catálogo.');
};
window.apSaveDay=async function(day){
  if(!cloud())return;
  const e=$('apHoursRows').querySelector('[data-ap-day="'+day+'"]'),get=k=>e.querySelector('[data-col="'+k+'"]');
  const open=get('begin').value,close=get('finish').value;
  if(!open||!close||open>=close)return notify('A hora final deve ser posterior à inicial.');
  const {data,error}=await db.from('ap_working_hours')
    .update({is_open:get('open').checked,open_time:open,close_time:close}).eq('weekday',day).select('weekday').maybeSingle();
  if(error||!data)return notify('Sem permissão para editar os horários. Confirme o 2FA do ADM.');
  await readOperational();notify(dayNames[day]+' atualizado.');
};
window.apSaveRules=async function(){
  if(!cloud())return;
  const next={};
  for(const key of ['max_advance_days','max_open_bookings','min_notice_minutes','slot_step'])
    next[key]=Number($('apRule_'+key).value);
  if(!Number.isInteger(next.max_advance_days)||next.max_advance_days<1||next.max_advance_days>365||
    !Number.isInteger(next.max_open_bookings)||next.max_open_bookings<1||next.max_open_bookings>20||
    !Number.isInteger(next.min_notice_minutes)||next.min_notice_minutes<0||next.min_notice_minutes>10080||
    ![15,30,60].includes(next.slot_step))return notify('Confira os limites informados.');
  const {data,error}=await db.from('ap_schedule_settings').update({...next,updated_at:new Date().toISOString()}).eq('id',1).select('id').maybeSingle();
  if(error||!data)return notify('Não foi possível salvar as regras. Confirme o 2FA.');
  await readOperational();notify('Regras de agendamento atualizadas.');
};
window.apAddClosure=async function(){
  if(!cloud())return;
  const day=$('apCloseDay').value,reason=$('apCloseReason').value.trim()||'Fechado para atendimento';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||reason.length>160)return notify('Informe uma data e motivo válidos.');
  const {error}=await db.from('ap_closures').insert({day,reason});
  if(error)return notify('Não foi possível bloquear o dia: '+error.message);
  await readOperational();notify('Data bloqueada na agenda.');
};
window.apRemoveClosure=async function(day){
  if(!cloud()||!confirm('Reabrir a data '+fmt(day)+' para novos agendamentos?'))return;
  const {error}=await db.from('ap_closures').delete().eq('day',day);
  if(error)return notify('Não foi possível reabrir a data.');
  await readOperational();notify('Data liberada para a agenda.');
};
function browserError(result,error,defaultMessage){
  return (result&&result.error)||(error&&error.message)||defaultMessage;
}
async function invokeBooking(body){
  const {data,error}=await db.functions.invoke('ap-client-booking',{body});
  if(error){
    let message=data&&data.error||'A operação não foi concluída.';
    if(error.context&&typeof error.context.json==='function'){
      const json=await error.context.json().catch(()=>null);
      message=json&&json.error||message;
    }
    throw Error(message);
  }
  if(!data||!data.ok)throw Error(data&&data.error||'O servidor não confirmou a operação.');
  return data;
}
window.apCancelBooking=async function(id){
  if(!cloud()||!confirm('Cancelar este agendamento? O horário ficará livre para outros clientes.'))return;
  try{
    const r=await invokeBooking({action:'cancel',id});
    await loadCloudBookings();
    notify(r.calendar_pending?'Agendamento cancelado. O ADM precisa conferir o Google Agenda.':'Agendamento cancelado.');
  }catch(e){notify(e.message||'Falha ao cancelar.');}
};
let rescheduleId='';
window.apOpenReschedule=async function(id){
  if(!cloud())return;
  const item=appts().find(a=>String(a.id)===String(id));
  if(!item)return notify('Atualize seus agendamentos.');
  rescheduleId=String(id);
  const day=$('apRescheduleDate');day.min=dateRecife();
  const max=new Date(dateRecife()+'T12:00:00-03:00');max.setUTCDate(max.getUTCDate()+Number(cfg.max_advance_days));day.max=dateRecife(max);
  day.value=item.date;
  $('apRescheduleModal').classList.remove('hidden');
  await window.apLoadRescheduleSlots();
};
window.apCloseReschedule=function(){$('apRescheduleModal').classList.add('hidden');rescheduleId='';};
window.apLoadRescheduleSlots=async function(){
  if(!cloud()||!rescheduleId)return;
  const day=$('apRescheduleDate').value,select=$('apRescheduleTime');
  select.replaceChildren();const pending=document.createElement('option');pending.textContent='Consultando horários…';pending.value='';select.add(pending);
  try{
    const a=appts().find(x=>String(x.id)===rescheduleId);if(!a)throw Error('Agendamento não encontrado.');
    const {data,error}=await db.functions.invoke('ap-availability',{body:{date:day,exclude_id:rescheduleId}});
    if(error||!data||!Array.isArray(data.blocked))throw Error(data&&data.error||'Agenda indisponível.');
    select.replaceChildren();
    if(data.closed)throw Error('A barbearia está fechada nesta data.');
    const duration=Number(a.duration)||durationOf(a.services);
    const blocked=data.blocked||[];
    const begin=minutes(data.open_time),end=minutes(data.close_time),step=Number(data.slot_step)||15,lead=Number(data.min_notice_minutes)||30;
    let available=0;
    for(let m=begin;m+duration<=end;m+=step){
      const t=hhmm(m),ts=new Date(day+'T'+t+':00-03:00').getTime();
      if(ts<Date.now()+lead*60000||blocked.some(pair=>m<pair[1]&&pair[0]<m+duration))continue;
      if(a.date===day&&a.time===t)continue;
      const op=document.createElement('option');op.value=t;op.textContent=t;select.add(op);available++;
    }
    $('apRescheduleHint').textContent=available?'Horários disponíveis: '+available:'Nenhum horário disponível. Escolha outra data.';
  }catch(e){
    select.replaceChildren();const op=document.createElement('option');op.value='';op.textContent='Sem disponibilidade';select.add(op);
    $('apRescheduleHint').textContent=e.message||'Falha ao consultar horários.';
  }
};
window.apConfirmReschedule=async function(){
  const id=rescheduleId,date=$('apRescheduleDate').value,time=$('apRescheduleTime').value;
  if(!cloud()||!id||!date||!time)return notify('Escolha uma data e horário livre.');
  const button=$('apRescheduleSubmit');if(button.disabled)return;button.disabled=true;
  try{
    const r=await invokeBooking({action:'reschedule',id,date,time});
    window.apCloseReschedule();
    await loadCloudBookings();
    notify(r.calendar_pending?'Reserva reagendada; sincronização com Google Agenda pendente.':'Reagendamento confirmado.');
  }catch(e){notify(e.message||'Não foi possível reagendar.');await window.apLoadRescheduleSlots();}
  finally{button.disabled=false;}
};
window.apCalendarFile=function(id){
  const a=appts().find(x=>String(x.id)===String(id));if(!a)return notify('Reserva não encontrada.');
  const start=new Date(stamp(a));if(Number.isNaN(start.getTime()))return;
  const end=new Date(start.getTime()+(Number(a.duration)||durationOf(a.services))*60000);
  const utc=x=>x.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const title='Adriano Paulo Barbearia - '+(a.services||[]).map(s=>s.n).join(' + ');
  const escI=x=>String(x).replace(/\\/g,'\\\\').replace(/,/g,'\\,').replace(/;/g,'\\;').replace(/\r?\n/g,'\\n');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Adriano Paulo Barbearia//Agendamento//PT-BR','BEGIN:VEVENT',
    'UID:ap-'+String(a.id)+'@barbearia','DTSTAMP:'+utc(new Date()),'DTSTART:'+utc(start),'DTEND:'+utc(end),
    'SUMMARY:'+escI(title),'DESCRIPTION:'+escI('Atendimento presencial. Confirme eventuais mudanças pelo aplicativo.'),
    'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Seu atendimento na Adriano Paulo Barbearia','TRIGGER:-PT24H','END:VALARM',
    'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Seu atendimento na Adriano Paulo Barbearia','TRIGGER:-PT1H','END:VALARM',
    'END:VEVENT','END:VCALENDAR',''];
  const url=URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='adriano-paulo-agendamento.ics';document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
};
function card(a){
  const active=['Agendado','Confirmado'].includes(a.status);
  const editable=active&&stamp(a)>Date.now()+60*60000;
  const id=String(a.id);
  const actions=editable?'<div class="ap-action-row"><button class="ghost" onclick="apOpenReschedule(\''+safe(id)+'\')">Reagendar</button>'+
    '<button class="ghost" onclick="apCancelBooking(\''+safe(id)+'\')">Cancelar</button>'+
    '<button class="ghost" onclick="apCalendarFile(\''+safe(id)+'\')">Adicionar ao calendário</button></div>':
    active?'<div class="ap-action-row"><button class="ghost" onclick="apCalendarFile(\''+safe(id)+'\')">Adicionar ao calendário</button></div>':'';
  return '<article class="card appt"><div><span class="pill">'+safe(a.status)+'</span>'+
    '<h3>'+fmt(a.date)+' • '+safe(a.time)+'</h3><p class="muted">'+(a.services||[]).map(x=>safe(x.n)).join(' • ')+'</p>'+
    '<small class="muted">Duração: '+Number(a.duration||durationOf(a.services))+' minutos • Pagamento presencial</small>'+actions+
    '</div><b>'+money(a.total)+'</b></article>';
}
const beforeRenderAppointments=window.renderAppointments;
window.renderAppointments=function(){
  if(!cloud())return beforeRenderAppointments();
  const list=appts().filter(a=>a.email===current()).sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
  const open=list.filter(a=>['Agendado','Confirmado'].includes(a.status));
  const history=list.filter(a=>!['Agendado','Confirmado'].includes(a.status));
  $('appointmentList').innerHTML='<h2>Próximos / Pendentes</h2>'+
    (open.length?open.map(card).join(''):'<div class="card muted">Nenhum agendamento pendente.</div>')+
    '<h2 style="margin-top:24px">Histórico</h2>'+
    (history.length?history.map(card).join(''):'<div class="card muted">Nenhum atendimento anterior.</div>');
};
const oldReadBookings=window.loadCloudBookings;
window.loadCloudBookings=async function(...args){const r=await oldReadBookings(...args);checkReminders();return r;};

function noticeStatus(text){
  const x=$('apNotifStatus');if(x)x.textContent=text;
  const toggle=$('notifToggle');
  if(toggle){toggle.classList.toggle('on',notificationsEnabled);toggle.setAttribute('aria-pressed',String(notificationsEnabled));}
}
async function loadNotificationSetting(){
  if(!cloud())return;
  const {data:{user}}=await db.auth.getUser();if(!user)return;
  const {data,error}=await db.from('ap_notification_settings').select('reminders_enabled').eq('user_id',user.id).maybeSingle();
  if(error)return;
  notificationsEnabled=!!data?.reminders_enabled;
  noticeStatus(notificationsEnabled?'Lembretes habilitados. Alertas locais funcionam quando o aplicativo está aberto.':
    'Desativados. Você também pode adicionar cada reserva ao calendário do celular.');
  checkReminders();
}
window.apToggleNotifications=async function(){
  if(!cloud())return notify('Disponível após conectar sua conta.');
  // Safari/iOS exige que a permissão seja solicitada durante o clique do usuário.
  const enabling=!notificationsEnabled;
  let browserPermission='';
  if(enabling&&'Notification' in window){
    try{
      browserPermission=Notification.permission;
      if(browserPermission==='default')browserPermission=await Notification.requestPermission();
    }catch(e){browserPermission='unsupported';}
  }
  const {data:{user}}=await db.auth.getUser();if(!user)return notify('Entre em sua conta para ativar.');
  const {error}=await db.from('ap_notification_settings')
    .upsert({user_id:user.id,reminders_enabled:enabling,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  if(error)return notify('Não foi possível salvar sua preferência.');
  notificationsEnabled=enabling;
  noticeStatus(!enabling?'Lembretes desativados.':
    browserPermission==='granted'?'Lembretes locais ativados enquanto o app estiver aberto. Para avisos com o app fechado, adicione a reserva ao calendário.':
    'Lembretes visuais ativados no aplicativo. O navegador não autorizou notificações do sistema; adicione também ao calendário.');
  if(enabling)checkReminders();
};
async function checkReminders(){
  if(!cloud()||!notificationsEnabled||!cloudUser||!current())return;
  const now=Date.now();
  for(const a of appts().filter(x=>x.email===current()&&['Agendado','Confirmado'].includes(x.status))){
    const remaining=stamp(a)-now;
    if(!Number.isFinite(remaining)||remaining<0||remaining>24*3600000)continue;
    const category=remaining<=3600000?'1h':'24h';
    const key='ap_reminder_v1:'+current()+':'+a.id+':'+category;
    try{if(localStorage.getItem(key))continue;localStorage.setItem(key,'shown');}catch(e){continue;}
    const message='Agendamento '+fmt(a.date)+' às '+a.time+'.';
    if('Notification' in window && Notification.permission==='granted'&&'serviceWorker' in navigator){
      try{const reg=await navigator.serviceWorker.getRegistration();
        if(reg&&reg.showNotification)await reg.showNotification('Adriano Paulo Barbearia',{body:message,icon:'icon-maskable-512.png',tag:key});
        else notify(message);
      }catch(e){notify(message);}
    }else notify('Lembrete: '+message);
  }
}
window.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkReminders();});
window.addEventListener('DOMContentLoaded',()=>{
  // Elimina credenciais de demonstração antigas que não devem permanecer em produção.
  if(typeof CLOUD!=='undefined'&&CLOUD&&typeof PREVIEW!=='undefined'&&!PREVIEW){
    for(const key of ['mh_users','mh_admin','mh_reception','ap_preview_role']){
      try{localStorage.removeItem(key);}catch(e){}
    }
  }
});

window.apShowSession=async function(){
  const x=$('apSessionStatus');if(!x)return;
  if(!cloud()){x.textContent='Modo prévia.';return;}
  const {data:{session},error}=await db.auth.getSession();
  if(error||!session){x.textContent='Nenhuma sessão ativa.';return;}
  const expiry=session.expires_at?new Date(session.expires_at*1000).toLocaleString('pt-BR'):'não informado';
  const {data:aal}=await db.auth.mfa.getAuthenticatorAssuranceLevel();
  x.textContent='Sessão atual autenticada. Expiração do token: '+expiry+'. Proteção: '+(aal?.currentLevel==='aal2'?'2FA validado.':'senha. A conta ADM exige 2FA.')+
    ' Outras sessões não são listadas neste navegador.';
};
window.apLogoutEverywhere=async function(){
  if(!cloud())return;
  if(!confirm('Encerrar TODAS as sessões desta conta Supabase, inclusive em outros dispositivos e aplicativos que compartilhem o login?'))return;
  const {error}=await db.auth.signOut({scope:'global'});
  if(error)return notify('Não foi possível encerrar todas as sessões: '+error.message);
  notify('Solicitação de encerramento feita. Outras sessões podem continuar até os tokens existentes expirarem.');
};
async function loadRequests(){
  if(!cloud())return;
  const {data:{user}}=await db.auth.getUser();if(!user)return;
  const {data,error}=await db.from('ap_data_requests').select('id,request_type,status,created_at')
    .eq('user_id',user.id).order('created_at',{ascending:false}).limit(10);
  if(error)return;
  const x=$('apPrivacyStatus');
  if(x)x.textContent=(data||[]).length?(data||[]).map(r=>
    (r.request_type==='delete_barbershop'?'Eliminação de dados':'Acesso aos dados')+' — '+(r.status==='pending'?'Recebida':r.status==='reviewing'?'Em análise':r.status==='completed'?'Concluída':'Não atendida')+
    ' ('+new Date(r.created_at).toLocaleDateString('pt-BR')+')').join(' | '):
    'Nenhuma solicitação registrada nesta conta.';
}
window.apRequestPrivacy=async function(kind){
  if(!cloud()||!['delete_barbershop','access'].includes(kind))return;
  const question=kind==='delete_barbershop'?'Registrar uma solicitação de eliminação dos dados da Barbearia? Não será feita exclusão automática de contas compartilhadas.':'Solicitar acesso aos dados associados à Barbearia?';
  if(!confirm(question))return;
  const {data:{user}}=await db.auth.getUser();if(!user)return notify('Entre na conta primeiro.');
  const {error}=await db.from('ap_data_requests').insert({user_id:user.id,request_type:kind});
  if(error&&error.code!=='23505')return notify('Não foi possível registrar sua solicitação.');
  notify(error?'Já existe uma solicitação deste tipo em análise.':'Sua solicitação foi registrada para análise.');
  await loadRequests();
};
window.apExportMyData=async function(){
  if(!cloud())return;
  const {data:{user}}=await db.auth.getUser();if(!user)return notify('Sessão expirada.');
  const [profile,appointments]=await Promise.all([
    db.from('ap_profiles').select('*').eq('user_id',user.id).maybeSingle(),
    db.from('ap_appointments').select('booking_date,booking_time,status,duration,service_items,total,created_at')
      .eq('customer_id',user.id).order('created_at',{ascending:false})
  ]);
  if(profile.error||appointments.error)return notify('Não foi possível exportar dados nesta sessão.');
  const content=JSON.stringify({sistema:'Adriano Paulo Barbearia',exportado_em:new Date().toISOString(),
    perfil:profile.data,agendamentos:appointments.data||[]},null,2);
  const blob=new Blob([content],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='meus-dados-barbearia.json';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
};
async function loadStaffRequests(){
  if(!adminVisible()||!cloud())return;
  const {data,error}=await db.from('ap_data_requests')
    .select('id,user_id,request_type,status,created_at').order('created_at',{ascending:false}).limit(30);
  const x=$('apAdminPrivacyRequests');if(!x)return;
  if(error){x.textContent='Solicitações indisponíveis; confirme o 2FA.';return;}
  x.innerHTML=(data||[]).length?data.map(r=>
    '<article class="card"><b>'+safe(r.request_type==='delete_barbershop'?'Pedido de eliminação':'Pedido de acesso')+
    '</b><p class="muted">Solicitação '+safe(r.id.slice(0,8))+' — '+safe(r.status)+
    ' — '+new Date(r.created_at).toLocaleDateString('pt-BR')+'</p>'+
    (r.status==='pending'?'<button class="ghost" onclick="apReviewRequest(\''+safe(r.id)+'\')">Colocar em análise</button>':'')+
    '</article>').join(''):'<p class="muted">Nenhuma solicitação de privacidade.</p>';
}
window.apReviewRequest=async function(id){
  if(!cloud()||!adminVisible())return;
  const {error}=await db.from('ap_data_requests').update({status:'reviewing'}).eq('id',id).eq('status','pending');
  if(error)return notify('Não foi possível atualizar a solicitação.');
  await loadStaffRequests();notify('Solicitação em análise. Não marque como concluída sem tratar os dados.');
};
const baseLoadPlans=window.loadCloudPlans;
if(typeof baseLoadPlans==='function')window.loadCloudPlans=async function(...args){
  const result=await baseLoadPlans(...args);
  try{await readOperational();}catch(e){
    catalogReady=false;window.apCatalogReady=false;
    notify('Catálogo temporariamente indisponível. Novas reservas ficam bloqueadas por segurança.');
    console.warn('ap-operational-config:',e.message);
  }
  return result;
};
const baseLoadData=window.loadCloudData;
if(typeof baseLoadData==='function')window.loadCloudData=async function(...args){
  const result=await baseLoadData(...args);
  await Promise.all([loadNotificationSetting().catch(()=>{}),loadRequests().catch(()=>{})]);
  return result;
};
const baseEnterAdmin=window.enterAdmin;
if(typeof baseEnterAdmin==='function')window.enterAdmin=function(...args){
  const r=baseEnterAdmin(...args);
  readOperational().then(loadStaffRequests).catch(e=>console.warn('ap-admin-catalog:',e.message));
  return r;
};
const baseRenderAdmin=window.renderAdminAll;
if(typeof baseRenderAdmin==='function')window.renderAdminAll=function(...args){
  const r=baseRenderAdmin(...args);paintAdmin();return r;
};
const baseGo=window.go;
if(typeof baseGo==='function')window.go=function(...args){
  const r=baseGo(...args);
  if(args[0]==='profile'){
    window.apShowSession().catch(()=>{});
    loadNotificationSetting().catch(()=>{});
    loadRequests().catch(()=>{});
  }
  return r;
};
})();
