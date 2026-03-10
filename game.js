const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const fxCanvas = document.getElementById("fxLayer");
const fxCtx = fxCanvas.getContext("2d");

const modeSelect = document.getElementById("mode");
const speedRange = document.getElementById("speed");
const speedText = document.getElementById("speedText");
const startBtn = document.getElementById("startBtn");
const p1ScoreEl = document.getElementById("p1Score");
const p2ScoreEl = document.getElementById("p2Score");
const p1SpeedEl = document.getElementById("p1Speed");
const p2SpeedEl = document.getElementById("p2Speed");
const p2CardEl = p2ScoreEl.closest(".score-card");
const statusEl = document.getElementById("status");

const cellSize = 20;
const baseCols = canvas.width / cellSize;
const baseRows = canvas.height / cellSize;
const minCols = 16;
const minRows = 9;

const bgCanvas = document.createElement("canvas");
bgCanvas.width = canvas.width;
bgCanvas.height = canvas.height;
const bgCtx = bgCanvas.getContext("2d");

let running = false;
let paused = false;
let animationId = null;
let lastFrameTime = 0;
let logicAccumulator = 0;
let currentRenderTime = 0;
let cols = baseCols;
let rows = baseRows;
let boardOffsetX = 0;
let boardOffsetY = 0;

const MIN_FOOD_COUNT = 4;
const MAX_FOOD_COUNT = 9;

let foods = [];
let targetFoodCount = MIN_FOOD_COUNT;
let eatEffects = [];
let dashEffects = [];
let globalEatBursts = [];
let globalDeathBursts = [];
let globalDashBursts = [];
let globalFlash = 0;
let snakes = [];
let lastScores = { p1: 0, p2: 0 };

const DIRECTIONS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

function copyBody(body) {
  return body.map((part) => ({ x: part.x, y: part.y }));
}

function createSnake(x, y, direction, color, label) {
  const d = DIRECTIONS[direction];
  const body = [
    { x, y },
    { x: x - d.x, y: y - d.y },
    { x: x - d.x * 2, y: y - d.y * 2 },
  ];

  return {
    label,
    color,
    alive: true,
    direction,
    nextDirection: direction,
    turnQueue: [],
    body,
    prevBody: copyBody(body),
    speedFactor: 1,
    moveProgress: 0,
    dashCharges: 0,
    deathAt: null,
    deathBody: null,
    deathParticles: [],
    score: 0,
  };
}

function updateBoardGeometry(nextCols, nextRows) {
  cols = nextCols;
  rows = nextRows;
  boardOffsetX = (canvas.width - cols * cellSize) / 2;
  boardOffsetY = (canvas.height - rows * cellSize) / 2;
  buildBackground();
}

