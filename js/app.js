// المنطق الرئيسي للوحة قيادة أبو أحمد
(function () {
  const { STORAGE_KEYS, DEFAULTS, IPAD_SHORTCUTS } = window.CommandConfig;

  let tasks = [];
  let snippets = [];
  let liveSessionActive = false;
  let recognition = null;
  let focusInterval = null;
  let focusRemaining = 25 * 60;
  let ambientCtx = null;
  let ambientNode = null;
  let lastLatencyMs = 28;
  let batteryPercentText = 'متصل بالتيار / جاهز';

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function uuid() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  // 1. حساب مواقيت الصلاة الفلكية الدقيقة لمدينة الطائف (أم القرى)
  function computeTaifPrayers(date) {
    const lat = DEFAULTS.LAT * (Math.PI / 180);
    const lng = DEFAULTS.LNG;
    const tz = DEFAULTS.TZ_OFFSET;

    const start = new Date(date.getFullYear(), 0, 0);
    const dayOfYear = Math.floor((date - start) / 86400000);
    const g = ((2 * Math.PI) / 365.25) * (dayOfYear - 1);

    const decl =
      0.006918 -
      0.399912 * Math.cos(g) +
      0.070257 * Math.sin(g) -
      0.006758 * Math.cos(2 * g) +
      0.000907 * Math.sin(2 * g);

    const eqTime =
      229.18 *
      (0.000075 +
        0.001868 * Math.cos(g) -
        0.032077 * Math.sin(g) -
        0.014615 * Math.cos(2 * g) -
        0.040849 * Math.sin(2 * g));

    const noon = 12 + tz - lng / 15 - eqTime / 60;

    function hourAngle(angleDeg) {
      const rad = angleDeg * (Math.PI / 180);
      const cosH = (Math.sin(rad) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl));
      const clamped = Math.max(-1, Math.min(1, cosH));
      return (Math.acos(clamped) * 180) / Math.PI / 15;
    }

    const fajr = noon - hourAngle(-18.5);
    const dhuhr = noon + 0.03;
    const asrShadow = 1 + Math.tan(Math.abs(lat - decl));
    const asrAngle = (Math.atan(1 / asrShadow) * 180) / Math.PI;
    const asr = noon + hourAngle(asrAngle);
    const maghrib = noon + hourAngle(-0.833);
    const isha = maghrib + 1.5; // توقيت أم القرى (+90 دقيقة بعد المغرب)

    function fmt(decHour) {
      const totalMins = Math.round(decHour * 60);
      const h24 = ((Math.floor(totalMins / 60) % 24) + 24) % 24;
      const m = ((totalMins % 60) + 60) % 60;
      const period = h24 >= 12 ? 'م' : 'ص';
      const h12 = h24 % 12 || 12;
      return {
        h24,
        m,
        totalMins: h24 * 60 + m,
        label: `${h12}:${String(m).padStart(2, '0')} ${period}`
      };
    }

    return [
      { key: 'fajr', name: 'الفجر', ...fmt(fajr) },
      { key: 'dhuhr', name: 'الظهر', ...fmt(dhuhr) },
      { key: 'asr', name: 'العصر', ...fmt(asr) },
      { key: 'maghrib', name: 'المغرب', ...fmt(maghrib) },
      { key: 'isha', name: 'العشاء', ...fmt(isha) }
    ];
  }

  function updateClocksAndPrayers() {
    const now = new Date();
    const taifTime = now.toLocaleTimeString('ar-SA', {
      timeZone: 'Asia/Riyadh',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    $('main-clock').textContent = taifTime;

    const hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(now);
    $('main-date').textContent = `${hijri} • الطائف`;

    // الساعات العالمية
    $('clock-taif').textContent = now.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Riyadh',
      hour: '2-digit',
      minute: '2-digit'
    });
    $('clock-london').textContent = now.toLocaleTimeString('en-US', {
      timeZone: 'Europe/London',
      hour: '2-digit',
      minute: '2-digit'
    });
    $('clock-tunis').textContent = now.toLocaleTimeString('en-US', {
      timeZone: 'Africa/Tunis',
      hour: '2-digit',
      minute: '2-digit'
    });

    // مواقيت الصلاة
    const prayers = computeTaifPrayers(now);
    const riyadhParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Riyadh',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);
    const curH = Number(riyadhParts.find((p) => p.type === 'hour').value);
    const curM = Number(riyadhParts.find((p) => p.type === 'minute').value);
    const nowMins = curH * 60 + curM;

    let nextP = prayers.find((p) => p.totalMins > nowMins);
    let diffMins = 0;
    if (nextP) {
      diffMins = nextP.totalMins - nowMins;
    } else {
      nextP = prayers[0];
      diffMins = 24 * 60 - nowMins + nextP.totalMins;
    }

    const remH = Math.floor(diffMins / 60);
    const remM = diffMins % 60;
    const remStr = remH > 0 ? `${remH} س و ${remM} د` : `${remM} دقيقة`;
    $('next-prayer-name').textContent = `الصلاة القادمة: ${nextP.name} (${nextP.label})`;
    $('next-prayer-rem').textContent = `باقي ${remStr}`;

    const listEl = $('prayer-list');
    listEl.innerHTML = prayers
      .map(
        (p) => `
        <div class="prayer-item ${p.key === nextP.key ? 'active' : ''}">
          <span>${p.name}</span>
          <strong>${p.label}</strong>
        </div>`
      )
      .join('');
  }

  // 2. مراقبة البطارية والشبكة
  async function initTelemetry() {
    if ('getBattery' in navigator) {
      try {
        const bat = await navigator.getBattery();
        const refreshBat = () => {
          const pct = Math.round(bat.level * 100);
          batteryPercentText = `${pct}% ${bat.charging ? '(يشحن ⚡)' : ''}`;
          $('battery-val').textContent = `${pct}%`;
          $('battery-sub').textContent = bat.charging ? 'متصل بالشاحن' : 'طاقة البطارية';
        };
        refreshBat();
        bat.addEventListener('levelchange', refreshBat);
        bat.addEventListener('chargingchange', refreshBat);
      } catch (_) {}
    } else {
      $('battery-val').textContent = 'iPadOS';
      $('battery-sub').textContent = 'شريحة M1 جاهزة';
    }

    async function measurePing() {
      const t0 = performance.now();
      try {
        await fetch('./manifest.json?t=' + Date.now(), { cache: 'no-store' });
        lastLatencyMs = Math.max(4, Math.round(performance.now() - t0));
        $('net-val').textContent = `${lastLatencyMs} ms`;
        $('net-sub').textContent = navigator.onLine ? 'اتصال مستقر' : 'وضع محلي';
      } catch (_) {
        $('net-val').textContent = 'محلي';
        $('net-sub').textContent = 'يعمل بدون إنترنت';
      }
    }
    measurePing();
    setInterval(measurePing, 15000);
  }

  // 3. إدارة المهام وخزنة النصوص (محلي + Supabase)
  async function loadTasksAndSnippets() {
    try {
      tasks = JSON.parse(localStorage.getItem(STORAGE_KEYS.TASKS) || '[]');
    } catch (_) {
      tasks = [];
    }
    if (tasks.length === 0) {
      tasks = [
        { id: uuid(), text: 'مراجعة إعدادات لوحة القيادة على الآيباد', done: false },
        { id: uuid(), text: 'تجهيز تغطية الفعالية القادمة', done: false }
      ];
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    }

    try {
      snippets = JSON.parse(localStorage.getItem(STORAGE_KEYS.SNIPPETS) || '[]');
    } catch (_) {
      snippets = [];
    }
    if (snippets.length === 0) {
      snippets = [
        { id: uuid(), label: 'وسوم الخمري كام', content: '#الخمري_كام #الطائف #تصوير_سينمائي' },
        { id: uuid(), label: 'طلب تلخيص', content: 'لخص لي هذا النص في 3 نقاط واضحة ومباشرة:' }
      ];
      localStorage.setItem(STORAGE_KEYS.SNIPPETS, JSON.stringify(snippets));
    }

    renderTasks();
    renderSnippets();
    updateCloudBadge();

    if (window.SupabaseSync.isEnabled()) {
      try {
        const [remoteTasks, remoteSnippets] = await Promise.all([
          window.SupabaseSync.pullTasks(),
          window.SupabaseSync.pullSnippets()
        ]);
        if (Array.isArray(remoteTasks)) {
          tasks = remoteTasks;
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
          renderTasks();
        }
        if (Array.isArray(remoteSnippets) && remoteSnippets.length > 0) {
          snippets = remoteSnippets;
          localStorage.setItem(STORAGE_KEYS.SNIPPETS, JSON.stringify(snippets));
          renderSnippets();
        }
      } catch (err) {
        console.warn('Supabase sync pull skipped:', err.message);
      }
    }
  }

  function updateCloudBadge() {
    const badge = $('sync-status-pill');
    if (window.SupabaseSync.isEnabled()) {
      badge.textContent = '☁️ مزامنة Supabase مفعّلة';
      badge.classList.add('cloud-active');
    } else {
      badge.textContent = '💾 حفظ محلي على الجهاز';
      badge.classList.remove('cloud-active');
    }
  }

  function renderTasks() {
    const ul = $('task-list');
    ul.innerHTML = tasks
      .map(
        (t) => `
        <li class="task-item ${t.done ? 'done' : ''}">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex:1;">
            <input type="checkbox" ${t.done ? 'checked' : ''} data-toggle-task="${t.id}" />
            <span>${escapeHtml(t.text)}</span>
          </label>
          <button class="btn-glass" style="padding:4px 8px;font-size:0.75rem;" data-del-task="${t.id}">✕</button>
        </li>`
      )
      .join('');
  }

  function renderSnippets() {
    const box = $('snippets-list');
    box.innerHTML = snippets
      .map(
        (s) => `
        <div class="snippet-item">
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            <strong>${escapeHtml(s.label)}</strong>
            <div style="color:var(--text-muted);font-size:0.75rem;">${escapeHtml(s.content)}</div>
          </div>
          <div style="display:flex;gap:4px;">
            <button class="btn-glass" style="padding:4px 8px;font-size:0.75rem;" data-copy-snip="${s.id}">نسخ</button>
            <button class="btn-glass" style="padding:4px 7px;font-size:0.75rem;" data-del-snip="${s.id}">✕</button>
          </div>
        </div>`
      )
      .join('');
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  // 4. النطق عند لمس أي بطاقة (Tap-to-Speak)
  function speakCardSummary(cardType) {
    let summary = '';
    if (cardType === 'prayer') {
      const nextP = $('next-prayer-name').textContent;
      const remP = $('next-prayer-rem').textContent;
      summary = `الساعة الآن في الطائف ${$('main-clock').textContent}. ${nextP}، و${remP}.`;
    } else if (cardType === 'world') {
      summary = `توقيت الطائف ${$('clock-taif').textContent}، وتوقيت لندن ${$('clock-london').textContent}، وتوقيت تونس ${$('clock-tunis').textContent}.`;
    } else if (cardType === 'telemetry') {
      summary = `حالة الجهاز ممتازة، ${batteryPercentText}، وزمن استجابة الشبكة ${lastLatencyMs} مللي ثانية.`;
    } else if (cardType === 'tasks') {
      const pending = tasks.filter((t) => !t.done);
      if (pending.length === 0) {
        summary = 'لا توجد لديك مهام معلقة حالياً، يومك منظم بالكامل يا أبو أحمد.';
      } else {
        const list = pending.slice(0, 3).map((t) => t.text).join('، و');
        summary = `لديك ${pending.length} مهام قادمة، أهمها: ${list}.`;
      }
    } else if (cardType === 'briefing') {
      const pending = tasks.filter((t) => !t.done);
      const nextP = $('next-prayer-name').textContent;
      const remP = $('next-prayer-rem').textContent;
      summary =
        `أهلاً بك يا أبو أحمد. ${nextP} و${remP}. ` +
        `الشبكة مستقرة بسرعة استجابة ${lastLatencyMs} مللي ثانية. ` +
        (pending.length > 0 ? `ولديك ${pending.length} مهام مسجلة، أولها: ${pending[0].text}.` : 'قائمة مهامك خالية وجاهزة.');
    }

    if (summary) {
      setOrbState('speaking', 'جيميناي يقرأ التقرير...');
      window.GeminiEngine.speak(summary, (st) => {
        if (st === 'idle') setOrbState('idle', 'اضغط على الدائرة لبدء الحوار الحي');
      });
    }
  }

  // 5. المحادثة النصية والحوار الصوتي الحي مع كرة جيميناي
  function setOrbState(state, statusText) {
    const orb = $('gemini-orb');
    orb.classList.remove('listening', 'thinking', 'speaking');
    if (state !== 'idle') orb.classList.add(state);
    if (statusText) $('orb-status').textContent = statusText;
  }

  function appendChat(role, text) {
    const feed = $('chat-feed');
    const div = document.createElement('div');
    div.className = `msg ${role}`;
    div.textContent = text;
    feed.appendChild(div);
    feed.scrollTop = feed.scrollHeight;
  }

  async function handleUserPrompt(promptText, autoResumeListening = false) {
    const clean = promptText.trim();
    if (!clean) return;
    appendChat('user', clean);
    setOrbState('thinking', 'جيميناي يفكر...');

    const pendingTasks = tasks.filter((t) => !t.done).map((t) => t.text).join(' | ');
    const context = `الوقت الحالي: ${$('main-clock').textContent}. ${$('next-prayer-name').textContent}. المهام الحالية: ${pendingTasks || 'لا يوجد'}.`;

    try {
      const reply = await window.GeminiEngine.askText(clean, context);
      appendChat('ai', reply);
      await window.GeminiEngine.speak(reply, (st) => {
        if (st === 'speaking') setOrbState('speaking', 'جيميناي يتحدث الآن...');
      });
    } catch (err) {
      if (err.message === 'MISSING_API_KEY') {
        appendChat('ai', 'يرجى إدخال مفتاح Gemini API أولاً من زر ⚙️ الإعدادات في الأعلى.');
        openSettingsModal();
        liveSessionActive = false;
      } else {
        appendChat('ai', `تنبيه: ${err.message}`);
      }
    }

    if (liveSessionActive && autoResumeListening) {
      startVoiceRecognition(true);
    } else {
      setOrbState('idle', 'اضغط على الدائرة لبدء الحوار الحي');
    }
  }

  function startVoiceRecognition(isLiveLoop = false) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('متصفحك لا يدعم التعرف الصوتي المباشر، يمكنك الكتابة في المربع.');
      liveSessionActive = false;
      setOrbState('idle', 'اضغط على الدائرة لبدء الحوار الحي');
      return;
    }

    if (recognition) {
      try { recognition.abort(); } catch (_) {}
    }

    recognition = new SpeechRec();
    recognition.lang = 'ar-SA';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setOrbState('listening', isLiveLoop ? 'الحوار الحي مفتوح — تفضل بالكلام...' : 'أستمع إليك الآن...');

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      handleUserPrompt(transcript, isLiveLoop);
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' && liveSessionActive && isLiveLoop) {
        startVoiceRecognition(true);
        return;
      }
      liveSessionActive = false;
      setOrbState('idle', 'تم إيقاف الاستماع');
    };

    recognition.onend = () => {
      if (!liveSessionActive && $('gemini-orb').classList.contains('listening')) {
        setOrbState('idle', 'اضغط على الدائرة لبدء الحوار الحي');
      }
    };

    try {
      recognition.start();
    } catch (_) {}
  }

  function toggleLiveConversation() {
    if (liveSessionActive) {
      liveSessionActive = false;
      window.GeminiEngine.stopSpeaking();
      if (recognition) {
        try { recognition.abort(); } catch (_) {}
      }
      setOrbState('idle', 'تم إيقاف الحوار الحي');
      showToast('تم إيقاف الجلسة الصوتية');
    } else {
      liveSessionActive = true;
      showToast('بدأ الحوار الحي مع جيميناي 🎙️');
      startVoiceRecognition(true);
    }
  }

  // 6. مشغل يوتيوب المصغر بدون خطأ 153
  function extractYouTubeId(input) {
    const reg = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
    const match = input.match(reg);
    return match ? match[1] : null;
  }

  function handleYouTubeAction() {
    const query = $('yt-input').value.trim();
    const wrap = $('yt-frame-wrap');
    if (!query) {
      showToast('اكتب كلمة بحث أو الصق رابط يوتيوب');
      return;
    }

    const videoId = extractYouTubeId(query);
    const isHttp = location.protocol.startsWith('http');

    if (videoId && isHttp) {
      localStorage.setItem(STORAGE_KEYS.LAST_YT, videoId);
      wrap.innerHTML = `
        <iframe
          src="https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowfullscreen
          referrerpolicy="strict-origin-when-cross-origin">
        </iframe>`;
    } else if (videoId && !isHttp) {
      wrap.innerHTML = `
        <div class="yt-placeholder">
          <img src="https://img.youtube.com/vi/${videoId}/hqdefault.jpg" alt="معاينة" style="max-height:110px;border-radius:10px;margin-bottom:8px;" />
          <div><a class="btn-primary" href="https://www.youtube.com/watch?v=${videoId}" target="_blank" rel="noopener">تشغيل المقطع في يوتيوب / PiP ▶️</a></div>
        </div>`;
    } else {
      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
      wrap.innerHTML = `
        <div class="yt-placeholder">
          <p style="margin-bottom:10px;">نتائج البحث عن: <strong>${escapeHtml(query)}</strong></p>
          <a class="btn-primary" href="${searchUrl}" target="_blank" rel="noopener">فتح نتائج البحث في يوتيوب 🔍</a>
        </div>`;
    }
  }

  // 7. قارئ ومُلخّص الحافظة الفوري
  async function handleClipboardAction(summarize = false) {
    let clipText = '';
    try {
      clipText = await navigator.clipboard.readText();
    } catch (_) {
      clipText = $('clipboard-manual').value.trim();
    }
    if (!clipText) {
      showToast('الحافظة فارغة أو محمية؛ الصق النص في المربع أدناه');
      $('clipboard-manual').focus();
      return;
    }
    $('clipboard-manual').value = clipText;
    if (summarize) {
      handleUserPrompt(`لخص لي النص التالي بصوت واضح ونقاط مختصرة:

${clipText}`, false);
    } else {
      window.GeminiEngine.speak(clipText);
    }
  }

  // 8. مؤقت التركيز والأصوات المحيطية المولدة برمجياً (بدون إنترنت)
  function updateFocusDisplay() {
    const m = Math.floor(focusRemaining / 60);
    const s = focusRemaining % 60;
    $('focus-display').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function startFocusTimer(minutes) {
    clearInterval(focusInterval);
    if (minutes) focusRemaining = minutes * 60;
    updateFocusDisplay();
    focusInterval = setInterval(() => {
      if (focusRemaining > 0) {
        focusRemaining--;
        updateFocusDisplay();
      } else {
        clearInterval(focusInterval);
        window.GeminiEngine.speak('انتهى وقت جلسة التركيز يا أبو أحمد، أحسنت!');
      }
    }, 1000);
    showToast('بدأ مؤقت التركيز ⏱️');
  }

  function toggleAmbientSound(mode) {
    if (ambientNode) {
      try { ambientNode.disconnect(); } catch (_) {}
      ambientNode = null;
    }
    if (mode === 'off') {
      showToast('تم إيقاف الصوت المحيطي');
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!ambientCtx) ambientCtx = new Ctx();
    if (ambientCtx.state === 'suspended') ambientCtx.resume();

    const bufferSize = 2 * ambientCtx.sampleRate;
    const noiseBuffer = ambientCtx.createBuffer(1, bufferSize, ambientCtx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = output[i];
      output[i] *= mode === 'rain' ? 0.18 : 0.1;
    }

    const whiteNoise = ambientCtx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;
    whiteNoise.loop = true;

    const filter = ambientCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = mode === 'rain' ? 850 : 320;

    whiteNoise.connect(filter);
    filter.connect(ambientCtx.destination);
    whiteNoise.start(0);
    ambientNode = filter;
    showToast(mode === 'rain' ? 'تم تشغيل صوت المطر الهادئ 🌧️' : 'تم تشغيل موجات التركيز العميق 🎧');
  }

  // 9. نافذة الإعدادات الموحدة (Gemini API + Supabase)
  function openSettingsModal() {
    $('cfg-gemini-key').value = localStorage.getItem(STORAGE_KEYS.GEMINI_KEY) || '';
    $('cfg-gemini-model').value = localStorage.getItem(STORAGE_KEYS.GEMINI_MODEL) || DEFAULTS.MODEL;
    $('cfg-gemini-voice').value = localStorage.getItem(STORAGE_KEYS.GEMINI_VOICE) || DEFAULTS.VOICE;
    $('cfg-sb-url').value = localStorage.getItem(STORAGE_KEYS.SUPABASE_URL) || '';
    $('cfg-sb-anon').value = localStorage.getItem(STORAGE_KEYS.SUPABASE_ANON) || '';
    $('settings-modal').classList.add('open');
  }

  function saveSettingsModal() {
    localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, $('cfg-gemini-key').value.trim());
    localStorage.setItem(STORAGE_KEYS.GEMINI_MODEL, $('cfg-gemini-model').value);
    localStorage.setItem(STORAGE_KEYS.GEMINI_VOICE, $('cfg-gemini-voice').value);
    localStorage.setItem(STORAGE_KEYS.SUPABASE_URL, $('cfg-sb-url').value.trim());
    localStorage.setItem(STORAGE_KEYS.SUPABASE_ANON, $('cfg-sb-anon').value.trim());
    $('settings-modal').classList.remove('open');
    showToast('تم حفظ الإعدادات بنجاح ✅');
    loadTasksAndSnippets();
  }

  // 10. تهيئة اختصارات الآيباد والأحداث
  function initShortcutsGrid() {
    const grid = $('ipad-apps-grid');
    grid.innerHTML = IPAD_SHORTCUTS.map(
      (app) => `
        <a class="app-shortcut" href="${app.url}" data-fallback="${app.fallback}">
          <span class="ico">${app.icon}</span>
          <span>${app.name}</span>
        </a>`
    ).join('');
  }

  document.addEventListener('DOMContentLoaded', () => {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    updateClocksAndPrayers();
    setInterval(updateClocksAndPrayers, 1000);
    initTelemetry();
    initShortcutsGrid();
    loadTasksAndSnippets();
    updateFocusDisplay();

    // استعادة آخر مقطع يوتيوب محفوظ
    const savedYt = localStorage.getItem(STORAGE_KEYS.LAST_YT);
    if (savedYt && location.protocol.startsWith('http')) {
      $('yt-input').value = `https://youtu.be/${savedYt}`;
      handleYouTubeAction();
    }

    // أزرار الشريط العلوي
    $('btn-toggle-drawer').addEventListener('click', () => {
      $('side-drawer').classList.add('open');
      $('drawer-backdrop').classList.add('open');
    });
    const closeDrawer = () => {
      $('side-drawer').classList.remove('open');
      $('drawer-backdrop').classList.remove('open');
    };
    $('btn-close-drawer').addEventListener('click', closeDrawer);
    $('drawer-backdrop').addEventListener('click', closeDrawer);

    $('btn-briefing-top').addEventListener('click', () => speakCardSummary('briefing'));
    $('btn-briefing-drawer').addEventListener('click', () => { closeDrawer(); speakCardSummary('briefing'); });
    $('btn-open-settings').addEventListener('click', openSettingsModal);
    $('btn-close-settings').addEventListener('click', () => $('settings-modal').classList.remove('open'));
    $('btn-save-settings').addEventListener('click', saveSettingsModal);

    // أزرار النطق الصوتي على البطاقات
    document.querySelectorAll('[data-speak-card]').forEach((btn) => {
      btn.addEventListener('click', () => speakCardSummary(btn.getAttribute('data-speak-card')));
    });

    // كرة جيميناي والشات
    $('gemini-orb').addEventListener('click', toggleLiveConversation);
    $('btn-send-chat').addEventListener('click', () => {
      const val = $('chat-input').value;
      $('chat-input').value = '';
      handleUserPrompt(val, false);
    });
    $('chat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const val = $('chat-input').value;
        $('chat-input').value = '';
        handleUserPrompt(val, false);
      }
    });
    $('btn-mic-once').addEventListener('click', () => {
      liveSessionActive = false;
      startVoiceRecognition(false);
    });

    // يوتيوب
    $('btn-yt-go').addEventListener('click', handleYouTubeAction);
    $('yt-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleYouTubeAction();
    });

    // المهام
    $('btn-add-task').addEventListener('click', async () => {
      const text = $('task-input').value.trim();
      if (!text) return;
      $('task-input').value = '';
      const task = { id: uuid(), text, done: false };
      tasks.push(task);
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
      renderTasks();
      try { await window.SupabaseSync.insertTask(task); } catch (_) {}
    });

    $('task-list').addEventListener('change', async (e) => {
      const id = e.target.getAttribute('data-toggle-task');
      if (!id) return;
      const item = tasks.find((t) => t.id === id);
      if (item) {
        item.done = e.target.checked;
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
        renderTasks();
        try { await window.SupabaseSync.updateTask(id, item.done); } catch (_) {}
      }
    });

    $('task-list').addEventListener('click', async (e) => {
      const id = e.target.getAttribute('data-del-task');
      if (!id) return;
      tasks = tasks.filter((t) => t.id !== id);
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
      renderTasks();
      try { await window.SupabaseSync.deleteTask(id); } catch (_) {}
    });

    // الحافظة
    $('btn-clip-read').addEventListener('click', () => handleClipboardAction(false));
    $('btn-clip-sum').addEventListener('click', () => handleClipboardAction(true));

    // مؤقت التركيز والصوت المحيطي
    $('btn-focus-25').addEventListener('click', () => startFocusTimer(25));
    $('btn-focus-45').addEventListener('click', () => startFocusTimer(45));
    $('btn-focus-stop').addEventListener('click', () => {
      clearInterval(focusInterval);
      showToast('تم إيقاف المؤقت');
    });
    $('btn-amb-rain').addEventListener('click', () => toggleAmbientSound('rain'));
    $('btn-amb-deep').addEventListener('click', () => toggleAmbientSound('deep'));
    $('btn-amb-off').addEventListener('click', () => toggleAmbientSound('off'));

    // خزنة النصوص والوسوم
    $('btn-add-snip').addEventListener('click', async () => {
      const label = $('snip-label').value.trim();
      const content = $('snip-content').value.trim();
      if (!label || !content) return;
      $('snip-label').value = '';
      $('snip-content').value = '';
      const snip = { id: uuid(), label, content };
      snippets.push(snip);
      localStorage.setItem(STORAGE_KEYS.SNIPPETS, JSON.stringify(snippets));
      renderSnippets();
      try { await window.SupabaseSync.insertSnippet(snip); } catch (_) {}
    });

    $('snippets-list').addEventListener('click', async (e) => {
      const copyId = e.target.getAttribute('data-copy-snip');
      if (copyId) {
        const s = snippets.find((x) => x.id === copyId);
        if (s) {
          await navigator.clipboard.writeText(s.content);
          showToast(`تم نسخ: ${s.label} 📋`);
        }
      }
      const delId = e.target.getAttribute('data-del-snip');
      if (delId) {
        snippets = snippets.filter((x) => x.id !== delId);
        localStorage.setItem(STORAGE_KEYS.SNIPPETS, JSON.stringify(snippets));
        renderSnippets();
        try { await window.SupabaseSync.deleteSnippet(delId); } catch (_) {}
      }
    });
  });
})();
