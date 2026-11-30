/* 카톡 슬라이드: 좌우 버튼 · 방향키 · 몇 번째인지. 저절로 움직이지 않고, JS 가 없어도 손가락 · 트랙패드로 넘어간다 */
(function(){var w=document.querySelector(".kc-talks");if(!w)return;var t=w.querySelector(".kc-tk"),s=[].slice.call(t.children),b=w.querySelectorAll("button"),o=w.querySelector(".kc-nav span"),calm=matchMedia("(prefers-reduced-motion: reduce)"),to=-1,tm;
function left(i){return s[i].offsetLeft-s[0].offsetLeft}
function max(){return t.scrollWidth-t.clientWidth}
function at(){var k=0,x=t.scrollLeft;s.forEach(function(e,i){if(Math.abs(Math.min(left(i),max())-x)<Math.abs(Math.min(left(k),max())-x)-1)k=i});return k}
function show(){var x=t.scrollLeft,v=[],m=max();s.forEach(function(e,i){var c=left(i)+e.offsetWidth/2-x;if(c>0&&c<t.clientWidth)v.push(i+1)});
if(v.length)o.textContent=v[0]+(v.length>1?"–"+v[v.length-1]:"")+" / "+s.length;b[0].setAttribute("aria-disabled",x<4);b[1].setAttribute("aria-disabled",x>m-4)}
function go(d){var i=(to<0?at():to)+d;if(i<0||i>=s.length||(d>0&&t.scrollLeft>max()-4))return;to=i;clearTimeout(tm);tm=setTimeout(function(){to=-1},700);t.scrollTo({left:left(i),behavior:calm.matches?"auto":"smooth"})}
b[0].onclick=function(){go(-1)};b[1].onclick=function(){go(1)};
t.addEventListener("keydown",function(e){var d=e.key=="ArrowRight"?1:e.key=="ArrowLeft"?-1:0;if(d&&!e.altKey&&!e.metaKey&&!e.ctrlKey){e.preventDefault();go(d)}});
t.addEventListener("scroll",show,{passive:true});addEventListener("resize",show);addEventListener("load",show);show();w.classList.add("on");
new IntersectionObserver(function(e,ob){if(e[0].isIntersecting){ob.disconnect();t.querySelectorAll("img").forEach(function(i){i.loading="eager"})}},{rootMargin:"1200px 0px"}).observe(t)})()
