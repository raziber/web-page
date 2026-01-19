/**
 * FRC Shooter Calculator - Optimizer Module
 * Monte Carlo optimization for finding optimal shooter configurations
 *
 * Dependencies:
 *   - constants.js (INPUT_IDS, PARAM_CONFIG, MOTOR_DATA)
 *   - defaults.js (OPTIMIZER_RANGE_DEFAULTS)
 *   - physics.js (calculatePhysics)
 *   - ui.js (switchMode)
 */

// Store last run results
let currentResults = [];

// Store reference to simulate function (set during init)
let simulateCallback = null;

// Current sort state
let currentSortColumn = null;
let currentSortAsc = true;

// Store range parameter preferences for scoring
let rangePreferences = {};

/**
 * Initialize the optimizer with required callbacks
 * @param {Function} simulate - The main simulation function
 */
function initOptimizer(simulate) {
  simulateCallback = simulate;
  populateParamsTable();
  setupOptimizerEventListeners();
}

/**
 * Populate the optimizer parameters table with configurable params
 */
function populateParamsTable() {
  const table = document.getElementById("opt-params-table");
  table.innerHTML = "";

  // Helper to add from PARAM_CONFIG
  const addFromConfig = (id) => {
    const config = PARAM_CONFIG[id];
    if (!config) return;

    const el = document.getElementById(id);
    if (!el && id !== "motorPreset" && id !== "frictionPreset" && id !== "rampRateNum")
      return;

    const defConfig = OPTIMIZER_RANGE_DEFAULTS[id] || null;

    // Dynamic label for wheelDia showing current unit
    let label = config.label;
    if (id === "wheelDia") {
      const unitEl = document.getElementById("wheelDiaUnit");
      const unit = unitEl ? unitEl.value : "in";
      label = `Wheel Diameter (${unit})`;
    }

    // Determine type and options
    let type = "number";
    let options = null;

    // Special handling for Selects or Checkbox
    if (id === "motorPreset") {
      type = "select";
      options = {};
      for (const key of Object.keys(MOTOR_DATA)) {
        options[key] = key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      }
    } else if (id === "frictionPreset") {
      type = "select";
      options = {
        "0.0": "Perfect (No Friction)",
        "0.01": "Low (Quality Bearings)",
        "0.02": "Typical (Belt + Bearings)",
        "0.05": "High (Preloaded / Worn)",
      };
    } else if (document.getElementById(id)?.tagName === "SELECT") {
      type = "select";
      options = {};
      for (let opt of document.getElementById(id).options) {
        options[opt.value] = opt.text;
      }
    } else if (document.getElementById(id)?.type === "checkbox") {
      type = "boolean";
    }

    addParamRow(table, id, label, type, options, config.tooltip, defConfig);
  };

  // Add specific parameters in order
  const optimizableIds = ["motorPreset", ...INPUT_IDS, "rampRateNum", "frictionPreset"];

  optimizableIds.forEach((id) => {
    addFromConfig(id);
  });
}

/**
 * Add a single parameter row to the optimizer table
 * @param {HTMLElement} table - The table element to append to
 * @param {string} id - Parameter ID
 * @param {string} label - Display label
 * @param {string} type - Parameter type: "number", "select", or "boolean"
 * @param {Object|null} optionsData - Options for select type
 * @param {string} tooltip - Tooltip text
 * @param {Object|null} defaultConfig - Default min/max/step for range mode
 */
