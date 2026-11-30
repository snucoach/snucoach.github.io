/* 새 구성 v2: 긴 목록 접기, 칼럼 갈래 바로 열기(#갈래), 상세 안내 펼치기. JS 가 없으면 모두 펼쳐진 채 보인다. */
(() => {
  document.querySelectorAll(".fold[data-fold]").forEach(box => {
    const max = +box.dataset.fold;
    if (box.scrollHeight < max * 1.25) return;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "bl bl-c fold-btn"; btn.textContent = box.dataset.more + " ↓";
    box.style.maxHeight = max + "px"; box.classList.add("folded"); box.after(btn);
    const open = () => { box.style.maxHeight = ""; box.classList.remove("folded"); btn.remove(); };
    btn.addEventListener("click", open);
    box.addEventListener("focusin", e => { if (e.target.getBoundingClientRect().bottom > box.getBoundingClientRect().bottom - 90) open(); });
    document.querySelectorAll("#chipRow,#rvChips").forEach(c => c.addEventListener("click", open));
    document.querySelectorAll("#colSearch").forEach(c => c.addEventListener("input", open));
  });
  const go = () => {
    let h = ""; try { h = decodeURIComponent(location.hash.slice(1)); } catch {}
    if (!h) return;
    const t = document.getElementById(h);
    if (t && t.tagName === "DETAILS") { t.open = true; t.scrollIntoView({ behavior: "instant" }); return; }
    const chip = [...document.querySelectorAll("#chipRow .chip")].find(c => c.dataset.cat === h);
    if (chip) { chip.click(); chip.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" }); }
  };
  addEventListener("hashchange", go); go();
})();
