/* ==================================================
   APICE GROUP LTD — Client-Side Application JavaScript
   ================================================== */

'use strict';

/*==================================================
  STICKY NAVBAR
==================================================*/

const header = document.querySelector('header');

window.addEventListener('scroll', () => {
  if (header) {
    header.classList.toggle('scrolled', window.scrollY > 40);
  }
}, { passive: true });

/*==================================================
  MOBILE MENU & BACKDROP
==================================================*/

const menuBtn     = document.getElementById('menuBtn') || document.querySelector('.menu-btn');
const navLinks    = document.querySelector('.nav-links');
const navBackdrop = document.getElementById('navBackdrop');

function toggleMobileNav(forceState) {
  if (!menuBtn || !navLinks) return;
  const isOpening = typeof forceState === 'boolean' ? forceState : !navLinks.classList.contains('active');
  
  navLinks.classList.toggle('active', isOpening);
  if (navBackdrop) navBackdrop.classList.toggle('active', isOpening);
  
  menuBtn.setAttribute('aria-expanded', isOpening ? 'true' : 'false');
  menuBtn.innerHTML = isOpening
    ? '<i class="fa-solid fa-xmark"></i>'
    : '<i class="fa-solid fa-bars"></i>';
    
  document.body.style.overflow = isOpening ? 'hidden' : '';
}

if (menuBtn) {
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMobileNav();
  });
}

if (navBackdrop) {
  navBackdrop.addEventListener('click', () => toggleMobileNav(false));
}

document.querySelectorAll('.nav-links a').forEach(link => {
  link.addEventListener('click', () => {
    toggleMobileNav(false);
  });
});

// Close mobile drawer on Escape key
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && navLinks && navLinks.classList.contains('active')) {
    toggleMobileNav(false);
  }
});

/*==================================================
  ACTIVE NAVIGATION ON SCROLL
==================================================*/

const sections = document.querySelectorAll('section[id]');
const navItems = document.querySelectorAll('.nav-links a');

window.addEventListener('scroll', () => {
  let current = '';
  const scrollPos = window.scrollY + 140;
  
  sections.forEach(section => {
    const top = section.offsetTop;
    const height = section.offsetHeight;
    if (scrollPos >= top && scrollPos < top + height) {
      current = section.id;
    }
  });

  navItems.forEach(link => {
    link.classList.toggle('active', link.getAttribute('href') === '#' + current);
  });
}, { passive: true });

/*==================================================
  SCROLL REVEAL OBSERVER
==================================================*/

const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('active');
      revealObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.1 });

document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));

/*==================================================
  COUNTER ANIMATION
==================================================*/

const counterObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    const el     = entry.target;
    const target = Number(el.dataset.target);
    if (!target) return;
    
    let current  = 0;
    const step   = target / 60;
    const timer  = setInterval(() => {
      current += step;
      if (current >= target) {
        el.textContent = target + '+';
        clearInterval(timer);
      } else {
        el.textContent = Math.ceil(current);
      }
    }, 24);
    counterObserver.unobserve(el);
  });
}, { threshold: 0.4 });

document.querySelectorAll('.counter').forEach(el => counterObserver.observe(el));

/*==================================================
  BACK TO TOP BUTTON
==================================================*/

const topBtn = document.getElementById('topBtn');

