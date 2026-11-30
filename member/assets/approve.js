"use strict";

const $ = s => document.querySelector(s);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const TODAY = "2026-11-30", FAR = "2027-11-30", day = d => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
const nameOf = v => v.normalize("NFC").replace(/\s/g, "");
const telOf = v => v.replace(/[\s().-]/g, "").replace(/^(\+|00)82/, "").replace(/^0?10/, "010");
const hide = v => `010-••••-${v.slice(-4)}`;
const list = [
  { name: "학생 가", tel: "01000000001", end: "2026-12-31", on: true, acct: true, link: false, dev: 1 },
  { name: "학생 나", tel: "01000000002", end: "2026-12-04", on: true, acct: false, link: true, dev: 2 },
  { name: "학생 다", tel: "01000000003", end: "2026-12-20", on: true, acct: true, link: true, dev: 1 },
  { name: "학생 라", tel: "01000000004", end: "2026-11-28", on: false, acct: true, link: false, dev: 1 },
  { name: "학생 마", tel: "01000000005", end: "2027-01-15", on: true, acct: false, link: false, dev: 0 },
];
/* 이름과 번호가 등록한 것과 맞은 요청. 적은 이름과 번호는 남기지 않고, 어느 학생인지와 요청한 계정만 있다 */
const reqs = [
  { s: list[1], at: "11월 30일 오후 6시 52분", how: "카카오", mail: "st•••••@example.com", done: "" },
  { s: list[1], at: "11월 30일 오후 6시 40분", how: "구글", mail: "ab••••@example.com", done: "" },
  { s: list[4], at: "11월 30일 오후 6시 10분", how: "카카오, 구글", mail: "he•••@example.com", done: "" },
  { s: list[2], at: "11월 30일 오후 5시 15분", how: "카카오", mail: "ne•••@example.com", done: "" },
];

/* 잘못 연결했을 때 고르는 기록. 앞 연결에는 계정 정보가 남지 않아, 요청에 적힌 연결 기록으로만 찾는다(가짜 자료) */
const links = s => [
  ...(s.acct ? [{ id: "now", name: "지금 연결", text: ["카카오 · st•••••@example.com", "2026년 11월 20일에 연결"], jobs: [["11월 29일 오후 4시 5분", "백지 테스트지 · 사진 2장", "만드는 중"]] }] : []),
  { id: "old", name: "앞 연결", text: ["남은 계정 정보가 없어요", "2026년 11월 3일부터 18일까지 요청"], jobs: [["11월 18일 오후 7시 20분", "백지 테스트지 · 사진 3장", "보냄"], ["11월 18일 오후 9시 2분", "백지 테스트지 · 위 요청을 다시 찍음", "보내기 직전"]] },
];

/* 멈춤 · 기간 · 계정 · 링크를 함께 보고 정한다. 화면의 상태와 모든 안내가 이것만 쓴다 */
const state = s => !s.on ? "멈춤" : s.end < TODAY ? "기간 끝남" : !s.acct && !s.link ? "연결 필요" : "사용 중";
const TODO = { "멈춤": "지금은 멈춰 있어 쓸 수 없어요.", "기간 끝남": "기간이 끝나서 쓸 수 없어요. 쓰려면 끝나는 날을 바꿔 주세요.", "연결 필요": "요청을 승인하거나 링크를 만들어야 쓸 수 있어요." };
const now = s => state(s) === "사용 중" ? `${[s.acct && "로그인", s.link && "개인 링크"].filter(Boolean).join("과 ")}${s.link ? "로" : "으로"} 쓸 수 있어요.` : TODO[state(s)];
const if_ = (s, change) => now({ ...s, ...change });
const until = s => { const n = Math.round((new Date(s.end) - new Date(TODAY)) / 864e5); return n < 0 ? `${day(s.end)}에 끝남` : n === 0 ? `${day(s.end)}까지 · 오늘까지` : `${day(s.end)}까지${n <= 7 ? ` · ${n}일 남음` : ""}`; };

/* 되돌리기 어려운 일은 무엇이 바뀌는지 적은 창에서 따로 누른다.
   열리면 「취소」에 초점을 두고, 두 번 누른 것이 이어지지 않게 빨간 단추는 0.7초 뒤부터 눌린다 */
