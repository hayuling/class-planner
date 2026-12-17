import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js';
import { getAuth, signInAnonymously, signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js';
import { getDatabase, ref, onValue, push, set, remove, update } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-database.js';

// Firebase 콘솔의 '프로젝트 설정 > 내 앱 > SDK 설정 및 구성'에서 복사해 채워 넣기.
const firebaseConfig = {
  apiKey: "AIzaSyAbEcguZmrwX_GoVIgUCb8FrDOdwJIkOcs",
  authDomain: 'class-planner-f6143.firebaseapp.com',
  databaseURL: 'https://class-planner-f6143-default-rtdb.firebaseio.com',
  projectId: 'class-planner-f6143',
  appId:  "1:403684835739:web:3bbf54579ad0c3aee6e13e"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);
const eventsRef = ref(db, 'schedules');
let events = [];
let ready = false;
let admin = false;
// 화면의 관리자 표시 기준. 실제 저장 권한은 database.rules.json으로 제한합니다.
const ADMIN_UIDS = new Set([
  'yVsFVH4vIBZICv6608ktfhOfiq03', // 기존 개인 관리자
  'jXxyKKewPbNDHs2SMIqcZ9oU8ki2' // 선생님 공동 관리자
]);
// 로그인 별칭은 공개 정보입니다. 비밀번호는 저장하지 않고 Firebase에서 검증합니다.
const LOGIN_ALIASES = new Map([['cbnugot', 'cbnupublic@gmail.com']]);
function isAdminUser(user){return !!user && !user.isAnonymous && ADMIN_UIDS.has(user.uid);}
let unsubscribe = null;
const loginPanel = document.getElementById('login-panel');
const adminControls = document.getElementById('admin-controls');
const authMessage = document.getElementById('auth-message');
const status = document.getElementById('sync-status');
function setStatus(message) { status.textContent = message; }

let weekStart=startOfWeek(new Date());
let monthDate=new Date();
let viewMode='week';
let activePlanner='schedule';
let mealWeekStart=startOfWeek(new Date());
let mealMonthDate=new Date();
let editingId=null;
const gradeSelect=document.getElementById('grade-select');
const classSelect=document.getElementById('class-select');
const eventGrade=document.getElementById('event-grade');
const eventClass=document.getElementById('event-class');
const subjectSearch=document.getElementById('subject-search');
let subjectQuery='';
let selectedGrade='1';
let selectedClass='1';
try {const savedGrade=localStorage.getItem('class-planner-grade');if(/^[1-3]$/.test(savedGrade))selectedGrade=savedGrade;const savedClass=localStorage.getItem('class-planner-class');if(/^[1-6]$/.test(savedClass))selectedClass=savedClass;} catch {}
gradeSelect.value=selectedGrade;
classSelect.value=selectedClass;
eventGrade.value=selectedGrade;
eventClass.value=selectedClass;
function belongsToClass(event){return String(event.classId)===selectedClass&&String(event.gradeId||'1')===selectedGrade;}
function matchesEvent(event){return belongsToClass(event)&&(!subjectQuery||String(event.subject||'').toLowerCase().includes(subjectQuery));}
function updateClassMessage(){document.getElementById('class-message').textContent=`${selectedGrade}학년 ${selectedClass}반 일정을 확인하십시오.`;}
gradeSelect.addEventListener('change',()=>{selectedGrade=gradeSelect.value;resetForm();try{localStorage.setItem('class-planner-grade',selectedGrade);}catch{}updateClassMessage();render();});
classSelect.addEventListener('change',()=>{selectedClass=classSelect.value;resetForm();try{localStorage.setItem('class-planner-class',selectedClass);}catch{}updateClassMessage();render();});
function focusSubjectSchedule(){if(!subjectQuery)return;const matching=events.filter(e=>belongsToClass(e)&&String(e.subject||'').toLowerCase().includes(subjectQuery)).sort((a,b)=>a.date.localeCompare(b.date));const target=matching.find(e=>daysLeft(e.date)>=0)||matching[0];if(!target)return;const targetDate=new Date(`${target.date}T12:00:00`);weekStart=startOfWeek(targetDate);monthDate=new Date(targetDate.getFullYear(),targetDate.getMonth(),1);}
subjectSearch.addEventListener('input',()=>{subjectQuery=subjectSearch.value.trim().toLowerCase();focusSubjectSchedule();render();});
updateClassMessage();
const calendar=document.getElementById('calendar');
const form=document.getElementById('event-form');
const dateInput=document.getElementById('date');
const scheduleKind=document.getElementById('schedule-kind');
const examTypeField=document.getElementById('exam-type-field');
const examType=document.getElementById('exam-type');
const taskLabel=document.getElementById('task-label');
function isExamEvent(event){return event.kind==='exam'&&Boolean(event.examType);}
function scheduleLabel(event){if(!isExamEvent(event))return '수행평가';if(event.examType==='midterm')return '중간고사';if(event.examType==='final')return '기말고사';return `${event.examType}회고사`;}
function scheduleClass(event){return isExamEvent(event)?`event-exam-${event.examType}`:'event-performance';}
function syncExamTypeField(){const isExam=scheduleKind.value==='exam';examTypeField.hidden=!isExam;examType.disabled=!isExam;taskLabel.textContent=isExam?'시험범위':'수행평가명';document.getElementById('task').placeholder=isExam?'예: 교과서 1~3단원':'예: 발표';if(!isExam)examType.value='';}
scheduleKind.addEventListener('change',syncExamTypeField);
syncExamTypeField();
function startOfWeek(date){const d=new Date(date.getFullYear(),date.getMonth(),date.getDate());d.setDate(d.getDate()-(d.getDay()+6)%7);return d;}
function addDays(date,n){const d=new Date(date);d.setDate(d.getDate()+n);return d;}
function iso(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}

function daysLeft(ymd){const today=new Date();const a=Date.UTC(today.getFullYear(),today.getMonth(),today.getDate());const [y,m,d]=ymd.split('-').map(Number);return Math.round((Date.UTC(y,m-1,d)-a)/86400000);}
function renderUpcoming(){const list=document.getElementById('upcoming-list');const summary=document.getElementById('upcoming-summary');const today=iso(new Date());const weekEnd=iso(addDays(startOfWeek(new Date()),6));list.replaceChildren();const upcoming=events.filter(e=>belongsToClass(e)&&e.date>=today&&e.date<=weekEnd).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,4);summary.textContent=upcoming.length?`이번 주 남은 일정 ${upcoming.length}건을 표시합니다.`:'이번 주 남은 일정이 없습니다.';if(!upcoming.length){const empty=document.createElement('p');empty.className='upcoming-empty';empty.textContent='이번 주 남은 일정이 없습니다.';list.append(empty);return;}upcoming.forEach(e=>{const item=document.createElement('article');item.className=`upcoming-item event ${scheduleClass(e)}`;const type=document.createElement('strong');type.textContent=scheduleLabel(e);const detail=document.createElement('span');detail.textContent=`${e.subject} · ${e.task}`;const date=document.createElement('small');const left=daysLeft(e.date);date.textContent=`${e.date} · ${left===0?'D-day':`D-${left}`}`;item.append(type,detail,date);list.append(item);});}
function render(){const isMonth=viewMode==='month';const monthFirst=new Date(monthDate.getFullYear(),monthDate.getMonth(),1);const monthLast=new Date(monthDate.getFullYear(),monthDate.getMonth()+1,0);const first=isMonth?startOfWeek(monthFirst):weekStart;const end=isMonth?addDays(startOfWeek(monthLast),6):addDays(weekStart,6);document.getElementById('range').textContent=isMonth?`${monthDate.getFullYear()}년 ${monthDate.getMonth()+1}월`:`${iso(weekStart)} ~ ${iso(end)}`;document.getElementById('today').textContent=isMonth?'이번 달':'이번 주';const plannerToggle=document.getElementById('planner-toggle');plannerToggle.textContent=isMonth?'Monthly Planner':'Weekly Planner';plannerToggle.setAttribute('aria-label',isMonth?'주간 보기로 전환':'월간 보기로 전환');calendar.classList.toggle('month-view',isMonth);calendar.replaceChildren();const names=['월','화','수','목','금','토','일'];const count=isMonth?Math.round((end-first)/86400000)+1:7;for(let i=0;i<count;i++){const day=addDays(first,i);const date=iso(day);const box=document.createElement('div');box.className='day';if(date===iso(new Date()))box.classList.add('is-today');if(isMonth && day.getMonth()!==monthDate.getMonth())box.classList.add('outside-month');const heading=document.createElement('div');heading.className='day-head';heading.textContent=`${names[i % 7]} ${day.getMonth()+1}/${day.getDate()}`;box.append(heading);events.filter(e=>matchesEvent(e)&&e.date===date).forEach(e=>{const item=document.createElement('div');item.className=`event ${scheduleClass(e)}`;const subject=document.createElement('strong');subject.textContent=scheduleLabel(e);const task=document.createElement('span');task.textContent=`${e.subject} · ${e.task}`;const remaining=document.createElement('small');const left=daysLeft(e.date);remaining.textContent=left===0?'D-day':left>0?`D-${left}`:`D+${-left}`;const controls=document.createElement('div');controls.className='controls';const edit=document.createElement('button');edit.textContent='수정';edit.onclick=()=>{editingId=e.id;eventGrade.value=/^[1-3]$/.test(String(e.gradeId))?String(e.gradeId):'1';eventClass.value=/^[1-6]$/.test(String(e.classId))?String(e.classId):'';scheduleKind.value=isExamEvent(e)?'exam':'performance';examType.value=isExamEvent(e)?String(e.examType):'';syncExamTypeField();document.getElementById('subject').value=e.subject;document.getElementById('task').value=e.task;dateInput.value=e.date;document.getElementById('form-title').textContent='평가 일정 수정';document.getElementById('cancel').hidden=false;form.scrollIntoView({behavior:'smooth'});};const del=document.createElement('button');del.textContent='삭제';del.onclick=async()=>{if(!confirm('선택한 일정을 삭제하시겠습니까?'))return;try{await remove(ref(db,`schedules/${e.id}`));}catch(err){alert('일정을 삭제하지 못했습니다. 관리자 권한 또는 연결 상태를 확인하십시오. '+err.message);}};if(admin)controls.append(edit,del);item.append(subject,task,remaining);if(admin)item.append(controls);box.append(item);});calendar.append(box);}renderUpcoming();}
form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(!admin){alert('관리자 로그인 후 이용하십시오.');return;}
  if(!ready){alert('데이터베이스 연결 중입니다. 잠시 후 다시 시도하십시오.');return;}
  const subject=document.getElementById('subject').value.trim();
  const task=document.getElementById('task').value.trim();
  const date=dateInput.value;
  const gradeId=eventGrade.value;
  const classId=eventClass.value;
  const kind=scheduleKind.value;
  const selectedExamType=examType.value;
  if(!/^[1-3]$/.test(gradeId)||!/^[1-6]$/.test(classId))return;
  if(kind==='exam'&&!['midterm','final'].includes(selectedExamType)){alert('정기고사 종류를 선택하십시오.');return;}
  if(!subject||!task||!date)return;
  const schedule={subject,task,date,gradeId,classId,kind,examType:kind==='exam'?selectedExamType:null};
  try {
    if(editingId){await update(ref(db,`schedules/${editingId}`),schedule);}
    else {await set(push(eventsRef),schedule);}
    selectedGrade=gradeId;selectedClass=classId;gradeSelect.value=gradeId;classSelect.value=classId;updateClassMessage();
    try{localStorage.setItem('class-planner-grade',gradeId);localStorage.setItem('class-planner-class',classId);}catch{}
    resetForm();const savedDate=new Date(`${date}T12:00:00`);weekStart=startOfWeek(savedDate);monthDate=new Date(savedDate.getFullYear(),savedDate.getMonth(),1);render();
  } catch(err){alert('일정을 저장하지 못했습니다. 관리자 권한 또는 보안 규칙을 확인하십시오. '+err.message);}
});
function resetForm(){form.reset();eventGrade.value=selectedGrade;eventClass.value=selectedClass;scheduleKind.value='performance';examType.value='';syncExamTypeField();dateInput.value=iso(new Date());editingId=null;document.getElementById('form-title').textContent='평가 일정 추가';document.getElementById('cancel').hidden=true;}
document.getElementById('cancel').onclick=resetForm;
document.getElementById('prev').onclick=()=>{if(viewMode==='month')monthDate=new Date(monthDate.getFullYear(),monthDate.getMonth()-1,1);else weekStart=addDays(weekStart,-7);render();};
document.getElementById('next').onclick=()=>{if(viewMode==='month')monthDate=new Date(monthDate.getFullYear(),monthDate.getMonth()+1,1);else weekStart=addDays(weekStart,7);render();};
document.getElementById('today').onclick=()=>{weekStart=startOfWeek(new Date());monthDate=new Date();render();};
document.getElementById('planner-toggle').onclick=()=>{viewMode=viewMode==='week'?'month':'week';if(activePlanner==='meal')renderMeal();else render();};
dateInput.value=iso(new Date());render();
onAuthStateChanged(auth, user => {
  admin=isAdminUser(user);
  ready=false;events=[];
  loginPanel.hidden=admin;adminControls.hidden=!admin;
  resetForm();render();
  if(unsubscribe){unsubscribe();unsubscribe=null;}
  if(!user){ready=false;setStatus('로그인 정보를 확인하고 있습니다.');return;}
  setStatus('일정을 불러오고 있습니다.');
  unsubscribe=onValue(eventsRef, snapshot => {
    const data=snapshot.val()||{};
    events=Object.entries(data).map(([id,value])=>({id,...value}));
    ready=true;setStatus('공용 일정이 연결되었습니다.');render();
  }, err=>{ready=false;events=[];setStatus('일정을 불러오지 못했습니다: '+err.message);render();});
});
document.getElementById('admin-login').addEventListener('submit', async e=>{
  e.preventDefault();
  const identifier=document.getElementById('admin-identifier').value.trim();
  const passwordInput=document.getElementById('admin-password');
  const email=LOGIN_ALIASES.get(identifier) || (identifier.includes('@')?identifier:null);
  if(!email){passwordInput.value='';authMessage.textContent='로그인에 실패했습니다. 입력 정보를 확인하십시오.';return;}
  const loginButton=e.currentTarget.querySelector('button[type="submit"]');
  loginButton.disabled=true;
  authMessage.textContent='로그인 정보를 확인하고 있습니다.';
  try {
    const credential=await signInWithEmailAndPassword(auth,email,passwordInput.value);
    if(!isAdminUser(credential.user)){
      await signOut(auth);
      await signInAnonymously(auth);
      authMessage.textContent='일정 관리 권한이 없습니다.';
      return;
    }
    authMessage.textContent='관리자 로그인이 확인되었습니다.';
  } catch(err){
    authMessage.textContent='로그인에 실패했습니다. 입력 정보를 확인하십시오.';
  } finally {
    passwordInput.value='';
    loginButton.disabled=false;
  }
});
document.getElementById('logout').onclick=async()=>{await signOut(auth);await signInAnonymously(auth);};
if(!auth.currentUser)signInAnonymously(auth).catch(err=>setStatus('로그인에 실패했습니다: '+err.message));