function addParamRow(
  table,
  id,
  label,
  type,
  optionsData = null,
  tooltip = "",
  defaultConfig = null
) {
  const row = document.createElement("tr");

  const isRangeDefault = defaultConfig && type === "number";

  let inputHTML = "";
  let preferHTML = "";
  let modeSelectHTML = `
    <select class="w-full p-1 border rounded text-xs bg-slate-50" onchange="toggleParamMode(this, '${id}', '${type}')">
        <option value="fixed" ${!isRangeDefault ? "selected" : ""}>Fixed</option>
        ${type === "number" ? `<option value="range" ${isRangeDefault ? "selected" : ""}>Range</option>` : ""}
    </select>
  `;

  // Default Value logic
  let currentVal = document.getElementById(id) ? document.getElementById(id).value : "";
  if (document.getElementById(id) && document.getElementById(id).type === "checkbox") {
    currentVal = document.getElementById(id).checked;
  }

  if (type === "select") {
    let opts = "";
    for (const [val, txt] of Object.entries(optionsData)) {
      const sel = val == currentVal ? "selected" : "";
      opts += `<option value="${val}" ${sel}>${txt || val}</option>`;
    }
    inputHTML = `
      <div id="input-fixed-${id}">
          <select id="opt-val-${id}" class="w-full p-1 border rounded text-xs">${opts}</select>
      </div>
    `;
  } else if (type === "boolean") {
    const chk = currentVal ? "checked" : "";
    inputHTML = `
      <div id="input-fixed-${id}">
          <input type="checkbox" id="opt-val-${id}" ${chk}>
      </div>
    `;
  } else {
    // Number
    const defaultPrefer = defaultConfig?.prefer || "low";
    inputHTML = `
      <div id="input-fixed-${id}" class="w-full ${isRangeDefault ? "hidden" : ""}">
          <input type="number" id="opt-val-${id}" value="${currentVal}" step="any" class="w-full p-1 border rounded text-xs">
      </div>
      <div id="input-range-${id}" class="grid grid-cols-3 gap-1 ${isRangeDefault ? "" : "hidden"}">
          <input type="number" id="opt-min-${id}" value="${isRangeDefault ? defaultConfig.min : ""}" placeholder="Min" class="p-1 border rounded text-xs text-center">
          <input type="number" id="opt-max-${id}" value="${isRangeDefault ? defaultConfig.max : ""}" placeholder="Max" class="p-1 border rounded text-xs text-center">
          <input type="number" id="opt-step-${id}" value="${isRangeDefault ? defaultConfig.step : ""}" placeholder="Step" class="p-1 border rounded text-xs text-center">
      </div>
    `;
    // Preference toggle (only for number types)
    preferHTML = `
      <div id="input-prefer-${id}" class="${isRangeDefault ? "" : "hidden"}">
          <select id="opt-prefer-${id}" class="w-full p-1 border rounded text-xs bg-slate-50" onchange="updatePreference('${id}', this.value)">
              <option value="none" ${defaultPrefer === "none" ? "selected" : ""}>— Any</option>
              <option value="low" ${defaultPrefer === "low" ? "selected" : ""}>↓ Lower</option>
              <option value="high" ${defaultPrefer === "high" ? "selected" : ""}>↑ Higher</option>
          </select>
      </div>
    `;
  }

  // Label with Tooltip
  let labelHTML = label;
  if (tooltip) {
    labelHTML = `
      <div class="slider-label mb-0 border-none cursor-help">
          ${label}
          <div class="input-tooltip" style="width: 200px; bottom: 100%; left: 0;">${tooltip}</div>
      </div>
    `;
  }

  row.innerHTML = `
    <td class="p-2 font-medium text-slate-700 align-middle">${labelHTML}</td>
    <td class="p-2 w-24 align-middle">${modeSelectHTML}</td>
    <td class="p-2 align-middle">${inputHTML}</td>
    <td class="p-2 w-24 align-middle">${preferHTML}</td>
  `;
  table.appendChild(row);
}

/**
 * Toggle between fixed and range mode for a parameter
 * @param {HTMLSelectElement} select - The mode select element
 * @param {string} id - Parameter ID
 * @param {string} type - Parameter type
 */
