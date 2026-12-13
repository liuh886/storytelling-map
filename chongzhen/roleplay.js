/* View controller. Story decisions belong to the runtime; local progress belongs to the profile. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const story = globalThis.PalaceStory;
  const profile = globalThis.PalaceProfile.create(story);
  const {game, transcript, speaking: restoredLine} = profile.restore();
  const cinema = globalThis.PalaceCinema;
  const board = $('decisionBoard');
  let playing = false;
  let speaking = restoredLine;
  let sound = profile.prefs.sound;
  const params = new URLSearchParams(location.search);
  const back = document.querySelector('.back');
  const requestedScene = params.get('return');
  const returnScene = /^(?:s[0-9]{2}[a-z]?)$/.test(requestedScene || '') ? requestedScene : 's18';
  const embedded = params.get('embedded') === '1' && window.parent !== window && /^https?:$/.test(location.protocol);
  if (/^https?:$/.test(location.protocol) && back?.getAttribute('href') === 'index.html') back.href = 'index.html?scene=' + encodeURIComponent(returnScene);
  function leave(event) {
    cinema?.silence();
    if (!embedded) return;
    event.preventDefault();
    window.parent.postMessage('storymap-roleplay-close',location.origin);
  }
  back?.addEventListener('click', leave);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && embedded && !$('folio').open && !event.defaultPrevented) leave(event);
  });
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
  let staticMode = profile.prefs.staticMode;
  function syncMotion() {
    delete document.body.dataset.cue;
    const reduced = staticMode || !!motion?.matches;
    document.body.toggleAttribute('data-static', reduced);
    const control = paper.querySelector('[data-action="motion"]');
    if (control) {
      control.disabled = !!motion?.matches;
      control.setAttribute('aria-pressed', String(reduced));
      control.textContent = motion?.matches ? '已跟随系统减少动效' : reduced ? '静态画面：开' : '静态画面：关';
    }
  }
  motion?.addEventListener?.('change', syncMotion);
  syncMotion();

  function render(view, speaking = null, previous = null) {
    const {node, history, ending, talks, choices, talked} = view;
    const last = history.at(-1);
    const firstHearing = speaking && previous && !previous.talked.includes(speaking.id);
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
    if (!folio.open) cinema?.play('page');
    $('folioTitle').textContent = title;
    paper.replaceChildren(...contents);
    if (!folio.open) folio.showModal();
    else folio.querySelector('form button').focus({preventScroll:true});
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
  function enter(view, line = null) {
    speaking = line;
    render(view, line);
    $('sceneTitle').focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  function begin(restart) {
    if (folio.open) folio.close();
    if (restart) {
      transcript.length = 0;
      speaking = null;
      profile.save(game.restart());
    }
    playing = true;
    $('premiere').hidden = true;
    $('playStage').hidden = false;
    $('playFooter').hidden = false;
    document.body.dataset.screen = 'play';
    if (profile.prefs.sound && !setSound(true)) profile.setPrefs({sound:false});
    enter(game.view(), speaking);
    cinema?.play(game.view().ending ? 'ending' : 'opening');
  }
  function setSound(enabled) {
    sound = enabled ? !!cinema?.setSound(true) : false;
    if (!enabled) cinema?.setSound(false);
    return sound;
  }
  function settings() {
    const soundControl = button('sound','');
    const motionControl = button('motion','');
    open('声画设置',element('p','声音默认关闭。开启后，入场、翻页、问话和落印会有短声效。'),
      soundControl, motionControl, button('source','查看史实依据'));
    updateSoundControl();
    syncMotion();
  }
  function updateSoundControl(message) {
    const control = paper.querySelector('[data-action="sound"]');
    if (!control) return;
    control.textContent = message || (sound ? '声效：开' : '声效：关');
    control.setAttribute('aria-pressed', String(sound));
  }
  function chronicle() {
    const endings = Object.entries(story.nodes).filter(([, node]) => node.ending);
    const list = element('ol','','chronicle-list');
    for (const [id] of endings) {
      const variants = profile.journal.map((entry, index) => ({entry,index})).filter(row=>row.entry.id===id);
      const item = element('li');
      item.dataset.unlocked = String(!!variants.length);
      if (variants.length) {
        variants.forEach(({entry,index}, i)=>{
          const label = variants.length > 1 ? entry.title + ' · 结局异文 ' + (i + 1) : entry.title;
          item.append(button('archive',label,String(index)));
        });
      } else item.append(element('span','尚未解锁'));
      list.append(item);
    }
    open('两京结局卷',element('p','已见 ' + profile.endings.length + ' / ' + endings.length + ' 种结局。' +
      (profile.persistent ? '卷宗保存在本浏览器。' : '当前浏览器无法跨次保留卷宗。')),list);
  }
  function archive(id) {
    const entry = profile.journal[Number(id)];
    if (!entry) return;
    const items = entry.history.flatMap(h=>[element('h3',h.label), element('p',h.effect)]);
    open(entry.title,element('p',entry.text),...items,button('chronicle','返回结局卷'));
    paper.lastElementChild.focus();
  }
  document.addEventListener('click', event => {
    const b = event.target.closest('button[data-action]');
    if (!b || b.disabled) return;
    const {action, id} = b.dataset;
    const view = game.view();
    if (action === 'talk' && playing) {
      const next = game.talk(id);
      const line = next.talks.find(t => t.id === id);
      const first = !view.talked.includes(id);
      if (first) current(view).lines.push(line);
      speaking = line;
      profile.save(next,line);
      render(next, line, view);
      cinema?.play(first ? 'voice' : 'reread', line.name);
      const active = $('talks').querySelector('[aria-pressed="true"]');
      active.focus({preventScroll:true});
      if ($('speech').getBoundingClientRect().bottom > innerHeight - 15) {
        $('speech').scrollIntoView({block:'nearest'});
      }
    } else if (action === 'choose' && playing) {
      const next = game.choose(id);
      current(view).decision = next.history.at(-1);
      profile.save(next);
      enter(next);
      cinema?.play(next.ending ? 'ending' : 'decision');
    } else if (action === 'start') {
      if (profile.hasSave && !view.ending) open('另开一局？',element('p','此操作会覆盖当前进度，已解锁的结局会保留。'),button('restart','另开一局'));
      else begin(true);
    } else if (action === 'continue') begin(false);
    else if (action === 'restart') begin(true);
    else if (action === 'reset') open('重回灯下？',element('p','本局的对话与抉择将清空，已解锁的结局会保留。'),button('restart','重新开始'));
    else if (action === 'review') review(view);
    else if (action === 'source') sources();
    else if (action === 'leave') back.click();
    else if (action === 'settings') settings();
    else if (action === 'chronicle') chronicle();
    else if (action === 'archive') archive(id);
    else if (action === 'sound') {
      const enabled = sound || profile.prefs.sound ? false : true;
      const active = setSound(enabled);
      profile.setPrefs({sound:active});
      updateSoundControl(enabled && !active ? '此环境无法播放声效' : '');
      if (active) cinema?.play('page');
    } else if (action === 'motion') {
      staticMode = !staticMode;
      profile.setPrefs({staticMode});
      syncMotion();
    } else if (action === 'city') {
      if (!playing || !Object.hasOwn(story.map.places,id)) return;
      const details = element('section','','decision-board');
      globalThis.PalaceBriefing.render(details, view, story, {city:id});
      open('北京与南京 · 本局推演', details);
    }
  });
  globalThis.PalaceBriefing.mountMini(board,story);
  $('storyTitle').textContent = story.title;
  $('disclaimer').textContent = story.disclaimer;
  document.body.dataset.screen = 'premiere';
  document.body.dataset.art = 'lantern';
  $('continueGame').hidden = !profile.hasSave;
  if (game.view().ending) $('continueGame').textContent = '回看上局结局';
})();
