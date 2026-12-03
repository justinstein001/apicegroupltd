/* ==================================================
   APICE GROUP LTD — Administrative Dashboard
   ================================================== */

'use strict';

const API_URL   = ((window.APICE_CONFIG && window.APICE_CONFIG.API_URL) || '').replace(/\/+$/, '');
const TOKEN_KEY = 'apice_admin_token';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];

// ---- State ----
let currentAdmin = null;
let allProjects = [];
let allMessages = [];
let serviceData = { services: [], maxPhotos: 4, minPhotos: 1 };
let selectedService = null;    // service key currently being managed
let selectedFiles = [];        // new files chosen in the project form
let mediaToRemove = new Set(); // existing media marked for removal (edit mode)
let selectedCoverId = null;    // existing media chosen as cover (edit mode)
let previewUrls = [];          // object URLs to release
let serviceUploadKey = null;   // which service the file picker is for
let siteData = null;           // hero / about / team images
let sitePick = null;           // what the site image file picker is for
let previewState = null;       // pending upload shown in the preview window

const $ = (id) => document.getElementById(id);

// ================= API =================

const getToken = () => sessionStorage.getItem(TOKEN_KEY);

function assetUrl(u) {
  if (!u) return '';
  if (/^(https?:|data:|blob:)/.test(u)) return u;
  return u.startsWith('/uploads/') ? API_URL + u : u;
}

class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/** JSON or FormData request. Adds the login token and turns failures into ApiError. */
async function api(path, { method = 'GET', json, form, signal } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = 'Bearer ' + token;
  if (json) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(API_URL + path, { method, headers, body: json ? JSON.stringify(json) : form, signal });
  } catch (e) {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }
  let data = {};
  try { data = await res.json(); } catch (e) { /* empty body */ }

  if (res.status === 401 && path !== '/api/auth/login') {
    endSession('Your session has expired. Please sign in again.');
    throw new ApiError('Session expired', 401);
  }
  if (!res.ok) throw new ApiError(data.error || 'Request failed (' + res.status + ')', res.status);
  return data;
}

/** multipart upload with a progress callback (fetch cannot report upload progress). */
function upload(method, path, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, API_URL + path);
    xhr.setRequestHeader('Authorization', 'Bearer ' + getToken());
    xhr.timeout = 15 * 60 * 1000;
    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    }
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch (e) { /* empty */ }
      if (xhr.status === 401) { endSession('Your session has expired. Please sign in again.'); return reject(new ApiError('Session expired', 401)); }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      reject(new ApiError(data.error || 'Upload failed (' + xhr.status + ')', xhr.status));
    };
    xhr.onerror = () => reject(new ApiError('Upload failed. Check your connection and try again.', 0));
    xhr.ontimeout = () => reject(new ApiError('The upload took too long. Try fewer or smaller files.', 0));
    xhr.send(formData);
  });
}

// ================= INITIALISATION & AUTH =================

document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  checkAuth();
});

async function checkAuth() {
  if (!getToken()) return showLogin();
  try {
    const data = await api('/api/auth/me');
    currentAdmin = data.admin;
    showApp();
  } catch (err) {
    showLogin();
  }
}

function showLogin() {
  $('loginView').style.display = 'flex';
  $('appView').style.display = 'none';
}

function showApp() {
  $('loginView').style.display = 'none';
  $('appView').style.display = 'flex';
  $('adminNameDisplay').textContent = (currentAdmin && currentAdmin.name) || 'Administrator';
  $('adminEmailDisplay').textContent = (currentAdmin && currentAdmin.email) || '';
  loadDashboardData();
}

function endSession(message) {
  sessionStorage.removeItem(TOKEN_KEY);
  currentAdmin = null;
  showLogin();
  if (message) showToast(message, 'error');
}

async function handleLogin(e) {
  e.preventDefault();
  const loginError = $('loginError');
  const btn = $('loginBtn');
  loginError.style.display = 'none';

  btn.disabled = true;
  btn.querySelector('.btn-text').style.display = 'none';
  btn.querySelector('.btn-spinner').style.display = 'inline-block';
  // A sleeping server can take a while to answer the first request.
  const slowTimer = setTimeout(() => {
    loginError.className = 'alert-box info';
    loginError.textContent = 'Connecting to the server… this can take up to a minute if it was idle.';
    loginError.style.display = 'flex';
  }, 5000);

  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      json: { email: $('adminEmail').value.trim(), password: $('adminPassword').value },
    });
    sessionStorage.setItem(TOKEN_KEY, data.token);
    currentAdmin = data.admin;
    $('adminPassword').value = '';
    loginError.style.display = 'none';
    showApp();
    showToast('Welcome back, ' + (currentAdmin.name || 'Administrator'), 'success');
  } catch (err) {
    loginError.className = 'alert-box error';
    loginError.textContent = err.message;
    loginError.style.display = 'flex';
  } finally {
    clearTimeout(slowTimer);
    btn.disabled = false;
    btn.querySelector('.btn-text').style.display = 'inline-block';
    btn.querySelector('.btn-spinner').style.display = 'none';
  }
}

// ================= EVENTS =================