function resizeFxLayer() {
  const dpr = window.devicePixelRatio || 1;
  fxCanvas.width = Math.floor(window.innerWidth * dpr);
  fxCanvas.height = Math.floor(window.innerHeight * dpr);
  fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function localToViewport(localX, localY) {
  const rect = canvas.getBoundingClientRect();
  const x = rect.left + (localX / canvas.width) * rect.width;
  const y = rect.top + (localY / canvas.height) * rect.height;
  return { x, y };
}

function enqueueDash(snake) {
  if (!snake || !snake.alive) return;
  snake.dashCharges = Math.min(4, snake.dashCharges + 1);
}

function toPixelX(gridX) {
  return boardOffsetX + gridX * cellSize;
}

function toPixelY(gridY) {
  return boardOffsetY + gridY * cellSize;
}

function cellCenter(cell) {
  return {
    x: toPixelX(cell.x) + cellSize / 2,
    y: toPixelY(cell.y) + cellSize / 2,
  };
}

function translateSnakeInsideBounds(snake) {
  if (!snake || snake.body.length === 0) return;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  snake.body.forEach((part) => {
    minX = Math.min(minX, part.x);
    maxX = Math.max(maxX, part.x);
    minY = Math.min(minY, part.y);
    maxY = Math.max(maxY, part.y);
  });

  let dx = 0;
  let dy = 0;
  if (maxX >= cols) dx = cols - 1 - maxX;
  if (minX + dx < 0) dx += -(minX + dx);
  if (maxY >= rows) dy = rows - 1 - maxY;
  if (minY + dy < 0) dy += -(minY + dy);

  if (dx === 0 && dy === 0) return;

  snake.body = snake.body.map((part) => ({ x: part.x + dx, y: part.y + dy }));
  snake.prevBody = snake.prevBody.map((part) => ({ x: part.x + dx, y: part.y + dy }));
}

function updateBoardSizeByScore() {
  const totalScore = snakes.reduce((sum, snake) => sum + (snake.score ?? 0), 0);
  const shrinkSteps = totalScore * 2;
  const nextCols = Math.max(minCols, baseCols - shrinkSteps * 2);
  const nextRows = Math.max(minRows, baseRows - shrinkSteps);
  const changed = cols !== nextCols || rows !== nextRows;
  updateBoardGeometry(nextCols, nextRows);
  snakes.forEach((snake) => translateSnakeInsideBounds(snake));
  if (changed) {
    foods = foods.filter((food) => food.x >= 0 && food.x < cols && food.y >= 0 && food.y < rows);
    ensureFoodPool();
  }
}

function buildBackground() {
  bgCtx.fillStyle = "#ffffff";
  bgCtx.fillRect(0, 0, bgCanvas.width, bgCanvas.height);

  bgCtx.strokeStyle = "#ead9c3";
  bgCtx.lineWidth = 1;

  for (let x = 0; x <= cols; x += 1) {
    const px = toPixelX(x) + 0.5;
    bgCtx.beginPath();
    bgCtx.moveTo(px, boardOffsetY);
    bgCtx.lineTo(px, boardOffsetY + rows * cellSize);
    bgCtx.stroke();
  }

  for (let y = 0; y <= rows; y += 1) {
    const py = toPixelY(y) + 0.5;
    bgCtx.beginPath();
    bgCtx.moveTo(boardOffsetX, py);
    bgCtx.lineTo(boardOffsetX + cols * cellSize, py);
    bgCtx.stroke();
  }

  bgCtx.strokeStyle = "#d6bb9f";
  bgCtx.lineWidth = 2;
  bgCtx.strokeRect(boardOffsetX, boardOffsetY, cols * cellSize, rows * cellSize);
}

function resetGame() {
  const mode = modeSelect.value;
  updateBoardGeometry(baseCols, baseRows);
  snakes = [];
  foods = [];
  eatEffects = [];
  dashEffects = [];
  globalEatBursts = [];
  globalDeathBursts = [];
  globalDashBursts = [];
  globalFlash = 0;
  lastScores = { p1: 0, p2: 0 };
  targetFoodCount =
    MIN_FOOD_COUNT + Math.floor(Math.random() * (MAX_FOOD_COUNT - MIN_FOOD_COUNT + 1));
  const midY = Math.floor(rows / 2);
  const p1X = Math.floor(cols * 0.25);
  const p2X = Math.floor(cols * 0.75);

  snakes.push(createSnake(p1X, midY, "right", "#de6b48", "P1"));

  if (mode === "duo") {
    snakes.push(createSnake(p2X, midY, "left", "#2f7a78", "P2"));
    p2CardEl.style.visibility = "visible";
    p2CardEl.style.opacity = "1";
  } else {
    p2CardEl.style.visibility = "hidden";
    p2CardEl.style.opacity = "0.45";
  }

  ensureFoodPool();
  updateScoreboard();
  running = true;
  paused = false;
  logicAccumulator = 0;
  statusEl.textContent = "游戏进行中";

  startLoop();
  draw(1);
}

function getTickDelay() {
  return Number(speedRange.value);
}

function applySpeed() {
  speedText.textContent = `${getTickDelay()} ms/步`;
  logicAccumulator = Math.min(logicAccumulator, getTickDelay());
}

function startLoop() {
  if (animationId !== null) {
    cancelAnimationFrame(animationId);
  }
  lastFrameTime = performance.now();
  animationId = requestAnimationFrame(frameLoop);
}

function frameLoop(timestamp) {
  currentRenderTime = timestamp;
  const frameDelta = Math.min(timestamp - lastFrameTime, 120);
  lastFrameTime = timestamp;

  if (running && !paused) {
    logicAccumulator += frameDelta;
    const step = getTickDelay();

    while (logicAccumulator >= step && running) {
      advanceGame();
      logicAccumulator -= step;
    }
  }

  const alpha = running && !paused ? logicAccumulator / getTickDelay() : 1;
  draw(alpha);
  animationId = requestAnimationFrame(frameLoop);
}

function spawnFood() {
  for (let attempts = 0; attempts < 1200; attempts += 1) {
    const candidate = {
      x: Math.floor(Math.random() * cols),
      y: Math.floor(Math.random() * rows),
    };

    const occupiedBySnake = snakes.some((snake) =>
      snake.body.some((part) => part.x === candidate.x && part.y === candidate.y)
    );

    if (occupiedBySnake) continue;

    const occupiedByFood = foods.some((food) => food.x === candidate.x && food.y === candidate.y);
    if (occupiedByFood) continue;

    foods.push(candidate);
    return;
  }
}

function ensureFoodPool() {
  while (foods.length < targetFoodCount) {
    const before = foods.length;
    spawnFood();
    if (foods.length === before) {
      break;
    }
  }
}

function relocateAllFoods() {
  const count = foods.length;
  foods = [];
  for (let i = 0; i < count; i += 1) {
    spawnFood();
  }
}

function createEatParticles(x, y, color) {
  const particles = [];
  const count = 16;
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.25;
    const speed = 0.08 + Math.random() * 0.18;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.05,
      life: 0.5 + Math.random() * 0.45,
      size: 1.2 + Math.random() * 2.8,
      color: i % 2 === 0 ? "#ffd166" : shadeColor(color, 28 + Math.random() * 26),
    });
  }
  return particles;
}

