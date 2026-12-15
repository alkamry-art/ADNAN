// محرك الذكاء الاصطناعي Gemini 3.5 Flash-Lite + الصوت الطبيعي الحي والحوار المفتوح
(function () {
  const { STORAGE_KEYS, DEFAULTS } = window.CommandConfig;
  let audioCtx = null;
  let activeSource = null;

  function getSettings() {
    return {
      apiKey: (localStorage.getItem(STORAGE_KEYS.GEMINI_KEY) || '').trim(),
      model: localStorage.getItem(STORAGE_KEYS.GEMINI_MODEL) || DEFAULTS.MODEL,
      voice: localStorage.getItem(STORAGE_KEYS.GEMINI_VOICE) || DEFAULTS.VOICE
    };
  }

  function stopSpeaking() {
    if (activeSource) {
      try { activeSource.stop(); } catch (_) {}
      activeSource = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  function base64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  async function playPcmOrAudioBuffer(base64Data, mimeType) {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    const rawBuffer = base64ToArrayBuffer(base64Data);

    // إذا كان الصوت بصيغة WAV/MP3/OGG القياسية
    if (mimeType && !mimeType.includes('pcm') && !mimeType.includes('L16')) {
      const decoded = await audioCtx.decodeAudioData(rawBuffer.slice(0));
      return new Promise((resolve) => {
        const src = audioCtx.createBufferSource();
        src.buffer = decoded;
        src.connect(audioCtx.destination);
        activeSource = src;
        src.onended = () => { activeSource = null; resolve(); };
        src.start(0);
      });
    }

    // فك ترميز PCM 16-bit 24kHz القادم من Gemini Native Audio
    const view = new DataView(rawBuffer);
    const sampleCount = Math.floor(rawBuffer.byteLength / 2);
    const audioBuffer = audioCtx.createBuffer(1, sampleCount, 24000);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      const int16 = view.getInt16(i * 2, true);
      channelData[i] = int16 / 32768;
    }

    return new Promise((resolve) => {
      const src = audioCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(audioCtx.destination);
      activeSource = src;
      src.onended = () => { activeSource = null; resolve(); };
      src.start(0);
    });
  }

  function speakBrowserFallback(text) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) {
        resolve();
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'ar-SA';
      utter.rate = 1.02;
      const voices = window.speechSynthesis.getVoices();
      const arVoice = voices.find((v) => v.lang && v.lang.startsWith('ar'));
      if (arVoice) utter.voice = arVoice;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });
  }

  window.GeminiEngine = {
    getSettings,
    stopSpeaking,

    async askText(prompt, systemContext = '') {
      const { apiKey, model } = getSettings();
      if (!apiKey) {
        throw new Error('MISSING_API_KEY');
      }

      const fullSystem =
        'أنت المساعد الشخصي الذكي لأبي أحمد في لوحة القيادة الخاصة به بالطائف. ' +
        'أجب باللغة العربية بأسلوب ودود، عملي، وموجز يناسب القراءة الصوتية السريعة. ' +
        systemContext;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: fullSystem }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 450
          }
        })
      });

      const data = await res.json();
      if (!res.ok) {
        const msg = data?.error?.message || `خطأ من الخادم (${res.status})`;
        throw new Error(msg);
      }

      const reply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || 'لم يصل رد نصي.';
      return reply.trim();
    },

    async speak(text, onStateChange) {
      stopSpeaking();
      const cleanText = text.replace(/[*#_`]/g, '').trim();
      if (!cleanText) return;

      if (onStateChange) onStateChange('speaking');

      const { apiKey, voice } = getSettings();
      if (apiKey) {
        try {
          // محاولة استخدام Gemini Native Audio
          const audioModels = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-flash'];
          for (const aModel of audioModels) {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${aModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: `اقرأ النص التالي بنبرة عربية طبيعية وواضحة دون إضافات: ${cleanText}` }] }],
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: voice }
                    }
                  }
                }
              })
            });

            if (res.ok) {
              const data = await res.json();
              const parts = data?.candidates?.[0]?.content?.parts || [];
              const audioPart = parts.find((p) => p.inlineData && p.inlineData.data);
              if (audioPart) {
                await playPcmOrAudioBuffer(audioPart.inlineData.data, audioPart.inlineData.mimeType || 'audio/pcm');
                if (onStateChange) onStateChange('idle');
                return;
              }
            }
          }
        } catch (err) {
          console.warn('Fallback to browser TTS:', err);
        }
      }

      await speakBrowserFallback(cleanText);
      if (onStateChange) onStateChange('idle');
    }
  };
})();
