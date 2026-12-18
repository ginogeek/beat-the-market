'use strict';

const INITIAL_BALANCE = 100000;
const INITIAL_INST_FUND = 100000;
const SESSION_SECONDS = 60;
const MAX_POINTS = 140;
const STORAGE_KEY = 'factor_x_progress_v1';
const DISCLAIMER_KEY = 'factor_x_disclaimer_accepted_v1';

const CURRENCIES = {
  tanuki: { name: 'Tanuki-￥', icon: '🦝', base: 100.0, step: 0.05, freqMult: 1.0, magMult: 0.9, tau: 1.2, doubleChance: 0.1 },
  eagle:  { name: 'Bald-Eagle-＄', icon: '🦅', base: 150.0, step: 0.05, freqMult: 0.75, magMult: 1.6, tau: 2.8, doubleChance: 0.05 },
  koala:  { name: 'Koala-＄', icon: '🐨', base: 95.0, step: 0.05, freqMult: 0.85, magMult: 0.85, tau: 4.6, doubleChance: 0.0 },
  panda:  { name: 'Panda-元', icon: '🐼', base: 20.0, step: 0.02, freqMult: 1.65, magMult: 1.1, tau: 1.9, doubleChance: 0.45 }
};
const CURRENCY_KEYS = Object.keys(CURRENCIES);

const UNLOCK_RULES = [
  { lev: 1, reqLevel: 0, reqTurnover: 0 },
  { lev: 10, reqLevel: 0, reqTurnover: 0 },
  { lev: 25, reqLevel: 1, reqTurnover: 300000 },
  { lev: 50, reqLevel: 2, reqTurnover: 1500000 },
  { lev: 100, reqLevel: 3, reqTurnover: 5000000 }
];

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (typeof raw === 'string' && raw.length > 0 && raw.length <= 4096) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const recentTurnovers = Array.isArray(parsed.recentTurnovers)
          ? parsed.recentTurnovers
              .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
              .slice(-30)
          : [];
        const clearedLevels = Array.isArray(parsed.clearedLevels)
          ? Array.from(new Set(
              parsed.clearedLevels.filter((v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 3)
            ))
          : [];
        return { recentTurnovers, clearedLevels };
      }
    }
  } catch (e) {}
  return { recentTurnovers: [], clearedLevels: [] };
}
function saveProgress() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch (e) {}
}

let progress = loadProgress();
let cumChartInstance = null;
let holdChartInstance = null;
let lastKarteMarkdown = '';

let state = {
  currencyKey: 'tanuki',
  instCurrencyMode: 'random',
  activeInstCurrencyKey: 'eagle',
  level: 1,
  leverage: 10,
  t: 0,
  prices: [],
  impulses: [],
  currentPrice: 100.0,
  prevPrice: 100.0,
  balance: INITIAL_BALANCE,
  instFund: INITIAL_INST_FUND,
  realizedPnl: 0,
  sessionTurnover: 0,
  orderQty: 1000,
  position: null,
  roundTrips: [],
  tape: [],
  timeLeft: SESSION_SECONDS,
  tickCount: 0,
  started: false,
  paused: true,
  ended: false,
  lossCutInProgress: false,
  lossCutBannerText: '',
  lossCutBannerUntil: 0,
  soundOn: !SoundEngine.isMuted(),
  timerId: null
};

const gameView = document.getElementById('gameView');
const scoreView = document.getElementById('scoreView');
const headerControls = document.getElementById('headerControls');
const canvas = document.getElementById('priceCanvas');
const ctx = canvas.getContext('2d');
const chartContainer = document.getElementById('chartContainer');
const timerEl = document.getElementById('timerEl');
const pauseBtn = document.getElementById('pauseBtn');
const finishGameBtn = document.getElementById('finishGameBtn');
const soundToggleBtn = document.getElementById('soundToggleBtn');
const disclaimerBtn = document.getElementById('disclaimerBtn');
const priceLabelEl = document.getElementById('priceLabelEl');
const currentPriceEl = document.getElementById('currentPriceEl');
const balanceEl = document.getElementById('balanceEl');
const unrealizedPnlEl = document.getElementById('unrealizedPnlEl');
const realizedStatsEl = document.getElementById('realizedStatsEl');
const mobRealizedEl = document.getElementById('mobRealizedEl');
const playerAvatarEl = document.getElementById('playerAvatarEl');
const playerTitleEl = document.getElementById('playerTitleEl');
const hudLevelEl = document.getElementById('hudLevelEl');
const hudLevEl = document.getElementById('hudLevEl');
const hudLevelMob = document.getElementById('hudLevelMob');
const hudLevMob = document.getElementById('hudLevMob');
const instCurrencyBadge = document.getElementById('instCurrencyBadge');
const instFundText = document.getElementById('instFundText');
const instFundBar = document.getElementById('instFundBar');
const instSvg = document.getElementById('instSvg');
const instAura = document.getElementById('instAura');
const instFaceStrong = document.getElementById('instFaceStrong');
const instFaceSad = document.getElementById('instFaceSad');
const impulseAlertBadge = document.getElementById('impulseAlertBadge');
const positionBadge = document.getElementById('positionBadge');
const activeLevText = document.getElementById('activeLevText');
const marginStatusBar = document.getElementById('marginStatusBar');
const lossCutGlowOverlay = document.getElementById('lossCutGlowOverlay');
const lossCutToast = document.getElementById('lossCutToast');
const lossCutLossAmount = document.getElementById('lossCutLossAmount');
let lossCutGlowTimer = null;
let lossCutGlowFadeTimer = null;
let lossCutToastTimer = null;
let lossCutFxPlayed = false;
const marginRatioEl = document.getElementById('marginRatioEl');
const marginBufferEl = document.getElementById('marginBufferEl');
const marginAlertBadge = document.getElementById('marginAlertBadge');
const orderBookEl = document.getElementById('orderBookEl');
const tapeEl = document.getElementById('tapeEl');

const buyBtn = document.getElementById('buyBtn');
const sellBtn = document.getElementById('sellBtn');
const closeBtn = document.getElementById('closeBtn');
const buyBtnMob = document.getElementById('buyBtnMob');
const sellBtnMob = document.getElementById('sellBtnMob');
const closeBtnMob = document.getElementById('closeBtnMob');

