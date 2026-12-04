// 스누코치 회원 기능 — 로그인 · 회원가입 · 비밀번호 찾기 · 마이페이지 · 관리자 · 회원 후기 도구
// 인증·DB는 Supabase를 쓴다. 설정: assets/js/auth-config.js / DB 구조: supabase/migrations/
// 페이지는 <body data-auth-page="..."> 값으로 구분한다.
(function () {
  "use strict";
  const CFG = window.SNUCOACH_AUTH || {};
  const PAGE = document.body.dataset.authPage;
  const STORAGE_KEY = "snucoach-auth";
  const REMEMBER_KEY = "snucoach-auth-remember";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const TYPES = ["학생", "학부모", "기타"];
  const GRADES = ["초등", "중1", "중2", "중3", "고1", "고2", "고3", "N수", "기타"];

  // ── 휴대전화 번호: 한국 휴대전화(010 은 11자리, 011·016~019 는 10~11자리). 저장은 숫자만 ──
  // DB 의 profiles_phone_format · 트리거와 같은 규칙이다. 서버로는 항상 normalizePhone() 값을 보낸다.
  const PHONE_RE = /^(010\d{8}|01[16789]\d{7,8})$/;
  const normalizePhone = (v) => String(v == null ? "" : v).replace(/\D/g, "").replace(/^820?(1[016789])/, "0$1");
  const PHONE_EMPTY = "휴대전화 번호를 입력해 주세요.";
  const PHONE_INVALID = "휴대전화 번호를 정확히 입력해 주세요. (예: 010-1234-5678)";
  const phoneProblem = (v) => {
    const d = normalizePhone(v);
    return !d ? PHONE_EMPTY : PHONE_RE.test(d) ? "" : PHONE_INVALID;
  };
  const fmtPhone = (v) => { // 화면·CSV 표시용: 010-1234-5678
    const d = normalizePhone(v);
    return PHONE_RE.test(d) ? d.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3") : (v || "");
  };
  // 프로필 행에 그 열이 있는지. 휴대전화용 DB 설정(20261002000000_phone.sql) 적용 전이면 false → 번호 관련 화면을 숨긴다.
  // 번호는 프로필 행(profiles.phone)에서만 읽는다. 로그인 정보(user_metadata)의 값은 쓰지 않는다.
  const hasCol = (row, col) => !!row && Object.prototype.hasOwnProperty.call(row, col);
  const needsPhone = (p) => hasCol(p, "phone") && !p.phone;

  // ── 번호 확인(새 기능). 기본은 꺼짐이고, 꺼져 있으면 새 파일도 새 서버 함수도 부르지 않는다 ──
  // 서버의 답: off(꺼짐) · exempt(기준 시각까지 가입한 회원)는 지금까지의 화면을 그대로 쓴다.
  //   needed(확인 필요) · verified(확인함)이면 pvActive 가 true 다. 이때만 확인하지 않은 예전 번호 칸,
  //   번호 카드, 문자 수신 스위치를 보이지 않게 한다(저장된 값은 그대로 둔다).
  const PV_MODE = CFG.phoneVerify === true ? "on" : CFG.phoneVerify === "pilot" ? "pilot" : "off";
  const PV_STATES = ["off", "exempt", "needed", "verified", "email", "blocked"];
  const PV_FILES = { js: "assets/js/phone-verify.js?v=4", css: "assets/css/phone-verify.css?v=3" };
  // 번호 확인 안내(주인 확인 전 초안). 가입, 가입 마무리, 번호 확인, 탈퇴 화면이 모두 이 문구를 쓴다.
  // 보관 방법이 정해지면 여기에서만 바꾼다. 다른 선택의 문구는 설계.md 6장에 있다.
  const PV_NOTICE = Object.freeze({
    use: "휴대전화 번호는 중복 가입 방지와 모집 문자에 사용합니다. 모집 문자는 동의한 회원에게만 보냅니다.",
    keepRecord: "같은 번호로 문자가 너무 많이 가지 않도록, 번호를 알아보기 어렵게 바꾼 기록을 탈퇴와 관계없이 24시간 동안 남긴 뒤 정리할 때 지웁니다. 정리가 늦어지면 더 오래 남을 수 있습니다.",
    // 탈퇴할 때는 우리 서비스의 기록과 문자 발송 업체의 보관을 나눈다. 업체의 보관 기간은 확정하기 전이라 화면에 적지 않는다.
    leaveOurs: "번호 확인 문자를 요청한 적이 있다면, 우리 서비스에는 다음 기록이 더 남습니다.",
    leaveSender: "인증번호 문자를 보냈다면, 문자 발송 업체에는 번호와 문자 내용이 남습니다. 우리 서비스에서 탈퇴해도 업체의 기록이 함께 지워지지는 않습니다.",
  });
  const PV_LIMIT = 10000;
  let pvActive = false;
  let pvScreen = null; // 열려 있는 번호 확인 화면(탈퇴할 때 멈춘다)

  // 보기만 하는 서버 함수를 부른다. 함수가 없거나, 연결이 안 되거나, 10초 안에 답이 없으면 null.
  async function pvRead(name) {
    const stopper = new AbortController();
    let timer;
    try {
      const r = await Promise.race([
        Promise.resolve(sb().rpc(name).abortSignal(stopper.signal)),
        new Promise((ok) => { timer = setTimeout(() => { stopper.abort(); ok(null); }, PV_LIMIT); }),
      ]);
      return r && !r.error ? r.data : null;
    } catch (e) { return null; } finally { clearTimeout(timer); }
  }
  // 서버가 분명히 답한 상태만 쓴다. null 이면 통과시키지 않고 다시 시도하게 한다.
  async function pvStatus() {
    const data = await pvRead("phone_verify_status");
    // 읽은 시각을 함께 둔다. 가입 마무리에 오래 걸리면 번호 화면이 상태를 다시 읽는다.
    return data && PV_STATES.includes(data.state) ? { ...data, readAt: { perf: performance.now(), wall: Date.now() } } : null;
  }
  async function pvSignupOn() {
    const data = await pvRead("phone_verify_signup_on");
    return typeof data === "boolean" ? data : null;
  }
  // 번호 확인 화면의 JS 와 CSS 는 정말 필요할 때(needed)만 불러온다. 실패하면 false(다시 시도할 수 있다).
  async function loadPhoneFiles() {
    if (window.SnucoachPhoneVerify) return true;
    const css = Object.assign(document.createElement("link"), { rel: "stylesheet" });
    const js = document.createElement("script");
    const loaded = (el) => new Promise((ok) => { el.onload = () => ok(true); el.onerror = () => ok(false); });
    const wait = Promise.all([loaded(css), loaded(js)]);
    css.href = site(PV_FILES.css);
    js.src = site(PV_FILES.js);
    document.head.append(css, js);
    let timer;
    const both = await Promise.race([wait, new Promise((ok) => { timer = setTimeout(() => ok([false, false]), PV_LIMIT); })]);
    clearTimeout(timer);
    if (both[0] && both[1] && window.SnucoachPhoneVerify) return true;
    css.remove();
    js.remove();
    return false;
  }
  // 켜져 있을 때 동의 안내를 실제 처리에 맞춘다. 화면 구조가 예상과 다르면 아무것도 바꾸지 않고 false.
  //   [필수] 개인정보: 번호를 쓰는 목적 두 가지와 실제로 남는 기간을 적는다.
  //   [선택] 마케팅은 화면에 적힌 그대로 쓴다. 적힌 문구의 판(data-version)이 없는 옛 화면이면 맞추지 않는다.
  function pvConsent(box) {
    const item = (name) => { const i = box && $(`[data-agree="${name}"]`, box); return i && i.closest("li"); };
    const pri = item("privacy");
    const mkt = box && $(`[data-agree="marketing"]`, box);
    const priCells = pri ? $$("td", pri) : [];
    if (priCells.length !== 3 || !mkt || !mkt.dataset.version) return false;
    if (box.dataset.pvNotice) return true; // 이미 맞춤
    box.dataset.pvNotice = "1";
    const lines = (cell, first, texts) => {
      cell.replaceChildren(...first);
      texts.forEach((t) => cell.append(document.createElement("br"), t));
    };
    lines(priCells[0], [...priCells[0].childNodes], [PV_NOTICE.use]);
    const until = document.createElement("b");
    until.textContent = "회원 탈퇴 시까지";
    lines(priCells[2], [until, ". 로그인 기록은 3개월"], []);
    // 브라우저가 되살린 체크처럼, 바뀌기 전의 내용에 한 개인정보 동의는 쓰지 않는다. 바뀐 필수 항목만 풀고 나머지는 그대로 둔다.
    const agree = $('[data-agree="privacy"]', box);
    if (agree.checked) {
      agree.checked = false;
      const all = $("[data-agree-all]", box);
      if (all) all.checked = false;
      const more = $(".consent-more", box);
      if (more) more.open = true;
      const err = document.getElementById(box.id + "Err");
      if (err) err.textContent = "개인정보 수집·이용 안내가 바뀌었습니다. 내용을 확인하고 [필수] 개인정보 수집·이용 동의에 다시 체크해 주세요.";
    }
    return true;
  }
  // 탈퇴 전 안내, 확인 창, 탈퇴 완료 안내를 실제 처리에 맞춘다. 서버가 꺼짐이나 제외 대상이라고 답하면 부르지 않는다.
  // 상태를 모르거나 이메일 확인 전이어도 부르므로, 문자 요청이나 확인한 번호가 있다고 단정하지 않는다.
  function pvWithdrawText() {
    const texts = [["Keep", PV_NOTICE.leaveOurs + " " + PV_NOTICE.keepRecord], ["Sender", PV_NOTICE.leaveSender]];
    const zone = $(".danger-zone");
    if (zone && !$("#pvKeepNote")) {
      const list = $("ul", zone);
      const els = texts.map(([id, textContent]) => Object.assign(document.createElement(list ? "li" : "p"), { id: `pv${id}Note`, textContent }));
      if (list) list.append(...els);
      else $("summary", zone).after(...els);
    }
    const done = $("#deletedCard .auth-sub");
    if (done && !$("#pvKeepDone")) {
      done.textContent = "그동안 스누코치를 이용해 주셔서 감사합니다. 우리 서비스의 계정과 회원 정보는 삭제되었습니다. 확인한 번호가 있다면 우리 서비스에서 그 번호도 삭제되었습니다.";
      done.after(...texts.map(([id, textContent]) => Object.assign(document.createElement("p"), { id: `pv${id}Done`, className: "auth-sub", textContent })));
    }
  }
  // 로그인 토큰을 한 번만 읽고, 돌려주는 함수의 모든 요청에 똑같이 직접 넣는다. 로그인한 회원이 user 가 아니면 null.
  // 토큰을 저장하거나 기록하지 않고 세션도 쓰지 않는다. 거절되거나 답이 없으면 null 이고, 스스로 다시 시도하지 않는다.
  async function memberCall(user) {
    const { data } = await sb().auth.getSession();
    if (!data.session || data.session.user.id !== user.id) return null;
    const token = data.session.access_token;
    return async (method, path, body, prefer, missing = null) => { // missing: 서버가 그 함수가 없다고 답했을 때 돌려줄 값
      const stopper = new AbortController();
      const timer = setTimeout(() => stopper.abort(), PV_LIMIT);
      try {
        const r = await fetch(CFG.url.replace(/\/+$/, "") + path, {
          method, signal: stopper.signal, cache: "no-store", credentials: "omit", redirect: "error",
          headers: {
            apikey: CFG.key, Authorization: "Bearer " + token,
            ...(body ? { "Content-Type": "application/json" } : {}), ...(prefer ? { Prefer: prefer } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        if (r.status === 404 && missing && (await r.json()).code === "PGRST202") return missing;
        return r.ok ? await r.json() : null;
      } catch (e) { return null; } finally { clearTimeout(timer); }
    };
  }
  // 지금 로그인한 회원이 그대로인지. 모르면 false. 여기서 읽은 토큰은 쓰지 않는다.
  async function stillMember(user) {
    try {
      const { data } = await sb().auth.getSession();
      return !!data.session && data.session.user.id === user.id;
    } catch (e) { return false; }
  }
  // 미리 열려 있던 옛 가입 화면이 로그인 정보에 남긴 두 값(확인하지 않은 번호, 문자 동의)만 비운다.
  // 서버가 "켜져 있던 기간에 가입한 회원"이라고 답한 본인에게만 한다(clear_meta). 서버도 가입 시각만 보며,
  // 회원이 어느 화면에서 값을 보냈는지는 알지 못한다(01_install.sql 의 joined_while_on).
  // supabase-js 의 updateUser 는 실행할 때의 세션을 다시 읽고 답을 받은 뒤 저장하므로, 다른 탭에서 회원이 바뀌면 안전하지 않다.
  // 그래서 토큰을 한 번만 읽어 "대상인지 묻기"와 "비우기"에 똑같이 직접 넣는다(memberCall).
  // 확실하지 않거나 실패하면 값을 그대로 두고, 다음에 열 때 다시 확인한다. 이 값은 번호 확인이나 문자 동의에 쓰지 않는다.
  async function clearOldPhoneMeta(user) {
    const has = (u) => ["phone", "marketing_sms"].filter((k) => hasCol(u.user_metadata, k));
    if (!has(user).length) return;
    try {
      const ask = await memberCall(user);
      if (!ask) return;
      const now = await ask("GET", "/auth/v1/user");
      if (!now || now.id !== user.id || !has(now).length) return;
      const status = await ask("POST", "/rest/v1/rpc/phone_verify_status", {});
      if (!status || status.clear_meta !== true) return;
      if (!(await stillMember(user))) return;
      const done = await ask("PUT", "/auth/v1/user", { data: Object.fromEntries(has(now).map((k) => [k, null])) });
      if (!done || done.id !== user.id) return;   // 확인하지 못했다. 다음에 다시 본다
    } catch (e) { /* 다음에 다시 확인 */ }
  }

  // ── 다른 사이트의 프레임 안에서 열리면(클릭재킹) 회원 화면을 띄우지 않는다 ──
  // GitHub Pages 는 X-Frame-Options 헤더를 붙일 수 없어 스크립트로 막는다.
  if (PAGE && window.top !== window.self) {
    const main = document.querySelector("main");
    if (main) main.replaceChildren(Object.assign(document.createElement("p"), {
      className: "auth-loading",
      textContent: "보안을 위해 이 페이지는 스누코치 사이트에서 직접 열어 주세요.",
    }));
    return;
  }

  // ── 설정 점검: 비어 있거나, 공개되면 안 되는 비밀 키가 들어 있으면 멈춘다 ──
  function configProblem() {
    if (!CFG.url || !CFG.key) return "missing";
    if (/^sb_secret_/i.test(CFG.key)) return "secret";
    const parts = CFG.key.split(".");
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (payload.role && payload.role !== "anon") return "secret";
      } catch (e) { /* JWT 가 아니면 서버가 판단한다 */ }
    }
    return null;
  }

  // ── 로그인 유지: 체크하면 localStorage(브라우저를 닫아도 유지), 해제하면 sessionStorage(탭을 닫으면 로그아웃) ──
  function tryDo(fn, fallback) { try { return fn(); } catch (e) { return fallback; } }
  const remember = {
    get: () => tryDo(() => localStorage.getItem(REMEMBER_KEY) !== "0", true),
    set: (on) => tryDo(() => localStorage.setItem(REMEMBER_KEY, on ? "1" : "0")),
  };
  const storage = {
    getItem: (k) => tryDo(() => localStorage.getItem(k), null) ?? tryDo(() => sessionStorage.getItem(k), null),
    setItem: (k, v) => {
      // 인증 메일·카카오 로그인용 확인값(code-verifier)은 새 탭에서도 읽혀야 해서 항상 localStorage
      const persistent = remember.get() || k.endsWith("-code-verifier");
      tryDo(() => (persistent ? sessionStorage : localStorage).removeItem(k));
      tryDo(() => (persistent ? localStorage : sessionStorage).setItem(k, v));
    },
    removeItem: (k) => {
      tryDo(() => localStorage.removeItem(k));
      tryDo(() => sessionStorage.removeItem(k));
    },
  };

  let client = null;
  function sb() {
    if (!client) {
      client = window.supabase.createClient(CFG.url, CFG.key, {
        auth: {
          storageKey: STORAGE_KEY,
          storage,
          flowType: "pkce",
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true,
        },
      });
    }
    return client;
  }

  // ── 오류 문구 ──
  const ERR = {
    invalid_credentials: "이메일 또는 비밀번호가 맞지 않습니다.",
    email_not_confirmed: "이메일 인증이 아직 끝나지 않았습니다. 가입할 때 받은 메일의 [이메일 인증하기]를 눌러 주세요.",
    user_already_exists: "이미 가입한 이메일입니다. 로그인하거나 비밀번호를 찾아 주세요.",
    email_exists: "이미 가입한 이메일입니다. 로그인하거나 비밀번호를 찾아 주세요.",
    weak_password: "비밀번호가 너무 쉽습니다. 8자 이상, 영문과 숫자를 섞어 주세요.",
    same_password: "지금 쓰는 비밀번호와 다른 비밀번호를 정해 주세요.",
    current_password_required: "현재 비밀번호를 입력해 주세요.",
    current_password_mismatch: "현재 비밀번호가 맞지 않습니다.",
    over_email_send_rate_limit: "메일을 너무 자주 요청했습니다. 잠시 뒤 다시 시도해 주세요.",
    over_request_rate_limit: "요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.",
    email_address_invalid: "사용할 수 없는 이메일 주소입니다. 다른 주소를 입력해 주세요.",
    email_address_not_authorized: "지금은 메일을 보낼 수 없습니다. 카카오톡 채널로 문의해 주세요.",
    signup_disabled: "지금은 회원가입을 받지 않고 있습니다.",
    email_provider_disabled: "지금은 이메일 가입·로그인을 받지 않고 있습니다.",
    otp_expired: "링크가 만료되었거나 이미 사용되었습니다. 다시 요청해 주세요.",
    flow_state_expired: "링크가 만료되었습니다. 다시 요청해 주세요.",
    flow_state_not_found: "링크가 만료되었거나 이미 사용되었습니다. 다시 요청해 주세요.",
    bad_code_verifier: "메일을 요청한 브라우저에서 링크를 열어 주세요.",
    session_not_found: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
    refresh_token_not_found: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
    user_not_found: "계정을 찾을 수 없습니다.",
    user_banned: "이용이 제한된 계정입니다. 카카오톡 채널로 문의해 주세요.",
    validation_failed: "입력한 내용을 다시 확인해 주세요.",
    "42501": "권한이 없습니다. 다시 로그인해 주세요.",
    "23514": "입력한 내용을 다시 확인해 주세요.",
    PGRST204: "지금은 저장할 수 없습니다. 잠시 뒤 다시 시도해 주세요.",
    "42703": "지금은 저장할 수 없습니다. 잠시 뒤 다시 시도해 주세요.",
  };
  function errText(error) {
    if (!error) return "";
    const code = error.code || (error.details && error.details.code);
    if (code && ERR[code]) return ERR[code];
    if (error.name === "AuthRetryableFetchError" || error.name === "TypeError" || /fetch|network|load failed/i.test(error.message || "")) {
      return "서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.";
    }
    if (error.status === 429) return ERR.over_request_rate_limit;
    return "문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요." + (code || error.message ? ` (${code || error.message})` : "");
  }
  // 서버(DB CHECK)가 번호 형식을 거절한 경우
  const isPhoneFormatErr = (e) => !!e && e.code === "23514" && /profiles_phone_format/.test(e.message || "");
  // 마케팅 정보(광고성 정보) 수신 동의·철회 처리 결과(전송자 · 처리 일자 · 내용)
  const mktResult = (iso, channel, agreed) => `스누코치는 ${fmtDate(iso)}에 회원님의 마케팅 정보${channel ? `(${channel})` : ""} 수신 ${agreed ? "동의를" : "동의 철회를"} 처리했습니다.`;
  const optInNote = (p) => { // 가입 완료 안내에 덧붙인다(동의한 채널만)
    const ch = [p.marketing_opt_in && "이메일", !pvActive && p.marketing_sms_opt_in && "문자"].filter(Boolean);
    return ch.length ? " " + mktResult(p.marketing_opt_in ? p.marketing_opt_in_at : p.marketing_sms_opt_in_at, ch.join("·"), true) : "";
  };
  const isNetworkError = (e) => !!e && (e.name === "AuthRetryableFetchError" || e.status === 0 || /fetch|network|load failed/i.test(e.message || ""));

  // ── 화면 도우미 ──
  function msg(el, text, kind = "error") {
    if (!el) return;
    el.className = `auth-msg is-${kind}`;
    el.textContent = text || "";
    el.hidden = !text;
  }
  function show(el, on = true) { if (el) el.hidden = !on; }
  function focusEl(el) { if (el) { el.focus({ preventScroll: false }); } }
  async function busy(btn, label, fn) {
    const old = Array.from(btn.childNodes);
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.textContent = label;
    try { return await fn(); } finally {
      btn.replaceChildren(...old);
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
    }
  }
  function cooldown(btn, seconds) {
    const label = btn.textContent;
    btn.disabled = true;
    let left = seconds;
    const tick = () => {
      if (left <= 0) { btn.disabled = false; btn.textContent = label; return; }
      btn.textContent = `${label} (${left}초 후 가능)`;
      left -= 1;
      setTimeout(tick, 1000);
    };
    tick();
  }
  function setErr(input, errEl, text) {
    if (input) input.setAttribute("aria-invalid", text ? "true" : "false");
    if (errEl) errEl.textContent = text || "";
    return !text;
  }
  const site = (path) => new URL(path, location.href).href;
  function cleanUrl() { history.replaceState(history.state, "", location.pathname); }
  function nextUrl(fallback = "account.html") {
    const raw = new URLSearchParams(location.search).get("next");
    if (!raw) return fallback;
    try {
      const u = new URL(raw, location.href);
      if (u.origin !== location.origin || /\/(login|signup)\.html$/.test(u.pathname)) return fallback;
      return u.pathname + u.search + u.hash;
    } catch (e) { return fallback; }
  }
  const fmtDate = (iso) => (iso ? new Intl.DateTimeFormat("ko-KR", { dateStyle: "long", timeZone: "Asia/Seoul" }).format(new Date(iso)) : "-");
  const fmtDateTime = (iso) => (iso ? new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" }).format(new Date(iso)) : "-");
  function setNavSignedOut() {
    $$("[data-auth-nav]").forEach((a) => {
      a.setAttribute("href", a.getAttribute("href").replace("account.html", "login.html"));
      const lb = a.querySelector("[data-auth-label]");
      if (lb) lb.textContent = a.classList.contains("drawer-auth") ? "로그인 · 회원가입" : "로그인";
    });
  }

  // ── 비밀번호 보기 버튼 ──
  $$(".pw-toggle").forEach((b) => b.addEventListener("click", () => {
    const input = document.getElementById(b.getAttribute("aria-controls"));
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    b.textContent = reveal ? "숨기기" : "보기";
    b.setAttribute("aria-pressed", String(reveal));
  }));

  // ── 입력 검사 ──
  function pwProblem(pw) {
    if (!pw) return "비밀번호를 입력해 주세요.";
    if (pw.length < 8) return "8자 이상 입력해 주세요.";
    if (pw.length > 72) return "72자 이하로 입력해 주세요.";
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "영문과 숫자를 함께 써 주세요.";
    return "";
  }
  function checkNewPassword(pwInput, pw2Input) {
    const e1 = pwProblem(pwInput.value);
    const ok1 = setErr(pwInput, document.getElementById(pwInput.id + "Err"), e1);
    const e2 = pw2Input.value !== pwInput.value ? "비밀번호가 서로 다릅니다." : "";
    const ok2 = setErr(pw2Input, document.getElementById(pw2Input.id + "Err"), e2);
    if (!ok1) return pwInput;
    if (!ok2) return pw2Input;
    return null;
  }

  // 이름·휴대전화 번호·회원 구분·학년 (회원가입·가입 마무리·내 정보 공통)
  function profileForm(form, prefix) {
    const name = $(`#${prefix}Name`, form);
    const phone = $(`#${prefix}Phone`, form); // 브라우저에 남은 옛 화면에는 없다
    const phoneErr = $(`#${prefix}PhoneErr`, form);
    let phoneOn = !!phone; // 번호를 받고 보내는 상태인지
    const grade = $(`#${prefix}Grade`, form);
    const typeSet = $(`#${prefix}Type`, form);
    const gradeLabel = $("[data-grade-label]", form);
    const radios = $$('input[name="member_type"]', form);
    const syncLabel = () => {
      const t = (radios.find((r) => r.checked) || {}).value;
      gradeLabel.textContent = t === "학부모" ? "자녀 학년" : "학년";
    };
    const gradeErrEl = $(`#${prefix}GradeErr`, form);
    radios.forEach((r) => r.addEventListener("change", () => {
      syncLabel();
      typeSet.classList.remove("is-invalid");
      $(`#${prefix}TypeErr`, form).textContent = "";
    }));
    // 칸을 벗어날 때 형식이 맞으면 010-1234-5678 꼴로 보여 준다(입력 중에는 건드리지 않는다)
    if (phone) phone.addEventListener("blur", () => { if (!phoneProblem(phone.value)) phone.value = fmtPhone(phone.value); });
    return {
      fill(p) {
        name.value = p.name || "";
        radios.forEach((r) => { r.checked = r.value === p.member_type; });
        grade.value = GRADES.includes(p.grade) ? p.grade : "";
        syncLabel();
        this.syncPhone(p);
      },
      // 번호 칸만 프로필 행에 맞춘다(이름·구분·학년 칸에 입력해 둔 값은 건드리지 않는다)
      syncPhone(p) {
        if (!phone) return;
        // DB 설정 전이면 받지 않는다. 내 정보(pf)는 번호가 아직 없으면 숨긴다:
        // 기존 회원의 첫 입력은 수집 안내가 있는 카드(#phoneCard)에서만 받는다.
        phoneOn = !pvActive && hasCol(p, "phone") && !(prefix === "pf" && !p.phone);
        phone.closest(".field").hidden = !phoneOn;
        phone.value = phoneOn ? fmtPhone(p.phone) : "";
        setErr(phone, phoneErr, "");
      },
      // 가입 화면: 번호 확인이 켜져 있으면 번호를 받지도 보내지도 않는다(false). 꺼져 있으면 원래대로(true).
      usePhone(on) {
        if (!phone) return;
        phoneOn = on;
        phone.closest(".field").hidden = !on;
        if (!on) { phone.value = ""; setErr(phone, phoneErr, ""); }
      },
      read() {
        const v = {
          name: name.value.trim(),
          member_type: (radios.find((r) => r.checked) || {}).value || null,
          grade: grade.value || null,
        };
        if (phoneOn) v.phone = normalizePhone(phone.value);
        return v;
      },
      // 첫 번째 잘못된 칸을 돌려준다(없으면 null)
      validate() {
        const v = this.read();
        let first = null;
        const nameErr = !v.name ? "이름을 입력해 주세요." : v.name.length > 20 ? "20자 이하로 입력해 주세요." : "";
        if (!setErr(name, $(`#${prefix}NameErr`, form), nameErr)) first = first || name;
        if (phoneOn && !setErr(phone, phoneErr, phoneProblem(phone.value))) first = first || phone;
        const typeErr = TYPES.includes(v.member_type) ? "" : "회원 구분을 골라 주세요.";
        typeSet.classList.toggle("is-invalid", !!typeErr);
        $(`#${prefix}TypeErr`, form).textContent = typeErr;
        if (typeErr) first = first || radios[0];
        const gradeErr = !GRADES.includes(v.grade) ? "학년을 골라 주세요." : "";
        if (!setErr(grade, gradeErrEl, gradeErr)) first = first || grade;
        return first;
      },
      // 서버가 번호 형식을 거절했을 때 번호 칸에 표시한다
      phoneError(text) { if (phone) { setErr(phone, phoneErr, text); focusEl(phone); } return !!phone; },
    };
  }

  // 화면 안의 안내 창. "yes"(동의하고 가입) | "no"(동의하지 않고 가입) | ""(닫음)
  function offerMarketing() {
    return new Promise((ok) => {
      const make = (tag, props, ...kids) => {
        const el = Object.assign(document.createElement(tag), props);
        el.append(...kids);
        return el;
      };
      const text = make("p", { className: "auth-sub", id: "adAskText", tabIndex: -1, textContent: "동의하시면 중요한 입시 소식과 새 자료, 코칭 모집 소식을 가장 먼저 안내해 드립니다." });
      const yes = make("button", { type: "button", className: "btn btn-line auth-btn", id: "adYes", textContent: "동의하고 가입" });
      const no = make("button", { type: "button", className: "btn btn-line auth-btn", id: "adNo", textContent: "동의하지 않고 가입" });
      const box = make("dialog", { className: "auth-card", id: "adAsk" },
        make("style", { textContent: "#adAsk{width:calc(100% - 32px);max-width:420px;margin:auto}#adAsk::backdrop{background:rgba(0,0,0,.45)}#adAskText:focus{outline:none}#adNo{margin-top:12px}" }),
        text, yes, no);
      box.setAttribute("aria-labelledby", "adAskText");
      if (!box.showModal) { ok("no"); return; }
      // 단추를 누르면 바로 답한다. 화면이 가려지면 close 이벤트가 늦어 가입이 멈출 수 있다. Esc 처럼 창만 닫으면 "" 이다.
      let ended = false;
      const end = (answer) => {
        if (ended) return;
        ended = true;
        if (box.open) box.close();
        box.remove();
        ok(answer);
      };
      yes.addEventListener("click", () => end("yes"));
      no.addEventListener("click", () => end("no"));
      box.addEventListener("close", () => end(""));
      document.body.append(box);
      box.showModal();
      focusEl(text);   // 단추에 초점을 두면 Enter 를 한 번 더 눌러 뜻하지 않게 동의할 수 있다
    });
  }

  // 약관 동의 묶음: 전체 동의 ↔ 개별 항목
  function consentBox(box, prefix) {
    const all = $("[data-agree-all]", box);
    const items = $$("[data-agree]", box);
    const sync = () => { all.checked = items.every((i) => i.checked); };
    all.addEventListener("change", () => { items.forEach((i) => { i.checked = all.checked; }); clear(); });
    items.forEach((i) => i.addEventListener("change", () => { sync(); clear(); }));
    const err = document.getElementById(`${prefix}ConsentErr`);
    const mkt = items.find((i) => i.dataset.agree === "marketing");
    let offered = false;
    function clear() { if (items.filter((i) => i.dataset.agree !== "marketing").every((i) => i.checked)) { box.classList.remove("is-invalid"); err.textContent = ""; } }
    return {
      version: () => mkt.dataset.version,   // 화면에 적힌 선택 동의 문구의 판
      // 필수 항목에 모두 동의하고 선택 항목만 빠졌을 때 한 번만 묻는다. 창을 닫기만 하면 동의하지 않고, 가입도 이어 가지 않는다(false).
      async offer() {
        if (mkt.checked || offered) return true;
        offered = true;
        const answer = await offerMarketing();
        if (answer === "yes") { mkt.checked = true; sync(); }
        return answer !== "";
      },
      read: () => Object.fromEntries(items.map((i) => [i.dataset.agree, i.checked])),
      // 고른 값을 알 수 없을 때: 모두 비우고 처음부터 다시 고르게 한다(선택 항목을 빼면 다시 묻는다)
      reset() { [all, ...items].forEach((i) => { i.checked = false; }); offered = false; },
      lock(on) { [all, ...items].forEach((i) => { i.disabled = on; }); },
      validate() {
        const v = this.read();
        const missing = !v.age ? "만 14세 이상인지 확인해 주세요." : !v.terms || !v.privacy ? "필수 약관에 동의해 주세요." : "";
        box.classList.toggle("is-invalid", !!missing);
        err.textContent = missing;
        return missing ? items.find((i) => i.dataset.agree !== "marketing" && !i.checked) : null;
      },
    };
  }

  // 카카오싱크: 카카오 동의 화면에서 이름 · 카카오계정 전화번호와 서비스 약관(필수 셋 + 마케팅 선택)을 함께 받는다.
  // auth-config.js 의 kakaoSync 가 true 일 때만 쓴다. 없으면 카카오 로그인은 지금과 같고, 카카오 회원도 문자로 확인한다.
  // 태그는 카카오 콘솔의 약관 태그, 14번 SQL, 작업 프로그램(kakao_worker.py)과 같아야 한다.
  const KAKAO_SYNC = CFG.kakaoSync === true;
  const KAKAO_SCOPES = "name,phone_number";
  const KAKAO_TERMS = "terms,privacy,age14,marketing";
  const isKakao = (user) => !!(user && user.app_metadata && user.app_metadata.provider === "kakao");
  // 구글·카카오 로그인 버튼 (auth-config.js 에서 켠 것만 보인다)
  const PROVIDER_NAMES = { email: "이메일", google: "구글", kakao: "카카오" };
  const oauthEnabled = () => ["google", "kakao"].filter((p) => CFG[p]);
  function wireOAuth(beforeRedirect) {
    const enabled = oauthEnabled();
    if (!enabled.length) return;
    $$("[data-auth-social]").forEach((el) => show(el));
    $$("[data-oauth]").forEach((btn) => {
      const provider = btn.dataset.oauth;
      if (!enabled.includes(provider)) return;
      show(btn);
      btn.addEventListener("click", async () => {
        if (beforeRedirect) beforeRedirect();
        await busy(btn, `${PROVIDER_NAMES[provider]}로 이동 중…`, async () => {
          const sync = provider === "kakao" && KAKAO_SYNC ? { scopes: KAKAO_SCOPES, queryParams: { service_terms: KAKAO_TERMS } } : {};
          const { error } = await sb().auth.signInWithOAuth({ provider, options: { redirectTo: site("account.html"), ...sync } });
          if (error) msg($("#authMsg"), errText(error));
        });
      });
    });
  }

  // ── 보던 곳으로 돌아가기: 우리 지도 네 개와 코칭 멤버(member.html)만 허용한다 ──
  // 메일 인증이나 문자 인증을 거치면 주소의 next 가 사라지므로, 지도 주소와 시각만 이 브라우저에 2시간 둔다.
  // 저장된 값도 쓰기 전에 다시 확인한다. 글이나 회원 정보는 저장하지 않는다.
  const MAP_RETURN = "snucoach-map-return";
  const MEMBER_PAGE = "member.html";
  const MAP_PATH = /^(?:member\.html|map\/(?:baekji|bimunhak|jikjeon|suhak)\/(?:index\.html)?(?:#[A-Za-z0-9_-]{1,40})?)$/;
  const mapReturn = {
    here: () => ((location.pathname.match(/\/(map\/[a-z]+\/(?:index\.html)?)$/) || [])[1] || "") + location.hash,
    save(path) { if (MAP_PATH.test(path || "")) tryDo(() => localStorage.setItem(MAP_RETURN, JSON.stringify({ path, at: Date.now() }))); },
    clear() { tryDo(() => localStorage.removeItem(MAP_RETURN)); },
    read() {
      const v = tryDo(() => JSON.parse(localStorage.getItem(MAP_RETURN) || "null"), null);
      const age = v ? Date.now() - v.at : -1;
      return v && typeof v.path === "string" && MAP_PATH.test(v.path) && age >= 0 && age < 2 * 60 * 60 * 1000 ? v.path : "";
    },
    go() { // 로그인 화면들은 사이트 맨 위 폴더에 있다
      const path = this.read();
      if (path) { this.clear(); location.replace(path); }
      return !!path;
    },
  };

  async function resendSignup(email, out, btn) {
    const { error } = await sb().auth.resend({ type: "signup", email, options: { emailRedirectTo: site("account.html") } });
    if (error) { msg(out, errText(error)); return; }
    msg(out, "인증 메일을 다시 보냈습니다. 메일함을 확인해 주세요.", "ok");
    if (btn) cooldown(btn, 60);
  }

  // ─────────────────────────────────────────────────────────
  // 로그인
  async function pageLogin() {
    if (!/reviews\.html/.test(nextUrl())) tryDo(() => sessionStorage.removeItem(RETURN_KEY)); // 후기 화면에서 온 로그인이 아니면 돌아오기 표시를 지운다
    const form = $("#loginForm");
    const out = $("#authMsg");
    const rememberBox = $("#loginRemember");
    const q = new URLSearchParams(location.search);
    mapReturn.save(q.get("next"));
    const notice = {
      expired: ["로그인이 만료되었습니다. 다시 로그인해 주세요.", "info"],
      verified: ["인증 링크를 확인했습니다. 로그인해 주세요.", "ok"],
      "signed-out-all": ["모든 기기에서 로그아웃했습니다.", "ok"],
    }[q.get("m")];
    if (notice) msg(out, ...notice);

    rememberBox.checked = remember.get();
    wireOAuth(() => remember.set(rememberBox.checked));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("#loginEmail").value.trim();
      const password = $("#loginPw").value;
      if (!EMAIL_RE.test(email) || !password) {
        msg(out, "이메일과 비밀번호를 입력해 주세요.");
        focusEl(!EMAIL_RE.test(email) ? $("#loginEmail") : $("#loginPw"));
        return;
      }
      remember.set(rememberBox.checked);
      await busy($('button[type="submit"]', form), "로그인 중…", async () => {
        const { error } = await sb().auth.signInWithPassword({ email, password });
        if (!error) { location.replace(nextUrl()); return; }
        msg(out, errText(error));
        if (error.code === "email_not_confirmed") {
          const actions = document.createElement("div");
          actions.className = "msg-actions";
          const b = document.createElement("button");
          b.type = "button";
          b.className = "link";
          b.textContent = "인증 메일 다시 보내기";
          b.addEventListener("click", () => busy(b, "보내는 중…", () => resendSignup(email, out)));
          actions.append(b);
          out.append(actions);
        } else {
          $("#loginPw").select();
        }
      });
    });

    const { data: { session } } = await sb().auth.getSession();
    if (session) location.replace(nextUrl());
  }

  // ─────────────────────────────────────────────────────────
  // 회원가입
  async function pageSignup() {
    mapReturn.save(new URLSearchParams(location.search).get("next"));
    const form = $("#signupForm");
    const out = $("#authMsg");
    wireOAuth(() => remember.set(true));
    const prof = profileForm(form, "su");
    const consent = consentBox($("#suConsent"), "su");
    const email = $("#suEmail");
    const pw = $("#suPw");
    const pw2 = $("#suPw2");

    // 번호 확인이 켜져 있으면 번호는 로그인한 뒤 account.html 에서 한 번만 받는다.
    // 서버의 답을 받기 전에는 번호 칸을 숨기고, 가입 단추를 누를 때 다시 확인한다.
    let pvOn = PV_MODE === "on" ? null : false; // null: 아직 모름
    // 동의 내용도 이 답에 따라 달라지므로, 정해지기 전에는 동의할 수 없게 한다. PV_MODE 가 "on"이 아니면 화면을 바꾸지 않는다.
    let consentWait = null;
    const lockConsent = (text) => {
      if (!consentWait) {
        consentWait = Object.assign(document.createElement("p"), { className: "field-hint", id: "pvConsentWait" });
        consentWait.setAttribute("role", "status");
        $("#suConsent").after(consentWait);
      }
      consentWait.textContent = text;
      consentWait.hidden = !text;
      $$("input", $("#suConsent")).forEach((i) => { i.disabled = !!text; });
    };
    const CONSENT_UNKNOWN = "동의 내용을 확인하지 못해 아직 동의할 수 없습니다. 아래 가입 버튼을 누르면 다시 확인합니다.";
    const setPv = (on) => {
      if (on && !pvConsent($("#suConsent"))) return false;
      pvOn = on;
      prof.usePhone(!on);
      if (consentWait) lockConsent("");
      return true;
    };
    if (PV_MODE === "on") {
      prof.usePhone(false);
      lockConsent("동의 내용을 확인하고 있습니다. 확인이 끝나면 동의할 수 있습니다.");
      pvSignupOn().then((on) => { if (pvOn === null && (on === null || !setPv(on))) lockConsent(CONSENT_UNKNOWN); });
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg(out, "");
      if (PV_MODE === "on") {
        const on = await busy($('button[type="submit"]', form), "확인하는 중…", pvSignupOn);
        let stopText = "";
        if (on === null) stopText = "가입 설정을 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
        else if (pvOn === null) stopText = setPv(on) ? "가입 화면을 새로 맞췄습니다. 내용을 확인하고 다시 눌러 주세요." : "새 화면을 불러오지 못했습니다. 페이지를 새로고침해 주세요.";
        else if (pvOn !== on) stopText = "가입 설정이 바뀌었습니다. 페이지를 새로고침한 뒤 다시 입력해 주세요.";
        if (pvOn === null) lockConsent(CONSENT_UNKNOWN);
        if (stopText) {
          msg(out, stopText);
          out.scrollIntoView({ block: "center" });
          return;
        }
      }
      const emailVal = email.value.trim();
      const bad = [
        setErr(email, $("#suEmailErr"), EMAIL_RE.test(emailVal) ? "" : "이메일 주소를 정확히 입력해 주세요.") ? null : email,
        checkNewPassword(pw, pw2),
        prof.validate(),
        consent.validate(),
      ].find(Boolean);
      if (bad) { focusEl(bad); return; }

      if (pvOn === true && !(await consent.offer())) return;

      const p = prof.read();
      const c = consent.read();
      const hasPhone = hasCol(p, "phone");
      remember.set(true);
      await busy($('button[type="submit"]', form), "가입하는 중…", async () => {
        const { data, error } = await sb().auth.signUp({
          email: emailVal,
          password: pw.value,
          options: {
            emailRedirectTo: site("account.html"),
            data: {
              name: p.name, member_type: p.member_type, grade: p.grade,
              agree_terms: c.terms, agree_privacy: c.privacy, agree_age: c.age,
              // 새 회원의 선택은 예전 칸에 저장하지 않는다. 동의했을 때만 문구의 판을 보내고, 계정을 만드는 순간 서버가 저장한다.
              marketing: pvOn === true ? false : c.marketing, ...(pvOn === true && c.marketing ? { ad_version: consent.version() } : {}),
              // 번호 칸이 있는 화면(문구가 ‘이메일·문자’)에서만 번호와 문자 수신 동의를 보낸다
              ...(hasPhone ? { phone: p.phone, marketing_sms: c.marketing } : {}),
            },
          },
        });
        if (error) {
          msg(out, errText(error));
          if (error.code === "weak_password") focusEl(pw);
          else out.scrollIntoView({ block: "center", behavior: "smooth" });
          return;
        }
        // 마지막 선택이 거절이었다는 것만 계정 ID 로 기억한다. 동의했으면 같은 계정의 기억을 지운다.
        if (pvOn === true && data.user && data.user.id) {
          if (!c.marketing) adNo.save(data.user.id);
          else if (adNo.read() === data.user.id) adNo.clear();
        }
        if (data.session) { location.replace("account.html?welcome=1"); return; }
        // 이메일 인증 대기
        $("#doneEmail").textContent = emailVal;
        if (pvOn === true) { // 메일 인증 뒤에 번호 확인이 남았다고 알린다
          const button = document.createElement("b");
          button.textContent = "[이메일 인증하기]";
          // auth.css 는 이 칸의 굵은 글씨(긴 이메일용)를 글자 단위로 끊는다. 단추 이름은 낱말 단위로 끊고 넘치지 않게 한다.
          button.style.wordBreak = "keep-all";
          button.style.overflowWrap = "anywhere";
          $("#doneEmail").parentElement.replaceChildren($("#doneEmail"), " 로 보낸 메일에서 ", button,
            "를 눌러 주세요. 그다음 로그인해서 휴대전화 번호를 확인해 주세요. 링크는 1시간 동안 유효합니다.");
        }
        const doneConsent = $("#doneConsent"); // 수신 동의 처리 결과 안내
        if (doneConsent && c.marketing && pvOn !== true) { // 새 회원의 선택은 마이페이지에서 서버의 값으로 보여 준다
          doneConsent.textContent = mktResult(new Date().toISOString(), hasPhone ? "이메일·문자" : "이메일", true);
          show(doneConsent);
        }
        show($("#signupCard"), false);
        show($("#signupDone"));
        focusEl($("#doneTitle"));
        const resend = $("#resendBtn");
        cooldown(resend, 60);
        resend.addEventListener("click", () => busy(resend, "보내는 중…", () => resendSignup(emailVal, $("#doneMsg"), resend)));
      });
    });

    const { data: { session } } = await sb().auth.getSession();
    if (session) location.replace("account.html");
  }

  // ─────────────────────────────────────────────────────────
  // 비밀번호 찾기 · 재설정
  async function pageReset() {
    const q = new URLSearchParams(location.search);
    const h = new URLSearchParams(location.hash.slice(1));
    const loading = $("#pageLoading");
    let recovery = false;
    sb().auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") recovery = true; });

    const showRequest = (text) => {
      show(loading, false);
      show($("#reqCard"));
      if (text) msg($("#authMsg"), text);
      wireRequest();
    };
    const showNew = () => {
      show(loading, false);
      show($("#reqCard"), false);
      show($("#newCard"));
      focusEl($("#newTitle"));
      wireNew();
    };

    // ① 한국어 메일 템플릿 링크: ?token_hash=…&type=recovery (다른 기기에서 열어도 된다)
    const tokenHash = q.get("token_hash");
    if (tokenHash && q.get("type") === "recovery") {
      cleanUrl();
      const { error } = await sb().auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (error) { showRequest("링크가 만료되었거나 이미 사용되었습니다. 아래에서 다시 요청해 주세요."); return; }
      showNew();
      return;
    }
    // ② 기본 메일 템플릿 링크: ?code=… (요청한 브라우저에서만 된다)
    const hadCode = q.has("code");
    const urlError = q.get("error_description") || h.get("error_description");
    const { error: initError } = await sb().auth.initialize();
    if (hadCode || urlError) cleanUrl();
    if (urlError || initError) { showRequest("링크가 만료되었거나 이미 사용되었습니다. 아래에서 다시 요청해 주세요."); return; }
    await new Promise((r) => setTimeout(r, 0)); // PASSWORD_RECOVERY 알림은 초기화 직후에 온다
    const { data: { session } } = await sb().auth.getSession();
    if (session && (recovery || hadCode)) { showNew(); return; }
    if (hadCode) { showRequest("재설정 링크는 메일을 요청한 브라우저에서 열어야 합니다. 여기서 다시 요청해 주세요."); return; }
    showRequest();
  }

  function wireRequest() {
    if (wireRequest.done) return;
    wireRequest.done = true;
    if (oauthEnabled().length) $$("[data-auth-social]").forEach((el) => show(el));
    const form = $("#reqForm");
    const out = $("#authMsg");
    const send = async (email, outEl) => {
      const { error } = await sb().auth.resetPasswordForEmail(email, { redirectTo: site("reset-password.html") });
      if (error) { msg(outEl, errText(error)); return false; }
      return true;
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("#reqEmail").value.trim();
      if (!EMAIL_RE.test(email)) { msg(out, "이메일 주소를 정확히 입력해 주세요."); focusEl($("#reqEmail")); return; }
      await busy($('button[type="submit"]', form), "보내는 중…", async () => {
        if (!(await send(email, out))) return;
        $("#reqDoneEmail").textContent = email;
        show($("#reqCard"), false);
        show($("#reqDone"));
        focusEl($("#reqDoneTitle"));
        const again = $("#reqResendBtn");
        cooldown(again, 60);
        again.onclick = () => busy(again, "보내는 중…", async () => {
          if (await send(email, $("#reqDoneMsg"))) { msg($("#reqDoneMsg"), "메일을 다시 보냈습니다.", "ok"); cooldown(again, 60); }
        });
      });
    });
  }

  function wireNew() {
    const form = $("#newForm");
    const out = $("#newMsg");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const bad = checkNewPassword($("#newPw"), $("#newPw2"));
      if (bad) { focusEl(bad); return; }
      await busy($('button[type="submit"]', form), "바꾸는 중…", async () => {
        const { error } = await sb().auth.updateUser({ password: $("#newPw").value });
        if (error) { msg(out, errText(error)); return; }
        show($("#newCard"), false);
        show($("#newDone"));
        focusEl($("#newDoneTitle"));
      });
    });
  }

  // ─────────────────────────────────────────────────────────
  // 마이페이지
  const isComplete = (p) => !!(p && p.name && p.member_type && p.grade && p.terms_agreed_at && p.privacy_agreed_at && p.age_confirmed_at);

  async function pageAccount() {
    const out = $("#authMsg");
    const loading = $("#pageLoading");
    const q = new URLSearchParams(location.search);
    const h = new URLSearchParams(location.hash.slice(1));
    const mapNext = MAP_PATH.test(q.get("next") || "");
    if (mapNext) mapReturn.save(q.get("next"));
    let notice = q.get("welcome") ? ["가입이 완료되었습니다. 스누코치 회원이 되신 걸 환영합니다!", "ok", true] : null; // [문구, 종류, 가입 완료 안내인지]
    const linkFail = (text) => {
      show(loading, false);
      msg(out, text);
      const actions = document.createElement("div");
      actions.className = "msg-actions";
      const a = document.createElement("a");
      a.className = "btn btn-line btn-sm";
      a.href = "login.html";
      a.textContent = "로그인하러 가기";
      actions.append(a);
      out.append(actions);
    };

    // ① 한국어 메일 템플릿의 인증 링크: ?token_hash=…&type=email
    const tokenHash = q.get("token_hash");
    const type = q.get("type");
    if (tokenHash && type) {
      cleanUrl();
      const { error } = await sb().auth.verifyOtp({ token_hash: tokenHash, type: type === "signup" ? "email" : type });
      if (error) { linkFail("인증 링크가 만료되었거나 이미 사용되었습니다. 이미 인증을 마쳤다면 로그인해 주세요. 로그인이 안 되면 로그인 화면에서 인증 메일을 다시 받을 수 있습니다."); return; }
      notice = ["이메일 인증이 완료되었습니다. 스누코치 회원이 되신 걸 환영합니다!", "ok", true];
    }

    // ② 기본 메일 템플릿·카카오 로그인 복귀: ?code=… / 실패 시 ?error=…
    const hadCode = q.has("code");
    const urlError = q.get("error_description") || h.get("error_description");
    const { error: initError } = await sb().auth.initialize();
    if (hadCode || urlError || q.has("welcome")) cleanUrl();
    if (urlError || initError) {
      const code = (initError && (initError.code || (initError.details && initError.details.code))) || q.get("error_code") || h.get("error_code");
      linkFail(code === "otp_expired" ? ERR.otp_expired : `로그인을 마치지 못했습니다. 다시 시도해 주세요.${code ? ` (${code})` : ""}`);
      return;
    }

    const { data: { session } } = await sb().auth.getSession();
    if (!session) {
      location.replace(hadCode ? "login.html?m=verified" : "login.html?next=account.html");
      return;
    }

    // ③ 서버에서 계정 확인(탈퇴·정지된 계정의 오래된 로그인 정리)
    const { data: userData, error: userErr } = await sb().auth.getUser();
    if (userErr || !userData.user) {
      if (userErr && isNetworkError(userErr)) { show(loading, false); msg(out, errText(userErr)); return; }
      await sb().auth.signOut({ scope: "local" });
      location.replace("login.html?m=expired&next=account.html");
      return;
    }
    const user = userData.user;
    let { data: profile, error: pErr } = await sb().from("profiles").select("*").eq("id", user.id).maybeSingle();
    // 서버의 답을 받을 때까지 「불러오는 중」을 남겨 빈 화면이 되지 않게 한다. 꺼져 있어도 마케팅 정보 수신의 상태는 먼저 읽는다.
    const pvAsk = PV_MODE === "on" || (PV_MODE === "pilot" && q.get("phone-check") === "1");
    if (pErr) { show(loading, false); msg(out, errText(pErr)); return; }
    // 후기 화면의 「로그인하고 후기 쓰기」로 들어와 구글·카카오로 로그인한 경우: 후기 화면으로 되돌아간다.
    // 가는 곳은 여기에 고정한다(저장된 값으로 주소를 만들지 않는다). 가입 완료·인증 안내가 있으면 여기에 머문다.
    // 가입 마무리 전이면 마무리를 끝낸 뒤 가입 완료 안내(수신 동의 처리 결과 포함)와 함께 「후기 쓰러 가기」 버튼을 보여 준다.
    const back = tryDo(() => Number(sessionStorage.getItem(RETURN_KEY)), 0);
    tryDo(() => sessionStorage.removeItem(RETURN_KEY));
    const fromReviews = !!back && Date.now() - back < 30 * 60 * 1000 && !alerts.getPending().length; // 보류해 둔 입시 알림이 있으면 이 화면에서 먼저 저장한다
    // 번호 확인: 켜져 있을 때만 서버에 묻는다. 서버가 off · exempt 라고 답하면 지금까지와 똑같이 움직인다.
    let pv = { state: "off" };
    if (pvAsk) {
      [pv, adNow] = await Promise.all([pvStatus(), adStatus(user)]);
    } else adNow = await adStatus(user);
    await applyAdNo(user);
    show(loading, false);
    if (pvAsk) {
      if (!pv) { pvStop("회원 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", user, profile); return; }
      if (pv.state === "blocked") { pvStop("이 계정은 지금 이용할 수 없습니다. 카카오톡 채널로 문의해 주세요.", user, null); return; }
      if (pv.state === "email") { pvStop("이메일 인증을 먼저 마쳐 주세요. 가입할 때 받은 메일을 확인해 주세요.", user, profile); return; }
      pvActive = pv.state === "needed" || pv.state === "verified";
      if (pvActive) pvWithdrawText();
      if (pvActive && pv.clear_meta === true) clearOldPhoneMeta(user);
    }
    // 카카오로 가입한 새 회원: 문자 대신, 카카오가 확인한 이름 · 번호 · 약관을 서버가 카카오에 물어 받아 온다.
    // 설치 전이거나 꺼져 있거나(off), 카카오계정에 번호가 없으면(no_phone) 지금처럼 문자로 확인한다.
    let kakaoDone = false;
    if (pvActive && KAKAO_SYNC && isKakao(user) && (pv.state === "needed" || !isComplete(profile))) {
      const k = await kakaoCheck(user);
      if (k === "done") {
        const [again, fresh] = await Promise.all([pvStatus(), sb().from("profiles").select("*").eq("id", user.id).maybeSingle()]);
        if (!again || !fresh.data) { pvStop("회원 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", user, profile); return; }
        [pv, profile, adNow, kakaoDone] = [again, fresh.data, await adStatus(user), true];
      } else if (k !== "off" && k !== "no_phone") {
        pvStop(KAKAO_STOP[k] || KAKAO_STOP.failed, user, profile);
        return;
      }
    }
    const goReviews = isComplete(profile) && !notice && fromReviews;
    if (goReviews && pv.state !== "needed") {
      location.replace("reviews.html#member-reviews");
      return;
    }
    $$("[data-sign-out]").forEach((b) => b.addEventListener("click", () => busy(b, "로그아웃 중…", signOutHere)));

    if (!isComplete(profile)) {
      // 가입 마무리를 할 때만 동의 안내를 새 기능에 맞춘다. 옛 화면이라 맞출 수 없으면 새로 불러오게 한다.
      if (pvActive && !pvConsent($("#obConsent"))) {
        pvStop("새 화면을 불러오지 못했습니다. 다시 시도해도 같으면 브라우저를 닫았다가 열어 주세요.", user, profile);
        return;
      }
      renderOnboarding(user, profile || {}, fromReviews, pv, kakaoDone);
    } else {
      const intro = !notice ? "" : (/이메일 인증/.test(notice[0]) ? "이메일 인증이 완료되었습니다." : "");
      // 지도에서 왔거나 로그인 · 인증을 막 마쳤을 때만 보던 지도로 돌아간다. 평소에 연 마이페이지는 그대로 둔다.
      const next = (back) => {
        if (goReviews) location.replace("reviews.html#member-reviews");
        else if (!back || !mapReturn.go()) renderAccount(user, profile, notice);
      };
      // 번호 확인이 필요 없으면 원본처럼 바로 그린다. 어느 쪽이든 화면 오류는 원래의 stop() 안내로 이어진다.
      if (pv.state !== "needed") next(mapNext || hadCode || !!tokenHash);
      else await afterPhone(user, profile, pv, intro, () => next(true));
    }
  }

  // 카카오싱크 확인. 서버의 상태를 보고, 로그인 직후의 카카오 토큰이 있으면 맡긴 뒤 결과를 기다린다(최대 20초).
  // 돌려주는 값: done · off · no_phone · duplicate · mismatch · terms · failed · expired · too_many · relogin · waiting(오래 걸림)
  const KAKAO_STOP = {
    duplicate: "이 휴대전화 번호로 가입한 계정이 이미 있어요. 처음 가입한 방법으로 로그인해 주세요.",
    terms: "카카오에서 필수 약관에 동의해야 가입할 수 있어요. 로그아웃한 뒤 카카오로 다시 로그인해 주세요.",
    relogin: "카카오에서 가입 정보를 받아 오려면 다시 로그인해야 해요. 로그아웃한 뒤 카카오로 다시 로그인해 주세요.",
    too_many: "확인을 여러 번 시도했어요. 한 시간쯤 뒤 다시 시도해 주세요.",
    failed: "카카오에서 가입 정보를 받아 오지 못했어요. 잠시 뒤 다시 시도해 주세요.",
  };
  async function kakaoCheck(user) {
    const call = await memberCall(user);
    if (!call) return "failed";
    const status = () => call("POST", "/rest/v1/rpc/kakao_check_status", {}, undefined, { state: "off" });
    let s = await status();
    if (!s) return "failed";
    if (["off", "done"].includes(s.state)) return s.state;
    const { data } = await sb().auth.getSession();
    const token = data.session && data.session.user.id === user.id ? data.session.provider_token : null;
    if (token) {
      const r = await call("POST", "/rest/v1/rpc/kakao_check_start", { p_token: token });
      if (!r) return "failed";
      if (r.ok !== true) return r.error === "too_many" ? "too_many" : r.error === "not_available" ? (await status() || { state: "failed" }).state : "failed";
      s = { state: "waiting" };
    } else if (["none", "failed", "expired"].includes(s.state)) return "relogin";
    for (let i = 0; i < 20 && s && s.state === "waiting"; i++) {
      await new Promise((ok) => setTimeout(ok, 1000));
      s = await status();
    }
    return s ? s.state : "failed";
  }

  // 번호 확인이 필요하면 확인 화면을 먼저 보여 주고, 서버가 확인한 뒤에만 다음으로 넘어간다.
  async function afterPhone(user, profile, pv, intro, next) {
    if (pv.state !== "needed") { next(); return; }
    show($("#pageLoading"));
    const loaded = await loadPhoneFiles();
    show($("#pageLoading"), false);
    if (!loaded) {
      pvStop("번호 확인 화면을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.", user, profile);
      return;
    }
    pvScreen = window.SnucoachPhoneVerify.start({
      client: sb(), userId: user.id, status: pv, intro, before: $("#acct"), onSignOut: signOutHere,
      onVerified: (elsewhere) => {
        pvScreen = null;
        try {
          closeOwnTools();
          next();
          if (elsewhere && $("#authMsg").hidden) msg($("#authMsg"), "다른 화면에서 번호 확인을 마쳤습니다.", "ok");
          const t = $("#acctName");
          if (t) { t.parentElement.setAttribute("tabindex", "-1"); focusEl(t.parentElement); }
        } catch (e) {
          console.error(e);
          stop(errText(e));
        }
      },
    });
  }
  // 다음으로 넘어가지 못할 때: 다시 시도, 로그아웃과 함께 본인이 할 수 있는 일을 보여 준다.
  // profile 이 null 이면(이용할 수 없는 계정) 로그아웃과 다시 시도만 보여 준다.
  function pvStop(text, user, profile) {
    const out = $("#authMsg");
    msg(out, text);
    const actions = document.createElement("div");
    actions.className = "msg-actions";
    const add = (label, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-line btn-sm";
      b.textContent = label;
      b.addEventListener("click", () => fn(b));
      actions.append(b);
      return b;
    };
    const again = add("다시 시도", () => location.reload());
    add("로그아웃", (b) => busy(b, "로그아웃 중…", signOutHere));
    out.append(actions);
    focusEl(again);
    if (profile) openOwnTools(user, profile);
  }

  // 본인의 입시 정보 알림을 보고 해제한다. 새로 신청하거나, 로그인 전에 고른 대학을 저장하지 않는다.
  // 이 회원의 토큰과 회원 ID 로만 읽고 지우며, 답을 받은 뒤에도 로그인한 회원이 같은지 본다.
  // 다르거나 모르면 목록을 지우고 확인하지 못했다고만 알린다. 실제로 읽고 지울 수 있는지는 서버 정책이 정한다.
  function ownAlerts(user) {
    const make = (tag, props, ...kids) => {
      const el = Object.assign(document.createElement(tag), props);
      el.append(...kids);
      return el;
    };
    const list = make("ul", { className: "alert-list", id: "pvAlertList" });
    const note = make("div", { id: "pvAlertMsg", hidden: true, tabIndex: -1 });
    note.setAttribute("role", "status");
    note.style.marginTop = "12px";
    const again = make("button", { type: "button", className: "text-btn", id: "pvAlertAgain", textContent: "다시 확인" });
    const hint = make("p", { className: "field-hint", textContent: "신청한 알림을 보고 해제할 수 있습니다. 마케팅 정보 수신과는 다른 설정이라서, 한쪽을 꺼도 다른 쪽은 꺼지지 않습니다." });
    hint.style.margin = "8px 0 0";
    const row = make("div", { className: "acct-item", id: "pvAlerts" }, make("b", { textContent: "목표 대학 입시 정보 알림" }), hint, list, note, again);
    const canAgain = (on) => { show(again, on); again.style.display = on ? "" : "none"; }; // .text-btn 이 display 를 정해도 숨긴다
    const own = "/rest/v1/target_alerts?user_id=eq." + encodeURIComponent(user.id);
    let turn = 0;         // 늦게 온 예전 답을 쓰지 않는다
    let removing = false;
    const within = (work) => {
      let timer;
      return Promise.race([work().catch(() => null), new Promise((ok) => { timer = setTimeout(() => ok(null), PV_LIMIT * 2); })])
        .finally(() => clearTimeout(timer));
    };
    const fail = (text) => {
      list.replaceChildren();
      msg(note, text);
      canAgain(true);
    };
    // after(목록): 목록을 확인한 뒤의 안내 [문구, 종류]. 확인하지 못하면 failText 를 보여 준다.
    const load = async (after, failText) => {
      const mine = ++turn;
      list.replaceChildren();
      canAgain(false);
      msg(note, "신청한 알림을 확인하고 있습니다.", "info");
      const rows = await within(async () => {
        const call = await memberCall(user);
        const got = call && await call("GET", own + "&select=user_id,univ,track&order=created_at");
        return Array.isArray(got) && got.every((a) => a.user_id === user.id) && await stillMember(user) ? got : null;
      });
      if (mine !== turn || !row.isConnected) return;
      if (!rows) { fail(failText || "신청한 알림을 확인하지 못했습니다. ‘다시 확인’을 누르거나 페이지를 새로고침해 주세요."); return; }
      list.replaceChildren(...rows.map((a) => {
        const off = make("button", { type: "button", className: "text-btn", textContent: "해제" });
        off.setAttribute("aria-label", `${a.univ} 알림 해제`);
        off.addEventListener("click", () => remove(off, a.univ));
        return make("li", {}, make("span", { className: "al-name", textContent: a.univ + (a.track ? ` · ${a.track}` : "") }), off);
      }));
      const [text, kind] = after ? after(rows) : [rows.length ? "" : "신청한 알림이 없습니다.", "info"];
      msg(note, text, kind);
    };
    const remove = async (button, univ) => {
      if (removing) return;
      removing = true;
      const mine = ++turn;
      const gone = await busy(button, "해제 중…", () => within(async () => {
        const call = await memberCall(user);
        return call && await call("DELETE", own + "&univ=eq." + encodeURIComponent(univ) + "&select=univ", undefined, "return=representation");
      }));
      removing = false;
      if (mine !== turn || !row.isConnected) return;
      // 지웠다는 답만 믿지 않고 목록을 다시 읽는다. 목록을 확인하지 못하면 해제됐다고 하지 않는다.
      await load((rows) => (rows.some((a) => a.univ === univ) ? [`${univ} 알림이 아직 신청 목록에 있습니다. 다시 시도해 주세요.`, "error"]
        : Array.isArray(gone) && gone.some((a) => a.univ === univ) ? [`${univ} 알림을 해제했습니다.`, "ok"]
          : [`${univ} 알림은 지금 신청 목록에 없습니다.`, "info"]),
      `${univ} 알림이 해제됐는지 확인하지 못했습니다. ‘다시 확인’을 누르거나 페이지를 새로고침해 주세요.`);
      if (row.isConnected) focusEl(note);
    };
    again.addEventListener("click", () => load());
    // 다른 탭에서 돌아왔을 때 로그인한 회원이 바뀌었거나 모르면 목록을 남기지 않는다.
    const seen = async () => {
      if (!row.isConnected) { document.removeEventListener("visibilitychange", seen); return; }
      if (document.hidden || await within(() => stillMember(user)) || !row.isConnected) return;
      turn += 1;
      fail("로그인한 회원이 바뀌었거나 확인하지 못했습니다. 페이지를 새로고침해 주세요.");
    };
    document.addEventListener("visibilitychange", seen);
    canAgain(false);
    return { row, load };
  }

  // ── 마케팅 정보 수신(이메일 · 문자를 묶은 선택 하나) ──
  // 새 회원(기준 시각 뒤에 가입): ad_private.records 의 마지막 선택 하나만 동의로 믿는다. 예전 칸(profiles)은 동의로 세거나 옮기지 않는다.
  //   다만 예전 칸에 남은 동의도 본인이 끌 수 있게, 둘 가운데 하나라도 남아 있으면 켜짐으로 보이고 끄면 둘 다 끈다.
  // 기존 회원: 지금처럼 예전 칸을 쓴다. 하나라도 동의했으면 켜짐이고, 본인이 바꿀 때만 한 번에 함께 바꾼다.
  // 처리 안내에는 이메일과 문자를 나누어 적지 않는다(번호 없는 기존 회원은 이메일만 저장되므로 실제와 달라지지 않게 한다).
  // 화면의 phoneVerify 설정과 관계없이 서버의 답을 먼저 읽는다. 모르면 켜거나, 예전 칸을 지금 상태로 보여 주지 않는다.
  //   예전 동의가 남아 있으면 끄기만 할 수 있다. 새 동의까지 꺼진 것을 확인하지 못하면 처리했다고 하지 않는다.
  const AD_UNKNOWN = "수신 동의를 확인하지 못했습니다. 페이지를 새로고침해 주세요.";
  let adNow = null;   // 서버의 답: { state: "new"(새 회원) | "old"(기존 회원), agreed, at, at_signup }. 모르면 null
  async function adStatus(user) {
    try {
      const call = await memberCall(user);
      // 12번을 설치하기 전(공개판과 같은 상태)이면 새 기록이 없으므로 기존 회원과 같다. 새 회원에게 켠 화면에서는 설치돼 있어야 하므로 모름으로 본다.
      const s = call && await call("POST", "/rest/v1/rpc/ad_consent_status", {}, undefined, PV_MODE === "on" ? null : { state: "old" });
      return s && ["new", "old"].includes(s.state) && await stillMember(user) ? s : null;
    } catch (e) { return null; }
  }
  // 저장한 뒤 서버의 값을 다시 읽어, 고른 대로 저장된 것을 확인했을 때만 그 상태를 돌려준다.
  async function adSave(user, agreed, version) {
    try {
      const call = await memberCall(user);
      const r = call && await call("POST", "/rest/v1/rpc/ad_consent_save", { p_agreed: agreed, p_version: version || null });
      if (!r || r.ok !== true) return null;
    } catch (e) { return null; }
    const s = await adStatus(user);
    return s && s.state === "new" && s.agreed === agreed ? s : null;
  }
  // 가입 마무리에서 고른 값(동의 · 거절)을 저장하고, 다시 읽은 서버의 값이 같을 때만 그 상태를 돌려준다. 확인하지 못하면 null.
  // found 는 방금 읽은 서버의 값이다. 같으면 저장하지 않는다(응답만 끊긴 뒤 다시 시도해도 기록이 늘지 않는다).
  // 다만 확인하지 못한 저장과 다른 값을 골랐다면, 그 저장이 늦게 끝나 뒤집지 않도록 값이 같아도 한 번 보낸다.
  // 서버는 같은 회원의 저장을 차례로 처리하고, 같은 값이면 줄을 더하지 않는다. 이 기억은 열린 화면에만 있다.
  const adUnsure = new Set();
  async function adConfirm(user, found, agreed, version) {
    if (!found || found.state !== "new") return null;
    if (found.agreed === agreed && !adUnsure.has(!agreed)) return found;
    const saved = await adSave(user, agreed, version);
    if (saved) { adUnsure.clear(); return saved; }
    adUnsure.add(agreed);
    const again = await adStatus(user);
    return again && again.state === "new" && again.agreed === agreed && !adUnsure.has(!agreed) ? again : null;
  }
  // 메일 인증 전에 같은 이메일로 다시 가입하면 Auth 가 나중 선택을 저장하지 않는다. 같은 브라우저에서는 마지막 선택이
  // 거절이었다는 것만 계정 ID 로 기억했다가, 그 계정으로 로그인하면 가입할 때 저장된 동의를 끈다. 이 기억으로 동의를 켜지는 않는다.
  // 본인이 나중에 마이페이지에서 켠 동의(at_signup 이 아님)는 끄지 않는다. 다른 기기에서 다시 가입한 경우는 알 수 없다.
  const AD_NO = "snucoach-ad-no";
  const adNo = {
    read: () => tryDo(() => localStorage.getItem(AD_NO), null),
    save: (id) => tryDo(() => localStorage.setItem(AD_NO, id)),
    clear: () => tryDo(() => localStorage.removeItem(AD_NO)),
  };
  async function applyAdNo(user) {
    if (adNo.read() !== user.id || !adNow) return;              // 다른 계정이거나 지금 상태를 모르면 그대로 두고 다음에 다시 본다
    if (adNow.state === "new" && adNow.agreed && adNow.at_signup) {
      const saved = await adSave(user, false, null);
      if (!saved) { adNow = await adStatus(user); return; }     // 끄지 못했으면 기억을 남겨 다음에 다시 시도한다
      adNow = saved;
    }
    adNo.clear();
  }
  const oldAdCols = (p) => ["marketing_opt_in", "marketing_sms_opt_in"].filter((c) => hasCol(p, c));
  const oldAdOn = (p) => oldAdCols(p).some((c) => p[c] === true);
  const oldAdAt = (p) => oldAdCols(p).filter((c) => p[c] === true || !oldAdOn(p)).map((c) => p[c + "_at"]).filter(Boolean)
    .sort((a, b) => new Date(a) - new Date(b)).pop() || null;
  // 예전 칸을 한 번의 저장으로 함께 바꾼다. 저장된 실제 값을 돌려주고, 모두 바뀌었을 때만 ok 다. 값을 모르면 row 가 null 이다.
  async function oldAdSave(user, p, want) {
    const me = () => sb().from("profiles");
    // 번호가 없으면 문자 동의는 보내지 않는다. 나중에 번호를 넣어도 문자 동의가 저절로 생기지 않게 한다. 끌 때는 언제나 모두 끈다.
    const cols = oldAdCols(p).filter((c) => !want || c === "marketing_opt_in" || p.phone);
    const { data } = await me().update(Object.fromEntries(cols.map((c) => [c, want]))).eq("id", user.id).select().maybeSingle();
    if (data) return { row: data, ok: oldAdCols(p).every((c) => data[c] === (cols.includes(c) ? want : p[c])) };
    const { data: row } = await me().select("*").eq("id", user.id).maybeSingle();
    return { row: row || null, ok: false };
  }
  // 본인이 끌 때: 새 동의와 예전 동의를 모두 끈다. 실제 값을 다시 읽어 모두 꺼진 것을 확인했을 때만 ok 다. 예전 값을 모르면 row 가 null 이다.
  async function adAllOff(user, p) {
    if (!adNow) adNow = await adStatus(user);
    const times = [];
    if (adNow && adNow.state === "new" && adNow.agreed) {
      adNow = await adSave(user, false, null) || await adStatus(user);
      if (adNow) times.push(adNow.at);
    }
    let row = p;
    if (oldAdOn(p)) {
      row = (await oldAdSave(user, p, false)).row;
      if (row) times.push(oldAdAt(row));
    }
    const at = times.filter(Boolean).sort((a, b) => new Date(a) - new Date(b)).pop() || null;
    return { row, at, ok: !!adNow && !adNow.agreed && !!row && !oldAdOn(row) };
  }

  // 번호 확인을 마치지 못한 본인도 할 수 있는 세 가지: 입시 정보 알림 해제, 마케팅 정보 수신 끄기, 회원 탈퇴.
  // 탈퇴는 마이페이지에 있는 것을 그대로 옮겨 쓴다(확인 순서와 함수가 같다). 다른 기능은 열지 않는다.
  let ownToolsHome = null;
  function openOwnTools(user, profile) {
    const zone = $("#acct .danger-zone");
    if ($("#pvTools") || !zone) return;
    pvWithdrawText();
    const box = document.createElement("section");
    box.className = "auth-card acct-list";
    box.id = "pvTools";
    box.setAttribute("aria-label", "번호 확인 없이 할 수 있는 일");
    box.style.marginTop = "16px"; // 숨긴 #acct 가 사이에 있어 카드 간격이 저절로 생기지 않는다
    const adsOn = () => !!(adNow && adNow.state === "new" && adNow.agreed);
    if (adsOn() || oldAdOn(profile)) {
      const row = document.createElement("div");
      row.className = "acct-item acct-actions";
      const off = Object.assign(document.createElement("button"), { type: "button", className: "text-btn", id: "pvAdsOff", textContent: "마케팅 정보 수신 끄기" });
      const note = document.createElement("div");
      note.id = "pvAdsMsg";
      note.setAttribute("role", "status");
      note.style.marginTop = "12px";
      note.hidden = true;
      off.addEventListener("click", () => busy(off, "끄는 중…", async () => {
        const { row: now, at, ok } = await adAllOff(user, profile);
        if (now) Object.assign(profile, now);
        if (!ok) { msg(note, !adNow || !now ? AD_UNKNOWN : "모두 끄지 못했습니다. 다시 시도해 주세요."); return; }
        show(off, false);
        off.style.display = "none"; // .text-btn 이 display 를 정해도 보이지 않게 한다
        msg(note, mktResult(at, "", false), "ok");
      }));
      row.append(off, note);
      box.append(row);
    }
    const own = ownAlerts(user);
    box.append(own.row);
    ownToolsHome = { parent: zone.parentElement, next: zone.nextSibling };
    box.append(zone);
    // 열었을 때 돌아가는 화살표가 제목 줄 밖으로 13px 나가므로, 옮겨 쓰는 동안만 안쪽 여백을 준다
    $("summary", zone).style.paddingRight = "16px";
    $("#acct").after(box);
    own.load();
    wireWithdrawal();
  }
  function closeOwnTools() {
    const box = $("#pvTools");
    if (!box) return;
    const zone = $(".danger-zone", box);
    $("summary", zone).style.paddingRight = ""; // 마이페이지에서는 원래 모양으로
    ownToolsHome.parent.insertBefore(zone, ownToolsHome.next);
    box.remove();
  }

  async function signOutHere() {
    await sb().auth.signOut({ scope: "local" });
    location.replace("index.html");
  }

  function renderOnboarding(user, profile, fromReviews, pv, kakao) {
    const card = $("#onboard");
    const form = $("#onboardForm");
    const out = $("#onboardMsg");
    const prof = profileForm(form, "ob");
    const consent = consentBox($("#obConsent"), "ob");
    const meta = user.user_metadata || {};
    prof.fill({ ...profile, name: profile.name || String(meta.name || meta.full_name || "").slice(0, 20) });
    show(card);
    focusEl($("#onboardTitle"));
    // 새로고침한 뒤 브라우저가 되살린 체크는 이번에 고른 값이 아니다
    consent.reset();
    // 카카오싱크로 확인한 회원: 이름 · 약관 · 마케팅은 카카오에서 받았으므로 다시 묻지 않고, 회원 구분과 학년만 받는다
    if (kakao) {
      [$("#obName"), $("#obConsent")].forEach((el) => show(el.closest(".field"), false));
      const sub = $(".auth-sub", card);
      if (sub) sub.textContent = "카카오에서 동의한 이름 · 휴대전화 번호 · 약관으로 가입해요. 회원 구분과 학년만 골라 주세요.";
    }
    const button = $('button[type="submit"]', form);
    const label = button.textContent;
    let saving = false;
    let retry = false;
    let known = { at: adNow ? adNow.at : undefined, done: false }; // 이 화면이 마지막으로 본 서버의 값
    const kakaoFinish = async () => {
      msg(out, "");
      const bad = prof.validate();
      if (bad) { focusEl(bad); return; }
      const p = prof.read();
      // 카카오에서 마케팅에 동의하지 않았으면 한 번 더 묻는다(auth-config.js 의 kakaoAskAgain 이 true 일 때만)
      const ask = CFG.kakaoAskAgain === true && !!adNow && adNow.state === "new" && !adNow.agreed && !consent.asked;
      const answer = ask ? await offerMarketing() : "no";
      if (ask) consent.asked = true;
      if (answer === "") return;
      await busy(button, "저장하는 중…", async () => {
        const fail = (text) => { retry = true; msg(out, text || "저장하지 못했어요. 다시 시도해 주세요."); };
        if (answer === "yes") {
          const found = await adStatus(user);
          const saved = found && await adConfirm(user, found, true, $('[data-agree="marketing"]', $("#obConsent")).dataset.version);
          if (!saved) { fail(); return; }
          adNow = saved;
        }
        const { data, error } = await sb().from("profiles").update({ member_type: p.member_type, grade: p.grade }).eq("id", user.id).select().maybeSingle();
        if (error || !data) { fail(error ? errText(error) : "회원 정보를 찾지 못했습니다. 카카오톡 채널로 문의해 주세요."); return; }
        if (!isComplete(data)) { fail(); return; }
        show(card, false);
        await afterPhone(user, data, pv, "", () => {
          if (mapReturn.go()) return;
          renderAccount(user, data, ["가입이 완료되었습니다. 스누코치 회원이 되신 걸 환영합니다!", "ok", true]);
        });
      });
    };
    const finish = async () => {
      if (kakao) return kakaoFinish();
      msg(out, "");
      const bad = [prof.validate(), consent.validate()].find(Boolean); // 오류는 모두 표시하고 첫 칸으로 이동
      if (bad) { focusEl(bad); return; }
      if (pvActive && !(await consent.offer())) return;
      const p = prof.read();
      const c = consent.read();
      const now = new Date().toISOString(); // 서버가 자기 시각으로 바꿔 기록한다
      consent.lock(true);
      await busy(button, "저장하는 중…", async () => {
        const fail = (text) => { retry = true; msg(out, text || "저장하지 못했어요. 다시 시도해 주세요."); };
        const [{ data: fresh }, found] = await Promise.all([sb().from("profiles").select("*").eq("id", user.id).maybeSingle(), adStatus(user)]);
        if (!fresh || !found) { fail(); return; }
        // 새 회원은 새 기록에, 기존 회원은 예전 칸에 저장한다. 어느 쪽인지 모르면 이어 가지 않는다.
        const adsNew = pvActive || found.state === "new";
        const done = isComplete(fresh);
        const elsewhere = done !== known.done; // 다른 화면에서 가입을 마쳤거나, 이 화면의 저장이 응답 없이 끝남
        // 이 화면에서 보낸 저장이 늦게 확인된 것은 다른 화면의 변경으로 보지 않는다
        const changed = elsewhere || (known.at !== undefined && found.at !== known.at && !adUnsure.has(found.agreed));
        known = { at: found.at, done };
        // 다른 화면에서 선택이 바뀌었으면 덮어쓰지 않고 약관을 다시 고르게 한다
        if (changed && (adsNew ? found.agreed : oldAdOn(fresh)) !== c.marketing) {
          consent.reset();
          $(".consent-more", $("#obConsent")).open = true;
          msg(out, "다른 화면에서 선택이 바뀌었어요. 약관을 다시 골라 주세요.");
          return;
        }
        // 고른 값(동의 · 거절)이 저장된 것을 서버에서 확인한 뒤에만 이어 간다
        if (adsNew) {
          const saved = await adConfirm(user, found, c.marketing, consent.version());
          if (!saved) { fail(); return; }
          adNow = saved;
          known.at = saved.at;
        } else adNow = found;
        // 다른 화면에서 이미 가입을 마쳤으면 회원 정보는 덮어쓰지 않는다
        const row = done ? {} : { ...p, terms_agreed_at: now, privacy_agreed_at: now, age_confirmed_at: now };
        if (!adsNew) {
          row.marketing_opt_in = c.marketing;
          // 번호를 받은 화면에서만 문자 수신 동의를 함께 기록한다(체크 한 번 = 이메일·문자)
          if (hasCol(p, "phone") && hasCol(fresh, "marketing_sms_opt_in")) row.marketing_sms_opt_in = c.marketing;
          // 거절했는데 문자 동의가 남아 있으면 함께 끈다(새 회원의 예전 칸은 바꾸지 않는다)
          if (!c.marketing && fresh.marketing_sms_opt_in === true) row.marketing_sms_opt_in = false;
        }
        const { data, error } = Object.keys(row).length
          ? await sb().from("profiles").update(row).eq("id", user.id).select().maybeSingle() : { data: fresh };
        if (isPhoneFormatErr(error) && prof.phoneError(PHONE_INVALID)) return;
        if (error || !data) { fail(error ? errText(error) : "회원 정보를 찾지 못했습니다. 카카오톡 채널로 문의해 주세요."); return; }
        if (!adsNew && (data.marketing_opt_in !== c.marketing || (!c.marketing && oldAdOn(data)))) { fail(); return; }
        show(card, false);
        await afterPhone(user, data, pv, "", () => {
          if (!data.marketing_opt_in && mapReturn.go()) return;   // 수신 동의 처리 결과를 알려야 하면 아래 화면에서 알린다
          renderAccount(user, data, ["가입이 완료되었습니다. 스누코치 회원이 되신 걸 환영합니다!", "ok", true]);
          if (fromReviews) {
            // 후기 화면에서 가입 마무리를 하러 온 경우: 완료 안내 아래에 돌아가는 버튼을 둔다
            const actions = document.createElement("div");
            actions.className = "msg-actions";
            const a = document.createElement("a");
            a.className = "btn btn-primary btn-sm";
            a.href = "reviews.html#member-reviews";
            a.textContent = "후기 쓰러 가기";
            actions.append(a);
            $("#authMsg").append(actions);
          } else if (mapReturn.read()) {
            const a = Object.assign(document.createElement("a"), { className: "btn btn-primary btn-sm", href: mapReturn.read(), textContent: mapReturn.read() === MEMBER_PAGE ? "코칭 멤버로 돌아가기" : "보던 지도로 돌아가기" });
            const actions = Object.assign(document.createElement("div"), { className: "msg-actions" });
            actions.append(a);
            $("#authMsg").append(actions);
          }
        });
      });
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (saving) return; // 단추를 연달아 눌러도 한 번만
      saving = true;
      retry = false;
      try { await finish(); } finally {
        saving = false;
        consent.lock(false);
        button.textContent = retry ? "다시 시도" : label;
      }
    });
  }

  function renderAccount(user, profile, notice) {
    const out = $("#authMsg");
    if (notice) msg(out, notice[0] + (notice[2] ? optInNote(profile) : ""), notice[1]);
    const providers = (user.app_metadata && user.app_metadata.providers) || [user.app_metadata && user.app_metadata.provider].filter(Boolean);
    const head = (p) => {
      $("#acctName").textContent = p.name;
      $("#acctAvatar").textContent = (p.name || "?").slice(0, 1);
      const badges = $("#acctBadges");
      badges.replaceChildren();
      [p.member_type, p.grade && (p.member_type === "학부모" ? `자녀 ${p.grade}` : p.grade), p.is_admin && "관리자"].filter(Boolean).forEach((t, i, arr) => {
        const s = document.createElement("span");
        s.className = "badge" + (t === "관리자" && i === arr.length - 1 ? " gold" : "");
        s.textContent = t;
        badges.append(s);
      });
    };
    head(profile);
    $("#acctEmail").textContent = user.email || "-";
    $("#acctProvider").textContent = providers.map((x) => PROVIDER_NAMES[x] || x).join(", ") || "-";
    $("#acctJoined").textContent = fmtDate(user.created_at);
    show($("#adminLink"), !!profile.is_admin);
    show($("#acct"));

    // 저장하고 받은 프로필 행으로 화면 전체를 맞춘다(번호 표시·입력 카드·수신 스위치가 같은 값을 본다).
    // 아래에서 쓰는 새 요소(#acctPhone·#phoneCard·#mktSms… 등)는 브라우저에 남은 옛 화면에는 없으므로 없으면 건너뛴다.
    const acctPhone = $("#acctPhone");
    const phoneCard = $("#phoneCard");
    const painters = [];
    const apply = (p) => {
      const phoneChanged = (p.phone || null) !== (profile.phone || null) || hasCol(p, "phone") !== hasCol(profile, "phone");
      profile = p;
      // 서버의 번호가 바뀐 경우(카드에서 입력, 다른 곳에서 삭제)에만 회원 정보의 번호 칸을 맞춘다
      if (phoneChanged) prof.syncPhone(p);
      if (acctPhone) {
        const on = !pvActive && hasCol(p, "phone");
        acctPhone.textContent = !on ? "" : p.phone ? fmtPhone(p.phone) : "입력 전"; // 새 회원에게는 숨긴 칸에도 예전 번호를 넣지 않는다
        show(acctPhone, on);
        show(acctPhone.previousElementSibling, on);
      }
      show(phoneCard, !pvActive && needsPhone(p));
      painters.forEach((fn) => fn(p));
    };

    // 내 정보
    const pform = $("#profileForm");
    const prof = profileForm(pform, "pf");
    prof.fill(profile);
    pform.addEventListener("submit", async (e) => {
      e.preventDefault();
      const pout = $("#profileMsg");
      msg(pout, "");
      const bad = prof.validate();
      if (bad) { focusEl(bad); return; }
      const row = prof.read();
      // 번호를 바꾸지 않았으면 보내지 않는다(이 화면을 열어 둔 사이 다른 곳에서 지운 번호를 되살리지 않는다)
      if (hasCol(row, "phone") && row.phone === (profile.phone || "")) delete row.phone;
      await busy($('button[type="submit"]', pform), "저장하는 중…", async () => {
        const { data, error } = await sb().from("profiles").update(row).eq("id", user.id).select().maybeSingle();
        if (isPhoneFormatErr(error) && prof.phoneError(PHONE_INVALID)) return;
        if (error || !data) { msg(pout, error ? errText(error) : "저장하지 못했습니다. 다시 로그인해 주세요."); return; }
        apply(data);
        head(data);
        msg(pout, "저장했습니다.", "ok");
      });
    });

    // 마케팅 정보 수신(이메일·문자를 묶은 스위치 하나). 바꿀 때마다 처리 결과(일자·내용)를 바로 알린다
    const mout = $("#mktMsg");
    const toggle = $("#mktToggle");
    const isNew = () => !!adNow && adNow.state === "new";
    const adsAt = (p) => { // 지금 상태를 만든 시각: 켜져 있으면 남아 있는 동의, 꺼져 있으면 마지막으로 바꾼 때
      const on = [isNew() && adNow.agreed && adNow.at, oldAdOn(p) && oldAdAt(p)].filter(Boolean);
      return (on.length ? on : [isNew() && adNow.at, oldAdAt(p)].filter(Boolean)).sort((a, b) => new Date(a) - new Date(b)).pop() || null;
    };
    let adsLost = false; // 바꾸다가 예전 칸의 실제 값을 확인하지 못함
    // 상태를 모르지만 예전 동의가 남아 있을 때만 보이는 끄기 단추(번호 확인 화면과 같은 단추)
    const adsOff = Object.assign(document.createElement("button"), { type: "button", className: "text-btn", id: "pvAdsOff", textContent: "마케팅 정보 수신 끄기" });
    mout.before(adsOff);
    painters.push((p) => {
      const unknown = !adNow || adsLost;
      const on = !unknown && ((isNew() && adNow.agreed === true) || oldAdOn(p));
      const at = unknown ? null : adsAt(p);
      toggle.checked = on;
      toggle.disabled = unknown;
      show(toggle.closest(".switch-row"), !unknown); // 모를 때는 꺼진 것처럼 보이지 않게 숨긴다
      show(adsOff, unknown && oldAdOn(p));
      adsOff.style.display = adsOff.hidden ? "none" : ""; // .text-btn 이 display 를 정해도 보이지 않게 한다
      $("#mktLog").textContent = at ? `${fmtDate(at)} 수신 ${on ? "동의" : "동의 철회"} 처리됨` : unknown ? "" : "아직 수신에 동의하지 않았습니다.";
    });
    if (!adNow) msg(mout, AD_UNKNOWN);
    const setAds = async (want) => {
      toggle.disabled = true;
      let ok = false;
      let row = profile;
      if (!want) ({ row, ok } = await adAllOff(user, profile));                       // 새 동의와 예전 동의를 모두 끈다
      else if (isNew()) {                                                             // 새 회원은 새 기록에만 동의를 저장한다
        const saved = await adSave(user, true, toggle.dataset.version);
        ok = !!saved;
        adNow = saved || await adStatus(user);
      } else ({ row, ok } = await oldAdSave(user, profile, true));
      adsLost = !row;
      apply(row || profile);
      if (!adNow || adsLost) msg(mout, AD_UNKNOWN);
      else if (ok) msg(mout, mktResult(adsAt(profile), "", want), "ok");
      else msg(mout, "모두 저장하지 못했습니다. 지금 저장된 상태를 다시 표시했습니다.");
    };
    toggle.addEventListener("change", () => setAds(toggle.checked));
    adsOff.addEventListener("click", () => busy(adsOff, "끄는 중…", () => setAds(false)));

    // 목표 대학 입시 정보 알림: 신청 목록을 그리고, 로그인 전에 고른 대학이 있으면 저장한다.
    // 휴대전화 번호가 없으면 저장하지 않고, 번호를 입력하면 신청된다고 알린다(이미 신청한 알림의 목록·해제는 그대로 된다).
    const aout = $("#alertMsg");
    const drawAlerts = async () => {
      const { data, error } = await alerts.list();
      const box = $("#alertList");
      if (error) { msg(aout, errText(error)); return; }
      box.replaceChildren(...(data || []).map((a) => {
        const li = document.createElement("li");
        const t = document.createElement("span");
        t.className = "al-name";
        t.textContent = a.univ + (a.track ? ` · ${a.track}` : "");
        const b = document.createElement("button");
        b.type = "button";
        b.className = "text-btn";
        b.textContent = "해제";
        b.setAttribute("aria-label", `${a.univ} 알림 해제`);
        b.addEventListener("click", () => busy(b, "해제 중…", async () => {
          const { error: e } = await alerts.remove(a.univ);
          if (e) { msg(aout, errText(e)); return; }
          msg(aout, `${a.univ} 알림을 해제했습니다.`, "ok");
          await drawAlerts();
        }));
        li.append(t, b);
        return li;
      }));
      show($("#alertEmpty"), !(data || []).length);
    };
    const flushAndDraw = async () => {
      const note = $("#alertNeedPhone");
      if (!pvActive && needsPhone(profile)) {
        const pend = alerts.getPending().map((x) => x && x.univ).filter((u) => ALERT_UNIVS.includes(u));
        if (note) note.textContent = pend.length ? `고른 대학(${pend.join("·")})의 알림은 위에서 휴대전화 번호를 입력하면 신청됩니다.` : "";
        show(note, !!pend.length);
      } else {
        show(note, false);
        const saved = await alerts.flushPending();
        const left = alerts.getPending().map((x) => x && x.univ).filter((u) => ALERT_UNIVS.includes(u));
        if (saved.length) msg(aout, `${saved.join("·")} 입시 정보 알림을 신청했습니다.`, "ok");
        // 저장하지 못해 보류가 남은 경우: 조용히 넘어가지 않고 알린다(보류는 남겨 두어 다음에 다시 신청한다)
        else if (left.length) msg(aout, `고른 대학(${left.join("·")})의 알림을 신청하지 못했습니다. 잠시 뒤 이 페이지를 새로고침하면 다시 신청합니다.`);
      }
      await drawAlerts();
    };

    // 기존 회원: 휴대전화 번호 입력 카드(수집 안내와 함께 받는다). 입력 전에도 마이페이지의 다른 기능은 그대로 쓸 수 있다.
    if (phoneCard) {
      const pf2 = $("#phoneForm");
      const tel = $("#phTel");
      const telErr = $("#phTelErr");
      const pmsg = $("#phoneMsg");
      show($("#phSmsRow"), false); // 브라우저에 남은 옛 화면의 문자 전용 동의 칸은 쓰지 않는다
      tel.addEventListener("blur", () => { if (!phoneProblem(tel.value)) tel.value = fmtPhone(tel.value); });
      pf2.addEventListener("submit", async (e) => {
        e.preventDefault();
        msg(pmsg, "");
        if (!setErr(tel, telErr, phoneProblem(tel.value))) { focusEl(tel); return; }
        const row = { phone: normalizePhone(tel.value) };
        await busy($('button[type="submit"]', pf2), "저장하는 중…", async () => {
          const { data, error } = await sb().from("profiles").update(row).eq("id", user.id).select().maybeSingle();
          if (isPhoneFormatErr(error)) { setErr(tel, telErr, PHONE_INVALID); focusEl(tel); return; }
          if (error || !data) { msg(pmsg, error ? errText(error) : "저장하지 못했습니다. 다시 로그인해 주세요."); return; }
          apply(data); // 카드가 사라지고 번호가 표시되며, 회원 정보에 번호 칸이 나타난다(다른 칸의 입력은 그대로 둔다)
          msg(out, "휴대전화 번호를 저장했습니다.", "ok");
          out.setAttribute("tabindex", "-1"); // 카드가 사라지므로 초점을 안내문으로 옮긴다
          focusEl(out);
          await flushAndDraw(); // 번호가 없어 미뤄 둔 알림 신청
        });
      });
    }
    apply(profile);

    // 비밀번호 변경 (이메일로 가입한 회원만)
    if (providers.includes("email")) {
      show($("#pwCard"));
      const f = $("#pwForm");
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const pout = $("#pwMsg");
        msg(pout, "");
        const cur = $("#curPw");
        if (!setErr(cur, $("#curPwErr"), cur.value ? "" : "현재 비밀번호를 입력해 주세요.")) { focusEl(cur); return; }
        const bad = checkNewPassword($("#chPw"), $("#chPw2"));
        if (bad) { focusEl(bad); return; }
        await busy($('button[type="submit"]', f), "바꾸는 중…", async () => {
          const check = await sb().auth.signInWithPassword({ email: user.email, password: cur.value });
          if (check.error) {
            if (check.error.code === "invalid_credentials") { setErr(cur, $("#curPwErr"), "현재 비밀번호가 맞지 않습니다."); focusEl(cur); }
            else msg(pout, errText(check.error));
            return;
          }
          const { error } = await sb().auth.updateUser({ password: $("#chPw").value, current_password: cur.value });
          if (error) { msg(pout, errText(error)); return; }
          f.reset();
          msg(pout, "비밀번호를 바꿨습니다. 다른 기기에서도 새 비밀번호로 로그인해 주세요.", "ok");
        });
      });
    }

    flushAndDraw();

    // 모든 기기에서 로그아웃
    $("#signOutAll").addEventListener("click", async (e) => {
      if (!window.confirm("이 기기를 포함해 로그인된 모든 기기에서 로그아웃하시겠습니까?")) return;
      await busy(e.currentTarget, "로그아웃 중…", async () => {
        const { error } = await sb().auth.signOut({ scope: "global" });
        if (error && !isNetworkError(error)) await sb().auth.signOut({ scope: "local" });
        else if (error) { msg($("#authMsg"), errText(error)); return; }
        location.replace("login.html?m=signed-out-all");
      });
    });

    wireWithdrawal();
  }

  // 회원 탈퇴(마이페이지와 번호 확인 화면이 함께 쓴다)
  let withdrawalWired = false;
  function wireWithdrawal() {
    if (withdrawalWired) return;
    withdrawalWired = true;
    const delInput = $("#delConfirm");
    const delBtn = $("#delBtn");
    delInput.addEventListener("input", () => { delBtn.disabled = delInput.value.trim() !== "탈퇴"; });
    delBtn.addEventListener("click", async () => {
      if (!window.confirm("정말 탈퇴하시겠습니까? 회원 정보가 바로 삭제되며 되돌릴 수 없습니다."
        + ($("#pvKeepNote") ? " 번호 확인 문자를 요청한 적이 있다면, 우리 서비스에는 문자 발송 한도를 위한 기록이 화면의 안내대로 더 남습니다. " + PV_NOTICE.leaveSender : ""))) return;
      await busy(delBtn, "탈퇴 처리 중…", async () => {
        const { error } = await sb().rpc("delete_my_account");
        if (error) { msg($("#delMsg"), errText(error)); return; }
        await sb().auth.signOut({ scope: "local" }).catch(() => {});
        storage.removeItem(STORAGE_KEY);
        setNavSignedOut();
        if (pvScreen) pvScreen.stop();
            if ($("#pvAlerts")) $("#pvAlerts").remove(); // 탈퇴한 회원의 알림 목록을 화면에 남기지 않는다
        show($("#pvTools"), false);
        show($("#acct"), false);
        msg($("#authMsg"), "");
        show($("#deletedCard"));
        focusEl($("#deletedTitle"));
      });
      delBtn.disabled = delInput.value.trim() !== "탈퇴";
    });
  }

  // ─────────────────────────────────────────────────────────
  // 관리자: 회원 목록
  async function pageAdmin() {
    const out = $("#authMsg");
    const loading = $("#pageLoading");
    const { data: { session } } = await sb().auth.getSession();
    if (!session) { location.replace("login.html?next=admin.html"); return; }

    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb().rpc("admin_list_members").range(from, from + 999);
      if (error) {
        show(loading, false);
        // 관리자 확인에서 거절된 경우와 그 밖의 권한 오류를 구분해 보여 준다(원인 파악용)
        msg(out, error.code === "42501" && /관리자만/.test(error.message || "")
          ? "관리자만 볼 수 있는 페이지입니다. 관리자로 지정한 계정으로 로그인했는지 확인해 주세요."
          : `회원 목록을 불러오지 못했습니다. (${error.code || ""} ${error.message || ""})`);
        return;
      }
      rows.push(...data);
      if (data.length < 1000) break;
    }
    // 문자 인증으로 확인한 번호(DB: admin_member_phones.sql). 위 목록의 phone 은 예전 칸이라 새 회원은 비어 있다.
    // 인증한 번호가 있으면 그 번호를, 없으면 예전 칸을 쓴다. 함수가 없으면(설치 전) 예전 칸만 지금처럼 보여 준다.
    // 번호는 표 · CSV 에 글자로만 쓰고, 브라우저 저장소 · 주소 · 콘솔에 남기지 않는다.
    const verified = new Map();
    let phoneFrom = false; // 인증한 번호를 받았을 때만 「인증」 · 「예전 칸」을 붙인다
    {
      const { data, error } = await sb().rpc("admin_member_phones");
      if (!error && Array.isArray(data)) {
        phoneFrom = true;
        for (const v of data) if (v && v.user_id && /^8210\d{8}$/.test(v.phone || "")) verified.set(v.user_id, "0" + v.phone.slice(2));
      } else if (!error || error.code !== "PGRST202") msg(out, "인증한 휴대전화 번호를 불러오지 못해 예전 칸의 번호만 보여 줍니다.", "info");
    }
    const phoneOf = (r) => verified.get(r.id) || r.phone || "";
    const phoneKind = (r) => (!phoneFrom ? "" : verified.has(r.id) ? "인증" : r.phone ? "예전 칸" : "");
    const phoneCell = (r) => (phoneOf(r) ? fmtPhone(phoneOf(r)) + (phoneKind(r) ? ` (${phoneKind(r)})` : "") : "");
    show(loading, false);
    show($("#admBody"));

    // 휴대전화용 DB 설정 전이면 목록에 phone 열이 없다 → 새 칸은 '-' 로 두고 안내한다(인증한 번호를 받았으면 그 번호로 센다)
    const phoneReady = phoneFrom || !rows.length || hasCol(rows[0], "phone");
    if (!phoneReady) msg(out, "휴대전화 번호용 데이터베이스 설정(20261002000000_phone.sql)이 아직 적용되지 않았습니다.", "info");
    // 여기의 수신 값은 예전 칸(profiles)의 값이다. 새 회원의 동의가 아니므로 광고를 보낼 회원을 고르는 데 쓰지 않는다.
    // 아래 두 조건은 거르기와 세기에만 쓴다: 예전 값이 있고 이메일 인증과 가입 마무리를 끝낸 회원(문자는 번호도 있음).
    const OLD_ADS = "예전 동의 값";
    const NOT_FOR_ADS = "(발송에 쓰지 않음)";
    const status = (r) => (!r.email_confirmed ? "메일 인증 전" : !r.profile_completed ? "가입 마무리 전" : "");
    // 문자 예전 동의 값은 예전 칸의 값이라 예전 칸의 번호로만 본다(인증한 번호로 바꾸지 않는다)
    const emailTarget = (r) => !!r.marketing_opt_in && r.email_confirmed && r.profile_completed;
    const smsTarget = (r) => !!r.marketing_sms_opt_in && !!r.phone && r.email_confirmed && r.profile_completed;
    // 표·CSV 의 예전 동의 값 칸: 위 조건에 맞지 않으면 「있음(메일 인증 전)」처럼 구분해 적는다
    const optCell = (on, target, r, at) => (!on ? "" : target ? `${OLD_ADS}: 있음` : `${OLD_ADS}: 있음(${status(r) || "휴대전화 번호 없음"})`) + (on && at ? ` (${at})` : "");
    const count = (fn) => rows.filter(fn).length;
    const stats = [
      ["전체 회원", rows.length],
      ["학생", count((r) => r.member_type === "학생")],
      ["학부모", count((r) => r.member_type === "학부모")],
      ["기타", count((r) => r.member_type === "기타")],
      ["가입 마무리 전", count((r) => !r.profile_completed || !r.email_confirmed)],
      ["휴대전화 번호 미입력", phoneReady ? count((r) => r.profile_completed && !phoneOf(r)) : "-"],
      [`이메일 ${OLD_ADS}${NOT_FOR_ADS}`, count(emailTarget)],
      [`문자 ${OLD_ADS}${NOT_FOR_ADS}`, phoneReady ? count(smsTarget) : "-"],
    ];
    $("#admStats").replaceChildren(...stats.map(([label, n]) => {
      const d = document.createElement("div");
      d.className = "stat";
      const b = document.createElement("b");
      b.textContent = typeof n === "number" ? n.toLocaleString("ko-KR") : n;
      const s = document.createElement("span");
      s.textContent = label;
      d.append(b, s);
      return d;
    }));

    const search = $("#admSearch");
    const onlyMkt = $("#admMkt");
    const onlySms = $("#admSms"); // 브라우저에 남은 옛 화면에는 없다
    const body = $("#admRows");
    const provider = (r) => PROVIDER_NAMES[r.provider] || r.provider;
    // 표의 칸(제목, 값). 제목 줄도 여기서 그린다: 브라우저에 남은 옛 화면(칸 수가 다른 제목 줄)에서도 제목과 값이 어긋나지 않는다.
    const cols = [
      ["가입일", (r) => fmtDate(r.created_at)],
      ["이름", (r) => [r.name, status(r) && `(${status(r)})`].filter(Boolean).join(" ")],
      ["이메일", (r) => r.email],
      ["휴대전화", phoneCell],
      ["구분", (r) => r.member_type],
      ["학년", (r) => r.grade],
      [`이메일 ${OLD_ADS}${NOT_FOR_ADS}`, (r) => optCell(r.marketing_opt_in, emailTarget(r), r, fmtDate(r.marketing_opt_in_at))],
      [`문자 ${OLD_ADS}${NOT_FOR_ADS}`, (r) => optCell(r.marketing_sms_opt_in, smsTarget(r), r, fmtDate(r.marketing_sms_opt_in_at))],
      ["가입 방식", provider],
      ["최근 로그인", (r) => fmtDateTime(r.last_sign_in_at)],
    ];
    drawHead(body, cols);
    let shown = rows;
    function render() {
      const qv = search.value.trim().toLowerCase();
      // 검색어가 숫자·하이픈·공백·+ 뿐이면 휴대전화 번호로 찾는다(숫자만 비교)
      const qd = /^[\d\s+()-]+$/.test(qv) ? normalizePhone(qv) : "";
      shown = rows.filter((r) => (!onlyMkt.checked || emailTarget(r))
        && (!onlySms || !onlySms.checked || smsTarget(r))
        && (!qv || (r.name || "").toLowerCase().includes(qv) || (r.email || "").toLowerCase().includes(qv)
          || (!!qd && phoneOf(r).includes(qd))));
      drawRows(body, cols, shown, rows.length ? "조건에 맞는 회원이 없습니다." : "아직 회원이 없습니다.");
      $("#admCount").textContent = `${shown.length.toLocaleString("ko-KR")}명 표시 중 (전체 ${rows.length.toLocaleString("ko-KR")}명)`;
    }
    search.addEventListener("input", render);
    onlyMkt.addEventListener("change", render);
    if (onlySms) onlySms.addEventListener("change", render);
    render();

    // CSV 는 화면 필터를 따른다. 휴대전화는 010-1234-5678 꼴(숫자만 내보내면 엑셀에서 앞자리 0 이 사라진다).
    // 예전 동의 값은 머리글에도 「발송에 쓰지 않음」을 적는다. 저장된 값과 일시는 그대로 내보낸다.
    // 휴대전화는 표와 같은 번호다. 인증한 번호를 받았을 때만 바로 뒤에 「휴대전화 구분」(인증 · 예전 칸)을 더한다.
    const kindCol = (list, value) => (phoneFrom ? [...list.slice(0, 4), value, ...list.slice(4)] : list);
    $("#admCsv").addEventListener("click", () => downloadCsv("snucoach-members",
      kindCol(["가입일시", "이름", "이메일", "휴대전화", "회원 구분", "학년",
        `이메일 ${OLD_ADS}${NOT_FOR_ADS}`, `이메일 ${OLD_ADS}: 인증·가입 완료${NOT_FOR_ADS}`, `이메일 ${OLD_ADS}의 일시${NOT_FOR_ADS}`,
        `문자 ${OLD_ADS}${NOT_FOR_ADS}`, `문자 ${OLD_ADS}: 인증·가입 완료, 번호 있음${NOT_FOR_ADS}`, `문자 ${OLD_ADS}의 일시${NOT_FOR_ADS}`,
        "가입 방식", "이메일 인증", "가입 마무리", "최근 로그인"], "휴대전화 구분"),
      shown.map((r) => kindCol([
        fmtDateTime(r.created_at), r.name, r.email, phoneOf(r) ? fmtPhone(phoneOf(r)) : "", r.member_type, r.grade,
        optCell(r.marketing_opt_in, emailTarget(r), r) || `${OLD_ADS}: 없음`, emailTarget(r) ? "예" : "아니요", r.marketing_opt_in_at ? fmtDateTime(r.marketing_opt_in_at) : "",
        optCell(r.marketing_sms_opt_in, smsTarget(r), r) || `${OLD_ADS}: 없음`, smsTarget(r) ? "예" : "아니요", r.marketing_sms_opt_in_at ? fmtDateTime(r.marketing_sms_opt_in_at) : "",
        provider(r), r.email_confirmed ? "완료" : "전",
        r.profile_completed ? "완료" : "전", r.last_sign_in_at ? fmtDateTime(r.last_sign_in_at) : "",
      ], phoneKind(r)))));

    adminRecruit();
    adminAlerts();
    adminReviews();
  }

  // 관리자: 모집 문자 목록(보기만 한다). 누구를 넣을지는 서버가 정한다. DB: sql/13_recruit_list.sql
  // 번호는 이 표에 글자로만 보여 주고, 브라우저 저장소 · 주소 · 콘솔에 남기지 않는다.
  async function adminRecruit() {
    const box = $("#admRecruit");
    if (!box) return; // 브라우저에 남은 옛 화면
    const { data, error } = await sb().rpc("admin_recruit_list");
    show(box);
    if (error || !Array.isArray(data)) {
      msg($("#rcMsg"), error && error.code === "PGRST202" ? "모집 문자 목록을 아직 쓸 수 없습니다." : "모집 문자 목록을 불러오지 못했습니다.");
      return;
    }
    const body = $("#rcRows");
    const cols = [
      ["이름", (r) => r.name],
      ["휴대전화", (r) => fmtPhone(r.phone)],
      ["구분", (r) => r.member_type],
      ["학년", (r) => r.grade],
      ["동의한 때", (r) => fmtDateTime(r.agreed_at)],
    ];
    drawHead(body, cols);
    drawRows(body, cols, data, "목록에 있는 회원이 없습니다.");
    $("#rcCount").textContent = `${data.length.toLocaleString("ko-KR")}명`;
    show($("#rcBody"));
  }

  // 관리자: 목표 대학 입시 정보 알림 신청
  async function adminAlerts() {
    const box = $("#admAlerts");
    if (!box) return;
    const { data, error } = await sb().rpc("admin_list_target_alerts");
    show(box);
    if (error) {
      msg($("#alMsg"), error.code === "PGRST202"
        ? "알림 기능용 데이터베이스 설정(20261001010000_target_alerts.sql)이 아직 적용되지 않았습니다."
        : `알림 신청 목록을 불러오지 못했습니다. (${error.code || ""} ${error.message || ""})`);
      return;
    }
    const rows = data || [];
    const sel = $("#alUniv");
    const counts = {};
    rows.forEach((r) => { counts[r.univ] = (counts[r.univ] || 0) + 1; });
    ALERT_UNIVS.filter((u) => counts[u]).forEach((u) => {
      const o = document.createElement("option");
      o.value = u;
      o.textContent = `${u} (${counts[u]})`;
      sel.append(o);
    });
    const body = $("#alRows");
    // 문자로 보내도 되는 신청인지(sms_ok): 번호를 받은 뒤에 「이메일이나 문자로」 화면에서 신청한 알림만 해당한다.
    // 번호를 받기 전에 신청한 알림(개정 전 신청분 포함)은 이메일로만 보낸다. 휴대전화용 DB 설정 전이면 열이 없다 → '-'.
    const smsWay = (r) => (!hasCol(r, "sms_ok") ? "" : r.sms_ok ? "이메일·문자" : "이메일만");
    const cols = [
      ["대학", (r) => r.univ],
      ["계열", (r) => r.track],
      ["이름", (r) => r.name],
      ["이메일", (r) => r.email],
      ["휴대전화", (r) => (r.phone ? fmtPhone(r.phone) : "")],
      ["보내는 방법", smsWay],
      ["구분", (r) => r.member_type],
      ["학년", (r) => r.grade],
      ["신청일", (r) => fmtDate(r.created_at)],
    ];
    drawHead(body, cols);
    let shown = rows;
    function render() {
      shown = rows.filter((r) => !sel.value || r.univ === sel.value);
      drawRows(body, cols, shown, "아직 알림 신청이 없습니다.");
      const people = new Set(rows.map((r) => r.email)).size;
      $("#alCount").textContent = `${shown.length.toLocaleString("ko-KR")}건 표시 중 (전체 ${rows.length.toLocaleString("ko-KR")}건 · ${people.toLocaleString("ko-KR")}명)`;
    }
    sel.addEventListener("change", render);
    render();
    $("#alCsv").addEventListener("click", () => downloadCsv("snucoach-target-alerts",
      ["대학", "계열", "이름", "이메일", "휴대전화", "보내는 방법", "회원 구분", "학년", "신청일시"],
      shown.map((r) => [r.univ, r.track, r.name, r.email, r.phone ? fmtPhone(r.phone) : "", smsWay(r), r.member_type, r.grade, fmtDateTime(r.created_at)])));
  }

  // 관리자: 회원 후기(숨김·숨김 해제·수강 확인·작성자 알림 기록). DB: supabase/migrations/20261003000000_reviews.sql
  async function adminReviews() {
    const box = $("#admReviews");
    if (!box) return; // 브라우저에 남은 옛 화면
    const out = $("#rvMsg");
    const body = $("#rvRows");
    const stateSel = $("#rvState");
    const search = $("#rvSearch");
    const dlg = $("#rvHideDlg");
    const reason = $("#rvHideReason");
    const reasonErr = $("#rvHideReasonErr");
    const noteEl = $("#rvHideNote");
    const noteErr = $("#rvHideNoteErr");
    const dlgMsg = $("#rvHideMsg");
    let rows = [];
    let shown = [];
    let target = null;
    let opener = null; // 숨김 창을 연 버튼(창을 닫으면 초점을 돌려준다)
    const DAY = 86400000;
    const mdDate = (iso) => new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" }).format(new Date(iso));
    const edited = (r) => Date.parse(r.updated_at) !== Date.parse(r.created_at);
    const dayCount = (iso) => Math.max(1, Math.floor((Date.now() - Date.parse(iso)) / DAY) + 1);
    const tempUntil = (r) => Date.parse(r.hidden_at) + TEMP_DAYS * DAY; // 임시 조치 기한
    const tempAuto = (r) => Date.parse(r.hidden_at) + TEMP_AUTO_DAYS * DAY; // 이 시각이 지나면 다음 정리 작업이 다시 게시한다
    const tempLeft = (r) => Math.ceil((tempAuto(r) - Date.now()) / DAY);
    const rpcErr = (error) => (error.code === "RV004" ? "후기를 찾을 수 없습니다. 작성자가 지웠을 수 있습니다."
      : error.code === "RV008" || /본인 계정으로 쓴 후기/.test(error.message || "") ? "본인 계정으로 쓴 후기는 직접 처리할 수 없습니다."
        : error.code === "42501" ? "관리자만 할 수 있습니다. 관리자로 지정한 계정으로 로그인했는지 확인해 주세요."
          : error.code === "23514" && error.message ? error.message
            : `처리하지 못했습니다. (${error.code || ""} ${error.message || ""})`);

    // 다시 살펴볼 글에 붙는 표시(상태 칸에 적고, 「확인할 글」 필터로 모아 본다)
    //  - 숨긴 뒤 작성자가 고친 글: 다시 보고 기준에 해당하지 않으면 숨김을 해제한다(약관 제10조 제7항)
    //  - 다른 후기를 숨긴 뒤 같은 회원이 올리거나 고친 글: 숨긴 내용을 옮겨 적지 않았는지 본다
    //  - 임시 조치 기한이 7일 이내로 남은 글, 작성자에게 알렸다는 기록이 없는 숨김 글
    let flagsOf = new Map();
    function computeFlags() {
      const firstHide = new Map(); // 이메일 → 그 회원의 글 가운데 가장 먼저 숨긴 시각
      rows.forEach((r) => {
        if (!r.hidden_at || !r.email) return;
        const t = Date.parse(r.hidden_at);
        if (!firstHide.has(r.email) || t < firstHide.get(r.email)) firstHide.set(r.email, t);
      });
      flagsOf = new Map(rows.map((r) => {
        const f = [];
        if (r.hidden_at) {
          if (Date.parse(r.updated_at) > Date.parse(r.hidden_at)) f.push(`숨긴 뒤 작성자가 고침(${mdDate(r.updated_at)}). 다시 확인해 주세요`);
          if (r.hidden_reason === HIDE_TEMP && tempLeft(r) <= 7) f.push(tempLeft(r) > 1 ? `임시 조치 글이 ${tempLeft(r)}일 뒤 자동으로 다시 게시됩니다` : "임시 조치 글이 곧 자동으로 다시 게시됩니다");
          if (!r.notified_at) f.push("작성자 알림 기록 없음");
        } else if (r.email && firstHide.has(r.email) && Date.parse(r.updated_at) > firstHide.get(r.email)) {
          f.push("이 회원의 다른 후기를 숨긴 뒤에 올리거나 고친 글");
        }
        return [r.id, f];
      }));
    }
    const flags = (r) => flagsOf.get(r.id) || [];

    async function load() {
      const list = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb().rpc("admin_list_reviews").range(from, from + 999);
        if (error) {
          show(box);
          const missing = error.code === "PGRST202";
          msg(out, missing
            ? "회원 후기용 데이터베이스 설정(20261003000000_reviews.sql)이 아직 적용되지 않았습니다."
            : `후기 목록을 불러오지 못했습니다. (${error.code || ""} ${error.message || ""})`, missing ? "info" : "error");
          show($("#rvBody"), false);
          return false;
        }
        list.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      rows = list;
      computeFlags();
      show(box);
      show($("#rvBody"));
      render();
      return true;
    }

    // 작성자에게 보내는 안내 메일. 메일 앱이 열리고, 보내는 것은 관리자가 직접 한다. 보낸 뒤 「알림 기록」으로 남긴다.
    //   hide: 숨김 안내(사유와 이의 제기 방법. 임시 조치는 기한 포함) · unhide: 해제 결과 · keep: 이의 검토 결과(숨김 유지)
    const KAKAO_URL = "https://pf.kakao.com/_wiwxmG/chat";
    function mailHref(r, kind, why, detail) {
      const what = `${fmtDate(r.created_at)}에 올리신 후기(${r.program}, 글 번호 ${r.id})`;
      const detailLine = detail ? [`구체 사유: ${detail}`] : [];
      const temp = why === HIDE_TEMP;
      let subject;
      let lines;
      if (kind === "unhide") {
        subject = "[스누코치] 후기 다시 게시 안내";
        lines = [
          `회원님이 ${what}의 숨김 처리를 해제하여 다시 게시했음을 알려 드립니다.`,
          "",
          `- 후기 페이지: ${site("reviews.html#member-reviews")}`,
          `- 운영 기준: ${site("terms.html#reviews")}`,
        ];
      } else if (kind === "keep") {
        subject = "[스누코치] 후기 숨김 처리 이의 검토 결과";
        lines = [
          `회원님이 ${what}의 숨김 처리에 대해 알려 주신 내용을 확인했습니다. 확인한 결과 이 후기가 회원 후기 운영 기준(${why})에 해당하여 숨김 처리를 유지함을 알려 드립니다.`,
          ...detailLine,
          "",
          "- 해당하는 부분을 고친 뒤 알려 주시면 다시 확인해, 기준에 해당하지 않으면 다시 게시합니다.",
          `- 더 알리실 내용이 있으면 이 메일에 답장하거나 카카오톡 채널(${KAKAO_URL})로 알려 주세요.`,
          `- 운영 기준: ${site("terms.html#reviews")}`,
        ];
      } else if (temp) {
        subject = "[스누코치] 후기 임시 조치 안내";
        lines = [
          `회원님이 ${what}로 권리를 침해당했다는 신고가 접수되어, 이용약관 제10조 제8항에 따라 ${mdDate(new Date(tempUntil(r)).toISOString())}까지 임시로 숨김 처리했음을 알려 드립니다(임시 조치). 그동안 다른 사람에게는 보이지 않습니다.`,
          ...detailLine,
          "",
          "- 스누코치는 이 기간에 양쪽의 설명을 확인해 다시 게시할지 정하고 결과를 알려 드립니다. 그때까지 정하지 못하면 다시 게시합니다.",
          `- 의견이나 설명할 자료가 있으면 이 메일에 답장하거나 카카오톡 채널(${KAKAO_URL})로 알려 주세요.`,
          "- 후기 페이지의 「내가 쓴 후기」에서 내용을 고치거나 지울 수 있습니다. 숨김 처리된 후기를 지우면 14일 동안 새 후기를 올릴 수 없습니다.",
          `- 운영 기준: ${site("terms.html#reviews")}`,
        ];
      } else {
        subject = "[스누코치] 후기 숨김 처리 안내";
        lines = [
          `회원님이 ${what}가 회원 후기 운영 기준(${why})에 따라 숨김 처리되어 다른 사람에게 보이지 않게 되었음을 알려 드립니다.`,
          ...detailLine,
          "",
          "- 후기 페이지의 「내가 쓴 후기」에서 숨김 사유를 확인하고 내용을 고치거나 지울 수 있습니다. 숨김 처리된 후기를 지우면 14일 동안 새 후기를 올릴 수 없습니다.",
          `- 내용을 고쳤거나 숨김 처리에 이의가 있으면 이 메일에 답장하거나 카카오톡 채널(${KAKAO_URL})로 알려 주세요. 확인한 뒤 운영 기준에 해당하지 않으면 다시 게시하고 결과를 알려 드립니다.`,
          `- 운영 기준: ${site("terms.html#reviews")}`,
        ];
      }
      const text = ["안녕하세요, 스누코치입니다.", "", ...lines, "", "스누코치 드림"].join("\r\n");
      return `mailto:${encodeURIComponent(r.email || "").replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
    }
    function mailLink(r, kind, label) {
      const a = document.createElement("a");
      a.className = "btn btn-line btn-sm";
      a.href = mailHref(r, kind, r.hidden_reason, r.hidden_note);
      a.textContent = label;
      return a;
    }
    const button = (label, fn, cls) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls || "btn btn-line btn-sm";
      b.textContent = label;
      b.addEventListener("click", () => fn(b));
      return b;
    };
    // 처리 결과 안내 아래에 붙이는 버튼 줄: 메일 쓰기 + 「알림 보냄으로 기록」
    function noticeActions(r, kind, noticeKind, mailLabel) {
      const wrap = document.createElement("div");
      wrap.className = "msg-actions";
      wrap.append(mailLink(r, kind, mailLabel), button("알림 보냄으로 기록", (b) => busy(b, "기록하는 중…", () => logNotice(r, noticeKind))));
      return wrap;
    }
    async function logNotice(r, noticeKind) {
      return call("admin_log_review_notice", { p_id: r.id, p_kind: noticeKind }, `「${noticeKind}」을 보냈다고 처리 기록에 남겼습니다.`);
    }

    async function call(fn, args, okText) {
      const { error } = await sb().rpc(fn, args);
      if (error) {
        if (error.code === "RV004") await load();
        msg(out, error.code === "PGRST202" ? "데이터베이스 설정(20261003000000_reviews.sql)을 다시 실행해 주세요. 이 기능은 새 판에 들어 있습니다." : rpcErr(error));
        focusEl(out);
        return false;
      }
      await load();
      msg(out, okText, "ok");
      focusEl(out);
      return true;
    }

    function actions(r) {
      const wrap = document.createElement("div");
      wrap.className = "adm-acts";
      const back = () => { wrap.replaceChildren(...normal()); focusEl(wrap.querySelector("button")); };
      // window.confirm 대신 한 번 더 누르게 한다
      const confirmIn = (text, okLabel, fn) => {
        const q = document.createElement("span");
        q.className = "adm-confirm";
        q.textContent = text;
        const no = button("그만두기", back);
        wrap.replaceChildren(q, button(okLabel, (b) => busy(b, "처리 중…", fn), "btn btn-danger btn-sm"), no);
        focusEl(no);
      };
      const normal = () => {
        const list = [];
        if (REVIEW_VERIFIABLE.includes(r.program)) {
          list.push(r.verified
            ? button("확인 취소", () => confirmIn("착오로 붙인 수강 확인만 취소합니다. 취소할까요?", "확인 취소",
              () => call("admin_set_review_verified", { p_id: r.id, p_verified: false }, "수강 확인을 취소했습니다.")))
            : button("수강 확인", (b) => busy(b, "처리 중…",
              () => call("admin_set_review_verified", { p_id: r.id, p_verified: true }, "수강 확인 표시를 붙였습니다."))));
        }
        if (r.hidden_at) {
          list.push(
            button("숨김 해제", () => confirmIn("다시 게시할까요?", "다시 게시", async () => {
              const done = await call("admin_set_review_hidden", { p_id: r.id, p_hidden: false }, "숨김을 해제해 다시 게시했습니다. 작성자에게 결과를 알려 주세요.");
              if (done) { out.append(noticeActions(r, "unhide", "해제 결과 안내", "작성자에게 결과 메일 쓰기")); focusEl(out); }
            })),
            button("사유 고치기", (b) => openHide(r, b)),
            mailLink(r, "hide", "작성자에게 알리기"),
            mailLink(r, "keep", "이의 결과 메일"),
            // 어떤 안내를 보냈는지 골라 기록한다
            button("알림 기록", () => {
              const q = document.createElement("span");
              q.className = "adm-confirm";
              q.textContent = "작성자에게 보낸 안내를 골라 주세요. 처리 기록에 남습니다.";
              const no = button("그만두기", back);
              wrap.replaceChildren(q,
                button("숨김 안내", (b) => busy(b, "기록하는 중…", () => logNotice(r, "숨김 안내"))),
                button("이의 검토 결과 안내", (b) => busy(b, "기록하는 중…", () => logNotice(r, "이의 검토 결과 안내"))),
                no);
              focusEl(no);
            }),
          );
        } else {
          list.push(button("숨김", (b) => openHide(r, b)));
        }
        return list;
      };
      wrap.append(...normal());
      return wrap;
    }

    // 상태 칸: 숨김 여부·사유·메모·기간, 임시 조치 기한, 작성자 알림 기록, 다시 살펴볼 표시
    function statusCell(r) {
      const d = document.createElement("div");
      d.className = "adm-status";
      const lines = [];
      if (r.hidden_at) {
        lines.push(`숨김 · ${r.hidden_reason}`);
        if (r.hidden_note) lines.push(r.hidden_note);
        lines.push(`${mdDate(r.hidden_at)}부터 ${dayCount(r.hidden_at)}일째`);
        if (r.hidden_reason === HIDE_TEMP) lines.push(`임시 조치 기한 ${mdDate(new Date(tempUntil(r)).toISOString())} · ${mdDate(new Date(tempAuto(r)).toISOString())} 이후 자동 재게시`);
        if (r.notified_at) lines.push(`작성자 알림 ${mdDate(r.notified_at)} 기록`);
      } else {
        lines.push("게시 중");
      }
      d.textContent = lines.join("\n");
      flags(r).forEach((t) => {
        const f = document.createElement("span");
        f.className = "adm-flag";
        f.textContent = t;
        d.append(f);
      });
      return d;
    }
    const memberCell = (r) => {
      const n = r.email ? rows.filter((x) => x.email === r.email).length : 0;
      return [[r.name, r.member_type].filter(Boolean).join(" · "), r.email, n > 1 && `이 회원의 후기 ${n}건`, r.banned && "작성 제한"].filter(Boolean).join("\n");
    };

    // 「관리」를 번호 바로 다음에 둔다(표가 넓어 맨 끝에 두면 가로로 밀어야 버튼이 보인다)
    const cols = [
      ["번호", (r) => String(r.id)],
      ["관리", actions],
      ["상태", statusCell, "lines"],
      ["작성일", (r) => fmtDate(r.created_at) + (edited(r) ? `\n수정 ${mdDate(r.updated_at)}` : ""), "lines"],
      ["별점", (r) => String(r.rating)],
      ["프로그램", (r) => r.program],
      ["본문", (r) => { const d = document.createElement("div"); d.className = "adm-body"; d.textContent = r.body; return d; }, "wrap"],
      ["표시 이름", (r) => r.author_label],
      ["회원", memberCell, "lines"],
      ["수강 확인", (r) => (r.verified ? `확인 (${mdDate(r.verified_at)})` : "")],
    ];
    drawHead(body, cols);
    function render() {
      const qv = search.value.trim().toLowerCase();
      const st = stateSel.value;
      shown = rows.filter((r) => (!st || (st === "check" ? flags(r).length > 0 : (st === "hidden") === !!r.hidden_at))
        && (!qv || String(r.id) === qv || [r.name, r.email, r.body, r.author_label, r.program].some((v) => (v || "").toLowerCase().includes(qv))));
      drawRows(body, cols, shown, rows.length ? "조건에 맞는 후기가 없습니다." : "아직 회원 후기가 없습니다.");
      const n = (x) => x.toLocaleString("ko-KR");
      const hidden = rows.filter((r) => r.hidden_at);
      const check = rows.filter((r) => flags(r).length).length;
      $("#rvCount").textContent = `${n(shown.length)}건 표시 중 (전체 ${n(rows.length)}건 · 게시 중 ${n(rows.length - hidden.length)} · 숨김 ${n(hidden.length)} · 수강 확인 ${n(rows.filter((r) => r.verified).length)} · 확인할 글 ${n(check)})`;
      // 숨긴 글이 낮은 별점에 쏠려 있지 않은지 스스로 점검하는 줄
      const dist = $("#rvDist");
      dist.textContent = hidden.length
        ? `숨긴 글의 별점: ${[1, 2, 3, 4, 5].map((s) => `${s}점 ${n(hidden.filter((r) => r.rating === s).length)}`).join(" · ")} / 게시 중인 글의 별점: ${[1, 2, 3, 4, 5].map((s) => `${s}점 ${n(rows.filter((r) => !r.hidden_at && r.rating === s).length)}`).join(" · ")}`
        : "";
      show(dist, !!hidden.length);
    }
    stateSel.addEventListener("change", render);
    search.addEventListener("input", render);

    // 숨김 창
    const NOTE_NEEDED = "이 사유는 메모에 구체 사유를 적어 주세요.";
    const syncNote = () => {
      const need = HIDE_NOTE_REQUIRED.includes(reason.value);
      $("#rvHideNoteOpt").textContent = need ? "(필수)" : "(선택)";
      if (!need) setErr(noteEl, noteErr, "");
    };
    reason.addEventListener("change", () => { if (reason.value) setErr(reason, reasonErr, ""); syncNote(); });
    function openHide(r, from) {
      target = r;
      opener = from || null;
      $("#rvHideTitle").textContent = r.hidden_at ? "숨김 사유 고치기" : "후기 숨김";
      $("#rvHideOk").textContent = r.hidden_at ? "사유 저장" : "숨김 처리";
      $("#rvHideBody").textContent = `글 번호 ${r.id} · 별점 ${r.rating}점 · ${r.program} · ${r.author_label}\n${r.body}`;
      reason.value = HIDE_REASONS.includes(r.hidden_reason) ? r.hidden_reason : "";
      noteEl.value = r.hidden_note || "";
      setErr(reason, reasonErr, "");
      setErr(noteEl, noteErr, "");
      msg(dlgMsg, "");
      syncNote();
      dlg.showModal();
      focusEl(reason);
    }
    $("#rvHideCancel").addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => { if (opener && opener.isConnected) focusEl(opener); });
    $("#rvHideOk").addEventListener("click", async (e) => {
      if (!target) return;
      const why = reason.value;
      const detail = noteEl.value.trim();
      let bad = null;
      if (!setErr(reason, reasonErr, HIDE_REASONS.includes(why) ? "" : "숨김 사유를 골라 주세요.")) bad = reason;
      if (!setErr(noteEl, noteErr, HIDE_NOTE_REQUIRED.includes(why) && detail.length < 2 ? NOTE_NEEDED : "")) bad = bad || noteEl;
      if (bad) { focusEl(bad); return; }
      await busy(e.currentTarget, "처리 중…", async () => {
        const r = target;
        const first = !r.hidden_at;
        const { error } = await sb().rpc("admin_set_review_hidden", { p_id: r.id, p_hidden: true, p_reason: why, p_note: detail || null });
        if (error) { msg(dlgMsg, rpcErr(error)); return; }
        dlg.close();
        await load();
        // 숨긴 날 작성자에게 사유와 이의 제기 방법을 알린다(약관 제10조)
        msg(out, first ? "숨김 처리했습니다. 오늘 안에 작성자에게 사유와 이의 제기 방법을 알리고, 보낸 뒤 「알림 보냄으로 기록」을 눌러 주세요."
          : "숨김 사유를 고쳤습니다. 작성자에게 알린 사유와 달라졌다면 다시 알려 주세요.", "ok");
        const now = rows.find((x) => x.id === r.id) || { ...r, hidden_at: new Date().toISOString() };
        out.append(noticeActions({ ...now, hidden_reason: why, hidden_note: detail }, "hide", "숨김 안내", "작성자에게 메일 쓰기"));
        focusEl(out);
      });
    });

    // CSV: 화면 필터를 따른다
    $("#rvCsv").addEventListener("click", () => downloadCsv("snucoach-reviews",
      ["글 번호", "작성일시", "수정일시", "상태", "숨김 사유", "숨김 메모", "숨김 일시", "작성자 알림 기록", "확인할 점", "별점", "프로그램", "본문", "표시 이름", "이름", "이메일", "회원 구분", "수강 확인", "수강 확인 일시", "작성 제한"],
      shown.map((r) => [r.id, fmtDateTime(r.created_at), edited(r) ? fmtDateTime(r.updated_at) : "", r.hidden_at ? "숨김" : "게시 중", r.hidden_reason, r.hidden_note,
        r.hidden_at ? fmtDateTime(r.hidden_at) : "", r.notified_at ? fmtDateTime(r.notified_at) : "", flags(r).join(" / "), r.rating, r.program, r.body, r.author_label, r.name, r.email, r.member_type,
        r.verified ? "확인" : "", r.verified_at ? fmtDateTime(r.verified_at) : "", r.banned ? "제한" : ""])));
    // 처리 기록: 숨김·사유 수정·해제·수강 확인·작성자 알림을 처리한 내역(작성자·본문 없음). 글이 지워진 뒤에도 남는다.
    const ACTIONS = { hide: "숨김", reason: "사유 수정", unhide: "숨김 해제", verify: "수강 확인", unverify: "수강 확인 취소", notify: "작성자 알림" };
    $("#rvLogCsv").addEventListener("click", (e) => busy(e.currentTarget, "불러오는 중…", async () => {
      const list = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb().rpc("admin_list_review_log").range(from, from + 999);
        if (error) { msg(out, `처리 기록을 불러오지 못했습니다. (${error.code || ""} ${error.message || ""})`); focusEl(out); return; }
        list.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      downloadCsv("snucoach-review-log",
        ["처리 일시", "글 번호", "처리", "별점", "프로그램", "사유", "메모", "처리한 관리자", "후기"],
        list.map((l) => [fmtDateTime(l.at), l.review_id, ACTIONS[l.action] || l.action, l.rating, l.program, l.reason, l.note, l.admin_email || (l.action === "unhide" ? "(자동)" : ""), l.deleted ? "지워짐" : "남아 있음"]));
    }));

    await load();
  }

  // 관리자 표: 제목 줄과 본문을 같은 칸 정의([제목, 값, 칸 클래스])로 그린다. 빈 값은 '-'(흐리게). 값이 Node 면 그대로 붙인다.
  function drawHead(tbody, cols) {
    const head = tbody.closest("table").tHead;
    if (!head || !head.rows[0]) return;
    head.rows[0].replaceChildren(...cols.map(([label]) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      return th;
    }));
  }
  function drawRows(tbody, cols, list, emptyText) {
    tbody.replaceChildren(...list.map((r) => {
      const tr = document.createElement("tr");
      cols.forEach(([, value, cls]) => {
        const td = document.createElement("td");
        const v = value(r);
        if (cls) td.className = cls;
        if (v instanceof Node) td.append(v);
        else {
          td.textContent = v || "-";
          if (!v) td.classList.add("muted");
        }
        tr.append(td);
      });
      return tr;
    }));
    if (!list.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = cols.length;
      td.className = "adm-empty";
      td.textContent = emptyText;
      tr.append(td);
      tbody.append(tr);
    }
  }

  // CSV: 엑셀 수식으로 해석될 수 있는 값(=, +, -, @ 로 시작)은 앞에 ' 를 붙여 무력화한다
  function downloadCsv(name, head, rows) {
    const cell = (v) => {
      let s = v == null ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [head, ...rows].map((r) => r.map(cell).join(","));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `${name}-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ─────────────────────────────────────────────────────────
  function stop(text, kind) {
    msg($("#authMsg"), text, kind);
    show($("#pageLoading"), false);
    if (PAGE === "reset") show($("#reqCard"));
    $$("form input, form select, form button, [data-oauth]").forEach((el) => { el.disabled = true; });
  }
  const problem = configProblem();
  const libOk = !!(window.supabase && typeof window.supabase.createClient === "function");

  // ── 목표 대학 입시 정보 알림 (대학 라인 잡기·마이페이지 공용) ──
  // 인서울 주요 대학만 대상(DB 의 target_alerts.univ 허용 목록과 같아야 함)
  const ALERT_UNIVS = ["서울대", "연세대", "고려대", "서강대", "성균관대", "한양대", "중앙대", "경희대", "한국외국어대",
    "서울시립대", "이화여대", "건국대", "동국대", "홍익대", "국민대", "숭실대", "세종대", "광운대"];
  const PENDING_KEY = "snucoach-alert-pending"; // 로그인 전에 고른 알림 대학(로그인 뒤 저장하고 지움)
  const alerts = {
    UNIVS: ALERT_UNIVS,
    eligible: (u) => ALERT_UNIVS.includes(u),
    setPending(list) { tryDo(() => localStorage.setItem(PENDING_KEY, JSON.stringify(list))); },
    getPending() { return tryDo(() => JSON.parse(localStorage.getItem(PENDING_KEY) || "[]"), []) || []; },
    clearPending() { tryDo(() => localStorage.removeItem(PENDING_KEY)); },
    async signedIn() { const { data } = await sb().auth.getSession(); return !!data.session; },
    phone: { normalize: normalizePhone, problem: phoneProblem, format: fmtPhone },
    // 알림을 저장해도 되는 상태인지: "ok" | "signed-out" | "onboarding"(가입 마무리 전) | "phone"(번호 없음) | "error"
    // 열 이름을 지정하지 않고 읽는다(select *): 휴대전화용 DB 설정 전에도 오류 없이 "ok" 가 된다.
    async gate() {
      const { data } = await sb().auth.getSession();
      if (!data.session) return { state: "signed-out" };
      const { data: row, error } = await sb().from("profiles").select("*").eq("id", data.session.user.id).maybeSingle();
      if (error) return { state: "error", error };
      if (!isComplete(row)) return { state: "onboarding" };
      if (!needsPhone(row)) return { state: "ok" };
      // 번호 확인이 켜져 있으면 예전 번호 칸은 기존 회원만 쓴다. 새 회원이 확인 전이면 마이페이지로 보내 확인하게 한다.
      const who = PV_MODE === "on" ? await pvStatus() : { state: "off" };
      if (!who) return { state: "error", error: { code: "unknown" } };
      return { state: { off: "phone", exempt: "phone", verified: "ok", needed: "onboarding" }[who.state] || "error" };
    },
    // 알림 신청 창에서 받은 휴대전화 번호 저장. 실패하면 { error: { code, message } }
    async savePhone(raw) {
      const bad = phoneProblem(raw);
      if (bad) return { error: { code: "phone_invalid", message: bad } };
      const { data } = await sb().auth.getSession();
      if (!data.session) return { error: { code: "signed_out", message: "다시 로그인해 주세요." } };
      if (PV_MODE === "on") {   // 새 회원이거나 확인하지 못했으면 예전 번호 칸에 저장하지 않는다
        const who = await pvStatus();
        if (!who) return { error: { code: "unknown", message: "회원 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요." } };
        if (!["off", "exempt"].includes(who.state)) return { error: { code: "not_here", message: "이 창에서는 번호를 저장할 수 없습니다. 마이페이지를 확인해 주세요." } };
      }
      const { data: row, error } = await sb().from("profiles").update({ phone: normalizePhone(raw) }).eq("id", data.session.user.id).select("id").maybeSingle();
      if (error) return { error: { code: error.code, message: isPhoneFormatErr(error) ? PHONE_INVALID : errText(error) } };
      return { error: row ? null : { code: "not_found", message: "저장하지 못했습니다. 다시 로그인해 주세요." } };
    },
    async save(list) { // [{univ, track}] → 이미 신청한 대학은 건너뜀
      const rows = list.filter((x) => x && ALERT_UNIVS.includes(x.univ))
        .map((x) => ({ univ: x.univ, track: x.track ? String(x.track).slice(0, 40) : null }));
      if (!rows.length) return { error: null, count: 0 };
      const { error } = await sb().from("target_alerts").upsert(rows, { onConflict: "user_id,univ", ignoreDuplicates: true });
      return { error, count: error ? 0 : rows.length };
    },
    async flushPending() { // 로그인돼 있으면 보류된 신청을 저장. 저장한 대학 이름 목록을 돌려줌
      const list = alerts.getPending();
      if (!list.length || !(await alerts.signedIn())) return [];
      if ((await alerts.gate()).state !== "ok") return []; // 가입 마무리·번호 입력 전이면 보류를 지우지 않고 둔다
      const { error } = await alerts.save(list);
      if (error) return [];
      alerts.clearPending();
      return list.map((x) => x.univ).filter((u) => ALERT_UNIVS.includes(u));
    },
    async list() { return sb().from("target_alerts").select("univ, track, created_at").order("created_at"); },
    async remove(univ) { return sb().from("target_alerts").delete().eq("univ", univ); },
  };

  // ── 회원 후기 (후기 페이지·관리자 화면 공용). DB: supabase/migrations/20261003000000_reviews.sql ──
  const REVIEW_PROGRAMS = ["학습코칭", "생기부 컨설팅", "무료 자료·이벤트", "기타"]; // DB 의 reviews_program_allowed 와 같아야 함
  const REVIEW_VERIFIABLE = ["학습코칭", "생기부 컨설팅"]; // 수강 확인을 붙일 수 있는 프로그램(DB 의 reviews_verified_program)
  // 숨김 사유. DB 의 reviews_hidden_consistent 와 같아야 한다. 이름은 약관 제10조 제5항 각 호(와 제8항의 임시 조치)에 맞췄다.
  const HIDE_REASONS = ["욕설·인신공격", "광고·스팸", "개인정보 노출", "허위 사실·권리 침해", "법령 위반", "임시 조치(권리 침해 신고)"];
  const HIDE_NOTE_REQUIRED = ["법령 위반", "임시 조치(권리 침해 신고)"]; // 메모(구체 사유)가 필수인 사유
  const HIDE_TEMP = "임시 조치(권리 침해 신고)";
  const TEMP_DAYS = 30; // 임시 조치 기간(약관 제10조 제8항)
  const TEMP_AUTO_DAYS = 29; // DB 의 정리 작업은 숨긴 지 29일이 지나면 자동으로 다시 게시한다(reviews.sql 의 purge_review_records)
  const RETURN_KEY = "snucoach-return"; // 후기 화면에서 로그인하러 온 표시(같은 탭에서만, 30분). reviews.js 가 적는다
  // 서버가 직접 정한 코드(RV…)는 메시지로도 판정한다(실제 API 가 코드를 그대로 돌려주는지 미리 확인하지 못했다)
  const reviewErrText = (e) => {
    if (!e) return "";
    const m = e.message || "";
    if (e.code === "RV001" || /하루에 3건/.test(m)) return "후기는 하루에 3건까지 올릴 수 있습니다. 내일 다시 시도해 주세요.";
    if (e.code === "RV002" || /가입 마무리/.test(m)) return "가입 마무리를 끝낸 뒤 후기를 남길 수 있습니다.";
    if (e.code === "RV003" || /관리자 계정으로는/.test(m)) return "관리자 계정으로는 후기를 쓰거나 고칠 수 없습니다.";
    if (e.code === "RV005" || /제한된 계정/.test(m)) return "후기 작성이 제한된 계정입니다. 이의가 있으면 카카오톡 채널로 알려 주세요.";
    if (e.code === "RV006" || /하루에 20번/.test(m)) return "후기는 하루에 20번까지 고칠 수 있습니다. 내일 다시 시도해 주세요.";
    if (e.code === "RV007" || /14일 동안/.test(m)) return "숨김 처리된 후기를 지운 뒤 14일 동안은 새 후기를 올릴 수 없습니다. 이미 올린 후기는 고칠 수 있습니다.";
    if (e.code === "23505") return "이 프로그램에는 이미 후기를 남기셨습니다. 「내가 쓴 후기」에서 고칠 수 있습니다.";
    if (e.code === "23514" && /reviews_body_length/.test(m)) return "후기 내용은 10자 이상 1,000자 이하로 적어 주세요.";
    if (["PGRST205", "PGRST202", "42P01", "PGRST204", "42703"].includes(e.code)) return "지금은 후기를 올릴 수 없습니다. 잠시 뒤 다시 시도해 주세요.";
    if (e.code === "not_found") return "후기를 찾을 수 없습니다. 새로고침해 주세요.";
    return errText(e);
  };
  const reviews = {
    PROGRAMS: REVIEW_PROGRAMS,
    errText: reviewErrText,
    // 후기를 쓸 수 있는 상태인지: "ok" | "signed-out" | "onboarding"(가입 마무리 전) | "admin" | "banned"(작성 제한)
    //                             | "hold"(숨김 처리된 글을 지운 뒤의 새 글 보류. holdUntil 까지) | "error"
    // author 는 지금 쓰면 붙는 표시 이름(예: 김**). 프로필(실명 등)은 이 화면으로 읽어 오지 않는다.
    async status() {
      const { data } = await sb().auth.getSession();
      if (!data.session) return { state: "signed-out" };
      const { data: rows, error } = await sb().rpc("my_review_status");
      if (error) return { state: /^PGRST30[1-3]$/.test(error.code || "") ? "signed-out" : "error", error };
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (!row || !["ok", "onboarding", "admin", "banned", "hold"].includes(row.state)) return { state: "error", error: { code: "empty" } };
      return { state: row.state, author: row.author || "", holdUntil: row.hold_until || "" };
    },
    async mine() { return sb().rpc("my_reviews"); },
    // 넣는 칸은 세 개뿐이다. select("id") 를 빼면 안 된다(전체 칸을 돌려 달라고 하면 열 권한 때문에 42501 이 된다).
    async create(v) { return sb().from("reviews").insert({ rating: v.rating, program: v.program, body: v.body }).select("id").single(); },
    async update(id, v) {
      const { data, error } = await sb().from("reviews").update({ rating: v.rating, program: v.program, body: v.body }).eq("id", id).select("id").maybeSingle();
      return { data, error: error || (data ? null : { code: "not_found" }) };
    },
    async remove(id) {
      const { data, error } = await sb().from("reviews").delete().eq("id", id).select("id").maybeSingle();
      return { data, error: error || (data ? null : { code: "not_found" }) };
    },
  };

  // ── 회원용 지도 글 ──
  // 글을 줄지는 서버(map_page_read)만 정한다. 글을 브라우저 저장소에 두지 않고, 요청마다 다시 확인한다.
  // 로그아웃했거나 회원이 바뀌었으면 error 가 아니라 signed-out 을 준다(error 면 지도가 열린 글을 그대로 둔다).
  let textMember = "";   // 지금 화면에 열린 글을 받은 회원
  const savedMember = () => tryDo(() => JSON.parse(storage.getItem(STORAGE_KEY)).user.id, "") || "";
  // 로그인한 회원의 토큰을 한 번만 읽어, 보기만 하는 서버 함수 하나를 부른다.
  // 답을 받았으면 { got, status, member }, 로그인이 없거나 바뀌었으면 { state } 를 준다.
  async function memberRead(name, body) {
    const had = !!savedMember();
    let r = null;
    try { r = await sb().auth.getSession(); } catch (e) { r = { data: {}, error: e }; }
    const session = r.data && r.data.session;
    if (!session) {
      // 저장된 로그인이 남아 있고 연결만 실패했으면 아직 모르는 것이다
      return savedMember() && isNetworkError(r.error) ? { state: "error" } : { state: "signed-out", ...(had ? { expired: true } : {}) };
    }
    const stopper = new AbortController();
    const timer = setTimeout(() => stopper.abort(), PV_LIMIT);
    let got = null;
    let status = 0;
    try {
      const answer = await fetch(CFG.url.replace(/\/+$/, "") + "/rest/v1/rpc/" + name, {
        method: "POST", signal: stopper.signal, cache: "no-store", credentials: "omit", redirect: "error",
        headers: { apikey: CFG.key, Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      status = answer.status;
      if (answer.ok) got = await answer.json();
    } catch (e) { /* 아래에서 모른다고 답한다 */ } finally { clearTimeout(timer); }
    if (savedMember() !== session.user.id) return { state: "signed-out" };   // 기다리는 동안 로그아웃하거나 회원이 바뀜
    if (status === 401) return { state: "signed-out", expired: true };
    return { got, status, member: session.user.id };
  }
  async function readText(file) {
    const r = await memberRead("map_page_read", { p_file: String(file) });
    if (r.state) return r;
    const got = r.got;
    if (got && got.state === "ok") {
      return got.parts && typeof got.parts === "object" ? { state: "ok", parts: got.parts, member: r.member } : { state: "error" };
    }
    return { state: got && typeof got.state === "string" ? got.state : "error" };
  }
  const texts = {
    async get(file) {
      let r = await readText(file);
      if (r.state === "error" && textMember && savedMember() !== textMember) r = { state: "signed-out" };
      if (r.state === "ok") {
        textMember = r.member;
        mapReturn.clear();
        return { state: "ok", parts: r.parts };
      }
      if (r.state !== "error") textMember = "";
      mapReturn.save(mapReturn.here());   // 로그인이나 인증을 마치면 이 지도로 돌아온다
      return r;
    },
  };
  // 글이 열린 동안 다른 탭에서 로그아웃하거나 회원이 바뀌면, 페이지를 다시 열어 글을 닫는다.
  window.addEventListener("storage", (e) => {
    if (textMember && (e.key === STORAGE_KEY || e.key === null) && savedMember() !== textMember) {
      textMember = "";
      location.reload();
    }
  });

  // ── 코칭 멤버(member.html) ──
  // 볼 수 있는지와 무엇을 볼지는 서버(coach_member · coach_open)만 정한다. 받은 답을 브라우저에 저장하지 않는다.
  async function coachAsk(name, body) {
    const r = await memberRead(name, body);
    const out = r.state ? r : r.got && typeof r.got.state === "string" ? r.got
      : { state: r.status === 403 || r.status === 404 ? "closed" : "error" };   // 서버가 막았거나(90번) 함수가 없다
    if (["signed-out", "onboarding", "phone"].includes(out.state)) mapReturn.save(MEMBER_PAGE);   // 할 일을 마치면 이 페이지로 돌아온다
    else if (out.state !== "error" && mapReturn.read() === MEMBER_PAGE) mapReturn.clear();
    return out;
  }
  // 관리자 미리 보기(DB: 30_관리자보기.sql). 관리자인지는 서버가 부를 때마다 확인하고, 아니면 not-admin 만 준다.
  // 함수가 없으면(설치 전) not-admin 으로 보고 화면은 지금처럼 회원 안내를 보여 준다.
  async function coachAdmin(name, body) {
    const r = await memberRead(name, body);
    const out = r.state ? r : r.got && typeof r.got.state === "string" ? r.got
      : { state: r.status === 403 || r.status === 404 ? "not-admin" : "error" };
    if (out.state === "ok" && mapReturn.read() === MEMBER_PAGE) mapReturn.clear();
    return out;
  }
  const coach = {
    member: savedMember,
    account() { // 계정을 잘못 고르지 않게 로그인한 본인에게만 보여 줄 이름
      const u = tryDo(() => JSON.parse(storage.getItem(STORAGE_KEY)).user, null) || {};
      return u.email || `${PROVIDER_NAMES[u.app_metadata && u.app_metadata.provider] || "이메일 없는"} 계정`;
    },
    read: () => coachAsk("coach_member", {}),
    open: (id) => coachAsk("coach_open", { p_item: String(id) }),
    admin: (program) => coachAdmin("coach_admin_member", { p_program: String(program) }),
    adminOpen: (program, id) => coachAdmin("coach_admin_open", { p_program: String(program), p_item: String(id) }),
    // 이 탭에서 로그인 상태가 바뀌었을 때(자동 갱신에 실패해 로그인이 풀린 경우 등). 라이브러리가 잠근 동안 부르지 않게 늦춘다
    watch(fn) { if (!problem && libOk) sb().auth.onAuthStateChange(() => setTimeout(fn, 0)); },
    // 이 브라우저에서만 로그아웃하고 다시 로그인한다. 로그인이 남았으면 옮기지 않는다.
    // 라이브러리는 로그인을 갱신하지 못하면 저장된 로그인을 다시 읽어, 그 사이 다른 탭에서 로그인한 회원을 로그아웃할 수 있다.
    // 그래서 오래 걸릴 수 있는 갱신을 먼저 끝내고, 단추를 누른 회원(member)이 그대로인지 본 다음 바로 로그아웃한다.
    // 로그아웃 요청을 보낸 뒤 다른 탭에서 로그인하는 짧은 틈까지 막지는 못한다(그 회원은 다시 로그인해야 할 수 있다).
    async leave(member, page = "login.html") {
      const { error: waitError } = await sb().auth.getSession();
      if (savedMember() && (savedMember() !== member || waitError)) throw waitError || new Error("changed");
      const { error } = savedMember() ? await sb().auth.signOut({ scope: "local" }) : {};
      if (savedMember()) throw error || new Error("signed-in");
      location.replace((page === "signup.html" ? page : "login.html") + "?next=" + MEMBER_PAGE);
    },
  };

  window.SnucoachAuth = { ok: !problem && libOk, alerts, reviews, texts, coach };
  if (!PAGE) return; // 회원 페이지가 아니면(대학 라인 잡기 등) 도구만 내놓고 끝

  if (problem === "missing") { stop("회원 기능을 준비하고 있습니다. 문의는 카카오톡 채널로 부탁드립니다.", "info"); return; }
  if (problem === "secret") {
    console.error("[스누코치] auth-config.js 에 비밀 키가 들어 있습니다. Supabase 에서 즉시 키를 폐기·재발급하고 Publishable key 로 바꾸세요.");
    stop("보안 설정 오류로 회원 기능을 멈췄습니다. 관리자에게 알려 주세요.");
    return;
  }
  if (!libOk) {
    stop("회원 기능을 불러오지 못했습니다. 새로고침해 주세요.");
    return;
  }
  const pages = { login: pageLogin, signup: pageSignup, reset: pageReset, account: pageAccount, admin: pageAdmin };
  if (pages[PAGE]) {
    pages[PAGE]().catch((e) => {
      console.error(e);
      stop(errText(e));
    });
  }
})();