if (topBtn) {
  window.addEventListener('scroll', () => {
    topBtn.classList.toggle('show', window.scrollY > 450);
  }, { passive: true });

  topBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

/*==================================================
  SMOOTH SCROLL FOR IN-PAGE ANCHORS
==================================================*/

document.querySelectorAll('a[href^="#"]').forEach(anchor => {
  anchor.addEventListener('click', function(e) {
    const targetId = this.getAttribute('href');
    if (targetId === '#') return;
    const targetEl = document.querySelector(targetId);
    if (targetEl) {
      e.preventDefault();
      targetEl.scrollIntoView({ behavior: 'smooth' });
    }
  });
});

/*==================================================
  CURRENT YEAR COPYRIGHT
==================================================*/

const yearEl = document.getElementById('year');
if (yearEl) yearEl.textContent = new Date().getFullYear();

/*==================================================
  API ACCESS (the backend runs on a separate server)
==================================================*/

const API_URL = ((window.APICE_CONFIG && window.APICE_CONFIG.API_URL) || '').replace(/\/+$/, '');

// Files uploaded to the server's own disk (development) live on the API origin.
function assetUrl(u) {
  if (!u) return '';
  if (/^(https?:|data:|blob:)/.test(u)) return u;
  return u.startsWith('/uploads/') ? API_URL + u : u;
}

async function apiGet(path, timeoutMs = 15000) {
  const ctrl  = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(API_URL + path, { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// A sleeping free-tier server can take ~30s to wake: keep trying quietly in the background.
function retryInBackground(task, tries = 12, delayMs = 10000) {
  const attempt = async (left) => {
    if (left <= 0) return;
    try { await task(); } catch (e) { setTimeout(() => attempt(left - 1), delayMs); }
  };
  setTimeout(() => attempt(tries), delayMs);
}

/*==================================================
  PROJECTS — loaded from the admin-managed database
==================================================*/

async function loadProjects() {
  const container = document.getElementById('projectContainer');
  if (!container) return;

  try {
    const data = await apiGet('/api/projects');
    renderProjects(container, data.projects || []);
  } catch (err) {
    // Server unreachable or still waking up: show the original projects now, swap in live data when it answers.
    renderStaticProjects(container);
    retryInBackground(async () => {
      const data = await apiGet('/api/projects');
      renderProjects(container, data.projects || []);
    });
  }
}

function coverMarkup(cover, name) {
  if (!cover) {
    return '<div class="project-cover-empty" aria-hidden="true"><i class="fa-solid fa-building"></i></div>';
  }
  if (cover.type === 'video' && !cover.poster) {
    return `<video class="project-cover" src="${escHtml(assetUrl(cover.url))}#t=0.5" muted playsinline preload="metadata" aria-hidden="true"></video>`;
  }
  return `<img src="${escHtml(assetUrl(cover.thumb || cover.url))}" alt="${escHtml(name)}" loading="lazy">`;
}

function renderProjects(container, projects) {
  container.innerHTML = '';

  if (projects.length === 0) {
    container.innerHTML = '<div class="projects-empty"><i class="fa-solid fa-folder-open"></i><p>Projects coming soon.</p></div>';
    setupProjectFilter();
    return;
  }

  projects.forEach(project => {
    const category = (project.category || 'general').toLowerCase();
    const media    = project.media || [];
    const hasVideo = media.some(m => m.type === 'video');
    const card     = document.createElement('div');
    card.className = 'project-card ' + category;
    card.dataset.id = project.id;

    card.innerHTML = `
      ${coverMarkup(project.cover, project.name)}
      ${hasVideo ? '<span class="video-badge" title="Includes video"><i class="fa-solid fa-circle-play"></i></span>' : ''}
      <div class="project-overlay">
        <span class="category-badge">${escHtml(capitalize(category))}</span>
        <h3>${escHtml(project.name)}</h3>
        <p>${escHtml(project.description || '')}</p>
        <span class="project-view-btn">
          <i class="fa-solid fa-images"></i> View Album (${media.length})
        </span>
      </div>`;

    if (media.length) {
      const startAt = Math.max(0, media.findIndex(m => project.cover && m.id === project.cover.id));
      const open = () => openViewer({ name: project.name, description: project.description, category, media }, startAt, card);
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', 'View album for ' + project.name);
      card.addEventListener('click', open);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
    }
    container.appendChild(card);
  });

  setupProjectFilter();
}

// Shown only if the server cannot be reached.
function renderStaticProjects(container) {
  const staticProjects = [
    { category:'residential',   img:'image/les1.jpg', title:'Modern Apartment Complex',   location:'Kigali City - Kanombe' },
    { category:'residential',   img:'image/les.jpg',  title:'Luxury Residential Villa',   location:'Kigali City - Rebero' },
    { category:'commercial',    img:'image/les.jpg',  title:'La Plima Coffee Shop',       location:'Muhanga District' },
    { category:'commercial',    img:'image/les.jpg',  title:'Commercial Office Building', location:'Muhanga District' },
    { category:'institutional', img:'image/les1.jpg', title:'Impore Medical Clinic',      location:'Muhanga District' },
    { category:'institutional', img:'image/les1.jpg', title:'Imena Medical Clinic',       location:'Bugesera District' },
  ];

  container.innerHTML = '';
  staticProjects.forEach(p => {
    const card = document.createElement('div');
    card.className = 'project-card ' + p.category;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', 'View image of ' + p.title);
    card.innerHTML = `
      <img src="${p.img}" alt="${escHtml(p.title)}" loading="lazy">
      <div class="project-overlay">
        <span class="category-badge">${capitalize(p.category)}</span>
        <h3>${escHtml(p.title)}</h3>
        <p>${escHtml(p.location)}</p>
        <span class="project-view-btn"><i class="fa-solid fa-images"></i> View Photo</span>
      </div>`;

    const open = () => openViewer({ name: p.title, description: p.location, category: p.category,
      media: [{ type: 'image', url: p.img, thumb: p.img }] }, 0, card);
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
    container.appendChild(card);
  });

  setupProjectFilter();
}

/*==================================================
  ADMIN-MANAGED IMAGES — hero slider, About image, team photos
==================================================*/

const HERO_INTERVAL_MS = 10000;
let heroTimer = null;

function buildHeroSlider(slides) {
  const hero = document.getElementById('home');
  if (!hero) return;

  clearInterval(heroTimer);
  hero.querySelector('.hero-slides')?.remove();
  hero.querySelector('.hero-dots')?.remove();
  if (!slides.length) return;               // nothing uploaded: keep the original background

  const wrap = document.createElement('div');
  wrap.className = 'hero-slides';
  wrap.setAttribute('aria-hidden', 'true');

  slides.forEach((s, i) => {
    const slide = document.createElement('div');
    slide.className = 'hero-slide';
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    if (i === 0) img.fetchPriority = 'high'; else img.loading = 'lazy';
    if (s.srcset) { img.srcset = s.srcset; img.sizes = '100vw'; }
    img.src = assetUrl(s.url);
    slide.appendChild(img);
    wrap.appendChild(slide);
  });
  hero.prepend(wrap);

  const els = Array.from(wrap.children);
  let current = 0;
  const show = (n) => {
    els[current].classList.remove('active');
    current = (n + els.length) % els.length;
    els[current].classList.add('active');
    dots.forEach((d, i) => d.classList.toggle('active', i === current));
  };

  let dots = [];
  if (els.length > 1) {
    const nav = document.createElement('div');
    nav.className = 'hero-dots';
    dots = els.map((_, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hero-dot';
      b.setAttribute('aria-label', 'Show slide ' + (i + 1));
      b.addEventListener('click', () => { show(i); restart(); });
      nav.appendChild(b);
      return b;
    });
    hero.appendChild(nav);
  }

  const restart = () => {
    clearInterval(heroTimer);
    if (els.length > 1) heroTimer = setInterval(() => { if (!document.hidden) show(current + 1); }, HERO_INTERVAL_MS);
  };

  // The first image fades in once it is ready
  const first = els[0].querySelector('img');
  const start = () => { els[0].classList.add('active'); if (dots[0]) dots[0].classList.add('active'); restart(); };
  if (first.complete) start(); else { first.addEventListener('load', start, { once: true }); first.addEventListener('error', start, { once: true }); }
}

// Swap a photo that is already on the page (About / team) once the new one has loaded.
function swapImage(img, photo, sizes) {
  if (!img) return;
  if (!photo) return;
  const probe = new Image();
  probe.onload = () => {
    img.classList.add('fade-swap', 'swapping');
    setTimeout(() => {
      if (photo.srcset) { img.srcset = photo.srcset; img.sizes = sizes; } else { img.removeAttribute('srcset'); }
      img.src = assetUrl(photo.url);
      img.classList.remove('swapping');
    }, 300);
  };
  probe.src = assetUrl(photo.url);
}

function applySiteImages(data) {
  buildHeroSlider(data.hero || []);
  swapImage(document.getElementById('aboutImage'), data.about, '(max-width: 900px) 100vw, 560px');
  document.querySelectorAll('img[data-team]').forEach(img => {
    swapImage(img, (data.team || {})[img.dataset.team], '(max-width: 600px) 100vw, 400px');
  });
}

async function loadSiteImages() {
  const task = async () => applySiteImages(await apiGet('/api/site-images'));
  try { await task(); } catch (e) { retryInBackground(task); }
}

/*==================================================
  PROJECT FILTER LOGIC & RESPONSIVE BEHAVIOR
==================================================*/

function setupProjectFilter() {
  const filterBtns   = document.querySelectorAll('.filter-btn');
  const projectCards = document.querySelectorAll('.project-card');
  const container    = document.getElementById('projectContainer');

  // Clone buttons to strip old duplicate listeners cleanly
  filterBtns.forEach(btn => {
    const freshBtn = btn.cloneNode(true);
    btn.parentNode.replaceChild(freshBtn, btn);
  });

  const activeBtns = document.querySelectorAll('.filter-btn');
  activeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      activeBtns.forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      
      const filter = btn.dataset.filter;

      // Smooth horizontal scroll into view on mobile
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });

      let visibleCount = 0;
      projectCards.forEach(card => {
        const show = filter === 'all' || card.classList.contains(filter);
        card.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
        
        if (show) {
          visibleCount++;
          card.style.display = '';
          requestAnimationFrame(() => {
            card.style.opacity = '1';
            card.style.transform = 'scale(1)';
          });
        } else {
          card.style.opacity = '0';
          card.style.transform = 'scale(0.94)';
          setTimeout(() => {
            if (card.style.opacity === '0') card.style.display = 'none';
          }, 240);
        }
      });

      // Show friendly message if no project matches selected filter
      let emptyMsg = container ? container.querySelector('.projects-empty-category') : null;
      if (visibleCount === 0 && container) {
        if (!emptyMsg) {
          emptyMsg = document.createElement('div');
          emptyMsg.className = 'projects-empty-category';
          emptyMsg.style.cssText = 'grid-column: 1/-1; text-align: center; padding: 50px 20px; color: var(--gray);';
          emptyMsg.innerHTML = '<i class="fa-solid fa-folder-open" style="font-size: 2.4rem; color: var(--border); margin-bottom: 12px; display:block;"></i><h3 style="color:var(--primary);margin-bottom:6px;">No projects in this category</h3><p style="font-size:0.9rem;">Select "All" to view all completed works across Rwanda.</p>';
          container.appendChild(emptyMsg);
        }
        emptyMsg.style.display = 'block';
      } else if (emptyMsg) {
        emptyMsg.style.display = 'none';
      }
    });
  });
}

