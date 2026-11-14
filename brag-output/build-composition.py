from pathlib import Path
import json

BASE = Path(__file__).parent / 'composition'
ASSETS = BASE / 'assets'
audio = json.loads((ASSETS / 'audio-data.json').read_text())
rms = [f['rms'] for f in audio['frames'][:617]]
component = (BASE / 'compositions/components/camera-shake.html').read_text(encoding='utf-8')
snippet = component.split('(function () {', 1)[1].split('/* ---- self-preview', 1)[0]
(ASSETS / 'camera-shake.js').write_text('(function () {' + snippet + '\n})();', encoding='utf-8')

SIGIL = '''<svg viewBox="0 0 42 52" shape-rendering="crispEdges" aria-hidden="true"><g fill="#ff3b20"><path d="M19 0h4v8h3v4h-3v17h4v4h-4v13h-4V33h-4v-4h4V12h-3V8h3V0Z"/><path d="M8 10h4v5h3v5h-3v13h3v7h-4v-4H7v-4H4V20h3v-6h1v-4Zm26 0v4h1v6h3v12h-3v4h-4v4h-4v-7h3V20h-3v-5h3v-5h4Z"/></g><g fill="#ff7654"><path d="M15 16h3v11h-3V16Zm9 0h3v11h-3V16ZM8 21h3v10H8V21Zm23 0h3v10h-3V21Z"/><path d="M17 37h8v4h-3v8h-2v-8h-3v-4Z"/></g></svg>'''

CSS = '''
@font-face{font-family:VCR;src:url('assets/fonts/vcr.woff2') format('woff2');font-weight:400;font-display:block}
*{box-sizing:border-box}#root{position:absolute;inset:0;font-family:VCR,monospace;color:#f1eadc}
.stage{position:absolute;inset:0;background:#040405;overflow:hidden}
.grid{position:absolute;inset:0;background-image:linear-gradient(#f1eadc07 1px,transparent 1px),linear-gradient(90deg,#f1eadc07 1px,transparent 1px);background-size:64px 64px}
.frame{position:absolute;inset:48px;border:1px solid #46494e;pointer-events:none}
.brand{position:absolute;left:100px;top:80px;display:flex;align-items:center;gap:18px;font-size:28px;letter-spacing:2px}
.brand svg{width:31px;height:42px}.tag{position:absolute;right:100px;top:93px;font-size:28px;color:#c1bdba;letter-spacing:3px}
.foot{position:absolute;left:100px;bottom:78px;font-size:28px;color:#c1bdba;letter-spacing:3px}
.number{position:absolute;right:100px;bottom:78px;color:#c1bdba;font-size:28px}
.sprite{background-image:url('assets/demon.png');background-size:200% 200%;background-repeat:no-repeat;image-rendering:pixelated}
.ember{color:#ff7654}.label{font-size:28px;color:#c1bdba;letter-spacing:2px}
.hp{height:28px;background:#1b1c21;border:2px solid #f1eadc;padding:4px}.fill{height:100%;width:100%;background:#ff4324;transform-origin:left center}
.line{position:absolute;height:4px;background:#ff4324;left:100px;right:100px;bottom:49px}
.title{font-size:76px;line-height:1.08;font-weight:400;letter-spacing:-2px;margin:0}
'''

def scene(name, start, duration, body, css, js, tagline):
    decor = f'''<div class="grid" data-layout-ignore></div><div class="frame" data-layout-ignore></div>
    <div class="brand">{SIGIL}<span>BOSS BATTLE</span></div><div class="tag">{tagline}</div>
    <div class="foot">ИНТЕРАКТИВНЫЕ БОССЫ ДЛЯ СТРИМА</div><div class="number">0{['hook','battle','customize','outro'].index(name)+1} / 04</div>
    <div id="{name}-pulse" class="line" data-layout-ignore></div>'''
    local_rms = rms[round(start*30):round((start+duration)*30)]
    pulse = '\n'.join(f'tl.to("#{name}-pulse",{{opacity:{0.35+v*0.25:.3f},duration:0.03334,ease:"none"}},{i/30:.4f});' for i,v in enumerate(local_rms))
    html = f'''<template><style>{CSS}{css}</style>
    <div id="root" data-composition-id="{name}" data-width="1920" data-height="1080">
    <div class="stage">{decor}<div id="{name}-content" class="clip" data-start="0" data-duration="{duration}">{body}</div></div></div>
    <script>const tl=gsap.timeline({{paused:true}});{js}\n{pulse}\nwindow.__timelines["{name}"]=tl;</script></template>'''
    (BASE / f'compositions/{name}.html').write_text(html, encoding='utf-8')