function triggerEatEffect(cell, snakeColor) {
  const center = cellCenter(cell);
  const cx = center.x;
  const cy = center.y;
  eatEffects.push({
    x: cx,
    y: cy,
    at: currentRenderTime || performance.now(),
    color: snakeColor,
    particles: createEatParticles(cx, cy, snakeColor),
  });

  const vp = localToViewport(cx, cy);
  const particles = [];
  for (let i = 0; i < 18; i += 1) {
    const angle = (Math.PI * 2 * i) / 18 + Math.random() * 0.2;
    const speed = 0.12 + Math.random() * 0.24;
    particles.push({
      x: vp.x,
      y: vp.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.08,
      size: 2 + Math.random() * 3,
      life: 0.45 + Math.random() * 0.4,
      color: i % 2 === 0 ? "#ffe082" : shadeColor(snakeColor, 24 + Math.random() * 20),
    });
  }
  globalEatBursts.push({
    x: vp.x,
    y: vp.y,
    at: currentRenderTime || performance.now(),
    color: snakeColor,
    particles,
  });
}

function triggerDashEffect(fromCell, toCell, snakeColor) {
  const fromCenter = cellCenter(fromCell);
  const toCenter = cellCenter(toCell);
  const now = currentRenderTime || performance.now();

  dashEffects.push({
    x1: fromCenter.x,
    y1: fromCenter.y,
    x2: toCenter.x,
    y2: toCenter.y,
    color: snakeColor,
    at: now,
  });

  const fromVp = localToViewport(fromCenter.x, fromCenter.y);
  const toVp = localToViewport(toCenter.x, toCenter.y);
  globalDashBursts.push({
    x1: fromVp.x,
    y1: fromVp.y,
    x2: toVp.x,
    y2: toVp.y,
    color: snakeColor,
    at: now,
  });
}

function isOpposite(a, b) {
  return (
    (a === "up" && b === "down") ||
    (a === "down" && b === "up") ||
    (a === "left" && b === "right") ||
    (a === "right" && b === "left")
  );
}

function setDirection(snake, direction) {
  if (!snake || !snake.alive) return;
  const planned =
    snake.turnQueue.length > 0 ? snake.turnQueue[snake.turnQueue.length - 1] : snake.nextDirection;

  if (direction === planned) return;
  if (isOpposite(planned, direction)) return;

  // Buffer quick consecutive turns so high speed movement stays responsive.
  if (snake.turnQueue.length < 2) {
    snake.turnQueue.push(direction);
  }
}

function adjustSnakeSpeed(snake, delta) {
  if (!snake || !snake.alive) return;
  const minSpeed = 0.35;
  const maxSpeed = 2.4;
  snake.speedFactor = Math.min(maxSpeed, Math.max(minSpeed, snake.speedFactor + delta));
}

function easeSnakeSpeed(snake) {
  if (!snake || !snake.alive) return;
  snake.speedFactor += (1 - snake.speedFactor) * 0.18;
}

function hitWall(head) {
  return head.x < 0 || head.x >= cols || head.y < 0 || head.y >= rows;
}

function markSnakeDead(snake) {
  if (!snake || !snake.alive) return;
  snake.alive = false;
  snake.deathAt = currentRenderTime || performance.now();
  snake.deathBody = copyBody(snake.body);
  snake.deathParticles = createDeathParticles(snake);

  const head = snake.deathBody[0];
  if (head) {
    const center = cellCenter(head);
    const vp = localToViewport(center.x, center.y);
    const particles = [];
    const count = 120;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.16 + Math.random() * 0.6;
      const spark = i % 6 === 0;
      particles.push({
        x: vp.x,
        y: vp.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (spark ? 0.2 : 0.11),
        size: spark ? 2.5 + Math.random() * 4.5 : 1.8 + Math.random() * 3.2,
        life: spark ? 0.9 + Math.random() * 0.8 : 0.55 + Math.random() * 0.8,
        color: spark ? "#fff4d6" : shadeColor(snake.color, 18 + Math.random() * 40),
      });
    }
    globalDeathBursts.push({
      x: vp.x,
      y: vp.y,
      at: currentRenderTime || performance.now(),
      color: snake.color,
      particles,
    });
    globalFlash = Math.min(1, globalFlash + 0.75);
  }
}