// モーダルDOM
const settingsModal = document.getElementById('settingsModal');
const settingsModalTitle = document.getElementById('settingsModalTitle');
const instCurrencySelect = document.getElementById('instCurrencySelect');
const turnoverProgressText = document.getElementById('turnoverProgressText');
const unlockHintText = document.getElementById('unlockHintText');
const randomStartBtn = document.getElementById('randomStartBtn');
const resetBtn = document.getElementById('resetBtn');
const startResumeBtn = document.getElementById('startResumeBtn');
const disclaimerModal = document.getElementById('disclaimerModal');
const acceptDisclaimerBtn = document.getElementById('acceptDisclaimerBtn');
const skipDisclaimerCheck = document.getElementById('skipDisclaimerCheck');

// スコアDOM
const scoreClearBadge = document.getElementById('scoreClearBadge');
const scoreSubtitle = document.getElementById('scoreSubtitle');
const kpiPnlBadge = document.getElementById('kpiPnlBadge');
const kpiNetProfit = document.getElementById('kpiNetProfit');
const kpiGrossWin = document.getElementById('kpiGrossWin');
const kpiGrossLoss = document.getElementById('kpiGrossLoss');
const kpiWinRate = document.getElementById('kpiWinRate');
const kpiWinLossCount = document.getElementById('kpiWinLossCount');
const kpiPfBadge = document.getElementById('kpiPfBadge');
const kpiPfValue = document.getElementById('kpiPfValue');
const kpiAvgHold = document.getElementById('kpiAvgHold');
const kpiAvgWin = document.getElementById('kpiAvgWin');
const kpiAvgLoss = document.getElementById('kpiAvgLoss');
const roundTripBody = document.getElementById('roundTripBody');
const katexFormulaBox = document.getElementById('katexFormulaBox');
const coachKarteBody = document.getElementById('coachKarteBody');
const copyReportBtn = document.getElementById('copyReportBtn');
const downloadReportBtn = document.getElementById('downloadReportBtn');
const copyToast = document.getElementById('copyToast');
const playAgainBtn = document.getElementById('playAgainBtn');

function getTargetTrackKey() {
  if (state.timeLeft <= 15 && state.started && !state.ended) return 'extreme';
  if (state.level === 1) return 'easy';
  if (state.level === 2) return 'normal';
  return 'hard';
}

function syncSoundIcon() {
  soundToggleBtn.textContent = SoundEngine.isMuted() ? '🔇' : '🔊';
}

function isMobile() {
  return window.innerWidth < 1024;
}

function resolveInstCurrency() {
  if (state.instCurrencyMode === 'random') {
    state.activeInstCurrencyKey = CURRENCY_KEYS[Math.floor(Math.random() * CURRENCY_KEYS.length)];
  } else {
    state.activeInstCurrencyKey = state.instCurrencyMode;
  }
  const instCur = CURRENCIES[state.activeInstCurrencyKey];
  instCurrencyBadge.textContent = `${instCur.icon} ${instCur.name}`;
}

function computePrice(t) {
  const cur = CURRENCIES[state.currencyKey];
  let val = cur.base;
  if (state.level === 1) {
    val += 2.2 * Math.sin(t * 0.22);
  } else if (state.level === 2) {
    val += 2.4 * Math.sin(t * 0.24) + 0.9 * Math.sin(t * 0.62 + 1.0) + (Math.random() - 0.5) * 0.16;
  } else {
    val += 2.6 * Math.sin(t * 0.28) + 1.2 * Math.sin(t * 0.75 + 0.4) + 0.6 * Math.cos(t * 1.15) + (Math.random() - 0.5) * 0.32;
  }

  let activeImpulse = false;
  state.impulses.forEach((imp) => {
    const dt = t - imp.startT;
    if (dt >= 0 && dt < 16) {
      val += imp.magnitude * Math.exp(-dt / imp.tau);
      if (dt < 2.2) activeImpulse = true;
    }
  });

  if (activeImpulse) impulseAlertBadge.classList.remove('hidden');
  else impulseAlertBadge.classList.add('hidden');
  return Number(Math.max(1.0, val).toFixed(2));
}

function maybeTriggerImpulse() {
  const instCur = CURRENCIES[state.activeInstCurrencyKey];
  const baseProb = state.level === 1 ? 0.008 : state.level === 2 ? 0.025 : 0.048;
  if (Math.random() < baseProb * instCur.freqMult) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const baseMag = state.level === 1 ? 1.1 : state.level === 2 ? 2.1 : 3.1;
    const mag = baseMag * instCur.magMult * dir;
    state.impulses.push({ startT: state.t, magnitude: mag, tau: instCur.tau });
    if (Math.random() < instCur.doubleChance) {
      const counterDir = Math.random() < 0.7 ? -dir : dir;
      state.impulses.push({ startT: state.t + 1.0, magnitude: mag * 0.75 * counterDir, tau: instCur.tau * 0.8 });
    }
    if (state.impulses.length > 8) state.impulses.shift();
    if (dir < 0) SoundEngine.playSfx('crash');
  }
}

function formatYen(value) {
  const rounded = Math.round(value);
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return `${sign}¥${Math.abs(rounded).toLocaleString('ja-JP')}`;
}

function calcUnrealizedPnl() {
  if (!state.position) return 0;
  const diff = state.position.side === 'LONG'
    ? state.currentPrice - state.position.entryPrice
    : state.position.entryPrice - state.currentPrice;
  return diff * state.position.qty * (state.leverage / 10);
}

// 証拠金維持率・余裕額の計算（独立関数・二重計上防止）
function evaluateMarginStatus() {
  if (state.leverage <= 1) {
    return {
      enabled: false,
      positionValue: 0,
      requiredMargin: 0,
      equity: state.balance + calcUnrealizedPnl(),
      marginRatio: null,
      bufferAmount: null,
      isWarning: false,
      isLossCut: false
    };
  }
  if (!state.position || state.position.qty <= 0) {
    return {
      enabled: true,
      positionValue: 0,
      requiredMargin: 0,
      equity: state.balance,
      marginRatio: null,
      bufferAmount: null,
      isWarning: false,
      isLossCut: false
    };
  }
  const positionValue = state.currentPrice * state.position.qty;
  const requiredMargin = positionValue / state.leverage;
  if (requiredMargin <= 0) {
    return {
      enabled: true,
      positionValue,
      requiredMargin: 0,
      equity: state.balance + calcUnrealizedPnl(),
      marginRatio: null,
      bufferAmount: null,
      isWarning: false,
      isLossCut: false
    };
  }
  const unrealized = calcUnrealizedPnl();
  const equity = state.balance + unrealized;
  const marginRatio = (equity / requiredMargin) * 100;
  const bufferAmount = equity - requiredMargin;
  return {
    enabled: true,
    positionValue,
    requiredMargin,
    equity,
    marginRatio,
    bufferAmount,
    isWarning: marginRatio <= 150 && marginRatio > 100,
    isLossCut: marginRatio <= 100
  };
}