scene('hook',0,4.23,
'''<div id="hook-copy"><div class="label">ОДИН БОСС. ВЕСЬ ЧАТ.</div><h1>ВЫПУСТИ<br><span class="ember">БОССА.</span></h1><p id="hook-sub">Пусть чат его добьёт.</p></div>
<div id="hook-hero" class="sprite" data-layout-ignore></div><div id="hook-level" class="label">УРОВЕНЬ 12 · ГОТОВ К БОЮ</div>''',
'''#hook-copy{position:absolute;left:130px;top:270px;width:900px}#hook-copy h1{font-size:142px;line-height:1.02;letter-spacing:-4px;margin:35px 0}#hook-sub{font-size:40px;margin:0;line-height:1.3}
#hook-hero{position:absolute;left:1000px;top:205px;width:740px;height:740px}#hook-level{position:absolute;left:1130px;top:875px;font-size:28px}''',
'''tl.fromTo("#hook-copy",{x:-45,opacity:0},{x:0,opacity:1,duration:.32,ease:"power3.out"},0);
tl.fromTo("#hook-hero",{y:100,scale:.78,opacity:0},{y:0,scale:1,opacity:1,duration:.5,ease:"power3.out"},.12);
tl.fromTo("#hook-sub",{y:20,opacity:0},{y:0,opacity:1,duration:.3},1.07);
tl.fromTo("#hook-level",{opacity:0},{opacity:1,duration:.2},1.59);
tl.to("#hook-hero",{y:-16,duration:1.5,ease:"sine.inOut",yoyo:true,repeat:1},.7);''',
'ТВОЙ СТРИМ → АРЕНА')

scene('battle',4.23,6.31,
'''<h2 id="battle-title" class="title">ЧАТ БЬЁТ.<span class="ember"> БОСС ЧУВСТВУЕТ.</span></h2>
<div id="battle-rig"><div id="battle-boss" class="sprite" data-layout-ignore></div></div>
<div id="battle-meter"><div class="meter-label"><span>ПОВЕЛИТЕЛЬ ПЕПЛА</span><span id="battle-hp">1000 / 1000</span></div><div class="hp"><div id="battle-fill" class="fill"></div></div></div>
<div id="battle-events"><div class="label">СОБЫТИЯ КАНАЛА</div><div id="battle-event1" class="event"><small>ПОДПИСКА</small><b>NOVA</b><em>−200 HP</em></div><div id="battle-event2" class="event"><small>БАЛЛЫ КАНАЛА</small><b>RAIDER</b><em>−350 HP</em></div><div id="battle-event3" class="event"><small>БАЛЛЫ КАНАЛА</small><b>PIXEL</b><em>−450 HP</em></div></div>
<div id="battle-ko">БОСС ПОВЕРЖЕН</div>''',
'''#battle-title{position:absolute;top:200px;left:130px;font-size:64px}#battle-rig{position:absolute;left:220px;top:310px;width:660px;height:510px;overflow:visible}#battle-boss{position:absolute;width:600px;height:600px;top:-40px;left:30px}
#battle-meter{position:absolute;left:200px;top:840px;width:750px}.meter-label{display:flex;justify-content:space-between;font-size:28px;margin-bottom:18px}
#battle-events{position:absolute;left:1150px;top:365px;width:570px}.event{border-left:5px solid #9146ff;padding:18px 26px;margin-top:26px;height:116px;background:#131217;position:relative}.event small{font-size:28px;color:#c1bdba;display:block;margin-bottom:12px}.event b{font-size:32px;font-weight:400}.event em{font-size:30px;color:#ff7654;font-style:normal;position:absolute;right:25px;bottom:20px}
#battle-ko{position:absolute;left:240px;top:590px;font-size:58px;padding:20px 30px;background:#040405;color:#ff7654;border:2px solid #ff4324}''',
'''tl.fromTo("#battle-title",{y:25,opacity:0},{y:0,opacity:1,duration:.25},0);
tl.fromTo("#battle-boss",{scale:.9},{scale:1,duration:.4,ease:"power2.out"},0);
const hits=[{t:1.05,hp:800,s:.8,pos:"100% 0%"},{t:2.11,hp:450,s:.45,pos:"0% 100%"},{t:4.21,hp:0,s:0,pos:"100% 100%"}];
hits.forEach((h,i)=>{tl.fromTo("#battle-event"+(i+1),{x:70,opacity:0},{x:0,opacity:1,duration:.22,ease:"power3.out"},h.t);
tl.to("#battle-fill",{scaleX:h.s,duration:.35,ease:"power2.out"},h.t);
tl.set("#battle-hp",{textContent:h.hp+" / 1000"},h.t);
tl.set("#battle-boss",{backgroundPosition:h.pos},h.t);
tl.to("#battle-boss",{x:18,duration:.05,repeat:3,yoyo:true},h.t);
if(i<2)tl.set("#battle-boss",{backgroundPosition:"0% 0%"},h.t+.35);});
tl.fromTo("#battle-ko",{scale:1.15,opacity:0},{scale:1,opacity:1,duration:.25,ease:"power3.out"},4.65);
window.cameraShake(tl,"#battle-rig",{profile:"rig-6d-wobble",intensity:.03,duration:6.31});''',
'ДЕМОНСТРАЦИЯ · TWITCH')