function drawGlobalOverlay() {
  fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

  const eatDuration = 560;
  globalEatBursts = globalEatBursts.filter((b) => currentRenderTime - b.at < eatDuration);
  globalEatBursts.forEach((burst) => {
    const elapsed = currentRenderTime - burst.at;
    const t = Math.min(1, elapsed / eatDuration);
    const fade = 1 - t;

    fxCtx.save();
    fxCtx.globalAlpha = fade * 0.75;
    fxCtx.strokeStyle = shadeColor(burst.color, 26);
    fxCtx.lineWidth = 2 + t * 4;
    fxCtx.beginPath();
    fxCtx.arc(burst.x, burst.y, 12 + t * 58, 0, Math.PI * 2);
    fxCtx.stroke();
    fxCtx.restore();

    fxCtx.save();
    burst.particles.forEach((p) => {
      const lifeMs = eatDuration * p.life;
      const pt = elapsed / lifeMs;
      if (pt >= 1) return;
      const x = p.x + p.vx * elapsed;
      const y = p.y + p.vy * elapsed + 0.00028 * elapsed * elapsed;
      fxCtx.globalAlpha = (1 - pt) * 0.9;
      fxCtx.fillStyle = p.color;
      fxCtx.beginPath();
      fxCtx.arc(x, y, p.size * (1 - pt * 0.25), 0, Math.PI * 2);
      fxCtx.fill();
    });
    fxCtx.restore();
  });

  const deathDuration = 1500;
  globalDeathBursts = globalDeathBursts.filter((b) => currentRenderTime - b.at < deathDuration);
  globalDeathBursts.forEach((burst) => {
    const elapsed = currentRenderTime - burst.at;
    const t = Math.min(1, elapsed / deathDuration);
    const fade = 1 - t;

    fxCtx.save();
    fxCtx.globalAlpha = fade * 0.9;
    fxCtx.strokeStyle = "rgba(255,120,86,0.9)";
    fxCtx.lineWidth = 3 + t * 14;
    fxCtx.beginPath();
    fxCtx.arc(burst.x, burst.y, 24 + t * 360, 0, Math.PI * 2);
    fxCtx.stroke();

    fxCtx.strokeStyle = "rgba(255,224,158,0.8)";
    fxCtx.lineWidth = 2 + t * 11;
    fxCtx.beginPath();
    fxCtx.arc(burst.x, burst.y, 10 + t * 250, 0, Math.PI * 2);
    fxCtx.stroke();
    fxCtx.restore();

    fxCtx.save();
    burst.particles.forEach((p) => {
      const lifeMs = deathDuration * p.life;
      const pt = elapsed / lifeMs;
      if (pt >= 1) return;
      const x = p.x + p.vx * elapsed;
      const y = p.y + p.vy * elapsed + 0.00035 * elapsed * elapsed;
      fxCtx.globalAlpha = (1 - pt) * 0.95;
      fxCtx.fillStyle = p.color;
      fxCtx.beginPath();
      fxCtx.arc(x, y, p.size * (1 - pt * 0.3), 0, Math.PI * 2);
      fxCtx.fill();
    });
    fxCtx.restore();
  });

  const dashDuration = 300;
  globalDashBursts = globalDashBursts.filter((b) => currentRenderTime - b.at < dashDuration);
  globalDashBursts.forEach((burst) => {
    const elapsed = currentRenderTime - burst.at;
    const t = Math.min(1, elapsed / dashDuration);
    const fade = 1 - t;
    const dx = burst.x2 - burst.x1;
    const dy = burst.y2 - burst.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    fxCtx.save();
    const slashSpread = (1 - t) * 18;
    fxCtx.globalAlpha = 0.8 * fade;
    fxCtx.strokeStyle = shadeColor(burst.color, 28);
    fxCtx.lineWidth = 3 + fade * 8;
    fxCtx.beginPath();
    fxCtx.moveTo(burst.x1 + nx * slashSpread, burst.y1 + ny * slashSpread);
    fxCtx.lineTo(burst.x2 + nx * slashSpread * 0.35, burst.y2 + ny * slashSpread * 0.35);
    fxCtx.stroke();
    fxCtx.beginPath();
    fxCtx.moveTo(burst.x1 - nx * slashSpread, burst.y1 - ny * slashSpread);
    fxCtx.lineTo(burst.x2 - nx * slashSpread * 0.35, burst.y2 - ny * slashSpread * 0.35);
    fxCtx.stroke();

    fxCtx.strokeStyle = "rgba(255,250,210,0.95)";
    fxCtx.lineWidth = 1.6 + fade * 2.8;
    fxCtx.beginPath();
    fxCtx.moveTo(burst.x1, burst.y1);
    fxCtx.lineTo(burst.x2, burst.y2);
    fxCtx.stroke();

    fxCtx.fillStyle = `rgba(255,245,205,${0.55 * fade})`;
    fxCtx.beginPath();
    fxCtx.ellipse(burst.x1, burst.y1, 8 + fade * 16, 4 + fade * 7, Math.atan2(dy, dx), 0, Math.PI * 2);
    fxCtx.fill();

    fxCtx.strokeStyle = `rgba(255,255,235,${0.9 * fade})`;
    fxCtx.lineWidth = 2.2 + fade * 3.5;
    fxCtx.beginPath();
    fxCtx.arc(burst.x2, burst.y2, 8 + (1 - t) * 14, 0, Math.PI * 2);
    fxCtx.stroke();
    fxCtx.restore();
  });

  if (globalFlash > 0.01) {
    fxCtx.fillStyle = `rgba(255,245,220,${globalFlash * 0.25})`;
    fxCtx.fillRect(0, 0, window.innerWidth, window.innerHeight);
    fxCtx.fillStyle = `rgba(255,96,68,${globalFlash * 0.12})`;
    fxCtx.fillRect(0, 0, window.innerWidth, window.innerHeight);
    globalFlash *= 0.88;
  }
}