const MEAL_API_URL='https://class-planner-meal.ohayul94.workers.dev';
const mealCache=new Map();
function mealYmd(date){return String(date.getFullYear())+String(date.getMonth()+1).padStart(2,'0')+String(date.getDate()).padStart(2,'0');}
function setPlanner(type){activePlanner=type;const schedule=type==='schedule';document.getElementById('schedule-view').hidden=!schedule;document.getElementById('meal-view').hidden=schedule;const scheduleButton=document.getElementById('schedule-view-button');const mealButton=document.getElementById('meal-view-button');scheduleButton.classList.toggle('is-active',schedule);mealButton.classList.toggle('is-active',!schedule);scheduleButton.setAttribute('aria-selected',String(schedule));mealButton.setAttribute('aria-selected',String(!schedule));if(schedule)render();else renderMeal();}
function fetchMeal(date,kind){const key=kind+':'+mealYmd(date);if(mealCache.has(key))return;mealCache.set(key,{loading:true});fetch(MEAL_API_URL+'?date='+mealYmd(date)+'&type='+kind).then(response=>response.json().then(data=>({response,data}))).then(({response,data})=>{if(!response.ok||data.error)throw new Error(data.error||'급식 조회 실패');mealCache.set(key,{menu:data.menu||[],mealType:data.mealType||'',message:data.message||''});}).catch(()=>mealCache.set(key,{menu:[],message:'급식 정보를 불러오지 못했습니다.'})).finally(()=>{if(activePlanner==='meal')renderMeal();});}
function renderMealGrid(contentId,kind,first,end,isMonth){const content=document.getElementById(contentId);content.classList.toggle('month-view',isMonth);content.replaceChildren();const names=['월','화','수','목','금','토','일'];const count=isMonth?Math.round((end-first)/86400000)+1:7;for(let i=0;i<count;i++){const day=addDays(first,i);const box=document.createElement('div');box.className='meal-day';if(mealYmd(day)===mealYmd(new Date()))box.classList.add('is-today');if(isMonth&&day.getMonth()!==mealMonthDate.getMonth())box.classList.add('outside-month');const heading=document.createElement('div');heading.className='meal-day-head';heading.textContent=names[i%7]+' '+(day.getMonth()+1)+'/'+day.getDate();const data=mealCache.get(kind+':'+mealYmd(day));if(!data){fetchMeal(day,kind);const loading=document.createElement('p');loading.className='meal-loading';loading.textContent='불러오는 중';box.append(heading,loading);}else if(data.loading){const loading=document.createElement('p');loading.className='meal-loading';loading.textContent='불러오는 중';box.append(heading,loading);}else if(!data.menu.length){const empty=document.createElement('p');empty.className='meal-empty';empty.textContent=data.message||'등록된 급식 없음';box.append(heading,empty);}else{const type=document.createElement('strong');type.className='meal-type';type.textContent=data.mealType||(kind==='dinner'?'석식':'중식');const list=document.createElement('ul');list.className='meal-items';data.menu.forEach(item=>{const li=document.createElement('li');li.textContent=item;list.append(li);});box.append(heading,type,list);}content.append(box);}}
function renderMeal(){const isMonth=viewMode==='month';const monthFirst=new Date(mealMonthDate.getFullYear(),mealMonthDate.getMonth(),1);const monthLast=new Date(mealMonthDate.getFullYear(),mealMonthDate.getMonth()+1,0);const first=isMonth?startOfWeek(monthFirst):mealWeekStart;const end=isMonth?addDays(startOfWeek(monthLast),6):addDays(mealWeekStart,6);document.getElementById('meal-range').textContent=isMonth?String(mealMonthDate.getFullYear())+'년 '+String(mealMonthDate.getMonth()+1)+'월':iso(mealWeekStart)+' ~ '+iso(end);document.getElementById('meal-today').textContent=isMonth?'이번 달':'이번 주';const toggle=document.getElementById('planner-toggle');toggle.textContent=isMonth?'Monthly Planner':'Weekly Planner';toggle.setAttribute('aria-label',isMonth?'주간 보기로 전환':'월간 보기로 전환');document.getElementById('meal-summary').textContent=isMonth?'한 달 중식':'이번 주 중식';document.getElementById('dinner-summary').textContent=isMonth?'한 달 석식':'이번 주 석식';renderMealGrid('meal-content','lunch',first,end,isMonth);renderMealGrid('dinner-content','dinner',first,end,isMonth);}
document.getElementById('schedule-view-button').addEventListener('click',()=>setPlanner('schedule'));
document.getElementById('meal-view-button').addEventListener('click',()=>setPlanner('meal'));
document.getElementById('meal-prev').addEventListener('click',()=>{if(viewMode==='month')mealMonthDate=new Date(mealMonthDate.getFullYear(),mealMonthDate.getMonth()-1,1);else mealWeekStart=addDays(mealWeekStart,-7);renderMeal();});
document.getElementById('meal-next').addEventListener('click',()=>{if(viewMode==='month')mealMonthDate=new Date(mealMonthDate.getFullYear(),mealMonthDate.getMonth()+1,1);else mealWeekStart=addDays(mealWeekStart,7);renderMeal();});
document.getElementById('meal-today').addEventListener('click',()=>{mealWeekStart=startOfWeek(new Date());mealMonthDate=new Date();renderMeal();});

const mikuEasterEgg=document.getElementById('miku-easter-egg');
if(mikuEasterEgg){
  const playMikuEasterEgg=()=>{
    mikuEasterEgg.classList.remove('is-dancing');
    void mikuEasterEgg.offsetWidth;
    mikuEasterEgg.classList.add('is-dancing');
  };
  mikuEasterEgg.addEventListener('click',playMikuEasterEgg);
  mikuEasterEgg.addEventListener('animationend',event=>{if(event.animationName==='miku-dance')mikuEasterEgg.classList.remove('is-dancing');});
}