function clearLossCutEffect() {
  if (lossCutGlowTimer) { clearTimeout(lossCutGlowTimer); lossCutGlowTimer = null; }
  if (lossCutGlowFadeTimer) { clearTimeout(lossCutGlowFadeTimer); lossCutGlowFadeTimer = null; }
  if (lossCutToastTimer) { clearTimeout(lossCutToastTimer); lossCutToastTimer = null; }
  lossCutGlowOverlay.classList.remove('active', 'fading');
  lossCutToast.classList.remove('active');
  lossCutToast.classList.add('hidden');
  lossCutFxPlayed = false;
}

function triggerLossCutEffect(pnl) {
  if (lossCutFxPlayed) return;
  lossCutFxPlayed = true;
  clearLossCutEffect();
  lossCutFxPlayed = true;

  // 同時開始: 専用効果音（ミュート設定と音量に連動）
  SoundEngine.playLossCut();

  // 決済損失額を更新（textContentで安全に表示）
  lossCutLossAmount.textContent = `決済損失額: ${formatYen(pnl)}`;

  // リフローを挟んでCSSアニメーションを確実に再生
  void lossCutGlowOverlay.offsetWidth;
  lossCutGlowOverlay.classList.add('active');
  lossCutToast.classList.remove('hidden');
  void lossCutToast.offsetWidth;
  lossCutToast.classList.add('active');

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) {
    lossCutGlowFadeTimer = setTimeout(() => {
      lossCutGlowOverlay.classList.add('fading');
    }, 1650);
  }

  // 四辺赤色発光は約2.1秒後に自動解除
  lossCutGlowTimer = setTimeout(() => {
    lossCutGlowOverlay.classList.remove('active', 'fading');
    lossCutGlowTimer = null;
  }, 2150);

  // 中央通知は約3秒後に自動消去
  lossCutToastTimer = setTimeout(() => {
    lossCutToast.classList.remove('active');
    lossCutToast.classList.add('hidden');
    lossCutToastTimer = null;
    lossCutFxPlayed = false;
  }, 3050);
}

// 強制決済（ロスカット）判定・実行（売買処理から独立した関数）
function checkAndExecuteLossCut() {
  if (state.lossCutInProgress || state.ended || state.leverage <= 1 || !state.position) {
    return false;
  }
  const status = evaluateMarginStatus();
  if (!status.enabled || status.requiredMargin <= 0 || !status.isLossCut) {
    return false;
  }
  state.lossCutInProgress = true;
  try {
    const execPrice = state.currentPrice;
    const confirmedPnl = Math.round(calcUnrealizedPnl());
    closePosition(true, true);
    if (state.balance < 0) {
      state.balance = 0;
    }
    state.lossCutBannerText = `強制決済（ロスカット）@ ${execPrice.toFixed(2)}`;
    state.lossCutBannerUntil = Date.now() + 5000;
    triggerLossCutEffect(confirmedPnl);
    return true;
  } finally {
    state.lossCutInProgress = false;
  }
}

function updateMarginUI() {
  const status = evaluateMarginStatus();
  if (!status.enabled) {
    marginStatusBar.classList.add('hidden');
    return;
  }
  marginStatusBar.classList.remove('hidden');

  const showForcedBanner = state.lossCutBannerText && Date.now() < state.lossCutBannerUntil;
  if (status.marginRatio === null) {
    marginRatioEl.textContent = '-';
    marginRatioEl.className = 'text-slate-300';
    marginBufferEl.textContent = state.balance <= 0 ? '¥0' : '-';
    marginBufferEl.className = 'text-slate-300';
  } else {
    marginRatioEl.textContent = `${status.marginRatio.toFixed(1)}%`;
    marginRatioEl.className = status.marginRatio <= 100
      ? 'text-rose-400'
      : status.marginRatio <= 150
        ? 'text-amber-300'
        : 'text-emerald-400';
    marginBufferEl.textContent = formatYen(status.bufferAmount);
    marginBufferEl.className = status.bufferAmount >= 0 ? 'text-slate-200' : 'text-rose-400';
  }

  if (showForcedBanner) {
    marginStatusBar.className = 'shrink-0 bg-rose-950/50 border border-rose-500/60 rounded-lg px-2.5 sm:px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] sm:text-xs font-mono-num';
    marginAlertBadge.className = 'px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/30 text-rose-200 border border-rose-400/50';
    marginAlertBadge.textContent = state.lossCutBannerText;
  } else if (state.balance <= 0 && !state.position) {
    marginStatusBar.className = 'shrink-0 bg-rose-950/40 border border-rose-500/50 rounded-lg px-2.5 sm:px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] sm:text-xs font-mono-num';
    marginAlertBadge.className = 'px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40';
    marginAlertBadge.textContent = '残高ゼロ（新規取引不可）';
  } else if (status.isWarning) {
    marginStatusBar.className = 'shrink-0 bg-amber-950/40 border border-amber-500/50 rounded-lg px-2.5 sm:px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] sm:text-xs font-mono-num';
    marginAlertBadge.className = 'px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-500/40 animate-pulse';
    marginAlertBadge.textContent = '警告: 維持率150%以下';
  } else {
    marginStatusBar.className = 'shrink-0 bg-[#0F0F11] border border-slate-800 rounded-lg px-2.5 sm:px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] sm:text-xs font-mono-num';
    marginAlertBadge.className = 'hidden px-2 py-0.5 rounded text-[10px] font-bold';
    marginAlertBadge.textContent = '';
  }
}

function getTotalTurnover30() {
  return progress.recentTurnovers.reduce((acc, v) => acc + v, 0);
}

function isLeverageUnlocked(lev) {
  const rule = UNLOCK_RULES.find((r) => r.lev === lev);
  if (!rule) return false;
  if (rule.reqLevel === 0) return true;
  return progress.clearedLevels.includes(rule.reqLevel) && getTotalTurnover30() >= rule.reqTurnover;
}

