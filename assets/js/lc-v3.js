/* 홈 후기 확대: 누르면 사진 전체가 화면 너비로 열린다. 사진을 한 번 더 누르면 누른 자리를 가운데 두고 글자가 카드보다 크게 보이고, 다시 누르면 전체로 돌아온다.
   돋보기 단추 · Enter 로도 같다(이때는 문장 왼쪽 끝부터). 크게 본 동안은 손가락 · 마우스 끌기 · 방향키로 가로세로 넘겨 본다.
   닫기 = 닫기 단추 · 사진 바깥 · Esc · 폰 뒤로 가기. 닫으면 보던 자리 · 누른 사진으로 돌아온다. JS 가 없으면 원본 사진이 열린다. */
(() => {
  const box = document.getElementById("rvBox");
  if (!box || !box.showModal) return;
  const img = box.querySelector("img"), pane = img.parentElement, mag = box.querySelector(".rvbox-z"), root = document.documentElement;
  let from = null, y = 0, pushed = false, busy = false, next = null, timer = 0, big = false, vw = 0, down = null;

  function set(w) {
    big = !!w;
    img.style.width = w ? w + "px" : "";
    box.classList.toggle("rvbox-big", big);
    mag.setAttribute("aria-label", big ? "전체 보기" : "크게 보기");
  }
  // at = 누른 자리(없으면 문장 왼쪽 끝 · 지금 보는 높이)
  function zoom(on, at) {
    const p = pane.getBoundingClientRect(), r = img.getBoundingClientRect(), nat = +from.dataset.w, [cx, cw] = from.dataset.crop.split(",").map(Number),
      to = at ? { x: p.left + pane.clientWidth / 2, y: p.top + pane.clientHeight / 2 } : { x: p.left + 16, y: p.top + pane.clientHeight / 2 };
    at = at || { x: r.left + r.width * cx / nat, y: Math.min(to.y, r.bottom) };
    const fx = (at.x - r.left) / r.width, fy = (at.y - r.top) / r.height;
    // 카드 글자의 1.5배 · 전체 보기의 1.6배 가운데 큰 쪽
    set(on && Math.round(Math.max(nat * from.querySelector("img").clientWidth / cw * 1.5, r.width * 1.6)));
    const q = img.getBoundingClientRect();
    pane.scrollBy({ left: q.left + fx * q.width - to.x, top: q.top + fy * q.height - to.y, behavior: "instant" });
  }
  function open(a) {
    if (busy || pushed) { next = a; return; }  // 앞 사진이 닫히는 중이면 끝난 다음에 연다
    from = a; y = scrollY; down = null;
    img.width = a.dataset.w; img.height = a.dataset.h; img.src = a.href;
    img.alt = a.querySelector("span").textContent; box.setAttribute("aria-label", img.alt);
    root.style.setProperty("--sbw", innerWidth - root.clientWidth + "px");
    root.classList.add("rvbox-on");
    box.showModal(); pane.scrollTo({ left: 0, top: 0, behavior: "instant" });
    vw = box.clientWidth;
    try { history.pushState({ rvBox: 1 }, ""); pushed = true; } catch { pushed = false; }
  }
  function settled() {
    clearTimeout(timer); busy = false;
    if (next) { const a = next; next = null; open(a); }
  }
  box.addEventListener("close", () => {
    set(0);
    root.classList.remove("rvbox-on");
    img.removeAttribute("src");
    (from._of || from).focus({ preventScroll: true });         // 이어 붙인 카드에서 열었으면 원래 카드로(화면은 그대로 보임)
    scrollTo({ top: y, behavior: "instant" });
    if (pushed) { pushed = false; busy = true; timer = setTimeout(settled, 600); history.back(); }
  });
  addEventListener("popstate", () => {
    if (box.open) { pushed = false; box.close(); } else if (busy) { scrollTo({ top: y, behavior: "instant" }); settled(); }
  });
  addEventListener("resize", () => {           // 폰을 돌리면 전체 보기로
    if (box.open && box.clientWidth !== vw) { vw = box.clientWidth; if (big) zoom(false); }
  });

  // 끌어서 넘겨 보기(마우스). 손가락은 브라우저가 넘긴다
  box.addEventListener("pointerdown", e => {
    if (e.isPrimary) down = { x: e.clientX, y: e.clientY, l: pane.scrollLeft, t: pane.scrollTop, drag: big && e.pointerType === "mouse" && e.button === 0 && e.target === img };
  });
  box.addEventListener("pointermove", e => {
    if (down && down.drag && e.buttons === 1) pane.scrollTo({ left: down.l + down.x - e.clientX, top: down.t + down.y - e.clientY, behavior: "instant" });
  });
  img.addEventListener("dragstart", e => e.preventDefault());
  box.addEventListener("click", e => {
    if (e.detail && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;      // 끌었다 놓은 것은 누른 것이 아님
    const p = pane.getBoundingClientRect();
    if (e.target === pane && (e.clientX >= p.left + pane.clientWidth || e.clientY >= p.top + pane.clientHeight)) return;   // 스크롤 막대
    if (e.target === img) zoom(!big, { x: e.clientX, y: e.clientY });
    else if (e.target.closest(".rvbox-z")) { zoom(!big); if (!e.detail) pane.focus({ preventScroll: true }); }
    else box.close();
  });
  pane.addEventListener("keydown", e => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); zoom(!big); } });
  document.addEventListener("click", e => {
    const a = e.target.closest("a[data-box]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); e.stopPropagation(); open(a);
  }, true);
})();