const ACTIONS = {
  'switch-tab':     (el) => switchTab(el.dataset.tab),
  'new-project':    () => openCreateProjectModal(),
  'edit-project':   (el) => openEditProjectModal(Number(el.dataset.id)),
  'view-album':     (el) => viewAlbum(Number(el.dataset.id)),
  'delete-project': (el) => confirmDeleteProject(Number(el.dataset.id)),
  'close-project':  () => closeProjectModal(),
  'close-message':  () => $('messageDetailModal').classList.remove('show'),
  'close-album':    () => closeAlbumModal(),
  'toggle-remove':  (el) => toggleRemoveExisting(Number(el.dataset.id)),
  'remove-new':     (el) => { selectedFiles.splice(Number(el.dataset.index), 1); renderFilePreviews(); },
  'view-message':   (el) => viewMessageDetails(Number(el.dataset.id)),
  'toggle-message': (el) => toggleMessageStatus(Number(el.dataset.id), el.dataset.status),
  'delete-message': (el) => confirmDeleteMessage(Number(el.dataset.id)),
  'service-pick':   (el) => pickServiceFile({ kind: 'add', key: el.dataset.key }, true),
  'service-replace':(el) => pickServiceFile({ kind: 'replace', key: el.dataset.key, id: Number(el.dataset.id) }, false),
  'service-primary':(el) => makeServicePhotoMain(el.dataset.key, Number(el.dataset.id)),
  'service-delete': (el) => deleteServicePhoto(el.dataset.key, Number(el.dataset.id)),
  'hero-add':       () => pickSiteFile({ kind: 'hero-add' }, true),
  'hero-replace':   (el) => pickSiteFile({ kind: 'hero-replace', id: Number(el.dataset.id) }, false),
  'hero-toggle':    (el) => updateHero(Number(el.dataset.id), { active: el.dataset.active === 'true' }),
  'hero-move':      (el) => updateHero(Number(el.dataset.id), { move: el.dataset.move }),
  'hero-delete':    (el) => deleteSiteImage('/api/admin/site-images/hero/' + el.dataset.id, 'Delete this slider image?'),
  'slot-pick':      (el) => pickSiteFile({ kind: 'slot', slot: el.dataset.slot }, false),
  'slot-delete':    (el) => deleteSiteImage('/api/admin/site-images/' + el.dataset.slot, 'Delete this image? The website will show its original picture again.'),
  'close-preview':  () => closePreview(),
};

function setupEventListeners() {
    // Password visibility controls
  document.querySelectorAll('.password-toggle').forEach((button) => {
    button.addEventListener('click', () => {
      const targetId = button.dataset.passwordTarget;
      const passwordInput = $(targetId);

      if (!passwordInput) return;

      const isVisible = passwordInput.type === 'text';

      passwordInput.type = isVisible ? 'password' : 'text';

      button.innerHTML = isVisible
        ? '<i class="fa-solid fa-eye"></i>'
        : '<i class="fa-solid fa-eye-slash"></i>';

      button.setAttribute(
        'aria-label',
        isVisible ? 'Show password' : 'Hide password'
      );

      button.setAttribute('aria-pressed', String(!isVisible));
    });
  });
  $('loginForm').addEventListener('submit', handleLogin);
    // Settings: password management and appearance
  $('changePasswordForm').addEventListener('submit', handleChangePassword);
  $('themeToggle').addEventListener('click', toggleTheme);

  // Restore the saved dashboard theme
  applyTheme(localStorage.getItem('apice_admin_theme') || 'light');

  $('logoutBtn').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (e) { /* stateless: nothing to undo */ }
    endSession();
    showToast('You have been logged out securely.', 'success');
  });

  const sidebar = document.querySelector('.sidebar');
  const toggle = $('mobileSidebarToggle');
  if (toggle) toggle.addEventListener('click', () => sidebar.classList.toggle('open'));

  document.querySelectorAll('.sidebar-nav .nav-item').forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab(item.dataset.tab);
      if (window.innerWidth <= 900) sidebar.classList.remove('open');
    });
  });

  // One click handler for every button rendered by the dashboard
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (el && ACTIONS[el.dataset.action]) {
      e.preventDefault();
      ACTIONS[el.dataset.action](el);
    }
  });

  // Choosing a cover photo
  document.addEventListener('change', (e) => {
    if (e.target.name === 'cover_radio') {
      selectedCoverId = Number(e.target.value);
      document.querySelectorAll('.existing-image-card').forEach(c => c.classList.toggle('is-cover', Number(c.dataset.id) === selectedCoverId));
    }
  });

  $('projectSearchInput').addEventListener('input', (e) => filterProjects(e.target.value.toLowerCase()));
  $('messageSearchInput').addEventListener('input', (e) => filterMessages(e.target.value.toLowerCase()));

  document.querySelectorAll('.msg-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.msg-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      loadMessages(btn.dataset.status);
    });
  });

  setupProjectDropzone();
  $('projectForm').addEventListener('submit', handleProjectSubmit);

  // Services: choose a service, then pick files (previewed before saving)
  $('serviceSelect').addEventListener('change', (e) => { selectedService = e.target.value; renderServices(); });
  $('serviceFileInput').addEventListener('change', (e) => {
    const files = Array.from(e.target.files);
    e.target.value = '';
    if (serviceUploadKey && files.length) stageServiceUpload(serviceUploadKey, files);
  });

  // Site images: choose a file, preview it, then save
  $('siteFileInput').addEventListener('change', (e) => {
    const files = Array.from(e.target.files);
    e.target.value = '';
    if (sitePick && files.length) stageSiteUpload(sitePick, files);
  });
  $('imagePreviewSave').addEventListener('click', savePreview);

  // Escape closes the top-most dialog
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = Array.from(document.querySelectorAll('.modal-backdrop.show')).pop();
    if (open) open.classList.remove('show');
  });
}

function switchTab(tabId) {
  document.querySelectorAll('.sidebar-nav .nav-item').forEach(item => item.classList.toggle('active', item.dataset.tab === tabId));
  document.querySelectorAll('.tab-pane').forEach(pane => pane.classList.toggle('active', pane.id === 'tab-' + tabId));

  const titles = { overview: 'Dashboard Overview', projects: 'Project Management', services: 'Service Photos', site: 'Site Images', messages: 'Customer Inquiries', settings: 'Administrator Settings' };
  $('pageTitle').textContent = titles[tabId] || 'Admin Portal';

  if (tabId === 'overview') loadDashboardData();
  if (tabId === 'projects') loadProjects();
  if (tabId === 'services') loadServices();
  if (tabId === 'site') loadSiteImages();
  if (tabId === 'messages') loadMessages();
}
// ================= SETTINGS: THEME =================

