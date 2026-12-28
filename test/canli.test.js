'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderer, main } = require('./canli_ortam');
const vault = require('../main/anahtar_kasasi');
const N = require('../renderer/nlp');
const K = require('../renderer/kimlik');
const D = require('../renderer/duzeltme');
const Y = require('../renderer/yedek');
const V = require('../renderer/veri');
const tick = () => new Promise(resolve => setImmediate(resolve));
const choose = name => `profileSelect.value=${JSON.stringify(name)};profileSelect.onchange()`;
const question = 'KDV tevkifatı hangi durumlarda uygulanır?';
const turn = s => `handleInterviewerResult({is_final:true,speech_final:true},{},${JSON.stringify(s)})`;
const active = h => h.events.filter(e => e[0] === 'llm-start');
const frame = s => 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: s }] } }] }) + '\n\n';
const base = () => renderer({ jdProfiles: { A: 'ilan A', B: 'ilan B' } });
function channels() {
  const h = renderer();
  h.run(`isListening=true;
    for(const role of ['interviewer','candidate']) {
      pipelines[role]={role,kind:'pcm',closed:false,stream:{active:true},ring:[],ringBytes:0};
      connectChannel(role,'k');
    }`);
  return h;
}

test('P0-01 | A → B → Genel gerçek geçmiş ve zorunlu not izolasyonu', () => {
  const h = base();
  h.run(choose('A'));
  h.run(`cheatNotes.value = '! A-özel\\n* ikinci-özel\\n@global ! Ortak';
    cheatNotes.oninput(); showCard('Banka mutabakatı nasıl yapılır?', 'A cevabı')`);
  h.run(choose('B'));
  assert.equal(h.run('sessionHistory.length'), 0);
  assert.equal(h.run("buildRecentContext('Banka mutabakatı nasıl yapılır?')"), '');
  assert.equal(h.run('promptNotes()'), '! Ortak');
  const body = h.run(`buildAnswerBody({q:'Banka mutabakatı nasıl yapılır?',isEn:false,cfg:getModeConfig('Banka mutabakatı nasıl yapılır?')})`);
  assert.doesNotMatch(JSON.stringify(body), /A-özel|ikinci-özel|A cevabı/);
  assert.match(JSON.stringify(body), /Ortak/);
  h.run(choose(''));
  assert.equal(h.run('cheatNotes.value'), '');
  h.run(choose('A'));
  assert.match(h.run('cheatNotes.value'), /A-özel/);
  assert.match(h.run('buildRecentContext()'), /A cevabı/);
});

test('P0-02 | düzeltme, aynı kimlikli yedek çakışması, sürüm değişimi ve eski kayıt', () => {
  const h = base();
  const q = 'KDV ne zaman beyan edilir?';
  const save = name => {
    h.run(choose(name));
    h.run(`{const obj = showCard('${q}','ilk');
      applyEditedAnswer(obj.card, '${q}', obj.ansEl, obj.entry, '${name} yanıtı');}`);
  };
  save('A'); save('B');
  assert.equal(h.db.answerEdits.length, 2);
  assert.equal(h.run(`findSavedEdit('${q}').a`), 'B yanıtı');
  h.run(choose('A'));
  assert.equal(h.run(`findSavedEdit('${q}').a`), 'A yanıtı');
  h.run("store.set('kimlikProfil',{yil:'8'})");
  assert.equal(h.run(`findSavedEdit('${q}')`), null);
  const a = h.db.answerEdits[0];
  const b = { ...a, companyKey: 'X' }, c = { ...a, identityVersion: 'farklı' };
  const inc = Y.parse(Y.create({ answerEdits: [a,b,c] })).veri;
  const merged = Y.mergeInto({ answerEdits: [D.makeEntry(q,'eski')] }, inc);
  assert.equal(merged.answerEdits.length, 4);
  assert.equal(D.find([a], q, { ...b }), null);
});

