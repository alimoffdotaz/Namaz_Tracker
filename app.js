import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const video = document.querySelector("#camera");
const canvas = document.querySelector("#overlay");
const ctx = canvas.getContext("2d");
const startBtn = document.querySelector("#startBtn");
const stopBtn = document.querySelector("#stopBtn");
const placeholder = document.querySelector("#placeholder");
const liveTag = document.querySelector("#liveTag");
const cameraHelp = document.querySelector("#cameraHelp");
const bodyStatus = document.querySelector("#bodyStatus");
const bodyDetail = document.querySelector("#bodyDetail");
const poseStatus = document.querySelector("#poseStatus");
const poseDetail = document.querySelector("#poseDetail");
const viewStatus = document.querySelector("#viewStatus");
const viewDetail = document.querySelector("#viewDetail");

let stream = null;
let landmarker = null;
let rafId = null;
let lastVideoTime = -1;
let lastPoseName = "";
let poseSince = 0;

const CONNECTIONS = [
  [11,12],[11,13],[13,15],[12,14],[14,16],
  [11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],
  [27,31],[28,32]
];

function setMessage(el, value, detailEl, detail) {
  el.textContent = value;
  if (detailEl) detailEl.textContent = detail;
}

function resizeCanvas() {
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function drawPose(landmarks) {
  resizeCanvas();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const point = p => ({x:p.x*canvas.width,y:p.y*canvas.height});
  ctx.lineWidth = Math.max(2, canvas.width/240);
  ctx.strokeStyle = "#7de2a5";
  for (const [a,b] of CONNECTIONS) {
    const pa=landmarks[a], pb=landmarks[b];
    if (!pa || !pb || (pa.visibility ?? 1)<.35 || (pb.visibility ?? 1)<.35) continue;
    const A=point(pa), B=point(pb);
    ctx.beginPath();ctx.moveTo(A.x,A.y);ctx.lineTo(B.x,B.y);ctx.stroke();
  }
  for (const p of landmarks) {
    if ((p.visibility ?? 1)<.35) continue;
    const P=point(p);
    ctx.beginPath();ctx.arc(P.x,P.y,Math.max(3,canvas.width/150),0,Math.PI*2);
    ctx.fillStyle="#f5d58a";ctx.fill();
  }
}

function avgVisibility(lm, ids) {
  return ids.reduce((s,i)=>s+(lm[i]?.visibility ?? 0),0)/ids.length;
}

function angleFromVertical(a,b) {
  const dx=b.x-a.x, dy=b.y-a.y;
  return Math.abs(Math.atan2(dx, dy)*180/Math.PI);
}

function classifyPose(lm) {
  const ids=[11,12,23,24,25,26,27,28];
  const visibility=avgVisibility(lm,ids);
  if (visibility < .42) return {name:"Не всё тело видно",confidence:visibility,good:false};

  const shoulder={x:(lm[11].x+lm[12].x)/2,y:(lm[11].y+lm[12].y)/2};
  const hip={x:(lm[23].x+lm[24].x)/2,y:(lm[23].y+lm[24].y)/2};
  const knee={x:(lm[25].x+lm[26].x)/2,y:(lm[25].y+lm[26].y)/2};
  const ankle={x:(lm[27].x+lm[28].x)/2,y:(lm[27].y+lm[28].y)/2};
  const torsoAngle=angleFromVertical(shoulder,hip);
  const torsoLength=Math.hypot(shoulder.x-hip.x,shoulder.y-hip.y);
  const hipKnee=Math.hypot(hip.x-knee.x,hip.y-knee.y);
  const kneeAnkle=Math.hypot(knee.x-ankle.x,knee.y-ankle.y);
  const verticalSpan=Math.abs(ankle.y-shoulder.y);

  // Preliminary heuristic only; camera perspective and body orientation affect these labels.
  let name="Положение не определено";
  if (verticalSpan < .20 || (hipKnee < .12 && kneeAnkle < .16)) name="Возможный суджуд / джулус";
  else if (torsoAngle > 48 && torsoLength > .10) name="Возможный руку";
  else if (torsoAngle < 28 && verticalSpan > .22) name="Возможный кыям";
  else if (torsoAngle < 48 && verticalSpan <= .22) name="Возможный джулус";
  return {name,confidence:visibility,good:visibility>.58};
}

function updateFrame() {
  if (!landmarker || video.readyState < 2) {
    rafId=requestAnimationFrame(updateFrame);
    return;
  }
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime=video.currentTime;
    const result=landmarker.detectForVideo(video, performance.now());
    const lm=result.landmarks?.[0];
    if (lm) {
      drawPose(lm);
      const state=classifyPose(lm);
      setMessage(bodyStatus,state.good?"Тело обнаружено":"Частично видно",bodyDetail,
        "Видимость ключевых точек: "+Math.round(state.confidence*100)+"%");
      setMessage(poseStatus,state.name,poseDetail,"Предварительная оценка по положению суставов");
      if (state.good) {
        setMessage(viewStatus,"Обзор найден",viewDetail,"Проверь также руку и оба суджуда");
      } else {
        setMessage(viewStatus,"Недостаточный",viewDetail,"Попробуй изменить положение телефона");
      }
    } else {
      ctx.clearRect(0,0,canvas.width,canvas.height);
      setMessage(bodyStatus,"Не обнаружено",bodyDetail,"Встань в кадре целиком");
      setMessage(poseStatus,"—",poseDetail,"Ключевые точки не найдены");
      setMessage(viewStatus,"Недостаточный",viewDetail,"Сдвинь или наклони телефон");
    }
  }
  rafId=requestAnimationFrame(updateFrame);
}