function applyTheme(theme) {
  const selected = theme === 'dark' ? 'dark' : 'light';

  document.documentElement.dataset.theme = selected;

  const button = $('themeToggle');

  if (button) {
    button.innerHTML = selected === 'dark'
      ? '<i class="fa-solid fa-sun"></i> Light Mode'
      : '<i class="fa-solid fa-moon"></i> Dark Mode';

    button.setAttribute(
      'aria-label',
      selected === 'dark'
        ? 'Switch to light mode'
        : 'Switch to dark mode'
    );
  }
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme || 'light';
  const next = current === 'dark' ? 'light' : 'dark';

  try {
    localStorage.setItem('apice_admin_theme', next);
  } catch (error) {
    console.warn('Could not save theme preference.', error);
  }

  applyTheme(next);
}


// ================= SETTINGS: CHANGE PASSWORD =================

async function handleChangePassword(e) {
  e.preventDefault();

  const currentPassword = $('currentPassword').value;
  const newPassword = $('newPassword').value;
  const confirmPassword = $('confirmPassword').value;
  const feedback = $('passwordFeedback');

  feedback.style.display = 'none';

  if (newPassword.length < 12) {
    showPasswordFeedback('New password must contain at least 12 characters.', 'error');
    return;
  }

  if (new TextEncoder().encode(newPassword).length > 72) {
    showPasswordFeedback('New password must not exceed 72 UTF-8 bytes.', 'error');
    return;
  }

  if (newPassword !== confirmPassword) {
    showPasswordFeedback('The new passwords do not match.', 'error');
    return;
  }

  if (newPassword === currentPassword) {
    showPasswordFeedback('Choose a password different from your current password.', 'error');
    return;
  }

  const button = e.submitter || e.target.querySelector('button[type="submit"]');
  button.disabled = true;

  try {
    const result = await api('/api/auth/change-password', {
      method: 'POST',
      json: { currentPassword, newPassword }
    });

    e.target.reset();

    showPasswordFeedback(
      result.message || 'Password changed successfully.',
      'success'
    );

    showToast('Administrator password updated successfully.', 'success');

  } catch (error) {
    if (error.status !== 401) {
      showPasswordFeedback(error.message, 'error');
    }
  } finally {
    button.disabled = false;
  }
}

function showPasswordFeedback(message, type) {
  const feedback = $('passwordFeedback');

  feedback.textContent = message;
  feedback.className = 'alert-box ' + type;
  feedback.style.display = 'block';
}
// ================= DASHBOARD =================