function renderSettingsUI() {
  const total = getTotalTurnover30();
  turnoverProgressText.textContent = `30回累計 ¥${Math.round(total).toLocaleString('ja-JP')}`;

  document.querySelectorAll('.cur-btn').forEach((b) => {
    const active = b.dataset.currency === state.currencyKey;
    b.className = active
      ? 'cur-btn px-2 py-2 rounded-lg font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 flex items-center justify-center gap-1.5'
      : 'cur-btn px-2 py-2 rounded-lg font-semibold bg-slate-900 text-slate-300 border border-slate-800 flex items-center justify-center gap-1.5';
  });

  document.querySelectorAll('.lvl-btn').forEach((b) => {
    const lv = Number(b.dataset.level);
    const active = lv === state.level;
    const cleared = progress.clearedLevels.includes(lv);
    b.textContent = cleared ? `Lv.${lv} ✓` : `Lv.${lv}`;
    b.className = active
      ? 'lvl-btn py-2 rounded-lg font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 text-center'
      : 'lvl-btn py-2 rounded-lg font-semibold bg-slate-900 text-slate-300 border border-slate-800 text-center';
  });

  document.querySelectorAll('.lev-btn').forEach((btn) => {
    const lev = Number(btn.dataset.lev);
    const unlocked = isLeverageUnlocked(lev);
    const active = state.leverage === lev;
    if (!unlocked) {
      btn.disabled = true;
      btn.textContent = `🔒${lev}`;
      btn.className = 'lev-btn py-1.5 rounded font-mono-num bg-slate-950 text-slate-600 border border-slate-800 cursor-not-allowed';
    } else {
      btn.disabled = false;
      btn.textContent = `${lev}x`;
      btn.className = active
        ? 'lev-btn py-1.5 rounded font-mono-num bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 font-bold'
        : 'lev-btn py-1.5 rounded font-mono-num bg-slate-900 text-slate-300 border border-slate-800';
    }
  });

  const nextLocked = UNLOCK_RULES.find((r) => !isLeverageUnlocked(r.lev));
  unlockHintText.textContent = nextLocked ? `次(${nextLocked.lev}x): Lv.${nextLocked.reqLevel}+¥${(nextLocked.reqTurnover/10000)}万` : '全解放済';

  settingsModalTitle.textContent = state.started ? '⏸ 一時停止 / 設定' : '⚙️ ゲーム設定（開始前）';
  startResumeBtn.textContent = state.started ? '▶ 再開する' : '▶ ゲーム開始';
}

function makeOrderRow(priceStr, vol, pct, barClass, priceClass) {
  const row = document.createElement('div');
  row.className = 'relative flex justify-between px-1.5 py-0.5 rounded bg-slate-900/40 overflow-hidden';
  const bar = document.createElement('div');
  bar.className = `absolute right-0 top-0 bottom-0 ${barClass}`;
  bar.style.width = `${pct}%`;
  const pSpan = document.createElement('span');
  pSpan.className = `relative font-semibold ${priceClass}`;
  pSpan.textContent = priceStr;
  const vSpan = document.createElement('span');
  vSpan.className = 'relative text-slate-300';
  vSpan.textContent = String(vol);
  row.append(bar, pSpan, vSpan);
  return row;
}

function renderOrderBook() {
  const cur = CURRENCIES[state.currencyKey];
  const p = state.currentPrice;
  const step = cur.step;
  const rows = isMobile() ? 2 : 4;
  const frag = document.createDocumentFragment();

  for (let i = rows; i >= 1; i--) {
    const price = Number((Math.round(p / step) * step + i * step).toFixed(2));
    const vol = Math.floor(200 + Math.abs(Math.sin(state.t + i * 1.7)) * 1800);
    const pct = Math.min(100, Math.round((vol / 2000) * 100));
    frag.appendChild(makeOrderRow(price.toFixed(2), vol, pct, 'bg-rose-500/15', 'text-rose-400'));
  }

  const mid = document.createElement('div');
  mid.className = 'flex justify-between px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30';
  const midLabel = document.createElement('span');
  midLabel.className = 'text-emerald-300 font-bold';
  midLabel.textContent = '現在';
  const midPrice = document.createElement('span');
  midPrice.className = 'text-white font-bold';
  midPrice.textContent = p.toFixed(2);
  mid.append(midLabel, midPrice);
  frag.appendChild(mid);

  for (let i = 1; i <= rows; i++) {
    const price = Number((Math.round(p / step) * step - i * step).toFixed(2));
    const vol = Math.floor(200 + Math.abs(Math.cos(state.t + i * 1.3)) * 1800);
    const pct = Math.min(100, Math.round((vol / 2000) * 100));
    frag.appendChild(makeOrderRow(price.toFixed(2), vol, pct, 'bg-blue-500/15', 'text-blue-400'));
  }
  orderBookEl.replaceChildren(frag);
}

function pushTape(price, isUp) {
  const timeStr = new Date().toTimeString().slice(0, 8);
  const vol = (Math.floor(Math.random() * 9) + 1) * 100;
  state.tape.unshift({ timeStr, price, vol, isUp });
  const maxRows = isMobile() ? 4 : 8;
  if (state.tape.length > maxRows) state.tape.length = maxRows;

  const frag = document.createDocumentFragment();
  state.tape.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'flex justify-between px-1.5 py-0.5 rounded bg-slate-900/50';
    const tSpan = document.createElement('span');
    tSpan.className = 'hidden sm:inline text-slate-500';
    tSpan.textContent = item.timeStr;
    const pSpan = document.createElement('span');
    pSpan.className = `font-semibold ${item.isUp ? 'text-emerald-400' : 'text-rose-400'}`;
    pSpan.textContent = `${item.isUp ? '▲' : '▼'} ${item.price.toFixed(2)}`;
    const vSpan = document.createElement('span');
    vSpan.className = 'text-slate-300';
    vSpan.textContent = String(item.vol);
    row.append(tSpan, pSpan, vSpan);
    frag.appendChild(row);
  });
  tapeEl.replaceChildren(frag);
}

