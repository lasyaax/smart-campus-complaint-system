/* Smart Campus Frontend (Vanilla JS — zero build step, CSP-safe with Helmet) */

const TOKEN_KEY = 'smart_campus_token';

const state = {
  token: localStorage.getItem(TOKEN_KEY) || null,
  user: null,
  staffList: [],
  activeTab: 'profile',
  complaints: [],
  adminUsers: [],
  staffAssignments: {},
  routePath: '/',
  activeComplaint: null,
};

// Safely escape user-controlled strings before inserting into HTML (prevents XSS)
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getInitials = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || '')
    .join('')
    .toUpperCase() || 'U';

const normalizeUserRole = (user) =>
  user ? { ...user, role: String(user.role || '').trim().toUpperCase() } : user;

const formatDate = (iso) => {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

const formatDateTime = (iso) => {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
};

const statusClass = (status) => `status-${String(status || '').replace(/\s+/g, '-')}`;

const setButtonBusy = (button, busy, label = 'Working') => {
  if (!button) return;
  if (busy) {
    if (!button.dataset.idleMarkup) button.dataset.idleMarkup = button.innerHTML;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(label)}...</span>`;
  } else {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    if (button.dataset.idleMarkup) button.innerHTML = button.dataset.idleMarkup;
  }
};

const showToast = (message, type = 'info') => {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
};

// Unified fetch helper that attaches the JWT Bearer token and handles errors cleanly
const apiFetch = async (url, options = {}) => {
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const { skipAuthReset = false, ...fetchOptions } = options;

  let response;
  try {
    response = await fetch(url, {
      ...fetchOptions,
      headers,
    });
  } catch {
    throw new Error(
      'Unable to connect to Smart Campus services. Please try again.'
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    // Clear expired/invalid session automatically, unless the caller is verifying a password
    // (wrong current password returns 401 and must NOT log the user out).
    if (
      response.status === 401 &&
      state.token &&
      !skipAuthReset &&
      !url.includes('/api/auth/login')
    ) {
      clearSession();
      if (url !== '/api/auth/me') navigateTo('/login', { replace: true });
      throw new Error('Your session has expired. Please sign in again.');
    }
    if (response.status === 401 && url.includes('/api/auth/login')) {
      throw new Error('Incorrect email or password.');
    }
    if (response.status >= 500) {
      const safeServerMessages = {
        DATABASE_CONFIG_MISSING: 'The database is not configured on the server. Please contact the administrator.',
        AUTH_CONFIG_MISSING: 'Authentication is not configured on the server. Please contact the administrator.',
      };
      if (safeServerMessages[data.code]) {
        throw new Error(safeServerMessages[data.code]);
      }
      throw new Error('Something went wrong. Please try again.');
    }
    throw new Error(data.message || `Request failed (${response.status})`);
  }

  return data;
};

const saveSession = (token, user) => {
  state.token = token;
  state.user = normalizeUserRole(user);
  localStorage.setItem(TOKEN_KEY, token);
};

const clearSession = () => {
  state.token = null;
  state.user = null;
  state.staffList = [];
  state.complaints = [];
  localStorage.removeItem(TOKEN_KEY);

  // Clear sensitive input values (e.g. passwords) so nothing lingers for the next user
  ['login-form', 'register-form', 'change-password-form', 'delete-account-form'].forEach((id) => {
    const form = document.getElementById(id);
    if (form) form.reset();
  });
  document.getElementById('detail-modal').classList.add('hidden');
  document.getElementById('app-view').classList.remove('nav-open');
  document.getElementById('sidebar-backdrop').classList.remove('visible');
};

const switchAuthTab = (mode) => {
  const isLogin = mode === 'login';
  document.getElementById('tab-login-btn').classList.toggle('active', isLogin);
  document.getElementById('tab-register-btn').classList.toggle('active', !isLogin);
  document.getElementById('tab-login-btn').setAttribute('aria-selected', String(isLogin));
  document.getElementById('tab-register-btn').setAttribute('aria-selected', String(!isLogin));
  document.getElementById('login-form').classList.toggle('hidden', !isLogin);
  document.getElementById('register-form').classList.toggle('hidden', isLogin);
};

const switchAppTab = async (tab, updateRoute = true) => {
  if (tab === 'admin' && state.user?.role !== 'ADMIN') {
    return;
  }

  if (updateRoute) {
    const roleDashboard = state.user?.role === 'ADMIN' ? '/admin' : state.user?.role === 'STAFF' ? '/staff' : '/dashboard';
    const tabPath = {
      profile: roleDashboard,
      complaints: state.user?.role === 'ADMIN' ? '/admin/complaints' : '/complaints',
      admin: '/admin/reports',
    }[tab];
    if (tabPath && window.location.pathname !== tabPath) {
      window.history.pushState({}, '', tabPath);
    }
    state.routePath = tabPath || state.routePath;
  }

  state.activeTab = tab;
  const sectionTitle = { profile: 'Dashboard', complaints: 'Complaints', admin: 'Reports' };
  document.getElementById('topbar-section').textContent = sectionTitle[tab] || 'Dashboard';
  const tabs = ['profile', 'complaints', 'admin'];
  tabs.forEach((name) => {
    document.getElementById(`nav-${name}`).classList.toggle('active', name === tab);
    document.getElementById(`panel-${name}`).classList.toggle('hidden', name !== tab);
  });
  document.getElementById('panel-detail').classList.add('hidden');

  if (tab === 'profile') {
    await loadProfile();
  } else if (tab === 'complaints') {
    await loadComplaints();
  } else if (tab === 'admin') {
    await loadAdminPanel();
  }
};

const renderHeader = () => {
  if (!state.user) return;
  const { name, role } = state.user;
  document.getElementById('header-avatar').textContent = getInitials(name);
  document.getElementById('header-name').textContent = name;
  const roleBadge = document.getElementById('header-role');
  roleBadge.textContent = role;
  roleBadge.className = `role-badge role-${role.toLowerCase()}`;

  // Show Admin Panel only to admins
  document.getElementById('nav-admin').classList.toggle('hidden', role !== 'ADMIN');
  document.getElementById('nav-users').classList.toggle('hidden', role !== 'ADMIN');
  document.getElementById('nav-staff').classList.toggle('hidden', role !== 'ADMIN');
  document.getElementById('nav-create-complaint').classList.toggle('hidden', role === 'STAFF');
  document.getElementById('nav-profile-page').classList.remove('hidden');

  // Staff handle assigned complaints instead of submitting new ones
  document.getElementById('toggle-complaint-form-btn').classList.toggle('hidden', role === 'STAFF');
  document.getElementById('report-issue-btn').classList.toggle('hidden', role === 'STAFF');
  document.querySelector('#nav-complaints span:last-child').textContent =
    role === 'STAFF' ? 'Staff complaint queue' : role === 'ADMIN' ? 'All complaints' : 'My complaints';
  document.querySelector('#nav-profile span:last-child').textContent = role === 'ADMIN' ? 'Dashboard' : 'Dashboard';
  document.querySelector('#nav-users span:last-child').textContent = 'Users';
  document.querySelector('#nav-staff span:last-child').textContent = 'Staff';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  document.getElementById('welcome-heading').textContent = role === 'ADMIN'
    ? `Welcome back, ${name.split(/\s+/)[0]}`
    : `${greeting}, ${name.split(/\s+/)[0]}`;
  document.getElementById('welcome-subtitle').textContent =
    role === 'STAFF'
      ? "Here's what's happening with your assigned campus requests."
      : role === 'ADMIN'
        ? "Here's what's happening across campus services today."
        : "Here's what's happening with your campus requests.";

  const heading = document.getElementById('complaints-heading');
  const sub = document.getElementById('complaints-subheading');
  if (role === 'STUDENT') {
    heading.textContent = 'My Complaints';
    sub.textContent = 'Submit new campus issues and track their resolution status.';
  } else if (role === 'STAFF') {
    heading.textContent = 'Staff Complaint Queue';
    sub.textContent = 'Review new requests, claim available work, and update your assigned complaints.';
  } else {
    heading.textContent = 'All Campus Complaints';
    sub.textContent = 'Filter, assign maintenance staff, and monitor resolution progress.';
  }
};

const enterApp = async () => {
  const query = new URLSearchParams(window.location.search);
  const requested = query.get('next');
  const roleHome = {
    STUDENT: '/dashboard',
    STAFF: '/staff',
    ADMIN: '/admin',
  }[state.user?.role] || '/dashboard';
  const safePath = requested && requested.startsWith('/') && !requested.startsWith('//')
    ? requested
    : roleHome;
  await navigateTo(safePath, { replace: true });
};

const setVisibleView = (visibleId) => {
  ['landing-view', 'auth-view', 'app-view', 'access-denied-view', 'not-found-view'].forEach((id) => {
    document.getElementById(id).classList.toggle('hidden', id !== visibleId);
  });
};

const setWorkflowStatusMessage = (message) => {
  const container = document.getElementById('workflow-live-status');
  container.replaceChildren(document.createTextNode(message));
};

const renderWorkflowStatus = (complaint) => {
  const container = document.getElementById('workflow-live-status');
  container.replaceChildren();
  if (!complaint) {
    setWorkflowStatusMessage('No complaint status updates are available yet.');
    return;
  }

  const history = Array.isArray(complaint.statusHistory)
    ? complaint.statusHistory.map((entry) => entry.status).filter(Boolean)
    : [];
  const statuses = history.length ? history : [complaint.status].filter(Boolean);
  if (!statuses.length) {
    setWorkflowStatusMessage('This complaint has no status updates yet.');
    return;
  }

  container.setAttribute('aria-label', `Live status history for ${complaint.title || 'the latest complaint'}`);
  statuses.forEach((status, index) => {
    if (index) {
      const separator = document.createElement('i');
      separator.setAttribute('aria-hidden', 'true');
      separator.textContent = '→';
      container.append(separator);
    }
    const item = document.createElement('span');
    item.textContent = status;
    container.append(item);
  });
};

const renderLanding = async () => {
  const signIn = document.getElementById('landing-signin-btn');
  const secondary = document.getElementById('landing-secondary-btn');
  const report = document.getElementById('landing-report-btn');
  const setWorkflowAction = (id, label, destination) => {
    const link = document.getElementById(id);
    link.innerHTML = `${escapeHtml(label)} <span aria-hidden="true">→</span>`;
    link.href = destination;
    link.dataset.route = destination;
  };
  if (state.user && state.token) {
    const roleHome = { STUDENT: '/dashboard', STAFF: '/staff', ADMIN: '/admin' }[state.user.role] || '/dashboard';
    const complaintHome = state.user.role === 'ADMIN' ? '/admin/complaints' : '/complaints';
    signIn.textContent = 'Go to dashboard';
    signIn.href = roleHome;
    signIn.dataset.route = roleHome;
    secondary.textContent = 'Open dashboard';
    secondary.href = roleHome;
    secondary.dataset.route = roleHome;
    const submitPath = state.user.role === 'STAFF' ? '/complaints' : '/complaints/new';
    report.href = submitPath;
    report.dataset.route = submitPath;
    report.textContent = state.user.role === 'STAFF' ? 'View assigned complaints' : 'Report an issue →';
    const statusPath = state.user.role === 'ADMIN' ? '/admin/complaints' : '/complaints';
    if (state.user.role === 'STUDENT') {
      setWorkflowAction('workflow-step-1', 'Create a complaint', '/complaints/new');
      setWorkflowAction('workflow-step-2', 'Track my complaints', '/complaints');
      setWorkflowAction('workflow-step-3', 'View status history', '/complaints');
      setWorkflowAction('workflow-step-4', 'Track my complaints', '/complaints');
    } else if (state.user.role === 'STAFF') {
      setWorkflowAction('workflow-step-1', 'View assigned work', '/complaints');
      setWorkflowAction('workflow-step-2', 'Review assigned complaints', '/complaints');
      setWorkflowAction('workflow-step-3', 'Update complaint status', '/complaints');
      setWorkflowAction('workflow-step-4', 'View complaint updates', '/complaints');
    } else {
      setWorkflowAction('workflow-step-1', 'Open complaint management', statusPath);
      setWorkflowAction('workflow-step-2', 'Review all complaints', statusPath);
      setWorkflowAction('workflow-step-3', 'Manage complaint status', statusPath);
      setWorkflowAction('workflow-step-4', 'Track all complaints', statusPath);
    }
    try {
      const data = await apiFetch('/api/users/me');
      document.getElementById('landing-total-complaints').textContent = data.stats?.value1 ?? '—';
      document.getElementById('landing-total-label').textContent = data.stats?.label1 || 'Your campus requests';
    } catch {
      document.getElementById('landing-total-complaints').textContent = '—';
      document.getElementById('landing-total-label').textContent = 'Your request activity';
    }
    try {
      const data = await apiFetch('/api/complaints?sortBy=updatedAt&order=desc&limit=1');
      renderWorkflowStatus(data.data?.[0]);
    } catch {
      setWorkflowStatusMessage('Live complaint status is currently unavailable.');
    }
  } else {
    signIn.textContent = 'Sign in';
    signIn.href = '/login';
    signIn.dataset.route = '/login';
    secondary.textContent = 'Sign in';
    secondary.href = '/login';
    secondary.dataset.route = '/login';
    report.href = '/login?next=%2Fcomplaints%2Fnew';
    report.dataset.route = '/login?next=%2Fcomplaints%2Fnew';
    setWorkflowAction('workflow-step-1', 'Sign in to submit', '/login?next=%2Fcomplaints%2Fnew');
    setWorkflowAction('workflow-step-2', 'Staff sign in', '/login?next=%2Fstaff');
    setWorkflowAction('workflow-step-3', 'Sign in to view updates', '/login?next=%2Fcomplaints');
    setWorkflowAction('workflow-step-4', 'Sign in to track', '/login?next=%2Fcomplaints');
    setWorkflowStatusMessage('Sign in to see live complaint status updates.');
    document.getElementById('landing-total-complaints').textContent = '—';
    document.getElementById('landing-total-label').textContent = 'Your requests · sign in for live activity';
  }
};

const navigateTo = async (destination, { replace = false, scroll = true } = {}) => {
  const target = new URL(destination, window.location.origin);
  if (target.origin !== window.location.origin) return;
  const nextAddress = `${target.pathname}${target.search}${target.hash}`;
  const currentAddress = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (replace) window.history.replaceState({}, '', nextAddress);
  else if (nextAddress !== currentAddress) window.history.pushState({}, '', nextAddress);
  state.routePath = target.pathname;
  await renderRoute(target.pathname, target.search);
  if (scroll && !target.hash) window.scrollTo({ top: 0, behavior: 'smooth' });
};

const renderRoute = async (pathname = window.location.pathname, search = window.location.search) => {
  const path = pathname.replace(/\/+$/, '') || '/';
  state.routePath = path;
  document.getElementById('sidebar-backdrop').classList.remove('visible');
  document.getElementById('app-view').classList.remove('nav-open');
  document.getElementById('mobile-nav-toggle').setAttribute('aria-expanded', 'false');

  if (path === '/') {
    setVisibleView('landing-view');
    await renderLanding();
    return;
  }

  if (path === '/login' || path === '/register') {
    if (state.token && state.user) {
      const roleHome = { STUDENT: '/dashboard', STAFF: '/staff', ADMIN: '/admin' }[state.user.role] || '/dashboard';
      await navigateTo(roleHome, { replace: true, scroll: false });
      return;
    }
    setVisibleView('auth-view');
    switchAuthTab(path === '/register' ? 'register' : 'login');
    return;
  }

  const isAdminRoute = /^\/admin(?:\/|$)/.test(path);
  const adminSubroute = path.slice('/admin'.length) || '';
  const isAdminComplaintDetail = /^\/admin\/complaints\/[^/]+$/.test(path);
  const isComplaintDetail = /^\/complaints\/[^/]+$/.test(path) || isAdminComplaintDetail;
  const protectedRoute =
    ['/dashboard', '/complaints', '/complaints/new', '/profile', '/admin', '/staff', '/users'].includes(path) ||
    isAdminRoute ||
    isComplaintDetail;
  if (protectedRoute && (!state.token || !state.user)) {
    const requested = `${path}${search || ''}`;
    await navigateTo(`/login?next=${encodeURIComponent(requested)}`, { replace: true, scroll: false });
    return;
  }

  if ((isAdminRoute || path === '/users') && state.user.role !== 'ADMIN') {
    setVisibleView('access-denied-view');
    return;
  }
  if (path === '/staff' && state.user.role !== 'STAFF') {
    setVisibleView('access-denied-view');
    return;
  }
  if (path === '/complaints/new' && state.user.role === 'STAFF') {
    setVisibleView('access-denied-view');
    return;
  }

  if (!protectedRoute) {
    setVisibleView('not-found-view');
    return;
  }

  setVisibleView('app-view');
  renderHeader();

  if (isAdminRoute && adminSubroute === '/profile') {
    await switchAppTab('profile', false);
    setActiveNav('nav-profile-page');
    document.getElementById('topbar-section').textContent = 'Profile';
    document.querySelector('.account-section-heading').scrollIntoView({ block: 'start' });
    return;
  }

  if (isAdminRoute && ['/users', '/staff'].includes(adminSubroute)) {
    document.getElementById('admin-user-role-filter').value = adminSubroute === '/staff' ? 'STAFF' : '';
    await switchAppTab('admin', false);
    setActiveNav(adminSubroute === '/staff' ? 'nav-staff' : 'nav-users');
    document.getElementById('topbar-section').textContent = adminSubroute === '/staff' ? 'Staff management' : 'User management';
    document.getElementById('admin-users-section').scrollIntoView({ block: 'start' });
    return;
  }

  if (isAdminRoute && adminSubroute === '/reports') {
    document.getElementById('admin-user-role-filter').value = '';
    await switchAppTab('admin', false);
    setActiveNav('nav-admin');
    document.getElementById('topbar-section').textContent = 'Reports';
    document.querySelector('.admin-overview-grid').scrollIntoView({ block: 'start' });
    return;
  }

  if (path === '/complaints' || path === '/complaints/new' || path === '/admin/complaints' || path === '/admin/complaints/new' || isComplaintDetail) {
    await switchAppTab('complaints', false);
    setActiveNav('nav-complaints');
    const isNewComplaint = path === '/complaints/new' || path === '/admin/complaints/new';
    if (isNewComplaint) {
      resetComplaintForm();
      document.getElementById('new-complaint-card').classList.remove('hidden');
      document.getElementById('topbar-section').textContent = 'Create complaint';
    } else if (isComplaintDetail) {
      document.getElementById('panel-complaints').classList.add('hidden');
      document.getElementById('panel-detail').classList.remove('hidden');
      document.getElementById('topbar-section').textContent = 'Complaint details';
      const complaintId = path.split('/').pop();
      try {
        const response = await apiFetch(`/api/complaints/${encodeURIComponent(complaintId)}`);
        openComplaintModal(response.data, true);
      } catch (error) {
        document.getElementById('detail-page-body').innerHTML = `<div class="card empty-state error-state">${escapeHtml(error.message)}<div class="empty-actions"><button class="btn btn-secondary" type="button" data-route-action="complaints">Back to complaints</button></div></div>`;
      }
    }
    return;
  }

  if (isAdminRoute && ['', '/'].includes(adminSubroute)) {
    document.getElementById('admin-user-role-filter').value = '';
    await switchAppTab('admin', false);
    setActiveNav('nav-profile');
    document.getElementById('topbar-section').textContent = 'Dashboard';
    return;
  }

  if (isAdminRoute) {
    setVisibleView('not-found-view');
    return;
  }

  await switchAppTab('profile', false);
  setActiveNav(path === '/profile' ? 'nav-profile-page' : 'nav-profile');
  document.getElementById('topbar-section').textContent = path === '/profile' ? 'Profile' : path === '/staff' ? 'Staff dashboard' : 'Dashboard';
  if (path === '/profile') document.querySelector('.account-section-heading').scrollIntoView({ block: 'start' });
};

const setActiveNav = (activeId) => {
  ['nav-profile', 'nav-complaints', 'nav-create-complaint', 'nav-users', 'nav-staff', 'nav-admin', 'nav-profile-page']
    .forEach((id) => document.getElementById(id)?.classList.toggle('active', id === activeId));
};

// --- USER INFO / PROFILE ---
const loadProfile = async () => {
  try {
    const data = await apiFetch('/api/users/me');
    const user = data.user;
    state.user = normalizeUserRole(user);
    renderHeader();

    document.getElementById('profile-avatar').textContent = getInitials(user.name);
    document.getElementById('profile-name').textContent = user.name;
    document.getElementById('profile-email').textContent = user.email;
    document.getElementById('profile-department').textContent = user.department || 'General';
    document.getElementById('profile-id').textContent = user._id;
    document.getElementById('profile-created').textContent = formatDate(user.createdAt);
    document.getElementById('profile-updated').textContent = formatDateTime(user.updatedAt);

    const badge = document.getElementById('profile-role-badge');
    badge.textContent = user.role;
    badge.className = `role-badge role-${user.role.toLowerCase()}`;

    document.getElementById('edit-name').value = user.name;
    document.getElementById('edit-department').value = user.department || '';

    const s = data.stats || {};
    document.getElementById('stat-label-1').textContent = s.label1 || 'Total';
    document.getElementById('stat-value-1').textContent = s.value1 ?? 0;
    document.getElementById('stat-label-2').textContent = s.label2 || 'Pending';
    document.getElementById('stat-value-2').textContent = s.value2 ?? 0;
    document.getElementById('stat-label-3').textContent = s.label3 || 'Active';
    document.getElementById('stat-value-3').textContent = s.value3 ?? 0;
    document.getElementById('stat-label-4').textContent = s.label4 || 'Resolved';
    document.getElementById('stat-value-4').textContent = s.value4 ?? 0;
    await loadComplaints();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

// --- COMPLAINTS ---
const resetComplaintForm = () => {
  document.getElementById('complaint-form').reset();
  document.getElementById('editing-complaint-id').value = '';
  document.getElementById('complaint-form-title').textContent = 'Report a Campus Issue';
  document.getElementById('submit-complaint-btn').textContent = 'Submit Complaint';
  document.getElementById('description-counter').textContent = '0 / 1500';
  document.getElementById('new-complaint-card').classList.add('hidden');
};

const loadComplaints = async () => {
  const list = document.getElementById('complaints-list');
  list.innerHTML = '<div class="card loading-card"><span class="spinner" aria-hidden="true"></span> Loading complaints…</div>';
  try {
    const params = new URLSearchParams();
    const search = document.getElementById('filter-search').value.trim();
    const category = document.getElementById('filter-category').value;
    const status = document.getElementById('filter-status').value;
    const priority = document.getElementById('filter-priority').value;
    const order = document.getElementById('filter-sort').value;
    const startDate = document.getElementById('filter-start-date').value;
    const endDate = document.getElementById('filter-end-date').value;

    if (search) params.set('search', search);
    if (category) params.set('category', category);
    if (status) params.set('status', status);
    if (priority) params.set('priority', priority);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    params.set('sortBy', 'createdAt');
    params.set('order', order);
    params.set('limit', '50');

    const query = params.toString() ? `?${params.toString()}` : '';
    const endpoint = state.user.role === 'ADMIN' && state.routePath.startsWith('/admin')
      ? '/api/admin/complaints'
      : '/api/complaints';
    const data = await apiFetch(`${endpoint}${query}`);
    state.complaints = data.data || [];

    // Always refresh staff list for admin assignment dropdown so promoted/deleted staff stay in sync
    if (state.user.role === 'ADMIN') {
      const staffRes = await apiFetch('/api/admin/users?role=STAFF');
      state.staffList = staffRes.data || [];
    }

    renderComplaints();
  } catch (err) {
    list.innerHTML = `<div class="card empty-state error-state"><p>${escapeHtml(err.message)}</p><button class="btn btn-secondary btn-sm" type="button" data-retry-complaints>Try again</button></div>`;
    showToast(err.message, 'error');
  }
};

const renderComplaints = () => {
  const container = document.getElementById('complaints-list');

  if (!state.complaints.length) {
    container.innerHTML = `<div class="card empty-state">No complaints match your current view.</div>`;
    document.getElementById('overview-complaints').innerHTML =
      '<div class="card empty-state">No recent requests yet. When you submit a complaint, it will appear here.</div>';
    return;
  }

  container.innerHTML = state.complaints
    .map((c) => {
      const canEditDelete =
        state.user.role === 'ADMIN' ||
        (state.user.role === 'STUDENT' &&
          c.studentId?._id === state.user._id &&
          c.status === 'Pending');

      return `
        <article class="card complaint-card">
          <div class="complaint-main">
            <div class="complaint-badges">
              <span class="badge ${statusClass(c.status)}">${escapeHtml(c.status)}</span>
              <span class="badge prio-${escapeHtml(c.priority)}">${escapeHtml(c.priority)}</span>
              <span class="meta-pill">${escapeHtml(c.category)}</span>
            </div>
            <small class="complaint-id">${escapeHtml(c._id)}</small>
            <h3>${escapeHtml(c.title)}</h3>
            <p class="muted">${escapeHtml(c.description)}</p>
            <div class="complaint-meta">
              <span>Location: <strong>${escapeHtml(c.location)}</strong></span>
              <span>Reporter: <strong>${escapeHtml(c.studentId?.name || 'Unknown')}</strong></span>
              <span>Assigned: <strong>${escapeHtml(c.assignedStaff?.name || 'Unassigned')}</strong></span>
              <span>Created: ${escapeHtml(formatDate(c.createdAt))}</span>
            </div>
          </div>
          <div class="complaint-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-action="view" data-id="${escapeHtml(c._id)}">Details</button>
            ${
              canEditDelete
                ? `<button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="${escapeHtml(c._id)}">Edit</button>
                   <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete" data-id="${escapeHtml(c._id)}">Delete</button>`
                : ''
            }
          </div>
        </article>
      `;
    })
    .join('');

  const preview = document.getElementById('overview-complaints');
  preview.innerHTML = '';
  Array.from(container.children).slice(0, 3).forEach((card) => {
    const item = card.cloneNode(true);
    item.querySelector('.complaint-actions')?.remove();
    preview.appendChild(item);
  });
};

const openComplaintModal = (complaint, inline = false) => {
  const modal = document.getElementById('detail-modal');
  const body = document.getElementById(inline ? 'detail-page-body' : 'modal-body');
  document.getElementById(inline ? 'detail-page-title' : 'modal-title').textContent = complaint.title;

  const isAdmin = state.user.role === 'ADMIN';
  const isAssignedStaff =
    state.user.role === 'STAFF' && complaint.assignedStaff?._id === state.user._id;
  const isAvailableStaff =
    state.user.role === 'STAFF' && !complaint.assignedStaff && complaint.status === 'Pending';

  const allowedTransitions = {
    Pending: ['Assigned', 'In Progress', 'Rejected'],
    Assigned: ['In Progress', 'Resolved', 'Rejected'],
    'In Progress': ['Resolved', 'Rejected'],
    Resolved: ['In Progress'],
    Rejected: ['Pending'],
  };

  let nextStatuses = allowedTransitions[complaint.status] || [];
  if (!isAdmin) {
    // Only admins can reject complaints or reopen already resolved complaints
    if (complaint.status === 'Resolved') {
      nextStatuses = [];
    } else {
      nextStatuses = nextStatuses.filter((st) => st !== 'Rejected');
    }
  }

  const assignSection =
    (isAdmin && !['Resolved', 'Rejected'].includes(complaint.status)) || isAvailableStaff
      ? `
        <div class="workflow-box">
          <strong>${isAdmin ? 'Assign Maintenance Staff' : 'Claim this complaint'}</strong>
          <div class="workflow-row">
            ${isAdmin ? `<select id="modal-staff-select">
              <option value="">Select staff member...</option>
              ${state.staffList.map((s) => `<option value="${escapeHtml(s._id)}" ${complaint.assignedStaff?._id === s._id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.department || 'General')})</option>`).join('')}
            </select>` : ''}
            <input id="modal-assign-note" type="text" maxlength="300" placeholder="Optional note..." />
            <button id="modal-assign-btn" type="button" class="btn btn-primary btn-sm" data-id="${escapeHtml(complaint._id)}">${isAdmin ? 'Assign' : 'Claim complaint'}</button>
          </div>
        </div>
      `
      : '';

  const statusSection =
    (isAdmin || isAssignedStaff) && nextStatuses.length > 0
      ? `
        <div class="workflow-box">
          <strong>Update Complaint Status</strong>
          <div class="workflow-row">
            <select id="modal-status-select">
              ${nextStatuses.map((st) => `<option value="${escapeHtml(st)}">${escapeHtml(st)}</option>`).join('')}
            </select>
            <input id="modal-status-note" type="text" maxlength="300" placeholder="Resolution / progress note..." />
            <button id="modal-status-btn" type="button" class="btn btn-primary btn-sm" data-id="${escapeHtml(complaint._id)}">Update Status</button>
          </div>
        </div>
      `
      : '';

  const timelineItems = (complaint.statusHistory || [])
    .slice()
    .reverse()
    .map(
      (entry) => `
        <li>
          <strong>${escapeHtml(entry.status)}</strong> — ${escapeHtml(entry.note || 'Updated')}
          <div class="muted">${escapeHtml(entry.changedBy?.name || 'System')} (${escapeHtml(entry.changedBy?.role || '-')}) · ${escapeHtml(formatDateTime(entry.changedAt))}</div>
        </li>
      `
    )
    .join('');
  const latestUpdate = complaint.statusHistory?.[complaint.statusHistory.length - 1];

  body.innerHTML = `
    <div class="complaint-badges">
      <span class="badge ${statusClass(complaint.status)}">${escapeHtml(complaint.status)}</span>
      <span class="badge prio-${escapeHtml(complaint.priority)}">${escapeHtml(complaint.priority)}</span>
      <span class="meta-pill">${escapeHtml(complaint.category)}</span>
    </div>
    <p style="margin-top: 12px;">${escapeHtml(complaint.description)}</p>
    <div class="detail-grid">
      <div><strong>Location:</strong> ${escapeHtml(complaint.location)}</div>
      <div><strong>Reporter:</strong> ${escapeHtml(complaint.studentId?.name || '-')} (${escapeHtml(complaint.studentId?.email || '-')})</div>
      <div><strong>Assigned Staff:</strong> ${escapeHtml(complaint.assignedStaff?.name || 'Unassigned')}</div>
      <div><strong>Created:</strong> ${escapeHtml(formatDateTime(complaint.createdAt))}</div>
      <div><strong>Last updated:</strong> ${escapeHtml(formatDateTime(complaint.updatedAt || latestUpdate?.changedAt))}</div>
      ${complaint.resolvedAt ? `<div><strong>Resolved At:</strong> ${escapeHtml(formatDateTime(complaint.resolvedAt))}</div>` : ''}
      ${complaint.resolutionNote ? `<div><strong>Resolution Note:</strong> ${escapeHtml(complaint.resolutionNote)}</div>` : ''}
    </div>
    ${latestUpdate ? `<div class="latest-update"><strong>Latest update · ${escapeHtml(latestUpdate.status)}</strong><p>${escapeHtml(latestUpdate.note || 'Status updated.')}</p><small>${escapeHtml(latestUpdate.changedBy?.name || 'Campus team')} · ${escapeHtml(formatDateTime(latestUpdate.changedAt))}</small></div>` : ''}
    ${assignSection}
    ${statusSection}
    <div class="workflow-box">
      <strong>Status History</strong>
      <ul class="timeline">${timelineItems || '<li class="muted">No history recorded yet.</li>'}</ul>
    </div>
  `;

  const assignBtn = document.getElementById('modal-assign-btn');
  if (assignBtn) {
    assignBtn.addEventListener('click', async () => {
      const staffId = isAdmin ? document.getElementById('modal-staff-select').value : state.user._id;
      const note = document.getElementById('modal-assign-note').value.trim();
      if (!staffId) return showToast('Please choose a staff member.', 'error');
      setButtonBusy(assignBtn, true, isAdmin ? 'Assigning' : 'Claiming');
      try {
        const res = await apiFetch(`/api/complaints/${complaint._id}/assign`, {
          method: 'PUT',
          body: JSON.stringify({ staffId, note }),
        });
        showToast(res.message, 'success');
        await loadComplaints();
        openComplaintModal(res.data, inline);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        setButtonBusy(assignBtn, false);
      }
    });
  }

  const statusBtn = document.getElementById('modal-status-btn');
  if (statusBtn) {
    statusBtn.addEventListener('click', async () => {
      const status = document.getElementById('modal-status-select').value;
      const note = document.getElementById('modal-status-note').value.trim();
      setButtonBusy(statusBtn, true, 'Updating');
      try {
        const res = await apiFetch(`/api/complaints/${complaint._id}/status`, {
          method: 'PUT',
          body: JSON.stringify({ status, note }),
        });
        showToast(res.message, 'success');
        await loadComplaints();
        openComplaintModal(res.data, inline);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        setButtonBusy(statusBtn, false);
      }
    });
  }

  if (!inline) modal.classList.remove('hidden');
};

// --- ADMIN PANEL ---
const loadAdminPanel = async () => {
  try {
    const roleFilter = document.getElementById('admin-user-role-filter').value;
    const userQuery = roleFilter ? `?role=${encodeURIComponent(roleFilter)}` : '';

    const [dashRes, usersRes] = await Promise.all([
      apiFetch('/api/admin/dashboard'),
      apiFetch(`/api/admin/users${userQuery}`),
    ]);

    const summary = dashRes.data.summary;
    document.getElementById('adm-total').textContent = summary.totalComplaints;
    document.getElementById('adm-pending').textContent = summary.pendingComplaints;
    document.getElementById('adm-progress').textContent =
      summary.assignedComplaints + summary.inProgressComplaints;
    document.getElementById('adm-resolved').textContent = summary.resolvedComplaints;
    document.getElementById('adm-users').textContent = Object.values(
      dashRes.data.usersByRole || {}
    ).reduce((total, count) => total + Number(count || 0), 0);
    document.getElementById('adm-students').textContent = dashRes.data.usersByRole?.STUDENT || 0;
    document.getElementById('adm-staff').textContent = dashRes.data.usersByRole?.STAFF || 0;
    state.staffAssignments = Object.fromEntries(
      (dashRes.data.staffAssignments || []).map((item) => [item.staffId, Number(item.count || 0)])
    );

    const recentComplaints = dashRes.data.recentComplaints || [];
    document.getElementById('admin-recent-complaints').innerHTML = recentComplaints.length
      ? recentComplaints
          .map(
            (complaint) => `
              <article class="admin-recent-row">
                <span class="badge ${statusClass(complaint.status)}">${escapeHtml(complaint.status)}</span>
                <div class="admin-recent-copy"><strong>${escapeHtml(complaint.title)}</strong><small>${escapeHtml(complaint.category)} · ${escapeHtml(formatDate(complaint.createdAt))}</small></div>
                <span class="badge prio-${escapeHtml(complaint.priority)}">${escapeHtml(complaint.priority)}</span>
              </article>
            `
          )
          .join('')
      : '<div class="empty-state">No campus requests have been submitted yet.</div>';

    // Render category horizontal bars
    const byCategory = dashRes.data.byCategory || {};
    const maxCount = Math.max(1, ...Object.values(byCategory));
    document.getElementById('category-bars').innerHTML = Object.entries(byCategory)
      .map(
        ([cat, count]) => `
          <div class="bar-row">
            <span>${escapeHtml(cat)}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${(count / maxCount) * 100}%"></div></div>
            <span class="bar-count">${count}</span>
          </div>
        `
      )
      .join('');

    const byPriority = dashRes.data.byPriority || {};
    const maxPriority = Math.max(1, ...Object.values(byPriority));
    document.getElementById('priority-bars').innerHTML = Object.entries(byPriority)
      .map(
        ([priority, count]) => `
          <div class="bar-row">
            <span>${escapeHtml(priority)}</span>
            <div class="bar-track"><div class="bar-fill priority-fill priority-${escapeHtml(priority)}" style="width:${(count / maxPriority) * 100}%"></div></div>
            <span class="bar-count">${count}</span>
          </div>
        `
      )
      .join('');

    const byStatus = dashRes.data.byStatus || {};
    const maxStatus = Math.max(1, ...Object.values(byStatus));
    document.getElementById('status-bars').innerHTML = Object.entries(byStatus)
      .map(
        ([status, count]) => `
          <div class="bar-row">
            <span>${escapeHtml(status)}</span>
            <div class="bar-track"><div class="bar-fill status-fill ${statusClass(status)}" style="width:${(count / maxStatus) * 100}%"></div></div>
            <span class="bar-count">${count}</span>
          </div>
        `
      )
      .join('');

    // Refresh cached staff list when viewing all users or staff
    const users = usersRes.data || [];
    const userSearch = document.getElementById('admin-user-search').value.trim().toLowerCase();
    if (!roleFilter || roleFilter === 'STAFF') {
      state.staffList = users.filter((u) => u.role === 'STAFF');
    }

    const tbody = document.getElementById('admin-users-tbody');
    const matchingUsers = users.filter((user) =>
      [user.name, user.email, user.department, user.role].some((value) =>
        String(value || '').toLowerCase().includes(userSearch)
      )
    );
    tbody.innerHTML = matchingUsers.length ? matchingUsers
      .map((u) => {
        const isSelf = u._id === state.user._id;
        return `
          <tr>
            <td><strong>${escapeHtml(u.name)}</strong> ${isSelf ? '<span class="muted">(you)</span>' : ''}</td>
            <td>${escapeHtml(u.email)}</td>
            <td>${escapeHtml(u.department || 'General')}</td>
            <td>${u.role === 'STAFF' ? state.staffAssignments[u._id] || 0 : '—'}</td>
            <td>${escapeHtml(formatDate(u.createdAt))}</td>
            <td>
              <select class="inline-select" data-role-select="${escapeHtml(u._id)}" ${isSelf ? 'disabled' : ''}>
                <option value="STUDENT" ${u.role === 'STUDENT' ? 'selected' : ''}>STUDENT</option>
                <option value="STAFF" ${u.role === 'STAFF' ? 'selected' : ''}>STAFF</option>
                <option value="ADMIN" ${u.role === 'ADMIN' ? 'selected' : ''}>ADMIN</option>
              </select>
            </td>
            <td>
              ${
                isSelf
                  ? '<span class="muted">—</span>'
                  : `<button type="button" class="btn btn-danger-outline btn-sm" data-delete-user="${escapeHtml(u._id)}" data-user-email="${escapeHtml(u.email)}">Delete</button>`
              }
            </td>
          </tr>
        `;
      })
      .join('') : '<tr><td class="muted" colspan="7">No users match this search.</td></tr>';
  } catch (err) {
    showToast(err.message, 'error');
  }
};

// --- EVENT WIRING ---
const bindEvents = () => {
  document.getElementById('tab-login-btn').addEventListener('click', () => navigateTo('/login'));
  document.getElementById('tab-register-btn').addEventListener('click', () => navigateTo('/register'));

  document.addEventListener('click', (event) => {
    const routeLink = event.target.closest('a[data-route]');
    if (routeLink && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      navigateTo(routeLink.dataset.route);
      document.getElementById('landing-nav')?.classList.remove('nav-open');
      document.getElementById('landing-menu-btn')?.setAttribute('aria-expanded', 'false');
      return;
    }
    if (event.target.closest('[data-route-action="complaints"]')) navigateTo('/complaints');
  });
  window.addEventListener('popstate', () => renderRoute(window.location.pathname, window.location.search));

  document.getElementById('landing-menu-btn').addEventListener('click', (event) => {
    const open = document.getElementById('landing-nav').classList.toggle('nav-open');
    event.currentTarget.setAttribute('aria-expanded', String(open));
  });
  document.getElementById('mobile-nav-toggle').addEventListener('click', () => {
    const open = document.getElementById('app-view').classList.toggle('nav-open');
    document.getElementById('sidebar-backdrop').classList.toggle('visible', open);
    document.getElementById('mobile-nav-toggle').setAttribute('aria-expanded', String(open));
  });
  document.getElementById('sidebar-backdrop').addEventListener('click', () => {
    document.getElementById('app-view').classList.remove('nav-open');
    document.getElementById('sidebar-backdrop').classList.remove('visible');
    document.getElementById('mobile-nav-toggle').setAttribute('aria-expanded', 'false');
  });

  document.querySelectorAll('[data-password-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      button.textContent = reveal ? 'Hide' : 'Show';
      button.setAttribute('aria-label', `${reveal ? 'Hide' : 'Show'} password`);
    });
  });
  document.getElementById('reg-password').addEventListener('input', (event) => {
    const password = event.target.value;
    const score = password.length < 6 ? 0 : Math.min(3, 1 + Number(password.length >= 10) + Number(/[A-Z\d\W]/.test(password)));
    const meter = document.getElementById('register-password-strength');
    meter.querySelectorAll('span').forEach((segment, index) => {
      segment.classList.toggle('strength-on', index < score);
    });
    meter.querySelector('small').textContent = !password
      ? 'Use at least 6 characters'
      : score < 2 ? 'Add length or a mix of characters' : score < 3 ? 'Good password' : 'Strong password';
  });

  document.getElementById('topbar-search-btn').addEventListener('click', async () => {
    await switchAppTab('complaints');
    document.getElementById('filter-search').focus();
  });
  document.getElementById('notification-btn').addEventListener('click', () => {
    showToast('Notifications are not available in this portal yet.', 'info');
  });
  document.getElementById('report-issue-btn').addEventListener('click', async () => {
    if (state.user?.role === 'STAFF') return;
    await navigateTo('/complaints/new');
    document.getElementById('comp-title').focus();
  });
  document.getElementById('view-all-complaints-btn').addEventListener('click', () => {
    switchAppTab('complaints');
  });
  document.getElementById('sidebar-year').textContent = new Date().getFullYear();
  document.getElementById('comp-description').addEventListener('input', (event) => {
    document.getElementById('description-counter').textContent = `${event.target.value.length} / 1500`;
  });

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitButton = e.currentTarget.querySelector('button[type="submit"]');
    setButtonBusy(submitButton, true, 'Signing in');
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('login-email').value.trim(),
          password: document.getElementById('login-password').value,
        }),
      });
      saveSession(data.token, data.user);
      showToast(`Welcome back, ${data.user.name}!`, 'success');
      state.activeTab = 'profile';
      await enterApp();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setButtonBusy(submitButton, false);
    }
  });

  document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitButton = e.currentTarget.querySelector('button[type="submit"]');
    setButtonBusy(submitButton, true, 'Creating account');
    try {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('reg-name').value.trim(),
          email: document.getElementById('reg-email').value.trim(),
          department: document.getElementById('reg-department').value.trim(),
          password: document.getElementById('reg-password').value,
        }),
      });
      saveSession(data.token, data.user);
      showToast('Account created successfully. You can now sign in.', 'success');
      state.activeTab = 'profile';
      await enterApp();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setButtonBusy(submitButton, false);
    }
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    clearSession();
    navigateTo('/login', { replace: true });
    showToast('You have been logged out.', 'info');
  });

  document.getElementById('nav-profile').addEventListener('click', () => {
    const home = { STUDENT: '/dashboard', STAFF: '/staff', ADMIN: '/admin' }[state.user?.role] || '/dashboard';
    navigateTo(home);
  });
  document.getElementById('nav-complaints').addEventListener('click', () => navigateTo(state.user?.role === 'ADMIN' ? '/admin/complaints' : '/complaints'));
  document.getElementById('nav-admin').addEventListener('click', () => navigateTo('/admin/reports'));
  document.getElementById('nav-create-complaint').addEventListener('click', () => navigateTo('/complaints/new'));
  document.getElementById('nav-users').addEventListener('click', () => navigateTo('/admin/users'));
  document.getElementById('nav-staff').addEventListener('click', () => navigateTo('/admin/staff'));
  document.getElementById('nav-profile-page').addEventListener('click', () => navigateTo(state.user?.role === 'ADMIN' ? '/admin/profile' : '/profile'));
  document.getElementById('header-profile-btn').addEventListener('click', () => navigateTo(state.user?.role === 'ADMIN' ? '/admin/profile' : '/profile'));
  document.getElementById('detail-back-btn').addEventListener('click', () => navigateTo(state.user?.role === 'ADMIN' ? '/admin/complaints' : '/complaints'));

  document.getElementById('refresh-profile-btn').addEventListener('click', loadProfile);
  document.getElementById('refresh-admin-btn').addEventListener('click', loadAdminPanel);
  document.getElementById('admin-user-role-filter').addEventListener('change', loadAdminPanel);
  document.getElementById('admin-user-search').addEventListener('input', loadAdminPanel);
  document.getElementById('filter-sort').addEventListener('change', loadComplaints);

  // Edit profile info
  document.getElementById('update-profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await apiFetch('/api/users/me', {
        method: 'PUT',
        body: JSON.stringify({
          name: document.getElementById('edit-name').value.trim(),
          department: document.getElementById('edit-department').value.trim(),
        }),
      });
      showToast(data.message, 'success');
      await loadProfile();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Change password
  document.getElementById('change-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-new-password').value;

    if (newPassword !== confirmPassword) {
      return showToast('New password and confirmation do not match.', 'error');
    }

    try {
      const data = await apiFetch('/api/users/me', {
        method: 'PUT',
        skipAuthReset: true,
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      e.target.reset();
      showToast(data.message, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Delete own account
  document.getElementById('delete-account-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = document.getElementById('delete-password').value;
    if (!window.confirm('Are you sure you want to permanently delete your account? This cannot be undone.')) {
      return;
    }
    try {
      const data = await apiFetch('/api/users/me', {
        method: 'DELETE',
        skipAuthReset: true,
        body: JSON.stringify({ password }),
      });
      clearSession();
      showToast(data.message, 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Complaint form toggle & submit
  document.getElementById('toggle-complaint-form-btn').addEventListener('click', () => {
    const card = document.getElementById('new-complaint-card');
    const editingId = document.getElementById('editing-complaint-id').value;
    const isHidden = card.classList.contains('hidden');

    if (isHidden || editingId) {
      resetComplaintForm();
      card.classList.remove('hidden');
    } else {
      card.classList.add('hidden');
    }
  });

  document.getElementById('cancel-complaint-form-btn').addEventListener('click', resetComplaintForm);
  document.getElementById('cancel-complaint-secondary-btn').addEventListener('click', resetComplaintForm);

  document.getElementById('complaint-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitButton = document.getElementById('submit-complaint-btn');
    setButtonBusy(submitButton, true, 'Submitting');
    const editingId = document.getElementById('editing-complaint-id').value;
    const payload = {
      title: document.getElementById('comp-title').value.trim(),
      category: document.getElementById('comp-category').value,
      priority: document.getElementById('comp-priority').value,
      location: document.getElementById('comp-location').value.trim(),
      description: document.getElementById('comp-description').value.trim(),
    };

    try {
      const data = await apiFetch(
        editingId ? `/api/complaints/${editingId}` : '/api/complaints',
        {
          method: editingId ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        }
      );
      showToast(data.message, 'success');
      resetComplaintForm();
      if (!editingId && state.user.role === 'STUDENT') await loadProfile();
      else await loadComplaints();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setButtonBusy(submitButton, false);
    }
  });

  // Filters
  document.getElementById('filter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadComplaints();
  });

  document.getElementById('reset-filters-btn').addEventListener('click', () => {
    document.getElementById('filter-form').reset();
    loadComplaints();
  });

  // Complaint card actions (event delegation)
  document.getElementById('complaints-list').addEventListener('click', async (e) => {
    if (e.target.closest('[data-retry-complaints]')) {
      await loadComplaints();
      return;
    }
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    const action = btn.dataset.action;
    const complaint = state.complaints.find((c) => c._id === id);
    if (!complaint) return;

    if (action === 'view') {
      navigateTo(`${state.user.role === 'ADMIN' ? '/admin/complaints' : '/complaints'}/${encodeURIComponent(id)}`);
    } else if (action === 'edit') {
      document.getElementById('editing-complaint-id').value = complaint._id;
      document.getElementById('comp-title').value = complaint.title;
      document.getElementById('comp-category').value = complaint.category;
      document.getElementById('comp-priority').value = complaint.priority;
      document.getElementById('comp-location').value = complaint.location;
      document.getElementById('comp-description').value = complaint.description;
      document.getElementById('complaint-form-title').textContent = 'Edit Complaint';
      document.getElementById('submit-complaint-btn').textContent = 'Save Complaint';
      document.getElementById('new-complaint-card').classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'delete') {
      if (!window.confirm(`Delete complaint "${complaint.title}"?`)) return;
      try {
        const res = await apiFetch(`/api/complaints/${id}`, { method: 'DELETE' });
        showToast(res.message, 'success');
        await loadComplaints();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  // Admin user table actions (event delegation)
  document.getElementById('admin-users-tbody').addEventListener('change', async (e) => {
    const select = e.target.closest('select[data-role-select]');
    if (!select) return;
    const userId = select.dataset.roleSelect;
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: select.value }),
      });
      showToast(res.message, 'success');
      await loadAdminPanel();
    } catch (err) {
      showToast(err.message, 'error');
      await loadAdminPanel();
    }
  });

  document.getElementById('admin-users-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-delete-user]');
    if (!btn) return;
    const userId = btn.dataset.deleteUser;
    const email = btn.dataset.userEmail;
    if (!window.confirm(`Permanently delete user "${email}"?`)) return;
    try {
      const res = await apiFetch(`/api/admin/users/${userId}`, { method: 'DELETE' });
      showToast(res.message, 'success');
      await loadAdminPanel();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Modal close
  document.getElementById('close-modal-btn').addEventListener('click', () => {
    document.getElementById('detail-modal').classList.add('hidden');
  });
  document.getElementById('detail-modal').addEventListener('click', (e) => {
    if (e.target.id === 'detail-modal') {
      e.target.classList.add('hidden');
    }
  });
};

// Bootstrap
const init = async () => {
  bindEvents();

  if (!state.token) {
    await renderRoute(window.location.pathname, window.location.search);
    return;
  }

  try {
    const data = await apiFetch('/api/auth/me');
    state.user = normalizeUserRole(data.user);
    await renderRoute(window.location.pathname, window.location.search);
  } catch {
    clearSession();
    await renderRoute(window.location.pathname, window.location.search);
  }
};

init();

