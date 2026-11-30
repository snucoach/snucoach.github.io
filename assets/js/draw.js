/* 첫 화면 영상: 쪽을 열 때 소리 없이 한 번만. <head> 에서 defer 없이 부른다(마지막 그림이 먼저 번쩍 보이지 않게).
   이 파일이 없거나, 움직임 줄이기를 켰거나, 영상을 틀 수 없으면 마지막 그림이 보인다(그때는 영상을 받지 않는다).
   .done = 영상이 끝나 같은 자리의 그림으로 서서히 바뀌고 나무에 바람 · .end = 영상을 못 틀어서 마지막 그림(다 바뀌면 .off = 영상을 치움)
   .set = 그림이 다 나타남(다시 서서히 나타나지 않게) · .nobase = 바탕 그림을 못 받음(나무만 떠 있지 않게 함께 숨긴다) */
(() => {
  const root = document.documentElement, calm = matchMedia("(prefers-reduced-motion: reduce)"), probe = document.createElement("video");
  const able = !calm.matches && !!probe.canPlayType && !!probe.canPlayType('video/mp4; codecs="avc1.640028"');
  if (able) root.classList.add("dv-on");

  // 그림 한 장이 화면에 그릴 준비가 됐나(true) 못 받았나(false). 응답이 없으면 답하지 않는다
  const arrive = i => new Promise(done => {
    const fin = () => {
      if (!i.naturalWidth) { i.style.display = "none"; return done(false); }      // 「깨진 그림」 표시를 숨긴다
      Promise.race([i.decode ? i.decode().catch(() => {}) : null, new Promise(r => setTimeout(r, 500))]).then(() => done(true));   // decode 가 답하지 않는 브라우저를 위해 0.5초까지만
    };
    if (i.complete) fin();
    else ["load", "error"].forEach(e => i.addEventListener(e, fin, { once: true }));
  });

  function start(s) {
    const v = s.querySelector("video"), run = s.dvRun = (s.dvRun || 0) + 1, mine = () => s.dvRun === run;
    let last = -1, mark = performance.now(), asked = mark;
    const end = () => {
      if (!mine()) return;
      const now = ++s.dvRun, same = () => s.dvRun === now;
      v.pause();
      const show = () => {
        if (!same() || s.classList.contains("end")) return;
        s.classList.remove("done");
        s.classList.add("end");
        setTimeout(() => { if (same()) { s.classList.add("off", "set"); v.onerror = null; v.removeAttribute("src"); v.load(); } }, 700);
      };
      // 세 장이 다 오면 바로 바꾼다. 나무가 늦으면 1.5초까지만 기다리고, 바탕이 온 대로 바꾼다(늦은 나무는 도착하면 나타난다). 바탕을 못 받으면 영상에 나온 데까지 그대로 둔다
      const base = s.dvPics[0].then(ok => ok || new Promise(() => {}));
      Promise.all([base, ...s.dvPics]).then(show);
      Promise.all([base, new Promise(r => setTimeout(r, 1500))]).then(show);
    };
    s.dvEnd = end;
    s.classList.remove("done", "end", "off", "set");
    v.muted = true;
    v.onerror = end;
    if (v.getAttribute("src")) v.currentTime = 0; else v.src = v.dataset.src;
    const play = () => { const p = v.play(); if (p) p.catch(e => { if (e.name !== "AbortError") end(); }); };
    play();
    requestAnimationFrame(function tick(now) {
      if (!mine()) return;
      if (document.hidden || v.currentTime !== last) { last = v.currentTime; mark = now; }
      else if (!v.ended && now - mark > 2500) return end();                      // 2.5초 동안 나아가지 않으면(느린 연결 · 막힘) 마지막 그림
      if (!document.hidden && v.paused && !v.ended && now - asked > 500) { asked = now; play(); }   // 다른 앱에 다녀와 멈췄을 때
      if (v.ended && v.currentTime > 0) return void Promise.all(s.dvPics).then(ok => {
        if (!mine() || ok.includes(false)) return;
        s.classList.add("done");
        setTimeout(() => { if (mine()) s.classList.add("set"); }, 700);
      });   // 그림이 하나라도 없으면 영상의 마지막 장면에 그대로 둔다
      requestAnimationFrame(tick);
    });
  }

  if (able && calm.addEventListener) calm.addEventListener("change", () => { if (calm.matches) document.querySelectorAll(".dv").forEach(s => s.dvEnd && !s.classList.contains("done") && s.dvEnd()); });
  // 다른 스크립트(defer)가 늦거나 멈춰도 기다리지 않게, 영상 칸이 읽히는 대로 바로 시작한다
  const look = () => document.querySelectorAll(".dv").forEach(s => {
    if (!s.querySelector(".dv-r")) return;                                       // 칸이 아직 다 읽히지 않음
    if (!s.dvPics) {
      s.dvPics = [...s.querySelectorAll("img")].map(arrive);                     // 첫째 = 바탕(.dv-b)
      s.dvPics[0].then(ok => { if (!ok) s.classList.add("nobase"); });
      if (able) s.addEventListener("dv:again", () => start(s));                  
    }
    if (able && !s.dvRun && s.offsetParent) start(s);
  });
  requestAnimationFrame(function poll() { look(); if (document.readyState === "loading") requestAnimationFrame(poll); });
  document.addEventListener("DOMContentLoaded", look);
})();
