// 번호 확인 화면(6판). 서버가 "번호 확인이 필요하다"(needed)고 답한 회원에게만 auth.js 가 이 파일을 불러온다.
// 통과 여부는 서버가 정한다. 이 파일은 입력을 받고 서버의 답을 보여 주기만 한다.
// 번호와 인증번호를 브라우저 저장소, 주소, 콘솔에 남기지 않는다.
(function () {
  "use strict";
  const CALL_LIMIT = 15000;     // 서버의 답을 기다리는 시간
  const SESSION_LIMIT = 8000;
  const POLL_SENDING = 5000;    // 문자를 보내는 동안 상태를 다시 읽는 간격
  const POLL_OPEN = 15000;      // 그 밖에 요청이 열려 있는 동안의 간격. 서버가 요청이 끝났다고 할 때까지 읽는다
  const FRESH = 45000;          // 상태를 읽은 지 이보다 오래됐으면, 새 동작을 하기 전에 다시 읽는다
  const ASK = "문의가 필요하면 카카오톡 채널로 알려 주세요.";
  const PAUSED = "지금은 인증번호를 보낼 수 없습니다.";
  const LATER = "나중에 다시 시도해 주세요. " + ASK;
  // 다시 받으라고 안내하는 이유. 문자가 멈춰 있으면 멈춤을 먼저 알리고 이 이유를 덧붙인다.
  const WHY = {
    expired: "앞서 요청한 인증번호는 입력할 수 있는 시간이 지났습니다.",
    too_many: "앞서 요청한 인증번호는 여러 번 잘못 입력해 더 쓸 수 없습니다.",
    not_sent: "앞서 요청한 인증번호 문자는 보내지 못했습니다.",
    stopped: "앞서 요청한 인증번호는 문자 발송을 멈춰서 쓸 수 없습니다.",
  };
  const KEPT = " 적은 번호는 그대로 두었습니다. 적은 번호로 받으려면 잠시 기다린 뒤 ‘인증번호 받기’를 눌러 주세요. 앞서 받은 인증번호는 ‘코드 입력으로 돌아가기’에서 입력할 수 있습니다.";
  const INFO = ["other_request", "earlier_request", "other_kept", "earlier_kept", "draft_kept", "back_done", "paused_open"];   // 오류가 아닌 안내
  const TEXT = {
    bad_phone: "010으로 시작하는 휴대전화 번호 11자리를 입력해 주세요.",
    bad_code: "문자로 받은 숫자 6자리를 입력해 주세요.",
    expired: "인증번호를 입력할 수 있는 시간이 지났습니다. 인증번호를 다시 받아 주세요.",
    too_many: "인증번호를 여러 번 잘못 입력했습니다. 인증번호를 다시 받아 주세요.",
    taken: "이미 다른 계정에서 확인한 번호입니다. 예전에 가입했다면 그 계정으로 로그인해 주세요. " + ASK,
    member_limit: "하루에 요청할 수 있는 인증번호 문자를 모두 요청했습니다. 다시 요청할 수 있을 때까지 최대 24시간이 걸릴 수 있습니다. " + ASK,
    action_limit: "번호 확인을 너무 여러 번 시도했습니다. 다시 할 수 있을 때까지 최대 24시간이 걸릴 수 있습니다. " + ASK,   // 문자를 모두 받은 것이 아니다
    send_limit: "지금은 인증번호 문자를 보낼 수 없습니다. " + LATER,   // 번호별 한도인지 전체 한도인지 서버가 구분해 주지 않는다
    paused: PAUSED + " " + LATER,
    email: "이메일 인증을 먼저 마쳐 주세요. 가입할 때 받은 메일을 확인해 주세요.",
    blocked: "이 계정으로는 번호를 확인할 수 없습니다. " + ASK,
    not_available: "번호 확인 상태가 바뀌었습니다. 이 페이지를 새로고침해 주세요.",
    request_changed: "다른 화면에서 새 인증번호를 요청했습니다. 가장 최근에 받은 인증번호를 입력해 주세요.",
    other_request: "다른 화면에서 새 인증번호를 요청했습니다. 위 번호가 맞는지 확인하고, 가장 최근에 받은 인증번호를 입력해 주세요.",
    earlier_request: "앞서 요청한 인증번호가 있습니다. 가장 최근에 받은 인증번호를 입력해 주세요. 새로 받으려면 ‘인증번호 다시 받기’를 눌러 주세요.",
    earlier_kept: "앞서 요청한 인증번호가 있습니다." + KEPT,
    other_kept: "먼저 요청한 인증번호가 있습니다. 같은 번호인지는 이 화면에서 확인할 수 없습니다." + KEPT,
    draft_kept: "적은 번호를 그대로 두었습니다. 적은 번호로 받으려면 ‘인증번호 받기’를 눌러 주세요.",
    back_done: "앞서 요청한 번호의 코드 입력으로 돌아왔습니다. 적던 번호는 지웠습니다.",
    stopped: "문자 발송을 멈춰서 앞서 요청한 인증번호를 쓸 수 없습니다. ‘인증번호 받기’를 다시 눌러 주세요. " + ASK,
    paused_open: "지금은 새 인증번호를 보낼 수 없습니다. 이미 받은 인증번호는 남은 시간 안에 입력할 수 있습니다.",
    stale_action: "요청이 늦어져 처리하지 않았습니다. 다시 눌러 주세요.",
    not_sent: "인증번호 문자를 보내지 못했습니다. 번호를 확인한 뒤 다시 받아 주세요. " + ASK,
    unsure: "결과를 아직 확인하지 못했습니다. ‘결과 다시 확인’을 눌러 주세요. 입력한 횟수는 더 늘지 않습니다.",
    network: "서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.",
    server: "확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요. " + ASK,
  };
  const SENDING = {
    queued: "문자를 보내고 있습니다.",
    claimed: "문자를 보내고 있습니다.",
    accepted: "문자 발송을 요청했습니다. 도착까지 시간이 걸리거나, 통신 상태에 따라 오지 않을 수 있습니다.",
    unknown: "문자가 보내졌는지 확인하지 못했습니다. 문자가 오면 입력하고, 오지 않으면 다시 받아 주세요.",
  };
  const MARKUP = `
      <p class="auth-eyebrow">가입 마무리</p>
      <h1 class="auth-title" id="pvTitle" tabindex="-1">휴대전화 번호 확인</h1>
      <p class="auth-sub">문자로 받은 인증번호를 입력하면 휴대전화 번호 확인이 끝납니다.</p>
      <div class="pv-why">
        <b>번호를 받는 이유</b>
        <ul>
          <li>중복 가입 방지</li>
          <li>모집 문자(동의한 회원에게만)</li>
        </ul>
        <details class="pv-more" id="pvMore">
          <summary>문자 · 보관 · 탈퇴 안내</summary>
          <div id="pvMoreText"></div>
        </details>
      </div>
      <div class="auth-msg" id="pvMsg" role="alert" hidden></div>
      <p class="pv-live" id="pvLive" role="status"></p>
      <form class="auth-form" id="pvPhoneForm" method="post" action="#" novalidate>
        <div class="field">
          <label for="pvPhone">휴대전화 번호</label>
          <input type="tel" id="pvPhone" inputmode="tel" autocomplete="tel" maxlength="20" required aria-describedby="pvPhoneHint pvPhoneErr">
          <p class="field-hint" id="pvPhoneHint">본인이 쓰는 번호를 입력해 주세요. 숫자만 입력해도 됩니다.</p>
          <p class="field-err" id="pvPhoneErr"></p>
        </div>
        <button class="btn btn-primary auth-btn" id="pvPhoneBtn" type="submit">인증번호 받기</button>
        <p class="pv-time" id="pvPhoneWait" hidden></p>
        <p class="pv-time" id="pvKeptWrong" hidden></p>
      </form>
      <form class="auth-form" id="pvCodeForm" method="post" action="#" novalidate hidden>
        <p class="pv-sent" id="pvSent"></p>
        <div class="field">
          <label for="pvCode">인증번호 6자리</label>
          <input class="pv-code" type="text" id="pvCode" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" required aria-describedby="pvTime pvCodeErr">
          <p class="pv-time" id="pvTime"></p>
          <p class="field-err" id="pvCodeErr"></p>
        </div>
        <button class="btn btn-primary auth-btn" id="pvCodeBtn" type="submit">확인</button>
      </form>
      <div class="pv-actions">
        <button class="text-btn" id="pvResend" type="button" hidden>인증번호 다시 받기</button>
        <button class="text-btn" id="pvEdit" type="button" hidden>번호 수정</button>
        <button class="text-btn" id="pvBack" type="button" hidden>코드 입력으로 돌아가기</button>
        <button class="text-btn" id="pvSignOut" type="button">로그아웃</button>
      </div>
      <details class="pv-help" id="pvHelp" hidden>
        <summary>문자가 오지 않나요?</summary>
        <ul>
          <li>번호를 맞게 입력했는지 확인해 주세요. 틀렸다면 ‘번호 수정’을 눌러 주세요.</li>
          <li>스팸 문자함과 차단한 번호를 확인해 주세요.</li>
          <li>잠시 뒤에 인증번호를 다시 받을 수 있습니다. 여러 번 받았다면 가장 최근 번호만 쓸 수 있습니다.</li>
          <li>계속 오지 않으면 카카오톡 채널로 문의해 주세요.</li>
        </ul>
      </details>
      <p class="pv-note">도움이 필요하면 <a href="https://pf.kakao.com/_wiwxmG/chat" target="_blank" rel="noopener">카카오톡 채널로 문의</a>해 주세요. 개인정보를 어떻게 쓰는지는 <a href="privacy.html" target="_blank" rel="noopener">개인정보처리방침</a>에서 볼 수 있습니다.</p>`;

  // 입력한 번호를 서버 형식(8210 + 숫자 8자리)으로 바꾼다. 맞지 않으면 빈 값.
  function toServerPhone(value) {
    const raw = String(value || "").trim();
    if (!/^[+0-9\s().-]+$/.test(raw)) return "";
    const digits = raw.replace(/\D/g, "").replace(/^820?(?=10\d{8}$)/, "0");
    return /^010\d{8}$/.test(digits) ? "82" + digits.slice(1) : "";
  }
  const pretty = (phone) => phone.replace(/^82(10)(\d{4})(\d{4})$/, "0$1-$2-$3"); // 이 탭에서 입력한 번호를 다시 보여 줄 때만
  const clock = (s) => (s >= 60 ? Math.floor(s / 60) + "분 " + String(s % 60).padStart(2, "0") + "초" : s + "초");
  function randomId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
  }
  // 정한 시간 안에 끝나지 않으면 late 를 돌려준다. 늦게 온 답은 쓰지 않는다.
  function limit(promise, ms, late) {
    let timer;
    return Promise.race([promise, new Promise((r) => { timer = setTimeout(() => r(late()), ms); })])
      .finally(() => clearTimeout(timer));
  }

  // options: { client, userId, status, intro, notice, before, onVerified(다른 화면에서 마쳤는지), onSignOut }
  // 돌려주는 stop() 은 탈퇴처럼 다른 곳에서 화면을 끝낼 때 쓴다.
  function start(options) {
    const { client, userId } = options;
    const card = document.createElement("section");
    card.className = "auth-card pv-card";
    card.id = "phoneVerify";
    card.setAttribute("aria-labelledby", "pvTitle");
    card.innerHTML = MARKUP;
    options.before.parentNode.insertBefore(card, options.before);
    const $ = (id) => document.getElementById(id);
    const el = {
      title: $("pvTitle"), msg: $("pvMsg"), live: $("pvLive"),
      phoneForm: $("pvPhoneForm"), phone: $("pvPhone"), phoneErr: $("pvPhoneErr"), phoneBtn: $("pvPhoneBtn"), phoneWait: $("pvPhoneWait"), kept: $("pvKeptWrong"),
      codeForm: $("pvCodeForm"), code: $("pvCode"), codeErr: $("pvCodeErr"), codeBtn: $("pvCodeBtn"),
      sent: $("pvSent"), time: $("pvTime"), resend: $("pvResend"), edit: $("pvEdit"), back: $("pvBack"), help: $("pvHelp"), out: $("pvSignOut"),
    };
    // 보관 문구는 auth.js 의 PV_NOTICE 한곳에서만 정한다.
    const n = options.notice;
    $("pvMoreText").append(...[n.sender, n.keepUnverified, n.keepVerified, n.keepRecord, n.oldTab, "자세한 내용은 개인정보처리방침에서 확인해 주세요."]
      .map((t) => Object.assign(document.createElement("p"), { textContent: t })));
    let status = options.status;
    let statusAt = 0;        // 상태를 읽은 때. 절전 시간을 빼는 시계도 있어서 두 시계로 나이를 잰다
    let wallAt = 0;
    let working = false;     // 두 번 눌러도 한 번만 요청한다
    let finished = false;
    let version = 0;         // 사용자가 새 동작을 시작하면 늘린다. 그 전에 보낸 자동 확인의 답은 쓰지 않는다
    const sent = new Map();  // 이 탭이 보낸 요청의 동작 ID → 번호. 답을 못 받은 것도 넣는다. 다른 탭의 요청을 이어받으면 번호만 비운다
    let typed = false;       // 번호 칸에 직접 쓴 값이 있다. 자동 확인은 이 값과 번호 화면을 바꾸지 않는다
    let unsettled = false;   // 이 탭이 보낸 제출이나 결과 확인의 답을 아직 모른다
    let shown = "";          // 지금 보이는 안내의 이름(TEXT 의 이름). 이름이 없는 안내면 빈 글자
    let saidPaused = false;  // 그 안내를 쓸 때 문자가 멈춰 있었는지
    let shownKind = "";
    let keptAction = "";     // 먼저 한 요청이 있다고 이미 알렸거나, 회원이 「다시 받기」를 누른 요청
    let rest = null;         // 멈춤 안내 때문에 가린 안내 [문구, 종류, 이름]. 멈춤이 풀리면 되돌린다
    let waiting = "";        // 제출했지만 아직 결과를 모르는 동작 ID
    let seenResult = (options.status.last_result || {}).action || "";   // 이미 알렸거나, 화면을 열 때부터 있던 결과의 동작 ID
    let keptWrong = "";      // 번호를 고치는 동안 알게 된 틀린 결과. 다른 안내를 덮지 않게 번호 화면에 따로 보여 준다
    let expiresAt = 0;       // 화면 표시용. 실제 만료는 서버가 판단한다.
    let resendAt = 0;
    let expiredTold = false;
    let editing = false;
    let polling = false;
    let nextPoll = 0;
    let failedTold = "";     // 보내지 못했다고 이미 알린 요청

    function notice(text, kind, key, keep) {
      el.msg.className = "auth-msg is-" + (kind || "error");
      el.msg.textContent = text || "";
      el.msg.hidden = !text;
      shown = text && key ? key : "";
      saidPaused = !!status.paused;
      shownKind = kind || "error";
      rest = keep || null;
    }
    // 다시 받으라는 안내도 문자가 멈춰 있으면 멈춤부터 알린다
    const say = (key) => (status.paused && WHY[key] ? PAUSED + " " + WHY[key] + " " + LATER : TEXT[key] || TEXT.server);
    const tell = (key, kind, keep) => notice(say(key), kind || (INFO.includes(key) ? "info" : "error"), key, keep);
    function fieldError(input, out, text) {
      out.textContent = text || "";
      input.setAttribute("aria-invalid", text ? "true" : "false");
    }
    const secondsLeft = (at) => Math.max(0, Math.ceil((at - performance.now()) / 1000));
    const request = () => status.request || null;
    const unsent = (sending) => sending === "rejected" || sending === "not_sent";
    const notSent = () => !!request() && unsent(request().sending);
    // 가려진 번호나 끝 네 자리가 아니라, 요청을 만든 동작 ID가 이 탭의 것인지로 본다
    const isMine = () => !!request() && sent.has(request().action);
    // 지금 요청이나 마지막에 끝난 요청이 이 탭의 것이면 그 번호. 번호를 다시 적지 않고 받을 수 있다
    const myPhone = () => sent.get((request() || status.ended || {}).action) || "";
    // 열린 요청이 이 탭의 것이고 전체 번호까지 같은지. 번호나 주인을 모르면 같다고 하지 않는다
    const sameNumber = (value) => !!value && isMine() && myPhone() === value;
    const openNow = () => !!request() && !notSent() && secondsLeft(expiresAt) > 0;
    // 서버가 이용 불가나 이메일 확인이라고 분명히 답해 이미 안내했는지. 다른 안내로 덮지 않는다
    const stateShown = () => shown === "blocked" || shown === "email";
    const forgetPhones = () => sent.forEach((phone, id) => sent.set(id, ""));
    const age = () => Math.max(performance.now() - statusAt, Date.now() - wallAt);
    // 서버가 알려 준 끝난 이유를 안내 이름으로 바꾼다. 문자를 보내지 못한 요청을 만료라고 하지 않는다.
    function endedKey() {
      const { reason, sending } = status.ended || {};
      if (reason === "attempts") return "too_many";
      if (unsent(sending) && reason !== "stopped" && reason !== "taken") return "not_sent";
      return TEXT[reason] ? reason : "expired";
    }
    // 문자가 멈췄을 때의 안내 이름. 보내지 못한 문자가 있으면 그것도 함께 알린다.
    const pausedKey = () => (request() ? (notSent() ? "not_sent" : "paused_open") : endedKey() === "not_sent" ? "not_sent" : "paused");
    // 서버가 거절한 이유를 다시 읽은 상태에 맞춘다. 이 탭의 요청을 「다른 화면」의 요청이라고 하지 않는다.
    function refusedKey(error) {
      if (error === "request_changed" && request()) return notSent() ? "not_sent" : isMine() ? "earlier_request" : error;
      // 답을 못 받았어도, 다시 읽은 상태에서 요청이 끝난 것을 알았으면 연결 오류보다 끝난 이유를 알린다
      const ended = ["request_changed", "expired"].includes(error) || (!!status.ended && ["network", "server"].includes(error));
      return ended && !request() ? endedKey() : error;
    }
    // 버튼을 누를 때마다 새 동작 ID를 만든다. 브라우저가 같은 요청을 다시 보내면 ID와 시각도 같아서,
    // 서버가 첫 결과를 돌려준다. 시각은 서버 시각을 기준으로 계산한다.
    const newAction = () => ({ id: randomId(), issued: String(Math.floor(status.now_ms + performance.now() - statusAt)) });

    function keepWrong(text) {
      if (text === keptWrong) return;
      keptWrong = el.kept.textContent = el.live.textContent = text;
    }
    function apply(next, readAt) {
      const before = request();
      status = next;
      statusAt = readAt ? readAt.perf : performance.now();
      wallAt = readAt ? readAt.wall : Date.now();
      resendAt = statusAt + (next.resend_in || 0) * 1000;
      expiresAt = next.request ? statusAt + next.request.expires_in * 1000 : 0;
      waiting = next.pending_action || "";
      expiredTold = false;
      if (next.request && !isMine()) forgetPhones();
      if (before && (!next.request || next.request.action !== before.action)) {
        // 예전 요청의 코드와 남은 횟수를 새 요청에 쓰지 않게 한다
        el.code.value = "";
        fieldError(el.code, el.codeErr, "");
        keepWrong("");
      }
      // 서버의 새 답과 맞지 않게 된 안내만 고친다. 보내지 못함 · 만료 · 한도 · 연결 오류는 지우지 않는다.
      if (!next.paused && (shown === "paused" || shown === "paused_open")) notice(...(rest || [""]));   // 다시 보낼 수 있다
      else if (stateShown()) notice("");                                                           // 다시 확인할 수 있다
      else if (WHY[shown] && saidPaused !== !!next.paused) tell(shown);                            // 같은 이유를 지금 상태에 맞게
      else if (shown === "unsure" && !waiting) notice("");                                         // 기다리던 결과가 정해졌다
      nextPoll = performance.now() + (next.request && ["queued", "claimed"].includes(next.request.sending) ? POLL_SENDING : POLL_OPEN);
    }

    function draw(focus) {
      const code = !!waiting || (!!request() && !editing && !notSent());
      el.phoneForm.hidden = code;
      if (code) keepWrong("");   // 코드 화면에서는 코드 칸 아래의 안내를 본다
      el.codeForm.hidden = el.help.hidden = el.resend.hidden = el.edit.hidden = !code;
      if (code && !myPhone() && !typed) el.phone.value = "";   // 다른 탭의 요청이면 이 탭에 있던 번호를 지운다(쓰던 번호는 남긴다)
      if (code && request()) {
        el.sent.textContent = request().phone + " 번호의 인증번호를 입력해 주세요. "
          + (SENDING[request().sending] || "") + " 가장 최근에 받은 번호만 쓸 수 있습니다.";
      }
      if (notSent() && !waiting && failedTold !== request().id) {
        failedTold = request().id;
        tell("not_sent");
      }
      tick();
      if (focus) (code ? el.code : el.phone).focus();
    }

    function tick() {
      const wait = secondsLeft(resendAt);
      const left = secondsLeft(expiresAt);
      el.phoneBtn.disabled = working || wait > 0;
      el.phone.readOnly = working;   // 요청하는 동안 칸의 번호가 요청한 번호와 달라지지 않게 한다
      el.phoneWait.hidden = wait === 0;
      el.phoneWait.textContent = wait ? clock(wait) + " 뒤에 인증번호를 받을 수 있습니다." : "";
      el.resend.disabled = working || wait > 0 || !!waiting;
      el.edit.disabled = working || !!waiting;
      el.back.hidden = !(editing && request() && !notSent() && left > 0);
      el.back.disabled = working;
      el.kept.hidden = !keptWrong || el.phoneForm.hidden || !openNow();
      el.code.disabled = !!waiting;
      el.codeBtn.disabled = working || (!waiting && left === 0);
      if (!working) {
        el.resend.textContent = wait ? "인증번호 다시 받기 (" + clock(wait) + " 뒤)" : "인증번호 다시 받기";
        el.codeBtn.textContent = waiting ? "결과 다시 확인" : "확인";
      }
      if (request()) {
        el.time.textContent = left ? "남은 시간 " + clock(left) : waiting ? "입력한 번호의 결과를 확인하고 있습니다." : "입력할 수 있는 시간이 지났습니다.";
        if (!left && !expiredTold && !editing && !working && !waiting && !notSent()) {
          expiredTold = true;
          tell("expired");
        }
      }
    }

    // 요청이 열려 있거나 문자가 멈춰 있는 동안 상태를 다시 읽어(보기만 한다) 바뀐 것과 그 이유를 보여 준다.
    async function poll() {
      const v = version;
      polling = true;
      nextPoll = performance.now() + POLL_SENDING;
      const next = await call("phone_verify_status");
      polling = false;
      if (!next || finished || working || v !== version) return;
      if (next.state === "needed") change(next);
      else if (next.state === "verified") await complete(!unsettled);   // 이 탭의 답을 기다린 것이 아니면 다른 탭에서 마친 것이다
      else if (next.state === "off" || next.state === "exempt") restart();
      else if (TEXT[next.state]) tell(next.state);
      // 연결 오류면 지금 화면을 그대로 두고 다음에 다시 읽는다
    }
    function change(next) {
      const before = request();
      const paused = status.paused;
      const inCode = el.codeForm.contains(document.activeElement);
      const typing = typed && !el.phoneForm.hidden;
      apply(next);
      const now = request();
      // 번호를 쓰는 중인지. 답을 못 받은 이 탭의 요청을 찾았고 번호도 같으면, 쓰는 중이 아니라 그 요청으로 이어 간다
      const same = !el.phoneForm.hidden && sameNumber(toServerPhone(el.phone.value));
      const writing = typing && !same;
      const changed = !!now && (!before || now.action !== before.action);
      let key = "";
      if (before && !now && !waiting) {
        editing = false;              // 요청이 끝났다. 번호 칸의 값은 건드리지 않는다
        key = endedKey();
      } else if (changed) {
        if (same) editing = typed = false;
        if (writing) editing = !waiting;  // 쓰고 있는 번호와 화면을 그대로 둔다(결과를 기다리면 코드 화면만 보이고 번호는 남긴다)
        if (!notSent() && !(writing && waiting)) {
          if (editing) keptAction = now.action;
          key = editing ? (isMine() ? "earlier_kept" : "other_kept") : isMine() ? "earlier_request" : "other_request";
        }
      }
      draw();
      // 다른 탭에서 새로 정해진 틀린 결과를 보여 준다. 기다리는 상태를 거치지 않고 알게 된 결과도 같다
      const last = next.last_result;
      if (now && !waiting && last && last.outcome === "wrong" && last.action !== seenResult) tellWrong(last, true);
      if (!key && next.paused && !paused && !WHY[shown]) {
        tell(pausedKey(), "", el.msg.hidden ? null : [el.msg.textContent, shownKind, shown]);
      }
      if (key) tell(key);
      if (inCode && el.codeForm.hidden) el.phone.focus();
    }
    const timer = setInterval(() => {
      if (finished) return;
      tick();
      if (!working && !polling && !document.hidden && (request() || status.paused) && nextPoll <= performance.now()) poll();
    }, 1000);
    // 다른 탭이나 절전에서 돌아오면 바로 다시 읽는다
    function seen() {
      if (!document.hidden && !finished && !working && !polling) poll();
    }
    document.addEventListener("visibilitychange", seen);
    function stopTimers() {
      finished = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", seen);
    }

    // "same" 같은 회원 · "changed" 다른 회원이거나 로그아웃함 · "unknown" 일시적인 오류로 모름
    async function member() {
      try {
        const r = await limit(client.auth.getSession(), SESSION_LIMIT, () => null);
        if (!r || r.error) return "unknown";
        return r.data.session && r.data.session.user.id === userId ? "same" : "changed";
      } catch (e) { return "unknown"; }
    }
    function stop() {
      stopTimers();
      el.phone.value = el.code.value = "";
      sent.clear();
      card.remove();
    }
    function restart() {
      // 로그인한 회원이나 서버 설정이 바뀌면 지금 화면을 쓰지 않고 처음부터 다시 확인한다.
      stopTimers();
      location.reload();
    }

    // 서버 함수를 부른다. 부르기 전과 답을 받은 뒤에 로그인한 회원이 같은지 본다.
    // 일시적인 오류로 회원을 확인하지 못했으면 로그아웃으로 보지 않고, 답도 쓰지 않는다.
    async function call(name, args) {
      const before = await member();
      if (finished) return null;
      if (before === "changed") { restart(); return null; }
      if (before === "unknown") return { ok: false, error: "network" };
      const abort = new AbortController();
      let r;
      try {
        r = await limit(Promise.resolve(client.rpc(name, args).abortSignal(abort.signal)), CALL_LIMIT,
          () => { abort.abort(); return { error: { message: "network timeout" }, status: 0 }; });
      } catch (e) {
        r = { error: e, status: 0 };
      }
      if (finished) return null;
      const after = await member();
      if (finished) return null;
      if (after === "changed") { restart(); return null; }
      if (after === "unknown") return { ok: false, error: "network" };
      if (r.error || !r.data || typeof r.data !== "object") {
        const offline = !!r.error && (r.status === 0 || /fetch|network|abort|load failed/i.test(r.error.message || ""));
        return { ok: false, error: offline ? "network" : "server" };
      }
      return r.data;
    }

    // 서버의 지금 상태를 다시 읽는다. 번호 확인이 계속 필요하면 true. 실패하면 화면의 상태를 그대로 둔다.
    async function refresh() {
      const next = await call("phone_verify_status");
      if (!next) return false;
      if (next.state === "needed") { apply(next); return true; }
      if (next.state === "verified") await complete();
      else if (next.state === "off" || next.state === "exempt") restart();
      else tell(TEXT[next.state] ? next.state : next.error);
      return false;
    }

    // 새 동작을 하기 전에, 상태가 오래됐으면(가입 마무리가 길었거나 절전했으면) 다시 읽는다.
    async function ensureFresh() {
      if (age() <= FRESH) return true;
      const ok = await refresh();
      if (!ok && !finished && el.msg.hidden) tell("network");
      return ok;
    }

    async function complete(elsewhere) {
      // Auth 서버와 번호 확인 함수에 모두 다시 물어본 뒤에만 완료로 처리한다.
      let r;
      try { r = await limit(client.auth.getUser(), CALL_LIMIT, () => null); } catch (e) { r = null; }
      if (finished) return;
      if (!r || r.error || !r.data || !r.data.user) { notice(TEXT.network); return; }
      if (r.data.user.id !== userId) { restart(); return; }
      const now = await call("phone_verify_status");
      if (!now) return;
      if (now.state === "off" || now.state === "exempt") { restart(); return; }
      if (now.state !== "verified") { tell(TEXT[now.state] ? now.state : now.error); return; }
      stop();
      options.onVerified(elsewhere === true);
    }

    async function run(button, label, work) {
      if (working || finished) return;
      working = true;
      version += 1;
      const old = button.textContent;
      button.textContent = label;
      button.setAttribute("aria-busy", "true");
      tick();
      try { await work(); } catch (e) { if (!finished) notice(TEXT.server); } finally {
        working = false;
        button.textContent = old;
        button.removeAttribute("aria-busy");
        if (!finished) {
          tick();
          // 요청하는 동안 단추가 꺼져 초점이 사라졌으면 지금 쓸 수 있는 곳으로 옮긴다.
          if (document.activeElement === document.body) {
            (el.codeForm.hidden ? el.phone : waiting ? el.codeBtn : el.code).focus();
          }
        }
      }
    }

    async function settleFirst() {
      editing = false;
      draw(true);
      await settle(waiting);
    }
    // 이 탭의 같은 번호 요청이 열려 있으면, 새로 보내지 않고 그 코드 화면으로 간다.
    function continueRequest() {
      editing = typed = false;
      draw(true);
      tell(status.paused ? "paused_open" : "earlier_request");
    }
    // 열린 요청의 번호가 다르거나 확인할 수 없으면, 쓴 번호와 번호 화면을 그대로 둔다.
    function keepNumber() {
      editing = typed = true;
      keptAction = request().action;
      draw(true);
      tell(isMine() ? "earlier_kept" : "other_kept");
    }
    // again: 「인증번호 다시 받기」를 눌렀을 때만 true. 같은 번호의 열린 요청이 있어도 새로 요청한다.
    async function requestCode(value, again) {
      notice("");
      const known = (request() || {}).action;   // 누를 때 회원이 알던 요청
      if (!(await ensureFresh())) return;
      if (waiting) { await settleFirst(); return; }
      if (!again && openNow()) {
        if (sameNumber(value)) { continueRequest(); return; }
        // 이제야 알게 된 요청이거나 같은 번호인지 확인할 수 없으면, 이번에는 알리기만 한다. 알린 뒤에 다시 누르면 적은 번호로 요청한다.
        if (request().action !== keptAction && (request().action !== known || !myPhone())) { keepNumber(); return; }
      }
      const action = newAction();
      sent.set(action.id, value);   // 답을 못 받아도 나중에 이 탭의 요청인지 알 수 있게 먼저 적는다
      const r = await call("phone_verify_request", { p_action: action.id, p_issued: action.issued, p_phone: value });
      if (!r) return;
      const unsure = ["network", "server", "wait", "pending_result", "stale_action"].includes(r.error);
      if (r.ok !== true && !unsure) sent.delete(action.id);   // 만들지 않은 것이 확실하다
      if (r.error === "already_verified") { await complete(); return; }
      if (r.error === "bad_phone") { fieldError(el.phone, el.phoneErr, TEXT.bad_phone); el.phone.focus(); return; }
      if (r.error === "paused") {
        status = { ...status, paused: true };   // 서버가 방금 답한 상태다. 풀렸는지는 자동 확인이 본다
        nextPoll = performance.now() + POLL_OPEN;
        tell(pausedKey());
        return;
      }
      if (r.ok !== true && !unsure) { tell(r.error); return; }
      const refused = () => (r.error === "wait" ? notice(clock(r.resend_in || 60) + " 뒤에 다시 시도해 주세요.", "info") : tell(r.error));

      // 성공했든 응답을 못 받았든, 서버에 이 동작으로 만든 요청이 있는지 상태로 확인한다(다시 요청하지 않음).
      const alive = await refresh();
      if (finished) return;
      if (!alive) { if (r.ok !== true && !stateShown()) refused(); return; }   // 성공했다면 refresh 가 보여 준 실제 이유를 남긴다
      if (request() && request().action === action.id) {
        editing = typed = false;
        el.code.value = "";
        fieldError(el.code, el.codeErr, "");
        draw(true);
        el.live.textContent = notSent() ? "" : "인증번호를 요청했습니다. 문자가 오면 숫자 6자리를 입력해 주세요.";
        return;
      }
      if (waiting) { await settleFirst(); return; }
      if (!request() && status.ended && (r.ok === true || status.ended.action === action.id)) {   // 만든 직후에 끝났다(멈춤 등)
        editing = false;
        draw(true);
        tell(endedKey());
        return;
      }
      // 이 동작으로 만든 요청은 없다. 다른 열린 요청이 있으면 번호를 비교하고, 어느 번호로도 더 보내지 않는다.
      if (!openNow()) {
        draw();
        if (r.ok !== true) refused();
        else if (!notSent()) tell("server");
      } else if (again) {
        draw(true);
        if (sameNumber(value)) refused(); else tell(isMine() ? "earlier_request" : "other_request");
      } else if (sameNumber(value)) continueRequest();
      else keepNumber();
    }

    // ① 제출: 서버가 입력한 횟수만 먼저 저장한다. 맞았는지는 알려 주지 않는다.
    async function submitCode(value) {
      notice("");
      const wanted = request().id;
      if (!(await ensureFresh())) return;
      if (waiting) { await settle(waiting); return; }
      if (!request() || request().id !== wanted) {
        // 그사이 요청이 바뀌거나 끝났다. 예전 요청의 코드이므로 제출하지 않는다(횟수를 쓰지 않음).
        el.code.value = "";
        editing = false;
        draw(true);
        tell(refusedKey("request_changed"));
        return;
      }
      const action = newAction();
      unsettled = true;
      const r = await call("phone_verify_submit",
        { p_action: action.id, p_issued: action.issued, p_request: request().id, p_code: value });
      if (!r) return;
      if (r.error && r.error !== "network" && r.error !== "server") unsettled = false;   // 받지 않은 것이 확실하다
      if (r.ok === true) { await settle(action.id); return; }
      if (r.error === "already_verified") { await complete(); return; }
      if (r.error === "bad_code") { fieldError(el.code, el.codeErr, TEXT.bad_code); el.code.focus(); return; }
      // 응답을 못 받았어도 제출이 저장됐을 수 있다. 같은 코드를 다시 제출하지 않고 상태로 확인한다.
      const alive = await refresh();
      if (finished) return;
      if (alive && waiting) { await settle(waiting); return; }
      if (alive) unsettled = false;
      if (alive && status.last_result && status.last_result.action === action.id) { await show(status.last_result); return; }
      if (alive) {
        el.code.value = "";
        editing = false;
        draw(true);
      }
      if (alive || !stateShown()) tell(alive ? refusedKey(r.error) : r.error);
    }

    // ② 결과 확인: 이미 저장된 제출만 판정한다. 여러 번 불러도 입력한 횟수는 늘지 않는다.
    async function settle(id) {
      waiting = id;
      unsettled = true;
      if (shown === "unsure") notice("");   // 결과가 나온 뒤에도 「아직 확인하지 못했습니다」가 남지 않게 한다
      el.code.value = "";
      const r = await call("phone_verify_result", { p_action: id });
      if (!r) return;
      if (r.ok === true) { waiting = ""; unsettled = false; await show({ ...r, action: id }); return; }
      const alive = await refresh();
      if (finished) return;
      if (alive && !waiting) unsettled = false;
      if (alive && status.last_result && status.last_result.action === id) { await show(status.last_result); return; }
      if (!alive) waiting = id;
      draw();
      if (alive || !stateShown()) tell(waiting ? "unsure" : refusedKey(r.error));
    }

    async function show(r) {
      el.code.value = "";
      if (r.outcome === "verified") { await complete(); return; }
      if (r.outcome === "wrong") {
        draw();
        tellWrong(r);
        (el.codeForm.hidden ? el.phone : el.code).focus();
        return;
      }
      const alive = await refresh();
      if (alive) { editing = false; draw(true); }
      if (!finished && (alive || !stateShown())) tell(alive ? refusedKey(r.outcome) : r.outcome);
    }

    el.phone.addEventListener("input", () => { typed = true; });
    el.phoneForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (el.phoneBtn.disabled) return;
      const value = toServerPhone(el.phone.value);
      fieldError(el.phone, el.phoneErr, value ? "" : TEXT.bad_phone);
      if (!value) { el.phone.focus(); return; }
      run(el.phoneBtn, "요청하는 중…", () => requestCode(value));
    });
    // 틀린 결과와 남은 횟수를 알린다. earlier: 이 화면에서 방금 낸 것이 아니라 상태를 읽다가 알게 된 결과
    // 번호를 고치는 중이면 쓰던 번호와 화면, 다른 안내는 그대로 두고 번호 화면에 따로 보여 준다.
    function tellWrong(r, earlier) {
      const text = "인증번호가 맞지 않습니다. " + r.attempts_left + "번 더 입력할 수 있습니다.";
      seenResult = r.action;
      fieldError(el.code, el.codeErr, (earlier ? "앞서 입력한 " : "") + text);
      keepWrong(el.codeForm.hidden ? "앞서 입력한 " + text + " ‘코드 입력으로 돌아가기’를 누르면 다시 입력할 수 있습니다." : "");
      tick();
    }
    function askPhoneAgain() {
      editing = true;
      keptAction = (request() || {}).action || "";   // 「다시 받기」를 눌렀으므로, 번호를 적고 누르면 바로 요청한다
      forgetPhones();
      if (!typed) el.phone.value = "";
      draw(true);
      notice("인증번호를 다시 받으려면 번호를 한 번 더 입력해 주세요.", "info");
    }
    el.resend.addEventListener("click", () => run(el.resend, "확인하는 중…", async () => {
      // 다른 탭에서 새 요청을 만들었을 수 있으므로, 보내기 전에 서버의 요청이 이 탭의 것인지 확인한다.
      const action = (request() || {}).action;   // 누를 때 보던 요청
      if (!(await refresh())) { if (!finished && el.msg.hidden) tell("network"); return; }
      if (waiting) { await settleFirst(); return; }   // 다른 탭에서 낸 코드의 결과부터 확인한다
      if (status.paused) { draw(); tell(pausedKey(), "info"); return; }
      const phone = myPhone();
      const draft = typed && el.phone.value.trim();
      if (draft && toServerPhone(draft) !== phone) {   // 쓰던 번호가 있으면 예전 번호로 보내지 않는다
        editing = true;
        draw(true);
        tell("draft_kept");
      } else if (!phone) askPhoneAgain();
      else if ((request() || status.ended).action !== action) {   // 누를 때 보던 요청이 아니면 보내지 않는다
        draw(true);
        tell(notSent() ? "not_sent" : request() ? "earlier_request" : endedKey());
      } else await requestCode(phone, true);
    }));
    el.back.addEventListener("click", () => {
      // 같은 요청으로 돌아간다. 새로 요청하지 않는다.
      version += 1;
      const dropped = typed && !!el.phone.value.trim() && !sameNumber(toServerPhone(el.phone.value));
      editing = false;
      notice("");
      fieldError(el.phone, el.phoneErr, "");
      typed = false;
      el.phone.value = isMine() ? pretty(myPhone()) : "";
      draw(true);
      if (dropped) tell("back_done");   // 끝 네 자리가 같아도 적던 번호의 요청으로 잘못 알지 않게 한다
    });
    el.edit.addEventListener("click", () => {
      version += 1;
      editing = true;
      notice("");
      fieldError(el.phone, el.phoneErr, "");
      if (!typed) el.phone.value = pretty(myPhone());   // 수정을 시작할 때만 채운다
      draw(true);
    });

    el.code.addEventListener("input", () => {
      // "123 456"처럼 공백이 있어도 숫자 여섯 자리를 모두 남긴다(그래서 maxlength 를 쓰지 않는다).
      const digits = el.code.value.replace(/\D/g, "").slice(0, 6);
      if (digits !== el.code.value) el.code.value = digits;
    });
    el.codeForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (el.codeBtn.disabled) return;
      if (waiting) { const id = waiting; run(el.codeBtn, "확인하는 중…", () => settle(id)); return; }
      const value = el.code.value;
      const ok = /^\d{6}$/.test(value);
      fieldError(el.code, el.codeErr, ok ? "" : TEXT.bad_code);
      if (!ok) { el.code.focus(); return; }
      run(el.codeBtn, "확인하는 중…", () => submitCode(value));
    });
    el.out.addEventListener("click", () => run(el.out, "로그아웃 중…", options.onSignOut));

    apply(status, status.readAt);
    draw();
    if (status.paused && el.msg.hidden) {   // 앞선 안내와 열린 요청이 함께 있어도 새 문자가 멈췄다고 알린다
      const key = pausedKey();
      notice((options.intro ? options.intro + " " : "") + say(key), "info", key, options.intro ? [options.intro, "info"] : null);
    } else if (options.intro && el.msg.hidden) notice(options.intro, "info");
    el.title.focus();
    if (waiting) { const id = waiting; run(el.codeBtn, "확인하는 중…", () => settle(id)); }
    return { stop };
  }

  window.SnucoachPhoneVerify = { start, toServerPhone };
})();