/*==================================================
  MEDIA VIEWER — photos & videos with description
==================================================*/

const viewerEl     = document.getElementById('lightbox');
const viewerImg    = document.getElementById('lightboxImage');
const viewerVideo  = document.getElementById('lightboxVideo');
const viewerInfo   = document.getElementById('viewerInfo');
const viewerThumbs = document.getElementById('viewerThumbs');
const viewerCount  = document.getElementById('lightboxCounter');
const viewerClose  = document.querySelector('.lightbox-close');
const viewerPrev   = document.querySelector('.lightbox-prev');
const viewerNext   = document.querySelector('.lightbox-next');

let viewerItems  = [];
let viewerIndex  = 0;
let viewerOpener = null;

function openViewer(project, startIndex = 0, opener = null) {
  const media = (project.media || []).filter(m => m && m.url);
  if (!viewerEl || media.length === 0) return;

  viewerItems  = media;
  viewerIndex  = Math.min(Math.max(startIndex, 0), media.length - 1);
  viewerOpener = opener || document.activeElement;

  viewerInfo.innerHTML = `
    ${project.category ? `<span class="category-badge">${escHtml(capitalize(project.category))}</span>` : ''}
    <h3>${escHtml(project.name || '')}</h3>
    ${project.description ? `<p>${escHtml(project.description)}</p>` : ''}`;

  viewerThumbs.innerHTML = '';
  if (media.length > 1) {
    media.forEach((m, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'viewer-thumb';
      b.setAttribute('aria-label', (m.type === 'video' ? 'Play video ' : 'Show photo ') + (i + 1));
      b.innerHTML = (m.type === 'video' && !m.poster
          ? '<span class="viewer-thumb-video"><i class="fa-solid fa-video"></i></span>'
          : `<img src="${escHtml(assetUrl(m.type === 'video' ? m.poster : (m.thumb || m.url)))}" alt="" loading="lazy">`)
        + (m.type === 'video' ? '<i class="fa-solid fa-circle-play viewer-thumb-play"></i>' : '');
      b.addEventListener('click', () => { viewerIndex = i; showViewerItem(); });
      viewerThumbs.appendChild(b);
    });
  }

  showViewerItem();
  viewerEl.classList.add('show');
  document.body.style.overflow = 'hidden';
  if (viewerClose) viewerClose.focus();
}