test('P0-03 | yeni profil iki kaydetme yolunda boş başlar, geç kalan JD yazamaz', async () => {
  for (const button of ['saveProfileBtn', 'saveSettings']) {
    const h = base();
    h.run(choose('A'));
    let finish;
    h.bridge.invoke = async channel => channel === 'web-fetch' ? new Promise(r => { finish = r; }) : {};
    const task = h.run(`showCard('Eski soru?', 'Eski bilgi');
      hazirSon={id:'kavram',at:Date.now()};specAttempts=3;lastDetectedLang='en';
      store.data.gmKey='demo';jdUrlInput.value='https://example.org';fetchJdBtn.onclick()`);
    const old = h.run('profileLife.signal');
    h.run(`companyNameInput.value='Yeni';jdInput.value='yeni ilan';$('${button}').onclick()`);
    assert.ok(old.aborted);
    finish({ ok:true, text:'eski ilan' });
    await task;
    assert.equal(active(h).length, 0);
    assert.equal(h.run('jdInput.value'), 'yeni ilan');
    assert.equal(h.run("sessionHistory.length===0 && hazirSon.id==='' && !specAttempts && lastDetectedLang==='tr'"), true);
    assert.ok(!h.db.companyHistories.Yeni);
    assert.equal(h.db.companyHistories.A.length, 1);
  }
});

test('P0-04 | kasa yok, hatalı ve yarım geçişte DB, yedek, kapanış ve günlük gizliliği', async () => {
  for (const safeStorage of [null, { isEncryptionAvailable: () => true, encryptString(){ throw new Error('DUZ-TEST'); } },
    { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'basic_text' }]) {
    const db = { gmKey:'DUZ-TEST', gmKeyEnc:'eski' };
    const logs = [];
    const v = vault.kasaKur({ readDB: () => db, safeStorage, uyar: (...x) => logs.push(x) });
    v.encryptSecrets(db);
    assert.deepEqual(db, {});
    assert.equal(v.decryptedView(db).gmKey, 'DUZ-TEST');
    assert.doesNotMatch(JSON.stringify(logs), /DUZ-TEST/);
    v.sil(db, 'gmKey');
    assert.equal(v.decryptedView(db).gmKey, undefined);
  }
  const h = main({ 'database.json': '{"gmKey":"DUZ-TEST","dgKey":"DIGER-TEST","cvText":"cv"}' });
  await h.run('migrateSecrets()');
  h.run("dbCache.jdText='x';flushSync(true)");
  assert.ok(h.calls.length >= 3);
  assert.doesNotMatch(JSON.stringify(h.calls), /DUZ-TEST|DIGER-TEST/);
  assert.equal(h.run('decryptedView(readDB()).gmKey'), 'DUZ-TEST');
  assert.doesNotMatch(V.redact('Authorization: Bearer XYZabc ?key=aaa123 x-goog-api-key: secret42'), /XYZabc|aaa123|secret42/);
});

test('P0-05 | dışa aktarımda yalnız şemadaki iç alanlar, serbest metinde sır maskesi', () => {
  const raw = { gmKey: 'SAMPLE-KEY', companyProfiles:{ A:{ companyInfo:'SAMPLE-KEY', extra:{ token:'LEAK' }, sectorQuestions:['q',{token:'LEAK'}] } },
    companyHistories:{ A:[{ q:'q', cal:{ raw:'raw', token:'LEAK' }, mevzuat:['x',{ k:'LEAK' }] }] },
    answerEdits:[{ q:'q', a:'a', password:'LEAK' }], planHazir:{ a:['LEAK'] }, kimlikProfil:{ private:'LEAK' } };
  const backup = Y.create(raw);
  assert.doesNotMatch(backup, /LEAK|SAMPLE-KEY/);
  assert.deepEqual(Y.parse(backup).veri.companyHistories.A[0].cal, {raw:'raw'});
});