/* 저절로 움직이는 카드. [data-slide="x"] = 왼쪽에서 오른쪽(합격 사례), [data-slide="y"] = 위에서 아래(홈 후기)
   - 같은 카드를 이어 붙여 끊기지 않는다. 이어 붙인 카드는 키보드와 화면 읽기 프로그램에 잡히지 않는다.
   - 누르는 동안 · 손으로 넘긴 뒤 잠깐 · 마우스를 올렸을 때 · 키보드로 골랐을 때 · 사진을 크게 볼 때 · 화면 밖에서는 멈춘다.
   - 움직임 줄이기면 계속 움직이지 않고, 4초마다 한 장씩 흐려졌다 바뀐다. JS 가 없으면 원래 카드가 그대로 보인다. */
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)"), hover = matchMedia("(hover: hover)");

  // 이어 붙인 카드를 만든다(원래 카드 → _of)
  function copies(list, n) {
    const own = [...list.children], out = [];
    for (let k = 0; k < n; k++) own.forEach(li => {
      const c = li.cloneNode(true);
      c.setAttribute("aria-hidden", "true");
      const a = c.querySelector("a"), b = li.querySelector("a");
      if (a) { a.tabIndex = -1; a._of = b; }
      c.querySelectorAll("img").forEach(i => { i.loading = "eager"; });
      out.push(c);
    });
    return { own, out };
  }

  // 멈춰야 할 때를 모은다. go() 가 참일 때만 움직인다
  function gate(box) {
    const g = { down: false, over: false, until: 0, seen: false };
    g.hold = (ms = 2500) => { g.until = Math.max(g.until, performance.now() + ms); };
    box.addEventListener("pointerdown", () => { g.down = true; });
    for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { if (g.down) { g.down = false; g.hold(); } });
    box.addEventListener("touchstart", () => { g.touch = true; }, { passive: true });
    for (const t of ["touchend", "touchcancel"]) box.addEventListener(t, e => { if (!e.touches.length) { g.touch = false; g.hold(); } }, { passive: true });
    box.addEventListener("mouseenter", () => { g.over = hover.matches; });
    box.addEventListener("mouseleave", () => { g.over = false; });
    new IntersectionObserver(e => { g.seen = e[e.length - 1].isIntersecting; }).observe(box);
    g.go = now => g.seen && !g.down && !g.touch && !g.over && now > g.until && !document.hidden
      && !box.querySelector(":focus-visible") && !box.matches(":focus-visible") && !document.querySelector("dialog[open]");
    return g;
  }
  const mod = (v, n) => ((v % n) + n) % n;

  // 움직임 줄이기: 4초마다 한 장씩. 바뀌는 동안 누르거나 멈춰야 하면 바꾸지 않는다
  function hopper(el, g, jump) {
    let next = 0, busy = false, seen = 0;
    el.style.setProperty("transition", "opacity .25s linear", "important");      // style.css 의 움직임 줄이기 규칙(0.01ms !important)보다 앞서야 서서히 흐려진다
    return (now, ok) => {
      const back = now - seen > 1000;                                          // 다른 탭에 있었거나 설정을 바꾼 뒤에는 처음부터 4초를 센다
      seen = now;
      if (busy) return;
      if (!ok || !next || back) { next = now + 4000; return; }
      if (now < next) return;
      busy = true;
      el.style.opacity = "0";
      setTimeout(() => {
        const t = performance.now();
        if (g.go(t) && still.matches) jump();
        el.style.opacity = "";
        next = t + 4000;
        busy = false;
      }, 260);
    };
  }

  function run(step) {
    let last = 0;
    const tick = now => { const dt = Math.min(64, now - (last || now)); last = now; step(now, dt); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  // 왼쪽 → 오른쪽. 실제로 넘겨지는 칸이라 손가락 · 휠 · 화살표로도 넘어간다
  function slideX(box) {
    const { own, out } = copies(box, 4), n = own.length;
    out.slice(0, n * 2).forEach(c => box.insertBefore(c, own[0]));        // 앞에 두 벌, 뒤에 두 벌
    out.slice(n * 2).forEach(c => box.appendChild(c));
    box.classList.add("on");
    const g = gate(box);
    let unit = 0, pos = 0, moved = 0;
    const size = () => { const u = own[0].offsetLeft - box.children[n].offsetLeft; if (u && u !== unit) { const r = unit ? pos / unit : 2; unit = u; pos = r * u; box.scrollLeft = pos; } };
    size();
    addEventListener("resize", size); addEventListener("load", size);
    const hop = hopper(box, g, () => {
      const w = own.length > 1 ? own[1].offsetLeft - own[0].offsetLeft : 0;
      if (!w) return;
      pos = (Math.ceil(pos / w - .02) - 1) * w;                                // 중간에 걸쳐 있어도 카드의 끝에 맞춘다
      if (pos < unit || pos > unit * 3) pos = unit * 2 + mod(pos, unit) - (mod(pos, unit) > unit / 2 ? unit : 0);
      box.scrollLeft = pos;
      pos = box.scrollLeft;
    });
    box.addEventListener("scroll", () => { if (Math.abs(box.scrollLeft - pos) > 2) { pos = box.scrollLeft; moved = performance.now(); g.hold(); } }, { passive: true });
    run((now, dt) => {
      if (!unit) { size(); return; }
      const idle = !g.down && !g.touch && now - moved > 250;
      const go = g.go(now);
      if (still.matches) hop(now, go && idle);
      else if (go) pos -= dt * .03;
      if (!idle && (still.matches || !go)) return;
      if (idle && (pos < unit || pos > unit * 3)) pos = unit * 2 + mod(pos, unit) - (mod(pos, unit) > unit / 2 ? unit : 0);      // 같은 카드가 보이는 자리로(눈에는 그대로)
      if (Math.abs(box.scrollLeft - pos) > .2) box.scrollLeft = pos;
    });
  }

  
  // 칸이 overflow:hidden 이라 칸 위에서 밀거나 휠을 굴리면 화면이 그대로 움직인다(이벤트를 막지 않음). 키보드로 고른 카드는 브라우저가 칸을 옮겨 보여 준다
  function slideY(box) {
    const list = box.firstElementChild, { own, out } = copies(list, 2), n = own.length;
    out.slice(n - 4, n).forEach(c => list.insertBefore(c, own[0]));       // 앞에는 끝의 네 개, 뒤에는 처음의 여덟 개만 이어 붙인다
    out.slice(n, n + 8).forEach(c => list.appendChild(c));                // 후기 수는 짝수(두 줄일 때도 한 벌로 이어진다 · build.py 가 확인)
    box.classList.add("on");
    const g = gate(box);
    let unit = 0, pos = 0, moved = 0;                                      // unit = 원래 카드 한 벌의 길이
    const top = li => li.offsetTop - list.offsetTop, end = () => box.scrollHeight - box.clientHeight;
    const size = () => { const u = top(out[n]) - top(own[0]); if (u > 0 && u !== unit) { pos = unit ? pos * u / unit : top(own[0]); unit = u; box.scrollTop = pos; } };
    size();
    addEventListener("resize", size); addEventListener("load", size);
    new ResizeObserver(size).observe(list);
    box.addEventListener("scroll", () => {                                  // 키보드로 고른 카드를 브라우저가 보여 주려고 옮긴 자리에서 이어 간다
      const d = Math.abs(box.scrollTop - pos), now = performance.now();
      if (d > 2 || (d > .6 && now - moved < 400)) { pos = box.scrollTop; moved = now; g.hold(); }
    }, { passive: true });

    // 링크 · 사진을 끌어 칸이 움직이지 않게. 누른 자리에서 10px 넘게 움직였다가 뗀 것은 누른 것으로 보지 않는다(움직이지 않은 누름은 그대로 열림)
    list.querySelectorAll("a,img").forEach(e => { e.draggable = false; });
    let from = null;
    addEventListener("pointerdown", e => { from = [e.clientX, e.clientY]; }, { passive: true, capture: true });
    addEventListener("click", e => {                                         // 사진을 여는 코드가 document 에서 먼저 받으므로 그보다 앞인 window 에서 본다. 키보드로 누른 것(detail 0)은 그대로
      if (e.detail && from && box.contains(e.target) && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 10) { e.preventDefault(); e.stopPropagation(); }
    }, true);

    const pad = k => parseFloat(getComputedStyle(box)[k]) || 0;              // 위아래로 흐려지는 길이(CSS 의 scroll-padding)만큼은 안쪽으로 친다
    const inside = (li, v) => top(li) >= v + pad("scrollPaddingTop") && top(li) + li.offsetHeight <= v + box.clientHeight - pad("scrollPaddingBottom");
    box.addEventListener("focusin", e => {                                  // 원래 카드를 고르면 같은 카드가 보이던 자리로 먼저 옮긴다(튀지 않게)
      const li = e.target.closest("li"), at = box.scrollTop;
      const near = li && !inside(li, at) && [at - unit, at + unit].find(v => v >= 0 && v <= end() && inside(li, v));
      if (near || near === 0) { pos = near; box.scrollTop = pos; }
    });
    const hop = hopper(list, g, () => {                                     // 바로 위의 카드가 선명하게 보이는 자리로
      const up = Math.max(...[...list.children].map(top).filter(v => v < pos - 4));      // 처음에는 맨 위 카드가 흐린 자리에 있으므로 그 위의 카드로
      if (!isFinite(up)) return;
      pos = up - pad("scrollPaddingTop");
      if (pos < unit * .15) pos += unit; else if (pos > unit * 1.15) pos -= unit;
      box.scrollTop = pos;
      pos = box.scrollTop;
    });
    run((now, dt) => {
      if (!unit) { size(); return; }
      const idle = !g.down && !g.touch && now - moved > 250, go = g.go(now) && idle;
      if (still.matches) { hop(now, go); return; }
      if (!go) return;
      pos -= dt * .018;
      if (pos < unit * .15) pos += unit; else if (pos > unit * 1.15) pos -= unit;     // 같은 카드가 보이는 자리로(눈에는 그대로)
      if (Math.abs(box.scrollTop - pos) > .2) box.scrollTop = pos;
    });
  }

  for (const b of document.querySelectorAll('[data-slide="x"]')) slideX(b);
  for (const b of document.querySelectorAll('[data-slide="y"]')) slideY(b);

  /* 움직이는 고양이: 멈춘 그림으로 먼저 보이고, 화면에 들어오면 다 받은 다음 움직이는 그림으로 바꾼다. 화면 밖으로 나가면 멈춘 그림으로.
     첫 장면이 멈춘 그림과 같아서 바뀌는 순간이 튀지 않는다. */
  for (const img of document.querySelectorAll("img[data-move]")) {
    const a = img.getAttribute("src"), b = img.dataset.move;
    let seen = false, ready = null, bad = false, lost = false;
    const keep = [];                                  // 받아 둔 그림을 잡아 두어, 화면 밖에 다녀올 때 다시 받지 않게 한다
    const set = () => {
      const on = seen && !bad && !still.matches && !document.hidden;
      if (!on) { if (img.getAttribute("src") !== a || lost) { lost = false; img.src = a; } return; }
      if (!ready) { const p = new Image(), q = new Image(); p.src = b; q.src = a; keep.push(p, q); ready = (p.decode ? p.decode() : new Promise((r, x) => { p.onload = r; p.onerror = x; })).then(() => true, () => false); }
      ready.then(ok => { if (ok && !bad && seen && !still.matches && !document.hidden && img.getAttribute("src") !== b) img.src = b; });
    };
    img.addEventListener("error", () => { if (img.getAttribute("src") === b) { bad = true; img.src = a; } else lost = true; });      // 움직이는 그림을 다시 받지 못하면 멈춘 그림으로. 그것도 못 받으면 화면에 들고 날 때와 다시 연결될 때 한 번씩 다시 받는다
    new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; set(); }, { threshold: .3 }).observe(img);
    document.addEventListener("visibilitychange", set);
    addEventListener("online", set);
    still.addEventListener("change", () => { if (still.matches) img.src = a; else set(); });
  }
})();

