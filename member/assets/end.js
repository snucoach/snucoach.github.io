"use strict";
const NAME = { study: "학습 자료 만들기(/study/)로 가요. 실제로는 사진을 찍거나 고르는 화면이 열려요.", login: "로그인 화면으로 가요. 로그인하면 코칭 멤버 페이지로 돌아와요.", signup: "회원가입 화면으로 가요.",
  coaching: "학습코칭 안내로 가요.", index: "홈으로 가요.", account: "마이페이지로 가요.", privacy: "개인정보 처리 안내로 가요. 안내 글은 정원님이 확인하신 뒤에 써요.", ops: "지금 쓰는 운영자 화면으로 가요.", kakao: "스누코치 카카오톡으로 가요. 시안에서는 열지 않아요.", outside: "다른 사이트로 가는 링크예요. 시안에서는 열지 않아요." };
document.querySelector("#to").textContent = NAME[new URLSearchParams(location.search).get("to")] || "지금 있는 홈페이지 화면으로 가요.";
document.querySelector("#back").addEventListener("click", () => { if (history.length > 1) history.back(); else location.href = "index.html"; });
