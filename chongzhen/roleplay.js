/* An ephemeral playthrough. Only the runtime decides which actions are legal.
   Keep a transcript of resolved dialogue, not the script's alternate lines. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const story = globalThis.PalaceStory;
  const game = globalThis.PalaceRuntime.create(story);
  const params = new URLSearchParams(location.search);
  const back = document.querySelector('.back');
  const requestedScene = params.get('return');
  const returnScene = /^(?:s[0-9]{2}[a-z]?)$/.test(requestedScene || '') ? requestedScene : 's18';
  const embedded = params.get('embedded') === '1' && window.parent !== window && /^https?:$/.test(location.protocol);
  if (/^https?:$/.test(location.protocol) && back?.getAttribute('href') === 'index.html') back.href = 'index.html?scene=' + encodeURIComponent(returnScene);
  function leave(event) {
    if (!embedded) return;
    event.preventDefault();
    window.parent.postMessage('storymap-roleplay-close',location.origin);
  }
  back?.addEventListener('click', leave);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && embedded && !$('folio').open && !event.defaultPrevented) leave(event);
  });
  const transcript = [];
  const folio = $('folio'), paper = $('folioBody');
  const portraits = {李邦华:'elder',李明睿:'minister',皇太子:'heir'};
  const number = n => new Intl.NumberFormat('zh-CN-u-nu-hanidec').format(n);
  function element(tag, value, cls) {
    const el = document.createElement(tag);
    if (value) el.textContent = value;
    if (cls) el.className = cls;
    return el;
  }
  function button(action, value, id) {
    const el = element('button', value);
    el.type = 'button';
    el.dataset.action = action;
    if (id) el.dataset.id = id;
    return el;
  }
  function portrait(name) {
    const outer = element('span', '', 'portrait');
    outer.setAttribute('aria-hidden','true');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg'), use = document.createElementNS(ns,'use');
    svg.setAttribute('viewBox','0 0 150 144');
    use.setAttribute('href','#' + (portraits[name] || 'official'));
    svg.append(use);
    outer.append(svg);
    return outer;
  }

  // A cue decorates the already resolved story. No timer advances or locks play.
  // Clear it when motion is disabled so re-enabling cannot re-play a stale cue.
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const motionButton = document.querySelector('[data-action="motion"]');
  let staticMode = false;
  function syncMotion() {
    delete document.body.dataset.cue;
    const reduced = staticMode || !!motion?.matches;
    document.body.toggleAttribute('data-static', reduced);
    if (motionButton) {
      motionButton.disabled = !!motion?.matches;
      motionButton.setAttribute('aria-pressed', String(reduced));
      motionButton.title = motion?.matches ? '已跟随系统减少动态效果' : (reduced ? '恢复动效' : '关闭动效');
    }
  }
  motion?.addEventListener?.('change', syncMotion);
  motionButton?.addEventListener('click', () => {
    staticMode = !staticMode;
    syncMotion();
  });
  syncMotion();

  function render(view, speaking = null, previous = null) {
    const {node, history, ending, talks, choices, talked} = view;
    const last = history.at(-1);
    const firstHearing = speaking && !previous.talked.includes(speaking.id);
    const sceneCue = ending ? 'ending' : last ? 'decision' : 'opening';
    const voiceCue = talked.length % 2 ? 'voiceA' : 'voiceB';
    const cue = speaking ? (firstHearing ? voiceCue : 'reread') : sceneCue;
    if (!document.body.hasAttribute('data-static')) document.body.dataset.cue = cue;
    document.body.dataset.scene = node.id;
    document.body.dataset.art = node.art || 'lantern';
    const seal = $('endingSeal');
    if (seal) {
      seal.textContent = ending ? node.seal || '' : '';
      seal.hidden = !seal.textContent;
    }
    document.body.dataset.map = node.mapState || 'debate';
    document.body.classList.toggle('ending',ending);
    $('sceneTitle').textContent = node.title;
    $('time').textContent = story.subtitle + ' · ' + (ending ? '本局终章' : '第' + number(history.length + 1) + '幕');
    $('cast').hidden = !talks.length;
    $('lastEffect').textContent = last?.effect || '';
    $('lastEffect').hidden = !last;
    $('storyText').textContent = node.text;
    $('speaker').textContent = speaking?.name || '';
    $('speech').textContent = speaking?.line || '';
    $('speaker').parentElement.hidden = !speaking;
    const left = node.talkLimit == null ? null : node.talkLimit - talked.length;
    $('talkHint').textContent = left === null ? '召谁问话？' :
      (left > 0 ? (talked.length ? '还可问' : '召谁问话？可问') + number(left) + '人' : '问话已毕 · 可重听');
    $('talks').replaceChildren(...talks.map(t => {
      const el = button('talk','',t.id);
      el.dataset.person = t.name;
      el.disabled = !t.enabled;
      el.setAttribute('aria-pressed',String(t.id === speaking?.id));
      const status = t.heard ? '重听' : t.enabled ? '召见' : '未及';
      el.append(portrait(t.name),element('strong',t.name),element('small',status));
      return el;
    }));
    $('prompt').textContent = ending ? '这一局，到此为止' : history.length ? '如何拟旨？' : '如何回话？';
    $('choices').replaceChildren(...choices.map(c => {
      const el = button('choose','',c.id);
      el.disabled = !c.enabled;
      if (document.body.dataset.cue && firstHearing && c.enabled &&
          previous.choices.some(old => old.id === c.id && !old.enabled)) el.dataset.arrived = '';
      el.append(element('span', c.label));
      if (!c.enabled) el.append(element('small',(left === 0 ? '本幕问话已毕 · ' : '') + (c.locked || '尚不可选')));
      return el;
    }));
    if (ending) {
      $('choices').append(button('restart','重回灯下'),button('review','回看这一局'),button('source','对照史实'),button('leave','回沙盘继续讲'));
    }
  }

  function open(title, ...contents) {
    $('folioTitle').textContent = title;
    paper.replaceChildren(...contents);
    folio.showModal();
    folio.scrollTop = 0;
  }

  function review(view) {
    const contents = [];
    for (const turn of transcript) {
      contents.push(element('h3',turn.title));
      for (const {name, line} of turn.lines) contents.push(element('p',name + '：' + line));
      if (turn.decision) contents.push(element('strong','你：' + turn.decision.label),element('p',turn.decision.effect));
    }
    if (view.ending) contents.push(element('h3', view.node.title),element('p',view.node.text));
    if (!transcript.length) contents.push(element('p','殿门未开。先选一人，听听他想对你说什么。'));
    open('本局回看',...contents);
  }
  function sources() {
    const links = [];
    for (const item of story.sources || []) {
      const link = element('a',item.title);
      if (!/^https:\/\//.test(item.url)) continue;
      link.href = item.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      links.push(link);
    }
    open('史书怎么记？',element('p',story.history),element('p',story.disclaimer,'note'),...links);
  }
  function current(view) {
    if (transcript.length === view.history.length) transcript.push({title:view.node.title,lines:[]});
    return transcript.at(-1);
  }
  function enter(view) {
    render(view);
    $('sceneTitle').focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  document.addEventListener('click', event => {
    const b = event.target.closest('button[data-action]');
    if (!b || b.disabled) return;
    const {action, id} = b.dataset;
    const view = game.view();
    if (action === 'talk') {
      const next = game.talk(id);
      const line = next.talks.find(t => t.id === id);
      if (!view.talked.includes(id)) current(view).lines.push(line);
      render(next, line, view);
      const active = $('talks').querySelector('[aria-pressed="true"]');
      active.focus({preventScroll:true});
      if ($('speech').getBoundingClientRect().bottom > innerHeight - 15) {
        $('speech').scrollIntoView({block:'nearest'});
      }
    } else if (action === 'choose') {
      const next = game.choose(id);
      current(view).decision = next.history.at(-1);
      enter(next);
    } else if (action === 'restart') {
      if (folio.open) folio.close();
      transcript.length = 0;
      enter(game.restart());
    } else if (action === 'reset') {
      open('重回灯下？',element('p','本局的对话与抉择将清空。'),button('restart','重新开始'));
    } else if (action === 'review') review(view);
    else if (action === 'source') sources();
    else if (action === 'leave') back.click();
    else if (action === 'city') {
      const map = story.map;
      const text = (map?.states?.[view.node.mapState] || map?.states?.debate)?.[id];
      if (text) open(map.places[id] + ' · 本局推演', element('p',text),
        element('p',map.disclaimer,'note'));
    }
  });
  for (const b of document.querySelectorAll('[data-action="city"]')) {
    const label = story.map?.places?.[b.dataset.id];
    b.hidden = !label;
    if (label) {
      const icon = b.querySelector('svg');
      b.replaceChildren(icon, document.createTextNode(label));
    }
  }
  $('storyTitle').textContent = story.title;
  $('disclaimer').textContent = story.disclaimer;
  render(game.view());
})();