let run = null, timer = 0;
function ask(title, text, yes, f) {
  $("#ask-h").textContent = title; $("#ask-p").textContent = text; $("#yes").textContent = yes; run = f;
  $("#yes").disabled = true; clearTimeout(timer); timer = setTimeout(() => { $("#yes").disabled = false; }, 700);
  $("#ask").showModal(); $("#no").focus();
}
$("#no").addEventListener("click", () => $("#ask").close());
$("#yes").addEventListener("click", () => { const f = run; $("#ask").close(); if (f) f(); });
$("#ask").addEventListener("close", () => { run = null; });

function tool(text, f, red) { const b = el("button", text, red ? "lk red" : "lk"); b.type = "button"; b.addEventListener("click", f); return b; }
function part(title, text, ...tools) { const d = el("div"), box = el("div", "", "tools"); box.append(...tools); d.append(el("h3", title)); if (text) d.append(el("p", text)); d.append(box); return d; }
function row(s) {
  const li = el("li"), d = el("details"), sm = el("summary", "관리하기"), mg = el("div", "", "mg"), out = el("p", s.out, "out");
  // 바꾼 뒤의 안내는 늘 「한 일 + 지금 쓸 수 있는지」
  const set = (text, change) => () => { Object.assign(s, change); s.out = change ? `${text} ${now(s)}` : text; s.open = true; const next = row(s); li.replaceWith(next); next.querySelector("summary").focus(); };
  out.setAttribute("role", "status");
  d.open = Boolean(s.open);
  const label = () => { sm.textContent = d.open ? "닫기" : "관리하기"; sm.setAttribute("aria-label", `${s.name} ${sm.textContent}`); };
  label(); d.addEventListener("toggle", () => { s.open = d.open; label(); });

  // 끝나는 날: 연도까지 보여 주고, 바꾸면 어떻게 되는지 알린 뒤 저장을 눌러야 바뀐다
  const when = el("div"), line = el("div", "", "line"), end = el("input"), save = el("button", "저장", "bl"), will = el("p", "", "will");
  end.type = "date"; end.value = s.end; end.setAttribute("aria-label", `${s.name} 코칭이 끝나는 날`); save.type = "button"; will.setAttribute("role", "status");
  const tell = (text, bad) => { will.textContent = text; will.className = bad ? "will warn" : "will"; };
  const worse = v => state(s) === "사용 중" && state({ ...s, end: v }) !== "사용 중";
  end.addEventListener("input", () => {
    const v = end.value;
    if (!v) tell("날짜를 골라 주세요.", true); else if (v === s.end) tell(""); else tell(`${day(s.end)} → ${day(v)}. 저장하면: ${state({ ...s, end: v }) === "기간 끝남" ? "기간이 끝나서 쓸 수 없어요." : if_(s, { end: v })}`, worse(v) || v > FAR);
  });
  save.addEventListener("click", () => {
    const v = end.value;
    if (!v || v === s.end) { tell(v ? "바뀐 날짜가 없어요." : "날짜를 골라 주세요.", !v); return end.focus(); }
    const f = set(`끝나는 날을 ${day(v)}로 바꿨어요.`, { end: v });
    if (worse(v)) ask(`${s.name}의 기간을 끝낼까요?`, `${day(s.end)}에서 ${day(v)}로 바꿔요. 바로 쓸 수 없게 돼요.`, "기간 끝내기", f);
    else if (v > FAR) ask("날짜가 맞나요?", `끝나는 날이 ${day(v)}이에요. 1년 넘게 남았어요.`, "이 날짜로 저장", f); else f();
  });
  line.append(end, save); when.append(el("h3", "코칭이 끝나는 날"), line, will);
  mg.append(when);

  mg.append(part("이름과 전화번호", `${s.name} · ${hide(s.tel)}`, tool("고치기", () => open_("edit", s))));
  mg.append(part("계정", s.acct ? "연결됨" : "연결 안 됨. 학생이 이름과 번호를 보내면 「승인 요청」에 나와요.",
    ...(s.acct ? [tool("연결 끊기", () => ask(`${s.name}의 계정 연결을 끊을까요?`, `끊으면: ${if_(s, { acct: false })} 이미 받은 요청은 그대로 보내요. 다시 연결하려면 학생이 이름과 번호를 새로 보내야 해요.`, "연결 끊기", set("계정 연결을 끊었어요.", { acct: false })))] : []),
    // 연결을 먼저 끊었거나 계정을 바꾼 뒤에도 써야 하므로 늘 보인다. 바른 연결을 끊지 않게 여기서 바로 막지 않고, 어느 연결인지부터 고른다
    tool("잘못 연결했어요", () => open_("wrong", s), true)));
  mg.append(part("개인 링크", s.link ? "켜짐" : "꺼짐",
    tool(s.link ? "새 링크 만들기" : "링크 만들기", () => ask(`${s.name}의 ${s.link ? "새 " : ""}링크를 만들까요?`, `${s.link ? "지금 링크는 바로 막혀요. " : ""}기기를 모두 비워요. 링크는 이 학생에게만 보내 주세요. 만들면: ${if_(s, { link: true })}`, "링크 만들기", set("링크를 만든 것으로 보여 줘요(시안에는 진짜 링크가 없어요).", { link: true, dev: 0 }))),
    ...(s.link ? [tool("링크 끄기", () => ask(`${s.name}의 링크를 끌까요?`, `끄면: ${if_(s, { link: false })}`, "링크 끄기", set("링크를 껐어요.", { link: false })))] : [])));
  mg.append(part("기기", `${s.dev}/3대`, ...(s.dev ? [tool("기기 비우기", () => ask(`${s.name}의 기기를 비울까요?`, "계정 연결과 링크는 그대로예요. 다음에 쓰는 기기부터 다시 세요.", "기기 비우기", set("기기를 비웠어요.", { dev: 0 })))] : [])));
  mg.append(part("사용", now(s),
    s.on ? tool("사용 멈추기", set("사용을 멈췄어요.", { on: false })) : tool("다시 쓰게 하기", set("멈춤을 풀었어요.", { on: true })),
    tool("자료 지우기", () => ask(`${s.name}의 자료를 모두 지울까요?`, "등록, 계정 연결, 링크, 사진과 만든 자료를 모두 지우고 보내지 않은 요청도 취소해요. 되돌릴 수 없어요.", "모두 지우기", set("시안이라 지우지 않았어요.")), true)));

  d.append(sm, mg);
  li.append(el("b", s.name), el("span", state(s), "state" + (state(s) === "사용 중" ? "" : " warn")),
    el("p", `${s.acct ? "계정 연결됨" : "계정 연결 안 됨"} · 개인 링크 ${s.link ? "켜짐" : "꺼짐"} · 기기 ${s.dev}/3대`), el("p", until(s)), out, d);
  return li;
}
function draw() { $("#st-list").replaceChildren(...list.map(row)); }
function drawReq() {
  const left = reqs.filter(q => !q.done);
  $("#n-req").textContent = left.length || "";
  $("#rq-none").hidden = reqs.length > 0;
  $("#rq-list").replaceChildren(...reqs.map(q => {
    const li = el("li"), who = `${q.how} · ${q.mail}`;
    li.style.minHeight = `${q.h || 0}px`;
    if (q.done) {                                // 결과: 무엇을 했는지 · 누구의 어느 계정인지 · 지금 쓸 수 있는지 · 되돌리는 방법. 누르는 것은 없다
      const box = el("div", "", "res");
      box.setAttribute("role", "status"); box.tabIndex = -1;
      box.append(el("p", q.done, "res-t"), el("p", `${q.s.name} · ${who}`, "acc"), ...q.more.map(x => el("p", x)));
      li.append(box);
      return li;
    }
    const same = left.filter(x => x.s === q.s).length, box = el("div", "", "act"), info = el("dl", "", "info"), st = state(q.s);
    for (const [a, b] of [["로그인 방법", q.how], ["이메일", q.mail], ["요청한 때", q.at], ["연결된 계정", q.s.acct ? "있음" : "없음"], ["코칭", st === "멈춤" ? "멈춤" : until(q.s)]]) { const d = el("div"); d.append(el("dt", a), el("dd", b)); info.append(d); }
    li.append(el("b", q.s.name), info);
    if (q.s.acct) li.append(el("p", "이미 연결된 계정이 있어서 승인할 수 없어요. 계정을 바꾸려면 먼저 「학생」에서 앞 연결을 끊어 주세요.", "warn"));
    else if (same > 1) li.append(el("p", `이 학생의 요청이 ${same}개예요. 어느 계정이 본인 것인지 꼭 확인해 주세요.`, "warn"));
    const yes = el("button", "승인", "bl"), no = el("button", "거절", "bl"), tell = el("p", "카톡으로 학생에게 방금 요청했는지 확인한 뒤 승인해 주세요.", "tell");
    yes.type = no.type = "button"; yes.setAttribute("aria-label", `${q.s.name}, ${q.how} 계정 승인`); no.setAttribute("aria-label", `${q.s.name}, ${q.how} 계정 거절`);
    tell.id = `tell-${reqs.indexOf(q)}`; yes.setAttribute("aria-describedby", tell.id);
    // 처리해도 모든 줄의 높이와 남은 단추의 자리를 그대로 둔다(단추는 줄의 맨 아래, 「거절」은 늘 오른쪽).
    // 줄이나 단추가 움직이면 두 번 눌렀을 때 다른 요청까지 처리될 수 있다
    const end = (done, ...more) => { [...$("#rq-list").children].forEach((x, i) => { reqs[i].h = x.getBoundingClientRect().height; }); Object.assign(q, { done, more }); drawReq(); $("#rq-list").children[reqs.indexOf(q)].querySelector(".res").focus({ preventScroll: true }); };
    yes.addEventListener("click", () => { if (q.s.acct) return; q.s.acct = true; q.s.blocked = (q.s.blocked || []).filter(x => x !== "now"); end("승인했어요", now(q.s), "되돌리려면 「학생」에서 연결을 끊어 주세요."); });
    no.addEventListener("click", () => end("거절했어요", "학생 화면은 바로 바뀌지 않아요."));
    if (q.s.acct) box.append(no); else { li.append(tell); box.append(yes, no); }
    no.classList.add("no");
    li.append(box);
    return li;
  }));
}


