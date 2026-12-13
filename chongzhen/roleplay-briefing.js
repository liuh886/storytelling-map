/* Deliberation is a read-only projection of the current playthrough.
   Never send a preview to PalaceRuntime or the historical map. */
(function (host) {
  'use strict';

  // Each question belongs to one proposal and one seat of government.
  // Don't reveal the next node, or the outcome of an unplayed choice.
  const proposals = {
    seal: ['密议', '闭门能暂避风声，门外的臣子却不知道你留不留。', '若只说给儿子听，留都凭什么认这道命令？'],
    open: ['廷议', '群臣能当面追问。倘若有人追究，谁护着第一个说话的人？', '两种主张都能摆上案头。留都最后该听谁的？'],
    listen: ['问心', '你也许能听到儿子的真话。殿外的人还得再等一等。', '儿子肯不肯去，和你肯不肯放权，是同一回事吗？'],
    commission: ['太子监国', '你仍守北京，却得容他不等你的回信就作主。', '开仓不必等回旨。若赈错了，谁来承担？'],
    assume: ['天子亲往', '你肯亲担去留。若你离开，京中谁来作主？', '留都只认一道旨意，京中的急务也得送来吗？'],
    remain: ['父子同留', '父子不必分离，往后的难处却也得在同一座城里担。', '不另立主事的人。若有急事，等得及北京的回信吗？'],
    defer: ['具名再议', '你能看清谁肯担责，也要再等一次廷议。', '旨意一日未定，留都就得再等一日。']
  };

  // Hints disclose the cost of spending an audience, never a person's words.
  function question(view) {
    if (!Number.isInteger(view.node.talkLimit)) return '';
    const left = view.node.talkLimit - view.talked.length;
    if (!['lamp','draft'].includes(view.node.id)) return left > 0 ? '还可问' + left + '人。' : '问话已毕。';
    if (!left) return '钟声已响。只能凭听到的话决断了。';
    if (view.node.id === 'draft') {
      if (!view.talked.length) return '只够问两人。问清授权要见李邦华和太子；问谁担责要见李明睿。';
      if (view.talked.includes('witness')) return '还可问一人。已不够同时向李邦华和太子问清授权。';
      return '还可问一人。见' + (view.talked.includes('authority') ? '太子' : '李邦华') +
        '可问清授权；见李明睿可问清谁担责。';
    }
    return !view.talked.length ? '只够问两人。先听密议、问廷议，还是问儿子的心事？' :
      '还可问一人。没召见的那个人，今夜就不能替你开口。';
  }

  function derive(view, story, {city, clue, plan} = {}) {
    const key = city === 'south' ? 'south' : 'north';
    const options = view.choices.filter(c => c.enabled && Object.hasOwn(proposals, c.id))
      .map(c => ({id:c.id, label:c.label, title:proposals[c.id][0], risk:proposals[c.id][key === 'north' ? 1 : 2]}));
    // Only resolved lines already heard in this playthrough. In particular, never
    // use story.nodes[].talks[].line: it can be a different variant.
    const clues = view.talked.map(id => view.talks.find(t => t.id === id && t.heard))
      .filter(Boolean).map(({id, name, line}) => ({id, name, line}));
    const states = story.map?.states;
    return {
      city:key, report:states?.[view.node.mapState]?.[key] ?? states?.debate?.[key] ?? '',
      options, proposal:options.find(o => o.id === plan) || options[0],
      clues, witness:clues.find(c => c.id === clue) || clues.at(-1),
      hint:view.ending ? '' : question(view),
      trace:view.history.map(({label, effect}) => ({label, effect}))
    };
  }

  function tag(name, css, text) {
    const el = document.createElement(name);
    if (css) el.className = css;
    if (text) el.textContent = text;
    return el;
  }

  // Two original skyline vignettes, not travel paths or historical reconstructions.
  function skyline(city) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('class','decision-map');
    svg.setAttribute('viewBox','0 0 90 38');
    svg.setAttribute('width','72');
    svg.setAttribute('height','30');
    svg.setAttribute('aria-hidden','true');
    const north = city === 'north';
    function ink(d, fill, stroke = 'none') {
      const path = document.createElementNS(ns,'path');
      path.setAttribute('d',d);
      path.setAttribute('fill',fill);
      path.setAttribute('stroke',stroke);
      path.setAttribute('stroke-linejoin','round');
      svg.append(path);
    }
    const color = 'currentColor';
    if (north) {
      ink('M2 31H88M9 34H81M17 37H73M6 18Q13 14 20 17M68 12Q74 9 84 12','none', color);
      ink('M45 1Q40 8 24 9L28 12H62L66 9Q50 8 45 1M31 13H59V16H31ZM24 15Q29 19 66 15L61 19H29ZM28 20H62V23H28ZM4 23H9V20H13V23H17V20H21V23H69V20H73V23H77V20H81V23H86V31H60V29A3 3 0 0 0 54 29V31H49V28A4 4 0 0 0 41 28V31H36V29A3 3 0 0 0 30 29V31H4Z',color);
    } else {
      ink('M1 30Q12 26 20 30T38 30T56 30T74 30T89 30M13 34Q20 31 28 34T44 34T60 34T76 34M24 37H66M3 16Q13 10 21 13M52 10Q65 6 71 10','none',color);
      ink('M35 1V5L25 9H32V12L23 15H31V18L20 21H30V26H42V21H51L41 18V15H49L40 12V9H46L37 5V1ZM5 27Q9 25 14 19Q22 25 28 26ZM43 27Q53 24 62 15Q70 22 74 20L78 18L88 27Z', color);
    }
    return svg;
  }

  function cities(story, select) {
    const row = tag('div','board-cities');
    row.setAttribute('role','group');
    row.setAttribute('aria-label','两京推演');
    for (const id of ['north','south']) {
      const button = tag('button');
      button.type = 'button';
      button.dataset.city = id;
      button.append(skyline(id),tag('strong','',story.map.places[id]));
      if (select) button.addEventListener('click', () => select(id));
      else {
        button.dataset.action = 'city';
        button.dataset.id = id;
        button.setAttribute('aria-haspopup','dialog');
      }
      row.append(button);
    }
    return row;
  }

  function mountMini(container, story) {
    container.replaceChildren(cities(story),tag('small','board-caption','两京推演'));
  }

  function render(container, view, story, {city} = {}) {
    const selection = {city};
    const row = cities(story,id => { selection.city = id; refresh(); });
    const report = tag('p','board-report');
    report.setAttribute('aria-live','polite');
    const model = derive(view, story, selection);
    container.classList.add('decision-board');
    container.replaceChildren(row,report);
    const quote = tag('p','board-note');
    const comparison = tag('p','board-note');
    function section(css, heading, items, key, label, note) {
      const group = tag('div',css);
      group.append(tag('h3','',heading));
      const buttons = tag('div','board-clues');
      for (const item of items) {
        const button = tag('button','',item[label]);
        button.type = 'button';
        button.dataset[key] = item.id;
        button.addEventListener('click', () => { selection[key] = item.id; refresh(); });
        buttons.append(button);
      }
      note.setAttribute('aria-live','polite');
      group.append(buttons,note);
      container.append(group);
      return buttons;
    }
    const witnesses = model.clues.length && section('decision-ledger','已听之言',model.clues,'clue','name',quote);
    if (model.hint) container.append(tag('p','board-hint',model.hint));
    const plans = model.options.length && section('board-options','试议得失 · 不作决断',model.options,'plan','title',comparison);
    if (model.trace.length) {
      const list = tag('ol','board-trace');
      for (const step of model.trace) {
        const line = tag('li');
        line.append(tag('strong','',step.label),tag('p','',step.effect));
        list.append(line);
      }
      container.append(tag('h3','','本局已决'),list);
    }
    container.append(tag('small','board-caption',story.map.disclaimer));
    function mark(group,key,id) {
      for (const button of group.children) button.setAttribute('aria-pressed', String(button.dataset[key] === id));
    }
    function refresh() {
      const current = derive(view, story, selection);
      const cityName = story.map.places[current.city];
      mark(row,'city',current.city);
      report.textContent = current.report ? cityName + ' · ' + current.report : cityName;
      if (witnesses) {
        mark(witnesses,'clue',current.witness.id);
        quote.textContent = current.witness.name + '：“' + current.witness.line + '”';
      }
      if (plans) {
        mark(plans,'plan',current.proposal.id);
        comparison.textContent = current.proposal.label + '。若从' + cityName + '看：' + current.proposal.risk;
      }
    }
    refresh();
  }

  const api = Object.freeze({ derive, mountMini, render });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.PalaceBriefing = api;
})(globalThis);
