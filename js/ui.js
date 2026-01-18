/**
 * FRC Shooter Calculator - UI Module
 * Rendering, input handling, and UI update functions
 *
 * Dependencies: constants.js must be loaded first (provides INPUT_IDS, PIXELS_PER_METER)
 *
 * Exports (global): isDarkMode, drawWorld, calculateFlywheelDesign, updateStatStatus,
 * readNum, getInputs, syncInputs, switchMode, updateUI
 */

// Canvas references are owned by main.js and set via initCanvas()
// We use window.* to access them as globals

/**
 * Initialize canvas references (stores on window for cross-module access)
 * @param {HTMLCanvasElement} canvasEl - The canvas element
 * @param {CanvasRenderingContext2D} ctxRef - The 2D rendering context
 */
function initCanvas(canvasEl, ctxRef) {
  window._frcCanvas = canvasEl;
  window._frcCtx = ctxRef;
}

/**
 * Check if dark mode is active
 * @returns {boolean} True if dark mode is enabled
 */
function isDarkMode() {
  return document.body.classList.contains("dark");
}

/**
 * Draw the world environment on canvas (grid, ground, target hoop)
 * @param {number} tx - Target X distance in meters
 * @param {number} ty - Target Y height in meters
 * @param {number} hd - Hoop diameter in meters
 */