test('P0-06 | WeakMap, IPC structuredClone ve yedek aynı temiz geçmişi taşır', () => {
  const h = base();
  h.run(choose('B'));
  h.run("showCard('Soru?', 'Bilgi'); const e = sessionHistory[0]; e.gizliDOM = historyCards.get(e); saveCompanyHistory()");
  assert.equal(h.run("!!historyCards.get(e)?.isConnected && !('_card' in e)"), true);
  const last = h.events.filter(e => e[1] === 'companyHistories').at(-1)[2];
  assert.equal(last.B[0].a, 'Bilgi');
  assert.equal('gizliDOM' in last.B[0], false);
  assert.deepEqual(Y.parse(Y.create(h.db)).veri.companyHistories, last);
  h.run(choose('A'));
  assert.equal(h.run('historyCards.get(e).isConnected'), false);
});

test('P0-07 | eksik anahtar ve başarısız akış tekrar soruyu engellemez, çalışan iş yinelenmez', async () => {
  const h = base();
  const ask = () => h.run(`generateAnswer('${question}')`);
  await ask();
  assert.equal(h.run('lastAnsweredNorm'), '');
  h.run("store.data.gmKey='demo'");
  await ask(); await ask();
  assert.equal(active(h).length, 1);
  const done = h.run('visibleJob.done');
  const send = h.handlers['llm-event'], id = active(h)[0][1];
  send(id,{ t:'head', status:401 }); send(id,{t:'end'});
  await done;
  assert.equal(h.run('pendingQuestion'), null);
  assert.equal(h.run('lastAnsweredNorm'), '');
  await ask(); assert.equal(active(h).length, 2);
  h.run("abortVisibleJob()");
});

test('P0-08 | 6499/6500 ms, boşluk, tek yedek ve 8 saniyelik akış durması', async () => {
  const h = renderer();
  const result = h.run(`const requests=[], output=[];
    geminiRequest=async x=>{requests.push(x.model);return {ok:true}};
    streamGeminiSSE=(r,cb,signal)=>new Promise((resolve,reject)=>{
      cb(requests.length===1?'  ':'İlk');
      signal.addEventListener('abort',()=>reject(abortError()),{once:true});
    });
    streamWithFallback({body:{},modeller:['a','b','c'],signal:new AbortController().signal,onChunk:c=>output.push(c)}).catch(e=>e.message)`);
  await tick(); h.advance(6499); await tick();
  assert.equal(h.run('requests.join()'), 'a');
  h.advance(1); await tick();
  assert.equal(h.run('requests.join()'), 'a,b');
  assert.equal(h.run('output.join()'), 'İlk');
  h.advance(7999); await tick(); assert.equal(h.run('requests.length'),2);
  h.advance(1);
  assert.match(await result, /yarıda kesildi/);
  assert.equal(h.run('requests.length'), 2);
});

test('P0-09 | SSE boş HTTP 200 ve bozuk olay yalnız bir kez yedeğe gider, güvenlik engeli korunur', async () => {
  const h = renderer();
  h.context.frames = ['data: {bad}\n\n', frame('yanıt')];
  const text = await h.run(`let out='';
    geminiRequest=async()=>new Response(frames.shift());
    const start=()=>streamWithFallback({body:{},modeller:['a','b'],signal:new AbortController().signal,onChunk:c=>{out+=c}});
    start().then(m=>m.model + ':' + out)`);
  assert.equal(text,'b:yanıt');
  h.context.frames = ['', ''];
  await assert.rejects(h.run('start()'), e => e.code === 'EMPTY_RESPONSE');
  h.context.frames = ['data: {"promptFeedback":{"blockReason":"SAFETY"}}\n\n','unused'];
  assert.equal((await h.run('start()')).blockReason,'SAFETY');
  assert.equal(h.context.frames.length,1);
});