function createDeathParticles(snake) {
  const body = snake.deathBody || snake.body;
  const head = body[0];
  if (!head) return [];

  const center = cellCenter(head);
  const cx = center.x;
  const cy = center.y;
  const particles = [];
  const count = 82;

  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.09 + Math.random() * 0.45;
    const spark = i % 5 === 0;
    particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (spark ? 0.14 : 0.08),
      life: spark ? 0.7 + Math.random() * 0.8 : 0.45 + Math.random() * 0.75,
      size: spark ? 2.4 + Math.random() * 4.8 : 1.4 + Math.random() * 3.6,
      color: spark
        ? "#fff4d6"
        : i % 3 === 0
          ? "#ffd166"
          : shadeColor(snake.color, 20 + Math.random() * 28),
    });
  }

  return particles;
}

function moveSnakeOneCell(snake) {
  const v = DIRECTIONS[snake.direction];
  const newHead = { x: snake.body[0].x + v.x, y: snake.body[0].y + v.y };

  if (hitWall(newHead)) {
    markSnakeDead(snake);
    return false;
  }

  const eatenFoodIndex = foods.findIndex((food) => newHead.x === food.x && newHead.y === food.y);
  const eaten = eatenFoodIndex !== -1;
  snake.body.unshift(newHead);

  if (eaten) {
    snake.score += 1;
    triggerEatEffect(newHead, snake.color);
    foods.splice(eatenFoodIndex, 1);
    relocateAllFoods();
    ensureFoodPool();
  } else {
    snake.body.pop();
  }
  return true;
}

function advanceSnakeByCells(snake, cells) {
  for (let i = 0; i < cells; i += 1) {
    if (!moveSnakeOneCell(snake)) {
      return false;
    }
  }
  return true;
}

function advanceGame() {
  if (!running || paused) return;

  snakes.forEach((snake) => {
    snake.prevBody = copyBody(snake.body);

    if (!snake.alive) return;

    easeSnakeSpeed(snake);
    snake.moveProgress += snake.speedFactor;
    const moveSteps = Math.min(5, Math.floor(snake.moveProgress));
    snake.moveProgress -= moveSteps;

    for (let step = 0; step < moveSteps; step += 1) {
      if (snake.turnQueue.length > 0) {
        const queuedDirection = snake.turnQueue.shift();
        if (!isOpposite(snake.direction, queuedDirection)) {
          snake.direction = queuedDirection;
        }
      }
      snake.nextDirection = snake.direction;

      const isDash = snake.dashCharges > 0;
      const dashStart = isDash ? { ...snake.body[0] } : null;
      const cells = isDash ? 2 : 1;
      if (isDash) snake.dashCharges -= 1;

      if (!advanceSnakeByCells(snake, cells)) {
        return;
      }

      if (isDash && dashStart) {
        triggerDashEffect(dashStart, snake.body[0], snake.color);
      }
    }
  });

  detectCollisions();
  updateScoreboard();
  evaluateGameState();
}

function detectCollisions() {
  const aliveSnakes = snakes.filter((s) => s.alive);

  aliveSnakes.forEach((snake) => {
    const head = snake.body[0];

    for (let i = 1; i < snake.body.length; i += 1) {
      if (head.x === snake.body[i].x && head.y === snake.body[i].y) {
        markSnakeDead(snake);
        return;
      }
    }

    snakes.forEach((other) => {
      if (!other.alive || other === snake) return;
      for (let i = 0; i < other.body.length; i += 1) {
        if (head.x === other.body[i].x && head.y === other.body[i].y) {
          markSnakeDead(snake);
          return;
        }
      }
    });
  });

  if (snakes.length === 2 && snakes[0].alive && snakes[1].alive) {
    const h1 = snakes[0].body[0];
    const h2 = snakes[1].body[0];
    if (h1.x === h2.x && h1.y === h2.y) {
      markSnakeDead(snakes[0]);
      markSnakeDead(snakes[1]);
    }
  }
}