function updateInstitutionVisual() {
  const ratio = Math.max(0, state.instFund / INITIAL_INST_FUND);
  const pct = Math.round(ratio * 100);
  instFundText.textContent = `${pct}%`;
  instFundBar.style.width = `${Math.min(100, pct)}%`;
  const scaleX = Math.max(0.45, Math.min(1.65, 0.45 + ratio * 0.75));
  const scaleY = ratio < 0.35 ? 0.92 : 1.0;
  instSvg.style.transform = `scaleX(${scaleX.toFixed(2)}) scaleY(${scaleY})`;

  if (ratio <= 0.35) {
    instFaceStrong.style.display = 'none';
    instFaceSad.style.display = 'block';
    instAura.setAttribute('opacity', '0.15');
  } else {
    instFaceStrong.style.display = 'block';
    instFaceSad.style.display = 'none';
    instAura.setAttribute('opacity', Math.min(0.9, 0.35 + ratio * 0.4).toFixed(2));
  }
}

function resizeCanvas() {
  if (gameView.classList.contains('hidden')) return;
  const rect = chartContainer.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawChart();
}

function drawChart() {
  const width = chartContainer.clientWidth;
  const height = chartContainer.clientHeight;
  if (width <= 0 || height <= 0) return;
  ctx.clearRect(0, 0, width, height);
  const prices = state.prices;
  if (prices.length < 2) return;

  const padTop = 14, padBottom = 14, padRight = 46;
  const plotW = width - padRight;
  const plotH = height - padTop - padBottom;

  let minP = Math.min(...prices);
  let maxP = Math.max(...prices);
  if (state.position) {
    minP = Math.min(minP, state.position.entryPrice);
    maxP = Math.max(maxP, state.position.entryPrice);
  }
  const margin = Math.max(0.5, (maxP - minP) * 0.15);
  minP -= margin;
  maxP += margin;
  const range = maxP - minP || 1;

  const toY = (p) => padTop + plotH - ((p - minP) / range) * plotH;
  const toX = (i) => (i / (MAX_POINTS - 1)) * plotW;

  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1;
  ctx.font = '10px JetBrains Mono, monospace';
  ctx.fillStyle = '#64748B';
  for (let g = 0; g <= 3; g++) {
    const y = padTop + (plotH * g) / 3;
    const pVal = maxP - (range * g) / 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(plotW, y);
    ctx.stroke();
    ctx.fillText(pVal.toFixed(2), plotW + 4, y + 3);
  }

  if (state.position) {
    const entryY = toY(state.position.entryPrice);
    ctx.save();
    ctx.strokeStyle = '#F59E0B';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, entryY);
    ctx.lineTo(plotW, entryY);
    ctx.stroke();
    ctx.restore();
  }

  const startIndex = MAX_POINTS - prices.length;
  ctx.beginPath();
  prices.forEach((p, idx) => {
    const x = toX(startIndex + idx);
    const y = toY(p);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  const lastX = toX(startIndex + prices.length - 1);
  const lastY = toY(state.currentPrice);
  ctx.beginPath();
  ctx.arc(lastX, lastY, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#34D399';
  ctx.fill();
}

function updateUI() {
  const cur = CURRENCIES[state.currencyKey];
  priceLabelEl.textContent = cur.name;
  playerAvatarEl.textContent = cur.icon;
  playerTitleEl.textContent = cur.name;
  hudLevelEl.textContent = state.level;
  hudLevEl.textContent = state.leverage;
  hudLevelMob.textContent = state.level;
  hudLevMob.textContent = state.leverage;
  activeLevText.textContent = `${state.leverage}x`;

  currentPriceEl.textContent = state.currentPrice.toFixed(2);
  balanceEl.textContent = `¥${Math.round(state.balance).toLocaleString('ja-JP')}`;
  timerEl.textContent = state.timeLeft;

  const unrealized = calcUnrealizedPnl();
  if (!state.position) {
    unrealizedPnlEl.textContent = '±¥0';
    unrealizedPnlEl.className = 'text-sm sm:text-xl font-bold font-mono-num text-slate-400 leading-tight';
  } else {
    unrealizedPnlEl.textContent = formatYen(unrealized);
    unrealizedPnlEl.className = `text-sm sm:text-xl font-bold font-mono-num leading-tight ${unrealized >= 0 ? 'text-emerald-400' : 'text-rose-400'}`;
  }

  const rColor = state.realizedPnl > 0 ? 'text-emerald-400' : state.realizedPnl < 0 ? 'text-rose-400' : 'text-slate-300';
  const turnSpan = document.createElement('span');
  turnSpan.className = 'text-amber-300';
  turnSpan.textContent = `¥${Math.round(state.sessionTurnover).toLocaleString('ja-JP')}`;
  const pnlSpan = document.createElement('span');
  pnlSpan.className = rColor;
  pnlSpan.textContent = formatYen(state.realizedPnl);
  realizedStatsEl.replaceChildren(turnSpan, document.createTextNode(' / '), pnlSpan);

  const mobPnlSpan = document.createElement('span');
  mobPnlSpan.className = rColor;
  mobPnlSpan.textContent = formatYen(state.realizedPnl);
  mobRealizedEl.replaceChildren(document.createTextNode('確定 '), mobPnlSpan);

  const canTrade = state.started && !state.paused && !state.ended;
  const canOpen = canTrade && state.balance > 0;
  if (state.position) {
    const isLong = state.position.side === 'LONG';
    positionBadge.textContent = `${isLong ? '買' : '売'} @ ${state.position.entryPrice.toFixed(2)}`;
    positionBadge.className = `font-mono-num text-[10px] sm:text-[11px] px-2 py-0.5 rounded border shrink-0 ${isLong ? 'bg-blue-500/15 border-blue-500/40 text-blue-300' : 'bg-rose-500/15 border-rose-500/40 text-rose-300'}`;
    buyBtn.disabled = sellBtn.disabled = buyBtnMob.disabled = sellBtnMob.disabled = true;
    closeBtn.disabled = closeBtnMob.disabled = !canTrade;
  } else {
    positionBadge.textContent = !state.started ? '停止中' : state.balance <= 0 ? '残高ゼロ' : '待機中';
    positionBadge.className = 'font-mono-num text-[10px] sm:text-[11px] px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 shrink-0';
    buyBtn.disabled = sellBtn.disabled = buyBtnMob.disabled = sellBtnMob.disabled = !canOpen;
    closeBtn.disabled = closeBtnMob.disabled = true;
  }

  updateMarginUI();
  updateInstitutionVisual();
  renderSettingsUI();
}

function openPosition(side) {
  if (!state.started || state.paused || state.ended || state.position || state.balance <= 0) return;
  state.position = {
    side,
    entryPrice: state.currentPrice,
    qty: state.orderQty,
    entryTimeMs: Date.now()
  };
  state.sessionTurnover += Math.round(state.currentPrice * state.orderQty);
  SoundEngine.playSfx(side === 'LONG' ? 'buy' : 'sell');
  updateUI();
  drawChart();
}

function closePosition(silent = false, isForced = false) {
  if (!state.position) return;
  const pnl = Math.round(calcUnrealizedPnl());
  const exitPrice = state.currentPrice;
  const holdingSeconds = Math.max(0.2, Number(((Date.now() - state.position.entryTimeMs) / 1000).toFixed(1)));
  const priceDiff = state.position.side === 'LONG'
    ? Number((exitPrice - state.position.entryPrice).toFixed(2))
    : Number((state.position.entryPrice - exitPrice).toFixed(2));

  state.balance += pnl;
  if (isForced && state.balance < 0) {
    state.balance = 0;
  }
  state.realizedPnl += pnl;
  state.sessionTurnover += Math.round(exitPrice * state.position.qty);
  state.instFund = Math.max(0, state.instFund - pnl * 10);
  if (!silent) SoundEngine.playSfx(pnl >= 0 ? 'profit' : 'crash');

  state.roundTrips.push({
    tradeNo: state.roundTrips.length + 1,
    symbol: CURRENCIES[state.currencyKey].name,
    side: state.position.side === 'LONG' ? '買建' : '売建',
    isForced,
    holdingSeconds,
    quantity: state.position.qty,
    avgEntryPrice: state.position.entryPrice,
    avgExitPrice: exitPrice,
    priceDiff,
    profit: pnl
  });

  state.position = null;
  updateUI();
  drawChart();
}

function buildTradeAnalytics(trades) {
  const totalTrades = trades.length;
  const winning = trades.filter((t) => t.profit > 0);
  const losing = trades.filter((t) => t.profit <= 0);
  const winRate = totalTrades > 0 ? (winning.length / totalTrades) * 100 : 0;
  const grossProfit = winning.reduce((s, t) => s + t.profit, 0);
  const grossLoss = Math.abs(losing.reduce((s, t) => s + t.profit, 0));
  const netProfit = trades.reduce((s, t) => s + t.profit, 0);
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? 99.9 : 0);
  const avgProfit = winning.length > 0 ? grossProfit / winning.length : 0;
  const avgLoss = losing.length > 0 ? grossLoss / losing.length : 0;
  const avgHoldingSec = totalTrades > 0 ? trades.reduce((s, t) => s + t.holdingSeconds, 0) / totalTrades : 0;

  const buckets = [
    { label: '〜5s', min: 0, max: 5 },
    { label: '5-15s', min: 5, max: 15 },
    { label: '15-30s', min: 15, max: 30 },
    { label: '30s〜', min: 30, max: Infinity }
  ];
  const holdingStats = buckets.map((b) => {
    const list = trades.filter((t) => t.holdingSeconds >= b.min && t.holdingSeconds < b.max);
    return {
      label: b.label,
      pnl: list.reduce((s, t) => s + t.profit, 0),
      winRate: list.length > 0 ? (list.filter((t) => t.profit > 0).length / list.length) * 100 : 0
    };
  });

  return { totalTrades, winningTrades: winning.length, losingTrades: losing.length, winRate, grossProfit, grossLoss, netProfit, profitFactor, avgProfit, avgLoss, avgHoldingSec, holdingStats };
}

function renderScoreDashboard(cleared) {
  const a = buildTradeAnalytics(state.roundTrips);
  const instCur = CURRENCIES[state.activeInstCurrencyKey];

  scoreClearBadge.textContent = cleared ? `Lv.${state.level} CLEAR!` : 'TRY AGAIN';
  scoreClearBadge.className = cleared
    ? 'px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300'
    : 'px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-300';
  scoreSubtitle.textContent = `${CURRENCIES[state.currencyKey].name} vs ${instCur.icon}${instCur.name} / 累計 ¥${Math.round(getTotalTurnover30()).toLocaleString('ja-JP')}`;

  kpiNetProfit.textContent = formatYen(a.netProfit);
  kpiNetProfit.className = `text-lg sm:text-2xl font-bold font-mono-num ${a.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`;
  kpiPnlBadge.textContent = a.netProfit >= 0 ? 'PROFIT' : 'LOSS';
  kpiPnlBadge.className = a.netProfit >= 0 ? 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300' : 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-300';
  kpiGrossWin.textContent = `¥${Math.round(a.grossProfit).toLocaleString('ja-JP')}`;
  kpiGrossLoss.textContent = `¥${Math.round(a.grossLoss).toLocaleString('ja-JP')}`;

  kpiWinRate.textContent = `${a.winRate.toFixed(1)}%`;
  kpiWinLossCount.textContent = `${a.totalTrades}回 (${a.winningTrades}W/${a.losingTrades}L)`;
  kpiPfValue.textContent = a.profitFactor >= 99 ? '∞' : a.profitFactor.toFixed(2);
  kpiPfBadge.textContent = a.profitFactor >= 1.5 ? '良好' : a.profitFactor >= 1 ? '改善可' : '危険';
  kpiAvgHold.textContent = `${a.avgHoldingSec.toFixed(1)}s`;
  kpiAvgWin.textContent = `¥${Math.round(a.avgProfit).toLocaleString('ja-JP')}`;
  kpiAvgLoss.textContent = `¥${Math.round(a.avgLoss).toLocaleString('ja-JP')}`;

  const rtFrag = document.createDocumentFragment();
  if (state.roundTrips.length === 0) {
    const emptyTr = document.createElement('tr');
    const emptyTd = document.createElement('td');
    emptyTd.colSpan = 8;
    emptyTd.className = 'py-4 text-center text-slate-500';
    emptyTd.textContent = '約定なし';
    emptyTr.appendChild(emptyTd);
    rtFrag.appendChild(emptyTr);
  } else {
    state.roundTrips.forEach((rt) => {
      const tr = document.createElement('tr');
      const makeTd = (cls, txt) => {
        const td = document.createElement('td');
        td.className = cls;
        td.textContent = txt;
        return td;
      };
      tr.appendChild(makeTd('py-1.5 pr-2 text-slate-400', `#${rt.tradeNo}`));
      tr.appendChild(makeTd('py-1.5 pr-2 text-slate-200', rt.symbol));

      const sideTd = document.createElement('td');
      sideTd.className = 'py-1.5 pr-2';
      const sideBadge = document.createElement('span');
      sideBadge.className = `px-1.5 py-0.5 rounded ${rt.side === '買建' ? 'bg-blue-500/20 text-blue-300' : 'bg-rose-500/20 text-rose-300'}`;
      sideBadge.textContent = rt.side;
      sideTd.appendChild(sideBadge);
      if (rt.isForced) {
        const lcBadge = document.createElement('span');
        lcBadge.className = 'ml-1 px-1.5 py-0.5 rounded bg-rose-600/30 text-rose-200 border border-rose-500/50 text-[10px] font-bold';
        lcBadge.textContent = '強制決済';
        sideTd.appendChild(lcBadge);
      }
      tr.appendChild(sideTd);

      tr.appendChild(makeTd('py-1.5 pr-2 text-right', `${rt.holdingSeconds.toFixed(1)}s`));
      tr.appendChild(makeTd('py-1.5 pr-2 text-right', rt.avgEntryPrice.toFixed(2)));
      tr.appendChild(makeTd('py-1.5 pr-2 text-right', rt.avgExitPrice.toFixed(2)));
      tr.appendChild(makeTd(`py-1.5 pr-2 text-right ${rt.priceDiff >= 0 ? 'text-emerald-400' : 'text-rose-400'}`, `${rt.priceDiff > 0 ? '+' : ''}${rt.priceDiff.toFixed(2)}`));
      tr.appendChild(makeTd(`py-1.5 text-right font-bold ${rt.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`, formatYen(rt.profit)));
      rtFrag.appendChild(tr);
    });
  }
  roundTripBody.replaceChildren(rtFrag);

  if (cumChartInstance) cumChartInstance.destroy();
  if (holdChartInstance) holdChartInstance.destroy();

  let acc = 0;
  cumChartInstance = new Chart(document.getElementById('cumPnlChart'), {
    type: 'line',
    data: {
      labels: state.roundTrips.length ? state.roundTrips.map((r) => `#${r.tradeNo}`) : ['#0'],
      datasets: [{ label: '累積損益', data: state.roundTrips.length ? state.roundTrips.map((r) => (acc += r.profit)) : [0], borderColor: '#10B981', backgroundColor: 'rgba(16,185,129,0.15)', fill: true, tension: 0.25 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#64748B' }, grid: { color: '#1E293B' } }, y: { ticks: { color: '#64748B' }, grid: { color: '#1E293B' } } } }
  });

  holdChartInstance = new Chart(document.getElementById('holdingChart'), {
    type: 'bar',
    data: {
      labels: a.holdingStats.map((h) => h.label),
      datasets: [{ label: '損益', data: a.holdingStats.map((h) => h.pnl), backgroundColor: a.holdingStats.map((h) => h.pnl >= 0 ? 'rgba(16,185,129,0.65)' : 'rgba(244,63,94,0.65)') }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#64748B' }, grid: { color: '#1E293B' } }, y: { ticks: { color: '#64748B' }, grid: { color: '#1E293B' } } } }
  });

  const ev = a.totalTrades > 0 ? Math.round(a.netProfit / a.totalTrades) : 0;
  const pWin = (a.winRate / 100).toFixed(2);
  const pLoss = (1 - a.winRate / 100).toFixed(2);
  try {
    if (window.katex) {
      window.katex.render(`EV = (${pWin} \\times ${Math.round(a.avgProfit)}) - (${pLoss} \\times ${Math.round(a.avgLoss)}) = ${ev}\\text{ 円}`, katexFormulaBox, { throwOnError: false, displayMode: true, trust: false });
    }
  } catch (e) { katexFormulaBox.textContent = `EV = ${formatYen(ev)}`; }

  lastKarteMarkdown = [
    `## F(X): Beat the Market 分析レポート`,
    `- 対戦: ${CURRENCIES[state.currencyKey].name} vs ${instCur.name} (Lv.${state.level} / ${state.leverage}x)`,
    `- 実現損益: ${formatYen(a.netProfit)} / 勝率: ${a.winRate.toFixed(1)}% / PF: ${a.profitFactor >= 99 ? '∞' : a.profitFactor.toFixed(2)}`,
    `- 期待値(EV): ${formatYen(ev)} / 平均保有: ${a.avgHoldingSec.toFixed(1)}秒`
  ].join('\n');
  coachKarteBody.textContent = lastKarteMarkdown;
}

function openSettingsModal() {
  state.paused = true;
  SoundEngine.pause();
  renderSettingsUI();
  settingsModal.classList.remove('hidden');
  updateUI();
}

function closeSettingsAndRun() {
  settingsModal.classList.add('hidden');
  const isFreshStart = !state.started;
  if (!state.started) state.started = true;
  state.paused = false;
  SoundEngine.start(getTargetTrackKey(), isFreshStart);
  startLoop();
  updateUI();
}

function finishSession() {
  if (state.ended) return;
  state.ended = true;
  if (state.timerId) clearInterval(state.timerId);
  if (state.position) closePosition(true);
  SoundEngine.stop();
  if (state.realizedPnl === 0) {
    SoundEngine.playResultEven();
  } else if (state.realizedPnl < 0) {
    SoundEngine.playResultLoss();
  } else {
    SoundEngine.playResultProfit();
  }

  const cleared = state.realizedPnl > 0;
  if (cleared && !progress.clearedLevels.includes(state.level)) {
    progress.clearedLevels.push(state.level);
  }
  progress.recentTurnovers.push(state.sessionTurnover);
  if (progress.recentTurnovers.length > 30) progress.recentTurnovers = progress.recentTurnovers.slice(-30);
  saveProgress();

  settingsModal.classList.add('hidden');
  gameView.classList.add('hidden');
  headerControls.classList.add('hidden');
  scoreView.classList.remove('hidden');
  renderScoreDashboard(cleared);
}

function tick() {
  if (!state.started || state.paused || state.ended) return;
  state.prevPrice = state.currentPrice;
  state.t += 0.25;
  state.tickCount += 1;
  if (state.tickCount % 7 === 0 && state.timeLeft > 0) {
    state.timeLeft -= 1;
    if (state.timeLeft <= 0) { finishSession(); return; }
    SoundEngine.setTrack(getTargetTrackKey());
  }
  maybeTriggerImpulse();
  state.currentPrice = computePrice(state.t);
  state.prices.push(state.currentPrice);
  if (state.prices.length > MAX_POINTS) state.prices.shift();

  checkAndExecuteLossCut();

  pushTape(state.currentPrice, state.currentPrice >= state.prevPrice);
  renderOrderBook();
  updateUI();
  drawChart();
}

function startLoop() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = setInterval(tick, 140);
}

function resetGame(showSettingsAfter = true) {
  scoreView.classList.add('hidden');
  gameView.classList.remove('hidden');
  headerControls.classList.remove('hidden');
  if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
  SoundEngine.stop();

  resolveInstCurrency();
  state.t = 0;
  state.prices = [];
  state.impulses = [];
  state.tape = [];
  for (let i = 0; i < 40; i++) {
    state.t += 0.25;
    state.prices.push(computePrice(state.t));
  }
  state.currentPrice = state.prices[state.prices.length - 1];
  state.prevPrice = state.currentPrice;
  state.balance = INITIAL_BALANCE;
  state.instFund = INITIAL_INST_FUND;
  state.realizedPnl = 0;
  state.sessionTurnover = 0;
  state.position = null;
  state.roundTrips = [];
  state.timeLeft = SESSION_SECONDS;
  state.tickCount = 0;
  state.started = false;
  state.paused = true;
  state.ended = false;
  state.lossCutInProgress = false;
  state.lossCutBannerText = '';
  state.lossCutBannerUntil = 0;
  clearLossCutEffect();

  pushTape(state.currentPrice, true);
  renderOrderBook();
  updateUI();
  setTimeout(resizeCanvas, 20);
  if (showSettingsAfter) openSettingsModal();
}

// --- イベント登録 ---
pauseBtn.addEventListener('click', () => {
  if (state.ended) return;
  openSettingsModal();
});

startResumeBtn.addEventListener('click', closeSettingsAndRun);

randomStartBtn.addEventListener('click', () => {
  state.currencyKey = CURRENCY_KEYS[Math.floor(Math.random() * CURRENCY_KEYS.length)];
  state.instCurrencyMode = 'random';
  instCurrencySelect.value = 'random';
  state.level = Math.floor(Math.random() * 3) + 1;
  resetGame(false);
  closeSettingsAndRun();
});

resetBtn.addEventListener('click', () => resetGame(true));
finishGameBtn.addEventListener('click', finishSession);
playAgainBtn.addEventListener('click', () => resetGame(true));

buyBtn.addEventListener('click', () => openPosition('LONG'));
sellBtn.addEventListener('click', () => openPosition('SHORT'));
closeBtn.addEventListener('click', closePosition);
buyBtnMob.addEventListener('click', () => openPosition('LONG'));
sellBtnMob.addEventListener('click', () => openPosition('SHORT'));
closeBtnMob.addEventListener('click', closePosition);

soundToggleBtn.addEventListener('click', () => {
  const nextMuted = SoundEngine.toggleMute();
  state.soundOn = !nextMuted;
  syncSoundIcon();
});

disclaimerBtn.addEventListener('click', () => {
  state.paused = true;
  SoundEngine.pause();
  settingsModal.classList.add('hidden');
  disclaimerModal.classList.remove('hidden');
  updateUI();
});

acceptDisclaimerBtn.addEventListener('click', () => {
  if (skipDisclaimerCheck.checked) {
    try { localStorage.setItem(DISCLAIMER_KEY, '1'); } catch (e) {}
  }
  disclaimerModal.classList.add('hidden');
  // 注意事項の先は一時停止＋設定画面へ進む
  openSettingsModal();
});

document.querySelectorAll('.cur-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (state.position) return;
    state.currencyKey = btn.dataset.currency;
    renderSettingsUI();
    updateUI();
  });
});

instCurrencySelect.addEventListener('change', (e) => {
  state.instCurrencyMode = e.target.value;
  resolveInstCurrency();
  updateUI();
});

document.querySelectorAll('.lvl-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.level = Number(btn.dataset.level);
    SoundEngine.setTrack(getTargetTrackKey());
    renderSettingsUI();
    updateUI();
  });
});