test('P0-10 | spekülasyon zamanlayıcısı yeni yerel ara metinde iptal, aktif özet kesilir', () => {
  const h = renderer();
  h.run(`store.data.gmKey='demo';scheduleSpeculation('${question}','tr')`);
  assert.ok(h.run('specTimer'));
  h.run("scheduleSpeculation('FGK ne','tr')");
  h.advance(500); assert.equal(active(h).length,0);
  h.run(`let stopped=0;window.cancelInterviewSummary=()=>stopped++;scheduleSpeculation('${question}','tr',true)`);
  assert.equal(h.run('stopped'),1);
  h.run("scheduleSpeculation('peki bu','tr')");
  assert.equal(h.run('specJob'), null);
  assert.equal(h.events.filter(x=>x[0]==='llm-abort').length,1);
});

test('P0-11 | iki kanal, boş Results ve aday konuşması görüşmeci kapanış sayacını bozmaz', () => {
  const h = channels();
  const [iv, mic] = h.sockets;
  iv.open(); mic.open();
  iv.result(''); iv.close(); h.advance(400);
  mic.result('Merhaba ben adayım');
  const second = h.sockets.at(-1); second.open(); second.result('   '); second.close();
  h.advance(900);
  assert.equal(h.sockets.length,4);
  assert.match(second.url,/diarize_model/);
  assert.doesNotMatch(h.sockets.at(-1).url,/diarize/);
  assert.equal(h.run('channelHandles.candidate.state'), 'open');
});

test('P0-12 | FGK + ne? arada UtteranceEnd gelse bile 600 ms içinde tek yerel kart', () => {
  const h = renderer();
  h.run(turn('FGK...')); h.advance(400); h.run('handleUtteranceEnd()');
  assert.equal(h.run('pendingTranscript'),'FGK');
  h.advance(199); h.run(turn('ne?')); h.advance(600);
  assert.equal(h.run('sessionHistory.length'),1);
  assert.equal(h.run('sessionHistory[0].q'),'FGK ne?');
  assert.match(h.run('sessionHistory[0].a'),/Finansman gider kısıtlaması/);
  assert.equal(active(h).length,0);
});

test('P1-13 | eksik speaker ve kısa takip, TR+EN noktalamasız ve gürültü örnekleri', () => {
  for (const s of ['peki bu', 'nasıl işler', 'bu ne', 'why', 'FGK ne']) {
    assert.ok(N.isRealQuestion(s) && !N.isIncompleteUtterance(s),s);
  }
  for (const s of ['ııı', 'peki', 'hı hı','thanks']) assert.ok(!N.isRealQuestion(s),s);
  const words = [{word:'önce'}, {word:'stok',speaker:0}, {word:'nasıl'}, {word:'işler',speaker:0}, {word:'why',speaker:1}];
  assert.equal(N.speakerRuns(words).length, 2);
  assert.match(N.speakerText(words), /önce stok nasıl işler.*why\?/);
  assert.equal(N.detectLang('why', '', 'tr'), 'en');
});

test('P1-14 | uzun running iş ya da konuşan aday bağımsız yeni soruyu birleştirmez', () => {
  const h = renderer();
  h.run(`lastTriggeredQ='KDV nedir?';lastTriggeredAt=Date.now();
    lastAutoJob={historyRef:sessionHistory,displayQ:lastTriggeredQ,state:'running'};
    ivUtteranceStartAt=lastTriggeredAt+8000`);
  assert.equal(h.run("compoundWithPrevious('Neden ayrıldınız?')"),'Neden ayrıldınız?');
  h.run('ivUtteranceStartAt=lastTriggeredAt+1200');
  assert.match(h.run("compoundWithPrevious('Neden ayrıldınız?')"),/KDV/);
  h.run('lastCandidateVoiceAt=lastTriggeredAt+700');
  assert.equal(h.run("compoundWithPrevious('Neden ayrıldınız?')"),'Neden ayrıldınız?');
});