function stopViewerVideo() {
  viewerVideo.pause();
  viewerVideo.removeAttribute('src');
  viewerVideo.removeAttribute('poster');
  viewerVideo.load();
}

function showViewerItem() {
  const item  = viewerItems[viewerIndex];
  const multi = viewerItems.length > 1;

  if (item.type === 'video') {
    viewerImg.hidden = true;
    viewerVideo.hidden = false;
    viewerVideo.poster = assetUrl(item.poster || '');
    viewerVideo.src = assetUrl(item.url);
  } else {
    stopViewerVideo();
    viewerVideo.hidden = true;
    viewerImg.hidden = false;
    viewerImg.src = assetUrl(item.url);
    viewerImg.alt = 'Project photo ' + (viewerIndex + 1);
  }

  if (viewerCount) viewerCount.textContent = multi ? (viewerIndex + 1) + ' / ' + viewerItems.length : '';
  viewerPrev.hidden = !multi;
  viewerNext.hidden = !multi;
  viewerThumbs.querySelectorAll('.viewer-thumb').forEach((t, i) => {
    t.classList.toggle('active', i === viewerIndex);
    if (i === viewerIndex) t.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
}

function stepViewer(delta) {
  if (viewerItems.length < 2) return;
  viewerIndex = (viewerIndex + delta + viewerItems.length) % viewerItems.length;
  showViewerItem();
}

function closeViewer() {
  if (!viewerEl || !viewerEl.classList.contains('show')) return;
  viewerEl.classList.remove('show');
  stopViewerVideo();
  viewerItems = [];
  // Keep the page locked if the service window is still open underneath.
  document.body.style.overflow = (typeof modal !== 'undefined' && modal && modal.classList.contains('show')) ? 'hidden' : '';
  if (viewerOpener && viewerOpener.focus) viewerOpener.focus();
}

if (viewerEl) {
  viewerClose.addEventListener('click', closeViewer);
  viewerEl.addEventListener('click', e => { if (e.target === viewerEl || e.target.classList.contains('viewer')) closeViewer(); });
  viewerPrev.addEventListener('click', e => { e.stopPropagation(); stepViewer(-1); });
  viewerNext.addEventListener('click', e => { e.stopPropagation(); stepViewer(1); });

  document.addEventListener('keydown', e => {
    if (!viewerEl.classList.contains('show')) return;
    if (e.key === 'Escape')     closeViewer();
    if (e.key === 'ArrowLeft')  stepViewer(-1);
    if (e.key === 'ArrowRight') stepViewer(1);
  });

  // Swipe left/right on touch screens
  let touchX = null;
  viewerEl.addEventListener('touchstart', e => { touchX = e.changedTouches[0].clientX; }, { passive: true });
  viewerEl.addEventListener('touchend', e => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 60) stepViewer(dx < 0 ? 1 : -1);
  }, { passive: true });
}

