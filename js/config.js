// الإعدادات الأساسية للوحة قيادة أبو أحمد
window.CommandConfig = {
  STORAGE_KEYS: {
    GEMINI_KEY: 'abuahmad_gemini_api_key',
    GEMINI_MODEL: 'abuahmad_gemini_model',
    GEMINI_VOICE: 'abuahmad_gemini_voice',
    SUPABASE_URL: 'abuahmad_supabase_url',
    SUPABASE_ANON: 'abuahmad_supabase_anon_key',
    WORKSPACE_ID: 'abuahmad_workspace_id',
    TASKS: 'abuahmad_tasks_v1',
    SNIPPETS: 'abuahmad_snippets_v1',
    LAST_YT: 'abuahmad_last_yt'
  },
  DEFAULTS: {
    MODEL: 'gemini-3.5-flash-lite',
    VOICE: 'Charon',
    WORKSPACE_ID: 'abu_ahmad_main',
    CITY_NAME: 'الطائف',
    LAT: 21.2703,
    LNG: 40.4158,
    TZ_OFFSET: 3
  },
  IPAD_SHORTCUTS: [
    { name: 'الإعدادات', icon: '⚙️', url: 'App-Prefs:', fallback: 'افتح تطبيق الإعدادات من شاشة الآيباد' },
    { name: 'الواي فاي', icon: '📶', url: 'App-Prefs:WIFI', fallback: 'افتح مركز التحكم أو الإعدادات للواي فاي' },
    { name: 'البلوتوث', icon: '🔵', url: 'App-Prefs:Bluetooth', fallback: 'افتح مركز التحكم للبلوتوث' },
    { name: 'الاختصارات', icon: '⚡', url: 'shortcuts://', fallback: 'https://www.icloud.com' },
    { name: 'الصور', icon: '🖼️', url: 'photos-redirect://', fallback: 'https://www.icloud.com/photos' },
    { name: 'الملاحظات', icon: '📝', url: 'mobilenotes://', fallback: 'https://www.icloud.com/notes' },
    { name: 'يوتيوب', icon: '▶️', url: 'youtube://', fallback: 'https://www.youtube.com' },
    { name: 'درايف', icon: '☁️', url: 'googledrive://', fallback: 'https://drive.google.com' }
  ]
};