function toggleParamMode(select, id, type) {
  const mode = select.value;
  const fixedDiv = document.getElementById(`input-fixed-${id}`);
  const rangeDiv = document.getElementById(`input-range-${id}`);
  const preferDiv = document.getElementById(`input-prefer-${id}`);

  if (mode === "range") {
    if (fixedDiv) fixedDiv.classList.add("hidden");
    if (rangeDiv) rangeDiv.classList.remove("hidden");
    if (preferDiv) preferDiv.classList.remove("hidden");

    // Auto-populate min/max from current value if empty
    const current = document.getElementById(`opt-val-${id}`).value;
    const minEl = document.getElementById(`opt-min-${id}`);
    const maxEl = document.getElementById(`opt-max-${id}`);
    const stepEl = document.getElementById(`opt-step-${id}`);

    if (!minEl.value) minEl.value = (parseFloat(current) * 0.8).toFixed(2);
    if (!maxEl.value) maxEl.value = (parseFloat(current) * 1.2).toFixed(2);
    if (!stepEl.value) stepEl.value = (parseFloat(current) * 0.1).toFixed(2);
  } else {
    if (fixedDiv) fixedDiv.classList.remove("hidden");
    if (rangeDiv) rangeDiv.classList.add("hidden");
    if (preferDiv) preferDiv.classList.add("hidden");
  }
}

// Expose toggleParamMode globally for onclick handlers
window.toggleParamMode = toggleParamMode;

/**
 * Update preference for a parameter and recalculate/re-render results
 * @param {string} id - Parameter ID
 * @param {string} prefer - New preference value ("low" or "high")
 */
function updatePreference(id, prefer) {
  // Update the stored preference if it exists
  if (rangePreferences[id]) {
    rangePreferences[id].prefer = prefer;
  }
  
  // If we have results, recalculate scores and re-render
  if (currentResults.length > 0) {
    const sortMetric = document.getElementById("opt-sort-by").value;
    
    // Recalculate scores for all results
    currentResults.forEach(r => {
      r.score = calculateScore(r, r.originalConfig, sortMetric);
    });
    
    // Re-sort by score (maintain current sort if not sorting by score)
    if (!currentSortColumn) {
      currentResults.sort((a, b) => {
        if (sortMetric === "success_rate" || sortMetric === "score_balanced") {
          return b.score - a.score;
        }
        return a.score - b.score;
      });
    }
    
    // Re-render
    renderResults();
  }
}

// Expose updatePreference globally for onchange handlers
window.updatePreference = updatePreference;

/**
 * Generate random configuration objects for Monte Carlo optimization
 * @param {number} count - Number of configurations to generate
 * @returns {Array<Object>} Array of configuration objects
 */
function generateConfigs(count) {
  const configs = [];

  // Identify Fixed vs Range params
  const table = document.getElementById("opt-params-table");
  const definitions = [];

  const allIds = ["motorPreset", ...INPUT_IDS, "rampRateNum", "frictionPreset"];

  allIds.forEach((id) => {
    const valEl = document.getElementById(`opt-val-${id}`);
    if (!valEl) return;

    const rangeDiv = document.getElementById(`input-range-${id}`);
    const isRange = rangeDiv && !rangeDiv.classList.contains("hidden");

    if (isRange) {
      const min = parseFloat(document.getElementById(`opt-min-${id}`).value);
      const max = parseFloat(document.getElementById(`opt-max-${id}`).value);
      const step = parseFloat(document.getElementById(`opt-step-${id}`).value);
      const preferEl = document.getElementById(`opt-prefer-${id}`);
      const prefer = preferEl ? preferEl.value : "low";
      definitions.push({ id, type: "range", min, max, step, prefer });
      // Store preference for scoring
      rangePreferences[id] = { min, max, prefer };
    } else {
      let val;
      if (valEl.type === "checkbox") val = valEl.checked;
      else if (valEl.tagName === "SELECT") val = valEl.value; // Keep select values as strings
      else if (isNaN(parseFloat(valEl.value))) val = valEl.value; // string
      else val = parseFloat(valEl.value);

      definitions.push({ id, type: "fixed", val });
    }
  });

  // Generate random configs
  for (let i = 0; i < count; i++) {
    const cfg = {};
    definitions.forEach((def) => {
      if (def.type === "fixed") {
        cfg[def.id] = def.val;
      } else {
        // Range: Random Sample for Monte Carlo
        // Round to step
        const raw = def.min + Math.random() * (def.max - def.min);
        const steps = Math.round((raw - def.min) / def.step);
        const final = def.min + steps * def.step;
        cfg[def.id] = Number(final.toFixed(4)); // Avoid fp precision issues
      }
    });

    // Ensure integer values for counts
    if (cfg.motorCount) cfg.motorCount = Math.round(cfg.motorCount);
    if (cfg.burstCount) cfg.burstCount = Math.round(cfg.burstCount);
    
    // Capture wheel diameter unit setting
    const wheelUnitEl = document.getElementById("wheelDiaUnit");
    if (wheelUnitEl) {
      cfg.wheelDiaUnit = wheelUnitEl.value;
    }

    configs.push(cfg);
  }
  return configs;
}