document.querySelectorAll('.lev-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const lev = Number(btn.dataset.lev);
    if (!isLeverageUnlocked(lev)) return;
    state.leverage = lev;
    renderSettingsUI();
    updateUI();
  });
});

document.querySelectorAll('.qty-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.orderQty = Number(btn.dataset.qty);
    document.querySelectorAll('.qty-btn').forEach((b) => {
      const active = Number(b.dataset.qty) === state.orderQty;
      b.className = active
        ? 'qty-btn px-2 py-0.5 sm:px-2.5 sm:py-1 rounded text-[10px] sm:text-xs font-mono-num bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 font-bold'
        : 'qty-btn px-2 py-0.5 sm:px-2.5 sm:py-1 rounded text-[10px] sm:text-xs font-mono-num bg-slate-800 text-slate-300 border border-slate-700';
    });
  });
});

copyReportBtn.addEventListener('click', () => {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(lastKarteMarkdown);
    else {
      const ta = document.createElement('textarea');
      ta.value = lastKarteMarkdown;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    copyToast.classList.remove('hidden');
    setTimeout(() => copyToast.classList.add('hidden'), 2000);
  } catch (e) {}
});

downloadReportBtn.addEventListener('click', () => {
  try {
    const blob = new Blob([lastKarteMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener noreferrer';
    a.download = `beat_the_market_${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (e) {}
});

window.addEventListener('keydown', (e) => {
  if (!state.started || state.paused || state.ended) return;
  if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'b') openPosition('LONG');
  else if (k === 's') openPosition('SHORT');
  else if (k === 'c') closePosition();
});

window.addEventListener('resize', () => {
  resizeCanvas();
  renderOrderBook();
});

window.addEventListener('load', () => {
  syncSoundIcon();
  let accepted = false;
  try { accepted = localStorage.getItem(DISCLAIMER_KEY) === '1'; } catch (e) {}
  resetGame(false);
  if (!accepted) {
    disclaimerModal.classList.remove('hidden');
  } else {
    openSettingsModal();
  }
  setTimeout(resizeCanvas, 50);
});
