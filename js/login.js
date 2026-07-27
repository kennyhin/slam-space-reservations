// ============================================================
// login.js — Shared staff login UI (teacher vs admin)
// ============================================================

const LoginUI = {
  init() {
    const roleSelect = document.getElementById('login-role');
    if (!roleSelect) return;

    roleSelect.addEventListener('change', () => this._syncRole());
    this._syncRole();

    const teacherForm = document.getElementById('teacher-login-form');
    if (teacherForm) {
      teacherForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.confirmTeacher();
      });
    }

    const adminForm = document.getElementById('admin-login-form');
    if (adminForm) {
      adminForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.loginAdmin();
      });
    }

    const eyeBtn = document.getElementById('btn-toggle-password');
    if (eyeBtn) {
      eyeBtn.addEventListener('click', () => this.togglePassword());
    }
  },

  togglePassword() {
    const input = document.getElementById('admin-password');
    const btn = document.getElementById('btn-toggle-password');
    if (!input || !btn) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    const openIcon = btn.querySelector('.eye-open');
    const closedIcon = btn.querySelector('.eye-closed');
    if (openIcon) openIcon.hidden = !showing;
    if (closedIcon) closedIcon.hidden = showing;
    btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    btn.title = showing ? 'Show password' : 'Hide password';
  },

  _syncRole() {
    const role = document.getElementById('login-role').value;
    const teacherPanel = document.getElementById('teacher-login-panel');
    const adminPanel = document.getElementById('admin-login-panel');
    if (teacherPanel) teacherPanel.hidden = role !== 'teacher';
    if (adminPanel) adminPanel.hidden = role !== 'admin';
    this.clearError();
    this.hideGoogleFallback();
  },

  clearError() {
    const el = document.getElementById('login-error');
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  },

  showError(msg) {
    const el = document.getElementById('login-error');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
  },

  hideGoogleFallback() {
    const wrap = document.getElementById('google-signin-wrap');
    if (wrap) wrap.hidden = true;
  },

  showGoogleFallback() {
    const wrap = document.getElementById('google-signin-wrap');
    if (wrap) wrap.hidden = false;
  },

  confirmTeacher() {
    this.clearError();
    const input = document.getElementById('teacher-email');
    const email = (input?.value || '').trim().toLowerCase();
    const domain = (CONFIG.ALLOWED_DOMAIN || 'slamnv.org').toLowerCase();

    if (!email) {
      this.showError('Enter your staff email to continue.');
      input?.focus();
      return;
    }
    if (!email.endsWith('@' + domain)) {
      this.showError('Please use your @' + domain + ' email.');
      input?.focus();
      return;
    }

    Auth.setExpectedEmail(email);
    Auth.promptSignIn({
      onFallback: () => {
        this.showGoogleFallback();
        this.showError('Choose your Google account below to confirm.');
      },
    });
  },

  loginAdmin() {
    this.clearError();
    const emailInput = document.getElementById('admin-email');
    const passwordInput = document.getElementById('admin-password');
    const email = (emailInput?.value || '').trim().toLowerCase();
    const password = passwordInput?.value || '';
    const domain = (CONFIG.ALLOWED_DOMAIN || 'slamnv.org').toLowerCase();
    const adminPassword = CONFIG.ADMIN_PASSWORD || 'slam123';

    if (!email) {
      this.showError('Enter your admin email.');
      emailInput?.focus();
      return;
    }
    if (!email.endsWith('@' + domain)) {
      this.showError('Please use your @' + domain + ' email.');
      emailInput?.focus();
      return;
    }
    if (!password) {
      this.showError('Enter your password.');
      passwordInput?.focus();
      return;
    }
    if (password !== adminPassword) {
      this.showError('Incorrect password. Please try again.');
      passwordInput?.focus();
      return;
    }

    sessionStorage.setItem('slam_admin', JSON.stringify({
      email,
      name: email.split('@')[0].replace(/\./g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    }));
    location.href = 'admin.html';
  },
};