/**
 * Map generic config keys to physics input format
 * @param {Object} cfg - Configuration object with UI element IDs as keys
 * @returns {Object} Physics input object
 */
function mapConfigToPhysics(cfg) {
  // Calculate wheel radius from diameter (handle both inches and mm)
  let wheelRadius = 0.0508; // Default: 2" radius (4" diameter)
  if (cfg.wheelDia !== undefined) {
    const isImperial = cfg.wheelDiaUnit === "in" || cfg.wheelDiaUnit === undefined;
    const diameterMeters = isImperial
      ? cfg.wheelDia * 0.0254
      : cfg.wheelDia / 1000;
    wheelRadius = diameterMeters / 2;
  }

  return {
    motorPreset: cfg.motorPreset,
    ballMass: cfg.ballMass,
    nMotors: cfg.motorCount,
    gear: cfg.gearRatio,
    gearboxEff: cfg.gearboxEff ?? 0.9,
    moi: cfg.moi,
    targetRpm: cfg.targetRpm,
    idleRpm: cfg.idleRpm,
    angleDeg: cfg.angle,
    bps: cfg.bps,
    tx: cfg.targetX,
    ty: cfg.targetY,
    hd: cfg.hoopDia,
    iLimitPerMotor: cfg.currentLimit,
    spinUpLimit: cfg.spinUpCurrentLimit,
    burstCount: cfg.burstCount,
    burstsPerMatch: cfg.burstsPerMatch,
    ballDiaM: cfg.ballDia,
    ballInertiaCoeff: cfg.ballInertiaType,
    busVoltageInput: cfg.sysVoltage,
    simDriveLoad: cfg.simDriveLoad,
    vFeed: cfg.feederSpeed,
    etaV: cfg.effVelocity,
    shooterType: cfg.shooterType,
    ratio: cfg.ratio,
    rampTime: cfg.rampRateNum,
    frictionTorqueNm: cfg.frictionPreset,
    magnusCoeff: cfg.magnusCoeff ?? 0.3,
    magnusCap: cfg.magnusCap ?? 0.35,
    dragCoeff: cfg.dragCoeff ?? 0.4,
    wheelRadius: wheelRadius,
    etaE: cfg.etaE ?? 0.85,
  };
}

/**
 * Run the optimization with current settings
 * Processes configurations in chunks to keep UI responsive
 */
