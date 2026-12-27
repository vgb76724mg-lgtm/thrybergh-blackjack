// Thrybergh Blackjack — gentle action laps, knocks, deal sounds, card glide + green turn aura (Gavin, 27 Dec 2026, JS47).
// Isolated layer: reads the game view, never changes rules. Every sound here is original Web Audio synthesis.
// Voice laps are swappable: set BJ_LAPS.<name>.src to an original recorded clip to use it instead of the spoken line.
(function () {
  "use strict";
  var KEY = "ubj.laps.v1";
  var LAPS = {
    lastCard: { text: "Last card!", src: null },
    missTurn: { text: "Miss a turn!", src: null },
    pick2: { text: "Two cards", src: null },
    pick4: { text: "Four cards", src: null },
    pick6: { text: "Six up!", src: null },
    pick8: { text: "Ooh, eight up!", src: null },
    blackJack: { text: "Ooh, red Jack?", src: null }
  };
  window.BJ_LAPS = LAPS;
  var DEF = {
    glideMs: 1250, aura: true, laps: true, knock: true, clown: true, deal: true,
    lap_lastCard: true, lap_missTurn: true, lap_pick: true, lap_blackJack: true
  };
  var cfg = Object.assign({}, DEF);
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }
  function clampGlide(v) { v = Number(v); if (!isFinite(v)) v = 1250; return Math.max(1000, Math.min(1500, Math.round(v / 50) * 50)); }
  cfg.glideMs = clampGlide(cfg.glideMs);

  function prefs() {
    try { return JSON.parse(localStorage.getItem("ubj.prefs.v1") || "{}") || {}; } catch (e) { return {}; }
  }
  function level() {
    var p = prefs();
    if (p.sound === false) return 0;
    var v = p.vol == null ? 80 : Number(p.vol);
    return Math.max(0, Math.min(1, v / 100));
  }
  function voiceOn() { var p = prefs(); return p.voice !== false && level() > 0; }

  var AC = null;
  function ac() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
    if (AC && AC.state === "suspended") AC.resume().catch(function () {});
    return AC;
  }
  function env(g, t, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  // Soft audible knock: short low thump with a tiny woody click.
  function softKnock(strength) {
    var c = ac(), lv = level(); if (!c || !lv || !cfg.knock) return;
    var t = c.currentTime, s = strength || 1;
    var o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(95, t + 0.09);
    env(g, t, 0.22 * s * lv, 0.11);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.13);
    var n = c.createBuffer(1, Math.floor(c.sampleRate * 0.03), c.sampleRate), d = n.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    var src = c.createBufferSource(); src.buffer = n;
    var f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1400;
    var ng = c.createGain(); env(ng, t, 0.08 * s * lv, 0.03);
    src.connect(f).connect(ng).connect(c.destination); src.start(t);
  }
  // Short, gentle clown horn: two soft squeezed honks, low level, no harsh edge.
  function clownHorn() {
    var c = ac(), lv = level(); if (!c || !lv || !cfg.clown) return;
    [0, 0.17].forEach(function (off, k) {
      var t = c.currentTime + off;
      var o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(k ? 330 : 392, t);
      o.frequency.linearRampToValueAtTime(k ? 300 : 350, t + 0.14);
      f.type = "lowpass"; f.frequency.value = 1100; f.Q.value = 2;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07 * lv, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      o.connect(f).connect(g).connect(c.destination); o.start(t); o.stop(t + 0.17);
    });
  }
  // Card sounds: a riffle shuffle (quick run of soft flicks) and single dealt-card slides.
  function flick(at, gain, freq, dur) {
    var c = ac(), lv = level(); if (!c || !lv || !cfg.deal) return;
    var t = c.currentTime + at;
    var n = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate), d = n.getChannelData(0);
    for (var i = 0; i < d.length; i++) { var x = i / d.length; d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * x) * (1 - x * 0.5); }
    var src = c.createBufferSource(); src.buffer = n;
    var f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.8;
    var g = c.createGain(); g.gain.value = gain * lv;
    src.connect(f).connect(g).connect(c.destination); src.start(t);
  }
  function shuffleSound() {
    if (window.CardSfx) { if (cfg.deal) window.CardSfx.shuffle(); return; }
    for (var i = 0; i < 14; i++) flick(i * 0.045 + Math.random() * 0.012, 0.16, 2200 + Math.random() * 1800, 0.035);
    flick(0.7, 0.22, 1200, 0.12); // tap the deck square
  }
  function dealSounds(cards) {
    if (window.CardSfx) { if (cfg.deal) window.CardSfx.deal(cards); return; }
    shuffleSound();
    var n = Math.max(2, Math.min(28, cards || 14));
    for (var i = 0; i < n; i++) flick(0.95 + i * 0.11, 0.2, 3000 + (i % 3) * 400, 0.07);
  }

  // Voice laps: one at a time, no overlap, no immediate repeats.
  var queue = [], speaking = false, lastLap = {}, clip = null;
  function pump() {
    if (speaking || !queue.length) return;
    var item = queue.shift();
    speaking = true;
    var done = function () { speaking = false; setTimeout(pump, 120); };
    var lap = LAPS[item];
    if (lap && lap.src) {
      try {
        clip = new Audio(lap.src); clip.volume = Math.max(0.1, level());
        clip.onended = done; clip.onerror = done;
        var pr = clip.play(); if (pr && pr.catch) pr.catch(done);
        return;
      } catch (e) { done(); return; }
    }
    if (!("speechSynthesis" in window)) { done(); return; }
    try {
      var u = new SpeechSynthesisUtterance(lap ? lap.text : item);
      u.lang = "en-GB"; u.rate = 1.0; u.pitch = 1.02; u.volume = Math.max(0.1, level());
      var vs = speechSynthesis.getVoices(), gb = vs.find(function (v) { return /en-GB/i.test(v.lang); }); if (gb) u.voice = gb;
      u.onend = done; u.onerror = done;
      speechSynthesis.speak(u);
      setTimeout(function () { if (speaking) done(); }, 3500); // safety if onend never fires
    } catch (e) { done(); }
  }
  // Lap frequency (Gavin, 27 Dec 2026): voice laps don't speak every time, and speak less as play goes on.
  // When a lap isn't spoken, a small ghosted text pill shows the same wording instead.
  var lapCount = 0;
  try { lapCount = Number(sessionStorage.getItem("ubj.lapCount.v1")) || 0; } catch (e) {}
  var lapLog = [];
  function voiceChance() {
    var a = Math.max(0, Math.min(90, Number(cfg.lapVoiceStart)));
    var b = Math.max(0, Math.min(a, Number(cfg.lapVoiceLater)));
    var n = Math.max(1, Number(cfg.lapFadeEvents) || 12);
    var t = Math.min(1, lapCount / n);
    return a + (b - a) * t;
  }
  var PILL_TEXT = { lastCard: "Last card!", missTurn: "Miss a turn!", pick2: "2 cards", pick4: "4 cards", pick6: "6 up!!", pick8: "ooh 8 up", blackJack: "ooh red Jack?" };
  var pillTimer = null;
  function showLapPill(name, tv) {
    if (cfg.lapPills === false) return;
    var host = tv ? document.body : (document.getElementById("felt") || document.body);
    var el = document.getElementById("lapPill");
    if (!el) {
      el = document.createElement("div"); el.id = "lapPill"; el.className = "lapPill" + (tv ? " lapPillTv" : "");
      el.setAttribute("aria-hidden", "true"); host.appendChild(el);
    }
    el.textContent = PILL_TEXT[name] || (LAPS[name] && LAPS[name].text) || "";
    el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    clearTimeout(pillTimer);
    pillTimer = setTimeout(function () { el.classList.remove("show"); }, 1800);
  }
  function bumpCount() { lapCount++; try { sessionStorage.setItem("ubj.lapCount.v1", String(lapCount)); } catch (e) {} }
  // Decide speak vs pill for a lap event. Returns true (handled: spoken or shown as pill).
  function lapCue(name, tv) {
    var group = /^pick/.test(name) ? "lap_pick" : "lap_" + name;
    if (cfg[group] === false) return true;
    var chance = voiceChance();
    var roll = Math.random() * 100;
    var speakIt = !tv && cfg.laps && voiceOn() && roll < chance;
    bumpCount();
    lapLog.push({ lap: name, chance: Math.round(chance), spoken: !!speakIt }); if (lapLog.length > 60) lapLog.shift();
    if (speakIt) { speakLapNow(name); return true; }
    showLapPill(name, tv);
    return true;
  }
  function sayLap(name) {
    if (!cfg.laps && cfg.lapPills === false) return false;
    return lapCue(name, false);
  }
  function speakLapNow(name) {
    if (!cfg.laps || !voiceOn()) return false;
    var group = /^pick/.test(name) ? "lap_pick" : "lap_" + name;
    if (cfg[group] === false) return false;
    var now = Date.now();
    if (lastLap[name] && now - lastLap[name] < 2500) return true; // gentle: don't repeat straight away
    lastLap[name] = now;
    if (queue.indexOf(name) < 0 && queue.length < 2) queue.push(name);
    pump();
    return true;
  }
  function pickLap(count) {
    if (count >= 8) return "pick8";
    if (count >= 6) return "pick6";
    if (count >= 4) return "pick4";
    return "pick2";
  }

  // Called from play.js for each game event. Returns true when this layer voiced it (so the old line is skipped).
  // TV: same lap events, shown only as ghosted pills (TV has no voice).
  function tvEvent(e) {
    return; // laps are now turn-time nudges, not action calls
    if (!e) return;
    if (e.type === "lastcard") return showLapMaybe("lastCard");
    if (e.type === "caught") { if (!e.stacked) showLapMaybe("pick2"); return; }
    if (e.type === "play") {
      var cards = e.cards || [], first = cards.length ? cards[0].slice(0, -1) : "", pen = e.pending;
      if (first === "2" && pen && pen.type === "two") return showLapMaybe(pickLap(pen.count));
      if (first === "J" && pen && pen.type === "black") return showLapMaybe("blackJack");
      if (first === "8" && pen && pen.type === "skip") return showLapMaybe("missTurn");
      return;
    }
    if (e.type === "miss" || e.type === "skip") return showLapMaybe("missTurn");
  }
  function showLapMaybe(name) {
    var group = /^pick/.test(name) ? "lap_pick" : "lap_" + name;
    if (cfg[group] === false) return;
    var chance = voiceChance(); bumpCount();
    if (Math.random() * 100 >= chance) showLapPill(name, true);
  }
  function onEvent(e) {
    if (!e) return false;
    if (e.type === "lastcard") { clownHorn(); return true; }
    if (e.type === "caught") {
      softKnock(1.2);
      if (e.stacked) return false;
      return true;
    }
    if (e.type === "play") {
      var cards = e.cards || [], rank = cards.length ? cards[cards.length - 1].slice(0, -1) : "";
      var first = cards.length ? cards[0].slice(0, -1) : "";
      var pen = e.pending;
      if (first === "2" && pen && pen.type === "two") return true;
      if (first === "J" && pen && pen.type === "black") return true;
      if (first === "8" && pen && pen.type === "skip") return true;
      return false;
    }
    if (e.type === "miss" || e.type === "skip") { softKnock(0.9); return true; }
    if (e.type === "pickup") {
      if (e.stack >= 2 && e.stack < 7) return true; // already announced when the 2s were stacked
      return false;
    }
    if (e.type === "deal") { dealSounds(e.cards || 21); return false; }
    if (e.type === "reshuffle") { shuffleSound(); return false; }
    return false;
  }


  // ---- Turn-time nudges (Gavin, 27 Dec 2026): if the current player's turn is lapsing, nudge at 10 s and again at 120 s.
  // The nudge uses the lap that fits the situation: voice only some of the time (less as play goes on), otherwise a small ghosted pill.
  var nudgeKey = null, nudgeStart = 0, nudgeTimers = [], nudgeActed = false, nudgeTv = false, nudgeLog = [];
  function clearNudgeTimers() { nudgeTimers.forEach(function (t) { clearTimeout(t); }); nudgeTimers = []; }
  function hidePill() { var el = document.getElementById("lapPill"); if (el) { el.classList.remove("show"); el.style.opacity = "0"; } }
  function stopNudges() {
    clearNudgeTimers(); hidePill();
    if (speaking || queue.length) { queue.length = 0; try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (e) {} speaking = false; }
  }
  function nudgeLapFor(g, idx) {
    var p = g.players[idx]; if (!p) return null;
    var pen = g.pending || {};
    if (pen.type === "skip" && pen.count > 0) return "missTurn";
    if (pen.type === "two" && pen.count > 0) return pickLap(pen.count);
    if (pen.type === "black" && pen.count > 0) return "blackJack";
    var vuln = (g.vulnerables || []).some(function (v) { return v.idx === idx; });
    if (p.count === 1 && vuln) return "lastCard";
    return null;
  }
  function fireNudge(g, idx, which) {
    if (nudgeActed || !cfg.nudgeOn) return;
    var lap = nudgeLapFor(g, idx);
    var mine = !nudgeTv && idx === g.you;
    var entry = { which: which, idx: idx, lap: lap, at: Math.round(performance.now() - nudgeStart), spoken: false };
    nudgeLog.push(entry); if (nudgeLog.length > 40) nudgeLog.shift();
    if (!lap) {
      // nothing specific to say: gentle ghosted "Your turn" for the player whose turn it is
      if (mine && cfg.lapPills !== false) { showTextPill("Your turn…", false); }
      return;
    }
    var group = /^pick/.test(lap) ? "lap_pick" : "lap_" + lap;
    if (cfg[group] === false) return;
    var chance = voiceChance(); bumpCount();
    var speakIt = !nudgeTv && cfg.laps && voiceOn() && Math.random() * 100 < chance;
    entry.spoken = !!speakIt; entry.chance = Math.round(chance);
    if (speakIt) speakLapNow(lap); else showLapPill(lap, nudgeTv);
  }
  function showTextPill(text, tv) {
    showLapPill("__custom", tv);
    var el = document.getElementById("lapPill"); if (el) el.textContent = text;
  }
  // Gavin (27 Dec 2026): stalled while needing to pick up 2 / 4 / 6 / 7 (or 8 / 14): a soft glow + shimmer passes over the draw deck twice.
  function deckShimmerTwice() {
    var deck = document.getElementById(nudgeTv ? "tvDraw" : "drawPile");
    if (nudgeTv) { var slot = document.querySelector(".tvCard.back, #tvDraw"); deck = (slot && slot.closest && slot.closest(".tvSlot")) || slot; }
    if (!deck) return;
    var old = deck.querySelector(".deckShimmer"); if (old) old.remove();
    var sh = document.createElement("span"); sh.className = "deckShimmer"; sh.setAttribute("aria-hidden", "true");
    deck.appendChild(sh);
    deck.classList.remove("deckGlowTwice"); void deck.offsetWidth; deck.classList.add("deckGlowTwice");
    setTimeout(function () { sh.remove(); deck.classList.remove("deckGlowTwice"); }, 2300);
  }
  var lastPickKey = null;
  function showCountPill(text, tv) {
    if (cfg.lapPills === false) return;
    var host = tv ? document.body : (document.getElementById("felt") || document.body);
    var el = document.getElementById("pickCountPill");
    if (!el) { el = document.createElement("div"); el.id = "pickCountPill"; el.setAttribute("aria-hidden", "true"); host.appendChild(el); }
    else if (el.parentNode !== host) host.appendChild(el);
    el.className = "stallPill pickCountPill" + (tv ? " stallPillTv" : "");
    el.textContent = text;
    void el.offsetWidth; el.classList.add("show");
    clearTimeout(showCountPill.t);
    showCountPill.t = setTimeout(function () { el.classList.remove("show"); }, 2500);
  }
  function watchTurn(g, tv, lob) {
    nudgeTv = !!tv;
    var N = window.AoaStallNudge;
    if (!N) return;
    N.configure({ firstS: cfg.nudgeFirstS, laterS: cfg.nudgeLaterS, pills: cfg.lapPills !== false, enabled: cfg.nudgeOn !== false, voiceChance: voiceChance });
    var felt = tv ? document.body : (document.getElementById("felt") || document.body);
    var speak = function (name) { speakLapNow(name); };
    var phase = lob && lob.phase;
    // stall: waiting to start the next round / start the table
    if (lob && (phase === "over" || (g && g.phase === "over"))) {
      return N.watch({ key: "over|" + (lob.roundNo || "") + "|" + (g ? g.seq : 0), text: "Tap PLAY AGAIN ▶", voice: null, pillHost: document.body, tv: tv });
    }
    if (lob && phase === "lobby") {
      return N.watch({ key: "lobby|" + (lob.code || ""), text: "Tap START ▶", voice: null, pillHost: document.body, tv: tv });
    }
    if (!g || g.phase === "over") return N.watch(null);
    // stall: forgot to call Last Card (only matters to that player, while their window is open)
    var facingStack = g.phase === "play" && g.turn === g.you && g.pending && (g.pending.type === "two" || g.pending.type === "black") && g.pending.count >= 2;
    if (!tv && !facingStack && g.you >= 0 && (g.vulnerables || []).some(function (v) { return v.idx === g.you; }) && g.settings && g.settings.lastCardPenalty) {
      return N.watch({ key: "lastcard|" + g.you + "|" + (g.players[g.you] && g.players[g.you].count), text: "Last card!", voice: "lastCard", speak: speak, pillHost: felt, tv: tv });
    }
    var idx = g.phase === "suit" ? g.awaitingSuit : g.turn;
    var mine = !tv && idx === g.you;
    if (!tv && !mine) return N.watch(null); // someone else's turn: nothing for this player to do
    var who = g.players[idx] ? g.players[idx].name : "Player";
    var base = [g.turnNo, idx, g.phase].join("|");
    if (g.phase === "suit") {
      return N.watch({ key: "suit|" + base, text: mine ? "Pick a suit" : who + " is picking a suit", voice: null, pillHost: felt, tv: tv });
    }
    if (g.phase !== "play") return N.watch(null);
    var lap = nudgeLapFor(g, idx);
    var pen = g.pending || {};
    var text;
    if (lap === "missTurn") text = "Miss a turn!";
    else if (lap && /^pick/.test(lap)) text = PILL_TEXT[lap];
    else if (lap === "blackJack") text = "ooh red Jack?";
    else if ((g.playable && !g.playable.length && mine) || (!mine && false)) { text = "Pick up a card"; }
    else text = mine ? "Your turn" : who + "'s turn";
    if (!lap && tv) {
      // TV: if the current player has no legal card, hint pick up
    }
    var kind = lap ? lap : (text.indexOf("Pick up") === 0 ? "pickup" : "turn");
    var stackPick = (pen.type === "two" || pen.type === "black") && pen.count >= 2 && (mine || tv);
    if (stackPick && !lap) text = "Pick up " + pen.count;
    // soft3: the dark deck badge is gone, so tell the player the pickup count once, softly, when the stack lands on them
    var pickKey = stackPick ? base + "|" + pen.type + pen.count : null;
    if (pickKey && pickKey !== lastPickKey) { lastPickKey = pickKey; setTimeout(function () { showCountPill("Pick up " + pen.count, tv); }, 900); }
    if (!pickKey) lastPickKey = null;
    return N.watch({ key: kind + "|" + base + "|" + (pen.type || "") + (pen.count || ""), text: text, voice: lap, speak: speak, pillHost: felt, tv: tv, onNudge: stackPick ? deckShimmerTwice : null });
  }
  function playerActed() { if (window.AoaStallNudge) window.AoaStallNudge.acted(); }
  if (typeof document !== "undefined") {
    ["pointerdown", "keydown"].forEach(function (t) {
      document.addEventListener(t, function (ev) {
        var el = ev.target;
        if (el && el.closest && el.closest("#hand, #controls, #drawPile, #suitStrip, #ghostSuit, .gs, #lastBtn, #againBtn, #startBtn")) playerActed();
      }, true);
    });
  }

  function applyVisual() {
    var root = document.documentElement;
    root.style.setProperty("--fly-ms", cfg.glideMs + "ms");
    document.body.classList.toggle("auraOff", !cfg.aura);
  }

  function row(label, input) {
    var l = document.createElement("label"); l.className = "row";
    var s = document.createElement("span"); s.innerHTML = label;
    l.appendChild(s); l.appendChild(input); return l;
  }
  function check(key, label, parent) {
    var i = document.createElement("input"); i.type = "checkbox"; i.checked = !!cfg[key]; i.dataset.lapKey = key;
    i.onchange = function () { cfg[key] = i.checked; save(); applyVisual(); syncUI(); };
    parent.appendChild(row(label, i));
  }
  function glide(parent, tag) {
    var i = document.createElement("input"); i.type = "range"; i.min = 1000; i.max = 1500; i.step = 50; i.value = cfg.glideMs;
    i.dataset.lapGlide = tag; i.setAttribute("aria-label", "Card glide time");
    var lab = document.createElement("span");
    var b = document.createElement("b"); b.dataset.lapGlideVal = tag;
    lab.innerHTML = "🃏 Card glide time "; lab.appendChild(b);
    var l = document.createElement("label"); l.className = "row"; l.appendChild(lab); l.appendChild(i);
    i.oninput = function () { cfg.glideMs = clampGlide(i.value); save(); applyVisual(); syncUI(); };
    parent.appendChild(l);
  }
  function range(key, label, parent, lo, hi, step, unit) {
    var i = document.createElement("input"); i.type = "range"; i.min = lo; i.max = hi; i.step = step; i.value = cfg[key];
    i.dataset.lapRange = key; i.dataset.lapUnit = unit;
    var lab = document.createElement("span"); var b = document.createElement("b"); b.dataset.lapRangeVal = key;
    lab.textContent = label; lab.appendChild(b);
    var l = document.createElement("label"); l.className = "row"; l.appendChild(lab); l.appendChild(i);
    i.oninput = function () {
      cfg[key] = Number(i.value);
      if (Number(cfg.lapVoiceLater) > Number(cfg.lapVoiceStart)) cfg.lapVoiceLater = cfg.lapVoiceStart;
      save(); syncUI();
    };
    parent.appendChild(l);
  }
  function syncUI() {
    document.querySelectorAll("[data-lap-range]").forEach(function (el) { el.value = cfg[el.dataset.lapRange]; });
    document.querySelectorAll("[data-lap-range-val]").forEach(function (el) { el.textContent = cfg[el.dataset.lapRangeVal] + (el.previousSibling ? "" : "") + (document.querySelector('[data-lap-range="' + el.dataset.lapRangeVal + '"]').dataset.lapUnit || ""); });
    document.querySelectorAll("[data-lap-key]").forEach(function (el) { el.checked = !!cfg[el.dataset.lapKey]; });
    document.querySelectorAll("[data-lap-glide]").forEach(function (el) { el.value = cfg.glideMs; });
    document.querySelectorAll("[data-lap-glide-val]").forEach(function (el) { el.textContent = (cfg.glideMs / 1000).toFixed(2).replace(/0$/, "") + "s"; });
  }
  function head(text, parent) { var d = document.createElement("div"); d.className = "feelHead"; d.textContent = text; parent.appendChild(d); }
  function mount() {
    var set = document.getElementById("settings");
    if (set && !set.querySelector("[data-lap-glide]")) {
      var anchor = set.querySelector(".ownerBox");
      var box = document.createElement("div"); box.id = "lapPlayerDials";
      head("✨ Table feel", box);
      glide(box, "p");
      check("aura", "💚 Green glow on whose turn it is", box);
      check("laps", "🗣️ Action voice laps (Last card, pick-ups…)", box);
      check("deal", "🂠 Card dealing & shuffling sounds", box);
      range("lapVoiceStart", "🔉 How often voice laps speak (start) ", box, 0, 90, 5, "%");
      check("lapPills", "👻 Ghosted text pills when a lap isn't spoken", box);
      check("nudgeOn", "⏰ Nudge me if my turn is taking a while", box);
      range("nudgeFirstS", "⏱️ First nudge after ", box, 3, 60, 1, "s");
      if (anchor) anchor.parentNode.insertBefore(box, anchor); else set.querySelector(".setCard").appendChild(box);
    }
    var own = document.getElementById("ownerPanel");
    if (own && !own.querySelector("[data-lap-glide]")) {
      var ob = document.createElement("div"); ob.id = "lapOwnerDials";
      head("🎛️ Action sounds & feel", ob);
      glide(ob, "o");
      check("aura", "💚 Green turn glow", ob);
      check("clown", "🤡 Gentle clown horn (Last Card)", ob);
      check("knock", "👊 Soft knock (miss a turn, no call)", ob);
      check("deal", "🂠 Dealing & shuffling sounds", ob);
      check("lap_lastCard", "🗣️ Lap: “Last card”", ob);
      check("lap_missTurn", "🗣️ Lap: “Miss a turn”", ob);
      check("lap_pick", "🗣️ Lap: pick-ups (2 / 4 / 6 / 8)", ob);
      check("lap_blackJack", "🗣️ Lap: “Ooh red Jack?”", ob);
      range("lapVoiceStart", "🔉 Voice laps at start ", ob, 0, 90, 5, "%");
      range("lapVoiceLater", "🔉 Voice laps later on ", ob, 0, 90, 5, "%");
      range("lapFadeEvents", "⏳ Fade over this many laps ", ob, 3, 40, 1, "");
      check("lapPills", "👻 Ghosted text pills", ob);
      check("nudgeOn", "⏰ Turn-time nudges", ob);
      range("nudgeFirstS", "⏱️ First nudge after ", ob, 3, 60, 1, "s");
      range("nudgeLaterS", "⏱️ Later nudge after ", ob, 15, 180, 5, "s");
      var saveBtn = document.getElementById("ownSave");
      if (saveBtn) own.insertBefore(ob, saveBtn); else own.appendChild(ob);
    }
    syncUI(); applyVisual();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
  // owner panel may be revealed later; re-sync when settings open
  document.addEventListener("click", function () { setTimeout(function () { mount(); }, 0); }, true);

  window.BjLaps = {
    cfg: cfg, onEvent: onEvent, softKnock: softKnock, clownHorn: clownHorn, shuffleSound: shuffleSound, dealSounds: dealSounds,
    sayLap: sayLap, glideMs: function () { return cfg.glideMs; }, applyVisual: applyVisual, tvEvent: tvEvent, lapLog: lapLog, watchTurn: watchTurn, playerActed: playerActed, nudgeLog: nudgeLog, voiceChance: voiceChance
  };
})();
