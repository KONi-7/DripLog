import {
  COUNTDOWN_MS,
  DEFAULT_RECIPES,
  RECIPE_LIMITS,
  getBrewFrame,
  getBrewStages,
  getRecipeTotals,
  makeId,
  readRecipes,
  readSelectedId,
  saveRecipes,
  saveSelectedId,
} from './brew.js';

const iconPaths = {
  check: '<path d="m5 12 4 4L19 6"/>',
  cup: '<path d="M4 8h14v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm14 1h2a2 2 0 0 1 0 4h-2M3 21h16M8 5c2-1.5-1.5-2 0-3m4 3c2-1.5-1.5-2 0-3"/>',
  leaf: '<path d="M6 18c2 1.5 5.5 2 8.5 0 4-2.6 4.5-7.3 5.5-13-5.5 1-10.4 1.6-13 5.5-1.7 2.6-1.7 5.3-1 7.5Zm0 0-2 2m2-2 7-7"/>',
  ice: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="m9 14 5-5m-2 6 3-3"/>',
  bean: '<path d="M18.6 5.4c-3-3-8-2.4-11.8 1.4s-4.4 8.8-1.4 11.8c3 3 8 2.4 11.8-1.4s4.4-8.8 1.4-11.8ZM8 20c-1.5-5 3.8-6 6.4-8.5C16.2 9.7 16.9 7.6 16 4"/>',
  drop: '<path d="M12 3c2 3.3 6 7.2 6 11a6 6 0 0 1-12 0c0-3.8 4-7.7 6-11Z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  play: '<path d="M8 5.5v13l11-6.5L8 5.5Z" fill="currentColor" stroke-linejoin="round"/>',
  edit: '<path d="m14.5 6.5 3 3M5 19l3.8-.8 9.8-9.8a2.1 2.1 0 0 0-3-3l-9.8 9.8L5 19Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  back: '<path d="m10 6-6 6 6 6m-6-6h15"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="2.4"/>',
  reset: '<path d="M4 11a8 8 0 1 1 2 6m-2-6V5m0 6h6"/>',
  trash: '<path d="M4 6h16M9 6V4h6v2m3 0-1 14H7L6 6m4 4v6m4-6v6"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
}

const $ = (id) => document.getElementById(id);
const dashboard = $('dashboard-view');
const timerView = $('timer-view');
const editor = $('recipe-editor');
const recipeList = $('recipe-list');
const toast = $('toast');
const colors = ['clay', 'sage', 'coffee'];
const numberFormat = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 });
const { nameLength, descriptionLength, gramsMin, gramsMax, waterMax, secondsMax, poursMax } = RECIPE_LIMITS;

let recipes = readRecipes();
let selectedId = readSelectedId();
let editingId = null;
let toastTimeout;
let run;
let animationFrame;
let backgroundTimeout;
let wakeLock;
let audio;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = String(seconds % 60).padStart(2, '0');
  return `${minutes}:${remainder}`;
}

function describeDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes ? `${minutes}分` : ''}${remainder || !minutes ? `${remainder}秒` : ''}`;
}

function formatWater(water) {
  return `${numberFormat.format(water)} mL`;
}

function formatGrams(grams) {
  return `${numberFormat.format(grams)} g`;
}

function selectedRecipe() {
  return recipes.find((recipe) => recipe.id === selectedId) ?? recipes[0];
}

function announce(message) {
  $('announcement').textContent = message;
}

function showToast(message) {
  clearTimeout(toastTimeout);
  toast.textContent = message;
  toast.hidden = false;
  announce(message);
  toastTimeout = setTimeout(() => { toast.hidden = true; }, 4200);
}

function heroMetric(symbol, value, label) {
  return `<span class="hero-metric">${icon(symbol)}<span><strong>${value}</strong><small>${label}</small></span></span>`;
}

function stageRow(stage, index) {
  return `<li class="stage-row" data-stage-index="${index}">
    <span class="stage-marker" aria-hidden="true">${stage.kind === 'bloom' ? icon('drop') : stage.label.replace(/\D/g, '')}</span>
    <span class="stage-details"><strong>${stage.label}</strong><small>${formatDuration(stage.startSeconds)} 開始 · ${describeDuration(stage.seconds)}</small></span>
    <span class="stage-water">${formatWater(stage.water)}</span>
  </li>`;
}

function renderSelectedRecipe() {
  const recipe = selectedRecipe();
  if (!recipe) {
    $('hero-content').innerHTML = `<h2>最初のレシピを作成</h2>
      <button class="button button-primary hero-start" type="button" data-action="new">${icon('plus')}新規レシピ</button>`;
    $('stage-list').innerHTML = '<li class="stage-empty">レシピを選択すると表示されます。</li>';
    $('total-time').textContent = '—';
    return;
  }

  const totals = getRecipeTotals(recipe);
  $('hero-content').innerHTML = `<span class="hero-kicker">${icon('check')}選択中のレシピ</span>
    <h2>${escapeHtml(recipe.name)}</h2>
    ${recipe.description ? `<p>${escapeHtml(recipe.description)}</p>` : ''}
    <div class="hero-metrics">
      ${heroMetric('bean', formatGrams(recipe.grams), 'コーヒー粉')}
      ${heroMetric('drop', formatWater(totals.water), '総湯量')}
      ${heroMetric('clock', formatDuration(totals.seconds), '抽出時間')}
    </div>
    <button class="button button-primary hero-start" type="button" data-action="start">${icon('play')}抽出を始める</button>`;
  $('total-time').textContent = formatDuration(totals.seconds);
  $('stage-list').innerHTML = getBrewStages(recipe).map(stageRow).join('');
}

function recipeCard(recipe) {
  const totals = getRecipeTotals(recipe);
  const id = escapeHtml(recipe.id);
  const name = escapeHtml(recipe.name);
  const selected = selectedRecipe()?.id === recipe.id;
  const symbol = { clay: 'cup', sage: 'leaf', coffee: 'ice' }[recipe.color];

  return `<article class="recipe-card${selected ? ' is-selected' : ''}">
    <div class="recipe-card-top">
      <span class="recipe-icon" data-color="${recipe.color}" aria-hidden="true">${icon(symbol)}</span>
      <button class="icon-button recipe-edit" type="button" data-action="edit" data-id="${id}" aria-label="${name}を編集">${icon('edit')}</button>
    </div>
    <h3 class="recipe-card-title"><button class="recipe-select" type="button" data-action="select" data-id="${id}" aria-pressed="${selected}">${name}</button></h3>
    <p class="recipe-card-description">${escapeHtml(recipe.description)}</p>
    <div class="recipe-card-metrics">
      <span>${icon('bean')}${formatGrams(recipe.grams)}</span>
      <span>${icon('drop')}${formatWater(totals.water)}</span>
      <span>${icon('clock')}${formatDuration(totals.seconds)}</span>
    </div>
  </article>`;
}

function renderDashboard() {
  renderSelectedRecipe();
  $('recipe-count').textContent = `${recipes.length} 件`;
  recipeList.innerHTML = recipes.length ? recipes.map(recipeCard).join('') : '<p>保存したレシピがここに並びます。</p>';
}

function selectRecipe(id, fromPointer) {
  const recipe = recipes.find((item) => item.id === id);
  if (!recipe) return;

  selectedId = id;
  renderSelectedRecipe();
  for (const button of recipeList.querySelectorAll('.recipe-select')) {
    const selected = button.dataset.id === id;
    button.setAttribute('aria-pressed', selected);
    button.closest('.recipe-card').classList.toggle('is-selected', selected);
  }
  if (saveSelectedId(undefined, id)) announce(`${recipe.name}を選択しました。`);
  else showToast('選択したレシピを端末に保存できませんでした。');

  const startButton = $('hero-content').querySelector('[data-action="start"]');
  if (fromPointer && startButton.getBoundingClientRect().bottom < 0) {
    $('hero').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
}

function numberField({ label, name, value, unit, min, max, step = 1 }) {
  return `<label class="form-field">
    <span>${label}<span class="visually-hidden">（${unit}）</span></span>
    <span class="form-unit">
      <input type="number" name="${name}" value="${value}" min="${min}" max="${max}" step="${step}" inputmode="${step === 1 ? 'numeric' : 'decimal'}" required>
      <span aria-hidden="true">${unit}</span>
    </span>
  </label>`;
}

function pourRow(pour) {
  return `<div class="pour-row" data-pour-id="${escapeHtml(pour.id)}">
    <div class="editor-section-heading"><h3 class="pour-index"></h3><button class="icon-button" type="button" data-action="remove-pour">${icon('minus')}</button></div>
    <div class="form-grid">
      ${numberField({ label: '湯量', name: 'pourWater', value: pour.water, unit: 'mL', min: 1, max: waterMax })}
      ${numberField({ label: '抽出時間', name: 'pourSeconds', value: pour.seconds, unit: '秒', min: 1, max: secondsMax })}
    </div>
  </div>`;
}

function refreshPourControls() {
  const rows = editor.querySelectorAll('.pour-row');
  rows.forEach((row, index) => {
    const label = `第${index + 1}投`;
    row.querySelector('.pour-index').textContent = label;
    const removeButton = row.querySelector('[data-action="remove-pour"]');
    removeButton.disabled = rows.length === 1;
    removeButton.setAttribute('aria-label', `${label}を削除`);
  });
  editor.querySelector('[data-action="add-pour"]').disabled = rows.length >= poursMax;
}

function openEditor(recipe) {
  const source = recipe ?? { ...DEFAULT_RECIPES[0], name: '', description: '' };
  editingId = recipe?.id ?? null;
  editor.innerHTML = `<form class="editor-shell" id="recipe-form" novalidate>
    <div class="editor-heading">
      <h2 id="editor-title">${recipe ? 'レシピを編集' : '新規レシピ'}</h2>
      <button class="icon-button" type="button" data-action="close-editor" aria-label="閉じる">${icon('close')}</button>
    </div>
    <div class="editor-body">
      <label class="form-field">
        <span>レシピ名</span>
        <input type="text" name="name" value="${escapeHtml(source.name)}" maxlength="${nameLength}" placeholder="例　V60 朝のブレンド" required autofocus>
      </label>
      <label class="form-field">
        <span>メモ <small>任意</small></span>
        <textarea name="description" rows="2" maxlength="${descriptionLength}" placeholder="挽き目、湯温、味わいなど">${escapeHtml(source.description)}</textarea>
      </label>
      <div class="editor-section">
        <div class="editor-section-heading"><h3>粉量と蒸らし</h3></div>
        ${numberField({ label: 'コーヒー粉', name: 'grams', value: source.grams, unit: 'g', min: gramsMin, max: gramsMax, step: 0.1 })}
        <div class="form-grid">
          ${numberField({ label: '蒸らしの湯量', name: 'bloomWater', value: source.bloomWater, unit: 'mL', min: 0, max: waterMax })}
          ${numberField({ label: '蒸らし時間', name: 'bloomSeconds', value: source.bloomSeconds, unit: '秒', min: 0, max: secondsMax })}
        </div>
        <p>蒸らしを省く場合は、湯量と時間の両方に 0 を入力してください。</p>
      </div>
      <div class="editor-section">
        <div class="editor-section-heading">
          <h3>注湯ステップ</h3>
          <button class="button button-secondary" type="button" data-action="add-pour">${icon('plus')}追加</button>
        </div>
        <div class="pour-list">${source.pours.map(pourRow).join('')}</div>
      </div>
      <div class="editor-section delete-confirmation" id="delete-confirmation" hidden>
        <strong>このレシピを削除しますか？</strong>
        <div class="timer-controls">
          <button class="button button-secondary" type="button" data-action="cancel-delete">キャンセル</button>
          <button class="button button-primary" type="button" data-action="confirm-delete">削除する</button>
        </div>
      </div>
    </div>
    <div class="editor-footer">
      <p class="editor-error" id="editor-error" role="alert" hidden></p>
      ${recipe ? `<button class="button button-quiet" type="button" data-action="delete">${icon('trash')}削除</button>` : '<span></span>'}
      <button class="button button-primary" type="submit">レシピを保存</button>
    </div>
  </form>`;
  refreshPourControls();
  editor.showModal();
}

function addPour() {
  const list = editor.querySelector('.pour-list');
  if (list.children.length >= poursMax) return;
  const previous = list.lastElementChild;
  list.insertAdjacentHTML('beforeend', pourRow({
    id: makeId(),
    water: previous.querySelector('[name="pourWater"]').valueAsNumber || 70,
    seconds: previous.querySelector('[name="pourSeconds"]').valueAsNumber || 40,
  }));
  refreshPourControls();
  list.lastElementChild.querySelector('input').focus();
}

function removePour(button) {
  const row = button.closest('.pour-row');
  const otherRow = row.nextElementSibling ?? row.previousElementSibling;
  if (!otherRow) return;
  row.remove();
  refreshPourControls();
  otherRow.querySelector('input').focus();
}

function setEditorError(message, input) {
  const error = $('editor-error');
  editor.querySelector('[aria-invalid="true"]')?.removeAttribute('aria-invalid');
  error.textContent = message;
  error.hidden = !message;
  if (input) {
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }
}

function saveEditor(form) {
  const fields = form.elements;
  const name = fields.namedItem('name').value.trim();
  if (!name) {
    setEditorError('レシピ名を入力してください。', fields.namedItem('name'));
    return;
  }

  for (const input of form.querySelectorAll('[type="number"]')) {
    if (input.validity.valid) continue;
    const field = input.closest('.form-field').firstElementChild.firstChild.textContent;
    const unit = input.nextElementSibling.textContent;
    const precision = input.step === '1' ? '整数' : '小数第1位まで';
    setEditorError(`${field}は ${input.min}〜${input.max} ${unit}の範囲で、${precision}で入力してください。`, input);
    return;
  }

  const bloomWater = fields.namedItem('bloomWater').valueAsNumber;
  const bloomSeconds = fields.namedItem('bloomSeconds').valueAsNumber;
  if ((bloomWater === 0) !== (bloomSeconds === 0)) {
    const missing = bloomWater === 0 ? 'bloomWater' : 'bloomSeconds';
    setEditorError('蒸らしの湯量と時間は、両方に入力するか、両方を 0 にしてください。', fields.namedItem(missing));
    return;
  }

  const original = recipes.find((recipe) => recipe.id === editingId);
  const recipe = {
    id: original?.id ?? makeId(),
    name,
    description: fields.namedItem('description').value.trim(),
    grams: fields.namedItem('grams').valueAsNumber,
    bloomWater,
    bloomSeconds,
    pours: Array.from(form.querySelectorAll('.pour-row'), (row) => ({
      id: row.dataset.pourId,
      water: row.querySelector('[name="pourWater"]').valueAsNumber,
      seconds: row.querySelector('[name="pourSeconds"]').valueAsNumber,
    })),
    color: original?.color ?? colors[recipes.length % colors.length],
  };

  recipes = original ? recipes.map((item) => item.id === recipe.id ? recipe : item) : [...recipes, recipe];
  selectedId = recipe.id;
  persistRecipes('レシピを保存しました。');
}

function persistRecipes(message) {
  const saved = saveRecipes(undefined, recipes);
  if (saved) saveSelectedId(undefined, selectedId);
  editor.close();
  renderDashboard();
  $('hero-content').querySelector('button')?.focus({ preventScroll: true });
  showToast(saved ? message : '端末に保存できませんでした。この画面を開いている間は使用できます。');
}

function confirmDelete(show) {
  const confirmation = $('delete-confirmation');
  confirmation.hidden = !show;
  if (show) confirmation.querySelector('[data-action="cancel-delete"]').focus();
  else editor.querySelector('[data-action="delete"]').focus();
}

function deleteRecipe() {
  if (!recipes.some((recipe) => recipe.id === editingId)) return;
  recipes = recipes.filter((recipe) => recipe.id !== editingId);
  selectedId = selectedRecipe()?.id ?? null;
  persistRecipes('レシピを削除しました。');
}

function renderTimerView(recipe, stages) {
  const totals = getRecipeTotals(recipe);
  timerView.innerHTML = `<div class="timer-shell">
    <div class="timer-heading">
      <button class="button button-quiet timer-back" type="button" data-action="exit">${icon('back')}レシピへ戻る</button>
      <p class="timer-kicker">抽出タイマー</p>
      <h1 id="timer-title" tabindex="-1">${escapeHtml(recipe.name)}</h1>
    </div>
    <div class="timer-layout">
      <div class="timer-main">
        <div class="timer-ring">
          <svg viewBox="0 0 240 240" fill="none" aria-hidden="true">
            <circle cx="120" cy="120" r="111" stroke="#f1e3d8" stroke-width="9"/>
            <circle id="timer-ring-fill" cx="120" cy="120" r="111" stroke="var(--accent)" stroke-width="9" stroke-linecap="round" stroke-dasharray="100" stroke-dashoffset="100" pathLength="100" transform="rotate(-90 120 120)"/>
          </svg>
          <div class="timer-ring-inner">
            <span class="timer-clock" id="timer-clock" role="timer" aria-labelledby="timer-clock-label"></span>
            <span class="timer-clock-label" id="timer-clock-label"></span>
          </div>
        </div>
        <div class="timer-action">
          <h2 id="timer-action-title"></h2>
          <p id="timer-action-detail"></p>
        </div>
        <div class="timer-controls">
          <button class="button button-primary" id="timer-pause" type="button" data-action="pause">${icon('pause')}一時停止</button>
          <button class="button button-secondary" id="timer-reset" type="button" data-action="reset">${icon('reset')}最初から</button>
        </div>
      </div>
      <div class="timer-sidebar">
        <h2>抽出ステップ</h2>
        <ol class="timer-stages">${stages.map(stageRow).join('')}</ol>
        <progress class="timer-progress" id="timer-progress" value="0" max="100" aria-label="抽出全体の進捗"></progress>
        <p class="timer-elapsed">経過 <span id="timer-elapsed">0:00</span> / ${formatDuration(totals.seconds)}</p>
      </div>
    </div>
  </div>`;
  return {
    clock: $('timer-clock'), label: $('timer-clock-label'), ring: $('timer-ring-fill'),
    title: $('timer-action-title'), detail: $('timer-action-detail'),
    elapsed: $('timer-elapsed'), progress: $('timer-progress'), pause: $('timer-pause'),
    reset: $('timer-reset'), stages: timerView.querySelectorAll('.stage-row'),
  };
}

function prepareAudio() {
  try {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    audio ??= new Audio();
    if (audio.state !== 'running') void audio.resume().catch(() => {});
  } catch {
    // The visual guide remains available on devices without audio access.
  }
}

function cue(phase) {
  if (audio?.state === 'running') {
    const notes = { countdown: [620], brewing: [740, 980], complete: [740, 980, 1240] }[phase];
    notes.forEach((frequency, index) => {
      const start = audio.currentTime + index * 0.11;
      const oscillator = audio.createOscillator();
      const volume = audio.createGain();
      oscillator.frequency.value = frequency;
      volume.gain.setValueAtTime(0.001, start);
      volume.gain.exponentialRampToValueAtTime(0.08, start + 0.025);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      oscillator.connect(volume).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.15);
    });
  }
  if (phase !== 'countdown') navigator.vibrate?.(phase === 'complete' ? [100, 60, 150] : 105);
}

function releaseWakeLock() {
  const lock = wakeLock;
  wakeLock = undefined;
  if (lock && !lock.released) void lock.release().catch(() => {});
}

async function requestWakeLock() {
  if (!run || run.startedAt === null || run.wakePending || wakeLock || document.hidden || !navigator.wakeLock) return;
  const target = run;
  target.wakePending = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (run !== target || target.startedAt === null || document.hidden) {
      await lock.release();
      return;
    }
    wakeLock = lock;
    lock.addEventListener('release', () => {
      if (wakeLock === lock) wakeLock = undefined;
    });
  } catch {
    // Some browsers and power settings deny screen wake lock.
  } finally {
    target.wakePending = false;
  }
}

function stopTimerUpdates() {
  cancelAnimationFrame(animationFrame);
  clearTimeout(backgroundTimeout);
}

function elapsedTime(now) {
  return run.accumulated + (run.startedAt === null ? 0 : Math.max(0, now - run.startedAt));
}

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function renderTimerStatus(frame) {
  const { elements } = run;
  const paused = run.startedAt === null && frame.phase !== 'complete';
  let title;
  let detail;
  if (frame.phase === 'countdown') {
    title = '抽出の準備';
    detail = 'お湯を注ぐ準備をしてください。';
  } else if (frame.stage) {
    title = `${frame.stage.label} · ${formatWater(frame.stage.water)} を注ぐ`;
    const nextStage = run.stages[frame.stageIndex + 1];
    const next = nextStage ? `次は ${nextStage.label}（${formatWater(nextStage.water)}）` : '次の合図で抽出完了';
    detail = `累計 ${formatWater(frame.stage.cumulativeWater)} ／ ${next}`;
  } else {
    title = '抽出完了';
    detail = 'ドリッパーを外して、コーヒーをお楽しみください。';
  }
  elements.title.textContent = title;
  elements.detail.textContent = detail;
  elements.pause.hidden = frame.phase === 'complete';
  elements.pause.innerHTML = paused ? `${icon('play')}再開` : `${icon('pause')}一時停止`;
  elements.reset.classList.toggle('button-primary', frame.phase === 'complete');
  elements.reset.classList.toggle('button-secondary', frame.phase !== 'complete');
  elements.reset.innerHTML = `${icon('reset')}${frame.phase === 'complete' ? 'もう一度抽出' : '最初から'}`;
  elements.stages.forEach((row, index) => {
    const active = index === frame.stageIndex;
    row.classList.toggle('is-active', active);
    row.classList.toggle('is-past', index < frame.stageIndex);
    if (active) row.setAttribute('aria-current', 'step');
    else row.removeAttribute('aria-current');
  });
  if (frame.phase !== 'countdown') announce(`${title}。${detail}`);
}

function updateTimer(now = performance.now()) {
  if (!run) return;
  stopTimerUpdates();
  const elapsed = elapsedTime(now);
  const frame = getBrewFrame(run.recipe, elapsed, run.stages);
  const { elements } = run;
  const paused = run.startedAt === null && frame.phase !== 'complete';
  const countdown = frame.phase === 'countdown';
  const ringProgress = countdown ? elapsed / COUNTDOWN_MS : frame.stageProgress;

  setText(elements.clock, countdown ? String(frame.countdownSeconds) : formatDuration(Math.ceil(frame.stageRemainingMs / 1000)));
  setText(elements.label, paused ? '一時停止中' : countdown ? '開始まで' : frame.phase === 'complete' ? '完了' : 'ステップの残り時間');
  setText(elements.elapsed, formatDuration(Math.floor(frame.brewElapsedMs / 1000)));
  elements.ring.setAttribute('stroke-dashoffset', 100 - ringProgress * 100);
  elements.progress.value = Math.floor(frame.progress * 100);

  const stageKey = `${frame.phase}-${frame.stageIndex}`;
  const statusKey = `${stageKey}-${paused}`;
  if (run.statusKey !== statusKey) {
    run.statusKey = statusKey;
    renderTimerStatus(frame);
  }
  const cueKey = countdown ? `countdown-${frame.countdownSeconds}` : stageKey;
  if (!paused && run.cueKey !== cueKey) {
    run.cueKey = cueKey;
    cue(frame.phase);
  }

  if (frame.phase === 'complete') {
    run.accumulated = COUNTDOWN_MS + frame.brewElapsedMs;
    run.startedAt = null;
    releaseWakeLock();
    return;
  }
  if (paused) return;
  if (document.hidden) {
    const untilCue = countdown ? 1000 - elapsed % 1000 : frame.stageRemainingMs;
    backgroundTimeout = setTimeout(updateTimer, Math.max(20, untilCue));
  } else {
    animationFrame = requestAnimationFrame(updateTimer);
  }
}

function startTimer(recipe) {
  if (!recipe) return;
  stopTimerUpdates();
  releaseWakeLock();
  prepareAudio();
  const stages = getBrewStages(recipe);
  const elements = renderTimerView(recipe, stages);
  run = { recipe, stages, elements, accumulated: 0, startedAt: performance.now() };
  dashboard.hidden = true;
  timerView.hidden = false;
  document.body.classList.add('is-timing');
  window.scrollTo(0, 0);
  $('timer-title').focus({ preventScroll: true });
  updateTimer();
  announce('3秒後に抽出を開始します。');
  void requestWakeLock();
}

function togglePause() {
  if (!run) return;
  if (run.startedAt === null) {
    if (getBrewFrame(run.recipe, run.accumulated, run.stages).phase === 'complete') return;
    prepareAudio();
    run.startedAt = performance.now();
    void requestWakeLock();
    updateTimer();
    announce('抽出タイマーを再開しました。');
  } else {
    run.accumulated = elapsedTime(performance.now());
    run.startedAt = null;
    releaseWakeLock();
    updateTimer();
    announce('抽出タイマーを一時停止しました。');
  }
}

function exitTimer() {
  if (!run) return;
  stopTimerUpdates();
  releaseWakeLock();
  run = undefined;
  timerView.hidden = true;
  dashboard.hidden = false;
  document.body.classList.remove('is-timing');
  $('hero-content').querySelector('button')?.focus();
}

const actions = {
  new: () => openEditor(),
  edit: (button) => {
    const recipe = recipes.find((item) => item.id === button.dataset.id);
    if (recipe) openEditor(recipe);
  },
  select: (button, event) => selectRecipe(button.dataset.id, event.detail > 0),
  start: () => startTimer(selectedRecipe()),
  pause: togglePause,
  reset: () => startTimer(run?.recipe),
  exit: exitTimer,
  'close-editor': () => editor.close(),
  'add-pour': addPour,
  'remove-pour': removePour,
  delete: () => confirmDelete(true),
  'cancel-delete': () => confirmDelete(false),
  'confirm-delete': deleteRecipe,
};

document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (button) actions[button.dataset.action]?.(button, event);
});

editor.addEventListener('submit', (event) => {
  event.preventDefault();
  saveEditor(event.target);
});

editor.addEventListener('input', () => {
  if (!$('editor-error').hidden) setEditorError('');
});

$('home-link').addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (run) exitTimer();
  else window.scrollTo(0, 0);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseWakeLock();
  else void requestWakeLock();
  updateTimer();
});

renderDashboard();