async function runOptimization() {
  const btn = document.getElementById("btn-run-sim");
  const progressContainer = document.getElementById("sim-progress-container");
  const progressBar = document.getElementById("sim-progress-bar");
  const progressText = document.getElementById("sim-progress-text");
  const count = parseInt(document.getElementById("opt-iterations").value) || 100;

  btn.disabled = true;

  // Show Progress
  if (progressContainer) progressContainer.classList.remove("hidden");
  if (progressBar) progressBar.style.width = "0%";
  if (progressText) progressText.textContent = "0%";

  // Clear Results and reset sort state
  currentResults = [];
  currentSortColumn = null;
  currentSortAsc = true;
  rangePreferences = {};
  document.getElementById("opt-results-list").innerHTML = "";
  document.querySelectorAll('.sort-icon').forEach(icon => {
    icon.textContent = '⇅';
    icon.classList.remove('text-blue-600');
  });

  // Generate configs
  const configs = generateConfigs(count);

  // Constraints
  const minSuccess = parseFloat(document.getElementById("opt-min-success").value);
  const maxDuty = parseFloat(document.getElementById("opt-max-duty").value) / 100.0;
  const sortMetric = document.getElementById("opt-sort-by").value;

  // Run Chunked for UI responsiveness
  const chunkSize = 50;
  let completed = 0;

  for (let i = 0; i < configs.length; i += chunkSize) {
    const chunk = configs.slice(i, i + chunkSize);

    await new Promise((resolve) => setTimeout(resolve, 0)); // Yield to UI

    chunk.forEach((cfg) => {
      try {
        const inputs = mapConfigToPhysics(cfg);
        const res = calculatePhysics(inputs, { draw: false });

        // Scoring (pass cfg for preference-based scoring)
        const score = calculateScore(res, cfg, sortMetric);

        // Filter
        let successRate = 0;
        if (res.burstCount > 0) {
          successRate = (res.hits / res.burstCount) * 100;
        } else {
          // Invalid result, skip
          return;
        }

        // Control authority filter
        if (res.spinUnreachable || res.dutyCycle > maxDuty) {
          return;
        }

        if (successRate >= minSuccess) {
          currentResults.push({ ...res, originalConfig: cfg, score, inputs });
        }
      } catch (e) {
        console.error("Optimization Failure for config:", cfg, e);
      }
    });

    completed += chunk.length;
    const pct = Math.min(100, Math.round((completed / count) * 100));
    if (progressBar) progressBar.style.width = `${pct}%`;
    if (progressText) progressText.textContent = `${pct}%`;
  }

  // Sort results
  currentResults.sort((a, b) => {
    if (sortMetric === "success_rate" || sortMetric === "score_balanced") {
      return b.score - a.score; // Higher is better
    }
    return a.score - b.score; // Lower is better (current, drop, time)
  });

  renderResults();

  // Show Results
  document.getElementById("opt-results-area").classList.remove("hidden");
  document.getElementById("opt-results-count").textContent =
    `Found ${currentResults.length} results`;

  // Collapse Variable Parameters section after simulation completes
  toggleVariableParams(true);

  // Re-enable button
  btn.disabled = false;
  btn.innerHTML = `<span>Run Simulation</span><span id="sim-loading-spinner" class="hidden animate-spin">⟳</span>`;
}

// Expose runOptimization globally for onclick handlers
window.runOptimization = runOptimization;

/**
 * Calculate score for a simulation result based on selected metric
 * @param {Object} res - Simulation result
 * @param {Object} cfg - Original configuration object
 * @param {string} metric - Scoring metric: "peak_current", "spin_up", "success_rate", "min_rpm", or "score_balanced"
 * @returns {number} Calculated score
 */
function calculateScore(res, cfg, metric) {
  if (metric === "peak_current") return res.peakCurrentTotal;
  if (metric === "spin_up") return res.spinUpTime;
  if (metric === "success_rate") return (res.hits / res.burstCount) * 100;
  if (metric === "min_rpm") return res.targetRpm - res.minRPM; // Drop

  // Balanced Score (score_balanced)
  const success = (res.hits / res.burstCount) * 100;
  const currentPenalty = Math.max(0, res.peakCurrentTotal);
  const dropPenalty = Math.max(0, res.targetRpm - res.minRPM) / 100;

  let baseScore = success * 5 - currentPenalty * 2 - dropPenalty;

  // Add preference bonus/penalty for ranged parameters
  let preferenceBonus = 0;
  for (const [paramId, pref] of Object.entries(rangePreferences)) {
    const value = cfg[paramId];
    if (value === undefined) continue;
    
    const { min, max, prefer } = pref;
    
    // Skip if no preference set
    if (prefer === "none") continue;
    
    const range = max - min;
    if (range <= 0) continue;
    
    // Normalize value to 0-1 range (0 = min, 1 = max)
    const normalized = (value - min) / range;
    
    // Apply preference: if prefer "high", higher normalized = better; if "low", lower = better
    // Score contribution: -10 to +10 per parameter
    if (prefer === "high") {
      preferenceBonus += (normalized - 0.5) * 20; // +10 at max, -10 at min
    } else {
      preferenceBonus += (0.5 - normalized) * 20; // +10 at min, -10 at max
    }
  }

  return baseScore + preferenceBonus;
}

