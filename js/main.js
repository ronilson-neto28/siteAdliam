/* =========================================================
   AF Advogados — interações e animações
   Sem dependências. Conteúdo visível mesmo se este arquivo falhar.
   ========================================================= */
(function () {
  'use strict';
  window.__afReady = true;

  var doc = document.documentElement;
  var reduceQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var stackQ = window.matchMedia('(min-width: 900px) and (prefers-reduced-motion: no-preference)');
  var reduce = reduceQ.matches;

  function $(s, c) { return (c || document).querySelector(s); }
  function $$(s, c) { return [].slice.call((c || document).querySelectorAll(s)); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  /* ---------------------------------------------------------
     Medidas: posição "real" de cada seção (sem sticky)
     --------------------------------------------------------- */
  var sections = $$('main section[id]');
  var panels = $$('.stack > .panel');
  var tops = {};
  var vh = window.innerHeight;
  var stacked = false;

  function measure() {
    vh = window.innerHeight;
    doc.classList.remove('stacked');
    var y = window.scrollY;
    sections.forEach(function (s) { tops[s.id] = s.getBoundingClientRect().top + y; });
    stacked = stackQ.matches;
    if (stacked) {
      panels.forEach(function (p) {
        if (!p.hasAttribute('data-stick')) return;
        // Seção mais alta que a tela: só "gruda" quando o final dela aparece
        p.style.setProperty('--stick', Math.min(0, vh - p.offsetHeight) + 'px');
      });
      doc.classList.add('stacked');
    } else {
      panels.forEach(function (p) {
        var inner = $('.panel-in', p), sh = $('.shade', p);
        if (inner) inner.style.transform = '';
        if (sh) sh.style.opacity = '';
      });
    }
    placeIndicator();
    onScroll();
  }

  /* ---------------------------------------------------------
     Header, pilha de seções e menu ativo
     --------------------------------------------------------- */
  var hdr = $('#nav');
  var menuLinks = $$('.menu a');
  var ind = $('.menu-ind');
  var current = null;
  var heroVisible = true;
  var ticking = false;

  function onScroll() {
    ticking = false;
    var y = window.scrollY;

    hdr.classList.toggle('is-solid', y > 30);

    if (stacked) {
      for (var i = 0; i < panels.length - 1; i++) {
        var next = panels[i + 1];
        var nt = tops[next.id] - y;
        var p = clamp((vh - nt) / vh, 0, 1);
        var inner = panels[i].querySelector('.panel-in');
        var sh = panels[i].querySelector('.shade');
        inner.style.transform = p > 0 ? 'translate3d(0,' + (-p * 70).toFixed(1) + 'px,0)' : '';
        sh.style.opacity = (p * 0.6).toFixed(3);
      }
    }

    // seção ativa = última cujo topo passou de 35% da tela (só na home)
    var active = sections.length ? sections[0].id : null;
    sections.forEach(function (s) { if (tops[s.id] <= y + vh * 0.35) active = s.id; });
    if (active && active !== current) {
      current = active;
      menuLinks.forEach(function (a) {
        if (a.getAttribute('href') === '#' + active) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
      placeIndicator();
    }

    heroVisible = y < vh * 0.6;
  }

  function placeIndicator() {
    if (!ind) return;
    var a = $('.menu a[aria-current="true"]');
    if (!a || !a.offsetWidth) { ind.classList.remove('on'); return; }
    ind.style.width = a.offsetWidth + 'px';
    ind.style.transform = 'translateX(' + (a.parentNode.offsetLeft) + 'px)';
    ind.classList.add('on');
  }

  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });

  var rT;
  window.addEventListener('resize', function () {
    clearTimeout(rT);
    rT = setTimeout(measure, 120);
  });
  if ('ResizeObserver' in window) {
    var roT;
    var ro = new ResizeObserver(function () { clearTimeout(roT); roT = setTimeout(measure, 120); });
    sections.forEach(function (s) { ro.observe(s); });
  }
  stackQ.addEventListener && stackQ.addEventListener('change', measure);

  /* ---------------------------------------------------------
     Links internos (#) — rolagem para a posição real
     --------------------------------------------------------- */
  function goTo(id, smooth) {
    var el = document.getElementById(id);
    if (!el) return;
    var top = id === 'inicio' ? 0 : (tops[id] != null ? tops[id] : el.getBoundingClientRect().top + window.scrollY);
    window.scrollTo({ top: top, behavior: smooth && !reduce ? 'smooth' : 'auto' });
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    var id = a.getAttribute('href').slice(1);
    if (!id || !document.getElementById(id)) return;
    e.preventDefault();
    closeMenu(false);
    goTo(id, true);
    if (history.replaceState) history.replaceState(null, '', '#' + id);
  });

  /* ---------------------------------------------------------
     Menu em tela cheia
     --------------------------------------------------------- */
  var mnav = $('#mob-nav');
  var hbg = $('#hbg');
  var mclose = $('#mnav-close');

  function openMenu() {
    mnav.inert = false;
    mnav.classList.add('open');
    hbg.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    setTimeout(function () { mclose.focus(); }, 50);
  }
  function closeMenu(returnFocus) {
    if (!mnav.classList.contains('open')) return;
    mnav.classList.remove('open');
    mnav.inert = true;
    hbg.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    if (returnFocus) hbg.focus();
  }
  hbg.addEventListener('click', openMenu);
  mclose.addEventListener('click', function () { closeMenu(true); });
  document.addEventListener('keydown', function (e) {
    if (!mnav.classList.contains('open')) return;
    if (e.key === 'Escape') { closeMenu(true); return; }
    if (e.key === 'Tab') {
      var f = $$('a, button', mnav);
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  /* ---------------------------------------------------------
     Revelação em sequência: rótulo → título → texto → botões → cards
     --------------------------------------------------------- */
  var groups = $$('[data-rs]');
  groups.forEach(function (g) {
    var k = 0;
    $$('[data-r], .ttl', g).forEach(function (el) {
      if (el.classList.contains('ttl')) {
        el.style.setProperty('--d', Math.min(k * 90, 700));
        var lines = $$('.ln > span', el);
        lines.forEach(function (l, i) { l.style.setProperty('--i', i); });
        k += lines.length;
      } else if (!el.style.getPropertyValue('--d')) {
        el.style.setProperty('--d', Math.min(k * 90, 900));
        k++;
      }
    });
  });

  var heroGroup = $('.hero-grid');
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        io.unobserve(e.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    groups.forEach(function (g) { if (g !== heroGroup) io.observe(g); });
    if (heroGroup) setTimeout(function () { heroGroup.classList.add('in'); }, 120);
  } else {
    groups.forEach(function (g) { g.classList.add('in'); });
  }

  /* ---------------------------------------------------------
     Contadores (uma única vez)
     --------------------------------------------------------- */
  var counters = $$('[data-count]');
  function runCounter(el) {
    var to = +el.getAttribute('data-count');
    var pre = el.getAttribute('data-prefix') || '';
    var padN = +el.getAttribute('data-pad') || 0;
    var t0 = performance.now(), dur = 1400;
    function fmt(v) { var s = '' + v; while (s.length < padN) s = '0' + s; return pre + s; }
    (function tick(now) {
      var p = clamp((now - t0) / dur, 0, 1);
      el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    })(t0);
  }
  if ('IntersectionObserver' in window && !reduce) {
    var cio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        cio.unobserve(e.target);
        runCounter(e.target);
      });
    }, { threshold: 0.6 });
    counters.forEach(function (c) { cio.observe(c); });
  }

  /* ---------------------------------------------------------
     Hero: troca de áreas (clique, setas, teclado, automático 6s)
     --------------------------------------------------------- */
  var tabs = $$('.hero-pills [role="tab"]');
  if (tabs.length) (function () {
  var descBox = $('#hero-panel');
  var descT = $('#hero-desc-t');
  var descP = $('#hero-desc-p');
  var cardA = $('#hero-card-a');
  var cur = $('#hero-cur');
  var tot = $('#hero-tot');
  var track = $('#hero-track');
  var bar = $('#hero-bar');
  var pauseBtn = $('#hero-pause');
  var DUR = 6000;
  var idx = 0, elapsed = 0, last = 0;
  var userPaused = reduce, hovering = false;
  var swapT;

  tot.textContent = pad2(tabs.length);

  function select(i, fromUser) {
    idx = (i + tabs.length) % tabs.length;
    var t = tabs[idx];
    tabs.forEach(function (b, j) {
      b.setAttribute('aria-selected', j === idx ? 'true' : 'false');
      b.tabIndex = j === idx ? 0 : -1;
    });
    descBox.setAttribute('aria-labelledby', t.id);
    descBox.setAttribute('aria-live', fromUser ? 'polite' : 'off');
    cur.textContent = pad2(idx + 1);
    track.style.transform = 'scaleX(' + ((idx + 1) / tabs.length) + ')';
    elapsed = 0;
    bar.style.transform = 'scaleX(0)';

    descBox.classList.add('out');
    cardA.classList.add('out');
    clearTimeout(swapT);
    swapT = setTimeout(function () {
      descT.textContent = t.getAttribute('data-title');
      descP.textContent = t.getAttribute('data-desc');
      cardA.textContent = t.textContent.trim();
      descBox.classList.remove('out');
      cardA.classList.remove('out');
    }, reduce ? 0 : 260);

    // no celular, mantém a pílula ativa visível
    var pills = t.parentNode;
    if (pills.scrollWidth > pills.clientWidth) {
      pills.scrollTo({ left: t.offsetLeft - 16, behavior: reduce ? 'auto' : 'smooth' });
    }
  }

  tabs.forEach(function (b, i) {
    b.addEventListener('click', function () { select(i, true); });
  });
  $('.hero-pills').addEventListener('keydown', function (e) {
    var k = e.key, n = null;
    if (k === 'ArrowRight' || k === 'ArrowDown') n = idx + 1;
    else if (k === 'ArrowLeft' || k === 'ArrowUp') n = idx - 1;
    else if (k === 'Home') n = 0;
    else if (k === 'End') n = tabs.length - 1;
    if (n === null) return;
    e.preventDefault();
    select(n, true);
    tabs[idx].focus();
  });
  $('#hero-prev').addEventListener('click', function () { select(idx - 1, true); });
  $('#hero-next').addEventListener('click', function () { select(idx + 1, true); });

  function setPaused(p) {
    userPaused = p;
    pauseBtn.setAttribute('aria-pressed', p ? 'true' : 'false');
    pauseBtn.setAttribute('aria-label', p ? 'Retomar troca automática' : 'Pausar troca automática');
    pauseBtn.querySelector('use').setAttribute('href', p ? '#i-play' : '#i-pause');
  }
  pauseBtn.addEventListener('click', function () { setPaused(!userPaused); });
  setPaused(userPaused);

  // pausa enquanto o usuário interage com os controles
  $$('.hero-side, .hero-pills, .hero-card').forEach(function (el) {
    el.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') hovering = true; });
    el.addEventListener('pointerleave', function () { hovering = false; });
    el.addEventListener('focusin', function () { hovering = true; });
    el.addEventListener('focusout', function () { hovering = false; });
  });

  function loop(now) {
    var dt = last ? now - last : 0;
    last = now;
    if (!userPaused && !hovering && heroVisible && !document.hidden) {
      elapsed += dt;
      bar.style.transform = 'scaleX(' + clamp(elapsed / DUR, 0, 1).toFixed(4) + ')';
      if (elapsed >= DUR) select(idx + 1, false);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  })();

  /* ---------------------------------------------------------
     Áreas: setas do carrossel no celular
     --------------------------------------------------------- */
  var list = $('#areas-list');
  function step(dir) {
    var li = list.querySelector('li');
    list.scrollBy({ left: dir * (li.offsetWidth + 14), behavior: reduce ? 'auto' : 'smooth' });
  }
  if (list) {
    $('#areas-prev').addEventListener('click', function () { step(-1); });
    $('#areas-next').addEventListener('click', function () { step(1); });
  }

  /* ---------------------------------------------------------
     Vídeo da logo: pausa fora da tela e com movimento reduzido
     --------------------------------------------------------- */
  var vid = $('.sobre-media video');
  if (vid) {
    if (reduce) { vid.removeAttribute('autoplay'); vid.pause(); }
    else if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (e.isIntersecting) { var pr = vid.play(); if (pr && pr.catch) pr.catch(function () {}); }
          else vid.pause();
        });
      }).observe(vid);
    }
  }

  /* ---------------------------------------------------------
     Inicialização
     --------------------------------------------------------- */
  measure();
  window.addEventListener('load', function () {
    measure();
    var id = location.hash.slice(1);
    if (id && document.getElementById(id)) goTo(id, false);
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
})();