function evaluateGameState() {
  const mode = modeSelect.value;

  if (mode === "single") {
    if (!snakes[0].alive) {
      running = false;
      statusEl.textContent = `游戏结束，得分: ${snakes[0].score}`;
    }
    return;
  }

  const alive = snakes.filter((s) => s.alive);

  if (alive.length === 0) {
    running = false;
    statusEl.textContent = "平局：两条蛇都阵亡了";
  } else if (alive.length === 1) {
    running = false;
    statusEl.textContent = `${alive[0].label} 获胜`;
  }
}

function updateScoreboard() {
  const p1 = snakes[0]?.score ?? 0;
  const p2 = snakes[1]?.score ?? 0;

  p1ScoreEl.textContent = `${p1}`;
  p2ScoreEl.textContent = `${p2}`;
  p1SpeedEl.textContent = `速度 x${(snakes[0]?.speedFactor ?? 1).toFixed(2)}`;
  p2SpeedEl.textContent = `速度 x${(snakes[1]?.speedFactor ?? 1).toFixed(2)}`;

  if (p1 > lastScores.p1) triggerScorePop(p1ScoreEl);
  if (p2 > lastScores.p2) triggerScorePop(p2ScoreEl);
  lastScores = { p1, p2 };
  updateBoardScale();
}

function triggerScorePop(el) {
  el.classList.remove("pop");
  void el.offsetWidth;
  el.classList.add("pop");
}

function updateBoardScale() {
  updateBoardSizeByScore();
}

function getInterpolatedPart(snake, index, alpha) {
  const current = snake.body[index];
  if (!current) return null;

  const prev = snake.prevBody[index] ?? current;
  return {
    x: prev.x + (current.x - prev.x) * alpha,
    y: prev.y + (current.y - prev.y) * alpha,
  };
}

function drawSnake(snake, alpha) {
  const head = getInterpolatedPart(snake, 0, alpha);
  const tail = getInterpolatedPart(snake, snake.body.length - 1, alpha);

  for (let i = 1; i < snake.body.length - 1; i += 1) {
    const part = getInterpolatedPart(snake, i, alpha);
    if (part) {
      drawRoundedSegment(part, snake.color, cellSize * 0.14);
    }
  }

  if (tail) {
    drawTail(snake, tail, alpha);
  }

  if (head) {
    drawHead(snake, head);
  }
}

function drawRoundedSegment(part, color, radius) {
  drawRoundedSegmentScaled(part, color, radius, 1);
}

function drawRoundedSegmentScaled(part, color, radius, scale) {
  const base = cellSize - 2;
  const size = base * scale;
  const offset = (cellSize - size) / 2;
  const x = toPixelX(part.x) + offset;
  const y = toPixelY(part.y) + offset;
  const w = size;
  const h = size;
  const r = Math.min(radius, w / 2, h / 2);

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
  ctx.fill();
}

