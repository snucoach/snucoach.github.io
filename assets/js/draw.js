/* 첫 화면 영상: 쪽을 열 때 소리 없이 한 번만. <head> 에서 defer 없이 부른다(마지막 그림이 먼저 번쩍 보이지 않게).
   이 파일이 없거나, 움직임 줄이기를 켰거나, 영상을 틀 수 없으면 마지막 그림이 보인다(그때는 영상을 받지 않는다).
   .done = 영상이 끝나 같은 자리의 그림으로 서서히 바뀌고 나무에 바람 · .end = 영상을 못 틀어서 마지막 그림(다 바뀌면 .off = 영상을 치움) */
(() => {
  const root = document.documentElement, calm = matchMedia("(prefers-reduced-motion: reduce)"), probe = document.createElement("video");
  if (calm.matches || !probe.canPlayType || !probe.canPlayType('video/mp4; codecs="avc1.640028"')) return;
  root.classList.add("dv-on");

  function start(s) {
    const v = s.querySelector("video"), pics = [...s.querySelectorAll("img")], run = s.dvRun = (s.dvRun || 0) + 1, mine = () => s.dvRun === run;
    let last = -1, mark = performance.now(), asked = mark;
    // 그림 세 장이 모두 준비된 다음에 한꺼번에 바꾼다(나무만 먼저 뜨거나 하얗게 비지 않게)
    const ready = () => new Promise(done => {
      Promise.all(pics.map(i => i.decode ? i.decode().catch(() => {}) : new Promise(() => {}))).then(done);
      const wait = setInterval(() => { if (pics.every(i => i.complete)) { clearInterval(wait); setTimeout(done, 500); } }, 200);   // decode 가 답하지 않는 브라우저를 위해
    });
    const end = () => {
      if (!mine()) return;
      const now = ++s.dvRun, same = () => s.dvRun === now;
      v.pause();
      const show = () => {
        if (!same()) return;
        pics.forEach(i => { if (i.complete && !i.naturalWidth) i.style.display = "none"; });   // 못 받은 그림의 「깨진 그림」 표시를 숨긴다
        s.classList.remove("done");
        s.classList.add("end");
        setTimeout(() => { if (same()) { s.classList.add("off"); v.onerror = null; v.removeAttribute("src"); v.load(); } }, 700);
      };
      ready().then(show);
    };
    s.dvEnd = end;
    s.classList.remove("done", "end", "off");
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
      if (v.ended && v.currentTime > 0) return void ready().then(() => { if (mine() && pics.every(i => i.naturalWidth)) s.classList.add("done"); });   // 그림이 하나라도 없으면 영상의 마지막 장면에 그대로 둔다
      requestAnimationFrame(tick);
    });
  }

  calm.addEventListener && calm.addEventListener("change", () => { if (calm.matches) document.querySelectorAll(".dv").forEach(s => s.dvEnd && !s.classList.contains("done") && s.dvEnd()); });
  // 다른 스크립트(defer)가 늦거나 멈춰도 기다리지 않게, 영상 칸이 읽히는 대로 바로 시작한다
  const look = () => document.querySelectorAll(".dv").forEach(s => {
    if (!s.querySelector(".dv-r")) return;                                       // 칸이 아직 다 읽히지 않음
    if (!s.dvOn) { s.dvOn = true; s.addEventListener("dv:again", () => start(s)); }   
    if (!s.dvRun && s.offsetParent) start(s);
  });
  requestAnimationFrame(function poll() { look(); if (document.readyState === "loading") requestAnimationFrame(poll); });
  document.addEventListener("DOMContentLoaded", look);
})();