test('P1-15 | kişisel kilit farklı profilde hazır biyografiyi, varsayılan ücreti ve hatalı metni reddeder', () => {
  const custom = { surum: K.SURUM, yil:'8', sirketler:'Örnek Ltd.', ek:'Ehliyet B' };
  assert.equal(K.yanit('Maaş beklentiniz nedir?',custom), null);
  assert.equal(K.yanit('Seyahat engeliniz var mı?',custom), null);
  const h = renderer({ kimlikProfil:custom });
  h.run("loadCompanyHistory('NAZALI')");
  assert.doesNotMatch(h.run("anlikYanit('Tell me about yourself')?.cevap || ''"), /KPMG|Crowe|four years/);
  assert.doesNotMatch(h.run("showCard('Çalıştınız mı?', 'I worked at KPMG.').entry.a"), /KPMG/);
  h.run("KIM.temizle=()=>{throw new Error('denetim')}");
  assert.equal(h.run("kilitle('Gizli')"),'');
});

test('P1-16 | Retry-After ana süreç → IPC Response ve eski belge işinin iptali', async () => {
  const m = main();
  m.run('createWindow()');
  m.electron.net.fetch = async () => new Response('slow',{status:429,headers:{'Retry-After':'3', 'X-Private':'özel'}});
  const a = renderer(), b = renderer();
  const pending = a.run("ipcFetch('https://generativelanguage.googleapis.com/v1beta/models',{method:'GET'})");
  b.run("ipcFetch('https://generativelanguage.googleapis.com/v1beta/models',{method:'GET'})");
  const [,aid,request] = active(a)[0];
  assert.notEqual(aid,active(b)[0][1]);
  const sender = { isDestroyed: () => false, send: (channel,...args) => a.handlers[channel](...args) };
  m.run('win.webContents').send = sender.send;
  m.run('win.webContents').isDestroyed = () => false;
  m.run('win.webContents').request = request;
  await m.run(`runLlmJob(win.webContents,'${aid}',win.webContents.request)`);
  const res = await pending;
  assert.equal(res.headers.get('retry-after'),'3');
  assert.equal(res.headers.get('X-Private'),null);
  assert.equal(a.run('llmHandlers.size'),0);
  let signal, finish;
  m.electron.net.fetch = (_url,opts) => { signal = opts.signal; return new Promise(r=>{finish=r;}); };
  const run = m.run("runLlmJob(win.webContents,'old:2',win.webContents.request)");
  m.run("win.webContents.emit('did-start-navigation',{}, {isMainFrame:true,isSameDocument:false})");
  assert.ok(signal.aborted);
  finish(new Response('late')); await run;
  assert.equal(m.run('llmJobs.size'),0);
});

test('P1-17 | bozuk ana DB + yedek korunur, yoktan oluşturma ve geçerli yedekten dönüş çalışır', async () => {
  const bad = main({'database.json':'{bad', 'database.bak.json':'[]'});
  await bad.run('migrateSecrets()');
  await bad.run("readDB().cvText='x';scheduleWrite();flushSync(true);flushAsync()");
  assert.equal(bad.calls.length,0);
  assert.equal(bad.run('dbReadBlocked'),true);
  const ok = main({'database.json':'', 'database.bak.json':'{"cvText":"from backup"}'});
  ok.run("readDB();flushSync(true)");
  assert.equal(JSON.parse(ok.docs.get('database.json')).cvText,'from backup');
  const fresh = main(); fresh.run("readDB().cvText='new';flushSync(true)");
  assert.equal(JSON.parse(fresh.docs.get('database.json')).cvText,'new');
});

test('P1-18 | aday ipucu ve terim reddi görüşmeci URL’sini değiştirmez', () => {
  const h = channels();
  const [iv, mic] = h.sockets;
  iv.open();
  mic.close(); h.advance(301);
  assert.doesNotMatch(h.sockets.at(-1).url, /language_hint/);
  h.sockets.at(-1).close(); h.advance(801);
  assert.doesNotMatch(h.sockets.at(-1).url,/keyterm=/);
  h.sockets.at(-1).close(); h.advance(1501);
  assert.match(h.sockets.at(-1).url,/language=tr&/);
  h.run("connectChannel('interviewer','k')");
  assert.equal(h.sockets.at(-1).url,iv.url);
  assert.match(iv.url,/endpointing=300&/);
});