function drawDeathEffect(snake) {
  if (!snake.deathAt) return;
  const duration = 1200;
  const t = Math.min(1, (currentRenderTime - snake.deathAt) / duration);
  if (t >= 1) return;

  const fade = 1 - t;
  const pulseScale = 1 + Math.sin(t * 28) * 0.2;
  const body = snake.deathBody || snake.body;

  ctx.save();
  ctx.globalAlpha = fade * 0.95;
  body.forEach((part, index) => {
    const color = shadeColor(snake.color, index === 0 ? 20 : 10);
    const radius = cellSize * (index === 0 ? 0.24 : 0.14);
    drawRoundedSegmentScaled(part, color, radius, pulseScale);
  });
  ctx.restore();

  const head = body[0];
  if (!head) return;
  const headCenter = cellCenter(head);
  const cx = headCenter.x;
  const cy = headCenter.y;

  ctx.save();
  ctx.fillStyle = `rgba(255, 96, 76, ${0.34 * fade})`;
  ctx.beginPath();
  ctx.arc(cx, cy, cellSize * (0.9 + t * 2.5), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(255, 82, 68, ${0.95 * fade})`;
  ctx.lineWidth = 2.4 + t * 8.5;
  ctx.beginPath();
  ctx.arc(cx, cy, cellSize * (0.35 + t * 2.1), 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(255, 184, 78, ${0.88 * fade})`;
  ctx.lineWidth = 1.8 + t * 6.6;
  ctx.beginPath();
  ctx.arc(cx, cy, cellSize * (0.24 + t * 1.6), 0, Math.PI * 2);
  ctx.stroke();

  const rayCount = 10;
  ctx.strokeStyle = `rgba(255, 235, 180, ${0.75 * fade})`;
  ctx.lineWidth = 1.2 + fade * 1.8;
  for (let i = 0; i < rayCount; i += 1) {
    const ang = (Math.PI * 2 * i) / rayCount + t * 12;
    const r1 = cellSize * (0.2 + t * 0.8);
    const r2 = cellSize * (0.55 + t * 2.5);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
    ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
    ctx.stroke();
  }

  ctx.globalAlpha = 0.8 * fade;
  ctx.strokeStyle = "#ff4f3f";
  ctx.lineWidth = 2;
  const cross = cellSize * (0.08 + t * 0.24);
  ctx.beginPath();
  ctx.moveTo(cx - cross, cy - cross);
  ctx.lineTo(cx + cross, cy + cross);
  ctx.moveTo(cx + cross, cy - cross);
  ctx.lineTo(cx - cross, cy + cross);
  ctx.stroke();
  ctx.restore();

  const elapsed = currentRenderTime - snake.deathAt;
  const gravity = 0.0003;
  ctx.save();
  snake.deathParticles.forEach((p) => {
    const lifeDuration = duration * p.life;
    const pt = elapsed / lifeDuration;
    if (pt >= 1) return;

    const x = p.x + p.vx * elapsed;
    const y = p.y + p.vy * elapsed + gravity * elapsed * elapsed;
    const alpha = (1 - pt) * (1.1 - t * 0.3);
    ctx.fillStyle = p.color;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, p.size * (1 - pt * 0.35), 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

function drawHead(snake, part) {
  const headColor = shadeColor(snake.color, -18);
  drawRoundedSegment(part, headColor, cellSize * 0.24);

  const center = cellCenter(part);
  const centerX = center.x;
  const centerY = center.y;
  const eyeGap = cellSize * 0.14;
  const eyeForward = cellSize * 0.15;
  const eyeRadius = cellSize * 0.06;

  let axisX = 1;
  let axisY = 0;
  if (snake.direction === "left" || snake.direction === "right") {
    axisX = 0;
    axisY = 1;
  }

  const dir = DIRECTIONS[snake.direction];
  const eyeBaseX = centerX + dir.x * eyeForward;
  const eyeBaseY = centerY + dir.y * eyeForward;

  ctx.fillStyle = "#fffef6";
  ctx.beginPath();
  ctx.arc(eyeBaseX + axisX * eyeGap, eyeBaseY + axisY * eyeGap, eyeRadius * 1.45, 0, Math.PI * 2);
  ctx.arc(eyeBaseX - axisX * eyeGap, eyeBaseY - axisY * eyeGap, eyeRadius * 1.45, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#2b1d14";
  ctx.beginPath();
  ctx.arc(eyeBaseX + axisX * eyeGap, eyeBaseY + axisY * eyeGap, eyeRadius, 0, Math.PI * 2);
  ctx.arc(eyeBaseX - axisX * eyeGap, eyeBaseY - axisY * eyeGap, eyeRadius, 0, Math.PI * 2);
  ctx.fill();
}

function drawTail(snake, tail, alpha) {
  drawRoundedSegment(tail, shadeColor(snake.color, 8), cellSize * 0.22);

  const prev = getInterpolatedPart(snake, snake.body.length - 2, alpha);
  if (!prev) return;

  const dirX = tail.x - prev.x;
  const dirY = tail.y - prev.y;
  const len = Math.hypot(dirX, dirY) || 1;
  const center = cellCenter(tail);
  const centerX = center.x;
  const centerY = center.y;
  const tipX = centerX + (dirX / len) * (cellSize * 0.42);
  const tipY = centerY + (dirY / len) * (cellSize * 0.42);

  ctx.fillStyle = shadeColor(snake.color, 12);
  ctx.beginPath();
  ctx.arc(tipX, tipY, cellSize * 0.14, 0, Math.PI * 2);
  ctx.fill();
}

function shadeColor(hex, percent) {
  const n = Number.parseInt(hex.slice(1), 16);
  const amt = Math.round(2.55 * percent);
  const r = Math.min(255, Math.max(0, (n >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 0x00ff) + amt));
  const b = Math.min(255, Math.max(0, (n & 0x0000ff) + amt));
  return `rgb(${r},${g},${b})`;
}

function drawFood(food) {
  ctx.fillStyle = "#f2b134";
  const pad = 4;
  ctx.fillRect(
    toPixelX(food.x) + pad,
    toPixelY(food.y) + pad,
    cellSize - pad * 2,
    cellSize - pad * 2
  );
}

function drawEatEffects() {
  const duration = 520;
  eatEffects = eatEffects.filter((effect) => currentRenderTime - effect.at < duration);

  eatEffects.forEach((effect) => {
    const elapsed = currentRenderTime - effect.at;
    const t = Math.min(1, elapsed / duration);
    const fade = 1 - t;

    ctx.save();
    ctx.globalAlpha = fade * 0.9;
    ctx.fillStyle = shadeColor(effect.color, 35);
    ctx.beginPath();
    ctx.arc(effect.x, effect.y, cellSize * (0.25 + t * 1.1), 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 232, 167, ${fade * 0.95})`;
    ctx.lineWidth = 1.4 + t * 3.2;
    ctx.beginPath();
    ctx.arc(effect.x, effect.y, cellSize * (0.15 + t * 0.95), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    effect.particles.forEach((p) => {
      const lifeDuration = duration * p.life;
      const pt = elapsed / lifeDuration;
      if (pt >= 1) return;

      const x = p.x + p.vx * elapsed;
      const y = p.y + p.vy * elapsed + 0.0002 * elapsed * elapsed;
      const alpha = (1 - pt) * 0.9;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(x, y, p.size * (1 - pt * 0.35), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  });
}

function drawDashEffects() {
  const duration = 260;
  dashEffects = dashEffects.filter((fx) => currentRenderTime - fx.at < duration);

  dashEffects.forEach((fx) => {
    const elapsed = currentRenderTime - fx.at;
    const t = Math.min(1, elapsed / duration);
    const fade = 1 - t;
    const dx = fx.x2 - fx.x1;
    const dy = fx.y2 - fx.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const slash = (1 - t) * 8;

    ctx.save();
    ctx.globalAlpha = 0.9 * fade;
    ctx.strokeStyle = shadeColor(fx.color, 34);
    ctx.lineWidth = 2.5 + fade * 4.5;
    ctx.beginPath();
    ctx.moveTo(fx.x1 + nx * slash, fx.y1 + ny * slash);
    ctx.lineTo(fx.x2 + nx * slash * 0.25, fx.y2 + ny * slash * 0.25);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx.x1 - nx * slash, fx.y1 - ny * slash);
    ctx.lineTo(fx.x2 - nx * slash * 0.25, fx.y2 - ny * slash * 0.25);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,250,215,0.95)";
    ctx.lineWidth = 1.4 + fade * 1.8;
    ctx.beginPath();
    ctx.moveTo(fx.x1, fx.y1);
    ctx.lineTo(fx.x2, fx.y2);
    ctx.stroke();

    ctx.fillStyle = `rgba(255,245,205,${0.55 * fade})`;
    ctx.beginPath();
    ctx.arc(fx.x2, fx.y2, 3 + fade * 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
}

function draw(alpha) {
  let shock = 0;
  snakes.forEach((snake) => {
    if (!snake.deathAt) return;
    const s = Math.max(0, 1 - (currentRenderTime - snake.deathAt) / 620);
    shock = Math.max(shock, s);
  });

  ctx.save();
  if (shock > 0.01) {
    const amp = shock * 15;
    ctx.translate(
      Math.sin(currentRenderTime * 0.16) * amp + (Math.random() - 0.5) * shock * 3,
      Math.cos(currentRenderTime * 0.22) * amp * 0.8 + (Math.random() - 0.5) * shock * 3
    );
  }

  ctx.drawImage(bgCanvas, 0, 0);
  foods.forEach((food) => drawFood(food));
  drawEatEffects();
  drawDashEffects();
  snakes.forEach((snake) => {
    if (snake.alive) {
      drawSnake(snake, alpha);
    } else {
      drawDeathEffect(snake);
    }
  });

  if (shock > 0.01) {
    ctx.fillStyle = `rgba(255, 250, 236, ${shock * 0.4})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = `rgba(255, 84, 54, ${shock * 0.12})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.restore();
  drawGlobalOverlay();
}

function togglePause() {
  if (!running) return;
  paused = !paused;
  statusEl.textContent = paused ? "已暂停（空格继续）" : "游戏进行中";
}

function handleDirectionOrSpeed(snake, direction) {
  if (!snake || !snake.alive) return;
  if (direction === snake.direction) {
    enqueueDash(snake);
    adjustSnakeSpeed(snake, 0.08);
    return;
  }
  if (isOpposite(snake.direction, direction)) {
    adjustSnakeSpeed(snake, -0.2);
    return;
  }
  setDirection(snake, direction);
}

window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Enter"].includes(e.key)) {
    e.preventDefault();
  }

  if (e.key === "Enter") {
    resetGame();
    return;
  }

  if (e.key === " ") {
    togglePause();
    return;
  }

  const p1 = snakes[0];
  const p2 = snakes[1];

  switch (e.key) {
    case "ArrowUp":
      handleDirectionOrSpeed(p1, "up");
      break;
    case "ArrowDown":
      handleDirectionOrSpeed(p1, "down");
      break;
    case "ArrowLeft":
      handleDirectionOrSpeed(p1, "left");
      break;
    case "ArrowRight":
      handleDirectionOrSpeed(p1, "right");
      break;
    case "w":
    case "W":
      handleDirectionOrSpeed(p2, "up");
      break;
    case "s":
    case "S":
      handleDirectionOrSpeed(p2, "down");
      break;
    case "a":
    case "A":
      handleDirectionOrSpeed(p2, "left");
      break;
    case "d":
    case "D":
      handleDirectionOrSpeed(p2, "right");
      break;
    default:
      break;
  }
});

startBtn.addEventListener("click", resetGame);
speedRange.addEventListener("input", applySpeed);
window.addEventListener("resize", resizeFxLayer);

buildBackground();
resizeFxLayer();
applySpeed();
resetGame();
