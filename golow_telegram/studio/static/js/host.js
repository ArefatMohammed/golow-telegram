/* host.html: the AI live host. Watches the on-air auction, asks the studio server for a spoken line at each moment
 * (start, new bids, time marks, closing, result, a viewer's question, quiet gaps), then speaks it with lip sync and
 * captions. Claude and the voice keys stay on the server (studio/host.py); this page only sends the moment.
 *
 * Only one host source speaks per browser engine (OBS shares one): the oldest open one is the speaker, any other
 * stands by and mirrors the captions silently, like the panel's preview. The panel controls it over the bus:
 *   host:cmd   { action: settings|pause|resume|skip|stop|say|rewrite|chat|gift|follow|approve|drop|ping, ... }
 * and it reports back with host:state (and "evt" lines for the panel's activity log).
 *
 * Layout: ?side=left|right|center &size=440 &bottom= &edge= &captions=0 &look=cartoon &flip=1 &textflip=1 &debug=1
 * Character: ?character=selam|abel|hana|meron|golo pins one; otherwise the panel's choice (host:cmd character).
 */
(function () {
  "use strict";
  var G = window.Golow, U = G.util, T = window.GolowText, Bus = window.GolowBus;
  var cfg = (G.config && G.config.host) || { character: "selam", language: "am", brain: "", voices: { am: "browser", en: "browser" }, characters: [] };
  var Art = window.GolowHostArt;
  var CHARS = {};
  (cfg.characters || []).forEach(function (c) { CHARS[c.id] = c; });
  if (!CHARS.selam) CHARS.selam = { id: "selam", name: "Selam", look: "photo", gender: "female", pitch: 1.1, rate: 1.03, accent: "#f5b81c", photo: "img/host.webp", mouth: [46.3, 45.7, 12.6] };
  var q = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };
  var preview = G.isPreview;

  // ---------- behaviour (from the prototype's defaults) ----------
  var B = { minChatGap: 12000, idleGap: 35000, bidGap: 25000, thanksGap: 20000, maxQueue: 4, chatFresh: 45000 };
  var PRIORITY = { manual: 10, rewrite: 10, finalized: 9, closed: 8, cancelled: 8, timer: 7, almost: 7, started: 7, gift: 5, bids: 4, follow: 3, chat: 3, idle: 1 };
  var MARKS = [1800, 600, 300, 120, 60, 30, 10];
  var BLOCK = [/https?:\/\//i, /www\./i, /\b\d{9,}\b/, /(\+?251|\b0[79])\d{8}/];
  var ETHIOPIC = /[ሀ-፿]/;
  var IDLE_TOPICS = 6; // the topics themselves live on the server

  // ---------- layout ----------
  var stage = $("stage");
  stage.className = ["left", "right", "center"].indexOf(q.get("side")) >= 0 ? q.get("side") : "left";
  function px(name) { var v = Number(q.get(name)); return q.has(name) && v >= 0 && v < 4000 ? v + "px" : null; }
  if (px("size")) document.documentElement.style.setProperty("--size", px("size"));
  if (px("bottom")) stage.style.setProperty("--bottom", px("bottom"));
  if (px("edge")) stage.style.setProperty("--edge", px("edge"));
  if (q.get("captions") === "0") document.body.classList.add("nocaptions");
  var CARTOON = q.get("look") === "cartoon", PHOTO = !CARTOON;
  var selamCartoon = $("avatar").innerHTML;
  if (q.get("flip") === "1") ["avatar", "photo"].forEach(function (id) { $(id).style.scale = "-1 1"; });
  if (q.get("textflip") === "1") ["caption", "badge", "status"].forEach(function (id) { $(id).style.scale = "-1 1"; });
  $("badgeText").textContent = T.host.badge;
  $("unlock").textContent = T.host.unlock;
  var DEBUG = q.get("debug") === "1";
  function debug(t) { if (DEBUG) { $("status").textContent = t; console.log("[host]", t); } }

  // ---------- character (look, name, voice) ----------
  var avatar, caption = $("caption"), capText = $("capText");
  var mouthOpen, mouthClip, lowerLip, lids, jaw = $("jaw"), gap = $("gap");
  var level = 0, target = 0, fakeTalk = false, speakingId = null;
  var pinnedChar = CHARS[q.get("character")] ? q.get("character") : null;
  var char = CHARS.selam;

  /** Shows a character: its AI-generated photo (Selam's cartoon with ?look=cartoon) or the drawn GOLO robot. */
  function applyCharacter(id) {
    var c = CHARS[pinnedChar || id] || CHARS[cfg.character] || CHARS.selam;
    var talking = avatar && avatar.classList.contains("talking");
    char = c;
    PHOTO = c.look === "photo" && !(CARTOON && c.id === "selam");
    var svg = c.look === "photo" ? selamCartoon : (Art && Art.svg(c.look, c.accent)) || selamCartoon;
    $("avatar").innerHTML = svg;
    if (c.look === "photo" && c.photo) {
      var ph = $("photo");
      ph.querySelectorAll("img").forEach(function (img) { if (img.getAttribute("src") !== c.photo) img.setAttribute("src", c.photo); });
      var m = c.mouth || [46.3, 45.7, 12.6];
      ph.style.setProperty("--mx", m[0] + "%"); ph.style.setProperty("--my", m[1] + "%"); ph.style.setProperty("--gw", m[2] + "%");
    }
    document.body.classList.toggle("photo", PHOTO);
    document.body.setAttribute("data-character", c.id);
    avatar = PHOTO ? $("photo") : $("avatar");
    ["photo", "avatar"].forEach(function (x) { $(x).classList.remove("talking"); });
    if (talking) avatar.classList.add("talking");
    mouthOpen = $("mouthOpen"); mouthClip = $("mouthClipShape"); lowerLip = $("lowerLip"); lids = $("lids");
    document.documentElement.style.setProperty("--gold", c.accent || "#f5b81c");
    document.documentElement.style.setProperty("--gold2", c.id === "selam" ? "#ffd766" : c.accent || "#ffd766");
    $("capName").textContent = c.name + " · AI";
  }

  // ---------- mouth + blink ----------
  var ctx = null, analyser = null, buf = null, audioEl = null, plainAudio = null;

  function setMouth(v) {
    if (PHOTO) { jaw.style.transform = "translateY(" + (v * 1.1).toFixed(2) + "%)"; gap.style.height = (v * 1.5).toFixed(2) + "%"; return; }
    if (!mouthOpen) return;
    var ry = 2 + v * 15;
    mouthOpen.setAttribute("ry", ry); mouthClip.setAttribute("ry", ry);
    mouthOpen.setAttribute("cy", 4 + v * 6); mouthClip.setAttribute("cy", 4 + v * 6);
    lowerLip.setAttribute("transform", "translate(0 " + v * 13 + ")");
  }
  function frame(t) {
    if (analyser && !fakeTalk) {
      analyser.getByteTimeDomainData(buf);
      var sum = 0;
      for (var i = 0; i < buf.length; i++) { var d = (buf[i] - 128) / 128; sum += d * d; }
      target = Math.min(1, Math.sqrt(sum / buf.length) * 5.5);
    }
    if (fakeTalk) target = Math.max(0, Math.sin(t / 70) * 0.5 + Math.sin(t / 37) * 0.35 + 0.25);
    if (speakingId == null) target = 0;
    level += (target - level) * 0.45;
    setMouth(level);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  (function blink() {
    var l = lids;
    if (l) { l.setAttribute("opacity", 1); setTimeout(function () { l.setAttribute("opacity", 0); }, 120); }
    setTimeout(blink, 2500 + Math.random() * 3500);
  })();

  // ---------- audio ----------
  function ensureAudio() {
    if (ctx) return;
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    ctx = new C();
    audioEl = new Audio();
    var src = ctx.createMediaElementSource(audioEl);
    analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
    buf = new Uint8Array(analyser.fftSize);
    src.connect(analyser); analyser.connect(ctx.destination);
    // OBS plays audio without a click; a normal browser tab needs one.
    if (ctx.state === "suspended" && !window.obsstudio && !preview) $("unlock").classList.add("show");
  }
  $("unlock").addEventListener("click", function () {
    if (ctx) ctx.resume();
    try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) { /* no speech */ }
    $("unlock").classList.remove("show");
  });
  function contextRunning() {
    if (!ctx) return Promise.resolve(false);
    return Promise.race([ctx.resume().catch(function () {}), new Promise(function (r) { setTimeout(r, 400); })]).then(function () { return ctx.state === "running"; });
  }

  function showCaption(text, ms) {
    var words = text.split(/\s+/);
    capText.innerHTML = "";
    words.forEach(function (w, i) {
      var s = document.createElement("span"); s.className = "w"; s.textContent = w;
      capText.appendChild(s); if (i < words.length - 1) capText.appendChild(document.createTextNode(" "));
    });
    caption.classList.add("show");
    var per = Math.max(120, ms / Math.max(1, words.length));
    capText.querySelectorAll(".w").forEach(function (s, i) { setTimeout(function () { s.classList.add("on"); }, i * per); });
  }
  function hideCaption() { setTimeout(function () { if (speakingId == null) caption.classList.remove("show"); }, 1800); }

  function finish(id) {
    if (speakingId == null || speakingId !== id) return;
    speakingId = null; fakeTalk = false;
    avatar.classList.remove("talking");
    hideCaption();
    onDone(id);
  }
  function stopAudio() {
    if (audioEl) { audioEl.pause(); audioEl.removeAttribute("src"); }
    if (plainAudio) { plainAudio.pause(); plainAudio = null; }
    try { speechSynthesis.cancel(); } catch (e) { /* no speech */ }
    if (speakingId != null) finish(speakingId);
  }

  function pickVoice(lang) {
    var voices = [];
    try { voices = speechSynthesis.getVoices(); } catch (e) { return null; }
    var want = lang === "am" ? /^am/i : /^en/i;
    var pool = voices.filter(function (v) { return want.test(v.lang); });
    var female = /female|samantha|zira|aria|jenny|ava|susan|karen|moira|tessa|mekdes/i, male = /(^|\W)male|guy|david|mark|daniel|alex|andrew|fred|ameha|george|ryan/i;
    var like = char.gender === "female" ? female : male;
    return pool.filter(function (v) { return like.test(v.name) && !(char.gender !== "female" && /female/i.test(v.name)); })[0] || pool[0] || null;
  }

  /** Plays a line: the server's clip through WebAudio (mouth follows the sound), else the browser's voice. */
  function say(line, voice) {
    stopAudio();
    speakingId = line.id;
    avatar.classList.add("talking");
    ensureAudio();
    if (!voice || !voice.audio) { speakBrowser(line, (voice && voice.lang) || (ETHIOPIC.test(line.text) ? "am" : "en")); return; }
    contextRunning().then(function (useCtx) {
      if (speakingId !== line.id) return;
      var el = useCtx ? audioEl : (plainAudio = new Audio());
      if (!useCtx) fakeTalk = true;
      el.src = voice.audio;
      el.onloadedmetadata = function () { showCaption(line.text, (el.duration || 4) * 1000); };
      el.onended = function () { finish(line.id); };
      el.onerror = function () { debug("audio error"); finish(line.id); };
      el.play().then(function () { debug("playing " + line.id + (useCtx ? " (webaudio)" : " (plain)")); }).catch(function (e) {
        debug("play() blocked: " + e.message);
        if (!window.obsstudio) $("unlock").classList.add("show");
        var est = 1500 + line.text.length * 70;
        showCaption(line.text, est); fakeTalk = true;
        setTimeout(function () { finish(line.id); }, est);
      });
    });
  }

  // OBS can't capture speechSynthesis through the source: set a cloud voice on the server for streams.
  function speakBrowser(line, lang) {
    var est = 1500 + line.text.length * 70;
    showCaption(line.text, est);
    fakeTalk = true;
    var v = pickVoice(lang);
    if (!v && lang === "am") { setTimeout(function () { finish(line.id); }, est); return; } // no Amharic voice: captions only
    try {
      var u = new SpeechSynthesisUtterance(line.text);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lang === "am" ? "am-ET" : "en-US";
      u.rate = char.rate || 1; u.pitch = char.pitch || 1;
      u.onend = function () { finish(line.id); };
      u.onerror = function () { setTimeout(function () { finish(line.id); }, est); };
      speechSynthesis.speak(u);
    } catch (e) { setTimeout(function () { finish(line.id); }, est); }
  }
  try { speechSynthesis.getVoices(); } catch (e) { /* no speech */ }

  // ---------- silent mirror (preview iframe, or a second source on standby) ----------
  var mirrorTimer = null;
  function mirror(d) {
    if (leader()) return;
    clearTimeout(mirrorTimer);
    if (!d || !d.text) { speakingId = null; fakeTalk = false; avatar.classList.remove("talking"); hideCaption(); return; }
    var est = 1500 + d.text.length * 70;
    speakingId = -1; fakeTalk = true; avatar.classList.add("talking");
    showCaption(d.text, est);
    mirrorTimer = setTimeout(function () { mirror(null); }, est + 4000);
  }
  Bus.on("host:say", mirror);
  Bus.on("host:quiet", function () { mirror(null); });

  // ---------- one speaker per browser engine ----------
  var since = Date.now(), others = {};
  Bus.on("host:beat", function (d) { if (d.id && d.id !== Bus.id) others[d.id] = { since: d.since, at: Date.now() }; });
  function leader() {
    if (preview) return false;
    var now = Date.now();
    return !Object.keys(others).some(function (id) {
      var o = others[id];
      return now - o.at < 6000 && (o.since < since || (o.since === since && id < Bus.id));
    });
  }
  if (!preview) setInterval(function () { Bus.send("host:beat", { id: Bus.id, since: since }); }, 2000);

  // ---------- state ----------
  var saved = {};
  try { saved = JSON.parse(G.lsGet("golow.host") || "{}") || {}; } catch (e) { saved = {}; }
  var S = {
    settings: { enabled: !!saved.enabled, reply: saved.reply !== false, approval: !!saved.approval, idle: saved.idle !== false,
                character: CHARS[saved.character] ? saved.character : cfg.character || "selam" },
    paused: false, queue: [], speaking: null, recent: [], chat: [],
    auctionId: null, a: null, fired: {}, startedFor: null, almostFor: null,
    lastSpoke: Date.now(), lastChat: 0, lastBids: 0, lastThanks: 0, langToggle: 0, idleIdx: 0, keyOk: true
  };
  var nextId = 1;
  applyCharacter(S.settings.character);

  function log(kind, text) { if (leader()) Bus.send("evt", { kind: kind, text: text }); }
  function report() {
    if (!leader()) return;
    Bus.send("host:state", {
      id: Bus.id, settings: S.settings, paused: S.paused, keyOk: S.keyOk, auctionId: S.auctionId, character: char.id, pinned: !!pinnedChar,
      speaking: S.speaking ? { id: S.speaking.id, text: S.speaking.text } : null,
      queue: S.queue.map(function (l) { return { id: l.id, text: l.text, trigger: l.trigger, ok: l.ok }; })
    });
  }
  setInterval(function () {
    report();
    document.body.classList.toggle("standby", !preview && !leader());
    if (!preview && !leader() && !DEBUG) $("status").textContent = T.host.standby;
    else if ($("status").textContent === T.host.standby) $("status").textContent = "";
  }, 2000);

  // ---------- server calls ----------
  function post(path, body) {
    var headers = { "Content-Type": "application/json" };
    if (G.key) headers["X-Studio-Key"] = G.key;
    return fetch(path, { method: "POST", headers: headers, credentials: "same-origin", cache: "no-store", body: JSON.stringify(body) }).then(function (r) {
      if (r.status === 401) { S.keyOk = false; $("status").textContent = T.host.badKey; }
      return r.json().catch(function () { return {}; }).then(function (b) {
        if (!r.ok) throw new Error(b.error || "HTTP " + r.status);
        S.keyOk = true;
        return b;
      });
    });
  }

  function secondsLeft() {
    var a = S.a;
    if (!a || !a.endsAt) return null;
    var ms = Date.parse(a.endsAt) - U.now();
    return isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : null;
  }
  function auctionFacts() {
    var a = S.a || {};
    return {
      title: a.title, status: a.status, outcome: a.outcome, currency: a.currency, activeBidCount: a.activeBidCount,
      targetBidCount: a.targetBidCount, tenderFeeAmount: a.tenderFeeAmount, retailPrice: a.retailPrice, secondsLeft: secondsLeft(),
      winner: a.winner ? { maskedBidder: a.winner.maskedBidder, amount: a.winner.amount } : null
    };
  }
  function nextLang(text) {
    if (cfg.language === "am" || cfg.language === "en") return cfg.language;
    if (text) return ETHIOPIC.test(text) ? "am" : "en";
    return S.langToggle++ % 2 === 0 ? "am" : "en";
  }

  /** Asks the server for a line (or takes the host's exact words) and queues it by priority. */
  function produce(trigger, data, opts) {
    data = data || {};
    var exact = trigger === "manual";
    var get = exact ? Promise.resolve({ text: data.text }) :
      post("host/line", { trigger: trigger, data: data, auction: auctionFacts(), recent: S.recent.slice(-5), lang: nextLang(data.text), character: char.id });
    return get.then(function (r) {
      if (!r || !r.text) { if (r && r.skipped) log("host", "Skipped a comment (" + r.skipped + ")"); return; }
      var manual = exact || trigger === "rewrite" || (opts && opts.manual);
      var line = { id: nextId++, text: r.text, trigger: trigger, priority: PRIORITY[trigger] || 2, ok: manual || !S.settings.approval, source: r.source };
      S.queue.push(line);
      S.queue.sort(function (x, y) { return y.priority - x.priority || x.id - y.id; });
      while (S.queue.length > B.maxQueue) S.queue.pop();
      if (!line.ok) log("host", "Waiting for approval: " + line.text);
      report(); pump();
    }).catch(function (e) { log("error", "AI host (" + trigger + "): " + e.message); });
  }

  var doneTimer = null;
  function pump() {
    if (S.speaking || S.paused || !leader()) return;
    var i = -1;
    for (var k = 0; k < S.queue.length; k++) if (S.queue[k].ok) { i = k; break; }
    if (i < 0) return;
    var line = S.queue.splice(i, 1)[0];
    S.speaking = line; report();
    post("host/tts", { text: line.text, character: char.id }).catch(function (e) { log("error", "AI host voice: " + e.message); return null; }).then(function (voice) {
      if (S.speaking !== line) return;
      if (voice && voice.error) log("error", "AI host voice: " + voice.error + " (browser voice instead)");
      log("host", char.name + ": " + line.text);
      Bus.send("host:say", { text: line.text });
      say(line, voice);
      clearTimeout(doneTimer);
      doneTimer = setTimeout(function () { finish(line.id); }, Math.min(45000, 10000 + line.text.length * 90));
    });
  }
  function onDone(id) {
    if (!S.speaking || S.speaking.id !== id) return;
    clearTimeout(doneTimer);
    S.recent.push(S.speaking.text); if (S.recent.length > 10) S.recent.shift();
    S.speaking = null; S.lastSpoke = Date.now();
    Bus.send("host:quiet", {});
    report();
    setTimeout(pump, 700);
  }

  // ---------- auction ----------
  function auto() { return leader() && S.settings.enabled && !S.paused; }

  function setAuction(a) {
    var prev = S.a;
    S.a = a;
    if (!prev || prev.id !== a.id) {
      if (U.isLive(a) && S.startedFor !== a.id && auto()) { S.startedFor = a.id; S.fired = {}; produce("started"); }
      return;
    }
    if ((a.activeBidCount || 0) > (prev.activeBidCount || 0)) onBids(a.activeBidCount, a.activeBidCount - (prev.activeBidCount || 0));
    var wasLive = U.isLive(prev), live = U.isLive(a);
    if (!wasLive && live) { S.fired = {}; if (auto()) { S.startedFor = a.id; produce("started"); } }
    if (wasLive && !live) {
      log("auction", "On-air auction " + (U.isCancelled(a) ? "cancelled" : U.isFinished(a) ? "finalized" : "closed"));
      if (U.isCancelled(a)) { S.queue = []; if (auto()) produce("cancelled"); }
      else { S.queue = S.queue.filter(function (l) { return l.priority >= 7; }); if (auto()) produce("closed"); }
    }
    if (!U.isFinished(prev) && U.isFinished(a) && !U.isCancelled(a)) {
      // Give the "closed" line a head start when both arrive in one poll.
      setTimeout(function () { S.queue = S.queue.filter(function (l) { return l.trigger === "closed"; }); if (auto()) produce("finalized"); }, wasLive ? 4000 : 0);
    }
  }

  function onBids(count, added) {
    if (!auto()) return;
    var a = S.a;
    if (a && a.targetBidCount) {
      var left = a.targetBidCount - count;
      if (left > 0 && left <= 10 && S.almostFor !== a.id) { S.almostFor = a.id; produce("almost"); return; }
    }
    if (Date.now() - S.lastBids > B.bidGap && S.queue.length < 2) { S.lastBids = Date.now(); produce("bids", { added: added }); }
  }

  function checkTimers() {
    var a = S.a;
    if (!a || !U.isLive(a) || a.targetBidCount || !auto()) return;
    var left = secondsLeft();
    if (left == null) return;
    for (var i = 0; i < MARKS.length; i++) {
      var mark = MARKS[i];
      if (left <= mark && left > mark - 8 && !S.fired[mark]) { S.fired[mark] = true; produce("timer", { seconds: mark }); break; }
      if (left <= mark - 8) S.fired[mark] = true;
    }
  }

  function refetch() {
    var id = S.auctionId;
    if (!id) return;
    G.getAuction(id).then(function (a) { if (S.auctionId === id && a) setAuction(a); }).catch(function (e) { debug("auction: " + e.message); });
  }
  function load(id) {
    if (S.auctionId && S.auctionId !== id) G.live.leaveAuction(S.auctionId);
    S.auctionId = id; S.a = null; S.fired = {}; S.queue = S.queue.filter(function (l) { return l.trigger === "manual" || l.trigger === "rewrite"; });
    if (id) { G.live.joinAuction(id); refetch(); }
    report();
  }
  G.live.on(function (type, p) {
    if (type === "reconnected") return refetch();
    if (!p || Number(p.auctionId) !== Number(S.auctionId)) return;
    if (type === "bidCountChanged" && S.a) { var a = Object.assign({}, S.a, { activeBidCount: Number(p.activeBidCount) || 0 }); setAuction(a); }
    else refetch();
  });
  var poll = null;
  G.live.onStatus(function (s) { clearInterval(poll); poll = setInterval(refetch, s === "live" ? 30000 : 5000); });

  // ---------- viewers (typed into the panel from the platform's chat) ----------
  function onViewer(v) {
    if (v.kind === "chat") {
      var text = String(v.text || "").trim();
      log("chat", (v.user || "Viewer") + ": " + text);
      if (!text || text.length > 200 || BLOCK.some(function (r) { return r.test(text); })) return log("host", "Comment not read out (link or phone number)");
      S.chat.push({ user: v.user, text: text, at: Date.now(), now: !!v.now });
      if (S.chat.length > 20) S.chat.shift();
      if (v.now) maybeChat(true);
    } else {
      log("chat", (v.user || "Viewer") + (v.kind === "gift" ? " sent " + (v.count || 1) + "× " + (v.gift || "gift") : " followed"));
      if (v.now || (Date.now() - S.lastThanks > B.thanksGap && S.queue.length < 2)) { S.lastThanks = Date.now(); produce(v.kind, v, { manual: !!v.now }); }
    }
  }
  function maybeChat(force) {
    if (!force && (!auto() || !S.settings.reply || S.queue.length >= 2 || Date.now() - S.lastChat < B.minChatGap)) return;
    var fresh = S.chat.filter(function (c) { return Date.now() - c.at < B.chatFresh; });
    if (!fresh.length) return;
    function score(c) { return (c.now ? 10 : 0) + (/\?|how|what|when|where|can|real|ምን|እንዴት|ስንት|መቼ|የት/i.test(c.text) ? 2 : 0) + c.at / 1e13; }
    var best = fresh.sort(function (x, y) { return score(y) - score(x); })[0];
    S.chat = S.chat.filter(function (c) { return c !== best; });
    S.lastChat = Date.now();
    produce("chat", { user: best.user, text: best.text }, { manual: best.now });
  }
  function maybeIdle() {
    if (!auto() || !S.settings.idle || S.speaking || S.queue.length) return;
    if (Date.now() - S.lastSpoke < B.idleGap) return;
    S.lastSpoke = Date.now();
    produce("idle", { topic: S.idleIdx++ % IDLE_TOPICS });
  }

  // ---------- panel commands ----------
  Bus.on("switch", function (d) { load(Number(d.auctionId) || null); });
  Bus.on("host:cmd", function (d) {
    // Every source (the panel preview too) shows the chosen character; only the speaker acts on the rest.
    if (!leader()) {
      var want = d.action === "character" ? d.id : d.action === "settings" ? d.character : null;
      if (CHARS[want] && want !== char.id) { S.settings.character = want; applyCharacter(want); }
      return;
    }
    var a = d.action;
    if (a === "settings") {
      ["enabled", "reply", "approval", "idle"].forEach(function (k) { if (typeof d[k] === "boolean") S.settings[k] = d[k]; });
      if (CHARS[d.character] && d.character !== S.settings.character) { S.settings.character = d.character; applyCharacter(d.character); }
      G.lsSet("golow.host", JSON.stringify(S.settings));
      if (!S.settings.approval) S.queue.forEach(function (l) { l.ok = true; });
      if (S.settings.enabled && S.a && U.isLive(S.a) && S.startedFor !== S.a.id && !S.paused) { S.startedFor = S.a.id; produce("started"); }
      pump();
    } else if (a === "character" && CHARS[d.id]) {
      S.settings.character = d.id; G.lsSet("golow.host", JSON.stringify(S.settings));
      applyCharacter(d.id); log("host", "AI host is now " + char.name + (pinnedChar ? " (this source is pinned with ?character=)" : ""));
    } else if (a === "pause") { S.paused = true; }
    else if (a === "resume") { S.paused = false; S.lastSpoke = Date.now(); pump(); }
    else if (a === "skip") { stopAudio(); }
    else if (a === "stop") { S.paused = true; S.queue = []; stopAudio(); log("error", "AI host: emergency stop"); }
    else if (a === "say" && d.text) produce("manual", { text: String(d.text).slice(0, 400) });
    else if (a === "rewrite" && d.text) produce("rewrite", { text: String(d.text).slice(0, 200) });
    else if (a === "chat" || a === "gift" || a === "follow") onViewer({ kind: a, user: d.user, text: d.text, gift: d.gift, count: d.count, now: !!d.now });
    else if (a === "approve") { S.queue.forEach(function (l) { if (l.id === d.id) l.ok = true; }); pump(); }
    else if (a === "drop") { S.queue = S.queue.filter(function (l) { return l.id !== d.id; }); }
    report();
  });

  // ---------- start ----------
  document.addEventListener("click", function () { ensureAudio(); if (ctx) ctx.resume(); });
  if (!preview) ensureAudio();
  setInterval(checkTimers, 1000);
  setInterval(maybeChat, 2000);
  setInterval(maybeIdle, 3000);
  load(Number(q.get("auction")) || Number(G.lsGet("golow.onair")) || null);
  setTimeout(report, 300);
})();
