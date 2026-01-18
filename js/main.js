/**
 * FRC Shooter Calculator - Main Module
 * Application initialization, orchestration, and theme management
 *
 * Dependencies (must be loaded in order):
 *   - constants.js (PARAM_CONFIG)
 *   - physics.js (calculatePhysics)
 *   - ui.js (initCanvas, getInputs, calculateFlywheelDesign, updateUI, syncInputs, switchMode)
 *   - optimizer.js (initOptimizer)
 */

// Canvas references stored on window for cross-module access
// (using window._frcCanvas and window._frcCtx)

/**
 * Main simulation function - orchestrates physics calculation and UI update
 * Called whenever inputs change or theme toggles
 */
function simulate() {
  const inputs = getInputs();
  const canvas = window._frcCanvas;
  const ctx = window._frcCtx;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Mechanical Check (still needed for UI feedback on the designer)
  const isMoiPossible = calculateFlywheelDesign();

  // Idle Check Constraint - ensure idle RPM doesn't exceed target
  const targetVal = inputs.targetRpm;
  const idleSlider = document.getElementById("idleRpm");
  const idleNum = document.getElementById("idleRpmNum");
  idleSlider.max = targetVal;
  if (parseFloat(idleSlider.value) > targetVal) {
    idleSlider.value = targetVal;
    idleNum.value = targetVal;
    inputs.idleRpm = targetVal;
  }

  const results = calculatePhysics(inputs, { draw: true, context: ctx });
  updateUI(results, inputs);
}

/**
 * Toggle between light and dark theme
 */
function toggleTheme() {
  const body = document.body;
  const isDark = body.classList.toggle("dark");
  localStorage.setItem("frc-shooter-theme", isDark ? "dark" : "light");
  // Redraw canvas with new theme colors
  simulate();
}

/**
 * Initialize theme from localStorage or system preference
 */
function initTheme() {
  const savedTheme = localStorage.getItem("frc-shooter-theme");
  if (savedTheme === "dark") {
    document.body.classList.add("dark");
  } else if (savedTheme === null) {
    // Check system preference if no saved preference
    if (
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    ) {
      document.body.classList.add("dark");
    }
  }
}

/**
 * Update parameter labels and tooltips from PARAM_CONFIG
 */
function updateLabels() {
  for (const [id, config] of Object.entries(PARAM_CONFIG)) {
    const labelEl = document.querySelector(`.slider-label[data-param="${id}"]`);
    if (labelEl) {
      const tooltipDiv = labelEl.querySelector(".input-tooltip");
      if (tooltipDiv) {
        labelEl.childNodes[0].textContent = config.label + " ";
        tooltipDiv.textContent = config.tooltip;
      } else {
        labelEl.textContent = config.label;
      }
    }
  }
}

// Apply theme immediately to prevent flash
initTheme();

/**
 * Initialize the application when the window loads
 */
window.onload = () => {
  // Get canvas reference - NOTE: HTML uses id="mainCanvas"
  const canvas = document.getElementById("mainCanvas");
  
  if (!canvas) {
    console.error("Canvas element 'mainCanvas' not found!");
    return;
  }
  
  const ctx = canvas.getContext("2d");

  // Initialize UI module with canvas reference
  initCanvas(canvas, ctx);

  // Update parameter labels
  updateLabels();

  // Set up input synchronization
  syncInputs(simulate);

  // Initialize optimizer module
  initOptimizer(simulate);

  // Run initial simulation
  simulate();

  // Typeset MathJax if available
  if (window.MathJax) MathJax.typeset();
};

// Expose functions globally for onclick handlers in HTML
window.simulate = simulate;
window.toggleTheme = toggleTheme;

// Store reference to ui.js switchMode before overwriting to avoid self-reference
const _uiSwitchMode = switchMode;
window.switchMode = (mode) => _uiSwitchMode(mode, simulate);