test('P1-19 | PCM 8 saniyeyi kapsar, taşma sınırlı ve gönderim hatasında FIFO korunur', () => {
  const h = renderer();
  h.run(`const p = pipelines.interviewer={role:'interviewer',ring:[],ringBytes:0};
    for(let i=0;i<500;i++) { const b=new Uint8Array(640);b[0]=i%256;pipelineSend(p,b); }`);
  assert.equal(h.run('p.ringBytes'),9*16000*2);
  h.run(`const sent=[];let fail=true;
    const socket={send(b){if(fail&&sent.length===3) throw Error('kopma');sent.push(b[0]);}};
    flushPipelineRing(p,socket)`);
  assert.equal(h.run('p.ringBytes'),(450-3)*640);
  h.run('fail=false;flushPipelineRing(p,socket)');
  assert.equal(h.run('p.ringBytes'),0);
  assert.ok(h.run('sent.length===450 && sent.every((v,i)=>v===(i+50)%256)'));
});

test('P1-20 | 60 sanal dakika, 120 kart, 6 sabit, 40 geçmiş, 200 ölçüm, eski cümle düğümü korunur', () => {
  const h = renderer();
  h.run(`const sample=showCard('Örnek?','İlk adım tamamlandı. İkinci adım');
    const first=sample.ansEl.firstElementChild;
    setAnswerText(sample.ansEl,'İlk adım tamamlandı. İkinci adım da tamamlandı.')`);
  assert.ok(h.run("first && first===sample.ansEl.firstElementChild && sample.ansEl.children.length===2"));
  for (let i=0;i<120;i++) {
    h.run(`{const {card}=showCard('Soru ${i}?','Kayıt kontrol edilir.','tech','TEST','simple');
      if (${i}<8) card.querySelector('.card-actions').children[1].onclick();
      recordLatency({first:1});recordLatency({first:2});}`);
    h.advance(30000);
  }
  assert.equal(h.run("answerBox.querySelectorAll('.qa-card').length"),60);
  assert.equal(h.run("answerBox.querySelectorAll('.qa-card.pinned').length"),6);
  assert.equal(h.run('sessionHistory.length'),40);
  assert.equal(h.run('latencyLog.length'),200);
  assert.equal(h.run('llmHandlers.size'),0);
});

test('P1-21 | gerçek SSE, spekülatif devralma, son isteğin TTFT değeri ve yerel yanıt ayrımı', async () => {
  const h = renderer();
  h.run(`store.data.gmKey='demo';startSpeculation('${question}','tr')`);
  const send = h.handlers['llm-event'];
  const id = active(h)[0][1];
  const done = h.run('specJob.done');
  send(id,{t:'head',status:200});
  h.advance(50);
  send(id,{t:'data',d:new TextEncoder().encode(frame('  '))}); await tick();
  assert.equal(h.run('specJob.timing.model'),null);
  h.advance(120);
  send(id,{t:'data',d:new TextEncoder().encode(frame('KDV hesaplanır.'))}); await tick();
  h.advance(100);
  await h.run(`generateAnswer('${question}', false, 'tr',false,{sttMs:80})`);
  h.advance(300);
  send(id,{t:'end'}); await done;
  assert.equal(active(h).length,1);
  const e = h.run('latencyLog.at(-1)');
  assert.equal(e.modelTTFT,170); assert.equal(e.local,0);
  assert.equal(e.stt,80); assert.equal(e.first,80); assert.equal(e.total,380);
  assert.equal(h.run('pendingQuestion'),null);
  assert.equal(h.run('llmHandlers.size'),0);
  assert.ok(h.run('isDuplicateQuestion(lastAnsweredNorm,Date.now())'));
  await h.run("generateAnswer('FGK ne?',true)");
  assert.equal(h.run('latencyLog.at(-1).modelTTFT'),null);
});