/**
 * Render optimization results to the UI
 */
function renderResults() {
  const list = document.getElementById("opt-results-list");
  list.innerHTML = "";

  const top = currentResults[0];
  if (top) {
    // Populate Top Card
    document.getElementById("best-setup-name").textContent =
      `Best Config (Score: ${top.score.toFixed(1)})`;
    document.getElementById("best-success").textContent =
      `${Math.round((top.hits / top.burstCount) * 100)}%`;

    // Show Peak Current in the energy field
    document.getElementById("best-energy").textContent =
      `${Math.round(top.peakCurrentTotal)}A`;

    // Calculate derived values for display
    const wheelDiaMm = (top.inputs.wheelRadius * 2 * 1000).toFixed(0);
    const rpmDrop = Math.round(top.targetRpm - top.minRPM);

    // Params summary - focus on inputs
    const details = document.getElementById("best-setup-desc");
    details.innerHTML = `
      <div class="text-sm text-slate-700">
        <span class="font-bold">${top.inputs.nMotors}× ${top.inputs.motorPreset}</span> @ ${top.inputs.iLimitPerMotor}A · 
        <span class="font-bold">${top.inputs.gear.toFixed(2)}:1</span> gear · 
        MOI ${top.inputs.moi.toFixed(4)} · 
        Wheel ${wheelDiaMm}mm · 
        ${Math.round(top.targetRpm)} RPM · 
        ${top.inputs.angleDeg.toFixed(1)}° · 
        ${top.inputs.bps.toFixed(1)} BPS
      </div>
      <div class="text-xs text-slate-500 mt-1">
        Output: ${rpmDrop} RPM drop · ${top.exitVelocity.toFixed(1)} m/s exit · ${top.spinUpTime.toFixed(2)}s spin-up
      </div>
    `;

    // Store best config for load button
    window.bestConfigResult = top;
  } else {
    document.getElementById("best-success").textContent = "-%";
    document.getElementById("best-setup-desc").textContent =
      "No results met the criteria.";
    window.bestConfigResult = null;
  }

  // Render results table (limit to 50)
  const limit = Math.min(50, currentResults.length);
  for (let i = 0; i < limit; i++) {
    const r = currentResults[i];
    const pct = Math.round((r.hits / r.burstCount) * 100);
    const rpmDrop = Math.round(r.targetRpm - r.minRPM);
    const wheelDiaMm = (r.inputs.wheelRadius * 2 * 1000).toFixed(0);
    const bps = (1 / (r.burstCount > 1 ? r.inputs.bps : 1)).toFixed(1);
    
    const tr = document.createElement("tr");
    tr.className = "hover:bg-slate-50/50 transition-colors border-b last:border-0 text-sm";
    tr.innerHTML = `
      <td class="p-2 font-medium text-slate-700">${i + 1}</td>
      <td class="p-2 font-medium text-slate-800">${r.inputs.nMotors}× ${r.inputs.motorPreset}</td>
      <td class="p-2 text-slate-700">${r.inputs.gear.toFixed(2)}:1</td>
      <td class="p-2 text-slate-700">${r.inputs.moi.toFixed(4)}</td>
      <td class="p-2 text-slate-700">${wheelDiaMm}mm</td>
      <td class="p-2 text-slate-700">${Math.round(r.targetRpm)}</td>
      <td class="p-2 text-slate-700">${r.inputs.iLimitPerMotor}A</td>
      <td class="p-2 text-slate-700">${r.inputs.angleDeg.toFixed(1)}°</td>
      <td class="p-2 text-slate-700">${r.inputs.bps.toFixed(1)}</td>
      <td class="p-2">
          <span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold ${pct >= 90 ? "bg-emerald-100 text-emerald-800" : pct >= 70 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}">
              ${pct}%
          </span>
      </td>
      <td class="p-2 text-slate-700">${Math.round(r.peakCurrentTotal)}A</td>
      <td class="p-2 font-medium ${rpmDrop > 500 ? "text-red-600" : rpmDrop > 200 ? "text-amber-600" : "text-emerald-600"}">${rpmDrop}</td>
      <td class="p-2 text-right">
          <button onclick='loadConfigAtIndex(${i})' class="text-sm text-blue-600 hover:text-blue-800 font-bold underline">Load</button>
      </td>
    `;
    list.appendChild(tr);
  }
}