scene('customize',10.54,5.8,
'''<h2 id="customize-title" class="title">ТВОЙ СТРИМ.<br><span class="ember">ТВОИ ПРАВИЛА.</span></h2>
<div id="customize-editor"><div class="editor-head"><span>ВНЕШНИЙ ВИД БОССА</span><span class="ember">● LIVE</span></div><div id="customize-boss" class="sprite" data-layout-ignore></div><div class="customize-name">ПОВЕЛИТЕЛЬ ПЕПЛА</div><div class="hp"><div id="customize-fill" class="fill"></div></div><div class="swatches"><span class="label">ЦВЕТ HP</span><i style="background:#ff4324"></i><i id="customize-purple" style="background:#9146ff"></i><i id="customize-green" style="background:#46d9ae"></i></div></div>
<div id="customize-top"><div class="label">ЗРИТЕЛИ СОРЕВНУЮТСЯ</div><h3>ТОП УРОНА</h3><div class="rank"><span class="ember">01</span><b>PIXEL</b><span>450</span></div><div class="rank"><span>02</span><b>RAIDER</b><span>350</span></div><div class="rank"><span>03</span><b>NOVA</b><span>200</span></div><p>Виджет для OBS</p></div>''',
'''#customize-title{position:absolute;left:130px;top:210px;font-size:72px}#customize-editor{position:absolute;left:130px;top:420px;width:820px;height:455px;border:1px solid #46494e;background:#0c0c0e;padding:30px}.editor-head{font-size:28px;display:flex;justify-content:space-between}#customize-boss{position:absolute;left:260px;top:50px;width:260px;height:260px}.customize-name{position:absolute;left:32px;top:295px;font-size:28px}#customize-editor .hp{position:absolute;left:30px;right:30px;top:330px}#customize-fill{width:72%}.swatches{position:absolute;left:30px;right:30px;top:385px;display:flex;align-items:center;gap:18px}.swatches i{width:30px;height:30px;border:3px solid #f1eadc}.swatches .label{margin-right:18px;font-size:28px}
#customize-top{position:absolute;left:1110px;top:350px;width:620px}#customize-top h3{font-size:58px;font-weight:400;margin:24px 0 35px}.rank{display:flex;align-items:center;gap:30px;font-size:34px;border-bottom:1px solid #46494e;height:88px}.rank b{font-weight:400;flex:1}.rank>span:last-child{color:#ff7654}#customize-top p{font-size:28px;color:#c1bdba;margin-top:40px}''',
'''tl.fromTo("#customize-title",{y:25,opacity:0},{y:0,opacity:1,duration:.3},0);
tl.fromTo("#customize-editor",{y:40,opacity:0},{y:0,opacity:1,duration:.35},.15);
tl.fromTo("#customize-top",{x:40,opacity:0},{x:0,opacity:1,duration:.4},.4);
tl.to("#customize-fill",{backgroundColor:"#9146ff",duration:.25},1.06);
tl.fromTo("#customize-purple",{scale:1},{scale:1.3,duration:.2,yoyo:true,repeat:1},1.06);
tl.to("#customize-fill",{backgroundColor:"#46d9ae",duration:.25},3.16);
tl.fromTo("#customize-green",{scale:1},{scale:1.3,duration:.2,yoyo:true,repeat:1},3.16);
tl.to("#customize-boss",{y:-8,duration:1.4,yoyo:true,repeat:3,ease:"sine.inOut"},.4);''',
'ОФОРМЛЕНИЕ + ТОП УРОНА')

