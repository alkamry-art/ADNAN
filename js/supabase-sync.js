// طبقة المزامنة السحابية الاختيارية مع Supabase
(function () {
  const { STORAGE_KEYS, DEFAULTS } = window.CommandConfig;

  function getCreds() {
    const url = (localStorage.getItem(STORAGE_KEYS.SUPABASE_URL) || '').trim().replace(/\/$/, '');
    const key = (localStorage.getItem(STORAGE_KEYS.SUPABASE_ANON) || '').trim();
    const workspace = (localStorage.getItem(STORAGE_KEYS.WORKSPACE_ID) || DEFAULTS.WORKSPACE_ID).trim();
    return { url, key, workspace, enabled: Boolean(url && key) };
  }

  async function sbFetch(path, options = {}) {
    const { url, key } = getCreds();
    if (!url || !key) throw new Error('Supabase غير مفعّل');
    const headers = Object.assign(
      {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      options.headers || {}
    );
    const res = await fetch(`${url}/rest/v1/${path}`, Object.assign({}, options, { headers }));
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Supabase Error (${res.status}): ${errText}`);
    }
    if (res.status === 204) return null;
    return res.json();
  }

  window.SupabaseSync = {
    isEnabled() {
      return getCreds().enabled;
    },

    async pullTasks() {
      const { enabled, workspace } = getCreds();
      if (!enabled) return null;
      return sbFetch(`command_tasks?workspace_id=eq.${encodeURIComponent(workspace)}&order=created_at.asc`);
    },

    async insertTask(task) {
      const { enabled, workspace } = getCreds();
      if (!enabled) return null;
      return sbFetch('command_tasks', {
        method: 'POST',
        body: JSON.stringify({
          id: task.id,
          workspace_id: workspace,
          text: task.text,
          done: Boolean(task.done)
        })
      });
    },

    async updateTask(id, done) {
      const { enabled } = getCreds();
      if (!enabled) return null;
      return sbFetch(`command_tasks?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ done: Boolean(done) })
      });
    },

    async deleteTask(id) {
      const { enabled } = getCreds();
      if (!enabled) return null;
      return sbFetch(`command_tasks?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
    },

    async pullSnippets() {
      const { enabled, workspace } = getCreds();
      if (!enabled) return null;
      return sbFetch(`command_snippets?workspace_id=eq.${encodeURIComponent(workspace)}&order=created_at.asc`);
    },

    async insertSnippet(snippet) {
      const { enabled, workspace } = getCreds();
      if (!enabled) return null;
      return sbFetch('command_snippets', {
        method: 'POST',
        body: JSON.stringify({
          id: snippet.id,
          workspace_id: workspace,
          label: snippet.label,
          content: snippet.content
        })
      });
    },

    async deleteSnippet(id) {
      const { enabled } = getCreds();
      if (!enabled) return null;
      return sbFetch(`command_snippets?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
    }
  };
})();
