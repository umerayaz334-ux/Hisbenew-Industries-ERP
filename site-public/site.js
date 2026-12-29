(() => {
  const app = document.querySelector('#app');
  const path = decodeURI(location.pathname).replace(/\/$/, '') || '/';
  const API = 'https://api.hisbenew.com';
  let productCatalogPromise;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const header = `<div class="works-bar"><span><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21V3h4l1 9 6-4v4l7-4v13H3ZM7 17h1m4 0h1m4 0h1"/></svg> FACTORY DIRECT</span><div class="works-news"><div><a href="/collections">Browse wholesale knives</a><a href="/request-quote" hidden>Get pricing for your design</a><a href="/process" hidden>How to place a bulk order</a></div><button type="button" aria-label="Pause announcements">Ⅱ</button></div><a href="/contact">Talk to our team <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></a></div><header class="site-header works-head"><a class="wordmark" href="/" aria-label="Hisbenew Industries home"><svg class="factory-logo" viewBox="12 28 396 110" overflow="hidden" role="img" aria-label="HISBENEW INDUSTRIES"><image href="/hisbenew.png" width="422" height="155"/></svg></a><a class="works-mobile" href="/request-quote">Get a quote <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></a><button class="nav-toggle" aria-expanded="false" aria-label="Open navigation"><span></span><span></span></button><nav class="main-nav" aria-label="Main navigation"><a href="/collections">Products</a><a href="/manufacturing">OEM & wholesale</a><a href="/about">Our workshop</a><a href="/contact">Contact</a><a class="nav-login" href="https://app.hisbenew.com/login"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/></svg>Buyer sign in</a><a class="nav-quote" href="/request-quote">Request a quote <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></a></nav></header>`;
  const footer = `<footer class="works-footer">
        <div class="works-directory">
          <div><a class="works-mark" href="/" aria-label="Hisbenew Industries home"><svg class="factory-logo" viewBox="12 28 396 110" overflow="hidden" role="img" aria-label="HISBENEW INDUSTRIES"><image href="/hisbenew.png" width="422" height="155"/></svg></a><p>Wholesale knives and private label manufacturing</p></div>
          <div><strong>Products</strong><a href="/collections">All collections</a><a href="/manufacturing">OEM &amp; private label</a><a href="/request-quote">Request a quote</a></div>
          <div><strong>Workshop</strong><a href="/about">About Hisbenew</a><a href="/process">Our process</a><a href="/contact">Contact the team</a></div>
          <div><strong>Buyers</strong><a href="https://app.hisbenew.com/login">Buyer sign in ↗</a><a href="/create-account">Request buyer access</a></div>
        </div>
        <div class="works-legal"><span>© ${new Date().getFullYear()} Hisbenew Industries</span><a href="/privacy">Privacy</a></div>
      </footer>`;
  const shell = (body, title, description) => { document.title = `${title} | Hisbenew Industries`; const meta = document.querySelector('meta[name="description"]'); if (meta) meta.content = description; app.innerHTML = header + body + footer; bind(); };
  const pageHero = (eyebrow, title, copy) => `<section class="page-hero"><p class="kicker"><span class="signal"></span> ${eyebrow}</p><h1>${title}</h1><p>${copy}</p></section>`;
  const section = (eyebrow, title, copy, extra = '') => `<section class="page-section"><p class="kicker kicker-dark">${eyebrow}</p><h2>${title}</h2><p>${copy}</p>${extra}</section>`;
  const card = (n, title, copy) => `<article class="service-card"><span>${n}</span><h3>${title}</h3><p>${copy}</p></article>`;
  const form = (kind) => {
    const signup = kind === 'signup';
    const heading = signup ? 'Request buyer access' : kind === 'quote' ? 'Tell us about your project' : 'Send our team a message';
    const intro = signup ? 'Share your business details. We’ll send a verification link to your work email. After you verify it, our team will review the buyer access request.' : 'A few useful details help us route your inquiry to the right person.';
    return `<section class="page-main content-width"><div class="form-card"><p class="kicker kicker-dark">${signup ? 'BUYER PORTAL' : 'START A CONVERSATION'}</p><h2>${heading}</h2><p class="form-note">${intro}</p><form class="public-form" data-kind="${kind}"><div class="form-grid"><label>Full name<input name="full_name" autocomplete="name" required maxlength="120"></label><label>Business name<input name="business_name" autocomplete="organization" maxlength="160"></label><label>Work email<input type="email" name="work_email" autocomplete="email" required maxlength="160"></label><label>Phone / WhatsApp<input name="phone" autocomplete="tel" maxlength="40"></label>${signup ? '<label>Preferred username<input name="preferred_username" maxlength="80"></label><label>What do you buy?<select name="requested_workspace"><option value="buyer">Wholesale buyer</option><option value="retailer">Retailer / distributor</option><option value="brand">Brand / OEM partner</option></select></label>' : '<label>Inquiry type<select name="requested_workspace"><option>Wholesale products</option><option>OEM / private label</option><option>Product development</option><option>Other</option></select></label><label>Estimated quantity<input name="quantity" placeholder="Optional"></label>'}<label class="wide">${signup ? 'Tell us about your business' : 'Project details'}<textarea name="message" required maxlength="800" placeholder="Products, market, quantity, timing, or questions"></textarea></label><label class="wide consent"><input type="checkbox" name="consent" required><span>I agree that Hisbenew Industries may use these details to respond to my inquiry. See the <a href="/privacy">privacy notice</a>.</span></label></div><p class="form-status" hidden aria-live="polite"></p><button class="button button-dark" type="submit">${signup ? 'Send access request' : 'Send inquiry'} <b>↗</b></button><p class="form-note">${signup ? 'A team member reviews buyer requests. Portal sign-in is available after account setup.' : 'No payment is taken through this form. Prices and timing are confirmed for each inquiry.'}</p></form></div></section>`;
  };
  const productGrid = (items, label) => `<div class="product-grid">${items.map((p) => `<a class="product-tile" href="/product/${encodeURIComponent(p.id)}"><div class="product-tile-image"><img loading="lazy" decoding="async" ${cardPhoto(p.image_url)} alt="${esc(p.name || 'Hisbenew product')}" width="520" height="520"><span>VIEW DETAILS ↗</span></div><small>${esc(String(p.category || label).toUpperCase())} · HISBENEW INDUSTRIES</small><strong>${esc(p.name || 'Wholesale product')}</strong><span class="indicative">Indicative wholesale from ${price(p.selling_price)} <em>· final quote varies</em></span></a>`).join('')}</div>`;
  function cardPhoto(path) {
    const url = imageUrl(path);
    if (!url.startsWith(API + '/static/uploads/')) return 'src="' + esc(url) + '"';
    const sized = width => {
      const photo = new URL(url);
      photo.searchParams.set('w', width);
      return esc(photo.href);
    };
    return 'src="' + sized(400) + '" srcset="' + sized(400) + ' 400w, ' + sized(720) + ' 720w" sizes="(max-width:760px) 75vw, 360px"';
  }
  function imageUrl(url) { if (!url) return '/hero.webp'; return /^https?:/i.test(url) ? url : API + (url.startsWith('/') ? url : '/' + url); }
  function price(v) { const n = Number(v); return Number.isFinite(n) && n > 0 ? `US$${n.toFixed(2)}` : 'price on request'; }
  function safeProducts(data) { return (Array.isArray(data) ? data : []).filter(p => p && p.image_url && !/faire/i.test(`${p.category || ''} ${p.name || ''} ${p.notes || ''}`)); }
  function fetchPublicProducts() {
    if (!productCatalogPromise) productCatalogPromise = fetch(`${API}/website-products`, { headers: { Accept: 'application/json' } }).then(response => { if (!response.ok) throw new Error('catalog unavailable'); return response.json(); }).then(safeProducts).catch(error => { productCatalogPromise = null; throw error; });
    return productCatalogPromise;
  }
  async function loadProducts(target, type = 'all') {
    const box = document.querySelector(target); if (!box) return;
    try {
      let products = await fetchPublicProducts();
      if (type === 'kitchen') products = products.filter(p => ['chef','cleavers','cutters'].includes(rangeFor(p)?.key));
      else if (ranges.some(r => r.key === type)) products = products.filter(p => rangeFor(p)?.key === type);
      if (!products.length) { box.innerHTML = '<p class="form-note">Our team is preparing this selection. Ask us for the current wholesale catalog.</p>'; return; }
      let shown = 12; const label = type === 'all' ? 'Featured collection' : type;
      const renderPage = () => { box.innerHTML = productGrid(products.slice(0, shown), label) + (shown < products.length ? `<div class="catalog-more-row"><span>Showing ${shown} of ${products.length} products</span><button class="button button-dark catalog-load-more" type="button">Load more products <b>＋</b></button></div>` : `<p class="catalog-count">Showing all ${products.length} products</p>`); box.querySelector('.catalog-load-more')?.addEventListener('click', () => { shown = Math.min(shown + 12, products.length); renderPage(); }); };
      renderPage();
    } catch { box.innerHTML = '<div class="catalog-fallback"><span>THE HISBENEW COLLECTION</span><p>We’re refreshing the live product selection. Request the current range from our team.</p><a class="under-link" href="/request-quote">Request product details <span>↗</span></a></div>'; }
  }
  const ranges = [
    { key: 'chef', title: 'Chef knives & sets', match: /chef|kitchen|cook|fillet/i },
    { key: 'folding', title: 'Folding & EDC', match: /fold|pocket|edc/i },
    { key: 'outdoor', title: 'Hunting & skinning', match: /outdoor|hunting|skinn|field|camp/i },
    { key: 'cleavers', title: 'Cleavers', match: /cleaver/i },
    { key: 'cutters', title: 'Ulu & pizza cutters', match: /ulu\b|pizza/i },
    { key: 'swords', title: 'Swords', match: /sword/i }
  ];
  function rangeFor(p) {
    const priority = [...ranges.slice(3), ranges[1], ranges[2], ranges[0]];
    return priority.find(r => r.match.test(p.category)) || priority.find(r => r.match.test(p.name));
  }
  function chosenRanges(products, settings) {
    const ids = Array.isArray(settings.featured_product_ids) ? settings.featured_product_ids.map(String) : [];
    const pins = ids.slice(0, Number(settings.featured_limit) || ids.length);
    const groups = [...ranges, {key:'all', title:'More from the workshop'}].map(range => ({...range, items:[]}));
    const seen = new Set();
    const ranked = [...pins.map(id => products.find(p => String(p.id) === id)).filter(Boolean),
      ...[...products].sort((a,b) => Number(b.available_stock || 0) - Number(a.available_stock || 0))];
    for (const p of ranked) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      const key = rangeFor(p)?.key || 'all';
      groups.find(group => group.key === key).items.push(p);
    }
    return groups.filter(group => group.items.length);
  }

  const controlIcon = name => {
    const paths = {
      back: '<path d="M15 5l-7 7 7 7"/>',
      next: '<path d="M9 5l7 7-7 7"/>',
      pause: '<path stroke-width="3.5" d="M8 6v12M16 6v12"/>',
      play: '<path fill="currentColor" d="M7 5l11 7-11 7z"/>',
      arrow: '<path d="M5 19 18 6M7 6h11v11"/>'
    };
    return `<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2">${paths[name]}</svg>`;
  };
  function bindShelf(row, index) {
    const track = row.querySelector('.product-slider-track');
    const controls = row.querySelector('.slider-controls');
    const [prev, next] = controls.querySelectorAll('button');
    const pause = document.createElement('button');
    pause.type = 'button';
    next.before(pause);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let paused = reduced.matches, visible = false, timer;
    const maxScroll = () => track.scrollWidth - track.clientWidth;
    function advance(direction) {
      const step = track.firstElementChild.offsetWidth + parseFloat(getComputedStyle(track).columnGap);
      let left = track.scrollLeft + direction * step;
      if (direction > 0 && track.scrollLeft >= maxScroll() - 3) left = 0;
      if (direction < 0 && track.scrollLeft <= 3) left = maxScroll();
      track.scrollTo({left, behavior: reduced.matches ? 'instant' : 'smooth'});
    }
    function sync() {
      clearTimeout(timer);
      controls.hidden = maxScroll() <= 3;
      pause.innerHTML = controlIcon(paused ? 'play' : 'pause');
      pause.setAttribute('aria-label', (paused ? 'Play ' : 'Pause ') + row.querySelector('h3').textContent);
      if (paused || controls.hidden || !visible || document.hidden || track.matches(':focus-within') ||
          (matchMedia('(hover:hover)').matches && track.matches(':hover'))) return;
      timer = setTimeout(() => { advance(1); sync(); }, 4500 + index * 315);
    }
    prev.onclick = () => { advance(-1); sync(); };
    next.onclick = () => { advance(1); sync(); };
    pause.onclick = () => { paused = !paused; sync(); };
    for (const name of ['mouseenter','mouseleave','focusin','touchend','touchcancel','scrollend']) track.addEventListener(name, sync);
    track.addEventListener('touchstart', () => clearTimeout(timer), {passive:true});
    track.addEventListener('focusout', () => requestAnimationFrame(sync));
    window.addEventListener('resize', sync);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', () => { paused = reduced.matches; sync(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    }, {threshold:0.25}).observe(track);
    sync();
  }

  const productCard = p => {
    const category = String(p.category || 'Knife').replace(/knifes/i, 'Knives');
    const title = p.name || category;
    const quote = Number(p.selling_price)>0 ? 'From ' + price(p.selling_price) : 'Request pricing';
    return `<a class="showcase-item" href="/product/${encodeURIComponent(p.id)}">
      <div><img loading="lazy" decoding="async" ${cardPhoto(p.image_url)} width="520" height="520" alt=""></div>
      <strong title="${esc(title)}">${esc(title)}</strong>
      <span>${quote}<small>${esc(p.article_no || '')}</small></span>
    </a>`;
  };
  async function loadHomeCatalog() {
    const box = document.querySelector('[data-home-catalog]'); if (!box) return;

    try {
      const [all, settingsResponse] = await Promise.all([fetchPublicProducts(), fetch(`${API}/website-settings`, { headers: { Accept: 'application/json' } })]);
      const settings = settingsResponse.ok ? await settingsResponse.json() : {};
      if (settings.show_featured_products === false) { box.innerHTML = '<p class="form-note">Ask our team for current product selections and wholesale options.</p>'; return; }
      const groups = chosenRanges(all, settings);
      if (!groups.length) { box.innerHTML = '<p class="form-note">Ask us for the current wholesale catalog.</p>'; return; }
      const nav = groups.map(g => `<a href="#range-row-${g.key}">${g.title}</a>`).join('');
      box.innerHTML = `<nav class="range-jumps" aria-label="Jump to product category">${nav}</nav>` +
        groups.map(g => `<section class="range-row" id="range-row-${g.key}" aria-labelledby="title-${g.key}">
          <div class="range-head">
            <h3 id="title-${g.key}">${g.title}</h3>
            <a href="/collections${g.key === 'all' ? '' : '/' + g.key}" aria-label="View all ${g.title}">View all ${g.items.length} ${controlIcon('arrow')}</a>
            <div class="slider-controls" hidden><div>
              <button type="button" aria-label="Previous in ${g.title}">${controlIcon('back')}</button>
              <button type="button" aria-label="Next in ${g.title}">${controlIcon('next')}</button>
            </div></div>
          </div>
          <div class="product-slider-track">${g.items.map(productCard).join('')}</div>
        </section>`).join('');
      box.querySelectorAll('.range-row').forEach(bindShelf);
    } catch { box.innerHTML = '<div class="catalog-fallback"><span>THE HISBENEW COLLECTION</span><p>We’re refreshing the live product selection. Request the current range from our team.</p><a class="under-link" href="/request-quote">Request product details <span>↗</span></a></div>'; }
  }
  function mountMill() {
    const root = document.querySelector('.mill');
    if (!root) return;
    const slides = Array.from(root.querySelectorAll('.mill-slide'));
    const toggle = root.querySelector('.mill-pause');
    const clock = root.querySelector('.mill-time i');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let position = 0, paused = reduced.matches, visible = true, start;
    function sync() {
      root.classList.toggle('stopped', paused || !visible || document.hidden);
      toggle.textContent = paused ? '▶' : 'Ⅱ';
      toggle.setAttribute('aria-label', paused ? 'Play slideshow' : 'Pause slideshow');
    }
    function prepare(index) {
      const img = slides[index].querySelector('img');
      if (!img.hasAttribute('src')) img.src = innerWidth <= 540 ? img.dataset.small : img.dataset.slide;
      return img;
    }
    function warmNext() {
      if (!paused && visible && !document.hidden && !navigator.connection?.saveData) prepare((position + 1) % slides.length);
    }
    setTimeout(warmNext, 1800);
    let pending = 0;
    async function advance(direction) {
      const ticket = ++pending;
      const img = prepare((position + direction + slides.length) % slides.length);
      if (!img.complete) {
        try { await img.decode(); } catch { return; }
      }
      if (!img.naturalWidth || ticket !== pending) return;
      setTimeout(warmNext, 1300);
      slides[position].classList.remove('active');
      slides[position].inert = true;
      slides[position].setAttribute('aria-hidden','true');
      position = (position + direction + slides.length) % slides.length;
      slides[position].inert = false;
      slides[position].removeAttribute('aria-hidden');
      slides[position].classList.add('active');
      root.querySelector('.mill-count').textContent = String(position+1).padStart(2,'0');
      clock.getAnimations().forEach(animation => animation.currentTime = 0);
    }
    root.querySelectorAll('[data-dir]').forEach(button => button.onclick = () => advance(Number(button.dataset.dir)));
    toggle.onclick = () => { paused = !paused; sync(); };
    root.addEventListener('focusin', e => {
      if (e.target.closest('.mill-links')) { paused = true; sync(); }
    });
    root.addEventListener('touchstart', e => { start = e.touches[0]; }, {passive:true});
    root.addEventListener('touchend', e => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.clientX;
      if (Math.abs(dx) > Math.max(55, Math.abs(e.changedTouches[0].clientY-start.clientY))) advance(dx < 0 ? 1 : -1);
      start = null;
    }, {passive:true});
    document.addEventListener('visibilitychange',sync);
    reduced.addEventListener('change', () => { paused = reduced.matches; sync(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting; sync();
    }).observe(root);
    clock.addEventListener('animationiteration', () => advance(1));
    sync();
    root.classList.add('ready');
  }

  function bind() {
    const toggle = document.querySelector('.nav-toggle'), nav = document.querySelector('.main-nav');
    toggle?.addEventListener('click', () => { const open = nav.classList.toggle('open'); toggle.setAttribute('aria-expanded', String(open)); document.body.classList.toggle('menu-open', open); });
    document.querySelectorAll('.reveal').forEach(el => { if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.classList.add('in-view'); return; } const io = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in-view'); io.unobserve(e.target); } }), { threshold: .08 }); io.observe(el); });
    const news = document.querySelector('.works-news');
    if (news) {
      const messages = Array.from(news.querySelectorAll('a'));
      let current = 0;
      const motion = matchMedia('(prefers-reduced-motion: reduce)');
      function rotateMessage() {
        if (document.hidden || motion.matches || news.matches(':hover,.paused') || news.querySelector('a:focus')) return;
        messages[current].hidden = true;
        current = (current + 1) % messages.length;
        messages[current].hidden = false;
      }
      messages.forEach((item,i) => item.hidden = i !== 0);
      setInterval(rotateMessage, 5500);
      const control = news.querySelector('button');
      control.onclick = () => {
        const stopped = news.classList.toggle('paused');
        control.textContent = stopped ? '▶' : 'Ⅱ';
        control.setAttribute('aria-label', stopped ? 'Play announcements' : 'Pause announcements');
      };
    }
    nav?.querySelectorAll('a').forEach(link => {
      if (link.pathname === path && link.origin === location.origin) link.setAttribute('aria-current','page');
    });
    toggle?.addEventListener('click', () => toggle.setAttribute('aria-label', nav.classList.contains('open') ? 'Close navigation' : 'Open navigation'));
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && nav?.classList.contains('open')) { toggle.click(); toggle.focus(); }
    });
    mountMill();
    const pf = document.querySelector('.public-form'); pf?.addEventListener('submit', submitForm);
    if (document.querySelector('[data-product-list]')) loadProducts('[data-product-list]', document.querySelector('[data-product-list]').dataset.type || 'all');
    if (path === '/product' || path.startsWith('/product/')) loadProduct(path.split('/').pop());
    if (path === "/request-quote") prepareQuote();
    mountTeamCarousel();
    mountChatWidget();
  }
  function mountTeamCarousel() {
    const track = document.querySelector('[data-team-track]'); if (!track) return;
    const previous = document.querySelector('[data-team-prev]'), next = document.querySelector('[data-team-next]'), position = document.querySelector('[data-team-position]');
    const cards = [...track.querySelectorAll('.team-card')], step = () => (cards[0]?.getBoundingClientRect().width || 250) + (parseFloat(getComputedStyle(track).columnGap) || 16);
    const update = () => { const total = cards.length, perView = Math.max(1, Math.round(track.clientWidth / step())), first = Math.min(total, Math.floor((track.scrollLeft + 3) / step()) + 1), last = Math.min(total, first + perView - 1), end = track.scrollWidth - track.clientWidth - 3; if (position) position.textContent = `${String(first).padStart(2,'0')} — ${String(last).padStart(2,'0')}`; if (previous) previous.disabled = track.scrollLeft <= 3; if (next) next.disabled = end <= 0 || track.scrollLeft >= end; };
    previous?.addEventListener('click', () => track.scrollBy({ left: -step() * (track.clientWidth < step() * 1.5 ? 1 : 2), behavior: 'auto' }));
    next?.addEventListener('click', () => track.scrollBy({ left: step() * (track.clientWidth < step() * 1.5 ? 1 : 2), behavior: 'auto' }));
    track.addEventListener('scroll', update, { passive: true }); window.addEventListener('resize', update, { passive: true }); update();
  }
  async function submitForm(event) {
    event.preventDefault(); const f = event.currentTarget, status = f.querySelector('.form-status'), button = f.querySelector('button[type=submit]'); status.hidden = false; status.className = 'form-status'; status.textContent = 'Sending securely…'; button.disabled = true;
    try { const data = Object.fromEntries(new FormData(f).entries()); if (!f.querySelector('[name=consent]').checked) throw new Error('Please accept the privacy notice to continue.');
      if (f.dataset.kind === 'signup') { const response = await fetch(`${API}/access-requests`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ full_name: data.full_name, preferred_username: data.preferred_username, work_email: data.work_email, phone: data.phone, requested_workspace: data.requested_workspace, message: [data.business_name && `Business: ${data.business_name}`, data.message].filter(Boolean).join('\n') }) }); const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body.detail || 'Could not send your request. Please try again.'); status.textContent = `We sent an email verification link to ${data.work_email}. Open that link to confirm your address; then our team will review your buyer access request.`;
      } else { const subject = encodeURIComponent(`${data.requested_workspace || 'Website'} inquiry — ${data.full_name}`); const body = encodeURIComponent(`Name: ${data.full_name}\nBusiness: ${data.business_name || ''}\nEmail: ${data.work_email}\nPhone: ${data.phone || ''}\nQuantity: ${data.quantity || ''}\n\n${data.message}`); status.innerHTML = `Your email app is opening with the inquiry. If it doesn’t open, <a href="mailto:sales@hisbenew.com?subject=${subject}&body=${body}">email our team</a>.`; location.href = `mailto:sales@hisbenew.com?subject=${subject}&body=${body}`; }
    } catch (error) { status.className = 'form-status form-error'; status.textContent = error.message || 'Something went wrong. Please try again.'; } finally { button.disabled = false; }
  }
  function detailPhoto(url, width) {
    const src = imageUrl(url);
    if (!src.startsWith(API + '/static/uploads/')) return src;
    const image = new URL(src);
    image.searchParams.set('w', width);
    return image.href;
  }

  async function loadProduct(id) {
    const target = document.querySelector('[data-product-detail]');
    if (!target) return;
    try {
      const all = await fetchPublicProducts();
      const item = all.find(p => String(p.id) === id);
      if (!item) throw new Error();
      const range = rangeFor(item);
      const category = range?.title || item.category || 'Products';
      const collection = range ? '/collections/' + range.key : '/collections';
      const title = item.name || category;
      const sku = item.article_no || '#' + id;
      const photos = [...new Set([item.image_url, ...(item.gallery_image_urls || [])].filter(Boolean))];
      const related = all.filter(p => p.id !== item.id && rangeFor(p) === range).slice(0, 4);
      document.title = title + ' | Hisbenew Industries';
      target.innerHTML = `
        <nav class="pd-path" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/collections">Catalog</a> / <a href="${collection}">${esc(category)}</a></nav>
        <section class="pd-main">
          <div class="pd-media">
            <button class="pd-photo" aria-label="Enlarge product photo">
              <img src="${esc(detailPhoto(photos[0], 900))}" width="900" height="900" fetchpriority="high" alt="${esc(title)}">
              <span>⛶ &nbsp; Zoom</span>
            </button>
            ${photos.length > 1 ? `<div class="pd-thumbs">${photos.map((src,i) => `<button aria-label="Photo ${i+1}" aria-pressed="${!i}"><img src="${esc(detailPhoto(src, 140))}" alt="" width="70" height="70" loading="lazy"></button>`).join('')}</div>` : ''}
          </div>
          <div class="pd-info">
            <div class="mill-tag">${esc(category)}</div>
            <h1>${esc(title)}</h1>
            <button class="pd-sku" type="button">Item ${esc(sku)} <span>Copy code</span></button>
            <div class="pd-price"><strong>${Number(item.selling_price)>0 ? 'From '+price(item.selling_price) : 'Request pricing'}</strong> <span>Wholesale</span></div>
            <p>Ask for a quote based on your quantity, finish and delivery destination.</p>
            <form class="pd-order">
              <label>Order quantity <input inputmode="numeric" type="number" name="quantity" placeholder="Units" min="1" max="999999"></label>
              <button type="submit" aria-controls="public-chat-panel">Get a quote in live chat ↗</button>
            </form>
            <details><summary>Private label & packaging</summary><p>Tell us where you want your logo, how the item should be packed and whether you need a sample. We’ll confirm available options for ${esc(sku)}.</p></details>
            <details><summary>Lead time & delivery</summary><p>Share your destination country, postal code and required delivery date. Our team will confirm production time and shipping options before you order.</p></details>
          </div>
        </section>
        <dialog class="pd-view" aria-label="Enlarged product photo"><button aria-label="Close photo">×</button><img alt="${esc(title)}"></dialog>
        ${related.length ? `<section class="pd-related"><div class="range-head"><h3>More in ${esc(category)}</h3><a href="${collection}">View all ↗</a></div><div class="pd-options">${related.map(productCard).join('')}</div></section>` : ''}`;
      let selected = 0;
      const photo = target.querySelector('.pd-photo img');
      const thumbs = target.querySelectorAll('.pd-thumbs button');
      thumbs.forEach((button,i) => button.onclick = () => {
        selected = i;
        photo.src = detailPhoto(photos[i], 900);
        thumbs.forEach(t => t.setAttribute('aria-pressed', String(t === button)));
      });
      const dialog = target.querySelector('.pd-view');
      target.querySelector('.pd-photo').onclick = () => {
        dialog.querySelector('img').src = detailPhoto(photos[selected], 1200);
        dialog.showModal();
      };
      dialog.onclick = () => dialog.close();
      const copy = target.querySelector('.pd-sku');
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(String(sku)); copy.querySelector('span').textContent = 'Copied ✓'; }
        catch { window.prompt('Copy item code', sku); }
      };
      const order = target.querySelector('.pd-order');
      let previousQuote = '';
      order.onsubmit = event => {
        event.preventDefault();
        const field = document.querySelector('.chat-compose textarea');
        const units = order.elements.quantity.value;
        const quantity = units ? units + (units === '1' ? ' unit of ' : ' units of ') : '';
        const text = 'Could you quote ' + quantity + sku + ' and confirm the lead time?';
        if (!field.value.trim() || field.value === previousQuote) {
          field.value = text;
          previousQuote = text;
        } else if (!field.value.includes(sku) && text.length + field.value.length + 2 <= field.maxLength) {
          field.value = text + '\n\n' + field.value;
        }
        document.querySelector('.chat-launcher').click();
      };
      document.querySelectorAll('.works-mobile, .nav-quote').forEach(link => {
        link.onclick = event => {
          event.preventDefault();
          order.requestSubmit();
        };
      });
    } catch {
      target.innerHTML = '<div class="not-found"><h1>Product unavailable</h1><a class="under-link" href="/collections">Browse collections ↗</a></div>';
    }
  }

  function prepareQuote() {
    const params = new URLSearchParams(location.search);
    const id = params.get('product');
    const form = document.querySelector('form[data-kind="quote"]');
    if (!form || !/^\d+$/.test(id)) return;
    if (/^[1-9]\d{0,5}$/.test(params.get('quantity'))) form.elements.quantity.value = params.get('quantity');
    const message = form.elements.message;
    message.value = 'Please quote product #' + id + '.';
    fetchPublicProducts().then(all => {
      const item = all.find(p => String(p.id) === id);
      if (item && message.value === 'Please quote product #' + id + '.') {
        message.value = 'Please quote ' + (item.article_no || '#' + id) + ' — ' + item.name + '.';
      }
    }).catch(() => {});
  }

  function render() {
    if (path === '/' || path === '/index.html') { bind(); document.title='Hisbenew Industries | Wholesale & OEM Knife Manufacturing'; bindRanges();
      const target = document.querySelector('[data-home-catalog]');
      if (target && 'IntersectionObserver' in window) {
        const observer = new IntersectionObserver(([entry]) => {
          if (entry.isIntersecting) { observer.disconnect(); loadHomeCatalog(); }
        }, { rootMargin: '850px' });
        observer.observe(target);
      } else loadHomeCatalog(); return; }
    if (path === '/collections' || path.startsWith('/collections/')) { const type = path.split('/')[2] || 'all', names = { all:'Wholesale knife collections', kitchen:'Kitchen & chef collection', outdoor:'Field & outdoor collection', folding:'Folding & everyday carry' }, title=ranges.find(r => r.key === type)?.title || names[type] || names.all; shell(`${pageHero('WHOLESALE COLLECTIONS', title, 'Compare styles and finishes, then request a quote for your quantity.')}<main class="page-main content-width"><div class="collection-filter">${[{key:'all',title:'All collections'}, ...ranges].map(r => `<a class="${type===r.key?'active':''}" href="/collections${r.key==='all'?'':'/'+r.key}">${r.title}</a>`).join('')}</div><div data-product-list data-type="${esc(type)}"><div class="collection-loading"></div></div><p class="price-note">Indicative wholesale prices are shown where available. They are planning references, not a firm offer. Final prices depend on quantity, configuration, packaging and delivery terms.</p></main>`, title, 'Browse Hisbenew wholesale product collections and request current product specifications and pricing.'); return; }
    const pages = {
      '/manufacturing': ['OEM · PRIVATE LABEL · WHOLESALE', 'A making partner for the details that matter.', 'From your established specification to a new product brief, bring the requirements and we’ll talk through materials, finish, branding and a practical production plan.', `<main class="page-main content-width"><div class="service-cards">${card('01','OEM manufacturing','Discuss your specification, components, finish and packaging with our team before planning a production run.')}${card('02','Private label','Explore brand marking and presentation options for products prepared for your market.')}${card('03','Product development','Share a reference or early idea. We can review feasibility and the next steps for samples and production.')}</div>${section('HOW WE PARTNER','A clear conversation before production','We align on the product, order quantity, quality expectations, packaging, schedule and shipping terms before confirming a quotation.')}<div class="service-cards">${card('A','Product brief','Send drawings, references, target market and must-have specifications.')}${card('B','Scope & quotation','Review feasible options, estimated quantities, price and lead-time assumptions.')}${card('C','Production planning','Confirm the agreed requirements and communication checkpoints.')}</div><div class="price-note"><strong>Pricing:</strong> We quote based on product design, order quantity, materials, finishing, packaging and delivery terms. Request a quote for a current estimate.</div><a class="button button-dark" href="/request-quote">Discuss your project <b>↗</b></a></main>`],
      '/process': ['OUR PROCESS', 'Good production begins with clarity.', 'We keep the early steps practical so both teams understand the product, assumptions and responsibilities before an order is confirmed.', `<main class="page-main content-width">${section('01 · BRIEF','Tell us what you’re looking for','Share product references or drawings, your target market, expected quantity and required packaging.')}${section('02 · REVIEW','Work through the details','We discuss feasibility, construction, materials, finish, customization and any sample review needed.')}${section('03 · QUOTE','Agree the commercial scope','Review the quotation, quantity assumptions, schedule and shipping terms. We confirm these details with you.')}${section('04 · PRODUCTION','Follow the agreed plan','Once the order is confirmed, our teams coordinate production and share updates through the agreed channel.')}${section('05 · DISPATCH','Prepare delivery details','Confirm packaging, shipment information and the documents needed for your destination.')}<a class="button button-dark" href="/request-quote">Start a conversation <b>↗</b></a></main>`],
      '/about': ['OUR STORY', 'Inside Hisbenew Industries', 'We make kitchen, outdoor and folding knives for retailers, distributors and independent brands.', `<main class="page-main content-width">${section('OUR APPROACH','Make the brief clear. Respect the details.','We believe a strong supplier relationship is built through clear specifications, realistic planning and honest communication from the first conversation.')}${section('IN THE WORKSHOP','From sample to production','A sketch or reference knife gives us a starting point. We work with you to choose the blade finish, handle material and packaging before the production run.')}${section('WHO WE WORK WITH','Retailers, distributors and product teams','Whether you are sourcing a wholesale range or exploring a private-label project, we can start by understanding your market and the quantities you have in mind.')}<a class="button button-dark" href="/contact">Meet our team <b>↗</b></a></main>`],
      '/privacy': ['PRIVACY', 'Your information, handled with care.', 'This notice explains how information submitted through the Hisbenew Industries public website is used.', `<main class="page-main content-width">${section('INQUIRIES','Information you submit','When you send an inquiry or request buyer access, we use the details you provide to respond, verify your work email, review your request and manage business communication. Please do not submit payment card details or sensitive personal information through these forms.')}${section('CHAT','Your conversation','We use Cloudflare Web Analytics to measure traffic and page performance. From arrival, we record your IP address, approximate location, pages viewed, referral category and time visible on this site to measure visits and provide live support. A browser identifier connects this visit to your chat if you send a message. Your browser remembers the conversation and email on this device.')}${section('SHARING & RETENTION','Limited to business needs','We use website and ERP services to process inquiries and product information. We keep inquiry details for as long as needed to respond and maintain our business records, subject to applicable requirements.')}${section('YOUR CHOICES','Contact us about your details','You can contact Hisbenew Industries to ask about information you submitted or request correction. This notice may be updated as our services change.')}<p>For privacy questions, use our <a href="/contact">contact form</a>.</p></main>`],
      '/contact': ['CONTACT HISBENEW', 'Let’s start with a conversation.', 'Tell us what you’re sourcing or planning to make. Our team will follow up using the contact details you provide.', form('contact')],
      '/request-quote': ['WHOLESALE & OEM INQUIRIES', 'Tell us what you have in mind.', 'Share the product, quantity and requirements you know. We’ll use that as a starting point for a tailored discussion.', form('quote')],
      '/create-account': ['BUYER PORTAL', 'Request access to work with us.', 'Tell us about your business and the Hisbenew team will review your buyer access request.', form('signup')],
      '/sign-in': ['BUYER PORTAL', 'Welcome back.', 'Sign in to your Hisbenew buyer workspace to continue your conversations and order activity.', `<main class="page-main content-width"><div class="form-card"><h2>Buyer sign in</h2><p>Use the secure Hisbenew portal sign-in.</p><a class="button button-dark" href="https://app.hisbenew.com/login">Continue to buyer portal <b>↗</b></a><p class="form-note">Need access? <a href="/create-account">Request a buyer account</a>.</p></div></main>`]
    };
    if (path === '/verify-email') { const params = new URLSearchParams(location.search); const requestId = Number(params.get('request_id')); const token = params.get('token') || ''; history.replaceState(null, '', '/verify-email'); shell(`${pageHero('BUYER PORTAL','Confirm your email address.','After verification, our team will review your buyer access request.')}<main class="page-main content-width"><div class="form-card email-verify-card"><p class="form-status" data-email-verify-status aria-live="polite">Checking your verification link…</p><a class="under-link" href="/create-account">Return to buyer access <span>↗</span></a></div></main>`, 'Verify email', 'Confirm your email address for a Hisbenew buyer access request.'); verifyBuyerEmail(requestId, token); return; }
    if (path.startsWith('/product/')) { shell('<main class="pd" data-product-detail><div class="collection-loading"></div></main>', 'Product details', 'View a Hisbenew product and request a wholesale quote.'); return; }
    if (pages[path]) { const [kicker,title,copy,content] = pages[path]; shell(`${pageHero(kicker,title,copy)}${content}`, title, copy); return; }
    shell(`<main class="not-found"><h1>Page not found.</h1><p>Let’s get you back to the Hisbenew Industries site.</p><a class="button button-dark" href="/">Visit homepage <b>↗</b></a></main>`, 'Page not found', 'Return to the Hisbenew Industries homepage.');
  }
  async function verifyBuyerEmail(requestId, token) { const status = document.querySelector('[data-email-verify-status]'); if (!status) return; if (!Number.isInteger(requestId) || requestId < 1 || !token) { status.className = 'form-status form-error'; status.textContent = 'This verification link is incomplete. Request buyer access again or contact our team.'; return; } try { const response = await fetch(`${API}/access-requests/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ request_id: requestId, token }) }); const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.detail || 'This verification link is invalid or expired.'); status.className = 'form-status'; status.textContent = 'Email verified. The Hisbenew team will now review your buyer access request.'; } catch (error) { status.className = 'form-status form-error'; status.textContent = error.message || 'Email verification could not be completed. Please request a new link.'; } }
  function bindRanges() {
    const buttons = document.querySelectorAll('.linebook-choices button');
    buttons.forEach(button => {
      button.onclick = () => {
        buttons.forEach(item => {
          item.setAttribute('aria-pressed', String(item === button));
          document.getElementById(item.getAttribute('aria-controls')).hidden = item !== button;
        });
      };
    });
  }
  function mountChatWidget() {
    if (document.querySelector('.chat-widget')) return;
    const saved = key => { try { return localStorage.getItem('hisbenew_public_chat_' + key); } catch { return null; } };
    const save = (key, value) => { try { localStorage.setItem('hisbenew_public_chat_' + key, value); } catch {} };
    const recentVisit = Date.now() - Number(saved('visit_time')) < 1800000;
    const sessionId = saved('session') || (recentVisit && saved('visit')) || 'visitor_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
    // Stop already-open pages too, including tabs restored from the back/forward cache.
    let checking = false, denied = false, visitorKey = '';
    async function checkAccess() {
      if (checking || denied || document.hidden) return;
      checking = true;
      try {
        const response = await fetch('/visitor-access.php?check=1', {
          cache:'no-store', signal:AbortSignal.timeout(4500),
          headers: {'X-Visitor-Check':'1','X-Visitor-Key':visitorKey}
        });
        if (response.ok && (await response.json()).blocked === true) {
          denied = true;
          document.documentElement.style.visibility = 'hidden';
          location.replace('/visitor-access.php?hb_maintenance=1');
        }
      } catch { /* A network outage is not a block. */ }
      finally { checking = false; }
    }
    if (crypto.subtle) crypto.subtle.digest('SHA-256',new TextEncoder().encode(sessionId)).then(bytes=>{
      visitorKey = Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
      checkAccess();
    });
    window.setInterval(checkAccess,5000);
    window.addEventListener('pageshow', checkAccess);
    document.addEventListener('visibilitychange', checkAccess);
    const widget = document.createElement('aside');
    widget.className = 'chat-widget';
    widget.innerHTML = `
      <div class="chat-invite" hidden><button type="button" class="invite-open"><strong>Hisbenew team</strong><span aria-live="polite"></span><b>Read & reply →</b></button><button type="button" class="invite-hide" aria-label="Dismiss message">×</button></div>
      <button class="chat-launcher" type="button" aria-expanded="false" aria-controls="public-chat-panel">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 4h16v13H10l-6 4zM8 9h8m-8 4h5"/></svg>
        Chat with us <span class="chat-unread" aria-live="polite" hidden></span>
      </button>
      <section class="chat-panel" id="public-chat-panel" aria-label="Chat with Hisbenew" hidden>
        <header class="chat-header">
          <svg aria-hidden="true" viewBox="0 0 32 32" width="42" height="42" stroke="currentColor" stroke-width="2" fill="none"><path d="M5 18v-4a11 11 0 0 1 22 0v9q0 5-10 5M5 14h5v9H6q-2 0-2-2v-5zM27 14h-5v9h5z"/><circle cx="16" cy="28" r="1"/></svg>
          <div><small>HISBENEW INDUSTRIES</small><strong>Talk to our team</strong></div>
          <button class="chat-close" type="button" aria-label="Minimize chat">−</button>
        </header>
        <form class="chat-start">
          <strong>Start a conversation</strong>
          <p>Enter your email to chat.</p>
          <label>Email address <span>Required</span>
            <input name="visitor_email" type="email" required pattern="[^@ ]+@[^@ ]+[.][^@ ]+" autocomplete="email" maxlength="160" placeholder="you@company.com">
          </label>
          <button type="submit">Start chat →</button>
          <a href="/contact">Other ways to reach us ↗</a>
        </form>
        <div class="chat-messages" role="log" aria-label="Conversation">
          <div class="chat-welcome"><strong>How can we help?</strong>
            <p>Write directly to our sales team. We’ll reply here.</p>
            <button type="button" data-prompt="Could you quote a wholesale order for ">Wholesale pricing ↗</button>
            <button type="button" data-prompt="Can you make a custom knife with ">Custom designs ↗</button>
            <button type="button" data-prompt="Do you ship to ">Delivery ↗</button>
          </div>
        </div>
        <form class="chat-form">
          <button class="chat-edit" type="button">Change email</button>
          <div class="chat-compose"><textarea aria-label="Message" name="message" rows="2" maxlength="2000" required placeholder="Write a message…"></textarea><button type="submit">Send ↑</button></div>
          <p class="chat-status" role="status"></p><a href="/contact">Other ways to reach us ↗</a>
        </form>
      </section>`;
    app.append(widget);
    const launcher = widget.querySelector('.chat-launcher'), panel = widget.querySelector('.chat-panel'), close = widget.querySelector('.chat-close'), formEl = widget.querySelector('.chat-form'), list = widget.querySelector('.chat-messages'), status = widget.querySelector('.chat-status'), unread = widget.querySelector('.chat-unread');
    const invite = widget.querySelector('.chat-invite');
    invite.querySelector('.invite-hide').onclick = () => {
      invite.hidden = true;
      save('dismissed', invite.dataset.id);
    };
    invite.querySelector('.invite-open').onclick = () => launcher.click();
    const intro = widget.querySelector('.chat-start');
    list.after(intro);
    const emailInput = intro.elements.visitor_email;
    emailInput.value = saved('email') || '';
    let polling = false, sending = false, active = Boolean(saved('session'));
    const field = formEl.elements.message;
    widget.querySelectorAll('[data-prompt]').forEach(btn => btn.onclick = () => {
      if (!field.value.trim()) field.value = btn.dataset.prompt;
      field.focus();
    });
    field.onkeydown = e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault(); formEl.requestSubmit();
      }
    };
    function showContact(show) {
      intro.hidden = !show;
      formEl.hidden = show;
      list.hidden = show && !list.querySelector('.chat-message');
      panel.classList.toggle('has-invitation', show && !list.hidden);
      intro.querySelector('p').textContent = list.hidden ? 'Enter your email to chat.' : 'Enter your email to reply.';
      intro.querySelector('button').textContent = list.hidden ? 'Start chat →' : 'Continue to reply →';
      if (!show) list.scrollTop = list.scrollHeight;
      if (!panel.hidden) (show ? emailInput : field).focus({preventScroll:true});
    }
    showContact(!active || !emailInput.validity.valid);
    intro.onsubmit = event => {
      event.preventDefault();
      showContact(false);
      poll();
    };
    widget.querySelector('.chat-edit').onclick = () => showContact(true);
    const drawMessages = (rows) => {
      const welcome = list.querySelector('.chat-welcome'); if (rows.length && welcome) welcome.remove();
      const follow = list.scrollHeight - list.scrollTop - list.clientHeight < 70;
      const previous = new Set([...list.querySelectorAll('[data-message-id]')].map(el => el.dataset.messageId));
      for (const item of rows) {
        const id = String(item.id); if (previous.has(id)) continue;
        const bubble = document.createElement('article'); bubble.className = `chat-message ${item.is_from_visitor ? 'from-visitor' : 'from-team'}`; bubble.dataset.messageId = id;
        const who = document.createElement('small'); who.textContent = item.is_from_visitor ? 'You' : 'Hisbenew team';
        if (item.created_at) {
          const time = new Date(item.created_at);
          if (Number.isFinite(time.getTime())) who.textContent += ' · ' + time.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
        }
        const body = document.createElement('p'); body.textContent = item.body || '';
        bubble.append(who, body); list.append(bubble);
        if (!item.is_from_visitor && panel.hidden && Number(id) > Number(saved('seen') || 0)) { unread.hidden = false; unread.textContent = String(Number(unread.textContent || 0) + 1); }
      }
      if (rows.length && !intro.hidden && list.hidden) {
        list.hidden = false;
        panel.classList.add('has-invitation');
        intro.querySelector('p').textContent = 'Enter your email to reply.';
        intro.querySelector('button').textContent = 'Continue to reply →';
      }
      const latest = rows.at(-1);
      if (panel.hidden && latest && !latest.is_from_visitor && Number(latest.id) > Math.max(Number(saved('seen') || 0), Number(saved('dismissed') || 0))) {
        if (invite.dataset.id !== String(latest.id)) {
          invite.dataset.id = latest.id;
          invite.querySelector('span').textContent = latest.body;
        }
        invite.hidden = false;
      }
      if (rows.length && !panel.hidden) save('seen', rows.at(-1).id);
      if (follow || !previous.size) list.scrollTop = list.scrollHeight;
    };
    // Count only foreground time. Never send search strings or verification tokens.
    // Keep only a source category, never the referring URL or raw campaign text.
    function referralCategory() {
      const tag = new URLSearchParams(location.search).get('utm_source')?.trim().toLowerCase();
      let host = '';
      try { host = new URL(document.referrer).hostname.toLowerCase(); } catch {}
      const internal = !host || host === location.hostname || /(^|\.)hisbenew\.com$/.test(host);
      if (!tag && internal) return recentVisit && saved('source') || 'Direct / unavailable';
      const source = tag || host;
      if (/^(google|googleads|adwords)$|(^|\.)google\.(com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/.test(source)) return 'Google';
      const names = {bing:'Bing',facebook:'Facebook',instagram:'Instagram',linkedin:'LinkedIn',youtube:'YouTube',pinterest:'Pinterest',tiktok:'TikTok',whatsapp:'WhatsApp',duckduckgo:'DuckDuckGo'};
      if (tag && ['newsletter','email'].includes(tag)) return 'Email';
      if (tag === 'fb') return 'Facebook';
      if (tag === 'ig') return 'Instagram';
      for (const [key,label] of Object.entries(names)) {
        if (source === key || source === key+'.com' || source.endsWith('.'+key+'.com')) return label;
      }
      return tag ? 'Other campaign' : 'Other referral';
    }
    const source = referralCategory();
    const visitKey = (recentVisit && saved('visit_key')) || crypto.randomUUID();
    save('source', source);
    save('visit_key', visitKey);
    const viewKey = crypto.randomUUID();
    let visibleSince = null, elapsed = 0;
    function reportView() {
      if (denied) return;
      const now = performance.now();
      if (visibleSince !== null) elapsed += now - visibleSince;
      else if (document.hidden) return;
      visibleSince = document.hidden ? null : now;
      save('visit', sessionId);
      save('visit_time', String(Date.now()));
      const product = location.pathname.match(/^\/product\/(\d+)\/?$/);
      fetch(API + '/website-analytics/heartbeat', {
        method:'POST', keepalive:true, headers:{'Content-Type':'application/json'},
        body: JSON.stringify({
          session_id: sessionId, tenant_slug: 'hisbenew', view_key: viewKey, source, visit_key: visitKey,
          page_title: (location.pathname === '/' ? 'Home' : location.pathname.slice(0,120)) + ' · via ' + source,
          foreground: !document.hidden, page_path: location.pathname, product_id: product ? Number(product[1]) : null,
          visible_seconds: Math.min(86400, Math.floor(elapsed / 1000))
        })
      }).then(response => response.json()).then(data => {
        if (!active && data.has_messages) poll();
      }).catch(() => {});
    }
    document.addEventListener('visibilitychange', reportView);
    window.addEventListener('pageshow', event => { if (event.persisted) reportView(); });
    // Report the initial route without waiting for images and other load events.
    reportView();
    window.setInterval(reportView, 20000);
    const poll = async () => {
      if (denied || polling || document.hidden) return;
      polling = true;
      try {
        const response = await fetch(API + '/public-live-chat/' + encodeURIComponent(sessionId) + '?tenant_slug=hisbenew', {cache:'no-store'});
        if (!response.ok) throw new Error();
        drawMessages(await response.json());
        if (status.dataset.retry) { status.textContent = ''; delete status.dataset.retry; }
      } catch {
        if (!sending && !status.textContent) { status.textContent = 'Reconnecting…'; status.dataset.retry = '1'; }
      } finally { polling = false; }
    };
    const open = () => {
      invite.hidden = true;
      const last = list.querySelector('.chat-message:last-child');
      if (last) save('seen', last.dataset.messageId);
      panel.hidden = false; launcher.hidden = true; launcher.setAttribute('aria-expanded', 'true');
      unread.hidden = true; unread.textContent = ''; list.scrollTop = list.scrollHeight;
      showContact(!intro.hidden); poll();
    };
    const shut = () => { panel.hidden = true; launcher.hidden = false; launcher.setAttribute('aria-expanded', 'false'); launcher.focus(); };
    widget.onkeydown = e => { if (e.key === 'Escape' && !panel.hidden) shut(); };
    launcher.onclick = open; close.onclick = shut;
    document.addEventListener('visibilitychange', poll);
    window.setInterval(poll, 6000);
    formEl.addEventListener('submit', async event => {
      event.preventDefault(); if (sending || !intro.hidden || !emailInput.validity.valid) return; const message = formEl.elements.message.value.trim(); if (!message) return;
      sending = true; field.readOnly = true; delete status.dataset.retry; const button = formEl.querySelector('button[type="submit"]'); button.disabled = true; status.textContent = 'Sending…';
      const visitorName = saved('name') || 'Website Visitor', visitorEmail = emailInput.value.trim();
      try { const response = await fetch(`${API}/public-live-chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ tenant_slug: 'hisbenew', session_id: sessionId, visitor_name: visitorName, visitor_email: visitorEmail || null, page_path: location.pathname, message }) }); const result = await response.json().catch(() => ({})); if (!response.ok || !result.message_id) throw new Error('Could not confirm delivery. Check your connection.');
        if (!active) { active = true; save('session', sessionId); reportView(); } save('email', visitorEmail); formEl.elements.message.value = ''; status.textContent = 'Sent. Replies appear here.'; await poll(); list.scrollTop = list.scrollHeight;
      } catch (error) { status.textContent = error.message || 'Message could not be sent. Please try again.'; }
      finally { field.readOnly = false; sending = false; button.disabled = false; }
    });
  }
  render();
})();