let at = null, pick = "";
function open_(v, s) { at = s; pick = ""; history.pushState({}, "", `?view=${v}`); show(true); }
const bullets = (id, items) => $(id).replaceChildren(...items.map(x => el("li", x)));
function drawEdit() {
  const wait = reqs.filter(q => q.s === at && !q.done).length;
  $("#ed-h").textContent = `${at.name}의 이름과 번호 고치기`;
  $("#e-name").value = at.name; $("#e-tel").value = "";
  $("#e-tel-d").textContent = `지금 번호는 ${hide(at.tel)}이에요. 바꿀 때만 전체를 적어 주세요.`;
  bullets("#ed-what", [
    wait ? `기다리는 승인 요청 ${wait}개가 목록에서 없어져요. 학생이 다시 보내야 해요.` : "앞으로 들어오는 요청은 고친 이름과 번호로 확인해요.",
    ...(at.acct ? ["연결된 계정은 그대로예요. 맞는 계정인지 확실하지 않으면 따로 연결을 끊어 주세요."] : []),
    "저절로 승인하거나 연결하지 않아요."]);
}
function drawWrong() {
  $("#wr-h").textContent = `${at.name}: 어느 연결이 잘못됐나요?`;
  $("#wr-list").replaceChildren(...links(at).map(x => {
    const l = el("label", "", "pick1"), i = el("input"), d = el("span"), was = at.blocked && at.blocked.includes(x.id);
    i.type = "radio"; i.name = "wr"; i.value = x.id; i.checked = pick === x.id; i.disabled = Boolean(was); if (was) l.classList.add("off");
    d.append(el("b", was ? `${x.name} · 막았음` : x.name), ...x.text.map(y => el("span", y)), el("span", `요청 ${x.jobs.length}건(이어진 다시 찍기까지)`));
    l.append(i, d);
    return l;
  }));
}
function drawBlock() {
  const x = links(at).find(y => y.id === pick), sent = x.jobs.filter(y => y[2] === "보냄").length;
  $("#bl-h").textContent = `${at.name}: ${x.name}의 요청을 막을까요?`;
  bullets("#bl-what", x.id === "now" ? ["사용을 멈추고, 지금 연결을 끊고, 기기를 비워요.", "이 연결로 들어온 요청과 이어진 다시 찍기를 만들거나 보내지 않아요.", "「다시 쓰게 하기」를 눌러도 막은 요청은 보내지 않아요."]
    : [...(at.acct ? ["지금 연결은 그대로예요. 맞는지 확실하지 않으면 「사용 멈추기」도 눌러 주세요."] : []), "앞 연결로 들어온 요청과 이어진 다시 찍기를 만들거나 보내지 않아요.", "「다시 쓰게 하기」를 눌러도 막은 요청은 보내지 않아요."]);
  $("#bl-list").replaceChildren(...x.jobs.map(([when, what, st]) => { const li = el("li"); li.append(el("b", when), el("span", st, "state" + (st === "보냄" ? " warn" : "")), el("p", what)); return li; }));
  $("#bl-sent").textContent = sent ? `이미 보낸 메일 ${sent}건은 되돌릴 수 없어요. 누구에게 갔는지 따로 확인해 주세요.` : "";
}
$("#edit").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("#e-name").value.trim(), raw = $("#e-tel").value.trim(), tel = raw ? telOf(raw) : at.tel, s = at;
  const a = bad("e-name", name ? "" : "이름을 적어 주세요."), b = bad("e-tel", okTel(tel) ? "" : NOTEL);
  if (a || b) return $(a ? "#e-name" : "#e-tel").focus();
  if (nameOf(name) === nameOf(s.name) && tel === s.tel) { bad("e-name", "바뀐 것이 없어요."); return $("#e-name").focus(); }
  const other = list.filter(x => x !== s), f = () => {
    const wait = reqs.filter(q => q.s === s && !q.done);
    wait.forEach(q => reqs.splice(reqs.indexOf(q), 1));
    s.name = name; s.tel = tel; s.out = `고쳤어요. ${wait.length ? `기다리던 요청 ${wait.length}개를 목록에서 뺐어요. 학생에게 다시 보내 달라고 해 주세요. ` : ""}${now(s)}`; s.open = false;
    go("list");
  };
  twin(other, name, tel, "e-name", "이대로 고치기", f);
});
$("#pick").addEventListener("submit", e => {
  e.preventDefault();
  const c = document.querySelector("[name=wr]:checked");
  $("#wr-err").textContent = c ? "" : document.querySelector("[name=wr]:not(:disabled)") ? "잘못된 연결을 골라 주세요." : "고를 수 있는 연결이 없어요.";
  if (!c) { const first = document.querySelector("[name=wr]:not(:disabled)"); return first && first.focus(); }
  pick = c.value; history.pushState({}, "", "?view=block"); show(true);
});
$("#bl-go").addEventListener("click", () => {
  const s = at, x = links(s).find(y => y.id === pick), sent = x.jobs.filter(y => y[2] === "보냄").length;
  ask(`${x.name}의 요청을 막을까요?`, x.id === "now" ? "사용을 멈추고, 연결을 끊고, 기기를 비워요. 보내지 않은 요청도 막아요." : s.acct ? "앞 연결의 요청을 막아요. 지금 연결은 바뀌지 않아요." : "앞 연결의 요청을 막아요.", "요청 막기", () => {
    s.blocked = [...(s.blocked || []), x.id === "now" ? "now" : "old"];
    if (x.id === "now") Object.assign(s, { acct: false, on: false, dev: 0 });
    s.out = `${x.name}의 요청을 막았어요.${sent ? ` 이미 보낸 메일 ${sent}건은 따로 확인해 주세요.` : ""} ${now(s)}`; s.open = false;
    go("list");
  });
});

