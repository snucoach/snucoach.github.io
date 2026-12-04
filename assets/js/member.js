"use strict";
// 코칭 멤버 페이지. 볼 수 있는지, 무엇을 볼지는 서버만 정한다(auth.js 의 SnucoachAuth.coach).
// 목록에는 링크가 없다. 자료를 누르거나 영상을 띄울 때 서버가 다시 확인한 뒤 그 자료의 링크 하나만 준다. 받은 답은 저장하지 않는다.
(() => {
  const main = document.querySelector("#main");
  if (window.top !== window.self) {   // 다른 사이트의 프레임 안에서는 열지 않는다(auth.js 와 같은 방법)
    main.replaceChildren(Object.assign(document.createElement("p"), { className: "cm-s", textContent: "이 페이지는 스누코치 사이트에서 직접 열어 주세요." }));
    return;
  }
  const $ = (s, root = main) => root.querySelector(s);
  const $$ = (s, root = main) => Array.from(root.querySelectorAll(s));
  const A = window.SnucoachAuth && window.SnucoachAuth.ok ? window.SnucoachAuth.coach : null;
  const PROGRAM = { no0: "시그니처 NO.0", no1: "시그니처 NO.1", no2: "시그니처 NO.2", no4: "시그니처 NO.4" };
  const GROUPS = { class: ["video", "class"], report: ["report"], form: ["form"] };      // 화면의 묶음과 그 안의 종류(순서대로)
  const SERIES = ["입시정보", "생기부 전략", "수험생 커뮤니티"];
  const SHOWN = 3;      // 분석서는 종류마다 최신 호 세 개만 먼저 보인다
  const HOSTS = ["youtu.be", "drive.google.com", "docs.google.com"];
  const TITLE = "코칭 멤버 — 스누코치";
  const HALF_DAY = 12 * 60 * 60 * 1000;
  let view = "load";
  let who = "";         // 지금 화면을 확인한 회원
  let turn = 0;         // 확인할 때마다 하나씩 올린다. 늦게 온 앞의 답은 버린다
  let drawn = {};       // 묶음마다 지금 그려진 자료(같으면 다시 그리지 않는다. 다른 묶음이 바뀌어도 영상이 끊기지 않는다)
  let opening = null;   // 여는 중인 단추
  let timer = 0;
  let endAt = 0;        // 지금 자료를 볼 수 있는 끝 시각(이 기기의 시계)
  let sayTimer = 0;
  let leaving = false;  // 로그아웃하고 옮겨 가는 중
  // 관리자 미리 보기: 승인된 멤버가 아닌 회원이면 서버에 관리자인지 한 번 더 묻는다(관리자인지는 서버만 정한다)
  const ADMIN_ASK = ["closed", "onboarding", "phone", "ask", "wait", "ended"];
  let pick = "no1";     // 관리자가 고른 프로그램
  let shown = "";       // 지금 화면이 관리자 미리 보기라면 그 프로그램(아니면 빈 값)

  const day = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ""); return m ? `${Number(m[1])}년 ${Number(m[2])}월 ${Number(m[3])}일` : ""; };
  // 안내는 화면 아래에 띄운다(아래쪽 자료를 눌러도 보이게). 8초 뒤 저절로 사라진다
  function say(text) {
    clearTimeout(sayTimer);
    $("#cmSay").textContent = text;
    if (text) sayTimer = setTimeout(() => say(""), 8000);
  }
  const fill = (name, text) => $$(`[data-${name}]`).forEach((e) => { e.textContent = text; });

  function show(next) {
    const moved = view !== next;
    view = next;
    $$("[data-view]").forEach((s) => { s.hidden = s.dataset.view !== next; });
    if (next !== "ok") {            // 다른 화면에서는 받은 자료 이름도 남기지 않는다
      shown = "";
      drawn = {};
      opening = null;
      clearTimeout(timer);
      say("");
      $$(".cm-box, .cm-steps").forEach((b) => b.replaceChildren());
    }
    const h = $(`[data-view="${next}"] h1`);
    document.title = next === "ok" || next === "load" ? TITLE : `${h.textContent} — 스누코치`;
    if (moved && next !== "load") {
      scrollTo(0, 0);
      h.focus({ preventScroll: true });
    }
  }

  const make = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text || "" });
  const ARROW = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  function itemButton(item, label = item.title, extra = "", note = true) {
    const b = make("button", extra ? "cm-item " + extra : "cm-item");
    b.type = "button";
    b.dataset.id = item.id;
    if (label !== item.title) b.setAttribute("aria-label", item.title);
    const text = document.createElement("span");
    text.append(make("b", "", label));
    if (note && item.note) text.append(make("small", "", item.note));
    b.append(text);
    b.insertAdjacentHTML("beforeend", ARROW);
    return b;
  }
  // 영상: 자리를 먼저 그리고, 서버가 준 주소에서 영상 ID 가 정확히 11자일 때만 플레이어를 넣는다. 저절로 재생하지 않는다
  function videoCard(item) {
    const card = make("div", "cm-video");
    const frame = make("div", "cm-frame");
    const state = make("p");            // 이 글은 바꿔 끼우지 않고 글만 바꾼다(화면 읽기 프로그램이 읽을 수 있게)
    state.setAttribute("role", "status");
    state.tabIndex = -1;
    frame.append(state);
    const text = make("div", "cm-vt");
    const words = document.createElement("span");
    words.append(make("b", "", item.title));
    if (item.note) words.append(make("small", "", item.note));
    const link = make("button", "cm-lk cm-watch", "유튜브에서 보기");
    link.type = "button";
    link.dataset.id = item.id;
    const help = make("p", "", "재생이 안 되나요? ");
    help.append(link);
    text.append(words, help);
    card.append(frame, text);
    play(frame, item);
    return card;
  }
  async function play(frame, item) {
    const state = $("p", frame);
    const old = $(".cm-retry", frame);
    if (old) {                            // 누른 단추가 없어져도 초점을 잃지 않게 한다
      if (document.activeElement === old) state.focus({ preventScroll: true });
      old.remove();
    }
    state.textContent = "영상을 불러오고 있어요.";
    const me = who;
    const r = await ask(item.id);
    if (!frame.isConnected) return;       // 기다리는 동안 화면이 닫혔거나 목록이 바뀌었다
    if (A.member() !== me && !r.expired) { check(); return; }
    if (r.state === "not-admin") { check(); return; }   // 관리자가 아니게 됨
    const id = r.state === "ok" ? /^https:\/\/youtu\.be\/([A-Za-z0-9_-]{11})$/.exec(r.url) : null;
    if (id) {
      const player = Object.assign(document.createElement("iframe"), {
        src: `https://www.youtube-nocookie.com/embed/${id[1]}?rel=0&playsinline=1`, title: item.title,
        allow: "fullscreen; encrypted-media; picture-in-picture", allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin",
      });
      const focused = document.activeElement === state;
      state.textContent = "";
      frame.append(player);
      if (focused) player.focus({ preventScroll: true });
    } else if (["ok", "error", "gone"].includes(r.state)) {
      const again = make("button", "cm-retry", "다시 불러오기");
      again.type = "button";
      again.addEventListener("click", () => play(frame, item));
      state.textContent = "영상을 불러오지 못했어요.";
      frame.append(again);
      if (r.state === "gone") check(true);      // 바뀌었으면 새 목록으로 다시 그린다
    } else {
      turn++;                             // 앞서 보낸 확인의 늦은 답이 이 화면을 다시 바꾸지 않게 한다
      render(r);
    }
  }
  // 분석서: 종류마다 최신 호가 위. 세 개만 보이고 나머지는 펼친다. 특별판은 이름을 그대로 맨 아래에 둔다
  function reportParts(list) {
    const parts = [];
    for (const series of SERIES) {
      const mine = list.filter((i) => i.series === series)
        .sort((x, y) => (y.issue || 0) - (x.issue || 0));
      if (!mine.length) continue;
      parts.push(make("h3", "", `${series} 분석서`));
      const rows = mine.map((i) => itemButton(i, i.issue ? `제${i.issue}호` : i.title));
      parts.push(...rows);
      const rest = rows.slice(SHOWN);
      if (!rest.length) continue;
      const more = make("button", "cm-more");
      more.type = "button";
      const text = document.createElement("span");
      more.append(text);
      more.insertAdjacentHTML("beforeend", ARROW);
      const open = (on) => {
        rest.forEach((r) => { r.hidden = !on; });
        more.setAttribute("aria-expanded", String(on));
        text.textContent = on ? "접기" : `나머지 ${rest.length}개 더 보기`;
        more.setAttribute("aria-label", `${series} 분석서 ${text.textContent}`);
      };
      more.addEventListener("click", () => {       // 펼치면 새로 나온 첫 호로, 접으면 단추가 보이는 곳으로
        const on = more.getAttribute("aria-expanded") !== "true";
        open(on);
        if (on) rest[0].focus({ preventScroll: true });
        else more.scrollIntoView({ block: "nearest" });
      });
      open(false);
      parts.push(more);
    }
    return parts;
  }
  // 「코칭 시작 전 꼭 해 주세요」: 받은 목록에서 사전 질문지와 VOD(영상 · 강의 자료)를 골라 위에 따로 보인다. 아래 목록에서는 뺀다
  const ASK_FORM = /^사전 질문지\s*\((.+?)\)\s*(PDF|Word)$/;
  const isAsk = (i) => i.kind === "form" && i.title.startsWith("사전 질문지");
  const isVod = (i) => i.kind === "video" || (i.kind === "class" && i.title === "VOD 강의 자료");
  function step(no, title, parts) {
    const li = make("li", "cm-step");
    const head = make("div", "cm-sh");
    const num = make("span", "cm-no", String(no));
    num.setAttribute("aria-hidden", "true");
    head.append(num, make("h3", "", title), make("span", "cm-tag", "필수"));
    li.append(head, ...parts);
    return li;
  }
  function askStep(list) {
    const due = make("dl", "cm-due");
    const when = document.createElement("dd");
    when.append(make("mark", "", "컨설팅 하루 전까지"));
    due.append(make("dt", "", "언제까지"), when, make("dt", "", "보낼 곳"), make("dd", "", "학습코칭 3인 톡방"));
    const parts = [due];
    const levels = [];                    // 「(고등 · N수) PDF」처럼 쓰인 것은 학년마다 PDF · Word 단추로 모은다
    const odd = [];
    for (const i of list) {
      const m = ASK_FORM.exec(i.title);
      if (!m) { odd.push(i); continue; }
      let lv = levels.find((l) => l.name === m[1]);
      if (!lv) levels.push(lv = { name: m[1], rows: [] });
      lv.rows.push(itemButton(i, m[2], "cm-file", false));
    }
    if (levels.length) parts.push(make("p", "cm-hint", "학년에 맞는 질문지 하나를 골라 써 주세요."));
    for (const lv of levels) {
      const wrap = make("div", "cm-lv");
      wrap.append(make("p", "", lv.name));
      const two = make("div", "cm-two");
      two.append(...lv.rows);
      wrap.append(two);
      parts.push(wrap);
    }
    if (odd.length) {
      const box = make("div", "cm-sbox");
      box.append(...odd.map((i) => itemButton(i, i.title, "", false)));
      parts.push(box);
    }
    return parts;
  }
  function vodStep(list) {
    const box = make("div", "cm-sbox");
    box.append(...list.map((i) => (i.kind === "video" ? videoCard(i) : itemButton(i))));
    return [box];
  }
  function drawMust(items) {
    const asks = items.filter(isAsk);
    const vods = ["video", "class"].flatMap((kind) => items.filter((i) => i.kind === kind && isVod(i)));
    const now = JSON.stringify([asks, vods]);
    if (now === drawn.must) return;
    drawn.must = now;
    const steps = [];
    if (asks.length) steps.push(["사전 질문지 쓰기", askStep(asks)]);
    if (vods.length) steps.push(["VOD 강의 보기", vodStep(vods)]);
    $("#cmMust").hidden = !steps.length;
    $(".cm-steps").replaceChildren(...steps.map(([title, parts], n) => step(n + 1, title, parts)));
  }
  function drawItems(items) {
    drawMust(items);
    const rest = items.filter((i) => !isAsk(i) && !isVod(i));
    for (const [name, kinds] of Object.entries(GROUPS)) {
      const list = kinds.flatMap((kind) => rest.filter((i) => i.kind === kind));
      const now = JSON.stringify(list);
      if (now === drawn[name]) continue;
      drawn[name] = now;
      const group = $(`.cm-group[data-kind="${name}"]`);
      group.hidden = !list.length;
      $(".cm-box", group).replaceChildren();
      for (const part of name === "report" ? reportParts(list) : list.map((i) => (i.kind === "video" ? videoCard(i) : itemButton(i)))) $(".cm-box", group).append(part);
    }
    if (opening && !opening.isConnected) opening = null;
    $("#cmNone").hidden = items.length > 0;
  }

  // 기간이 끝나는 순간 다시 확인한다. 길면 12시간마다 확인한다
  function arm() {
    clearTimeout(timer);
    timer = setTimeout(() => check(true), Math.min(Math.max(endAt - Date.now(), 0), HALF_DAY));
  }
  async function leave(page, button) {
    if (leaving) return;
    leaving = true;
    if (button) button.disabled = true;
    $("#cmLeave").textContent = "로그아웃하고 있어요.";
    try {
      await A.leave(who, page);
      who = "";                      // 옮겨 가는 데 오래 걸려도 앞 회원의 자료가 남지 않게 먼저 닫는다
      show("load");
    } catch (e) {
      leaving = false;
      if (button) button.disabled = false;
      // 기다리는 동안 건너뛴 확인을 다시 한다
      if (view === "load" || A.member() !== who || (view === "ok" && Date.now() >= endAt)) { check(); return; }
      if (view === "ok") arm();
      $("#cmLeave").textContent = "로그아웃하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.";
    }
  }

  // 만료 안내에서 로그인 · 회원가입을 누름. 쓸 수 없게 된 로그인이 남아 있으면 로그인 화면이 바로 되돌려 보내므로 먼저 지운다.
  // 그 사이 다른 탭에서 다시 로그인했을 수 있어 서버에 한 번 더 묻고, 거절했을 때만 지운다.
  // 물은 뒤 로그인이 바뀌는 짧은 틈까지 막지는 못한다.
  async function enter(page) {
    if (leaving) return;
    const mine = ++turn;
    $("#cmLeave").textContent = "확인하고 있어요.";
    const r = await A.read();
    if (leaving) return;
    $("#cmLeave").textContent = "";
    if (mine !== turn) return;        // 다른 확인이 먼저 시작됐다
    if (r.state !== "signed-out") check();
    else if (r.expired && A.member()) leave(page);
    else location.assign(page + "?next=member.html");
  }

  const itemsOk = (items) => Array.isArray(items) && items.every((i) => i
    && typeof i.id === "string" && typeof i.title === "string" && Object.values(GROUPS).flat().includes(i.kind)
    && (i.kind !== "report" || (SERIES.includes(i.series) && (i.issue === undefined || Number.isInteger(i.issue)))));
  // 관리자 미리 보기에서는 고른 프로그램의 자료를, 아니면 이 회원의 자료를 연다
  const ask = (id) => (shown ? A.adminOpen(shown, id) : A.open(id));

  function render(r) {
    clearTimeout(timer);
    $("#cmLeave").textContent = "";
    fill("account", who && A ? A.account() : "");
    if (r.state === "ok" && r.admin === true) {
      if (!PROGRAM[r.program] || !itemsOk(r.items)) { show("error"); return; }
      shown = r.program;
      fill("program", PROGRAM[r.program]);
      $("#cmAdmin").hidden = false;
      $("#cmShut").hidden = r.open !== false;
      $(".cm-till").hidden = true;
      $$("[data-prog]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.prog === r.program)));
      drawItems(r.items);
      show("ok");
      endAt = Date.now() + HALF_DAY;      // 기간이 없다. 12시간마다 다시 확인한다
      arm();
      return;
    }
    if (r.state === "ok") {
      const good = PROGRAM[r.program] && day(r.until) && r.left > 0 && itemsOk(r.items);
      if (!good) { show("error"); return; }
      shown = "";
      $("#cmAdmin").hidden = true;
      $(".cm-till").hidden = false;
      fill("program", PROGRAM[r.program]);
      fill("until", day(r.until));
      drawItems(r.items);
      show("ok");
      endAt = Date.now() + r.left * 1000;
      arm();
      return;
    }
    if (r.state === "signed-out") { $("#cmExpired").hidden = !r.expired; show("out"); return; }
    if (r.state === "wait" && day(r.from)) { fill("from", day(r.from)); show("soon"); return; }
    if (r.state === "ended" && day(r.until)) { fill("until", day(r.until)); show("ended"); return; }
    show(["onboarding", "phone", "ask", "wait"].includes(r.state) ? r.state : "error");
  }

  // quiet: 보고 있는 화면을 그대로 두고 다시 확인한다. 회원이 바뀌었거나 기간이 끝났으면 먼저 닫는다.
  async function check(quiet = false) {
    if (leaving) {                    // 로그아웃하는 동안에는 묻지 않고, 볼 수 없게 된 자료만 먼저 닫는다
      if (A.member() !== who || (view === "ok" && Date.now() >= endAt)) show("load");
      return;
    }
    const mine = ++turn;
    if (!A) { show("error"); return; }
    const keep = quiet && view !== "load" && A.member() === who && !(view === "ok" && Date.now() >= endAt);
    if (!keep) {
      who = A.member();
      show("load");
    }
    let r = await A.read();
    if (mine !== turn) return;
    if (A.member() !== who && !r.expired) { check(); return; }   // 묻는 동안 회원이 바뀌었다
    if (ADMIN_ASK.includes(r.state) && A.admin) {                 // 승인된 멤버가 아니면 관리자인지 묻는다
      const a = await A.admin(pick);
      if (mine !== turn) return;
      if (A.member() !== who && !a.expired) { check(); return; }
      if ((a.state === "ok" && a.admin === true) || a.state === "signed-out") r = a;
    }
    if (keep && r.state === "error" && !(view === "ok" && Date.now() >= endAt)) {
      if (view === "ok") arm();      // 연결만 실패했다. 화면은 두고 다음 확인을 다시 건다. 열 때는 서버가 다시 확인한다
      return;
    }
    render(r);
  }

  function safe(url) {
    try {
      const u = new URL(url);
      return u.protocol === "https:" && HOSTS.includes(u.host) && !u.username && !u.password;
    } catch (e) { return false; }
  }
  async function open(b) {
    if (opening) return;
    const me = who;
    opening = b;
    b.setAttribute("aria-busy", "true");
    say("");
    const r = await ask(b.dataset.id);
    if (opening !== b) return;      // 기다리는 동안 화면이 닫혔거나 바뀌었다
    opening = null;
    b.removeAttribute("aria-busy");
    if (A.member() !== me && !r.expired) { check(); return; }
    if (r.state === "not-admin") { check(); return; }   // 관리자가 아니게 됨
    if (r.state === "ok" && safe(r.url)) { location.assign(r.url); return; }
    if (r.state === "ok" || r.state === "error") {
      say("지금은 열 수 없어요. 잠시 뒤 다시 눌러 주세요.");
      return;
    }
    if (r.state === "gone") {
      say("바뀐 자료가 있어 목록을 다시 불러왔어요.");
      check(true);
      return;
    }
    turn++;                         // 앞서 보낸 확인의 늦은 답이 이 화면을 다시 바꾸지 않게 한다
    render(r);
  }

  main.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-page]");
    if (a && A && A.member()) {
      e.preventDefault();
      enter(a.dataset.page);
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.matches(".cm-item, .cm-watch")) open(b);
    else if (b.dataset.prog) {      // 관리자 미리 보기의 프로그램 고르기. 화면은 두고 서버에 다시 묻는다
      if (b.dataset.prog === shown || !PROGRAM[b.dataset.prog]) return;
      pick = b.dataset.prog;
      check(true);
    } else if ("again" in b.dataset) check();
    else if ("leave" in b.dataset && A) leave("login.html", b);
  });
  // 다른 탭에서 로그인하거나 로그아웃한 경우, 뒤로 돌아온 경우, 다시 이 탭을 보는 경우
  window.addEventListener("storage", (e) => {
    if (A && (e.key === "snucoach-auth" || e.key === null) && A.member() !== who) check();
  });
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    leaving = false;
    check(true);
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(true); });
  if (A) A.watch(() => { if (view !== "load" && A.member() !== who) check(); });
  check();
})();