/**
 * Load a configuration back to the main UI
 * @param {Object} cfg - Configuration object to load
 */
function loadConfigToUI(cfg) {
  // Apply values to DOM
  for (const [key, val] of Object.entries(cfg)) {
    if (key === "motorPreset") {
      const el = document.getElementById("motorPreset");
      if (el) el.value = val;
    } else if (key === "rampRateNum" || key === "frictionPreset") {
      const el = document.getElementById(key);
      if (el) el.value = val;
    } else {
      // Standard IDs
      const el = document.getElementById(key);
      const num = document.getElementById(key + "Num");

      if (el) {
        if (el.type === "checkbox") el.checked = val;
        else el.value = val;
      }
      if (num) num.value = val;
    }
  }
  // Trigger updates
  if (simulateCallback) {
    simulateCallback();
  }
}

/**
 * Load the best configuration from optimization results
 */
function loadBestConfig() {
  if (window.bestConfigResult) {
    loadConfigToUI(window.bestConfigResult.originalConfig);
    if (simulateCallback) {
      switchMode("standard", simulateCallback);
    }
  }
}

// Expose loadBestConfig globally for onclick handlers
window.loadBestConfig = loadBestConfig;

/**
 * Load a configuration at a specific index from results
 * @param {number} i - Index of the configuration to load
 */
function loadConfigAtIndex(i) {
  if (currentResults[i]) {
    loadConfigToUI(currentResults[i].originalConfig);
    if (simulateCallback) {
      switchMode("standard", simulateCallback);
    }
  }
}

// Expose loadConfigAtIndex globally for onclick handlers
window.loadConfigAtIndex = loadConfigAtIndex;

/**
 * Reset all optimizer parameter ranges to fixed mode using current UI values
 */
function resetRanges() {
  const allIds = ["motorPreset", ...INPUT_IDS, "rampRateNum", "frictionPreset"];
  
  allIds.forEach(id => {
    const fixedDiv = document.getElementById(`input-fixed-${id}`);
    const rangeDiv = document.getElementById(`input-range-${id}`);
    const preferDiv = document.getElementById(`input-prefer-${id}`);
    
    // Find the mode select for this parameter
    const modeSelects = document.querySelectorAll(`#opt-params-table select`);
    modeSelects.forEach(select => {
      if (select.onchange && select.onchange.toString().includes(id)) {
        select.value = "fixed";
      }
    });
    
    // Show fixed, hide range and prefer
    if (fixedDiv) fixedDiv.classList.remove("hidden");
    if (rangeDiv) rangeDiv.classList.add("hidden");
    if (preferDiv) preferDiv.classList.add("hidden");
  });
}

// Expose resetRanges globally for onclick handlers
window.resetRanges = resetRanges;

/**
 * Toggle the Variable Parameters section collapsed/expanded state
 * @param {boolean} [forceCollapsed] - Optional: force a specific state (true=collapsed, false=expanded)
 */
function toggleVariableParams(forceCollapsed) {
  const content = document.getElementById("variable-params-content");
  const chevron = document.getElementById("variable-params-chevron");
  
  if (!content || !chevron) return;
  
  const shouldCollapse = forceCollapsed !== undefined 
    ? forceCollapsed 
    : !content.classList.contains("collapsed");
  
  if (shouldCollapse) {
    content.classList.add("collapsed");
    chevron.classList.add("collapsed");
  } else {
    content.classList.remove("collapsed");
    chevron.classList.remove("collapsed");
  }
}

