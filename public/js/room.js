/* 一起听：房主本机 WebSocket 房间 + 客人本地拉流同步。
   依赖全局 Player / Api / showModal / toast / esc（由 app.js 提供）。
   房主只广播曲目 ID、队列、播放状态和时间戳；不发送媒体直链/Cookie。 */
(function () {
  const NAME_KEY = 'bp.roomName';
  const R = {
    ws: null, role: null, code: '', hostToken: '', name: '', clientId: '', kind: 'listen',
    info: null, members: [], chat: [], state: null,
    connected: false, connecting: false, keepAlive: false, lastErr: '',
    offset: 0, rtt: 0, offsets: [], pingTimer: null,
    hostTimer: null, guestTimer: null, reconnectTimer: null, reconnectDelay: 1000,
    lastTrackKey: '', lastQueueKey: '', lastPlaying: false, lastPos: 0, lastSentAt: 0,
    loadGen: 0, loading: false, drift: 0, panelOpen: false,
    ready: new Set(), startTimer: null, waitingStart: false, hostOffline: false,
    reconnectAttempts: 0, errors: [], lastLoadErrorKey: '',
    requests: [], reqResults: [], reqStatus: '', reqQuery: '',
    waitReady: true, pendingStart: null, countingDown: false, prepareTimer: null,
    countdownTimer: null, hostStartTimer: null, hostBuffering: false, lastHostBuffering: false,
    guestReady: false, guestBuffering: false, controls: [], controlStatus: '',
    statusTimer: null, hudTimer: null, hudHideTimer: null, pendingInvite: null, offline: [],
    queueVersion: 0, stateSeq: 0, queueSent: false, lastSeq: 0,
    lastSpeed: 1, lastQuality: '', lastDm: null, countdownGuard: null,
    remoteQuality: '', remoteSpeed: 1
  };
  window.Room = R;

  const $ = id => document.getElementById(id);
  const val = id => { const e = $(id); return e ? String(e.value || '').trim() : ''; };
  const trackKey = it => it ? (it.nid ? 'n' + it.nid : (it.bvid ? 'b' + it.bvid : '')) : '';
  const packItem = it => {
    if (!it) return null;
    const o = {};
    for (const k of ['bvid', 'cid', 'aid', 'upMid', 'nid', 'title', 'up', 'artist', 'duration', 'pic', 'play', 'type', 'album', 'pubdate']) {
      if (it[k] !== undefined && it[k] !== null) o[k] = it[k];
    }
    return o;
  };
  const serverNow = () => Date.now() + (R.role === 'host' ? 0 : R.offset);
  const watchMode = () => (R.state && R.state.mode ? R.state.mode === 'video' : (R.kind === 'watch' || Player.S.mode === 'video'));
  const hud = (main, sub, count) => {
    const box = $('room-hud');
    if (!box) return;
    const c = $('room-hud-count');
    if (c) { c.textContent = count == null ? '' : String(count); c.classList.toggle('show', count != null); }
    const m = $('room-hud-main'); if (m) m.textContent = main || '';
    const s = $('room-hud-sub'); if (s) s.textContent = sub || '';
    box.classList.remove('hidden');
  };
  const hudHide = () => {
    clearInterval(R.hudTimer); clearTimeout(R.hudHideTimer);
    R.hudTimer = null; R.hudHideTimer = null;
    const box = $('room-hud'); if (box) box.classList.add('hidden');
  };
  const hudCountdown = (startAt, main) => {
    clearInterval(R.hudTimer);
    const tick = () => {
      const ms = startAt - serverNow();
      if (ms <= 0) { hudHide(); return; }
      hud(main || '一起看即将开始', '准备好了吗', Math.ceil(ms / 1000));
    };
    tick();
    R.hudTimer = setInterval(tick, 200);
  };
  const expected = st => {
    if (!st) return 0;
    const base = Number(st.position) || 0;
    if (!st.playing) return Math.max(0, base);
    const anchor = st.startAt != null ? Number(st.startAt) : Number(st.startedAt);
    if (!isFinite(anchor)) return Math.max(0, base);
    const now = serverNow();
    if (now < anchor) return Math.max(0, base);
    const rate = Number(st.speed) || 1;
    return Math.max(0, base + ((now - anchor) / 1000) * rate);
  };
  function clearStartTimer() {
    if (R.startTimer) { clearTimeout(R.startTimer); R.startTimer = null; }
    R.waitingStart = false;
  }
  function send(obj) {
    if (R.ws && R.ws.readyState === 1) { try { R.ws.send(JSON.stringify(obj)); } catch (e) {} }
  }
  function stopTimer(k) { if (R[k]) { clearInterval(R[k]); R[k] = null; } }
  function stopTimers() {
    stopTimer('pingTimer'); stopTimer('hostTimer'); stopTimer('guestTimer'); stopTimer('statusTimer');
    clearStartTimer();
    clearTimeout(R.prepareTimer); R.prepareTimer = null;
    clearTimeout(R.hostStartTimer); R.hostStartTimer = null;
    clearInterval(R.countdownTimer); R.countdownTimer = null;
    clearInterval(R.countdownGuard); R.countdownGuard = null;
    hudHide();
    if (R.reconnectTimer) { clearTimeout(R.reconnectTimer); R.reconnectTimer = null; }
  }
  function closeSocket(bye) {
    if (!R.ws) return;
    try { if (bye && R.ws.readyState === 1) R.ws.send(JSON.stringify({ type: 'bye' })); } catch (e) {}
    try { R.ws.close(); } catch (e) {}
    R.ws = null;
  }

  function connect(url, join) {
    closeSocket(false);
    R.connecting = true;
    R.lastErr = '';
    let ws = null;
    try { ws = new WebSocket(url); } catch (e) { R.connecting = false; R.lastErr = '地址无效'; toast('连接失败：地址无效', 'error'); refreshPanel(); return; }
    R.ws = ws;
    const timer = setTimeout(() => {
      if (ws.readyState !== 1) {
        try { ws.close(); } catch (e) {}
        R.connecting = false; R.lastErr = '连接超时';
        toast('连接超时：检查房主地址、Tailscale 和防火墙', 'error');
        refreshPanel();
      }
    }, 8000);
    ws.onopen = () => {
      clearTimeout(timer);
      R.connected = true; R.connecting = false; R.reconnectDelay = 1000; R.reconnectAttempts = 0; R.hostOffline = false;
      hudHide();
      send(Object.assign({ type: 'join' }, join));
      startPing();
      if (R.role === 'host') startHostSync(); else startGuestSync();
      refreshPanel();
    };
    ws.onmessage = ev => {
      let m = null;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      handle(m);
    };
    ws.onclose = () => {
      clearTimeout(timer);
      R.connected = false; R.connecting = false;
      stopTimers();
      if (R.role === 'guest') { try { Player.activeEl().pause(); } catch (e) {} }
      refreshPanel();
      if (R.keepAlive && R.role) {
        hud('连接中断', R.role === 'guest' ? '正在重连房主…' : '正在重连房间…');
        scheduleReconnect(url, join);
      }
    };
    ws.onerror = () => { if (!R.lastErr) R.lastErr = '连接失败'; };
  }
  function scheduleReconnect(url, join) {
    if (R.reconnectTimer) return;
    if (R.reconnectAttempts >= 6) {
      R.keepAlive = false;
      R.lastErr = '连接已断开，请重新加入';
      hud('连接已断开', '请重新加入房间');
      refreshPanel();
      return;
    }
    R.reconnectAttempts++;
    if (R.role === 'guest') hud('正在重连房主…', '第 ' + R.reconnectAttempts + ' / 6 次');
    const delay = R.reconnectDelay;
    R.reconnectDelay = Math.min(10000, Math.round(delay * 1.8));
    R.reconnectTimer = setTimeout(() => {
      R.reconnectTimer = null;
      if (R.keepAlive && R.role) connect(url, join);
    }, delay);
  }

  function startPing() {
    stopTimer('pingTimer');
    R.offsets = [];
    const tick = () => { if (R.ws && R.ws.readyState === 1) send({ type: 'ping', t0: Date.now() }); };
    tick();
    R.pingTimer = setInterval(tick, 5000);
  }
  function handle(m) {
    if (!m || typeof m.type !== 'string') return;
    if (m.type === 'welcome') {
      R.clientId = m.clientId || '';
      R.role = m.role || R.role;
      R.code = m.code || R.code;
      R.members = Array.isArray(m.members) ? m.members : [];
      R.chat = Array.isArray(m.chat) ? m.chat : [];
      R.state = m.state || null;
      R.lastSeq = 0;
      if (R.state && R.state.mode) R.kind = R.state.mode === 'video' ? 'watch' : 'listen';
      R.requests = Array.isArray(m.requests) ? m.requests : [];
      R.controls = Array.isArray(m.controls) ? m.controls : [];
      if (R.role === 'host') R.ready.clear();
      if (R.role === 'guest' && R.state) applyState(R.state);
      refreshPanel();
      return;
    }
    if (m.type === 'members') {
      R.members = Array.isArray(m.members) ? m.members : [];
      const ids = new Set(R.members.map(x => x.id));
      R.offline = R.offline.filter(x => !ids.has(x.id));
      refreshPanel();
      if (R.role === 'host' && R.pendingStart) {
        updateWaitHud();
        if (allGuestsReady()) hostStartCountdown(false);
      }
      return;
    }
    if (m.type === 'chat') {
      if (m.chat) { R.chat.push(m.chat); if (R.chat.length > 50) R.chat.shift(); refreshPanel(); }
      return;
    }
    if (m.type === 'state') {
      if (m.state && m.state.mode) R.kind = m.state.mode === 'video' ? 'watch' : 'listen';
      if (R.role === 'guest') applyState(m.state);
      return;
    }
    if (m.type === 'request') {
      if (m.request && m.request.id && !R.requests.some(r => r.id === m.request.id)) {
        R.requests.push(m.request);
        if (R.role === 'host') toast(m.request.name + ' 点歌：' + ((m.request.item && m.request.item.title) || ''), '');
        refreshPanel();
      }
      return;
    }
    if (m.type === 'request-result') {
      R.requests = R.requests.filter(r => r.id !== m.id);
      if (R.role === 'guest') {
        R.reqStatus = m.accept ? ('房主已加入队列：' + ((m.item && m.item.title) || '')) : '房主未接受这首点歌';
        toast(R.reqStatus, m.accept ? 'success' : '');
      }
      refreshPanel();
      return;
    }
    if (m.type === 'ready') {
      if (R.role === 'host' && m.clientId) {
        R.ready.add(m.clientId);
        refreshPanel();
        updateWaitHud();
        if (R.pendingStart && allGuestsReady()) hostStartCountdown(false);
      }
      return;
    }
    if (m.type === 'host-buffering') {
      if (R.role !== 'guest') return;
      R.hostBuffering = !!m.buffering;
      if (R.hostBuffering) {
        try { Player.activeEl().pause(); } catch (e) {}
        hud('房主缓冲中…', '画面暂停，等待房主');
      } else {
        hudHide();
        if (R.state) alignGuest(R.state, false);
      }
      refreshPanel();
      return;
    }
    if (m.type === 'member-left') {
      if (R.role === 'host' && m.role === 'guest' && m.name) {
        R.offline.push({ id: m.clientId, name: m.name, at: Date.now() });
        if (R.offline.length > 8) R.offline.shift();
        toast(m.name + ' 离线了', '');
        setTimeout(refreshPanel, 400);
      }
      return;
    }
    if (m.type === 'control-request') {
      if (R.role !== 'host' || !m.request) return;
      if (!R.controls.some(x => x.id === m.request.id)) {
        R.controls.push(m.request);
        toast((m.request.name || '观众') + ' 申请控制', '');
        refreshPanel();
      }
      return;
    }
    if (m.type === 'control-result') {
      R.controls = R.controls.filter(x => x.id !== m.id);
      if (R.role === 'guest') {
        R.controlStatus = m.accept ? '房主已同意' : '房主拒绝了这次控制申请';
        toast(R.controlStatus, m.accept ? 'success' : '');
      }
      refreshPanel();
      return;
    }
    if (m.type === 'guest-error') {
      const text = (m.name || '客人') + ' 加载失败：' + (m.message || '未知错误');
      R.chat.push({ name: '系统', text, at: Date.now() });
      if (R.chat.length > 50) R.chat.shift();
      toast(text, 'error');
      refreshPanel();
      return;
    }
    if (m.type === 'host-offline') {
      if (R.role === 'guest') {
        clearStartTimer();
        R.hostOffline = true;
        R.lastErr = '房主重连中…';
        hud('房主重连中…', '等待房主回来');
        try { Player.activeEl().pause(); } catch (e) {}
        toast('房主连接中断，等待重连…', '');
        refreshPanel();
      }
      return;
    }
    if (m.type === 'host-online') {
      if (R.role === 'guest') {
        R.hostOffline = false;
        R.lastErr = '';
        hudHide();
        toast('房主已重连', 'success');
        refreshPanel();
      }
      return;
    }
    if (m.type === 'host-left') {
      if (R.role === 'guest') {
        R.keepAlive = false;
        R.state = null;
        R.requests = [];
        R.controls = [];
        R.lastErr = '房主已离开';
        hud('房主已离开', '房间已结束');
        setTimeout(hudHide, 1800);
        clearStartTimer();
        R.ready.clear();
        stopTimers();
        closeSocket(false);
        try { Player.activeEl().pause(); } catch (e) {}
        toast('房主已离开，播放已暂停', '');
        refreshPanel();
      }
      return;
    }
    if (m.type === 'error') {
      R.lastErr = m.message || '房间错误';
      toast(R.lastErr, 'error');
      if (!R.connected) return;
      return;
    }
    if (m.type === 'pong') {
      const t2 = Date.now();
      const rtt = Math.max(0, t2 - (Number(m.t0) || t2));
      const off = (Number(m.serverTime) || t2) - ((Number(m.t0) || t2) + t2) / 2;
      R.rtt = Math.round(rtt);
      R.offsets.push(off);
      if (R.offsets.length > 5) R.offsets.shift();
      const sorted = R.offsets.slice().sort((a, b) => a - b);
      R.offset = sorted[Math.floor(sorted.length / 2)] || 0;
      refreshPanel();
    }
  }

  function startHostSync() {
    stopTimer('hostTimer');
    cancelPrepare(); R.hostBuffering = false;
    R.lastTrackKey = ''; R.lastQueueKey = ''; R.lastPlaying = false; R.lastPos = 0; R.lastSentAt = 0; R.lastMode = '';
    R.hostTimer = setInterval(hostTick, 500);
  }
  function guestCount() { return R.members.filter(m => m.role === 'guest').length; }
  function allGuestsReady() {
    const gs = R.members.filter(m => m.role === 'guest');
    return gs.length === 0 || gs.every(g => R.ready.has(g.id));
  }
  function updateWaitHud() {
    if (!R.pendingStart) return;
    const gs = R.members.filter(m => m.role === 'guest');
    const ready = gs.filter(g => R.ready.has(g.id)).length;
    hud('等待观众缓冲…', ready + ' / ' + gs.length + ' 已就绪', null);
  }
  function hostBeginPrepare(data) {
    const el = Player.activeEl();
    if (!el) return;
    const pos = Number(el.currentTime) || 0;
    const speed = speedNow();
    try { el.pause(); } catch (e) {}
    R.ready.clear();
    const qk = data.queue.map(trackKey).join('|');
    R.pendingStart = { position: pos, track: data.track, queue: data.queue, index: data.index, mode: data.mode, speed, at: Date.now() };
    R.countingDown = false;
    const state = {
      track: packItem(data.track),
      queue: data.queue.map(packItem),
      queueVersion: R.queueVersion,
      index: data.index,
      playing: false,
      position: pos,
      startAt: null,
      startedAt: null,
      rate: speed,
      speed,
      quality: qualityNow(),
      dmOn: dmNow(),
      mode: data.mode,
      phase: 'prepare',
      seq: nextSeq()
    };
    R.queueSent = true;
    send({ type: 'state', state });
    R.lastTrackKey = trackKey(data.track);
    R.lastQueueKey = qk;
    R.lastPlaying = false; R.lastMode = data.mode; R.lastPos = pos; R.lastSentAt = Date.now();
    R.lastSpeed = speed; R.lastQuality = state.quality; R.lastDm = state.dmOn;
    updateWaitHud();
    clearTimeout(R.prepareTimer);
    R.prepareTimer = setTimeout(() => {
      if (R.pendingStart) {
        toast('等待观众超时，直接开始', '');
        hostStartCountdown(true);
      }
    }, 8000);
    refreshPanel();
  }
  function hostStartCountdown(forced) {
    if (!R.pendingStart) return;
    clearTimeout(R.prepareTimer); R.prepareTimer = null;
    const p = R.pendingStart;
    R.pendingStart = null;
    R.countingDown = true;
    const lead = adaptiveLeadMs();
    const startAt = Date.now() + lead;
    const state = {
      track: packItem(p.track),
      index: p.index,
      playing: true,
      position: p.position,
      startAt,
      startedAt: startAt,
      rate: p.speed || 1,
      speed: p.speed || 1,
      quality: qualityNow(),
      dmOn: dmNow(),
      mode: p.mode,
      phase: 'start',
      queueVersion: R.queueVersion,
      seq: nextSeq()
    };
    send({ type: 'state', state });
    hudCountdown(startAt, '一起看即将开始');
    clearTimeout(R.hostStartTimer);
    clearInterval(R.countdownGuard);
    R.countdownGuard = setInterval(() => {
      if (!R.countingDown) { clearInterval(R.countdownGuard); R.countdownGuard = null; return; }
      const el = Player.activeEl();
      if (!el) return;
      if (!el.paused || Math.abs((Number(el.currentTime) || 0) - p.position) > 0.45) {
        clearInterval(R.countdownGuard); R.countdownGuard = null;
        clearTimeout(R.hostStartTimer); R.hostStartTimer = null;
        R.countingDown = false;
        hudHide();
        R.lastSentAt = 0;
        hostTick();
      }
    }, 200);
    R.hostStartTimer = setTimeout(() => {
      clearInterval(R.countdownGuard); R.countdownGuard = null;
      R.countingDown = false;
      R.hostStartTimer = null;
      try { Player.seek(p.position); Player.activeEl().play(); } catch (e) {}
      hudHide();
      R.lastPlaying = true; R.lastPos = p.position; R.lastSentAt = Date.now();
      hostTick();
      refreshPanel();
    }, lead);
    if (forced) toast('部分观众未就绪，已开始', '');
  }
  function cancelPrepare() {
    if (!R.pendingStart && !R.countingDown) return;
    clearTimeout(R.prepareTimer); R.prepareTimer = null;
    clearTimeout(R.hostStartTimer); R.hostStartTimer = null;
    clearInterval(R.countdownGuard); R.countdownGuard = null;
    R.pendingStart = null; R.countingDown = false;
    hudHide();
  }
  function speedNow() { try { return (window.AudioFX && AudioFX.speed()) || 1; } catch (e) { return 1; } }
  function qualityNow() { return (Player.S && Player.S.quality) || ''; }
  function dmNow() { try { return typeof DM !== 'undefined' ? !!DM.on : false; } catch (e) { return false; } }
  function maxGuestRtt() {
    let max = 0;
    for (const m of R.members) {
      if (m.role === 'guest' && m.status && m.status.rtt) max = Math.max(max, m.status.rtt);
    }
    return max;
  }
  function adaptiveLeadMs() {
    const max = maxGuestRtt();
    return Math.min(4500, 3000 + Math.max(0, Math.min(1500, Math.round((max - 120) * 0.6))));
  }
  function nextSeq() { return ++R.stateSeq; }
  function queueForState(force) {
    if (!force && R.queueSent) return undefined;
    R.queueSent = true;
    return (Array.isArray(Player.S.queue) ? Player.S.queue : []).map(packItem);
  }
  function hostTick() {
    if (R.role !== 'host' || !R.connected || !R.ws) return;
    if (R.pendingStart || R.countingDown) return;
    const loading = !!Player.S.loading;
    if (loading !== R.hostBuffering) {
      R.hostBuffering = loading;
      send({ type: 'host-buffering', buffering: loading });
      if (loading) { hud('房主缓冲中…', '画面暂停，等待房主'); return; }
      hudHide();
      R.lastSentAt = 0;
    }
    if (loading) return;
    const el = Player.activeEl();
    const tr = Player.S.track;
    if (!el || !tr) return;
    const q = Array.isArray(Player.S.queue) ? Player.S.queue : [];
    const tk = trackKey(tr);
    const qk = q.map(trackKey).join('|');
    const playing = !el.paused;
    const pos = Number(el.currentTime) || 0;
    const mode = Player.S.mode === 'video' ? 'video' : 'audio';
    const speed = speedNow();
    const quality = qualityNow();
    const dmOn = dmNow();
    const now = Date.now();
    const trackChanged = tk !== R.lastTrackKey;
    const queueChanged = qk !== R.lastQueueKey;
    const playChanged = playing !== R.lastPlaying;
    const modeChanged = mode !== R.lastMode;
    const speedChanged = Math.abs(speed - (R.lastSpeed || 1)) > 0.001;
    const qualityChanged = quality !== R.lastQuality;
    const dmChanged = dmOn !== R.lastDm;
    if (queueChanged) { R.queueVersion++; R.queueSent = false; }
    let seek = false;
    if (!trackChanged && !queueChanged && !playChanged && R.lastPlaying) {
      const exp = R.lastPos + (now - R.lastSentAt) / 1000 * (R.lastSpeed || 1);
      if (Math.abs(pos - exp) > 0.8) seek = true;
    }
    if (!trackChanged && !queueChanged && !playChanged && !R.lastPlaying && Math.abs(pos - R.lastPos) > 0.5) seek = true;
    const heartbeat = now - R.lastSentAt > 5000;
    if (!trackChanged && !queueChanged && !playChanged && !seek && !modeChanged && !speedChanged && !qualityChanged && !dmChanged && !heartbeat) return;
    const discontinuity = trackChanged || (playChanged && playing) || seek || (modeChanged && playing);
    if (R.waitReady && guestCount() > 0 && discontinuity && playing) {
      hostBeginPrepare({ track: tr, queue: q, index: Player.S.index, mode, position: pos });
      return;
    }
    /* 预约起播：换歌 1.5s、恢复播放 1s、播放中 seek 0.8s；高延迟房间额外加一点 */
    let lead = 0;
    if (trackChanged && playing) lead = 1500;
    else if (playChanged && playing) lead = 1000;
    else if (seek && playing) lead = 800;
    if (playing && lead) lead += Math.min(800, Math.round(maxGuestRtt() * 0.3));
    const startAt = now + lead;
    const sendPos = playing ? pos + (lead / 1000) * speed : pos;
    const state = {
      track: packItem(tr),
      index: Player.S.index,
      playing,
      position: sendPos,
      startAt,
      startedAt: startAt,
      rate: speed,
      speed,
      quality,
      dmOn,
      mode,
      phase: playing ? 'playing' : 'paused',
      queueVersion: R.queueVersion,
      seq: nextSeq()
    };
    const qp = queueForState(queueChanged);
    if (qp) state.queue = qp;
    send({ type: 'state', state });
    if (trackChanged) R.ready.clear();
    R.lastTrackKey = tk; R.lastQueueKey = qk; R.lastPlaying = playing; R.lastMode = mode;
    R.lastSpeed = speed; R.lastQuality = quality; R.lastDm = dmOn;
    R.lastPos = pos; R.lastSentAt = now;
  }

  function startGuestSync() {
    stopTimer('guestTimer');
    R.guestTimer = setInterval(guestTick, 2000);
    stopTimer('statusTimer');
    R.statusTimer = setInterval(sendStatus, 2500);
    setTimeout(sendStatus, 300);
  }
  function guestTick() {
    if (R.role !== 'guest' || !R.connected || !R.state || !R.state.playing) return;
    if (R.waitingStart || R.startTimer || R.hostOffline || R.hostBuffering) return;
    const el = Player.activeEl();
    if (!el || el.paused) return;
    const exp = expected(R.state);
    const drift = (Number(el.currentTime) || 0) - exp;
    R.drift = drift;
    const base = (typeof AudioFX !== 'undefined' && AudioFX.speed()) || 1;
    if (Math.abs(drift) > 0.25) {
      try { Player.seek(exp); } catch (e) {}
      try { Player.applyUserSpeed(); } catch (e) {}
    } else if (Math.abs(drift) > 0.05) {
      try {
        el.playbackRate = base * (1 - Math.max(-0.02, Math.min(0.02, drift * 0.2)));
        setTimeout(() => { try { Player.applyUserSpeed(); } catch (e) {} }, 2000);
      } catch (e) {}
    }
    refreshPanel();
  }

  function sendReady() {
    R.guestReady = true;
    send({ type: 'ready', track: trackKey(Player.S.track) });
    sendStatus();
  }
  function sendStatus() {
    if (R.role !== 'guest' || !R.connected) return;
    const el = Player.activeEl();
    R.guestBuffering = !!(Player.S.loading || (el && !el.paused && el.readyState < 3));
    send({ type: 'status', buffering: R.guestBuffering, ready: !!R.guestReady, drift: Math.round((R.drift || 0) * 1000), rtt: R.rtt || 0 });
  }

  function alignGuest(st, doReady) {
    clearStartTimer();
    const el = Player.activeEl();
    if (!el) return;
    const anchor = st.startAt != null ? Number(st.startAt) : Number(st.startedAt);
    let delay = isFinite(anchor) ? (anchor - serverNow()) / 1000 : 0;
    if (delay > 10) delay = 0; // 时钟异常保护
    const base = Number(st.position) || 0;
    const target = delay > 0.02 ? base : expected(st);
    const cur = Number(el.currentTime) || 0;
    if (delay > 0.02 || !st.playing || Math.abs(cur - target) > 0.5) {
      try { Player.seek(Math.max(0, target)); } catch (e) {}
    }
    if (!st.playing) {
      try { el.pause(); } catch (e) {}
      if (doReady) sendReady();
      return;
    }
    if (delay > 0.02) {
      try { el.pause(); } catch (e) {}
      R.waitingStart = true;
      R.startTimer = setTimeout(async () => {
        R.startTimer = null;
        R.waitingStart = false;
        if (!R.connected || R.role !== 'guest') return;
        const t = expected(R.state || st);
        try { Player.seek(Math.max(0, t)); } catch (e) {}
        try { await Player.activeEl().play(); } catch (e) {}
        sendReady();
      }, Math.min(10000, delay * 1000));
    } else {
      try { el.play(); } catch (e) {}
      if (doReady) sendReady();
    }
  }

  function setModeSilent(m) {
    if (!m || m === Player.S.mode) return false;
    if (typeof Player.setModeSilent === 'function') return Player.setModeSilent(m);
    Player.S.mode = m;
    Player.S.slot = m === 'video' ? 'b' : 'a';
    try { localStorage.setItem('bp.mode', m); } catch (e) {}
    return true;
  }
  async function switchGuestMode(m, silent) {
    if (!m || m === Player.S.mode) return false;
    if (silent) {
      const ok = setModeSilent(m);
      if (ok && state.view.name === 'nowplaying') renderView();
      return ok;
    }
    try {
      await Player.setMode(m);
      if (state.view.name === 'nowplaying') renderView();
      return true;
    } catch (e) {
      toast('切换视频模式失败：' + ((e && e.message) || e), 'error');
      return false;
    }
  }

  async function applyState(st) {
    if (R.role !== 'guest' || !st) return;
    if (st.seq && st.seq <= R.lastSeq) return;
    if (st.seq) R.lastSeq = st.seq;
    R.state = st;
    R.remoteQuality = st.quality || '';
    R.remoteSpeed = Number(st.speed) || 1;
    if (st.speed != null && typeof AudioFX !== 'undefined' && Math.abs((AudioFX.speed() || 1) - st.speed) > 0.001) {
      try { AudioFX.setSpeed(st.speed); Player.applyUserSpeed(); } catch (e) {}
    }
    if (st.dmOn != null && typeof DM !== 'undefined' && !!DM.on !== !!st.dmOn) {
      DM.on = !!st.dmOn;
      try { localStorage.setItem('bp.dm', DM.on ? '1' : '0'); } catch (e) {}
      if (state.view.name === 'nowplaying') renderView();
    }
    if (st.phase === 'prepare') R.guestReady = false;
    if (st.phase === 'prepare') hud('正在准备…', '加载画面中');
    else if (st.phase === 'start' && st.startAt) hudCountdown(st.startAt, watchMode() ? '一起看即将开始' : '一起听即将开始');
    else if (!R.hostBuffering) hudHide();
    const tk = trackKey(st.track);
    const same = !!(tk && trackKey(Player.S.track) === tk);
    const q = Array.isArray(st.queue) && st.queue.length ? st.queue : ((Array.isArray(Player.S.queue) && Player.S.queue.length) ? Player.S.queue : (st.track ? [st.track] : []));
    const qk = q.map(trackKey).join('|');
    const localQk = (Player.S.queue || []).map(trackKey).join('|');
    if (!same) {
      const gen = ++R.loadGen;
      R.loading = true;
      R.lastLoadErrorKey = '';
      try {
        const idx = Math.max(0, Math.min(q.length - 1, Number(st.index) || 0));
        Player.setQueue(q, idx);
        Player.S.resumeAt = 0;
        const modeChanged = await switchGuestMode(st.mode, true);
        await Player.playCurrent();
        if (gen !== R.loadGen) return;
        if (modeChanged && state.view.name !== 'nowplaying' && typeof go === 'function') go('nowplaying');
        alignGuest(st, true);
      } catch (e) {
        const msg = (e && e.message) || String(e);
        clearStartTimer();
        try { Player.activeEl().pause(); } catch (er) {}
        R.lastErr = '加载失败，等待房主处理';
        toast('加载房主歌曲失败：' + msg, 'error');
        if (R.lastLoadErrorKey !== tk) {
          R.lastLoadErrorKey = tk;
          send({ type: 'loadError', message: msg });
        }
      } finally {
        if (gen === R.loadGen) R.loading = false;
      }
      return;
    }
    if (qk !== localQk) {
      const idx = Math.max(0, Math.min(q.length - 1, Number(st.index) || 0));
      Player.setQueue(q, idx);
    }
    const modeChanged = await switchGuestMode(st.mode);
    if (modeChanged && st.mode === 'video' && state.view.name !== 'nowplaying' && typeof go === 'function') go('nowplaying');
    alignGuest(st, st.phase === 'prepare');
  }

  /* ---------- UI ---------- */
  function lobbyHtml() {
    const w = watchMode();
    return '<h3>' + (w ? '👥 一起看' : '👥 一起听') + '</h3>' +
      '<div class="room-note">2–8 人；房主和客人各自用本机账号拉流。' + (w ? '一起看会同步视频的播放、暂停、进度和切集。' : '') + '房主建房会自动开 cloudflared 公网隧道，客人只需装 App；也可用 Tailscale/局域网地址。</div>' +
      '<div class="room-grid">' +
        '<div class="room-card"><b>创建房间</b><input id="room-host-name" maxlength="20" placeholder="你的昵称"><button class="btn primary" data-room-create>创建房间</button><div class="room-note">会开一个本机 WebSocket 端口 8920，Windows 防火墙需放行。</div></div>' +
        '<div class="room-card"><b>加入房间</b><input id="room-addr" placeholder="https://xxx.trycloudflare.com 或 100.x:8920"><input id="room-code" maxlength="8" placeholder="6 位房间码"><input id="room-guest-name" maxlength="20" placeholder="你的昵称"><button class="btn" data-room-join>加入房间</button></div>' +
      '</div>';
  }
  function inviteAddr() {
    const tunnel = R.info && R.info.tunnel && R.info.tunnel.url;
    if (tunnel) return tunnel;
    const ip = R.info && R.info.ips && R.info.ips[0];
    if (ip) return ip.address + ':' + R.info.port;
    return '127.0.0.1:' + ((R.info && R.info.port) || 8920);
  }
  function inviteLink() {
    return 'biliplayer://join?addr=' + encodeURIComponent(inviteAddr()) + '&code=' + encodeURIComponent(R.code);
  }
  function qrSvg(text) {
    try {
      if (typeof qrcode !== 'function') return '';
      const q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      return q.createSvgTag({ cellSize: 3, margin: 2 });
    } catch (e) { return ''; }
  }
  function roomHtml() {
    const hostAddrs = (R.info && R.info.ips || []).map(x => (x.tailscale ? 'Tailscale · ' : '') + (x.name ? x.name + ' ' : '') + x.address + ':' + R.info.port).join(' / ');
    const tunnel = R.info && R.info.tunnel;
    const tunnelLine = tunnel && tunnel.url
      ? '<div class="room-public">公网地址 <b>' + esc(tunnel.url) + '</b> <span class="room-note">cloudflared</span></div>'
      : '<div class="room-note">公网隧道：' + esc(tunnel ? (tunnel.error || (tunnel.active ? '建立中…' : '已关闭')) : '未启用') + '</div>';
    const w = watchMode();
    return '<h3><span id="room-title">' + (w ? '👥 一起看' : '👥 一起听') + '</span> <span class="room-role" id="room-role">' + (R.role === 'host' ? '房主' : (w ? '观众' : '听众')) + '</span></h3>' +
      '<div class="room-head"><div>房间码 <b id="room-code">' + esc(R.code) + '</b>' + (R.role === 'host' ? ' <button class="btn" data-room-copy>复制邀请</button>' : '') + '</div><div id="room-status">连接中…</div></div>' +
      (R.role === 'host' ? '<div class="room-hostinfo">' + tunnelLine + '<div class="room-note">局域网/Tailscale：' + esc(hostAddrs || '未检测到地址') + '</div><div class="room-note">客人输入公网地址（或局域网地址）+ 房间码。</div><div class="fx-advrow"><button class="btn" data-room-tunnel-retry>' + (tunnel && tunnel.url ? '重试隧道' : '开启公网隧道') + '</button><button class="btn" data-room-tunnel-off>关闭公网隧道</button></div></div>' : '') +
      '<div class="room-cols"><div class="room-col"><b>成员</b><div id="room-members"></div></div>' +
      '<div class="room-col"><b>聊天</b><div id="room-chat"></div><div class="room-chat-row"><input id="room-chat-input" maxlength="300" placeholder="说点什么…"><button class="btn" data-room-send>发送</button></div></div></div>' +
      (R.role === 'host'
        ? '<div class="room-request"><b>点歌申请 <span id="room-req-count">' + R.requests.length + '</span></b><div id="room-req-list"></div></div>'
        : '<div class="room-request"><b>点歌申请</b><div class="room-request-row"><input id="room-req-q" maxlength="80" placeholder="B站 BV号/视频链接/关键词"><button class="btn" data-room-req-search>搜索</button></div><div class="room-note">未登录 B 站时可直接粘贴视频链接/BV 号；关键词搜索需客人登录。</div><div id="room-req-results"></div><div id="room-req-status" class="room-note"></div></div>') +
      '<div class="room-request"><b>' + (R.role === 'host' ? '控制申请 <span id="room-ctrl-count">' + R.controls.length + '</span>' : '申请控制') + '</b>' + (R.role === 'host' ? '<div id="room-ctrl-list"></div>' : '<div class="room-ctrl-actions"><button class="btn" data-room-ctrl="toggle">暂停 / 播放</button><button class="btn" data-room-ctrl="seek" data-delta="-10">后退 10 秒</button><button class="btn" data-room-ctrl="seek" data-delta="10">前进 10 秒</button><button class="btn" data-room-ctrl="next">下一首</button></div><div id="room-ctrl-status" class="room-note"></div>') + '</div>' +
      (R.role === 'host' ? (function(){ const link=inviteLink(); const qr=qrSvg(link); return '<div class="room-invite"><b>邀请</b><div class="room-qr"><div class="room-qr-box">' + (qr || '<div class="room-note">二维码库缺失</div>') + '</div><div class="room-qr-text"><b>扫码或复制深链</b>朋友打开 BiliPlayer 即可加入<code>' + esc(link) + '</code></div></div></div>'; })() : '') +
      '<div class="room-actions">' + (R.role === 'host' ? '<button class="btn" data-room-wait>等待缓冲：' + (R.waitReady ? '开' : '关') + '</button><button class="btn" data-room-resync>重新同步</button><button class="btn" data-room-mode>' + (w ? '切换为一起听' : '切换为一起看') + '</button><button class="btn" data-room-stop>结束房间</button>' : '<button class="btn" data-room-leave>离开房间</button>') +
      '<span class="room-note">' + (R.role === 'guest' ? '播放/暂停/切歌由房主控制' : (w ? '你的视频会同步给所有人' : '你的播放会同步给所有人')) + '</span></div>';
  }
  function renderPanel() {
    showModal(R.role ? roomHtml() : lobbyHtml(), 'wide');
    bindPanel();
    refreshPanel();
  }
  function bindPanel() {
    const create = document.querySelector('[data-room-create]');
    if (create) create.onclick = createRoom;
    const join = document.querySelector('[data-room-join]');
    if (join) join.onclick = joinRoom;
    const copy = document.querySelector('[data-room-copy]');
    if (copy) copy.onclick = copyInvite;
    const sendBtn = document.querySelector('[data-room-send]');
    if (sendBtn) sendBtn.onclick = sendChat;
    const ci = $('room-chat-input');
    if (ci) ci.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); sendChat(); } };
    const leave = document.querySelector('[data-room-leave]');
    if (leave) leave.onclick = () => leaveRoom();
    const stop = document.querySelector('[data-room-stop]');
    if (stop) stop.onclick = () => leaveRoom();
    const modeBtn = document.querySelector('[data-room-mode]');
    if (modeBtn) modeBtn.onclick = toggleRoomMode;
    const waitBtn = document.querySelector('[data-room-wait]');
    if (waitBtn) waitBtn.onclick = toggleWaitReady;
    const resyncBtn = document.querySelector('[data-room-resync]');
    if (resyncBtn) resyncBtn.onclick = forceResync;
    const ctrlList = document.querySelectorAll('[data-room-ctrl]');
    ctrlList.forEach(b => b.onclick = () => sendControl(b.dataset.roomCtrl, +b.dataset.delta || 0));
    const ctrlReq = $('room-ctrl-list');
    if (ctrlReq) ctrlReq.onclick = e => {
      const a = e.target.closest('[data-room-ctrl-accept]');
      const r = e.target.closest('[data-room-ctrl-reject]');
      if (a) acceptControl(a.dataset.roomCtrlAccept);
      if (r) rejectControl(r.dataset.roomCtrlReject);
    };
    const tr = document.querySelector('[data-room-tunnel-retry]');
    if (tr) tr.onclick = tunnelRetry;
    const toff = document.querySelector('[data-room-tunnel-off]');
    if (toff) toff.onclick = tunnelOff;
    const reqSearch = document.querySelector('[data-room-req-search]');
    if (reqSearch) reqSearch.onclick = requestSearch;
    const reqResults = $('room-req-results');
    if (reqResults) reqResults.onclick = e => {
      const b = e.target.closest('[data-room-req-idx]');
      if (b) sendRequest(+b.dataset.roomReqIdx);
    };
    const reqList = $('room-req-list');
    if (reqList) reqList.onclick = e => {
      const a = e.target.closest('[data-room-req-accept]');
      const r = e.target.closest('[data-room-req-reject]');
      if (a) acceptRequest(a.dataset.roomReqAccept);
      if (r) rejectRequest(r.dataset.roomReqReject);
    };
  }
  function refreshPanel() {
    const w = watchMode();
    document.querySelectorAll('[data-action="room-open"]').forEach(b => {
      b.classList.toggle('active', !!R.role);
      const label = w ? '👥 一起看' : '👥 一起听';
      b.textContent = R.role ? (label + ' · ' + (R.connected ? '已连接' : '连接中')) : label;
    });
    const rt = $('room-title');
    if (rt) rt.textContent = w ? '👥 一起看' : '👥 一起听';
    const roleEl = $('room-role');
    if (roleEl) roleEl.textContent = R.role === 'host' ? '房主' : (w ? '观众' : '听众');
    if (!$('room-status')) return;
    const st = $('room-status');
    if (st) {
      if (R.role === 'host') {
        const ids = new Set(R.members.filter(m => m.role === 'guest').map(m => m.id));
        for (const id of [...R.ready]) if (!ids.has(id)) R.ready.delete(id);
      }
      const guests = R.members.filter(m => m.role === 'guest');
      const readyN = guests.filter(m => R.ready.has(m.id)).length;
      const readyTxt = R.role === 'host' ? ' · 就绪 ' + readyN + '/' + guests.length + (R.waitReady ? ' · 等待缓冲开' : '') : (R.waitingStart ? ' · 等待同步起播' : '');
      const qTxt = R.role === 'guest' && R.remoteQuality ? ' · 画质 ' + R.remoteQuality : '';
      const sTxt = R.role === 'guest' && Math.abs((R.remoteSpeed || 1) - 1) > 0.001 ? ' · 倍速 ' + R.remoteSpeed + 'x' : '';
      st.textContent = R.hostOffline
        ? '房主重连中…'
        : (R.connected
          ? '已连接 · RTT ' + (R.rtt || '—') + 'ms · 偏移 ' + Math.round(R.offset) + 'ms · 漂移 ' + Math.round(R.drift * 1000) + 'ms' + readyTxt + qTxt + sTxt
          : (R.connecting ? '连接中…' : (R.lastErr || '已断开')));
    }
    const mm = $('room-members');
    if (mm) mm.innerHTML = R.members.map(m => {
      const stt = m.status || {};
      let cls = 'online', label = '在线';
      if (m.role === 'host') { label = '房主'; }
      else if (R.ready.has(m.id) || stt.ready) { cls = 'ready'; label = '已就绪'; }
      else if (stt.buffering) { cls = 'buffering'; label = '缓冲中'; }
      const drift = stt.drift ? ' · ' + Math.round(stt.drift) + 'ms' : '';
      return '<div class="room-member"><b>' + esc(m.name) + '</b><span class="st ' + cls + '"><i></i>' + label + drift + '</span></div>';
    }).concat(R.role === 'host' ? R.offline.map(o => '<div class="room-member"><b>' + esc(o.name) + '</b><span class="st offline"><i></i>离线</span></div>') : []).join('') || '<div class="room-note">等待加入…</div>';
    const ch = $('room-chat');
    if (ch) {
      ch.innerHTML = R.chat.map(c => '<div class="room-msg"><b>' + esc(c.name) + '</b> ' + esc(c.text) + '</div>').join('') || '<div class="room-note">还没有消息</div>';
      ch.scrollTop = ch.scrollHeight;
    }
    const rl = $('room-req-list');
    if (rl) {
      rl.innerHTML = R.requests.length ? R.requests.map(r => {
        const it = r.item || {};
        return '<div class="room-req-item"><div class="room-req-meta"><b>' + esc(it.title || '未命名') + '</b><span>' + esc(r.name || '') + ' · ' + esc(it.up || it.artist || '') + '</span></div>' +
          '<div class="room-req-btns"><button class="btn" data-room-req-accept="' + esc(r.id) + '">加入队列</button><button class="btn" data-room-req-reject="' + esc(r.id) + '">拒绝</button></div></div>';
      }).join('') : '<div class="room-note">暂无点歌申请</div>';
    }
    const rc = $('room-req-count');
    if (rc) rc.textContent = R.requests.length;
    const ccl = $('room-ctrl-list');
    if (ccl) {
      ccl.innerHTML = R.controls.length ? R.controls.map(c => '<div class="room-ctrl-item"><div class="meta"><b>' + esc(c.name || '观众') + '</b> 申请 ' + esc(controlLabel(c)) + '</div><div class="btns"><button class="btn" data-room-ctrl-accept="' + esc(c.id) + '">同意</button><button class="btn" data-room-ctrl-reject="' + esc(c.id) + '">拒绝</button></div></div>').join('') : '<div class="room-note">暂无控制申请</div>';
    }
    const ccc = $('room-ctrl-count');
    if (ccc) ccc.textContent = R.controls.length;
    const ccs = $('room-ctrl-status');
    if (ccs) ccs.textContent = R.controlStatus || '';
    const rr = $('room-req-results');
    if (rr) {
      rr.innerHTML = R.reqResults.length ? R.reqResults.map((it, i) =>
        '<div class="room-req-item"><div class="room-req-meta"><b>' + esc(it.title || '') + '</b><span>' + esc(it.up || it.artist || '') + '</span></div>' +
        '<div class="room-req-btns"><button class="btn" data-room-req-idx="' + i + '">申请</button></div></div>').join('') : '';
    }
    const rs = $('room-req-status');
    if (rs) rs.textContent = R.reqStatus || '';
  }
  async function createRoom() {
    const name = val('room-host-name') || localStorage.getItem(NAME_KEY) || '房主';
    localStorage.setItem(NAME_KEY, name);
    R.role = 'host'; R.name = name; R.keepAlive = true; R.connecting = true; R.lastErr = '';
    R.offline = []; R.controls = []; R.ready.clear(); R.pendingStart = null; R.countingDown = false;
    R.queueVersion = 0; R.stateSeq = 0; R.queueSent = false; R.lastSeq = 0;
    R.kind = Player.S.mode === 'video' ? 'watch' : 'listen';
    R.waitReady = R.kind === 'watch';
    try {
      toast('正在建立' + (R.kind === 'watch' ? '一起看' : '一起听') + '房间，约 10–20 秒…', '');
      const info = await Api.post('room/start', {});
      R.info = info; R.code = info.code; R.hostToken = info.hostToken;
      if (info.tunnel && info.tunnel.error) toast('公网隧道失败：' + info.tunnel.error + '（仍可用局域网/Tailscale 地址）', 'error');
      connect('ws://127.0.0.1:' + info.port, { role: 'host', code: info.code, token: info.hostToken, name });
      renderPanel();
    } catch (e) {
      R.role = null; R.keepAlive = false; R.connecting = false;
      toast('创建房间失败：' + ((e && e.message) || e), 'error');
      renderPanel();
    }
  }
  function normalizeRoomUrl(addr) {
    let s = String(addr || '').trim();
    if (/^https:\/\//i.test(s)) return 'wss://' + s.slice(8).replace(/\/.*$/, '');
    if (/^http:\/\//i.test(s)) return 'ws://' + s.slice(7).replace(/\/.*$/, '');
    if (/^wss?:\/\//i.test(s)) return s.replace(/\/.*$/, '');
    s = s.replace(/\/.*$/, '');
    if (!/:\d+$/.test(s)) s += ':' + ((R.info && R.info.port) || 8920);
    return 'ws://' + s;
  }
  function joinRoom() {
    let addr = val('room-addr');
    const code = val('room-code').toUpperCase();
    const name = val('room-guest-name') || localStorage.getItem(NAME_KEY) || '听众';
    if (!addr) { toast('请输入房主地址', 'error'); return; }
    if (!code) { toast('请输入房间码', 'error'); return; }
    localStorage.setItem(NAME_KEY, name);
    const url = normalizeRoomUrl(addr);
    R.role = 'guest'; R.name = name; R.code = code; R.keepAlive = true; R.connecting = true; R.lastErr = '';
    R.kind = Player.S.mode === 'video' ? 'watch' : 'listen';
    connect(url, { role: 'guest', code, name });
    renderPanel();
  }
  async function leaveRoom() {
    R.keepAlive = false;
    hudHide();
    closeSocket(true);
    stopTimers();
    const wasHost = R.role === 'host';
    R.role = null; R.code = ''; R.hostToken = ''; R.info = null; R.state = null;
    R.members = []; R.chat = []; R.offline = []; R.controls = []; R.connected = false; R.connecting = false;
    R.pendingStart = null; R.countingDown = false; R.guestReady = false; hudHide();
    if (wasHost) { try { await Api.post('room/stop', {}); } catch (e) {} }
    renderPanel();
    toast('已离开' + (wasHost && R.kind === 'watch' ? '一起看' : '一起听'), 'success');
  }
  function extractBvid(q) {
    const m = String(q || '').match(/BV[0-9A-Za-z]{10}/);
    return m ? m[0] : '';
  }
  async function requestSearch() {
    const q = val('room-req-q');
    if (!q) { toast('输入 BV 号/链接或关键词', 'error'); return; }
    R.reqStatus = '';
    const rr = $('room-req-results');
    if (rr) rr.innerHTML = '<div class="room-note">搜索中…</div>';
    try {
      let items = [];
      const bv = extractBvid(q);
      if (bv) {
        const d = await Api.get('video', { bvid: bv });
        items = [{ bvid: bv, cid: d.cid, aid: d.aid, upMid: d.upMid, title: d.title, up: d.up, duration: d.duration, pic: d.pic, type: 'bili' }];
      } else {
        const d = await Api.get('search', { keyword: q, pn: 1 });
        items = (d.items || []).slice(0, 5);
      }
      R.reqResults = items;
      if (!items.length) R.reqStatus = '没有找到结果';
      refreshPanel();
    } catch (e) {
      R.reqResults = [];
      R.reqStatus = '搜索失败：' + ((e && e.message) || e);
      refreshPanel();
    }
  }
  function sendRequest(idx) {
    const it = R.reqResults[idx];
    if (!it) return;
    send({ type: 'request', item: packItem(it) });
    R.reqStatus = '已提交，等待房主处理';
    refreshPanel();
  }
  function acceptRequest(id) {
    const r = R.requests.find(x => x.id === id);
    if (!r) return;
    const item = r.item || {};
    let added = 0;
    try {
      added = Player.insertAfterCurrent([item]);
      if (!added && !Player.S.queue.length) { Player.setQueue([item], 0); added = 1; }
    } catch (e) {}
    if (!added) { toast('当前没有可插入的队列', 'error'); return; }
    send({ type: 'request-result', id, accept: true });
    R.requests = R.requests.filter(x => x.id !== id);
    toast('已加入队列：' + (item.title || ''), 'success');
    refreshPanel();
  }
  function rejectRequest(id) {
    send({ type: 'request-result', id, accept: false });
    R.requests = R.requests.filter(x => x.id !== id);
    toast('已拒绝该点歌', '');
    refreshPanel();
  }

  async function tunnelRetry() {
    if (R.role !== 'host') return;
    if (R.members.some(m => m.role === 'guest') && !confirm('重试隧道会断开当前所有客人，需要他们用新地址重新加入。继续？')) return;
    try {
      toast('正在重建公网隧道，约 10–20 秒…', '');
      await Api.post('tunnel/stop', {});
      const t = await Api.post('tunnel/start', {});
      R.info.tunnel = t;
      if (t && t.url) toast('公网隧道已恢复', 'success');
      else toast('隧道失败：' + ((t && t.error) || '未知错误'), 'error');
      renderPanel();
    } catch (e) { toast('隧道重试失败：' + ((e && e.message) || e), 'error'); }
  }
  async function tunnelOff() {
    if (R.role !== 'host') return;
    if (R.members.some(m => m.role === 'guest') && !confirm('关闭公网隧道会断开当前所有客人，继续？')) return;
    try {
      await Api.post('tunnel/stop', {});
      R.info.tunnel = { active: false, url: '', error: '' };
      toast('已关闭公网隧道，仅局域网/Tailscale 可用', '');
      renderPanel();
    } catch (e) { toast('关闭隧道失败：' + ((e && e.message) || e), 'error'); }
  }
  function copyInvite() {
    const addrs = (R.info && R.info.ips || []).map(x => x.address + ':' + R.info.port).join(' / ');
    const tunnel = R.info && R.info.tunnel && R.info.tunnel.url;
    const text = '一起听房间 ' + R.code + '\n房主地址：' + (tunnel || addrs || '（房主查看一起听面板）') + '\n打开 BiliPlayer → 一起听 → 加入房间';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast('已复制邀请', 'success')).catch(() => toast('复制失败', 'error'));
    } else toast('当前环境不支持复制', 'error');
  }
  function sendChat() {
    const inp = $('room-chat-input');
    const text = inp ? String(inp.value || '').trim() : '';
    if (!text) return;
    send({ type: 'chat', text });
    if (inp) inp.value = '';
  }

  function toggleWaitReady() {
    if (R.role !== 'host') return;
    const wasPending = !!R.pendingStart || !!R.countingDown;
    R.waitReady = !R.waitReady;
    if (!R.waitReady) {
      cancelPrepare();
      if (wasPending) { try { Player.activeEl().play(); } catch (e) {} }
    }
    renderPanel();
    toast(R.waitReady ? '已开启：换歌/seek 会等观众缓冲' : '已关闭：立即同步起播', 'success');
  }
  function controlLabel(c) {
    if (!c) return '';
    if (c.action === 'toggle') return '暂停 / 播放';
    if (c.action === 'seek') return '跳到 ' + fmt(Math.max(0, Number(c.value) || 0));
    if (c.action === 'next') return '下一首';
    if (c.action === 'prev') return '上一首';
    return c.action;
  }
  function sendControl(action, delta) {
    if (R.role !== 'guest') return;
    let value = 0;
    if (action === 'seek') {
      const el = Player.activeEl();
      value = Math.max(0, (Number(el && el.currentTime) || 0) + (Number(delta) || 0));
    }
    send({ type: 'control-request', action, value });
    R.controlStatus = '已提交控制申请，等待房主处理…';
    refreshPanel();
    toast('已提交控制申请', '');
  }
  function acceptControl(id) {
    if (R.role !== 'host') return;
    const c = R.controls.find(x => x.id === id);
    if (!c) return;
    try {
      if (c.action === 'toggle') Player.toggle();
      else if (c.action === 'seek') Player.seek(Math.max(0, Number(c.value) || 0));
      else if (c.action === 'next') Player.step(1);
      else if (c.action === 'prev') Player.step(-1);
    } catch (e) { toast('执行控制失败：' + ((e && e.message) || e), 'error'); }
    send({ type: 'control-result', id, accept: true });
    R.controls = R.controls.filter(x => x.id !== id);
    toast('已同意 ' + (c.name || '观众') + ' 的申请', 'success');
    refreshPanel();
  }
  function rejectControl(id) {
    if (R.role !== 'host') return;
    send({ type: 'control-result', id, accept: false });
    R.controls = R.controls.filter(x => x.id !== id);
    refreshPanel();
  }
  function forceResync() {
    if (R.role !== 'host') return;
    const el = Player.activeEl();
    const tr = Player.S.track;
    if (!el || !tr) return;
    cancelPrepare();
    const playing = !el.paused;
    const pos = Number(el.currentTime) || 0;
    const speed = speedNow();
    const lead = playing ? 700 : 0;
    const startAt = Date.now() + lead;
    const futurePos = playing ? pos + (lead / 1000) * speed : pos;
    const state = {
      track: packItem(tr),
      index: Player.S.index,
      playing,
      position: futurePos,
      startAt,
      startedAt: startAt,
      rate: speed,
      speed: speedNow(),
      quality: qualityNow(),
      dmOn: dmNow(),
      mode: Player.S.mode === 'video' ? 'video' : 'audio',
      phase: playing ? 'playing' : 'paused',
      queueVersion: R.queueVersion,
      seq: nextSeq()
    };
    send({ type: 'state', state });
    R.lastPlaying = playing; R.lastPos = pos; R.lastSentAt = Date.now();
    R.lastSpeed = state.speed; R.lastQuality = state.quality; R.lastDm = state.dmOn;
    toast('已请求所有人重新同步', 'success');
  }
  async function toggleRoomMode() {
    if (R.role !== 'host') return;
    if (!Player.S.track) { toast('先播放一首歌', 'error'); return; }
    const next = Player.S.mode === 'video' ? 'audio' : 'video';
    cancelPrepare();
    try {
      await Player.setMode(next);
      R.kind = next === 'video' ? 'watch' : 'listen';
      if (next === 'video') R.waitReady = true;
      if (state.view.name !== 'nowplaying' && typeof go === 'function') go('nowplaying');
      renderPanel();
      toast(next === 'video' ? '已切换为一起看' : '已切换为一起听', 'success');
    } catch (e) {
      toast('切换失败：' + ((e && e.message) || e), 'error');
    }
  }
  function openPanel() {
    R.panelOpen = true;
    if (!R.role) R.kind = Player.S.mode === 'video' ? 'watch' : 'listen';
    renderPanel();
  }

  /* 客人禁止本地传输控制，避免和房主状态打架 */
  document.addEventListener('click', e => {
    if (R.role !== 'guest' || !R.connected) return;
    const t = e.target.closest('#pb-play,#pb-next,#pb-prev,#pb-playmode,#pb-mode-audio,#pb-mode-video,#np-mode,#np-ovl-play');
    if (t) { e.preventDefault(); e.stopPropagation(); toast('一起听中由房主控制播放', ''); }
  }, true);
  document.addEventListener('pointerdown', e => {
    if (R.role === 'guest' && R.connected && e.target.closest('#pb-track,#np-ovl-track,#np-ovl-thumb')) {
      e.preventDefault(); e.stopPropagation(); toast('一起听中由房主控制进度', '');
    }
  }, true);
  document.addEventListener('keydown', e => {
    if (R.role !== 'guest' || !R.connected) return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(tag)) {
      e.preventDefault(); e.stopPropagation(); toast('一起听中由房主控制播放', '');
    }
  }, true);

  function parseInvite(v) {
    if (v && typeof v === 'object') return { addr: v.addr || v.address || '', code: String(v.code || '').toUpperCase() };
    try {
      const u = new URL(String(v || ''));
      return { addr: u.searchParams.get('addr') || '', code: String(u.searchParams.get('code') || '').toUpperCase() };
    } catch (e) { return null; }
  }
  function acceptInvite(v) {
    const inv = parseInvite(v);
    if (!inv || !inv.addr || !inv.code) { toast('邀请链接无效', 'error'); return; }
    if (R.role) { toast('你已经在房间里了', ''); return; }
    R.pendingInvite = inv;
    R.kind = Player.S.mode === 'video' ? 'watch' : 'listen';
    openPanel();
    setTimeout(() => {
      const a = $('room-addr'); if (a) a.value = inv.addr;
      const c = $('room-code'); if (c) c.value = inv.code;
      const n = $('room-guest-name');
      if (n) n.value = localStorage.getItem(NAME_KEY) || '观众';
      const btn = document.querySelector('[data-room-join]');
      if (btn) btn.click();
    }, 180);
  }
  if (window.appAPI && window.appAPI.onRoomInvite) {
    window.appAPI.onRoomInvite(v => acceptInvite(v));
  }
  R.acceptInvite = acceptInvite;
  R.openPanel = openPanel;
  R.createRoom = createRoom;
  R.joinRoom = joinRoom;
  R.leaveRoom = leaveRoom;
})();
