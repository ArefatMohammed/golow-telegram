/* index.html: the "AI host" card. The host itself runs in its own OBS source (host.html); this card only sends it
 * commands on the bus (host:cmd) and shows what it reports (host:state). */
(function () {
  "use strict";
  var G = window.Golow, U = G.util, Bus = window.GolowBus;
  var esc = U.esc;
  var $ = function (id) { return document.getElementById(id); };
  var host = (G.config && G.config.host) || {};
  var state = null, lastBeat = 0;

  var VOICE = { addis: "Addis AI", azure: "Azure", browser: "browser voice (not captured by OBS)" };
  var CHARS = host.characters || [];
  var LOOK = { selam: "traditional dress", abel: "presenter in a suit", hana: "natural hair, friendly", meron: "news anchor", golo: "robot mascot (drawn)" };
  function charName(id) { var c = CHARS.filter(function (x) { return x.id === id; })[0]; return c ? c.name : id; }
  function heading(id) { $("hostName").textContent = charName(id) + " · " + ({ am: "Amharic", en: "English", mix: "Amharic + English" }[host.language] || ""); }
  $("hostInfo").textContent = "Voice: Amharic " + (VOICE[(host.voices || {}).am] || "—") + ", English " + (VOICE[(host.voices || {}).en] || "—");
  $("hBrain").textContent = host.brain || "—";
  $("hBrain").title = "Set HOST_BRAIN (claude, addis or templates) and the API keys on the server. A failed AI call falls back to the next one, then to the templates.";
  $("hChar").innerHTML = CHARS.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + " — " + esc(LOOK[c.id] || c.look) + "</option>"; }).join("");

  function cmd(action, data) { Bus.send("host:cmd", Object.assign({ action: action }, data || {})); }
  function log(text) { Bus.send("evt", { kind: "host", text: text }); }

  // Settings are kept in this browser (the host source reads them when it starts) and sent to a running host.
  var settings = { enabled: false, reply: true, approval: false, idle: true, character: host.character || "selam" };
  try { Object.assign(settings, JSON.parse(G.lsGet("golow.host") || "{}") || {}); } catch (e) { /* defaults */ }
  if (!CHARS.some(function (c) { return c.id === settings.character; })) settings.character = host.character || "selam";
  $("hChar").value = settings.character; heading(settings.character);
  $("hChar").addEventListener("change", function () {
    settings.character = this.value; G.lsSet("golow.host", JSON.stringify(settings));
    heading(settings.character);
    cmd("character", { id: settings.character });
    log("AI host character: " + charName(settings.character));
  });
  var SW = { hEnabled: "enabled", hReply: "reply", hIdle: "idle", hApproval: "approval" };
  var LABEL = { enabled: "AI host talks", reply: "Answer comments", idle: "Talk in quiet moments", approval: "Approve each line" };
  function setOn(id, on) { $(id).classList.toggle("on", on); $(id).setAttribute("aria-checked", on ? "true" : "false"); }
  Object.keys(SW).forEach(function (id) {
    setOn(id, !!settings[SW[id]]);
    $(id).addEventListener("click", function () {
      var k = SW[id];
      settings[k] = !settings[k]; setOn(id, settings[k]);
      G.lsSet("golow.host", JSON.stringify(settings));
      cmd("settings", settings);
      log(LABEL[k] + ": " + (settings[k] ? "on" : "off"));
    });
  });

  $("hPause").addEventListener("click", function () { var p = state && state.paused; cmd(p ? "resume" : "pause"); log(p ? "AI host resumed" : "AI host paused"); });
  $("hSkip").addEventListener("click", function () { cmd("skip"); });
  $("hStop").addEventListener("click", function () { cmd("stop"); });
  function sayBox(action) {
    var t = $("hSay").value.trim();
    if (!t) return;
    cmd(action, { text: t }); $("hSay").value = "";
  }
  $("hExact").addEventListener("click", function () { sayBox("say"); });
  $("hRewrite").addEventListener("click", function () { sayBox("rewrite"); });
  function viewer(action, now) {
    var user = $("hUser").value.trim() || "Viewer", text = $("hComment").value.trim();
    if (action === "chat" && !text) return;
    cmd(action, { user: user, text: text, gift: text || "gift", count: 1, now: now });
    $("hComment").value = "";
  }
  $("hAnswer").addEventListener("click", function () { viewer("chat", true); });
  $("hQueueChat").addEventListener("click", function () { viewer("chat", false); });
  $("hComment").addEventListener("keydown", function (e) { if (e.key === "Enter") viewer("chat", false); });
  $("hGift").addEventListener("click", function () { viewer("gift", true); });
  $("hFollow").addEventListener("click", function () { viewer("follow", true); });
  $("hQueue").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-act]"); if (!b) return;
    cmd(b.getAttribute("data-act"), { id: Number(b.getAttribute("data-id")) });
  });

  Bus.on("host:state", function (d) { state = d; lastBeat = Date.now(); render(); });

  function render() {
    var alive = Date.now() - lastBeat < 7000 && state;
    if (alive && state.pinned && state.character !== settings.character) $("hBrain").title = "The running source is pinned to " + charName(state.character) + " by ?character= in its link.";
    var pill = $("hostPill");
    pill.className = "chip " + (!alive ? "" : !state.keyOk ? "bad" : state.paused ? "warn" : state.settings.enabled ? "ok" : "");
    pill.textContent = !alive ? "AI host off" : state.paused ? "AI host paused" : state.settings.enabled ? "AI host on" : "AI host idle";
    pill.title = !alive ? "No AI host source has reported in the last 7 s: add the AI host link in OBS" : !state.keyOk ? "Its scene link has expired: copy a fresh one" : "";
    $("hPause").textContent = alive && state.paused ? "Resume" : "Pause";
    var now = $("hNow");
    now.classList.toggle("idle", !(alive && state.speaking));
    now.textContent = !alive ? "No AI host source running. Add the “AI host” link below to OBS (or open it in a tab)." :
      state.speaking ? "🎙 " + state.speaking.text : state.paused ? "Paused" : "Not speaking";
    var queue = alive ? state.queue : [];
    $("hQueue").innerHTML = queue.map(function (l) {
      return '<li class="' + (l.ok ? "" : "wait") + '"><span>' + esc(l.text) + "</span>" +
        (l.ok ? "" : '<button type="button" class="primary" data-act="approve" data-id="' + l.id + '">Approve</button>') +
        '<button type="button" data-act="drop" data-id="' + l.id + '">Drop</button></li>';
    }).join("");
  }
  setInterval(render, 1000);
  render();
  // A host source that started before this panel learns the panel's settings.
  setTimeout(function () { cmd("settings", settings); }, 800);
})();