const VIEWS = ["req", "list", "new", "edit", "wrong", "block"];
const view = () => { const v = new URLSearchParams(location.search).get("view"); return VIEWS.includes(v) ? v : "req"; };
const okTel = v => /^010\d{8}$/.test(v), NOTEL = "010으로 시작하는 번호를 모두 적어 주세요.";
function bad(id, text) { $(`#${id}-err`).textContent = text; if (text) $(`#${id}`).setAttribute("aria-invalid", "true"); else $(`#${id}`).removeAttribute("aria-invalid"); return Boolean(text); }
/* 이름과 번호가 모두 같으면 막고, 하나만 같으면 다른 학생이 맞는지 묻는다(저절로 같은 학생으로 보지 않는다). 번호는 가려서 보여 준다 */
function twin(all, name, tel, id, yes, f) {
  const n = all.filter(s => nameOf(s.name) === nameOf(name)), t = all.filter(s => s.tel === tel);
  if (n.some(s => s.tel === tel)) { bad(id, "이름과 번호가 같은 학생이 이미 있어요."); return $(`#${id}`).focus(); }
  if (!n.length && !t.length) return f();
  ask("다른 학생이 맞나요?", `${[n.length && `이름이 같은 학생이 있어요(${hide(n[0].tel)}).`, t.length && `번호가 같은 학생이 있어요(${t[0].name}).`].filter(Boolean).join(" ")} 잘못 적은 것이 아닌지 확인해 주세요. 앞 학생은 바뀌지 않아요.`, yes, f);
}
function show(focus) {
  let v = view();
  const demo = new URLSearchParams(location.search).get("demo");
  if (["edit", "wrong", "block"].includes(v) && !at) {
    if (demo) { at = v === "edit" ? list[1] : list[0]; pick = v === "block" ? (demo === "now" ? "now" : "old") : ""; } else { history.replaceState({}, "", "?view=list"); v = "list"; }
  }
  if (v === "block" && !pick) { history.replaceState({}, "", "?view=wrong"); v = "wrong"; }
  if (["req", "list", "new"].includes(v)) { at = null; pick = ""; }
  document.querySelectorAll("main > section").forEach(s => { s.hidden = s.dataset.view !== v; });
  document.querySelectorAll(".tabs button").forEach(b => { if (b.dataset.go === (["edit", "wrong", "block"].includes(v) ? "list" : v)) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  $("#add").reset(); $("#edit").reset();           // 적던 이름과 번호를 화면에 남기지 않는다
  ["name", "tel", "end", "e-name", "e-tel"].forEach(x => bad(x, "")); $("#wr-err").textContent = "";
  if (v === "list") draw();
  if (v === "edit") drawEdit();
  if (v === "wrong") drawWrong();
  if (v === "block") drawBlock();
  reqs.forEach(q => { q.h = 0; });                 // 다른 화면에 다녀오면 높이를 새로 잡는다
  drawReq();
  if (focus) { scrollTo(0, 0); $(`[data-view=${v}] h2`).focus({ preventScroll: true }); }
}
function go(v, text = "") { history.pushState({}, "", `?view=${v}`); $("#done").textContent = ""; show(true); if (text) $("#done").textContent = text; }
addEventListener("popstate", () => { $("#done").textContent = ""; show(true); });
document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); else if (e.target.closest("[data-do=wrong]")) { history.pushState({}, "", "?view=wrong"); show(true); } });
$("#add").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("#name").value.trim(), tel = telOf($("#tel").value), end = $("#end").value;
  const a = bad("name", name ? "" : "이름을 적어 주세요."), b = bad("tel", okTel(tel) ? "" : NOTEL), c = bad("end", !end ? "끝나는 날을 골라 주세요." : end < TODAY ? "지난 날짜예요. 오늘이나 그 뒤의 날짜를 골라 주세요." : "");
  if (a || b || c) return $(a ? "#name" : b ? "#tel" : "#end").focus();
  const save = () => { list.push({ name, tel, end, on: true, acct: false, link: false, dev: 0 }); go("list", `${name}: 등록했어요. 학생에게 홈페이지에서 로그인한 뒤 이름과 전화번호를 보내 달라고 해 주세요.`); };
  // 묻는 창이 이어서 열릴 수 있어, 앞 창이 닫힌 뒤 다음 창을 연다
  twin(list, name, tel, "name", "다른 학생으로 등록", () => { if (end > FAR) setTimeout(() => ask("날짜가 맞나요?", `끝나는 날이 ${day(end)}이에요. 1년 넘게 남았어요.`, "이 날짜로 등록", save)); else save(); });
});
show(false);