function drawWorld(tx, ty, hd) {
  const canvas = window._frcCanvas;
  const ctx = window._frcCtx;
  const dark = isDarkMode();
  ctx.strokeStyle = dark ? "#334155" : "#f1f5f9";
  ctx.lineWidth = 1;

  // Draw vertical grid lines
  for (let x = 0; x < canvas.width; x += PIXELS_PER_METER) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }

  // Draw horizontal grid lines
  for (let y = canvas.height; y > 0; y -= PIXELS_PER_METER) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Draw ground line
  const groundY = canvas.height - 40;
  ctx.strokeStyle = dark ? "#475569" : "#cbd5e1";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(canvas.width, groundY);
  ctx.stroke();

  // Draw shooter platform
  ctx.fillStyle = dark ? "#94a3b8" : "#64748b";
  ctx.fillRect(30, groundY - 15, 20, 15);

  // Calculate target position in pixels
  const targetPixX = 40 + tx * PIXELS_PER_METER;
  const targetPixY = groundY - ty * PIXELS_PER_METER;
  const hoopRadPix = (hd / 2) * PIXELS_PER_METER;

  // Draw target hoop line
  ctx.strokeStyle = "#ef4444";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(targetPixX - hoopRadPix, targetPixY);
  ctx.lineTo(targetPixX + hoopRadPix, targetPixY);
  ctx.stroke();

  // Draw target area glow
  ctx.fillStyle = dark
    ? "rgba(239, 68, 68, 0.15)"
    : "rgba(239, 68, 68, 0.05)";
  ctx.beginPath();
  ctx.arc(targetPixX, targetPixY, hoopRadPix, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Calculate and display flywheel design feasibility
 * Determines if the target MOI is achievable with given dimensions
 * @returns {boolean} True if the design is physically possible
 */
function calculateFlywheelDesign() {
  let moi = parseFloat(document.getElementById("moi").value);
  if (moi < 0) moi = 0.0001;

  let odM = parseFloat(document.getElementById("designOD").value);
  if (odM <= 0) odM = 0.01;

  const ro = odM / 2;
  let wMm = parseFloat(document.getElementById("designWidth").value);
  if (wMm <= 0) wMm = 1;

  const w = wMm / 1000;
  const matType = document.getElementById("designMat").value;
  let density;
  if (matType === "steel") density = 7850;
  else if (matType === "aluminum") density = 2700;
  else if (matType === "brass") density = 8530; // 8530 kg/m^3 for Brass
  else density = 7850;

  // Max Possible MOI (Solid Disk)
  // I_solid = 0.5 * M * R^2 = 0.5 * (rho * pi * R^2 * w) * R^2 = 0.5 * pi * rho * w * R^4
  const maxMOI = 0.5 * Math.PI * density * w * Math.pow(ro, 4);

  const calcMassEl = document.getElementById("calcMass");
  const calcIDEl = document.getElementById("calcID");
  const calcMaxEl = document.getElementById("calcMaxMOI");
  const calcResEl = document.getElementById("calcResult");
  const boxEl = document.getElementById("flywheelDesigner");

  calcMaxEl.textContent = maxMOI.toFixed(5) + " kgm²";

  let isPossible = true;

  if (moi > maxMOI) {
    isPossible = false;
    calcMassEl.textContent = "-";
    calcIDEl.textContent = "-";
    calcResEl.textContent = "IMPOSSIBLE";
    calcResEl.className = "font-bold text-red-600";
    boxEl.style.borderColor = "#fca5a5"; // Red border
    boxEl.style.backgroundColor = "#fef2f2";
  } else {
    // Calculate required ID
    // I_target = 0.5 * pi * rho * w * (Ro^4 - Ri^4)
    // 2*I / (pi*rho*w) = Ro^4 - Ri^4
    // Ri^4 = Ro^4 - term
    const term = (2 * moi) / (Math.PI * density * w);
    const ri4 = Math.pow(ro, 4) - term;
    const ri = Math.pow(ri4, 0.25);
    const id = ri * 2;

    // Calculate Mass
    const mass = density * Math.PI * w * (ro * ro - ri * ri);

    calcMassEl.textContent = mass.toFixed(2);
    calcIDEl.textContent = id.toFixed(3);
    calcResEl.textContent = "Valid";
    calcResEl.className = "font-bold text-emerald-600";
    boxEl.style.borderColor = "#6ee7b7"; // Green border
    boxEl.style.backgroundColor = "#f0fdf4";
  }
  return isPossible;
}

/**
 * Update status indicator for a stat box
 * @param {string} boxId - ID of the stat box element
 * @param {string} iconId - ID of the status icon element
 * @param {string} status - Status type: "good", "warn", "bad", or "neutral"
 */
function updateStatStatus(boxId, iconId, status) {
  const box = document.getElementById(boxId);
  const icon = document.getElementById(iconId);
  box.classList.remove(
    "status-good",
    "status-warn",
    "status-bad",
    "status-neutral"
  );

  if (status === "good") {
    box.classList.add("status-good");
    icon.textContent = "✓";
  } else if (status === "warn") {
    box.classList.add("status-warn");
    icon.textContent = "⚠";
  } else if (status === "bad") {
    box.classList.add("status-bad");
    icon.textContent = "✕";
  } else {
    box.classList.add("status-neutral");
    icon.textContent = "ℹ️";
  }
}

/**
 * Read a numeric value from an input element
 * @param {string} id - Element ID
 * @param {number} fallback - Default value if parsing fails
 * @returns {number} The parsed value or fallback
 */
function readNum(id, fallback) {
  const el = document.getElementById(id);
  const v = parseFloat(el?.value);
  return Number.isFinite(v) ? v : fallback;
}

/**
 * Get wheel radius in meters from the wheel diameter input
 * Handles unit conversion from inches to meters if imperial is selected
 * @returns {number} Wheel radius in meters
 */
function getWheelRadius() {
  const diameterValue = Math.max(0.5, readNum("wheelDia", 4)); // Default 4" or ~100mm
  const unitSelect = document.getElementById("wheelDiaUnit");
  const isImperial = unitSelect && unitSelect.value === "in";
  
  // Convert to meters: inches -> meters (1 inch = 0.0254m) or mm -> meters
  const diameterMeters = isImperial 
    ? diameterValue * 0.0254 
    : diameterValue / 1000;
  
  return diameterMeters / 2; // Return radius
}

/**
 * Update wheel diameter display when unit changes
 * Converts the current value to the new unit system
 * @param {Function} simulate - Simulation function to call after update
 */
function handleWheelUnitChange(simulate) {
  const input = document.getElementById("wheelDia");
  const inputNum = document.getElementById("wheelDiaNum");
  const unitSelect = document.getElementById("wheelDiaUnit");
  if (!input || !unitSelect) return;
  
  const currentValue = parseFloat(input.value) || 0;
  const isNowImperial = unitSelect.value === "in";
  const wasImperial = input.dataset.lastUnit === "in";
  
  // Only convert if unit actually changed
  if (input.dataset.lastUnit && isNowImperial !== wasImperial) {
    let newValue;
    if (isNowImperial) {
      // Converting from mm to inches
      newValue = currentValue / 25.4;
    } else {
      // Converting from inches to mm
      newValue = currentValue * 25.4;
    }
    
    // Update input values with appropriate precision
    const precision = isNowImperial ? 2 : 0;
    input.value = newValue.toFixed(precision);
    if (inputNum) inputNum.value = newValue.toFixed(precision);
    
    // Update slider min/max/step for the new unit
    if (isNowImperial) {
      input.min = "1";
      input.max = "8";
      input.step = "0.125";
      if (inputNum) {
        inputNum.min = "1";
        inputNum.max = "8";
        inputNum.step = "0.125";
      }
    } else {
      input.min = "25";
      input.max = "200";
      input.step = "1";
      if (inputNum) {
        inputNum.min = "25";
        inputNum.max = "200";
        inputNum.step = "1";
      }
    }
  }
  
  input.dataset.lastUnit = unitSelect.value;
  simulate();
}

/**
 * Gather all input values into a single configuration object
 * @returns {Object} Configuration object with all shooter parameters
 */
function getInputs() {
  const targetRpm = Math.max(100, readNum("targetRpm", 3510));
  const idleRpm = Math.max(0, readNum("idleRpm", 2000));
  const gear = Math.max(0.1, readNum("gearRatio", 0.47));
  const gearboxEff = Math.max(0.5, Math.min(1.0, readNum("gearboxEff", 0.9)));
  const moi = Math.max(0.0001, readNum("moi", 0.0012));
  const bps = Math.max(0.1, readNum("bps", 15));
  const busV = Math.max(1.0, readNum("sysVoltage", 11.0));

  return {
    motorPreset: document.getElementById("motorPreset").value,
    ballMass: Math.max(0.01, readNum("ballMass", 0.215)),
    nMotors: Math.max(1, parseInt(readNum("motorCount", 4), 10)),
    gear,
    gearboxEff,
    moi,
    targetRpm,
    idleRpm,
    angleDeg: Math.max(0, Math.min(90, readNum("angle", 56))),
    bps,
    tx: Math.max(0.1, readNum("targetX", 6.0)),
    ty: Math.max(0, readNum("targetY", 1.4)),
    hd: Math.max(0.05, readNum("hoopDia", 1.0)),
    iLimitPerMotor: Math.max(1, readNum("currentLimit", 14)),
    spinUpLimit: Math.max(1, readNum("spinUpCurrentLimit", 10)),
    burstCount: Math.max(1, parseInt(readNum("burstCount", 80), 10)),
    burstsPerMatch: Math.max(0, parseInt(readNum("burstsPerMatch", 10), 10)),
    ballDiaM: Math.max(0.01, readNum("ballDia", 0.15)),
    ballInertiaCoeff: readNum("ballInertiaType", 0.4),
    busVoltageInput: busV,
    simDriveLoad: Math.max(0, readNum("simDriveLoad", 0)),
    vFeed: Math.max(0, readNum("feederSpeed", 0)),
    etaV: Math.max(0.1, readNum("effVelocity", 0.5)),
    shooterType: document.getElementById("shooterType").value,
    ratio: Math.max(0, readNum("ratio", 1.0)),
    rampTime: Math.max(0, readNum("rampRateNum", 0.05)),
    frictionTorqueNm: Math.max(0, readNum("frictionPreset", 0.02)),
    magnusCoeff: Math.max(0, readNum("magnusCoeff", 0.3)),
    magnusCap: Math.max(0, readNum("magnusCap", 0.35)),
    dragCoeff: Math.max(0, readNum("dragCoeff", 0.4)),
    wheelRadius: getWheelRadius(),
    etaE: Math.max(0.5, Math.min(1.0, readNum("etaE", 0.85))),
    // Resistance values: UI is in milliohms, convert to ohms
    rShared: Math.max(0.001, readNum("rShared", 20) / 1000),
    rBranch: Math.max(0.001, readNum("rBranch", 8) / 1000),
  };
}

/**
 * Set up input synchronization between sliders and number inputs
 * @param {Function} simulate - The simulation function to call on input changes
 */
function syncInputs(simulate) {
  INPUT_IDS.forEach((id) => {
    const el = document.getElementById(id);
    const num = document.getElementById(id + "Num");

    if (el && el.type === "checkbox") {
      el.onchange = () => simulate();
      return;
    }

    if (!el && num) {
      num.oninput = () => simulate();
      return;
    }
    if (!el) return;

    if (num) {
      num.value = el.value;
      el.oninput = () => {
        num.value = el.value;
        simulate();
      };
      num.oninput = () => {
        el.value = num.value;
        simulate();
      };
    } else {
      el.oninput = () => simulate();
    }
  });

  document.getElementById("rampRateNum").oninput = simulate;
  document.getElementById("frictionPreset").onchange = simulate;
  document.getElementById("motorPreset").onchange = simulate;
  document.getElementById("designMat").onchange = simulate;
  
  // Wheel diameter unit toggle
  const wheelUnitEl = document.getElementById("wheelDiaUnit");
  if (wheelUnitEl) {
    // Initialize the lastUnit tracking
    const wheelInput = document.getElementById("wheelDia");
    if (wheelInput) wheelInput.dataset.lastUnit = wheelUnitEl.value;
    wheelUnitEl.onchange = () => handleWheelUnitChange(simulate);
  }
  document.getElementById("shooterType").onchange = (e) => {
    const ratioDiv = document.getElementById("ratioControl");
    if (e.target.value === "dual") {
      ratioDiv.classList.remove("hidden");
    } else {
      ratioDiv.classList.add("hidden");
    }
    simulate();
  };
}

/**
 * Switch between standard and optimizer modes
 * @param {string} mode - Mode to switch to: "standard" or "optimizer"
 * @param {Function} simulate - The simulation function to call when switching to standard mode
 */
function switchMode(mode, simulate) {
  const standardDiv = document.getElementById("standardMode");
  const optimizerDiv = document.getElementById("optimizerMode");
  const btnStandard = document.getElementById("btn-mode-standard");
  const btnOptimizer = document.getElementById("btn-mode-optimizer");

  if (mode === "standard") {
    standardDiv.classList.remove("hidden");
    optimizerDiv.classList.add("hidden");

    btnStandard.classList.add("bg-white", "text-blue-600", "shadow-sm");
    btnStandard.classList.remove("text-slate-500");

    btnOptimizer.classList.remove("bg-white", "text-blue-600", "shadow-sm");
    btnOptimizer.classList.add("text-slate-500");

    // Trigger a redraw
    simulate();
  } else {
    standardDiv.classList.add("hidden");
    optimizerDiv.classList.remove("hidden");

    btnOptimizer.classList.add("bg-white", "text-blue-600", "shadow-sm");
    btnOptimizer.classList.remove("text-slate-500");

    btnStandard.classList.remove("bg-white", "text-blue-600", "shadow-sm");
    btnStandard.classList.add("text-slate-500");
  }
}

/**
 * Update all UI elements with simulation results
 * @param {Object} results - Simulation results from calculatePhysics
 * @param {Object} inputs - Input parameters used for simulation
 */
function updateUI(results, inputs) {
  const {
    dutyCycle,
    spinUpTime,
    spinUnreachable,
    totalIdleWatts,
    breakevenTime,
    hits,
    burstCount,
    peakCurrentTotal,
    minRPM,
    exitVelocity,
    totalHeatJoule,
    totalMatchAh,
    targetRpm,
    rpmHistory,
    currentHistory,
    finalBallSpin,
  } = results;

  // MOI UI
  const isMoiPossible = calculateFlywheelDesign();

  // Duty UI
  const dutyEl = document.getElementById("stat-duty");
  const dutyTip = document.getElementById("tip-duty-advice");
  const dutyPct = Math.round(dutyCycle * 100);
  let dutyStatus = "good";
  if (dutyCycle > 1.0) {
    dutyEl.textContent = "> 100% (Unreachable)";
    dutyTip.innerHTML =
      "<span class='text-red-300'>CRITICAL: Motor cannot reach Target RPM. Increase Voltage, Decrease Gear Ratio, or use faster motors.</span>";
    dutyStatus = "bad";
  } else if (dutyCycle > 0.9) {
    dutyEl.textContent = `${dutyPct}% (Warning)`;
    dutyTip.innerHTML =
      "<span class='text-orange-300'>WARNING: Motor saturated. Recovery will be sluggish. Recommended: Decrease Gear Ratio.</span>";
    dutyStatus = "bad";
  } else if (dutyCycle < 0.8) {
    dutyEl.textContent = `${dutyPct}% (Good)`;
    dutyTip.innerHTML =
      "<span class='text-emerald-300'>OPTIMAL: Good voltage overhead allows aggressive PID recovery.</span>";
    dutyStatus = "good";
  } else {
    dutyEl.textContent = `${dutyPct}% (Marginal)`;
    dutyTip.innerHTML =
      "<span class='text-orange-300'>ACCEPTABLE: But performance may suffer at end-of-match voltage.</span>";
    dutyStatus = "warn";
  }
  updateStatStatus("box-duty", "icon-duty", dutyStatus);

  // Spin UI
  const spinUpEl = document.getElementById("stat-spin-up");
  const spinTip = document.getElementById("tip-spinup-advice");
  let spinStatus = "good";
  if (spinUnreachable) {
    spinUpEl.textContent = "Unreachable";
    spinTip.innerHTML =
      "<span class='text-red-300'>Target RPM exceeds the motor's free speed. Decrease Gear Ratio or Increase Voltage.</span>";
    spinStatus = "bad";
  } else {
    spinUpEl.textContent = spinUpTime.toFixed(2) + " s";
    if (spinUpTime > 3.0) {
      spinTip.innerHTML =
        "<span class='text-orange-300'>Slow Spin-up. Reduce MOI, Increase Current Limit, or Add Motors.</span>";
      spinStatus = "warn";
    } else {
      spinTip.innerHTML =
        "<span class='text-emerald-300'>Fast Spin-up. System is responsive.</span>";
      spinStatus = "good";
    }
  }
  updateStatStatus("box-spin-up", "icon-spin-up", spinStatus);

  // Stats UI
  document.getElementById("stat-idle-power").textContent =
    Math.round(totalIdleWatts) + " W";
  document.getElementById("stat-breakeven").textContent =
    Math.round(breakevenTime) + " s";
  updateStatStatus("box-breakeven", "icon-breakeven", "neutral");

  const spinRPM = (finalBallSpin * 60) / (2 * Math.PI);
  document.getElementById("stat-spin").textContent =
    Math.round(spinRPM) + " RPM";
  document.getElementById("stat-hits").textContent = `${Math.round(
    (hits / burstCount) * 100
  )}%`;
  document.getElementById("stat-peak-i").textContent =
    Math.round(peakCurrentTotal) + " A";
  document.getElementById("stat-min-e").textContent = Math.round(minRPM) + " RPM";
  document.getElementById("stat-exit-v").textContent =
    exitVelocity.toFixed(1) + " m/s";
  document.getElementById("stat-heat").textContent =
    Math.round(totalHeatJoule) + " J";
  document.getElementById("stat-match-energy").textContent =
    totalMatchAh.toFixed(2) + " Ah";

  // Dynamic Advice Updates (Match Energy, Hits, MinRPM, Heat, Current)
  const matchTip = document.getElementById("tip-match-advice");
  if (totalMatchAh > 15) {
    matchTip.innerHTML =
      "<span class='text-red-300'>CRITICAL: Consumes >15Ah. Nearly drains a standard FRC battery.</span>";
    updateStatStatus("box-match-energy", "icon-match-energy", "bad");
  } else if (totalMatchAh > 8) {
    matchTip.innerHTML =
      "<span class='text-orange-300'>Heavy Load. Ensure battery is fresh.</span>";
    updateStatStatus("box-match-energy", "icon-match-energy", "warn");
  } else {
    matchTip.innerHTML =
      "<span class='text-emerald-300'>Efficient. Safe for standard 18Ah battery.</span>";
    updateStatStatus("box-match-energy", "icon-match-energy", "good");
  }

  const hitTip = document.getElementById("tip-success-advice");
  const pctHits = (hits / burstCount) * 100;
  let hitsStatus = "good";
  if (pctHits < 90) {
    hitTip.innerHTML =
      "<span class='text-orange-300'>Improve consistency by increasing MOI (reduce RPM drop) or increasing Motor Torque (faster recovery).</span>";
    hitsStatus = pctHits < 50 ? "bad" : "warn";
  } else
    hitTip.innerHTML =
      "<span class='text-emerald-300'>Excellent consistency.</span>";
  updateStatStatus("box-hits", "icon-hits", hitsStatus);

  const minRpmTip = document.getElementById("tip-minrpm-advice");
  const drop = targetRpm - minRPM;
  let minRpmStatus = "good";
  if (drop > 1000) {
    minRpmTip.innerHTML = `<span class='text-red-300'>CRITICAL: Dropping ${Math.round(
      drop
    )} RPM. System effectively stalling. Increase MOI or Motors.</span>`;
    minRpmStatus = "bad";
  } else if (drop > 500) {
    minRpmTip.innerHTML = `<span class='text-orange-300'>Dropping ${Math.round(
      drop
    )} RPM per burst. Increase MOI to stabilize.</span>`;
    minRpmStatus = "warn";
  } else
    minRpmTip.innerHTML =
      "<span class='text-emerald-300'>Stable RPM holding.</span>";
  updateStatStatus("box-min-e", "icon-min-e", minRpmStatus);

  const heatTip = document.getElementById("tip-heat-advice");
  let heatStatus = "good";
  if (totalHeatJoule > 10000) {
    heatTip.innerHTML =
      "<span class='text-red-300'>CRITICAL: Extreme heating (>10kJ). Motors risk burnout quickly.</span>";
    heatStatus = "bad";
  } else if (totalHeatJoule > 5000) {
    heatTip.innerHTML =
      "<span class='text-orange-300'>WARNING: High heating. Reduce burst duration or add motors to share load.</span>";
    heatStatus = "warn";
  } else
    heatTip.innerHTML =
      "<span class='text-emerald-300'>Thermal load acceptable.</span>";
  updateStatStatus("box-heat", "icon-heat", heatStatus);

  const currentTip = document.getElementById("tip-current-advice");
  let currentStatus = "good";
  if (peakCurrentTotal > 120) {
    currentTip.innerHTML =
      "<span class='text-red-300'>WARNING: Exceeds 120A main breaker rating. Risk of trip.</span>";
    currentStatus = "bad";
  } else if (peakCurrentTotal > 80) {
    currentTip.innerHTML =
      "<span class='text-orange-300'>High Load. Ensure robust wiring.</span>";
    currentStatus = "warn";
  } else
    currentTip.innerHTML =
      "<span class='text-emerald-300'>Within electrical limits.</span>";
  updateStatStatus("box-peak-i", "icon-peak-i", currentStatus);

  // Overall Status Logic
  const overallBox = document.getElementById("box-overall");
  const overallText = document.getElementById("stat-overall");
  const overallIcon = document.getElementById("icon-overall");
  const overallTip = document.getElementById("tip-overall-advice");
  let errors = [];
  let warnings = [];
  if (!isMoiPossible)
    errors.push("Mechanical: Flywheel dimensions too small for target MOI.");
  if (dutyStatus === "bad")
    errors.push(
      "Electrical: Motor saturated (Duty Cycle > 90%). System cannot reach speed."
    );
  else if (dutyStatus === "warn")
    warnings.push(
      "Electrical: Low voltage headroom. Performance may dip at end of match."
    );
  if (spinStatus === "bad")
    errors.push("Performance: Target RPM unreachable (Speed limit).");
  else if (spinStatus === "warn")
    warnings.push("Performance: Spin up takes > 3s. Slow response time.");
  if (heatStatus === "bad")
    errors.push("Thermal: Motor heating critical. Risk of burnout.");
  else if (heatStatus === "warn") warnings.push("Thermal: High heat generation.");
  if (currentStatus === "bad")
    errors.push("Electrical: Peak current > 120A. Main breaker trip risk.");
  else if (currentStatus === "warn") warnings.push("Electrical: High current draw.");
  if (hitsStatus === "bad")
    errors.push("Accuracy: Success rate < 50%. System ineffective.");
  else if (hitsStatus === "warn")
    warnings.push("Accuracy: Success rate < 90%. Inconsistent shots.");

  overallBox.classList.remove(
    "status-good",
    "status-warn",
    "status-bad",
    "status-neutral"
  );
  if (errors.length > 0) {
    overallBox.classList.add("status-bad");
    overallText.textContent = "NO GO";
    overallIcon.textContent = "✕";
    overallTip.innerHTML = `<ul class='list-disc pl-4 text-red-300'><li>${errors.join(
      "</li><li>"
    )}</li></ul>`;
  } else if (warnings.length > 0) {
    overallBox.classList.add("status-warn");
    overallText.textContent = "MARGINAL";
    overallIcon.textContent = "⚠";
    overallTip.innerHTML = `<ul class='list-disc pl-4 text-orange-300'><li>${warnings.join(
      "</li><li>"
    )}</li></ul>`;
  } else {
    overallBox.classList.add("status-good");
    overallText.textContent = "READY";
    overallIcon.textContent = "✓";
    overallTip.textContent =
      "System nominal. Good headroom, thermal profile, and consistency.";
  }
}
