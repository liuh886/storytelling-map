/*
 * 战况板 — a documentary-style campaign board for 萨尔浒.
 *
 * Four Ming columns and the Jin main body, with a status that changes on the
 * same battle-step cues as the map. Text is limited to proper nouns already
 * present in SARHU_STEPS; no new narrative is authored here.
 */

const COLUMNS = [
  { road: '西', name: '杜松', steps: ['进', '覆没', '覆没', '覆没', '覆没', '覆没'] },
  { road: '北', name: '马林', steps: ['进', '进', '破', '破', '破', '破'] },
  { road: '东', name: '刘綎', steps: ['进', '进', '进', '覆没', '覆没', '覆没'] },
  { road: '南', name: '李如柏', steps: ['进', '进', '进', '进', '退', '退'] },
];

const JIN = ['待', '迎击', '迎击', '迎击', '收束', '胜'];

function statusClass(text) {
  if (text === '覆没' || text === '破') return 'is-lost';
  if (text === '退') return 'is-withdraw';
  if (text === '胜') return 'is-win';
  if (text === '迎击') return 'is-jin';
  return '';
}

export function createBattleBoard(host = document.body) {
  const root = document.createElement('section');
  root.className = 'battle-board';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <p class="bb-head"><span>萨尔浒</span><span class="bb-sub">五日 · 四路</span></p>
    <table class="bb-table">
      <thead><tr><th>路</th><th>主将</th><th>态势</th></tr></thead>
      <tbody></tbody>
    </table>
  `;
  const tbody = root.querySelector('tbody');

  const rows = COLUMNS.map((col) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="bb-road">${col.road}</td><td class="bb-name">${col.name}</td><td class="bb-status"></td>`;
    tbody.append(tr);
    return { col, cell: tr.querySelector('.bb-status') };
  });

  const jinTr = document.createElement('tr');
  jinTr.className = 'bb-jin';
  jinTr.innerHTML = '<td class="bb-road">—</td><td class="bb-name">八旗</td><td class="bb-status"></td>';
  tbody.append(jinTr);
  const jinCell = jinTr.querySelector('.bb-status');

  let step = 0;
  let visible = false;

  function render() {
    const s = Math.max(0, Math.min(5, step | 0));
    for (const row of rows) {
      const text = row.col.steps[s];
      row.cell.textContent = text;
      row.cell.className = `bb-status ${statusClass(text)}`;
    }
    const jt = JIN[s];
    jinCell.textContent = jt;
    jinCell.className = `bb-status ${statusClass(jt)}`;
    root.dataset.step = String(s);
  }

  function setStep(next) {
    step = next;
    render();
  }

  function show(on) {
    visible = !!on;
    root.classList.toggle('is-on', visible);
  }

  render();
  host.append(root);

  return {
    setStep,
    show,
    isVisible: () => visible,
    getStep: () => step,
    element: root,
  };
}