test('P1-22 | çevrimdışı hesap, gizli değer içermeyen sağlık özeti ve tek tıkla geri al', async () => {
  const h = renderer();
  await h.run("generateAnswer('100.000 TL + %20 KDV kaç TL eder?',true)");
  assert.equal(active(h).length,0);
  assert.match(h.run('sessionHistory[0].a'), /20\.000,00/);
  h.run("store.data.gmKey='FakeKey42'");
  h.bridge.invoke = async () => ({temporary:['gmKey']});
  await h.run('refreshHealth()');
  assert.match(h.element('connectionHealth').textContent,/yalnız RAM/);
  assert.doesNotMatch(h.element('connectionHealth').textContent,/FakeKey42/);
  await h.run(`const card=historyCards.get(sessionHistory[0]);
    const buttons=card.querySelector('.card-actions').children;
    geminiGenerateText=async()=>({text:'Yeni kayıt kontrol edilir.'});
    buttons.find(b=>b.textContent==='Teknik').onclick()`);
  assert.match(h.run("sessionHistory[0].a"),/Yeni kayıt/);
  h.run("buttons.find(b=>b.textContent==='Geri al').onclick()");
  assert.match(h.run('sessionHistory[0].a'),/20\.000,00/);
});

test('P1-23 | aynı şirket içinde CV değiştiğinde eski iş, bağlam ve kartlar ayrılır', async () => {
  const h = base();
  h.run(choose('A'));
  await h.run(`showCard('A soru?', 'Önceki kişiye özel'); store.data.gmKey='demo'; generateAnswer('${question}')`);
  const job = h.run('visibleJob');
  h.run("cvInput.value='yeni kimlik';cvInput.oninput()");
  h.advance(250);
  assert.ok(job.ctrl.signal.aborted);
  await job.done;
  assert.equal(h.run("buildRecentContext()"), '');
  assert.equal(h.run("answerBox.querySelectorAll('.qa-card').length"), 0);
  h.run("showCard('Yeni soru?', 'Yeni bilgi');cvInput.value='';cvInput.onblur()");
  assert.match(h.run("buildRecentContext()"), /Önceki kişiye özel/);
  assert.doesNotMatch(h.run("buildRecentContext()"), /Yeni bilgi/);
  assert.equal(h.db.companyHistories.A.length, 2);
});

test('P1-24 | tek final paketinde son PCM kelimesi ile tetikleme arasındaki 420 ms görünür', () => {
  const h = channels();
  h.sockets[0].open();
  h.advance(1420);
  h.sockets[0].result('', {
    is_final:true, speech_final:true,
    channel:{alternatives:[{transcript:'FGK ne?', words:[{word:'FGK',end:0.6},{word:'ne',punctuated_word:'ne?',end:1}]}]}
  });
  const e = h.run('latencyLog.at(-1)');
  assert.equal(e.stt,420);
  assert.equal(e.modelTTFT,null);
  assert.equal(e.first,420);
});

test('P1-25 | close olayı kaybolursa aynı hat tek yeni soketle açılır', () => {
  const h = channels();
  const iv = h.sockets[0];
  h.sockets[1].open();
  iv.close = () => {};
  h.advance(8300);
  assert.equal(h.sockets.length,3);
  assert.equal(h.sockets[2].url, iv.url);
  h.sockets[2].open();
  iv.onclose?.({code:1006});
  h.advance(9000);
  assert.equal(h.sockets.length,3);
});

