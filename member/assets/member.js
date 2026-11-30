"use strict";

(() => {
  const VIEWS = ["open", "out", "who", "asked", "notyet", "nomatch", "many", "none", "code", "expired", "limit", "email", "closed", "off", "stop", "load", "error", "changed"];
  const $ = s => document.querySelector(s);
  let checks = 0, match = true;
  
  const way = () => new URLSearchParams(location.search).get("way") === "a" ? "a" : "b";
  const FAKE = { name: "학생나", tel: "01000000002" };      
  const nameOf = v => v.normalize("NFC").replace(/\s/g, "");
  const telOf = v => v.replace(/[\s().-]/g, "").replace(/^(\+|00)82/, "").replace(/^0?10/, "010");
  const say = (k, t) => { document.querySelectorAll("[data-say]").forEach(e => { e.textContent = ""; }); setTimeout(() => { $(`[data-say=${k}]`).textContent = t; }, 60); };
  const ask = on => { $("#ask").hidden = !on; $("#ask0").hidden = on; };
  const bad = (id, text) => { $(`#${id}-err`).textContent = text; if (text) $(`#${id}`).setAttribute("aria-invalid", "true"); else $(`#${id}`).removeAttribute("aria-invalid"); return Boolean(text); };
  const read = () => { const v = new URLSearchParams(location.search).get("view"); return VIEWS.includes(v) ? v : "open"; };
  function show(focus) {
    const v = read();
    document.querySelectorAll(".cm > section").forEach(s => { s.hidden = s.dataset.view !== v; });
    document.querySelectorAll("[data-say]").forEach(e => { e.textContent = ""; });
    ask(false); checks = 0;
    $("#who").reset(); ["w-name", "w-tel"].forEach(x => bad(x, ""));
    $("#w-again").hidden = $("#w-keep").hidden = !new URLSearchParams(location.search).get("again") || way() === "a";
    $("#w-send").textContent = way() === "a" ? "확인하기" : "요청 보내기";
    $(".cm").classList.toggle("wide", v === "open");
    const inn = !["out", "load", "error"].includes(v);
    document.querySelectorAll("[data-auth-nav]").forEach(a => {      // v3 머리의 글자(로그인 ↔ 마이페이지)
      const lb = a.querySelector("[data-auth-label]");
      if (lb) lb.textContent = inn ? "마이페이지" : a.classList.contains("drawer-auth") ? "로그인 · 회원가입" : "로그인";
      a.href = `end.html?to=${inn ? "account" : "login"}`;
    });
    const h = $(`[data-view=${v}] h1`);
    document.title = `${v === "open" ? "코칭 멤버" : h.textContent} | 스누코치`;
    if (focus) { scrollTo(0, 0); h.focus({ preventScroll: true }); }
  }
  const go = v => { history.pushState({}, "", `?view=${v}${way() === "a" ? "&way=a" : ""}`); show(true); };
  addEventListener("popstate", () => show(true));
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-go],[data-do]");
    if (!b) return;
    if (b.dataset.go) return go(b.dataset.go);
    const what = b.dataset.do;
    if (what === "back") return history.length > 1 ? history.back() : go("asked");      // 보내지 않으면 앞 요청은 그대로다
    if (what === "copy") {
      try { await navigator.clipboard.writeText($("#num").textContent.replace(/\s/g, "")); say("copy", "번호를 복사했어요. 카톡에 붙여 넣어 주세요."); } catch {
        getSelection().selectAllChildren($("#num")); say("copy", "번호를 선택했어요. 복사해서 카톡에 붙여 넣어 주세요.");
      }
    } else if (what === "ready") {            
      if (++checks > 1 && match) return go("open");
      say("ready", "아직 쓸 수 없어요. 조금 뒤에 다시 확인해 주세요.");
    } else if (what === "check") {            
      if (++checks > 1) return go("open");
      say("check", "아직 연결되지 않았어요. 번호를 보냈다면 조금 뒤에 다시 확인해 주세요.");
    } else if (what === "ask") { ask(true); $("#ask-t").focus(); } else if (what === "keep") { ask(false); $("[data-do=ask]").focus(); } else if (what === "new") {
      $("#num").textContent = $("#num").textContent.trim() === "4827 1593" ? "6150 3948" : "4827 1593";
      ask(false); checks = 0;
      $("[data-do=copy]").focus({ preventScroll: true });
      say("new", "번호가 바뀌었어요. 새 번호를 카톡으로 보내 주세요.");
      setTimeout(() => $("#num").scrollIntoView({ block: "center", behavior: "instant" }), 80);      // 안내가 나온 뒤에 올린다. 빠르게 눌러도 번호가 보이게 부드럽게 움직이지 않는다
    }
  });
  $("#who").addEventListener("submit", e => {
    e.preventDefault();
    const name = nameOf($("#w-name").value), tel = telOf($("#w-tel").value);
    const a = bad("w-name", name ? "" : "이름을 적어 주세요."), b = bad("w-tel", /^010\d{8}$/.test(tel) ? "" : "010으로 시작하는 번호를 모두 적어 주세요.");      // 쓰는 모양만 본다
    if (a || b) return $(a ? "#w-name" : "#w-tel").focus();
    const same = name === FAKE.name && tel === FAKE.tel;
    if (way() === "a") return go(same ? "open" : "nomatch");
    go("asked"); match = same;                // (나): 맞았는지와 상관없이 같은 화면
  });
  show(false);
})();