/*==================================================
  CONTACT FORM SUBMISSION
==================================================*/

const contactForm = document.getElementById('contactForm');
const submitBtn   = document.getElementById('submitBtn');
const feedback    = document.getElementById('formFeedback');

if (contactForm) {
  contactForm.addEventListener('submit', async function(e) {
    e.preventDefault();

    const name    = document.getElementById('name').value.trim();
    const email   = document.getElementById('email').value.trim();
    const phone   = document.getElementById('phone').value.trim();
    const service = document.getElementById('service').value;
    const message = document.getElementById('message').value.trim();

    if (!name || !email || !message) {
      showFeedback('Please fill in all required fields.', 'error');
      return;
    }
    if (message.length < 10) {
      showFeedback('Please write a message with at least 10 characters.', 'error');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.querySelector('.btn-text').style.display   = 'none';
    submitBtn.querySelector('.btn-spinner').style.display = 'inline-block';
    feedback.className = 'form-feedback';
    feedback.style.display = 'none';

    try {
      const res = await fetch(API_URL + '/api/contact', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ name, email, phone, subject: service, message }),
      });

      const data = await res.json();

      if (res.ok) {
        showFeedback('Thank you! Your message has been received. Our team will contact you shortly.', 'success');
        contactForm.reset();
      } else {
        showFeedback(data.error || 'Unable to submit your message. Please try again.', 'error');
      }
    } catch (err) {
      showFeedback('Server connection error. Redirecting to email client...', 'error');
      setTimeout(() => {
        const recipient = 'dusavital@gmail.com';
        const subject   = encodeURIComponent('Website Inquiry - ' + service);
        const body      = encodeURIComponent(
          `Hello APICE GROUP LTD,\n\nName: ${name}\nEmail: ${email}\nPhone: ${phone}\nService: ${service}\n\nMessage:\n${message}\n\n---\nSent from APICE GROUP LTD Website`
        );
        window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${recipient}&su=${subject}&body=${body}`, '_blank');
      }, 1200);
    } finally {
      submitBtn.disabled = false;
      submitBtn.querySelector('.btn-text').style.display   = 'inline-block';
      submitBtn.querySelector('.btn-spinner').style.display = 'none';
    }
  });
}

function showFeedback(msg, type) {
  if (!feedback) return;
  feedback.textContent   = msg;
  feedback.className     = 'form-feedback ' + type;
  feedback.style.display = 'block';
}

/*==================================================
  SERVICE DETAILS MODAL
==================================================*/

const modal         = document.getElementById('serviceModal');
const modalContent  = document.getElementById('modalContent');
const closeModalBtn = document.querySelector('.close-modal');

const services = {
  construction: {
    title: 'Construction Services',
    icon: 'fa-building',
    image: 'image/les.jpg',
    description: 'APICE GROUP LTD delivers high-quality construction services for residential, commercial and public infrastructure projects across Rwanda. We focus on structural integrity, quality workmanship, safety, sustainability and timely delivery.',
    gallery: ['image/les.jpg', 'image/les1.jpg', 'image/les.jpg'],
    list: ['Residential Complex Development', 'Commercial Buildings & Retail Spaces', 'Industrial Warehouses & Steel Structures', 'Roads & Drainage Construction', 'Modern Renovation & Finishing', 'Turnkey Construction Projects'],
    benefits: ['Certified Professional Engineers (RDB / IER)', 'Modern Construction Equipment', 'Strict Compliance with Building Codes', 'On-Time Project Delivery', 'Comprehensive Safety & Quality Standards'],
    process: ['Initial Consultation', 'Site Survey & Assessment', 'Engineering Design & BOQ', 'Construction Execution', 'Quality Assurance Inspection', 'Project Handover'],
  },
  design: {
    title: 'Engineering Design',
    icon: 'fa-compass-drafting',
    image: 'image/les.jpg',
    description: 'Our engineering design division produces innovative, code-compliant, and cost-effective designs for residential, commercial, and public infrastructure using modern CAD and BIM workflows.',
    gallery: ['image/les.jpg', 'image/les1.jpg', 'image/les.jpg'],
    list: ['Architectural Design Coordination', 'Structural Engineering & Analysis', 'Electrical & Mechanical (MEP) Design', 'Plumbing & Drainage Engineering', 'Bill of Quantities (BOQ) & Cost Estimation', '3D Modeling & Visualization'],
    benefits: ['Experienced Structural & Civil Engineers', 'Advanced CAD & BIM Modeling Software', 'Precise Technical Drawings & Calculations', 'Resource & Cost Optimization', 'Smooth Permitting & Regulatory Approvals'],
    process: ['Client Requirements Brief', 'Site & Topographical Survey', 'Conceptual Design Presentation', 'Detailed Engineering Calculation', 'Regulatory Permitting Documentation', 'Final Construction Drawings'],
  },
  supervision: {
    title: 'Project Supervision',
    icon: 'fa-helmet-safety',
    image: 'image/les.jpg',
    description: 'We provide rigorous site supervision services ensuring that all construction works are executed in strict accordance with approved engineering drawings, specifications, and contractual standards.',
    gallery: ['image/les.jpg', 'image/les1.jpg', 'image/les.jpg'],
    list: ['Daily On-Site Construction Supervision', 'Materials Testing & Quality Assurance', 'Site Safety & Environmental Compliance', 'Progress Monitoring & Verification', 'Contractor Coordination & Milestone Checks', 'Detailed Technical Inspection Reporting'],
    benefits: ['Resident Qualified Engineers On-Site', 'Minimized Construction Defects & Risks', 'Strict Material Quality Compliance', 'Cost Overrun Prevention', 'Accurate Progress Milestones'],
    process: ['Supervision Plan Setup', 'Material Sampling & Lab Tests', 'Continuous Construction Monitoring', 'Stage-Gate Quality Signoffs', 'Regular Progress Reports', 'Final Completion Verification'],
  },
  management: {
    title: 'Project Management',
    icon: 'fa-chart-line',
    image: 'image/les1.jpg',
    description: 'APICE GROUP LTD provides end-to-end project management services, coordinating budgets, schedules, contractors, and procurement from inception to final client handover.',
    gallery: ['image/les.jpg', 'image/les1.jpg', 'image/les.jpg'],
    list: ['Project Master Scheduling & Tracking', 'Budget Management & Cost Control', 'Contract Administration & Dispute Avoidance', 'Procurement Strategy & Logistics', 'Comprehensive Risk Assessment & Mitigation', 'Stakeholder Communication & Reporting'],
    benefits: ['On-Time & On-Budget Project Delivery', 'Transparent Financial Tracking', 'Streamlined Contractor Communication', 'Minimized Construction Delays', 'Predictable Project Outcomes'],
    process: ['Project Initiation & Scoping', 'Integrated Project Planning', 'Execution & Procurement Oversight', 'Performance Monitoring & Control', 'Risk & Change Management', 'Project Closeout & Handover'],
  },
  consultancy: {
    title: 'Engineering Consultancy',
    icon: 'fa-lightbulb',
    image: 'image/les1.jpg',
    description: 'Our consultancy practice offers strategic engineering advice, feasibility studies, technical due diligence, and regulatory compliance assistance to institutional, corporate, and private clients.',
    gallery: ['image/les.jpg', 'image/les1.jpg', 'image/les.jpg'],
    list: ['Technical & Financial Feasibility Studies', 'Structural Health Audits & Inspections', 'Environmental Impact Assessments', 'Construction Permit Processing Advisory', 'Value Engineering & Optimization', 'Expert Engineering Witness & Advisory'],
    benefits: ['Senior Licensed Engineering Consultants', 'Objective, Data-Driven Assessments', 'Regulatory Compliance with Rwandan Authorities', 'Informed Investment Decisions', 'Risk Mitigation in Real Estate Investments'],
    process: ['Client Terms of Reference', 'Field Investigation & Data Collection', 'Engineering Analysis & Modeling', 'Draft Report Consultation', 'Strategic Recommendations', 'Final Technical Advisory Dossier'],
  },
  infrastructure: {
    title: 'Infrastructure Development',
    icon: 'fa-city',
    image: 'image/les1.jpg',
    description: 'We plan, design, and construct sustainable civil infrastructure that enhances community resilience, improves transportation networks, and supports Rwanda’s economic growth.',
    gallery: ['image/les.jpg', 'image/les1.jpg', 'image/les.jpg'],
    list: ['Urban & Rural Road Construction', 'Stormwater Drainage & Flood Mitigation', 'Water Supply & Reticulation Networks', 'Bridges & Culvert Structures', 'Public Institutional Facilities', 'Community Land Servicing & Earthworks'],
    benefits: ['Specialized Civil & Hydraulic Engineers', 'Durable, Long-Life Infrastructure', 'Sustainable Drainage & Erosion Control', 'Community-Centric Construction', 'Compliance with National Infrastructure Guidelines'],
    process: ['Topographic & Hydrological Assessment', 'Infrastructure Design & Hydraulic Modeling', 'Environmental & Social Safeguards', 'Civil Construction Execution', 'Rigorous Testing & Commissioning', 'Facility Handover & Maintenance Guide'],
  },
};

// Photos uploaded by the admin for each service (falls back to the built-in pictures below).
let servicePhotos = {};

function serviceGallery(key, data) {
  const photos = servicePhotos[key] || [];
  const list = photos.length ? photos : data.gallery.map(src => ({ type: 'image', url: src, thumb: src }));
  return list.slice(0, 4);   // the window has room for one large image and up to three supporting ones
}

document.querySelectorAll('.learn-more').forEach(btn => {
  btn.addEventListener('click', e => {
    e.preventDefault();
    const key  = btn.dataset.service;
    const data = services[key];
    if (!data || !modalContent || !modal) return;

    const steps = data.process.map((s, i) => `
      <div class="proc-step">
        <span>${i + 1}</span>
        ${escHtml(s)}
      </div>
    `).join('');

    const listItems = data.list.map(l => `
      <li style="display:flex;align-items:center;gap:10px;">
        <i class="fa-solid fa-check" style="color:var(--secondary);font-size:14px;flex-shrink:0;"></i>
        <span>${escHtml(l)}</span>
      </li>
    `).join('');

    const gallery = serviceGallery(key, data);
    const photos  = gallery.map((g, i) => `
      <button type="button" class="gimage-item" data-index="${i}" aria-label="View photo ${i + 1} of ${escHtml(data.title)}">
        <img src="${escHtml(assetUrl(g.thumb || g.url))}" alt="${escHtml(data.title)}" loading="lazy">
      </button>`).join('');

    modalContent.innerHTML = `
      <div class="modal-header">
        <i class="fa-solid ${data.icon}"></i>
        <h2 id="modalTitle">${escHtml(data.title)}</h2>
      </div>
      <div class="modal-body">
        <div class="gimage count-${Math.min(gallery.length, 4)}">${photos}</div>
        <h3>Overview</h3>
        <p>${escHtml(data.description)}</p>
        <h3>What We Offer</h3>
        <ul style="display:flex;flex-direction:column;gap:10px;margin:16px 0;">${listItems}</ul>
        <h3>Our Process</h3>
        <div style="display:flex;flex-wrap:wrap;gap:10px;margin:16px 0;">${steps}</div>
        <a href="#contact" class="modal-btn" id="modalRequestBtn">Request This Service</a>
      </div>`;

    modalContent.querySelectorAll('.gimage-item').forEach(b => {
      b.addEventListener('click', () => openViewer({ name: data.title, media: gallery }, Number(b.dataset.index), b));
    });
    modalContent.querySelector('#modalRequestBtn').addEventListener('click', closeModal);

    modal.classList.add('show');
    document.body.style.overflow = 'hidden';
  });
});

// Put the admin's photo on top of each service card.
function applyServicePhotos() {
  document.querySelectorAll('.service-card').forEach(card => {
    const key    = card.querySelector('.learn-more')?.dataset.service;
    const photos = servicePhotos[key] || [];
    card.querySelector('.service-photo')?.remove();
    card.classList.toggle('has-photo', photos.length > 0);
    if (!photos.length) return;

    const wrap = document.createElement('div');
    wrap.className = 'service-photo';
    wrap.innerHTML = `<img src="${escHtml(assetUrl(photos[0].thumb || photos[0].url))}" alt="${escHtml(card.querySelector('h3')?.textContent || '')}" loading="lazy">`;
    card.prepend(wrap);
  });
}

async function loadServicePhotos() {
  const task = async () => {
    const data = await apiGet('/api/services');
    servicePhotos = data.services || {};
    applyServicePhotos();
  };
  try { await task(); } catch (e) { retryInBackground(task); }
}

function closeModal() {
  if (!modal) return;
  modal.classList.remove('show');
  document.body.style.overflow = '';
}

if (closeModalBtn) closeModalBtn.addEventListener('click', closeModal);
if (modal) {
  modal.addEventListener('click', e => {
    if (e.target === modal) closeModal();
  });
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && modal && modal.classList.contains('show') && !(viewerEl && viewerEl.classList.contains('show'))) {
    closeModal();
  }
});

// Process steps styling
const procStyle = document.createElement('style');
procStyle.textContent = `
  .proc-step {
    display: flex;
    align-items: center;
    gap: 10px;
    background: #f1f5f9;
    border-radius: 8px;
    padding: 8px 14px;
    font-size: 0.86rem;
    font-weight: 600;
    color: var(--primary);
  }
  .proc-step span {
    background: var(--secondary);
    color: #000;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.75rem;
    font-weight: 800;
    flex-shrink: 0;
  }
`;
document.head.appendChild(procStyle);

/*==================================================
  UTILITY HELPERS
==================================================*/

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/*==================================================
  INITIALIZE
==================================================*/

loadProjects();
loadServicePhotos();
loadSiteImages();
