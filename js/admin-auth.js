// ============================================================
// admin-auth.js — Server-validated admin login & session tokens
// ============================================================

const AdminAuth = {
  STORAGE_KEY: 'slam_admin',

  getSession() {
    try {
      const raw = sessionStorage.getItem(this.STORAGE_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw);
      if (!session || !session.sessionToken || !session.email) return null;
      return session;
    } catch (e) {
      return null;
    }
  },

  saveSession(session) {
    sessionStorage.setItem(this.STORAGE_KEY, JSON.stringify(session));
  },

  clearSession() {
    sessionStorage.removeItem(this.STORAGE_KEY);
  },

  async login(email, password) {
    const res = await fetch(CONFIG.SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({
        action: 'adminLogin',
        email: (email || '').trim().toLowerCase(),
        password: password || '',
      }),
    });
    const json = await res.json();
    if (json.error || !json.sessionToken) {
      throw new Error(json.error || 'Login failed');
    }
    const session = {
      email: json.email,
      name: json.name,
      sessionToken: json.sessionToken,
    };
    this.saveSession(session);
    return session;
  },

  authParams() {
    const session = this.getSession();
    if (!session) return {};
    return { adminSession: session.sessionToken };
  },

  authQuery() {
    const params = this.authParams();
    if (!params.adminSession) return '';
    return 'adminSession=' + encodeURIComponent(params.adminSession);
  },
};