/* 후기 쪽: 처음에 많이 보이고, 나머지는 「더 보기」를 누를 때마다 이어서 보인다. 개수는 쓰지 않는다. 갈래를 바꾸면 그 갈래에서 다시 센다.
   site.js 가 카드를 줄마다 나눠 담으므로 원래 차례는 data-k 로 안다. JS 가 없으면 모두 보인다. */
(() => {
  const box = document.querySelector(".rv-all");
  if (!box) return;
  const first = +box.dataset.first, step = +box.dataset.step, chips = document.getElementById("rvChips");
  const cards = [...box.querySelectorAll(".rv-card")].sort((a, b) => a.dataset.k - b.dataset.k);
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "bl bl-c rv-next"; btn.textContent = "더 보기 ↓";
  box.after(btn);
  let max = first;
  const draw = () => {
    const on = chips && chips.querySelector(".chip.on"), cat = on ? on.dataset.cat : "all";
    const list = cards.filter(c => cat === "all" || c.dataset.cat === cat);
    list.forEach((c, i) => c.classList.toggle("rv-late", i >= max));
    btn.hidden = list.length <= max;
    btn.style.display = btn.hidden ? "none" : "";
    return list;
  };
  btn.addEventListener("click", () => {
    const at = max; max += step;
    const c = draw()[at];
    if (c) { c.tabIndex = -1; c.focus({ preventScroll: true }); }
  });
  if (chips) chips.addEventListener("click", () => { max = first; draw(); });
  draw();
})();
