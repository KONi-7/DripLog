export const COUNTDOWN_MS = 3000;

export const RECIPE_LIMITS = Object.freeze({
  nameLength: 48,
  descriptionLength: 160,
  gramsMin: 0.1,
  gramsMax: 999,
  waterMax: 3000,
  secondsMax: 3600,
  poursMax: 20,
});

const RECIPES_KEY = 'driplog.recipes.v1';
const SELECTED_RECIPE_KEY = 'driplog.selected-recipe.v1';
const RECIPE_COLORS = ['clay', 'sage', 'coffee'];

export const DEFAULT_RECIPES = [
  {
    id: 'v60-standard',
    name: 'V60 スタンダード',
    description: '甘さと香りのバランスを楽しむ、毎日のハンドドリップ。',
    grams: 15,
    bloomWater: 40,
    bloomSeconds: 30,
    pours: [
      { id: 'v60-1', water: 70, seconds: 35 },
      { id: 'v60-2', water: 70, seconds: 40 },
      { id: 'v60-3', water: 70, seconds: 45 },
    ],
    color: 'clay',
  },
  {
    id: 'light-roast',
    name: '浅煎りフルーティー',
    description: '浅煎り豆の果実味と軽やかな香りを引き出します。',
    grams: 16,
    bloomWater: 50,
    bloomSeconds: 45,
    pours: [
      { id: 'light-1', water: 75, seconds: 40 },
      { id: 'light-2', water: 75, seconds: 45 },
      { id: 'light-3', water: 70, seconds: 50 },
    ],
    color: 'sage',
  },
  {
    id: 'dark-roast-iced',
    name: '深煎りアイス',
    description: 'サーバーに氷を100 g入れ、濃いめに抽出して急冷します。',
    grams: 18,
    bloomWater: 30,
    bloomSeconds: 30,
    pours: [
      { id: 'iced-1', water: 60, seconds: 40 },
      { id: 'iced-2', water: 60, seconds: 50 },
    ],
    color: 'coffee',
  },
];