test('P1-26 | mobilde eski düz anahtar bir kez RAM’e alınır, yeni kayıt diske çıkmaz', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const disk = new Map([['copilotpro:dgKey','"legacy-dg"']]);
  const window = { localStorage: {
    get length(){ return disk.size; }, key:i=>[...disk.keys()][i],
    getItem:k=>disk.get(k),setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)
  } };
  const document = { addEventListener() {}, querySelector:()=>null, documentElement:{classList:new Set()} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../pwa/kopru'),'utf8').replace(/\r\n/g, '\n'),{window,document});
  const b = window.copilot;
  const loaded = b.loadDbSync();
  b.useSessionKeys();
  b.send('db-merge', {gmKey:'new-key',dgKey:'new-dg',cvText:'cv'});
  assert.equal(loaded.dgKey,'legacy-dg');
  assert.deepEqual([...disk],[['copilotpro:cvText','"cv"']]);
});

test('P1-27 | ekrana çıkmayan SK öneki ilk token süresini kapatmaz', async () => {
  const h = renderer();
  await h.run(`store.data.gmKey='demo'; generateAnswer('${question}')`);
  const job = h.run('visibleJob');
  const id = active(h)[0][1], send = h.handlers['llm-event'];
  send(id,{t:'head',status:200});
  send(id,{t:'data',d:new TextEncoder().encode(frame('SK'))});
  await tick();
  assert.equal(job.timing.model,null);
  assert.equal(job.text,'');
  h.advance(6500); await tick();
  assert.equal(active(h).length,2);
  assert.equal(h.events.filter(x=>x[0]==='llm-abort' && x[1]===id).length,1);
  h.run('abortVisibleJob()');
  await job.done;
  assert.equal(h.run('llmHandlers.size'),0);
});

test('P1-28 | kapanış kartı ve geçici metni görüşme geçmişine veya yedeğe girmez', async () => {
  const h = base();
  h.run(choose('A'));
  await h.run("generateAnswer('Bize sorunuz var mı?')");
  assert.match(h.run('answerBox.textContent'), /Teşekkür ederim/);
  assert.equal(h.run('sessionHistory.length'), 0);
  assert.doesNotMatch(Y.create(h.db), /Görüşmeden soru|Teşekkür ederim/);
  assert.equal(h.run('pendingQuestion'), null);
  assert.ok(h.run('lastAnsweredNorm'));
});

test('P1-26b | mobilde kalici anahtar aciksa diske yazilir, acilista korunur ve kapatilinca silinir', async () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const code = fs.readFileSync(require.resolve('../pwa/kopru'), 'utf8').replace(/\r\n/g, '\n');
  const disk = new Map();
  const makeEnv = () => {
    const storage = {
      get length() { return disk.size; },
      key(i) { return [...disk.keys()][i] ?? null; },
      getItem(k) { return disk.has(k) ? disk.get(k) : null; },
      setItem(k, v) { disk.set(k, String(v)); },
      removeItem(k) { disk.delete(k); }
    };
    const window = { localStorage: storage };
    const document = { documentElement: { classList: { add() {} } }, querySelector() { return null; }, addEventListener() {} };
    window.window = window;
    vm.runInNewContext(code, { window, document });
    return window.copilot;
  };
  const b1 = makeEnv();
  b1.useSessionKeys();
  b1.setPersistKeys(true, { gmKey: 'gm-1', dgKey: 'dg-1' });
  assert.equal(disk.get('copilotpro:gmKey'), '"gm-1"');
  assert.equal(disk.get('copilotpro:dgKey'), '"dg-1"');
  const b2 = makeEnv();
  const loaded = b2.loadDbSync();
  b2.useSessionKeys();
  assert.equal(loaded.gmKey, 'gm-1');
  assert.equal(loaded.dgKey, 'dg-1');
  assert.equal(b2.getPersistKeys(), true);
  assert.equal((await b2.invoke('db-health')).temporary.length, 0);
  b2.setPersistKeys(false);
  assert.equal(disk.has('copilotpro:gmKey'), false);
  assert.equal(disk.has('copilotpro:dgKey'), false);
});
