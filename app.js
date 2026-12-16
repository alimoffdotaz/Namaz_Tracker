import { FaceDetector, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const video=document.querySelector("#camera");
const canvas=document.querySelector("#overlay");
const ctx=canvas.getContext("2d");
const startBtn=document.querySelector("#startBtn");
const stopBtn=document.querySelector("#stopBtn");
const clearBtn=document.querySelector("#clearLogBtn");
const liveTag=document.querySelector("#liveTag");
const cameraHelp=document.querySelector("#cameraHelp");
const faceStatus=document.querySelector("#faceStatus");
const faceDetail=document.querySelector("#faceDetail");
const motionStatus=document.querySelector("#motionStatus");
const motionDetail=document.querySelector("#motionDetail");
const eventList=document.querySelector("#eventList");

let stream=null, detector=null, rafId=null, lastVideoTime=-1;
let wasVisible=false, previous=null, eventNumber=0, trail=[], missedFrames=0, trackStats=null;
const MAX_TRAIL=24;
// Краткие пропуски детектора сглаживаются по числу кадров, а не по времени намаза.
const MAX_MISSED_FRAMES=12;

function setText(el,value){el.textContent=value;}
function resizeCanvas(){
  const w=video.videoWidth||640,h=video.videoHeight||480;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
}
function addEvent(label,detail){
  eventNumber++;
  const item=document.createElement("li");
  const title=document.createElement("strong");
  title.textContent=eventNumber+". "+label;
  const desc=document.createElement("span");
  desc.textContent=detail;
  item.append(title,desc);
  eventList.prepend(item);
  while(eventList.children.length>30) eventList.lastElementChild.remove();
  setText(motionStatus,label);
  setText(motionDetail,detail);
}
function clearTrail(){trail=[];previous=null;wasVisible=false;missedFrames=0;trackStats=null;eventNumber=0;eventList.replaceChildren();setText(motionStatus,"Ожидание движения");setText(motionDetail,"События появятся после обнаружения лица");}
function draw(detection){
  resizeCanvas();
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(!detection)return;
  const b=detection.boundingBox;
  const x=b.originX,y=b.originY,w=b.width,h=b.height;
  ctx.strokeStyle="#7de2a5";ctx.lineWidth=Math.max(3,canvas.width/220);
  ctx.strokeRect(x,y,w,h);
  ctx.fillStyle="#7de2a5";
  ctx.beginPath();ctx.arc(x+w/2,y+h/2,5,0,Math.PI*2);ctx.fill();
  if(trail.length>1){
    ctx.strokeStyle="#f2c477";ctx.lineWidth=Math.max(2,canvas.width/320);
    ctx.beginPath();trail.forEach((p,i)=>{const px=p.x*canvas.width,py=p.y*canvas.height;if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);});ctx.stroke();
  }
}
function updateDetection(detection){
  if(!detection){
    if(wasVisible){
      missedFrames++;
      draw(null);
      if(missedFrames<=MAX_MISSED_FRAMES){
        setText(faceStatus,"Кратковременная потеря сигнала");
        setText(faceDetail,"Пропуск кадра "+missedFrames+" из "+MAX_MISSED_FRAMES+"; траектория сохранена");
        return;
      }
      if(trackStats){
        addEvent("Траектория лица",
          "Начало X "+trackStats.start.xPct+"%, Y "+trackStats.start.yPct+"%, размер "+trackStats.start.sizePct+"%; "+
          "конец X "+previous.xPct+"%, Y "+previous.yPct+"%, размер "+previous.sizePct+"%; "+
          "диапазон X "+trackStats.minX+"–"+trackStats.maxX+"%, Y "+trackStats.minY+"–"+trackStats.maxY+"%; "+
          "размер лица "+trackStats.minSize+"–"+trackStats.maxSize+"%; измерений "+trackStats.samples+".");
      }
      addEvent("Лицо исчезло","Последняя область: "+previous.xPct+"% по X, "+previous.yPct+"% по Y; размер "+previous.sizePct+"% ширины кадра.");
    }
    wasVisible=false;previous=null;missedFrames=0;trackStats=null;trail=[];setText(faceStatus,"Лицо не обнаружено");setText(faceDetail,"В кадре нет распознанного лица");draw(null);return;
  }
  // Если лицо снова найдено до порога, продолжаем прежнюю траекторию без ложного события «появилось».
  missedFrames=0;
  const b=detection.boundingBox;
  const x=(b.originX+b.width/2)/canvas.width;
  const y=(b.originY+b.height/2)/canvas.height;
  const size=b.width/canvas.width;
  const score=detection.categories?.[0]?.score;
  const now={x,y,size,xPct:Math.round(x*100),yPct:Math.round(y*100),sizePct:Math.round(size*100)};
  if(!wasVisible){
    addEvent("Лицо появилось","X "+now.xPct+"%, Y "+now.yPct+"%, размер "+now.sizePct+"% ширины кадра.");
    trackStats={start:now,minX:now.xPct,maxX:now.xPct,minY:now.yPct,maxY:now.yPct,minSize:now.sizePct,maxSize:now.sizePct,samples:1};
  } else if(previous){
    const dx=now.x-previous.x,dy=now.y-previous.y,ds=now.size-previous.size;
    const direction=(Math.abs(dx)+Math.abs(dy)<.008)?"почти без смещения":(Math.abs(dy)>=Math.abs(dx)?(dy<0?"движение вверх":"движение вниз"):(dx<0?"движение влево":"движение вправо"));
    setText(motionStatus,direction);
    setText(motionDetail,"ΔY "+(dy*100).toFixed(1)+" п.п.; изменение размера "+(ds*100).toFixed(1)+" п.п.");
  }
  if(trackStats){
    trackStats.minX=Math.min(trackStats.minX,now.xPct);trackStats.maxX=Math.max(trackStats.maxX,now.xPct);
    trackStats.minY=Math.min(trackStats.minY,now.yPct);trackStats.maxY=Math.max(trackStats.maxY,now.yPct);
    trackStats.minSize=Math.min(trackStats.minSize,now.sizePct);trackStats.maxSize=Math.max(trackStats.maxSize,now.sizePct);
    trackStats.samples++;
  }
  wasVisible=true;previous=now;
  trail.push({x,y});if(trail.length>MAX_TRAIL)trail.shift();
  setText(faceStatus,"Лицо обнаружено");
  setText(faceDetail,"X "+now.xPct+"% · Y "+now.yPct+"% · ширина "+now.sizePct+"% кадра"+(score!=null?" · уверенность "+Math.round(score*100)+"%":""));
  draw(detection);
}
function updateFrame(){
  if(!detector||video.readyState<2){rafId=requestAnimationFrame(updateFrame);return;}
  if(video.currentTime!==lastVideoTime){
    lastVideoTime=video.currentTime;
    try{
      const result=detector.detectForVideo(video,performance.now());
      const detections=result.detections||[];
      updateDetection(detections.length?detections[0]:null);
    }catch(err){console.error(err);setText(faceStatus,"Ошибка анализа");setText(faceDetail,err.message||"Не удалось обработать кадр");}
  }
  rafId=requestAnimationFrame(updateFrame);
}
async function startCamera(){
  startBtn.disabled=true;startBtn.textContent="Запрашиваем разрешение…";cameraHelp.hidden=true;cameraHelp.textContent="";
  try{
    if(!window.isSecureContext)throw new Error("Открой приложение по защищённому адресу HTTPS.");
    if(!navigator.mediaDevices?.getUserMedia)throw new Error("Браузер не предоставляет доступ к камере. Открой ссылку в Safari.");
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:"user",width:{ideal:1280},height:{ideal:720}}});
    video.srcObject=stream;await video.play();
    // Блок-заглушка удалён из HTML; над видео остаётся только статус работы.
    liveTag.textContent="ВИДЕО АКТИВНО · АНАЛИЗ ЗАГРУЖАЕТСЯ";liveTag.style.display="block";
    startBtn.textContent="Камера включена · загружаем анализ";stopBtn.disabled=false;
    // Камера уже запущена. Ошибка загрузки модели не должна останавливать видеопоток.
    try{
      const vision=await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
      const modelAssetPath="https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
      try{
        detector=await FaceDetector.createFromOptions(vision,{baseOptions:{modelAssetPath,delegate:"GPU"},runningMode:"VIDEO",minDetectionConfidence:.45,minSuppressionThreshold:.3});
      }catch(gpuError){
        console.warn("GPU недоступен, пробуем CPU",gpuError);
        detector=await FaceDetector.createFromOptions(vision,{baseOptions:{modelAssetPath,delegate:"CPU"},runningMode:"VIDEO",minDetectionConfidence:.45,minSuppressionThreshold:.3});
      }
      liveTag.textContent="КАМЕРА И АНАЛИЗ АКТИВНЫ";setText(faceStatus,"Анализ активен");startBtn.textContent="Камера включена";stopBtn.disabled=false;clearTrail();updateFrame();
    }catch(modelError){
      console.error("Камера работает, но модель анализа не загрузилась",modelError);
      liveTag.textContent="ВИДЕО АКТИВНО · НЕТ АНАЛИЗА";
      setText(faceStatus,"Камера работает");setText(faceDetail,"Не удалось загрузить распознавание: "+(modelError.message||"ошибка модели"));
      startBtn.textContent="Камера включена · анализ недоступен";stopBtn.disabled=false;
    }
  }catch(err){
    console.error(err);
    if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}video.srcObject=null;
    startBtn.disabled=false;startBtn.textContent="Повторить запуск";stopBtn.disabled=true;
    let msg=err?.message||"Не удалось запустить камеру.";
    if(err?.name==="NotAllowedError"||err?.name==="SecurityError"){
      msg="Доступ к камере запрещён или заблокирован.";
      cameraHelp.innerHTML="<strong>Как разрешить камеру на iPhone:</strong><ol><li>В Safari нажми aA слева от адреса сайта.</li><li>Настройки веб-сайта → Камера → Разрешить.</li><li>Обнови страницу и повтори запуск.</li></ol>";
      cameraHelp.hidden=false;
    }
    setText(faceStatus,"Ошибка запуска камеры");setText(faceDetail,msg);
  }
}
function stopCamera(){
  if(rafId)cancelAnimationFrame(rafId);rafId=null;
  if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;
  if(detector){detector.close();detector=null;}
  if(canvas.width&&canvas.height)ctx.clearRect(0,0,canvas.width,canvas.height);
  liveTag.textContent="КАМЕРА ВЫКЛЮЧЕНА";
  startBtn.disabled=false;startBtn.textContent="Разрешить доступ и включить камеру";stopBtn.disabled=true;
  setText(faceStatus,"Ожидание");setText(faceDetail,"Включи камеру для проверки");clearTrail();
}
startBtn.addEventListener("click",startCamera);stopBtn.addEventListener("click",stopCamera);clearBtn.addEventListener("click",clearTrail);
window.addEventListener("pagehide",stopCamera);
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));