export function makeId() {
  return globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function getRecipeTotals(recipe) {
  const totals = recipe.pours.reduce((sum, pour) => ({
    water: sum.water + pour.water,
    seconds: sum.seconds + pour.seconds,
  }), { water: recipe.bloomWater, seconds: recipe.bloomSeconds });

  return {
    ...totals,
    ratio: totals.water / recipe.grams,
    pourCount: recipe.pours.length,
  };
}

export function getBrewStages(recipe) {
  const pours = recipe.pours.map((pour, index) => ({
    ...pour,
    label: `第${index + 1}投`,
    kind: 'pour',
  }));
  if (recipe.bloomSeconds > 0) {
    pours.unshift({
      id: `${recipe.id}-bloom`,
      kind: 'bloom',
      label: '蒸らし',
      water: recipe.bloomWater,
      seconds: recipe.bloomSeconds,
    });
  }

  let elapsedSeconds = 0;
  let cumulativeWater = 0;

  return pours.map((stage) => {
    const startSeconds = elapsedSeconds;
    elapsedSeconds += stage.seconds;
    cumulativeWater += stage.water;

    return { ...stage, startSeconds, endSeconds: elapsedSeconds, cumulativeWater };
  });
}

export function getBrewFrame(recipe, elapsedMs, stages = getBrewStages(recipe)) {
  const totalMs = stages.at(-1).endSeconds * 1000;
  const elapsedSinceStart = Math.max(0, elapsedMs);
  const brewElapsedMs = Math.min(totalMs, Math.max(0, elapsedSinceStart - COUNTDOWN_MS));
  const remainingMs = totalMs - brewElapsedMs;
  const progress = brewElapsedMs / totalMs;
  const frame = { brewElapsedMs, remainingMs, progress };

  if (elapsedSinceStart < COUNTDOWN_MS) {
    return {
      ...frame,
      phase: 'countdown',
      stageIndex: -1,
      stage: null,
      countdownSeconds: Math.ceil((COUNTDOWN_MS - elapsedSinceStart) / 1000),
      stageRemainingMs: 0,
      stageProgress: 0,
    };
  }

  if (remainingMs === 0) {
    return {
      ...frame,
      phase: 'complete',
      stageIndex: stages.length,
      stage: null,
      countdownSeconds: 0,
      stageRemainingMs: 0,
      stageProgress: 1,
    };
  }

  const stageIndex = stages.findIndex((stage) => brewElapsedMs < stage.endSeconds * 1000);
  const stage = stages[stageIndex];
  const stageRemainingMs = stage.endSeconds * 1000 - brewElapsedMs;

  return {
    ...frame,
    phase: 'brewing',
    stageIndex,
    stage,
    countdownSeconds: 0,
    stageRemainingMs,
    stageProgress: 1 - stageRemainingMs / (stage.seconds * 1000),
  };
}

function inRange(value, minimum, maximum) {
  return Number.isFinite(value) && value >= minimum && value <= maximum;
}

function isId(value) {
  return typeof value === 'string' && value.length > 0;
}

function isValidPour(pour) {
  return pour && isId(pour.id) &&
    Number.isInteger(pour.water) && inRange(pour.water, 1, RECIPE_LIMITS.waterMax) &&
    Number.isInteger(pour.seconds) && inRange(pour.seconds, 1, RECIPE_LIMITS.secondsMax);
}

function isValidRecipe(recipe) {
  return recipe && isId(recipe.id) &&
    typeof recipe.name === 'string' && recipe.name.trim().length > 0 &&
    recipe.name.length <= RECIPE_LIMITS.nameLength &&
    typeof recipe.description === 'string' && recipe.description.length <= RECIPE_LIMITS.descriptionLength &&
    inRange(recipe.grams, RECIPE_LIMITS.gramsMin, RECIPE_LIMITS.gramsMax) &&
    Number.isInteger(recipe.bloomWater) && inRange(recipe.bloomWater, 0, RECIPE_LIMITS.waterMax) &&
    Number.isInteger(recipe.bloomSeconds) && inRange(recipe.bloomSeconds, 0, RECIPE_LIMITS.secondsMax) &&
    (recipe.bloomWater === 0) === (recipe.bloomSeconds === 0) &&
    Array.isArray(recipe.pours) && inRange(recipe.pours.length, 1, RECIPE_LIMITS.poursMax) &&
    recipe.pours.every(isValidPour) &&
    RECIPE_COLORS.includes(recipe.color);
}

function copyDefaultRecipes() {
  return DEFAULT_RECIPES.map((recipe) => ({
    ...recipe,
    pours: recipe.pours.map((pour) => ({ ...pour })),
  }));
}

export function readRecipes(storage) {
  try {
    const stored = (storage ?? globalThis.localStorage).getItem(RECIPES_KEY);
    if (stored !== null) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        const recipes = parsed.filter(isValidRecipe);
        if (recipes.length > 0 || parsed.length === 0) return recipes;
      }
    }
  } catch {
    // The app can run with the included recipes when storage is unavailable.
  }
  return copyDefaultRecipes();
}

export function saveRecipes(storage, recipes) {
  try {
    (storage ?? globalThis.localStorage).setItem(RECIPES_KEY, JSON.stringify(recipes));
    return true;
  } catch {
    return false;
  }
}

export function readSelectedId(storage) {
  try {
    return (storage ?? globalThis.localStorage).getItem(SELECTED_RECIPE_KEY);
  } catch {
    return null;
  }
}

export function saveSelectedId(storage, id) {
  try {
    const target = storage ?? globalThis.localStorage;
    if (id === null) target.removeItem(SELECTED_RECIPE_KEY);
    else target.setItem(SELECTED_RECIPE_KEY, id);
    return true;
  } catch {
    return false;
  }
}
