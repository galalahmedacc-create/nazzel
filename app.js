/* نزّل — legal media downloader */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms || 8); } catch (e) {} }
  function toast(t) {
    var el = $('#toast'); el.textContent = t; el.hidden = false;
    clearTimeout(el._t); el._t = setTimeout(function () { el.hidden = true; }, 2400);
  }
  function fmtBytes(n) {
    if (!n || n < 0) return '';
    var u = ['بايت', 'كيلو', 'ميجا', 'جيجا'], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n : n.toFixed(n < 10 ? 1 : 0)) + ' ' + u[i];
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- tabs ---------- */
  var tabs = $$('.seg-btn');
  tabs.forEach(function (b) {
    b.addEventListener('click', function () {
      buzz(8);
      tabs.forEach(function (x) {
        var on = x === b;
        x.classList.toggle('is-on', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $('#pane-link').hidden = b.dataset.tab !== 'link';
      $('#pane-archive').hidden = b.dataset.tab !== 'archive';
      if (b.dataset.tab === 'archive' && !state.loaded) loadCurated();
    });
  });

  /* ---------- direct link download ---------- */
  var urlEl = $('#url'), goBtn = $('#gobtn'), msgEl = $('#msg'), progEl = $('#prog'),
      barEl = $('#bar'), pctEl = $('#pct'), bytesEl = $('#bytes'), openBtn = $('#openbtn');

  var MEDIA = /\.(mp4|m4v|mov|webm|mkv|avi|mp3|m4a|aac|ogg|opus|wav|flac|jpg|jpeg|png|webp|gif|pdf|zip)$/i;

  function showMsg(text, ok) {
    msgEl.textContent = text;
    msgEl.classList.toggle('ok', !!ok);
    msgEl.hidden = false;
  }
  function clearMsg() { msgEl.hidden = true; msgEl.textContent = ''; openBtn.hidden = true; }

  function parseUrl(raw) {
    raw = (raw || '').trim();
    if (!raw) return { err: 'اللينك فاضي. الصق لينك الملف الأول.' };
    if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw.replace(/^\/+/, '');
    var u;
    try { u = new URL(raw); } catch (e) { return { err: 'اللينك مش مكتوب صح.' }; }
    if (!/^https?:$/.test(u.protocol)) return { err: 'لازم يكون لينك ويب عادي (http أو https).' };
    return { url: u };
  }

  function nameFromUrl(u) {
    var seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    return seg || 'download';
  }
  function nameFromDisposition(h) {
    if (!h) return '';
    var m = /filename\*=UTF-8''([^;]+)/i.exec(h) || /filename="?([^";]+)"?/i.exec(h);
    return m ? decodeURIComponent(m[1]) : '';
  }
  function saveBlob(blob, name) {
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 6000);
  }
  function guessExt(ctype) {
    var map = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a',
      'audio/aac': '.aac', 'audio/ogg': '.ogg', 'image/jpeg': '.jpg', 'image/png': '.png',
      'application/pdf': '.pdf', 'application/zip': '.zip' };
    return map[(ctype || '').split(';')[0].trim()] || '';
  }

  async function downloadDirect(u) {
    clearMsg();
    progEl.hidden = false; barEl.style.width = '0%'; pctEl.textContent = '0%'; bytesEl.textContent = '';
    goBtn.disabled = true; goBtn.textContent = 'بيحمّل…';

    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, 40000);

    try {
      var res = await fetch(u.href, { mode: 'cors', credentials: 'omit', signal: ctrl.signal });
      clearTimeout(t);

      if (!res.ok) {
        progEl.hidden = true; openBtn.href = u.href; openBtn.hidden = false;
        showMsg('الموقع رد بخطأ ' + res.status + '. يمكن الملف مش موجود أو اللينك اتغير.');
        return;
      }
      var ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (ctype.indexOf('text/html') === 0) {
        progEl.hidden = true; openBtn.href = u.href; openBtn.hidden = false;
        showMsg('اللينك ده صفحة ويب مش ملف. افتح الصفحة وخذ لينك الملف نفسه.');
        return;
      }

      var total = parseInt(res.headers.get('content-length') || '0', 10) || 0;
      var name = nameFromDisposition(res.headers.get('content-disposition')) || nameFromUrl(u);
      if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += guessExt(ctype);

      var reader = res.body && res.body.getReader ? res.body.getReader() : null;
      var got = 0;

      if (!reader) {
        var buf = await res.arrayBuffer(); got = buf.byteLength;
        saveBlob(new Blob([buf], { type: ctype || 'application/octet-stream' }), name);
        barEl.style.width = '100%'; pctEl.textContent = '100%'; bytesEl.textContent = fmtBytes(got);
        showMsg('تم التنزيل: ' + name, true); buzz(18); return;
      }

      var chunks = [];
      while (true) {
        var step = await reader.read();
        if (step.done) break;
        chunks.push(step.value); got += step.value.length;
        if (total) {
          var p = Math.min(99, Math.round((got / total) * 100));
          barEl.style.width = p + '%'; pctEl.textContent = p + '%';
        } else { pctEl.textContent = '…'; }
        bytesEl.textContent = fmtBytes(got) + (total ? ' / ' + fmtBytes(total) : '');
      }
      barEl.style.width = '100%'; pctEl.textContent = '100%';
      saveBlob(new Blob(chunks, { type: ctype || 'application/octet-stream' }), name);
      showMsg('تم التنزيل: ' + name, true); buzz(18);
    } catch (e) {
      clearTimeout(t);
      progEl.hidden = true; openBtn.href = u.href; openBtn.hidden = false;
      var aborted = e && e.name === 'AbortError';
      showMsg(aborted
        ? 'الموقع خد وقت طويل ومردّش. جرّب تاني، أو افتحه في المتصفح.'
        : 'الموقع مش بيسمح للمتصفح يقرا الملف ده (حماية CORS). التطبيق مش بيلف عليها. دوس «افتح في المتصفح» — لو الملف فيديو هيتفتح في المشغّل، ومن ⋮ اختار تنزيل.');
    } finally {
      goBtn.disabled = false; goBtn.textContent = 'حمّل الملف';
    }
  }

  goBtn.addEventListener('click', function () {
    buzz(8);
    var p = parseUrl(urlEl.value);
    if (p.err) { showMsg(p.err); return; }
    downloadDirect(p.url);
  });

  $('#pastebtn').addEventListener('click', async function () {
    buzz(8);
    try {
      var t = await navigator.clipboard.readText();
      if (t) { urlEl.value = t.trim(); clearMsg(); toast('اتلصق'); }
      else toast('الحافظة فاضية');
    } catch (e) { urlEl.focus(); toast('الصق بإيدك من الكيبورد'); }
  });
  $('#clearbtn').addEventListener('click', function () { buzz(8); urlEl.value = ''; clearMsg(); progEl.hidden = true; urlEl.focus(); });

  /* ---------- archive ---------- */
  var ARCH = 'https://archive.org';
  var LIC = '(licenseurl:(*publicdomain*) OR licenseurl:(*creativecommons*))';
  var FILMCOLL = '(collection:(feature_films) OR collection:(feature_films_unsorted) OR collection:(moviesandfilms) OR collection:(classic_movies) OR collection:(silent_films) OR collection:(film_noir) OR collection:(animationandcartoons) OR collection:(short_films) OR collection:(culturalandacademicfilms) OR collection:(documentaryfilms))';

  var state = { loaded: false, cat: 'eg', films: [], cache: {} };
  var listEl = $('#list'), qEl = $('#q');

  function licLabel(u) {
    if (!u) return { text: 'أرشيف', cls: '' };
    if (/publicdomain|mark/i.test(u)) return { text: 'ملكية عامة', cls: '' };
    if (/creativecommons|by-nc|by-sa|by\//i.test(u)) return { text: 'CC', cls: 'cc' };
    return { text: 'مرخّص', cls: '' };
  }

  function thumbEl(f) {
    var img = document.createElement('img');
    img.className = 'thumb'; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.src = f.thumb || (ARCH + '/services/img/' + encodeURIComponent(f.id));
    img.addEventListener('error', function () {
      var d = document.createElement('div');
      d.className = 'thumb ph';
      d.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 5v14M17 5v14M3 9h4M17 9h4M3 15h4M17 15h4"/></svg>';
      img.replaceWith(d);
    });
    return img;
  }

  function filmCard(f, onClick) {
    var b = document.createElement('button');
    b.className = 'item'; b.type = 'button';
    var l = licLabel(f.lic);
    b.appendChild(thumbEl(f));
    var body = document.createElement('div');
    body.className = 'itembody';
    body.innerHTML =
      '<p class="itemtitle">' + esc(f.title) + '</p>' +
      '<div class="meta">' +
        (f.year ? '<span>' + esc(String(f.year)) + '</span>' : '') +
        '<span class="badge ' + l.cls + '">' + l.text + '</span>' +
        (f.size ? '<span>' + fmtBytes(f.size) + '</span>' : '') +
      '</div>';
    b.appendChild(body);
    b.addEventListener('click', function () { buzz(8); onClick(f); });
    return b;
  }

  function skeletons(n) {
    listEl.innerHTML = '';
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div'); d.className = 'skel'; listEl.appendChild(d);
    }
  }

  async function loadCurated() {
    state.loaded = true;
    skeletons(3);
    try {
      var r = await fetch('films.json', { cache: 'force-cache' });
      var data = await r.json();
      state.films = data.films || [];
      renderCurated();
    } catch (e) {
      listEl.innerHTML = '<div class="empty">مش قادر أحمّل القايمة. اتأكد من النت وجرّب تاني.</div>';
    }
  }

  function renderCurated() {
    var arr = state.cat === 'all' ? state.films.slice() : state.films.filter(function (f) { return f.cat === state.cat; });
    listEl.innerHTML = '';
    if (!arr.length) {
      listEl.innerHTML = '<div class="empty">مفيش حاجة في القسم ده دلوقتي.</div>';
      return;
    }
    arr.forEach(function (f) { listEl.appendChild(filmCard(f, openFilm)); });
  }

  async function archSearch(query, rows) {
    var params = new URLSearchParams();
    params.set('q', query);
    ['identifier', 'title', 'year', 'licenseurl', 'downloads'].forEach(function (f) { params.append('fl[]', f); });
    params.append('sort[]', 'downloads desc');
    params.set('rows', String(rows || 40));
    params.set('page', '1');
    params.set('output', 'json');
    var r = await fetch(ARCH + '/advancedsearch.php?' + params.toString(), { mode: 'cors' });
    if (!r.ok) throw new Error('http ' + r.status);
    var j = await r.json();
    return (j.response && j.response.docs) || [];
  }

  async function search(q) {
    skeletons(4);
    var terms = q.replace(/["():\[\]\\\/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    var fields = '(title:(' + terms + ') OR subject:(' + terms + ') OR creator:(' + terms + '))';
    var docs = [];
    try {
      docs = await archSearch('mediatype:movies AND ' + LIC + ' AND ' + FILMCOLL + ' AND ' + fields, 40);
      if (docs.length < 4) {
        var wide = await archSearch('mediatype:movies AND ' + LIC + ' AND ' + fields, 30);
        var seen = {};
        docs.forEach(function (d) { seen[d.identifier] = 1; });
        wide.forEach(function (d) { if (!seen[d.identifier]) { seen[d.identifier] = 1; docs.push(d); } });
      }
    } catch (e) {
      listEl.innerHTML = '<div class="empty">مش قادر أوصل لأرشيف الإنترنت. اتأكد من النت وجرّب تاني.</div>';
      return;
    }
    listEl.innerHTML = '';
    if (!docs.length) {
      listEl.innerHTML = '<div class="empty">مفيش نتايج مرخّصة بكلمة «' + esc(terms) + '».<br>جرّب كلمة بالإنجليزي، أو اختار من التصنيفات فوق.</div>';
      return;
    }
    docs.forEach(function (d) {
      listEl.appendChild(filmCard({
        id: d.identifier, title: d.title || d.identifier, year: d.year,
        lic: d.licenseurl, thumb: ARCH + '/services/img/' + encodeURIComponent(d.identifier)
      }, openFilm));
    });
  }

  /* ---------- sheet ---------- */
  var sheet = $('#sheet'), panel = $('#panel'), scrim = $('#scrim');
  function closeSheet() { sheet.hidden = true; panel.innerHTML = ''; document.body.style.overflow = ''; }
  scrim.addEventListener('click', closeSheet);

  function stripDesc(d) {
    if (!d) return '';
    d = String(Array.isArray(d) ? d.join(' ') : d).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return d.length > 320 ? d.slice(0, 320).replace(/\s+\S*$/, '') + '…' : d;
  }

  async function openFilm(f) {
    sheet.hidden = false; document.body.style.overflow = 'hidden';
    var l = licLabel(f.lic);
    panel.innerHTML =
      '<div class="grab"></div>' +
      '<div class="sheethead">' +
        '<div class="poster" id="poster"></div>' +
        '<div class="headtext">' +
          '<h2>' + esc(f.title) + '</h2>' +
          '<p class="sub">' + (f.year ? esc(String(f.year)) + ' · ' : '') + l.text + '</p>' +
          '<p class="sub2">أرشيف الإنترنت</p>' +
        '</div>' +
      '</div>' +
      '<p class="desc" id="desc">' + (f.desc ? esc(f.desc) : '') + '</p>' +
      '<div class="files" id="files"><div class="skel" style="height:62px"></div><div class="skel" style="height:62px"></div></div>' +
      '<a class="linkout" target="_blank" rel="noopener" href="' + ARCH + '/details/' + encodeURIComponent(f.id) + '">صفحة الفيلم على الأرشيف</a>' +
      '<div class="warn">زرار التنزيل بيفتح الملف في المتصفح. لو فيديو، هيتفتح في المشغّل — دوس ⋮ واختار «تنزيل». أرشيف الإنترنت مش بيسمح للمواقع تقرا ملفاته مباشرة، فده أقصى اللي المتصفح يقدر يعمله.</div>';

    var poster = $('#poster');
    var img = thumbEl(f); img.classList.add('posterimg');
    poster.appendChild(img);

    var box = $('#files');
    try {
      var meta = state.cache[f.id];
      if (!meta) {
        var r = await fetch(ARCH + '/metadata/' + encodeURIComponent(f.id), { mode: 'cors' });
        meta = await r.json();
        state.cache[f.id] = meta;
      }
      var m = meta.metadata || {};
      var d = stripDesc(m.description);
      if (d && !f.desc) $('#desc').textContent = d;

      var prio = function (n) { var e = (n.split('.').pop() || '').toLowerCase();
        return e === 'mp4' || e === 'm4v' ? 0 : (e === 'webm' ? 1 : 2); };
      var files = (meta.files || []).filter(function (x) {
        return /\.(mp4|m4v|ogv|webm)$/i.test(x.name || '') && parseInt(x.size || 0, 10) > 5 * 1024 * 1024;
      }).map(function (x) { return { name: x.name, size: parseInt(x.size, 10) }; })
        .sort(function (a, b) { return prio(a.name) - prio(b.name) || a.size - b.size; });

      box.innerHTML = '';
      if (!files.length) { box.innerHTML = '<div class="empty">الفيلم ده مش متاح كملف فيديو.</div>'; return; }

      var uniq = [], seen = {};
      files.forEach(function (x) { var k = Math.round(x.size / 1048576); if (!seen[k]) { seen[k] = 1; uniq.push(x); } });
      uniq = uniq.slice(0, 3);

      uniq.forEach(function (file, i) {
        var label = uniq.length === 1 ? 'الملف' : (i === 0 ? 'نسخة خفيفة' : (i === uniq.length - 1 ? 'أعلى جودة' : 'نسخة متوسطة'));
        var row = document.createElement('div');
        row.className = 'file';
        row.innerHTML = '<div class="fileinfo"><b>' + label + '</b><span>' + fmtBytes(file.size) + ' · ' + esc(file.name.split('.').pop().toUpperCase()) + '</span></div>';
        var b = document.createElement('button');
        b.className = 'dl'; b.type = 'button'; b.textContent = 'تنزيل';
        b.addEventListener('click', function () {
          buzz(10);
          var href = ARCH + '/download/' + encodeURIComponent(f.id) + '/' + file.name.split('/').map(encodeURIComponent).join('/');
          window.open(href, '_blank', 'noopener');
        });
        row.appendChild(b);
        box.appendChild(row);
      });
    } catch (e) {
      box.innerHTML = '<div class="empty">مش قادر أجيب تفاصيل الفيلم دلوقتي.</div>';
    }
  }

  /* ---------- chips ---------- */
  $$('#chips .chip').forEach(function (c) {
    c.addEventListener('click', function () {
      buzz(8);
      $$('#chips .chip').forEach(function (x) { x.classList.toggle('is-on', x === c); });
      state.cat = c.dataset.cat;
      qEl.value = '';
      if (!state.films.length) loadCurated(); else renderCurated();
    });
  });

  var qt;
  qEl.addEventListener('input', function () {
    clearTimeout(qt);
    var v = qEl.value.trim();
    qt = setTimeout(function () {
      if (v.length >= 2) search(v); else renderCurated();
    }, 420);
  });
  qEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); qEl.blur(); if (qEl.value.trim()) search(qEl.value.trim()); }
  });

  /* ---------- install ---------- */
  var deferred = null, installBtn = $('#installbtn');
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferred = e; installBtn.hidden = false;
  });
  installBtn.addEventListener('click', async function () {
    if (!deferred) return;
    deferred.prompt();
    try { await deferred.userChoice; } catch (e) {}
    deferred = null; installBtn.hidden = true;
  });
  window.addEventListener('appinstalled', function () { installBtn.hidden = true; toast('اتثبّت على الشاشة'); });

  /* ---------- service worker ---------- */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
