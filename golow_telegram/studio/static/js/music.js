/* window.GolowMusic: background music for the overlay, made live in the browser (no audio files, nothing to license),
 * or the host's own track in sounds/music.mp3 ("My track"). It plays inside the OBS source, so OBS captures it with
 * "Control audio via OBS", and it ducks while the AI host speaks (host:say / host:quiet on the bus).
 *
 * Styles: lounge (soft keys), upbeat (dance beat), ethio (Ethiopian tizita scale over a 6/8 kebero groove),
 * suspense (pulse and ticks for the last minutes), track (sounds/music.mp3), off.
 * Panel: Bus "music" { style, volume }. Link: ?music=<style> pins a source; ?music=off silences it.
 * Only one overlay per OBS plays (the oldest one), so several scenes don't stack the music.
 */
(function () {
  "use strict";
  var Bus = window.GolowBus;
  var params = new URLSearchParams(location.search);
  var preview = params.get("role") === "preview";
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }

  var STYLES = ["off", "lounge", "upbeat", "ethio", "suspense", "track"];
  var saved = {};
  try { saved = JSON.parse(lsGet("golow.music") || "{}") || {}; } catch (e) { saved = {}; }
  var pinned = STYLES.indexOf(params.get("music")) >= 0 ? params.get("music") : null;
  var state = { style: pinned || (STYLES.indexOf(saved.style) >= 0 ? saved.style : "off"), volume: saved.volume >= 0 && saved.volume <= 1 ? saved.volume : 0.5 };

  var ctx = null, comp = null, master = null, musicGain = null, noiseBuf = null, timer = null, nextTime = 0, step = 0, duck = 1, trackEl = null, trackSrc = null;
  var running = false;

  function ac() {
    if (ctx) return ctx;
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 3;
    master = ctx.createGain(); musicGain = ctx.createGain();
    musicGain.connect(master); master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    applyGain(true);
    return ctx;
  }
  function applyGain(now) {
    if (!master) return;
    var v = state.volume * 0.9 * duck;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(v, ctx.currentTime, now ? 0.01 : 0.25);
  }

  // ---------- instruments ----------
  function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  function osc(type, freq, t, a, peak, dec, filter) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    env(g, t, a, peak, dec);
    if (filter) { var f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = filter; o.connect(f); f.connect(g); } else o.connect(g);
    g.connect(musicGain); o.start(t); o.stop(t + a + dec + 0.05);
    return o;
  }
  function noise(t, type, freq, peak, dec) {
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
    env(g, t, 0.002, peak, dec);
    s.connect(f); f.connect(g); g.connect(musicGain); s.start(t); s.stop(t + dec + 0.05);
  }
  function kick(t, peak) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    env(g, t, 0.003, peak || 0.9, 0.32);
    o.connect(g); g.connect(musicGain); o.start(t); o.stop(t + 0.4);
  }
  function hat(t, peak) { noise(t, "highpass", 8000, peak || 0.12, 0.05); }
  function clap(t, peak) { noise(t, "bandpass", 1500, peak || 0.4, 0.14); }
  function kebero(t, low) {
    // Ethiopian kebero: a deep thump (low) or a dry slap.
    if (low) { var o = osc("sine", 95, t, 0.004, 0.7, 0.28); o.frequency.exponentialRampToValueAtTime(60, t + 0.2); }
    else { osc("triangle", 260, t, 0.002, 0.25, 0.08); noise(t, "bandpass", 2400, 0.18, 0.06); }
  }
  function keys(freq, t, dur, peak) {
    osc("triangle", freq, t, 0.01, peak || 0.16, dur, 2400);
    osc("sine", freq * 2, t, 0.01, (peak || 0.16) * 0.35, dur * 0.6);
  }
  function pad(freqs, t, dur) {
    freqs.forEach(function (f) {
      [-6, 6].forEach(function (cents) {
        var o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
        o.type = "sawtooth"; o.frequency.value = f; o.detune.value = cents;
        lp.type = "lowpass"; lp.frequency.value = 900;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.028, t + dur * 0.35);
        g.gain.linearRampToValueAtTime(0.0001, t + dur);
        o.connect(lp); lp.connect(g); g.connect(musicGain); o.start(t); o.stop(t + dur + 0.05);
      });
    });
  }
  function bass(freq, t, dur, peak) { osc("sawtooth", freq, t, 0.01, peak || 0.22, dur, 380); }
  function hz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  // ---------- styles: per step (sixteenth notes; ethio uses 12 eighth-note triplets per bar) ----------
  var CHORDS = {
    lounge: [[57, 60, 64, 67], [53, 57, 60, 64], [50, 53, 57, 60], [55, 59, 62, 65]],   // Am7 Fmaj7 Dm7 G7
    upbeat: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]]                 // C Am F G
  };
  var TIZITA = [0, 2, 4, 7, 9]; // Ethiopian tizita (major pentatonic) on C
  var ETHIO_RIFF = [12, 9, 7, 9, 12, 14, 12, 9, 7, 4, 7, 9];
  var STYLE = {
    lounge: { bpm: 78, steps: 16, play: function (i, bar, t, s) {
      var c = CHORDS.lounge[bar % 4];
      if (i === 0) pad(c, t, s * 16);
      if (i === 0 || i === 6 || i === 10) c.forEach(function (n, k) { keys(hz(n + 12), t + k * 0.012, s * 3, 0.11); });
      if (i % 8 === 0) bass(hz(c[0] - 12), t, s * 6, 0.26);
      if (i % 4 === 2) hat(t, 0.07);
      if (i === 0 || i === 8) kick(t, 0.35);
      if (i === 4 || i === 12) noise(t, "bandpass", 1800, 0.14, 0.1);
    } },
    upbeat: { bpm: 118, steps: 16, play: function (i, bar, t, s) {
      var c = CHORDS.upbeat[bar % 4];
      if (i % 4 === 0) kick(t, 0.85);
      if (i === 4 || i === 12) clap(t, 0.32);
      if (i % 2 === 0) hat(t, i % 4 === 2 ? 0.14 : 0.07);
      if (i % 2 === 1) bass(hz(c[0] - 24 + (i % 4 === 3 ? 12 : 0)), t, s * 0.9, 0.2);
      if (i % 2 === 0) keys(hz(c[(i / 2) % c.length] + 12), t, s * 1.4, 0.06);
      if (i === 0 && bar % 2 === 0) pad(c, t, s * 32);
    } },
    ethio: { bpm: 96, steps: 12, play: function (i, bar, t, s) {
      // 6/8 eskista feel: kebero on 1 and 4, slaps between; a tizita riff on top, drone below.
      if (i === 0 || i === 6) kebero(t, true);
      if (i === 3 || i === 9 || i === 11) kebero(t, false);
      if (i % 3 === 2) hat(t, 0.05);
      var n = ETHIO_RIFF[(i + (bar % 2) * 3) % ETHIO_RIFF.length];
      if (i % 2 === 0) osc("square", hz(60 + n), t, 0.005, 0.045, s * 1.6, 1800);
      if (i === 0) { bass(hz(36), t, s * 10, 0.16); if (bar % 4 === 0) pad([48, 55, 64], t, s * 48); }
      if (i === 6 && bar % 2 === 1) bass(hz(36 + TIZITA[3]), t, s * 5, 0.13);
    } },
    suspense: { bpm: 104, steps: 16, play: function (i, bar, t, s) {
      if (i % 4 === 0) { kick(t, 0.55); osc("sine", hz(36), t, 0.01, 0.2, s * 3); }
      if (i % 2 === 0) osc("square", i % 4 === 0 ? 1760 : 1320, t, 0.001, 0.035, 0.03);
      if (i === 0) pad(bar % 2 ? [50, 53, 57] : [48, 51, 55], t, s * 16);
      if (i === 8) osc("sawtooth", hz(bar % 2 ? 62 : 63), t, 0.3, 0.04, s * 7, 1200);
    } }
  };

  function scheduler() {
    var st = STYLE[state.style];
    if (!st || !ctx) return;
    var s = 60 / st.bpm / (st.steps === 12 ? 3 : 4);
    while (nextTime < ctx.currentTime + 0.25) {
      try { st.play(step % st.steps, Math.floor(step / st.steps), nextTime, s); } catch (e) { /* skip a note */ }
      step++; nextTime += s;
    }
  }

  function stopAll() {
    clearInterval(timer); timer = null; running = false;
    if (trackEl) { trackEl.pause(); }
  }

  function start() {
    stopAll();
    if (preview || state.style === "off" || !leader()) return;
    if (!ac()) return;
    if (ctx.state === "suspended") ctx.resume();
    running = true;
    if (state.style === "track") {
      if (!trackEl) {
        trackEl = new Audio("sounds/music.mp3"); trackEl.loop = true;
        trackSrc = ctx.createMediaElementSource(trackEl); trackSrc.connect(musicGain);
        trackEl.onerror = function () { if (Bus) Bus.send("evt", { kind: "error", text: "Background music: sounds/music.mp3 not found on the server" }); };
      }
      trackEl.play().catch(function () { /* needs a click in a normal tab */ });
      return;
    }
    step = 0; nextTime = ctx.currentTime + 0.1;
    timer = setInterval(scheduler, 60);
    scheduler();
  }

  // ---------- one player per OBS (same idea as the AI host) ----------
  var since = Date.now(), others = {};
  var me = Bus ? Bus.id : "solo";
  function leader() {
    if (preview) return false;
    var now = Date.now();
    return !Object.keys(others).some(function (id) { var o = others[id]; return now - o.at < 6000 && (o.since < since || (o.since === since && id < me)); });
  }
  if (Bus && !preview) {
    Bus.on("music:beat", function (d) { if (d.id && d.id !== me) others[d.id] = { since: d.since, at: Date.now() }; });
    setInterval(function () {
      Bus.send("music:beat", { id: me, since: since });
      var lead = leader();
      if (lead && !running && state.style !== "off") start();
      if (!lead && running) stopAll();
    }, 2000);
  }

  if (Bus) {
    Bus.on("music", function (d) {
      if (typeof d.volume === "number" && d.volume >= 0 && d.volume <= 1) state.volume = d.volume;
      var styleChanged = !pinned && STYLES.indexOf(d.style) >= 0 && d.style !== state.style;
      if (styleChanged) state.style = d.style;
      lsSet("golow.music", JSON.stringify({ style: pinned ? saved.style || "off" : state.style, volume: state.volume }));
      applyGain();
      if (styleChanged || (state.style !== "off" && !running)) start();
    });
    // Duck under the AI host's voice.
    Bus.on("host:say", function () { duck = 0.3; applyGain(); });
    Bus.on("host:quiet", function () { duck = 1; applyGain(); });
  }
  // A normal browser tab needs a click before it may play sound; OBS doesn't.
  document.addEventListener("click", function () { if (ctx && ctx.state === "suspended") ctx.resume(); if (!running) start(); });
  setTimeout(start, 600);

  window.GolowMusic = {
    styles: STYLES,
    state: function () { return { style: state.style, volume: state.volume, playing: running, pinned: !!pinned }; },
    /** The music as a MediaStream (to record a sample or check levels). */
    capture: function () { if (!ac()) return null; var d = ctx.createMediaStreamDestination(); comp.connect(d); return d.stream; }
  };
})();
