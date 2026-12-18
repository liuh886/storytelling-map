/*
 * HUD shell per ART_DIRECTION §5. Paper slips on the silk, no cards, no
 * glass, no shadows. The timeline is weight-proportional; the subtitle text
 * is the first sentence of the chapter's frozen `veil` string.
 *
 * Auto-hide is a three-state machine (active / idle / cinema) with the exact
 * timings from §5.5; there is no playback clock in this slice, so the
 * "paused" 4000ms idle delay is used.
 */

const SHOT_LABELS = ['全景', '远景', '中景', '近景', '特写'];
const SPEED_LABELS = ['缓', '中', '疾'];
const EASE_SILK = 'cubic-bezier(.22,.61,.21,1)';
const EASE_STAMP = 'cubic-bezier(.20,.90,.30,1.08)';
const REDUCED =
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function firstSentence(text) {
  const i = text.indexOf('。');
  return i >= 0 ? text.slice(0, i + 1) : text;
}

function speedLevel(speed) {
  if (/快|加速/.test(speed)) return 2;
  if (/慢/.test(speed)) return 0;
  return 1;
}

export function createHud({
  chapters,
  timeline,
  sealTexts,
  onSelectChapter,
  onSelectShot,
  onTogglePlay = () => {},
  onToggleMute = () => {},
  onBeforeOpenLegend = () => {},
}) {
  const hud = document.getElementById('hud');
  const seal = document.getElementById('seal');
  const playBtn = document.getElementById('play');
  const muteBtn = document.getElementById('mute');
  const sealGrid = seal.querySelector('.seal-grid');
  const sealChars = Array.from(sealGrid.children);
  const tiqianTitle = document.getElementById('tiqian-title');
  const tiqianKicker = document.getElementById('tiqian-kicker');
  const chapterMobile = document.getElementById('chapter-mobile');
  const closeChapter = document.getElementById('close-chapter');
  const shotsNav = document.getElementById('shots');
  const shotUnderline = shotsNav.querySelector('.shot-underline');
  const speedEl = document.getElementById('speed');
  const speedSegs = Array.from(speedEl.querySelectorAll('.speed-segs i'));
  const speedValue = document.getElementById('speed-value');
  const legend = document.getElementById('legend');
  const legendToggle = document.getElementById('legend-toggle');
  const legendSheet = document.getElementById('legend-sheet');
  const legendBackdrop = document.getElementById('legend-backdrop');
  const legendClose = document.getElementById('legend-close');
  const subtitleText = document.getElementById('subtitle-text');
  const timelineNav = document.getElementById('timeline');
  const track = document.getElementById('timeline-track');
  const playhead = document.getElementById('timeline-playhead');
  const timelineYear = document.getElementById('timeline-year');
  const source = document.getElementById('source');

  let currentChapter = 0;
  let currentShot = 0;
  let cinema = false;
  let transitioning = false;
  let transitionToken = 0;
  let idleTimer = 0;
  let forceTimer = 0;
  let legendOpen = false;
  let playing = false;

  /* ---------- shot controls ---------- */
  const shotButtons = SHOT_LABELS.map((label, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', label);

    const text = document.createElement('span');
    text.className = 'shot-label';
    text.textContent = label;
    const dot = document.createElement('span');
    dot.className = 'shot-dot';
    dot.setAttribute('aria-hidden', 'true');

    button.append(text, dot);
    button.addEventListener('click', () => onSelectShot(index));
    shotsNav.append(button);
    return button;
  });

  /* ---------- timeline ---------- */
  const timelineButtons = timeline.map((entry, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tl-seg';
    button.style.flexGrow = String(entry.weight);
    button.setAttribute('aria-label', `${chapters[index].title}，${entry.yearLabel}`);

    const name = document.createElement('span');
    name.className = 'tl-name';
    name.textContent = entry.shortName;
    const year = document.createElement('span');
    year.className = 'tl-year';
    year.textContent = entry.yearLabel;

    button.append(name, year);
    button.addEventListener('click', () => onSelectChapter(index));
    track.append(button);
    return button;
  });
  track.append(playhead);

  /* ---------- layout helpers ---------- */
  function positionUnderline() {
    const button = shotButtons[currentShot];
    if (!button) return;
    const navRect = shotsNav.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    shotUnderline.style.width = `${rect.width}px`;
    shotUnderline.style.transform = `translateX(${rect.left - navRect.left}px)`;
  }

  function positionPlayhead() {
    const button = timelineButtons[currentChapter];
    if (!button) return;
    const trackRect = track.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    playhead.style.transform = `translateX(${rect.left - trackRect.left}px)`;
  }

  function positionUi() {
    requestAnimationFrame(() => {
      positionUnderline();
      positionPlayhead();
    });
  }

  /* ---------- state machine ---------- */
  function scheduleIdle(delay = playing ? 2400 : 4000) {
    clearTimeout(idleTimer);
    if (cinema || transitioning) return;
    idleTimer = setTimeout(() => {
      if (!cinema && !transitioning) hud.classList.add('is-idle');
    }, delay);
  }

  function keepActive() {
    if (cinema) return;
    hud.classList.remove('is-idle');
    scheduleIdle();
  }

  function forceActive(ms) {
    if (cinema) return;
    hud.classList.remove('is-idle');
    clearTimeout(idleTimer);
    clearTimeout(forceTimer);
    forceTimer = setTimeout(() => scheduleIdle(), ms);
  }

  function setCinema(on) {
    cinema = on;
    hud.classList.toggle('is-cinema', on);
    if (on) {
      clearTimeout(idleTimer);
      clearTimeout(forceTimer);
      hud.classList.remove('is-idle');
    } else {
      hud.classList.remove('is-cinema');
      keepActive();
    }
  }

  function setTransitioning(on) {
    transitioning = on;
    if (on) {
      transitionToken += 1;
      clearTimeout(idleTimer);
      clearTimeout(forceTimer);
      hud.classList.remove('is-idle');
      hud.classList.add('is-transitioning');
      return;
    }
    const token = transitionToken + 1;
    transitionToken = token;
    setTimeout(() => {
      if (token !== transitionToken) return;
      transitioning = false;
      hud.classList.remove('is-transitioning');
      scheduleIdle();
    }, 300);
  }

  /* ---------- chapters ---------- */
  function setChapter(index, opts = {}) {
    currentChapter = (index + chapters.length) % chapters.length;
    const chapter = chapters[currentChapter];
    const sealText = sealTexts[currentChapter] || chapter.title;
    const chars = sealText.slice(0, 4).split('');
    sealChars.forEach((el, i) => {
      el.textContent = chars[i] || '';
    });
    seal.setAttribute('aria-label', `章节印：${chars.join('')} · ${chapter.title}`);
    seal.title = chapter.title;
    document.title = `v5 活舆图 · ${chapter.title}`;

    tiqianTitle.textContent = chapter.title;
    tiqianKicker.textContent = chapter.kicker;
    chapterMobile.textContent = chapter.title;
    closeChapter.textContent = chapter.title;

    subtitleText.textContent = firstSentence(chapter.veil);

    const level = speedLevel(chapter.speed);
    speedSegs.forEach((seg, i) => seg.classList.toggle('is-on', i === level));
    speedValue.textContent = SPEED_LABELS[level];
    speedEl.setAttribute('aria-label', `时流：${SPEED_LABELS[level]}`);

    timelineButtons.forEach((button, i) => {
      const active = i === currentChapter;
      button.setAttribute('aria-current', active ? 'true' : 'false');
    });
    timelineYear.textContent = timeline[currentChapter].yearLabel;

    positionUi();
    forceActive(1800);

    if (opts.animate !== false) {
      if (!REDUCED) {
        seal.animate(
          [
            { transform: 'scale(1.08)', opacity: 0.65 },
            { transform: 'scale(1)', opacity: 1 },
          ],
          { duration: 220, easing: EASE_STAMP }
        );
      }
      subtitleText.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: REDUCED ? 120 : 240, easing: EASE_SILK, fill: 'both' }
      );
    }
  }

  /*
   * Cue-driven subtitle. The director shows narrative paragraphs one at a time;
   * the strings are frozen data and may contain <b> emphasis, so this is innerHTML
   * for our own content only (never user input).
   */
  function setSubtitle(html, opts = {}) {
    if (html == null) return;
    subtitleText.innerHTML = String(html);
    if (opts.animate === false) return;
    subtitleText.animate(
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: REDUCED ? 120 : 240, easing: EASE_SILK, fill: 'both' }
    );
  }

  function setShot(index, opts = {}) {
    currentShot = index;
    shotButtons.forEach((button, i) => {
      button.setAttribute('aria-pressed', i === index ? 'true' : 'false');
    });
    hud.classList.toggle('is-close', index >= 3);
    positionUi();
    if (opts.keepActive !== false) keepActive();
  }

  function setPlaying(on) {
    playing = !!on;
    playBtn.classList.toggle('is-playing', playing);
    playBtn.setAttribute('aria-label', playing ? '暂停' : '播放');
    playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    keepActive();
  }

  function setMuted(on) {
    muteBtn.classList.toggle('is-muted', !!on);
    muteBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    muteBtn.setAttribute('aria-label', on ? '取消静音' : '静音');
    keepActive();
  }

  /* Continuous film progress (0..1) along the weight-proportional track. */
  function setProgress(fraction) {
    const f = Math.max(0, Math.min(1, fraction));
    const width = track.getBoundingClientRect().width;
    if (!width) return;
    playhead.style.transform = `translateX(${f * width}px)`;
  }

  function setReady() {
    hud.classList.add('is-ready');
    scheduleIdle(4000);
  }

  /* ---------- legend (mobile sheet) ---------- */
  function openLegend() {
    if (legendOpen) return;
    onBeforeOpenLegend();
    legendOpen = true;
    legendSheet.hidden = false;
    legendToggle.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
      legendSheet.classList.add('is-open');
      legendClose.focus();
    });
    keepActive();
  }

  function closeLegend() {
    if (!legendOpen) return;
    legendOpen = false;
    legendSheet.classList.remove('is-open');
    legendToggle.setAttribute('aria-expanded', 'false');
    setTimeout(() => {
      if (!legendOpen) legendSheet.hidden = true;
    }, 180);
    legendToggle.focus();
  }

  playBtn.addEventListener('click', () => onTogglePlay());
  muteBtn.addEventListener('click', () => onToggleMute());

  legendToggle.addEventListener('click', () => {
    if (legendOpen) closeLegend();
    else openLegend();
  });
  legendBackdrop.addEventListener('click', closeLegend);
  legendClose.addEventListener('click', closeLegend);

  /* ---------- hover keeps the chrome awake ---------- */
  [seal, shotsNav, speedEl, legend, legendToggle, timelineNav].forEach((el) => {
    el.addEventListener('pointerenter', () => {
      clearTimeout(idleTimer);
      if (!cinema) hud.classList.remove('is-idle');
    });
    el.addEventListener('pointerleave', () => scheduleIdle());
  });

  seal.addEventListener('click', () => {
    if (cinema) setCinema(false);
  });

  window.addEventListener('resize', positionUi);

  return {
    setChapter,
    setSubtitle,
    setShot,
    setReady,
    setPlaying,
    setMuted,
    setProgress,
    setTransitioning,
    setCinema,
    isCinema: () => cinema,
    isLegendOpen: () => legendOpen,
    closeLegend,
    keepActive,
    positionUi,
    getChapter: () => currentChapter,
    getShot: () => currentShot,
    source,
    legend,
  };
}