async function loadDashboardData() {
  try {
    const data = await api('/api/admin/dashboard');
    $('statProjects').textContent = data.totalProjects || 0;
    $('statMedia').textContent = data.totalMedia || 0;
    $('statMessages').textContent = data.totalMessages || 0;
    $('statUnread').textContent = data.unreadMessages || 0;
    $('sidebarProjectCount').textContent = data.totalProjects || 0;

    const badge = $('sidebarUnreadBadge');
    badge.textContent = data.unreadMessages;
    badge.style.display = data.unreadMessages > 0 ? 'inline-block' : 'none';

    renderRecentMessages(data.recentMessages || []);
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

function renderRecentMessages(messages) {
  const tbody = $('recentMessagesBody');
  if (!messages.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">No messages received yet.</td></tr>';
    return;
  }
  tbody.innerHTML = messages.map(msg => `
    <tr>
      <td><strong>${escapeHtml(msg.name)}</strong><br><small class="text-muted">${escapeHtml(msg.email)}</small></td>
      <td>${escapeHtml(msg.subject || 'General Inquiry')}</td>
      <td>${formatDate(msg.created_at)}</td>
      <td><span class="status-badge ${escapeHtml(msg.status)}">${escapeHtml(msg.status)}</span></td>
      <td><button class="btn-card-action" data-action="view-message" data-id="${msg.id}"><i class="fa-solid fa-eye"></i> View</button></td>
    </tr>`).join('');
}

// ================= PROJECTS =================

async function loadProjects() {
  const grid = $('projectsAdminGrid');
  grid.innerHTML = '<div class="loading-state"><i class="fa-solid fa-spinner fa-spin"></i> Loading projects...</div>';
  try {
    const data = await api('/api/admin/projects');
    allProjects = data.projects || [];
    renderProjectsAdmin(allProjects);
    $('sidebarProjectCount').textContent = allProjects.length;
  } catch (err) {
    grid.innerHTML = '<div class="alert-box error">' + escapeHtml(err.message) + '</div>';
  }
}

function thumbMarkup(item, alt) {
  if (!item) return '<div style="height:100%;display:flex;align-items:center;justify-content:center;color:var(--slate-400);font-size:2.2rem;"><i class="fa-solid fa-image"></i></div>';
  if (item.type === 'video' && !item.poster) {
    return `<video src="${escapeHtml(assetUrl(item.url))}#t=0.5" muted playsinline preload="metadata"></video>`;
  }
  return `<img src="${escapeHtml(assetUrl(item.type === 'video' ? item.poster : (item.thumb || item.url)))}" alt="${escapeHtml(alt || '')}" loading="lazy">`;
}

function renderProjectsAdmin(projects) {
  const grid = $('projectsAdminGrid');
  if (!projects.length) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1/-1; text-align: center; padding: 48px 20px;">
        <i class="fa-solid fa-folder-open" style="font-size: 48px; color: var(--slate-300); margin-bottom: 16px;"></i>
        <h3>No Projects Published Yet</h3>
        <p style="color: var(--slate-500); margin-bottom: 20px;">Add your first project to show it in the Projects section of the website.</p>
        <button class="btn-primary" data-action="new-project"><i class="fa-solid fa-plus"></i> Add New Project</button>
      </div>`;
    return;
  }

  grid.innerHTML = projects.map(p => {
    const photos = p.media.filter(m => m.type === 'image').length;
    const videos = p.media.length - photos;
    return `
      <div class="project-admin-card">
        <div class="project-card-image">
          ${thumbMarkup(p.cover, p.name)}
          <span class="category-tag">${escapeHtml(p.category || 'general')}</span>
          <span class="media-count-badge"><i class="fa-solid fa-images"></i> ${photos} photo${photos === 1 ? '' : 's'}${videos ? ' · <i class="fa-solid fa-video"></i> ' + videos : ''}</span>
        </div>
        <div class="project-card-content">
          <h3>${escapeHtml(p.name)}</h3>
          <p>${escapeHtml(p.description || 'No description provided.')}</p>
          <div class="project-card-actions">
            <button class="btn-card-action" data-action="view-album" data-id="${p.id}"><i class="fa-solid fa-images"></i> Album</button>
            <button class="btn-card-action" data-action="edit-project" data-id="${p.id}"><i class="fa-solid fa-pen-to-square"></i> Edit</button>
            <button class="btn-card-action delete" data-action="delete-project" data-id="${p.id}"><i class="fa-solid fa-trash"></i> Delete</button>
          </div>
        </div>
      </div>`;
  }).join('');
}

function filterProjects(query) {
  renderProjectsAdmin(allProjects.filter(p =>
    [p.name, p.category, p.description].some(v => v && v.toLowerCase().includes(query))));
}

// ---- Project form: files ----

function setupProjectDropzone() {
  const zone = $('projectDropzone');
  const input = $('projectFilesInput');
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
  ['dragleave', 'dragend'].forEach(t => zone.addEventListener(t, () => zone.classList.remove('dragover')));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('dragover'); addProjectFiles(e.dataTransfer.files); });
  input.addEventListener('change', () => { addProjectFiles(input.files); input.value = ''; });
}

/** Returns an error message if the file can't be uploaded, otherwise null. */
function checkFile(file, { imagesOnly = false } = {}) {
  const isImage = IMAGE_TYPES.includes(file.type);
  const isVideo = VIDEO_TYPES.includes(file.type);
  if (!isImage && !(isVideo && !imagesOnly)) {
    return `"${file.name}" is not a supported ${imagesOnly ? 'photo (JPG, PNG, WEBP, GIF)' : 'photo or video (MP4, MOV, WEBM)'}.`;
  }
  if (isImage && file.size > MAX_IMAGE_BYTES) return `"${file.name}" is larger than 10 MB.`;
  if (isVideo && file.size > MAX_VIDEO_BYTES) return `"${file.name}" is larger than 100 MB.`;
  return null;
}

function addProjectFiles(fileList) {
  for (const file of Array.from(fileList)) {
    const problem = checkFile(file);
    if (problem) { showToast(problem, 'error'); continue; }
    selectedFiles.push(file);
  }
  renderFilePreviews();
}

function releasePreviews() {
  previewUrls.forEach(u => URL.revokeObjectURL(u));
  previewUrls = [];
}

function renderFilePreviews() {
  releasePreviews();
  const list = $('uploadPreviewList');
  list.innerHTML = '';
  selectedFiles.forEach((file, index) => {
    const url = URL.createObjectURL(file);
    previewUrls.push(url);
    const item = document.createElement('div');
    item.className = 'preview-item';
    item.innerHTML = file.type.startsWith('video/')
      ? `<video src="${url}#t=0.5" muted playsinline preload="metadata"></video><span class="media-type-badge"><i class="fa-solid fa-video"></i> Video</span>`
      : `<img src="${url}" alt="">`;
    item.insertAdjacentHTML('beforeend', `<button type="button" class="preview-remove" data-action="remove-new" data-index="${index}" aria-label="Remove file">&times;</button>`);
    list.appendChild(item);
  });
}

// ---- Project form: open / save ----

function resetProgress() {
  $('uploadProgress').hidden = true;
  $('uploadProgressFill').style.width = '0';
}

function openCreateProjectModal() {
  $('projectModalTitle').innerHTML = '<i class="fa-solid fa-folder-plus"></i> Add New Project';
  $('projectIdField').value = '';
  $('projectName').value = '';
  $('projectCategory').value = 'residential';
  $('projectDescription').value = '';
  $('existingImagesSection').style.display = 'none';
  $('uploadLabel').textContent = 'Photos & Videos';

  selectedFiles = [];
  mediaToRemove = new Set();
  selectedCoverId = null;
  renderFilePreviews();
  resetProgress();
  $('projectModal').classList.add('show');
  $('projectName').focus();
}

async function openEditProjectModal(projectId) {
  try {
    const { project } = await api('/api/admin/projects/' + projectId);

    $('projectModalTitle').innerHTML = '<i class="fa-solid fa-pen-to-square"></i> Edit Project';
    $('projectIdField').value = project.id;
    $('projectName').value = project.name || '';
    $('projectCategory').value = project.category || 'general';
    $('projectDescription').value = project.description || '';
    $('uploadLabel').textContent = 'Add more photos & videos';

    selectedFiles = [];
    mediaToRemove = new Set();
    selectedCoverId = project.cover_image_id;
    renderFilePreviews();
    resetProgress();

    const grid = $('existingImagesGrid');
    $('existingImagesSection').style.display = project.media.length ? 'block' : 'none';
    grid.innerHTML = project.media.map(m => `
      <div class="existing-image-card ${m.id === selectedCoverId ? 'is-cover' : ''}" data-id="${m.id}" id="existing-${m.id}">
        ${thumbMarkup(m, 'Project media')}
        <label class="cover-select"><input type="radio" name="cover_radio" value="${m.id}" ${m.id === selectedCoverId ? 'checked' : ''}> Cover</label>
        ${m.type === 'video' ? '<span class="media-type-badge"><i class="fa-solid fa-video"></i> Video</span>' : ''}
        <button type="button" class="remove-existing-btn" data-action="toggle-remove" data-id="${m.id}" title="Remove" aria-label="Remove">&times;</button>
      </div>`).join('');

    $('projectModal').classList.add('show');
  } catch (err) {
    if (err.status !== 401) showToast('Could not load the project: ' + err.message, 'error');
  }
}

function toggleRemoveExisting(id) {
  const card = $('existing-' + id);
  if (mediaToRemove.has(id)) mediaToRemove.delete(id); else mediaToRemove.add(id);
  if (card) card.classList.toggle('marked-remove', mediaToRemove.has(id));
}

function closeProjectModal() {
  $('projectModal').classList.remove('show');
  releasePreviews();
}

async function handleProjectSubmit(e) {
  e.preventDefault();
  const saveBtn = $('saveProjectBtn');
  const projectId = $('projectIdField').value;
  const isEdit = Boolean(projectId);
  const name = $('projectName').value.trim();
  if (!name) return showToast('Project name is required.', 'error');

  const form = new FormData();
  form.append('name', name);
  form.append('category', $('projectCategory').value);
  form.append('description', $('projectDescription').value.trim());
  selectedFiles.forEach(f => form.append('media', f));
  if (isEdit) {
    form.append('remove_media', JSON.stringify(Array.from(mediaToRemove)));
    if (selectedCoverId && !mediaToRemove.has(selectedCoverId)) form.append('cover_media_id', selectedCoverId);
  }

  saveBtn.disabled = true;
  saveBtn.querySelector('.btn-text').style.display = 'none';
  saveBtn.querySelector('.btn-spinner').style.display = 'inline-block';

  if (selectedFiles.length) { $('uploadProgress').hidden = false; $('uploadProgressText').textContent = 'Uploading… 0%'; }

  try {
    await upload(isEdit ? 'PUT' : 'POST', isEdit ? '/api/admin/projects/' + projectId : '/api/admin/projects', form, (ratio) => {
      const pct = Math.round(ratio * 100);
      $('uploadProgressFill').style.width = pct + '%';
      $('uploadProgressText').textContent = pct < 100 ? `Uploading… ${pct}%` : 'Processing… this can take a moment for videos';
    });
    closeProjectModal();
    showToast(isEdit ? 'Project updated.' : 'Project published to the website.', 'success');
    loadProjects();
    loadDashboardData();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.querySelector('.btn-text').style.display = 'inline-block';
    saveBtn.querySelector('.btn-spinner').style.display = 'none';
    resetProgress();
  }
}

async function confirmDeleteProject(id) {
  const project = allProjects.find(p => p.id === id);
  if (!confirm(`Delete "${project ? project.name : 'this project'}"?\nIts photos and videos will be removed permanently.`)) return;
  try {
    await api('/api/admin/projects/' + id, { method: 'DELETE' });
    showToast('Project deleted.', 'success');
    loadProjects();
    loadDashboardData();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

async function viewAlbum(projectId) {
  try {
    const { project } = await api('/api/admin/projects/' + projectId);
    $('albumModalTitle').innerHTML = '<i class="fa-solid fa-images"></i> Album: ' + escapeHtml(project.name);
    $('albumViewerGrid').innerHTML = project.media.length
      ? project.media.map(m => `
          <div class="album-item">
            ${m.type === 'video'
              ? `<video src="${escapeHtml(assetUrl(m.url))}" controls preload="metadata" playsinline ${m.poster ? `poster="${escapeHtml(assetUrl(m.poster))}"` : ''}></video>`
              : `<img src="${escapeHtml(assetUrl(m.thumb || m.url))}" alt="Project photo">`}
            <small class="text-muted">${escapeHtml(m.name || (m.type === 'video' ? 'Video' : 'Photo'))}</small>
          </div>`).join('')
      : '<p class="text-muted text-center" style="grid-column: 1/-1;">No photos or videos yet.</p>';
    $('albumModal').classList.add('show');
  } catch (err) {
    if (err.status !== 401) showToast('Could not load the album: ' + err.message, 'error');
  }
}

function closeAlbumModal() {
  $('albumViewerGrid').querySelectorAll('video').forEach(v => v.pause());
  $('albumModal').classList.remove('show');
}

// ================= SERVICES (1–4 images per service) =================

async function loadServices() {
  try {
    serviceData = await api('/api/admin/services');
    if (!selectedService || !serviceData.services.some(s => s.key === selectedService)) {
      // open the first service that still needs an image, otherwise the first one
      const needs = serviceData.services.find(s => s.media.length < serviceData.minPhotos);
      selectedService = (needs || serviceData.services[0]).key;
    }
    renderServices();
  } catch (err) {
    $('serviceManager').innerHTML = '<div class="alert-box error">' + escapeHtml(err.message) + '</div>';
  }
}

function renderServices() {
  const { maxPhotos: max, minPhotos: min } = serviceData;

  $('serviceSelect').innerHTML = serviceData.services.map(s => {
    const n = s.media.length;
    const note = n < min ? ' — needs ' + min + ' image' : ' — ' + n + ' / ' + max + ' images';
    return `<option value="${s.key}" ${s.key === selectedService ? 'selected' : ''}>${escapeHtml(s.title + note)}</option>`;
  }).join('');

  const s = serviceData.services.find(x => x.key === selectedService);
  const n = s.media.length;
  const slots = [];
  for (let i = 0; i < max; i++) {
    const m = s.media[i];
    if (m) {
      const onlyOne = n <= min;
      slots.push(`
        <div class="slot-tile">
          <div class="slot-thumb">
            ${imgTag(m, s.title)}
            <span class="slide-order">${i + 1}</span>
            <span class="slide-state">${i === 0 ? 'Main · large' : 'Supporting'}</span>
          </div>
          <div class="slide-actions">
            <button class="btn-card-action" data-action="service-replace" data-key="${s.key}" data-id="${m.id}" title="Replace this image"><i class="fa-solid fa-rotate"></i> Replace</button>
            ${i === 0 ? '' : `<button class="btn-card-action" data-action="service-primary" data-key="${s.key}" data-id="${m.id}" title="Make this the large main image"><i class="fa-solid fa-star"></i> Main</button>`}
            <button class="btn-card-action delete" data-action="service-delete" data-key="${s.key}" data-id="${m.id}" ${onlyOne ? 'disabled title="Each service needs at least one image"' : 'title="Delete this image"'}><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>`);
    } else {
      slots.push(`
        <button type="button" class="slot-empty" data-action="service-pick" data-key="${s.key}">
          <i class="fa-solid fa-plus"></i>
          <span>Add image</span>
          <small>${i === 0 ? 'Main (large)' : 'Supporting'}</small>
        </button>`);
    }
  }

  $('serviceManager').innerHTML = `
    <div class="site-block-head">
      <div>
        <h3><i class="fa-solid fa-images"></i> ${escapeHtml(s.title)} <small>${n} / ${max} images</small></h3>
        <p class="text-muted">JPG, PNG, WEBP or GIF, up to 10 MB each. Landscape photos work best.</p>
      </div>
    </div>
    ${n < min
      ? `<div class="service-notice warn"><i class="fa-solid fa-triangle-exclamation"></i><span>This service needs at least ${min} image. Until you upload one, the website shows its original picture.</span></div>`
      : n >= max
        ? `<div class="service-notice ok"><i class="fa-solid fa-circle-check"></i><span>All ${max} image slots are used. Replace or delete an image to change them.</span></div>`
        : ''}
    <div class="service-slots">${slots.join('')}</div>`;
}

function pickServiceFile(target, multiple) {
  serviceUploadKey = target;
  const input = $('serviceFileInput');
  input.multiple = multiple;
  input.click();
}

/** Check the chosen files, then show them in the preview window. Nothing is uploaded until the admin saves. */
function stageServiceUpload(target, files) {
  const service = serviceData.services.find(s => s.key === target.key);
  if (!service) return;

  for (const f of files) {
    const problem = checkFile(f, { imagesOnly: true });
    if (problem) return showToast(problem, 'error');
  }
  if (target.kind === 'add') {
    const room = serviceData.maxPhotos - service.media.length;
    if (room <= 0) return showToast(`${service.title} already has ${serviceData.maxPhotos} images. Replace or delete one first.`, 'error');
    if (files.length > room) return showToast(`You can add ${room} more image${room === 1 ? '' : 's'} to this service (maximum ${serviceData.maxPhotos}).`, 'error');
  }

  openPreview({
    title: service.title,
    files,
    single: target.kind === 'replace',
    saveLabel: target.kind === 'replace' ? 'Replace image' : `Add ${files.length} image${files.length === 1 ? '' : 's'}`,
    send: (onProgress) => {
      const form = new FormData();
      if (target.kind === 'replace') {
        form.append('photo', files[0]);
        return upload('PUT', `/api/admin/services/${target.key}/photos/${target.id}`, form, onProgress);
      }
      files.forEach(f => form.append('photos', f));
      return upload('POST', `/api/admin/services/${target.key}/photos`, form, onProgress);
    },
    done: loadServices,
  });
}

async function makeServicePhotoMain(key, id) {
  try {
    await api(`/api/admin/services/${key}/photos/${id}/primary`, { method: 'PATCH' });
    showToast('Main image updated.', 'success');
    loadServices();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

async function deleteServicePhoto(key, id) {
  if (!confirm('Delete this image? This cannot be undone.')) return;
  try {
    await api(`/api/admin/services/${key}/photos/${id}`, { method: 'DELETE' });
    showToast('Image deleted.', 'success');
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
  loadServices();
}

// ================= SITE IMAGES (hero slider, About, team) =================

async function loadSiteImages() {
  try {
    siteData = await api('/api/admin/site-images');
    renderSiteImages();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

function imgTag(img, alt) {
  return `<img src="${escapeHtml(assetUrl(img.thumb || img.url))}" alt="${escapeHtml(alt)}" loading="lazy">`;
}

function renderSiteImages() {
  const d = siteData;

  // Hero slider
  $('heroCount').textContent = `${d.hero.length} / ${d.heroMax}`;
  $('heroAdminGrid').innerHTML = d.hero.length ? d.hero.map((h, i) => `
    <div class="slide-card ${h.active ? '' : 'is-hidden'}">
      <div class="slide-thumb">
        ${imgTag(h, 'Slider image ' + (i + 1))}
        <span class="slide-order">${i + 1}</span>
        <span class="slide-state">${h.active ? 'Showing' : 'Hidden'}</span>
      </div>
      <div class="slide-actions">
        <button class="btn-card-action" data-action="hero-move" data-id="${h.id}" data-move="up" title="Move earlier" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-left"></i></button>
        <button class="btn-card-action" data-action="hero-move" data-id="${h.id}" data-move="down" title="Move later" ${i === d.hero.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-right"></i></button>
        <button class="btn-card-action" data-action="hero-toggle" data-id="${h.id}" data-active="${!h.active}" title="${h.active ? 'Hide from website' : 'Show on website'}"><i class="fa-solid ${h.active ? 'fa-eye-slash' : 'fa-eye'}"></i></button>
        <button class="btn-card-action" data-action="hero-replace" data-id="${h.id}" title="Replace image"><i class="fa-solid fa-rotate"></i></button>
        <button class="btn-card-action delete" data-action="hero-delete" data-id="${h.id}" title="Delete"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>`).join('')
    : `<div class="slide-card"><div class="slide-thumb"><img src="${escapeHtml(assetUrl(d.heroFallback))}" alt="Default background"><span class="slide-state">Default</span></div>
       <div class="slide-actions"><span class="text-muted" style="font-size:.82rem;">The website's original background is showing. Add images to start the slider.</span></div></div>`;
  document.querySelector('[data-action="hero-add"]').disabled = d.hero.length >= d.heroMax;

  // About + team: one card per slot
  const card = (s) => {
    const current = s.slot === 'about' ? d.about : d.team[s.slot];
    return `
      <div class="single-card">
        <h4>${escapeHtml(s.title)}</h4>
        <div class="single-thumb">
          ${current ? imgTag(current, s.title) : `<img src="${escapeHtml(assetUrl(s.fallback))}" alt="Default image">`}
          <span class="slide-state">${current ? 'Uploaded' : 'Default'}</span>
        </div>
        <div class="slide-actions">
          <button class="btn-card-action" data-action="slot-pick" data-slot="${s.slot}"><i class="fa-solid fa-upload"></i> ${current ? 'Replace' : 'Upload'}</button>
          ${current ? `<button class="btn-card-action delete" data-action="slot-delete" data-slot="${s.slot}"><i class="fa-solid fa-trash"></i> Delete</button>` : ''}
        </div>
      </div>`;
  };
  $('aboutAdminGrid').innerHTML = d.slots.filter(s => s.slot === 'about').map(card).join('');
  $('teamAdminGrid').innerHTML  = d.slots.filter(s => s.slot !== 'about').map(card).join('');
}

function pickSiteFile(target, multiple) {
  sitePick = target;
  const input = $('siteFileInput');
  input.multiple = multiple;
  input.click();
}

/** Validate the chosen files, then show them in the preview window. Nothing is uploaded yet. */
function stageSiteUpload(target, files) {
  for (const f of files) {
    const problem = checkFile(f, { imagesOnly: true });
    if (problem) return showToast(problem, 'error');
  }
  if (target.kind === 'hero-add') {
    const room = siteData.heroMax - siteData.hero.length;
    if (files.length > room) return showToast(`The slider has room for ${room} more image${room === 1 ? '' : 's'}.`, 'error');
  }

  const titles = {
    'hero-add': 'Add to hero slider',
    'hero-replace': 'Replace slider image',
  };
  const slot = target.kind === 'slot' ? siteData.slots.find(s => s.slot === target.slot) : null;
  const isReplace = target.kind === 'hero-replace' || (slot && (slot.slot === 'about' ? siteData.about : siteData.team[slot.slot]));

  openPreview({
    title: slot ? slot.title : titles[target.kind],
    files,
    single: target.kind !== 'hero-add',
    saveLabel: target.kind === 'hero-add' ? `Add ${files.length} image${files.length === 1 ? '' : 's'}` : (isReplace ? 'Replace image' : 'Save image'),
    send: (onProgress) => {
      const form = new FormData();
      if (target.kind === 'hero-add') {
        files.forEach(f => form.append('images', f));
        return upload('POST', '/api/admin/site-images/hero', form, onProgress);
      }
      form.append('image', files[0]);
      const path = target.kind === 'hero-replace' ? '/api/admin/site-images/hero/' + target.id : '/api/admin/site-images/' + target.slot;
      return upload('PUT', path, form, onProgress);
    },
  });
}

function openPreview(state) {
  previewState = state;
  const grid = $('imagePreviewGrid');
  grid.classList.toggle('single', state.single);
  grid.innerHTML = '';
  state.urls = state.files.map(f => URL.createObjectURL(f));
  state.files.forEach((f, i) => {
    const fig = document.createElement('figure');
    fig.innerHTML = `<img src="${state.urls[i]}" alt="Preview"><figcaption>${escapeHtml(f.name)} · ${(f.size / 1048576).toFixed(1)} MB</figcaption>`;
    grid.appendChild(fig);
  });
  $('imagePreviewTitle').innerHTML = '<i class="fa-solid fa-eye"></i> Preview — ' + escapeHtml(state.title);
  $('imagePreviewSaveText').textContent = state.saveLabel;
  $('imagePreviewSave').disabled = false;
  $('imagePreviewProgress').hidden = true;
  $('imagePreviewFill').style.width = '0';
  $('imagePreviewModal').classList.add('show');
}

function closePreview() {
  if (previewState) previewState.urls.forEach(u => URL.revokeObjectURL(u));
  previewState = null;
  $('imagePreviewModal').classList.remove('show');
}

async function savePreview() {
  if (!previewState) return;
  const btn = $('imagePreviewSave');
  btn.disabled = true;
  $('imagePreviewProgress').hidden = false;
  try {
    await previewState.send((ratio) => {
      const pct = Math.round(ratio * 100);
      $('imagePreviewFill').style.width = pct + '%';
      $('imagePreviewText').textContent = pct < 100 ? `Uploading… ${pct}%` : 'Processing…';
    });
    const after = previewState.done || loadSiteImages;
    closePreview();
    showToast('Saved. The website now shows the new image.', 'success');
    after();
  } catch (err) {
    btn.disabled = false;
    $('imagePreviewProgress').hidden = true;
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

async function updateHero(id, change) {
  try {
    await api('/api/admin/site-images/hero/' + id, { method: 'PATCH', json: change });
    loadSiteImages();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

async function deleteSiteImage(path, question) {
  if (!confirm(question)) return;
  try {
    await api(path, { method: 'DELETE' });
    showToast('Image deleted.', 'success');
    loadSiteImages();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

// ================= MESSAGES =================

async function loadMessages(status = '') {
  const tbody = $('messagesTableBody');
  tbody.innerHTML = '<tr><td colspan="7" class="text-center"><i class="fa-solid fa-spinner fa-spin"></i> Loading customer inquiries...</td></tr>';
  try {
    const data = await api('/api/admin/messages' + (status ? '?status=' + encodeURIComponent(status) : ''));
    allMessages = data.messages || [];
    renderMessagesTable(allMessages);
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-danger">' + escapeHtml(err.message) + '</td></tr>';
  }
}

function renderMessagesTable(messages) {
  const tbody = $('messagesTableBody');
  if (!messages.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted" style="padding: 32px;">No messages found in this category.</td></tr>';
    return;
  }
  tbody.innerHTML = messages.map(msg => `
    <tr class="${msg.status === 'unread' ? 'fw-bold' : ''}">
      <td>${escapeHtml(msg.name)}</td>
      <td><a href="mailto:${escapeHtml(msg.email)}">${escapeHtml(msg.email)}</a></td>
      <td>${escapeHtml(msg.phone || '—')}</td>
      <td>${escapeHtml(msg.subject || 'General Inquiry')}</td>
      <td>${formatDate(msg.created_at)}</td>
      <td><span class="status-badge ${escapeHtml(msg.status)}">${escapeHtml(msg.status)}</span></td>
      <td>
        <div style="display:flex;gap:6px;">
          <button class="btn-card-action" data-action="view-message" data-id="${msg.id}" title="Read message"><i class="fa-solid fa-envelope-open"></i></button>
          <button class="btn-card-action" data-action="toggle-message" data-id="${msg.id}" data-status="${msg.status === 'unread' ? 'read' : 'unread'}" title="Mark as ${msg.status === 'unread' ? 'read' : 'unread'}"><i class="fa-solid ${msg.status === 'unread' ? 'fa-check' : 'fa-envelope'}"></i></button>
          <button class="btn-card-action delete" data-action="delete-message" data-id="${msg.id}" title="Delete message"><i class="fa-solid fa-trash"></i></button>
        </div>
      </td>
    </tr>`).join('');
}

function filterMessages(query) {
  renderMessagesTable(allMessages.filter(m =>
    [m.name, m.email, m.subject, m.message].some(v => v && v.toLowerCase().includes(query))));
}

async function viewMessageDetails(id) {
  try {
    const { message: msg } = await api('/api/admin/messages/' + id);
    $('messageDetailBody').innerHTML = `
      <div style="margin-bottom: 16px;">
        <span class="status-badge ${escapeHtml(msg.status)}" style="float: right;">${escapeHtml(msg.status)}</span>
        <h4 style="font-size: 1.15rem; color: var(--primary);">${escapeHtml(msg.subject || 'Inquiry')}</h4>
        <small style="color: var(--slate-500);">${formatDate(msg.created_at)}</small>
      </div>
      <div style="background: var(--slate-50); padding: 14px; border-radius: var(--radius-md); margin-bottom: 20px;">
        <p><strong>From:</strong> ${escapeHtml(msg.name)}</p>
        <p><strong>Email:</strong> <a href="mailto:${escapeHtml(msg.email)}">${escapeHtml(msg.email)}</a></p>
        <p><strong>Phone:</strong> ${escapeHtml(msg.phone || 'Not provided')}</p>
      </div>
      <div>
        <label style="font-weight: 600; color: var(--slate-700); display: block; margin-bottom: 6px;">Message:</label>
        <div style="white-space: pre-wrap; line-height: 1.6; background: var(--theme-surface-soft); padding: 16px; border: 1px solid var(--theme-border); border-radius: var(--radius-md); color: var(--theme-text);">${escapeHtml(msg.message)}</div>
      </div>`;

    $('messageDetailFooter').innerHTML = `
      <a href="mailto:${escapeHtml(msg.email)}?subject=${encodeURIComponent('Re: ' + (msg.subject || 'APICE GROUP Inquiry'))}" class="btn-primary" style="margin-right:auto;"><i class="fa-solid fa-reply"></i> Reply via Email</a>
      <button class="btn-secondary" data-action="toggle-message" data-id="${msg.id}" data-status="${msg.status === 'archived' ? 'read' : 'archived'}"><i class="fa-solid fa-box-archive"></i> ${msg.status === 'archived' ? 'Unarchive' : 'Archive'}</button>
      <button class="btn-danger" data-action="delete-message" data-id="${msg.id}"><i class="fa-solid fa-trash"></i> Delete</button>`;

    $('messageDetailModal').classList.add('show');
    loadDashboardData();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

async function toggleMessageStatus(id, status) {
  try {
    await api('/api/admin/messages/' + id, { method: 'PATCH', json: { status } });
    showToast('Message marked as ' + status + '.', 'success');
    $('messageDetailModal').classList.remove('show');
    loadMessages();
    loadDashboardData();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

async function confirmDeleteMessage(id) {
  if (!confirm('Permanently delete this message?')) return;
  try {
    await api('/api/admin/messages/' + id, { method: 'DELETE' });
    showToast('Message deleted.', 'success');
    $('messageDetailModal').classList.remove('show');
    loadMessages();
    loadDashboardData();
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
}

// ================= UTILITIES =================

function showToast(message, type = 'info') {
  const container = $('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  toast.innerHTML = `<i class="fa-solid ${type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation'}"></i><span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, 5000);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
