// Site search: loads /search.json (the full text of every post) and searches it in the browser.
// Ignores accents and capitals, and matches from the start of a word ("lovecr" finds "Lovecraft").
(function () {
  var list = document.getElementById('search-results');
  var query = (new URLSearchParams(window.location.search).get('query') || '').trim();
  if (!list || !query) return;

  var box = document.getElementById('search-box');
  if (box) box.value = query;

  // Lowercase, strip accents, treat final sigma as sigma. Keeps the text the same
  // length, so a position in the folded text is the same position in the original.
  var cache = {};
  function foldChar(c) {
    if (!(c in cache)) {
      var f = c.normalize('NFD').charAt(0).toLowerCase().charAt(0);
      cache[c] = f === 'ς' ? 'σ' : f;
    }
    return cache[c];
  }
  function fold(s) { return s.replace(/[^\x00-\x7f]/g, foldChar).toLowerCase(); }

  // Turn leftovers such as &amp; into normal characters.
  var decoder = document.createElement('textarea');
  function clean(s) {
    s = s || '';
    if (s.indexOf('&') !== -1) { decoder.innerHTML = s; s = decoder.value; }
    return s.normalize('NFC');
  }

  var letter = /[\p{L}\p{N}]/u;
  // Positions where a term occurs, at the start of a word unless anywhere is true.
  function find(text, term, anywhere) {
    var found = [], i = -1;
    while ((i = text.indexOf(term, i + 1)) !== -1) {
      if (anywhere || i === 0 || !letter.test(text.charAt(i - 1))) found.push(i);
    }
    return found;
  }

  // Drop common Greek endings from longer words, so βιβλίο also finds βιβλία.
  function stem(term) {
    var s = term.replace(/(ουσ|εισ|εων|οσ|ου|οι|ων|ασ|εσ|ησ|α|η|ο|ι|ε|υ|ω)$/, '');
    return s.length >= 4 ? s : term;
  }

  // "quoted phrases" stay together; everything else is split into words.
  var terms = (fold(query.normalize('NFC')).match(/"[^"]+"|[^\s"]+/g) || [])
    .map(function (t) { return t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); })
    .filter(Boolean);

  function search(posts, anywhere) {
    var results = [];
    posts.forEach(function (p) {
      var score = 0, hits = [];
      var all = terms.every(function (term) {
        var best = 0;
        [term, stem(term)].forEach(function (t, loose) {
          if (loose && t === term) return;
          var inTitle = find(p.fTitle, t, anywhere).length;
          var inLabels = find(p.fLabels, t, anywhere).length;
          var inText = find(p.fText, t, anywhere);
          var s = (inTitle ? 20 : 0) + (inLabels ? 8 : 0) + Math.min(inText.length, 10);
          best += loose ? s / 10 : s;
          inText.forEach(function (at) { hits.push({ at: at, len: t.length }); });
        });
        score += best;
        return best > 0;
      });
      if (all) results.push({ post: p, score: score, hits: hits });
    });
    return results.sort(function (a, b) {
      return b.score - a.score || (a.post.date < b.post.date ? 1 : -1);
    });
  }

  // A stretch of text around the first match, with the matches highlighted.
  function snippet(result) {
    var p = document.createElement('p');
    p.className = 'text-black mb-2';
    var text = result.post.text;
    if (!result.hits.length) {
      p.textContent = result.post.excerpt || text.slice(0, 300) + '…';
      return p;
    }
    var hits = result.hits.sort(function (a, b) { return a.at - b.at || b.len - a.len; });
    var start = Math.max(0, hits[0].at - 120);
    if (start > 0) start = text.indexOf(' ', start) + 1;
    if (start > hits[0].at) start = hits[0].at;
    var end = Math.min(text.length, start + 350);
    var pos = start;
    if (start > 0) p.append('… ');
    hits.forEach(function (h) {
      if (h.at < pos || h.at + h.len > end) return;
      p.append(text.slice(pos, h.at));
      var mark = document.createElement('mark');
      mark.textContent = text.slice(h.at, h.at + h.len);
      p.append(mark);
      pos = h.at + h.len;
    });
    p.append(text.slice(pos, end) + (end < text.length ? '…' : ''));
    return p;
  }

  function message(text) {
    var li = document.createElement('li');
    li.className = 'mb-4';
    li.textContent = text;
    list.append(li);
  }

  function show(results) {
    list.textContent = '';
    if (!results.length) return message('No results found for "' + query + '"');
    message(results.length + (results.length === 1 ? ' result' : ' results') + ' for "' + query + '"');
    results.forEach(function (r) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.className = 'font-bold hover:text-teal-400 hover:underline visited:text-purple-700';
      a.href = r.post.url;
      a.textContent = r.post.title;
      li.append(a, snippet(r));
      list.append(li);
    });
  }

  message('Searching…');
  fetch('/search.json')
    .then(function (response) {
      if (!response.ok) throw new Error(response.status);
      return response.json();
    })
    .then(function (posts) {
      posts.forEach(function (p) {
        p.title = clean(p.title);
        p.excerpt = clean(p.excerpt);
        p.text = clean(p.content);
        p.fTitle = fold(p.title);
        p.fLabels = fold(p.categories + ' ' + p.tags + ' ' + p.excerpt);
        p.fText = fold(p.text);
      });
      var results = terms.length ? search(posts, false) : [];
      // Nothing at the start of a word? Try the middle of words too.
      if (!results.length && terms.length) results = search(posts, true);
      show(results);
    })
    .catch(function (error) {
      console.error(error);
      list.textContent = '';
      message('The search could not be loaded. Please try again.');
    });
})();