async function startCamera() {
  startBtn.disabled=true;
  startBtn.textContent="Запрашиваем разрешение…";
  cameraHelp.hidden=true;
  cameraHelp.textContent="";
  try {
    if (!window.isSecureContext) throw new Error("Для доступа к камере открой приложение по защищённому адресу HTTPS.");
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Этот браузер не предоставляет доступ к камере. Открой ссылку в Safari или Chrome.");
    stream=await navigator.mediaDevices.getUserMedia({
      audio:false,
      video:{facingMode:"user",width:{ideal:1280},height:{ideal:720}}
    });
    video.srcObject=stream;
    await video.play();
    const vision=await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
    );
    landmarker=await PoseLandmarker.createFromOptions(vision,{
      baseOptions:{
        modelAssetPath:"https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
        delegate:"GPU"
      },
      runningMode:"VIDEO",
      numPoses:1,
      minPoseDetectionConfidence:.5,
      minPosePresenceConfidence:.5,
      minTrackingConfidence:.5
    });
    placeholder.hidden=true;
    liveTag.textContent="КАМЕРА АКТИВНА";
    startBtn.textContent="Камера включена";
    stopBtn.disabled=false;
    updateFrame();
  } catch (err) {
    console.error(err);
    stopCamera();
    startBtn.disabled=false;
    startBtn.textContent="Повторить запуск";
    let msg=err?.message||"Не удалось запустить камеру.";
    if (err?.name==="NotAllowedError" || err?.name==="SecurityError") {
      msg="Доступ к камере запрещён или ранее заблокирован.";
      cameraHelp.innerHTML="<strong>Как разрешить камеру на iPhone:</strong><ol><li>В Safari нажми <b>aA</b> слева от адреса сайта.</li><li>Открой <b>Настройки веб-сайта</b> → <b>Камера</b> → <b>Разрешить</b>.</li><li>Обнови страницу и снова нажми кнопку разрешения.</li></ol><p>Если пункта нет: открой <b>Настройки iPhone → Приложения → Safari → Камера</b> и разреши доступ. Названия пунктов могут немного отличаться в зависимости от версии iOS.</p>";
      cameraHelp.hidden=false;
    } else if (err?.name==="NotFoundError" || err?.name==="DevicesNotFoundError") {
      msg="Камера не найдена. Проверь, что она доступна и не используется другим приложением.";
    } else if (err?.name==="NotReadableError" || err?.name==="TrackStartError") {
      msg="Камера занята или не может запуститься. Закрой другие приложения, использующие камеру, и повтори попытку.";
    }
    setMessage(bodyStatus,"Ошибка",bodyDetail,msg);
  }
}

function stopCamera() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId=null;
  if (stream) stream.getTracks().forEach(t=>t.stop());
  stream=null;
  video.srcObject=null;
  if (landmarker) { landmarker.close(); landmarker=null; }
  ctx.clearRect(0,0,canvas.width,canvas.height);
  placeholder.hidden=false;
  liveTag.textContent="КАМЕРА ВЫКЛЮЧЕНА";
  startBtn.disabled=false;
  startBtn.textContent="Включить камеру";
  stopBtn.disabled=true;
  setMessage(bodyStatus,"Ожидание",bodyDetail,"Нужен полный силуэт");
  setMessage(poseStatus,"—",poseDetail,"Ожидание камеры");
  setMessage(viewStatus,"Не проверено",viewDetail,"Покажи тело в кадре");
}

startBtn.addEventListener("click",startCamera);
stopBtn.addEventListener("click",stopCamera);
window.addEventListener("pagehide",stopCamera);

if ("serviceWorker" in navigator) {
  window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));
}