scene('outro',16.34,4.2,
f'''<div id="outro-mark">{SIGIL}</div><div id="outro-copy"><div class="label">ВЫПУСТИ БОССА.</div><h1>BOSS<br><span class="ember">BATTLE</span></h1><p>Твои действия — его конец.</p></div><div id="outro-call">ПУСТЬ ЧАТ ЕГО ДОБЬЁТ.</div>''',
'''#outro-mark{position:absolute;left:240px;top:285px;width:285px;height:355px}#outro-mark svg{width:100%;height:100%}#outro-copy{position:absolute;left:690px;top:240px}#outro-copy h1{font-size:150px;line-height:.95;letter-spacing:8px;margin:32px 0}#outro-copy p{font-size:34px;margin:35px 0 0}#outro-call{position:absolute;left:260px;top:800px;font-size:37px;letter-spacing:4px;border-top:1px solid #46494e;width:1400px;padding-top:33px;text-align:center}''',
'''tl.fromTo("#outro-mark",{scale:.75,opacity:0},{scale:1,opacity:1,duration:.45,ease:"power3.out"},0);
tl.fromTo("#outro-copy",{x:40,opacity:0},{x:0,opacity:1,duration:.4,ease:"power3.out"},.12);
tl.fromTo("#outro-call",{y:15,opacity:0},{y:0,opacity:1,duration:.3},.65);''',
'ПРОЕКТ В РАЗРАБОТКЕ')

scenes=[('hook',0,4.23),('battle',4.23,6.31),('customize',10.54,5.8),('outro',16.34,4.2)]
hosts='\n'.join(f'<div id="{n}" data-composition-id="{n}" data-composition-src="compositions/{n}.html" data-start="{s}" data-duration="{d}" data-width="1920" data-height="1080" data-track-index="{i+1}" data-track-kind="graphics"></div>' for i,(n,s,d) in enumerate(scenes))
sounds='\n'.join(f'<audio id="hit{i}" class="clip" src="assets/sfx/hit.ogg" data-start="{t}" data-duration="0.18" data-volume="0.65" data-track-index="6"></audio>' for i,t in enumerate([4.23,5.28,6.34,8.44,16.34]))
sounds+='\n'.join(f'<audio id="select{i}" class="clip" src="assets/sfx/select.ogg" data-start="{t}" data-duration="0.12" data-volume="0.4" data-track-index="7"></audio>' for i,t in enumerate([11.6,13.7]))
(BASE/'index.html').write_text(f'''<!doctype html><html lang="ru"><head><meta charset="UTF-8"><meta name="viewport" content="width=1920,height=1080"><title>Boss Battle</title><script src="assets/gsap.min.js"></script><script src="assets/camera-shake.js"></script><style>html,body{{margin:0;width:1920px;height:1080px;overflow:hidden;background:#040405}}#root{{position:absolute;inset:0}}</style></head><body><div id="root" data-composition-id="main" data-start="0" data-duration="20.54" data-width="1920" data-height="1080" data-fps="30">{hosts}<audio id="music" class="clip" src="assets/music/music.mp3" data-start="0" data-duration="20.54" data-volume="0.5" data-fade-in="0.2" data-fade-out="0.8" data-track-index="5"></audio>{sounds}</div><script>window.__timelines=window.__timelines||{{}};window.__timelines.main=gsap.timeline({{paused:true}});</script></body></html>''',encoding='utf-8')
print('Built four scenes, 20.54 seconds.')