// Expose toggleVariableParams globally for onclick handlers
window.toggleVariableParams = toggleVariableParams;

/**
 * Set up event listeners for optimizer UI elements
 */
function setupOptimizerEventListeners() {
  // Success rate slider
  const slider = document.getElementById("opt-min-success");
  if (slider) {
    slider.addEventListener("input", (e) => {
      document.getElementById("opt-min-success-val").textContent = e.target.value;
    });
  }

  // Duty cycle slider
  const sliderDuty = document.getElementById("opt-max-duty");
  if (sliderDuty) {
    sliderDuty.addEventListener("input", (e) => {
      document.getElementById("opt-max-duty-val").textContent = e.target.value;
    });
  }
}

/**
 * Sort results by a specific column
 * @param {string} column - Column identifier to sort by
 */
function sortResultsBy(column) {
  // If clicking same column that's already sorted, cycle: asc -> desc -> score
  if (currentSortColumn === column) {
    if (!currentSortAsc) {
      // Was descending, reset to score-based sorting
      resetToScoreSort();
      return;
    } else {
      // Was ascending, switch to descending
      currentSortAsc = false;
    }
  } else {
    currentSortColumn = column;
    // Default: descending for success, ascending for others
    currentSortAsc = !['success'].includes(column);
  }

  // Define sort key extractors
  const getKey = (r) => {
    switch (column) {
      case 'motor': return r.inputs.nMotors;
      case 'gear': return r.inputs.gear;
      case 'moi': return r.inputs.moi;
      case 'wheel': return r.inputs.wheelRadius;
      case 'target': return r.targetRpm;
      case 'limit': return r.inputs.iLimitPerMotor;
      case 'angle': return r.inputs.angleDeg;
      case 'bps': return r.inputs.bps;
      case 'success': return (r.hits / r.burstCount) * 100;
      case 'peakA': return r.peakCurrentTotal;
      case 'drop': return r.targetRpm - r.minRPM;
      default: return 0;
    }
  };

  currentResults.sort((a, b) => {
    const keyA = getKey(a);
    const keyB = getKey(b);
    if (currentSortAsc) {
      return keyA - keyB;
    }
    return keyB - keyA;
  });

  // Update sort icons
  updateSortIcons(column, currentSortAsc);

  // Re-render
  renderResults();
}

/**
 * Reset sorting to default score-based order
 */
function resetToScoreSort() {
  const sortMetric = document.getElementById("opt-sort-by").value;
  
  currentResults.sort((a, b) => {
    if (sortMetric === "success_rate" || sortMetric === "score_balanced") {
      return b.score - a.score; // Higher is better
    }
    return a.score - b.score; // Lower is better
  });
  
  currentSortColumn = null;
  currentSortAsc = true;
  
  // Reset all sort icons
  document.querySelectorAll('.sort-icon').forEach(icon => {
    icon.textContent = '⇅';
    icon.classList.remove('text-blue-600');
  });
  
  renderResults();
}

/**
 * Update sort icons to show current sort state
 * @param {string} activeColumn - Currently sorted column
 * @param {boolean} ascending - Sort direction
 */
function updateSortIcons(activeColumn, ascending) {
  document.querySelectorAll('.sort-icon').forEach(icon => {
    const col = icon.dataset.col;
    if (col === activeColumn) {
      icon.textContent = ascending ? '↑' : '↓';
      icon.classList.add('text-blue-600');
    } else {
      icon.textContent = '⇅';
      icon.classList.remove('text-blue-600');
    }
  });
}

// Expose sortResultsBy globally for onclick handlers
window.sortResultsBy = sortResultsBy;

/**
 * Get current optimization results
 * @returns {Array<Object>} Current results array
 */
function getOptimizationResults() {
  return currentResults;
}
