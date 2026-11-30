// 필수 동의를 빠뜨리고 가입을 누르면 접어 둔 목록을 먼저 연다(빠뜨린 칸으로 바로 이동할 수 있게)
document.addEventListener("submit", (e) => {
  const more = e.target.querySelector && e.target.querySelector(".consent-more");
  if (more && more.querySelector('[data-agree]:not([data-agree="marketing"]):not(:checked)')) more.open = true;
}, true);
