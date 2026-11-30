/* 아이폰 사파리는 터치를 듣고 있어야 :active(눌린 모습)가 나온다 */
document.addEventListener("touchstart", () => {}, { passive: true });
