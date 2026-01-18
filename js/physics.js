/**
 * FRC Shooter Calculator - Physics Engine
 * Core physics calculations for flywheel simulation and trajectory
 *
 * Dependencies: constants.js and defaults.js must be loaded first
 * - constants.js provides: MOTOR_DATA, GRAVITY, AIR_DENSITY, DEFAULT_R_SHARED, DEFAULT_R_BRANCH,
 *   PIXELS_PER_METER, NOMINAL_BATTERY_VOLTAGE
 * - defaults.js provides: DEFAULTS (UI-configurable default values)
 *
 * Note: R_SHARED and R_BRANCH are now user-configurable via UI inputs (rShared, rBranch)
 *
 * UI Dependencies (loaded later): isDarkMode(), drawWorld(), canvas
 *
 * CRITICAL DESIGN DECISION - Voltage Sag Model:
 * =============================================
 * busVoltageInput (from UI: "Battery Open-Circuit Voltage") is the OPEN-CIRCUIT (no-load) battery voltage.
 * Voltage sag is computed INTERNALLY by this module using sharedResistance (R_shared).
 *
 * The unified electrical model handles:
 *   - Motor current sag: N * R_shared term in totalResistance
 *   - Base load sag: I_base * R_shared added to required voltage
 *
 * DO NOT pass an "under load" or "sagged" bus voltage as busVoltageInput.
 * Doing so will double-count voltage sag and produce incorrect results (duty cycle too high,
 * currents underestimated, etc.).
 *
 * If users want to model a weak battery, they should:
 *   1. Lower the Open-Circuit Voltage (e.g., 11.5V for depleted battery), OR
 *   2. Increase R_shared (e.g., 30mΩ for aged battery with higher internal resistance)
 */

// =============================================================================
// Simulation Constants
// =============================================================================

// Spin-up simulation
const SPIN_UP_TIME_STEP_S = 0.002;
const MAX_SPIN_UP_TIME_S = 15.0;
const TARGET_REACHED_FRACTION = 0.99; // Consider target reached at 99%
const STALL_ALPHA_THRESHOLD = 0.001; // rad/s² - below this is considered stalled
const STALL_COUNT_LIMIT = 200; // iterations before declaring unreachable
const INSTANT_VOLTAGE_SLEW = 99999; // V/s - effectively instant when ramp disabled

// Motor model
const HOLD_CURRENT_FRACTION = 0.05; // Fraction of stall current to hold position
const DRAG_TORQUE_FRACTION = 0.1; // Aero drag as fraction of max torque at max speed

// Iron loss model (empirical)
// Iron losses = hysteresis (∝ RPM) + eddy currents (∝ RPM²)
// At reference RPM, total loss splits between the two mechanisms
const IRON_LOSS_WATTS_AT_REF_RPM = 20; // Watts per motor at reference RPM
const IRON_LOSS_REFERENCE_RPM = 6000;
const IRON_LOSS_HYSTERESIS_FRACTION = 0.4; // Fraction of iron loss due to hysteresis at ref RPM
// Remaining (1 - 0.4 = 0.6) is eddy current loss, which dominates at high RPM

// Recovery simulation
const RECOVERY_SUB_STEPS = 20;
const HISTORY_BURST_THRESHOLD = 50; // Record every sample below this burst count
const HISTORY_SAMPLE_INTERVAL = 5; // Record every Nth sample above threshold

// Trajectory simulation
const TRAJECTORY_TIME_STEP_S = 0.008;
const MAX_FLIGHT_TIME_S = 6;
const MIN_VELOCITY_THRESHOLD = 0.001; // m/s - stop simulation below this
const TRAJECTORY_LINE_WIDTH = 1.5;
const BOUNDS_Y_TOLERANCE_PX = 10;

// Trajectory colors (HSL)
const TRAJECTORY_BASE_HUE = 200;
const TRAJECTORY_HUE_INCREMENT = 15;
const TRAJECTORY_SATURATION_PCT = 80;
const TRAJECTORY_OPACITY_MANY = 0.6;
const TRAJECTORY_OPACITY_FEW = 0.8;
const TRAJECTORY_LIGHTNESS_DARK = 65;
const TRAJECTORY_LIGHTNESS_LIGHT = 50;

// Default magnus effect coefficients
const DEFAULT_MAGNUS_COEFF = 0.3;
const DEFAULT_MAGNUS_CAP = 0.35;

// Canvas positioning
const CANVAS_SHOOTER_MARGIN_PX = 40;

// Energy calculations
const MIN_IDLE_WATTS_FOR_BREAKEVEN = 1;
const MAX_BREAKEVEN_TIME_S = 999;

/**
 * Calculate single motor current using electrical model
 *
 * VOLTAGE CONVENTION: supplyVoltage is the OPEN-CIRCUIT (no-load) battery voltage,
 * NOT an already-sagged "bus voltage under load". This function computes voltage sag
 * internally using sharedResistance. If you pass an already-sagged voltage, you will
 * double-count the sag and get incorrect results.
 *
 * @param {Object} params - Electrical parameters
 * @param {number} params.supplyVoltage - Open-circuit battery voltage (NOT under-load bus voltage)
 * @param {number} params.baseLoadCurrent - Current draw from other systems (drivetrain, etc)
 * @param {number} params.backEmf - Back-EMF voltage from motor spinning
 * @param {number} params.motorResistance - Internal motor winding resistance
 * @param {number} params.motorCount - Number of motors in parallel
 * @param {number} params.sharedResistance - Battery + main breaker resistance (Ohms)
 * @param {number} params.branchResistance - Wiring resistance to motor (Ohms)
 * @returns {number} Current draw for a single motor (Amps)
 */

// Mabually reviewed
function calculateSingleMotorCurrent(params) {
  const {
    supplyVoltage,
    baseLoadCurrent,
    backEmf,
    motorResistance,
    motorCount,
    sharedResistance,
    branchResistance,
  } = params;

  const totalResistance =
    motorResistance + branchResistance + motorCount * sharedResistance;

  // Voltage available after base load drop and back-EMF
  const sharedVoltageDrop = baseLoadCurrent * sharedResistance;
  const availableVoltage = supplyVoltage - sharedVoltageDrop - backEmf;

  // Ohm's law, clamped to non-negative
  const current = availableVoltage / totalResistance;
  return Math.max(0, current);
}

/**
 * Calculate the aerodynamic drag constant for the flywheel system.
 * Drag torque = dragConstant * omega^2
 *
 * The drag model assumes aerodynamic drag scales with angular velocity squared
 * and reaches DRAG_TORQUE_FRACTION of max motor torque at free speed.
 *
 * @param {Object} params - Motor and system parameters
 * @param {Object} params.motor - Motor data object with stall torque
 * @param {number} params.gear - Gear ratio
 * @param {number} params.numberOfMotors - Number of motors
 * @param {number} params.gearboxEff - Gearbox efficiency
 * @returns {number} Drag constant (N·m / (rad/s)²)
 */
function computeDragConstant(params) {
  const { motor, gear, numberOfMotors, gearboxEff } = params;

  const gearboxMultiplier = numberOfMotors * gear * gearboxEff;
  const maxTorque = motor.stall * gearboxMultiplier;
  const maxRPM = motor.free / gear;
  const maxOmega = (maxRPM * 2 * Math.PI) / 60;

  return (maxTorque * DRAG_TORQUE_FRACTION) / (maxOmega * maxOmega);
}

/**
 * Calculate steady-state motor current required to maintain a given angular velocity.
 * Uses the unified electrical model: accounts for drag torque, friction, and voltage sag.
 *
 * VOLTAGE CONVENTION: busVoltageInput must be the OPEN-CIRCUIT (no-load) battery voltage.
 * Voltage sag is computed internally using sharedResistance (N*R_shared term in totalResistance
 * handles motor current sag, baseLoadDrop handles drivetrain current sag). If you pass an
 * already-sagged "bus voltage under load", you will double-count the sag and get incorrect
 * duty cycle values.
 *
 * At steady state: motor torque = drag torque + friction torque
 * The duty cycle D scales the applied voltage: V_applied = D * V_bus_OCV
 *
 * Electrical constraint (per motor):
 *   I = (D*V_bus_OCV - I_base*R_shared - V_bemf) / (R_m + R_b + N*R_shared)
 *
 * Torque constraint:
 *   I * kt * N * gear * η = τ_drag + τ_friction
 *
 * Solving for D:
 *   I_required = (τ_drag + τ_friction) / (kt * N * gear * η)
 *   D = (V_bemf + I_required*(R_m + R_b + N*R_shared) + I_base*R_shared) / V_bus_OCV
 *
 * @param {Object} params - Motor and system parameters
 * @param {number} params.targetOmega - Target angular velocity at output shaft (rad/s)
 * @param {number} params.gear - Gear ratio (motor:output)
 * @param {number} params.kv - Motor velocity constant (rad/s per volt)
 * @param {Object} params.motor - Motor data object with kt property
 * @param {number} params.internalResistance - Motor winding resistance (Ohms)
 * @param {number} params.branchResistance - Branch wiring resistance (Ohms)
 * @param {number} params.sharedResistance - Shared path resistance (Ohms)
 * @param {number} params.numberOfMotors - Number of motors in parallel
 * @param {number} params.driveCurrent - Base load current from other systems (Amps)
 * @param {number} params.busVoltageInput - Open-circuit battery voltage (NOT under-load bus voltage)
 * @param {number} params.gearboxEff - Gearbox efficiency (0-1)
 * @param {number} params.dragConstant - Aerodynamic drag constant (N·m/(rad/s)²)
 * @param {number} [params.frictionTorqueNm=0] - Output shaft friction torque (N·m)
 * @returns {Object} { dutyCycle, steadyStateCurrent }
 *   - dutyCycle: Required duty cycle (0-1+, >1 means infeasible)
 *   - steadyStateCurrent: Per-motor current at steady state (Amps)
 */
function computeSteadyState(params) {
  const {
    targetOmega,
    gear,
    kv,
    motor,
    internalResistance,
    branchResistance,
    sharedResistance,
    numberOfMotors,
    driveCurrent,
    busVoltageInput,
    gearboxEff,
    dragConstant,
    frictionTorqueNm = 0,
  } = params;

  // Back-EMF at target speed (voltage the motor generates)
  const backEmfVoltage = (targetOmega * gear) / kv;

  // Torque required to maintain target speed (drag + friction)
  // Both torques are at output shaft; friction is already in N·m at output
  const dragTorque = dragConstant * targetOmega * targetOmega;
  const totalTorqueRequired = dragTorque + frictionTorqueNm;

  // Current per motor required to produce this torque
  const torquePerAmp = motor.kt * numberOfMotors * gear * gearboxEff;
  const steadyStateCurrent = Math.max(0, totalTorqueRequired / torquePerAmp);

  // Total resistance seen by each motor (unified model)
  const totalResistance =
    internalResistance + branchResistance + numberOfMotors * sharedResistance;

  // Voltage required: V_applied = V_bemf + I*R_total + I_base*R_shared
  // where I*R_total accounts for voltage drop in motor branch AND shared path
  // (the N*R_shared term in totalResistance handles the shared path contribution)
  const baseLoadDrop = driveCurrent * sharedResistance;
  const resistiveDrop = steadyStateCurrent * totalResistance;
  const requiredVoltage = backEmfVoltage + resistiveDrop + baseLoadDrop;

  const dutyCycle = requiredVoltage / busVoltageInput;

  return { dutyCycle, steadyStateCurrent };
}

/**
 * Calculate duty cycle required to maintain target RPM
 * Wrapper for backward compatibility - uses unified steady-state model
 * @param {Object} params - Motor and system parameters
 * @returns {number} Duty cycle (0-1+)
 */
function computeDutyCycle(params) {
  const { dutyCycle } = computeSteadyState(params);
  return dutyCycle;
}

/**
 * Simulate flywheel spin-up with integrated energy tracking
 * @param {Object} params - Motor, system, and control parameters
 * @param {number} [startOmega=0] - Starting angular velocity (rad/s), defaults to rest
 * @returns {Object} { spinUpTime, spinUnreachable, dragConstant, spinUpEnergyJoules }
 *   - spinUpEnergyJoules: Battery energy consumed by shooter subsystem (Joules),
 *     computed by integrating P_batt = V_bus * I_shooter where I_shooter is the
 *     total current drawn by all shooter motors. Does not include drivetrain load.
 */
function simulateSpinUp(params, startOmega = 0) {
  const {
    targetOmega,
    targetRpm,
    gear,
    kv,
    motor,
    moi,
    gearboxEff,
    internalResistance,
    branchResistance,
    sharedResistance,
    numberOfMotors,
    driveCurrent,
    busVoltageInput,
    spinUpLimit,
    rampTime,
    frictionTorqueNm,
  } = params;

  // Gearbox multiplier: converts motor-side values to output shaft
  const gearboxMultiplier = numberOfMotors * gear * gearboxEff;

  // Friction torque at output shaft (already in N·m, no conversion needed)
  const frictionTorque = frictionTorqueNm;

  // Compute drag constant using unified helper
  const dragConstant = computeDragConstant({ motor, gear, numberOfMotors, gearboxEff });

  let spinUpTime = 0;
  let spinOmega = startOmega;
  let appliedVoltage = 0;
  const maxVoltageSlew = rampTime > 0 ? busVoltageInput / rampTime : INSTANT_VOLTAGE_SLEW;
  let spinUnreachable = false;
  let spinUpEnergyJoules = 0; // Accumulated battery energy for shooter (V_bus * I_shooter * dt)

  // Check if target is electrically achievable at steady state
  // Must verify: available motor torque >= drag torque + friction torque at target ω
  const targetMotorOmega = targetOmega * gear;
  const targetBackEmf = targetMotorOmega / kv;

  // Calculate available current at target speed (accounting for voltage sag)
  const targetCurrentPhysical = calculateSingleMotorCurrent({
    supplyVoltage: busVoltageInput,
    baseLoadCurrent: driveCurrent,
    backEmf: targetBackEmf,
    motorResistance: internalResistance,
    motorCount: numberOfMotors,
    sharedResistance,
    branchResistance,
  });
  const targetCurrentLimited = Math.min(targetCurrentPhysical, spinUpLimit);

  // Calculate available motor torque at target speed
  const availableTorqueAtTarget = targetCurrentLimited * motor.kt * gearboxMultiplier;

  // Calculate required torque to maintain target speed (drag + friction)
  const dragTorqueAtTarget = dragConstant * targetOmega * targetOmega;
  const requiredTorqueAtTarget = dragTorqueAtTarget + frictionTorque;

  if (availableTorqueAtTarget < requiredTorqueAtTarget) {
    return { spinUpTime: 0, spinUnreachable: true, dragConstant, spinUpEnergyJoules: 0 };
  }

  // Already at or above target
  if (startOmega >= targetOmega * TARGET_REACHED_FRACTION) {
    return { spinUpTime: 0, spinUnreachable: false, dragConstant, spinUpEnergyJoules: 0 };
  }

  let stallCount = 0;
  const targetReachedOmega = targetOmega * TARGET_REACHED_FRACTION;

  while (spinOmega < targetReachedOmega && spinUpTime < MAX_SPIN_UP_TIME_S) {
    const currentRpm = (spinOmega * 60) / (2 * Math.PI);
    const error = targetRpm - currentRpm;
    let commandVoltage = error > 0 ? busVoltageInput : 0;
    const maxChange = maxVoltageSlew * SPIN_UP_TIME_STEP_S;

    if (commandVoltage > appliedVoltage + maxChange) {
      appliedVoltage += maxChange;
    } else if (commandVoltage < appliedVoltage - maxChange) {
      appliedVoltage -= maxChange;
    } else {
      appliedVoltage = commandVoltage;
    }

    appliedVoltage = Math.max(0, Math.min(appliedVoltage, busVoltageInput));
    const motorOmega = spinOmega * gear;
    const vBemf = motorOmega / kv;
    const iPhys = calculateSingleMotorCurrent({
      supplyVoltage: appliedVoltage,
      baseLoadCurrent: driveCurrent,
      backEmf: vBemf,
      motorResistance: internalResistance,
      motorCount: numberOfMotors,
      sharedResistance,
      branchResistance,
    });
    const actualI = Math.min(iPhys, spinUpLimit);

    // Battery energy consumed by shooter using PWM buck approximation:
    // Motor current is computed with V_applied (PWM-scaled), so battery current
    // must also be scaled by duty cycle: I_bus ≈ D * I_motor_total
    // Use terminal voltage for accurate electrical energy at battery terminals
    const duty = appliedVoltage / busVoltageInput;
    const shooterMotorCurrentTotal = actualI * numberOfMotors;
    const shooterBatteryCurrent = duty * shooterMotorCurrentTotal;
    const totalCurrentSpinUp = shooterBatteryCurrent + driveCurrent;
    const terminalVoltageSpinUp = busVoltageInput - totalCurrentSpinUp * sharedResistance;
    spinUpEnergyJoules += terminalVoltageSpinUp * shooterBatteryCurrent * SPIN_UP_TIME_STEP_S;

    const motorTorque = actualI * motor.kt * gearboxMultiplier;
    const aeroDragTorque = dragConstant * spinOmega * spinOmega;
    let netTorque = motorTorque - aeroDragTorque - frictionTorque;

    if (netTorque < 0 && spinOmega <= 0) netTorque = 0;

    const alpha = netTorque / moi;

    // Stall detection
    if (alpha <= STALL_ALPHA_THRESHOLD && spinOmega < targetReachedOmega) {
      stallCount++;
      if (stallCount > STALL_COUNT_LIMIT) {
        spinUnreachable = true;
        break;
      }
    } else {
      stallCount = 0;
    }

    spinOmega += alpha * SPIN_UP_TIME_STEP_S;
    spinUpTime += SPIN_UP_TIME_STEP_S;
  }

  if (spinUpTime >= MAX_SPIN_UP_TIME_S && spinOmega < targetReachedOmega) {
    spinUnreachable = true;
  }

  return { spinUpTime, spinUnreachable, dragConstant, spinUpEnergyJoules };
}

/**
 * Compute idle power consumption using the unified electrical model.
 * Accounts for voltage sag in the shared path, copper losses, and iron losses.
 *
 * @param {Object} params - Motor and system parameters
 * @returns {Object} { totalIdleWatts, idleOmega, idleDutyCycle }
 */
function computeIdlePower(params) {
  const {
    idleRpm,
    dragConstant,
    motor,
    gear,
    kv,
    numberOfMotors,
    gearboxEff,
    internalResistance,
    branchResistance,
    sharedResistance,
    driveCurrent,
    busVoltageInput,
    frictionTorqueNm = 0,
  } = params;

  // Convert RPM to angular velocity
  const idleOmega = (idleRpm * 2 * Math.PI) / 60;

  // Use unified steady-state model to get actual current accounting for voltage sag
  const { dutyCycle: idleDutyCycle, steadyStateCurrent } = computeSteadyState({
    targetOmega: idleOmega,
    gear,
    kv,
    motor,
    internalResistance,
    branchResistance,
    sharedResistance,
    numberOfMotors,
    driveCurrent,
    busVoltageInput,
    gearboxEff,
    dragConstant,
    frictionTorqueNm,
  });

  // Copper losses: I²R per motor, summed across all motors
  // Include both motor internal resistance and branch resistance
  const copperLossPerMotor =
    steadyStateCurrent * steadyStateCurrent * (internalResistance + branchResistance);
  const idleCopperLoss = copperLossPerMotor * numberOfMotors;

  // Shared path losses: total current through shared resistance
  const totalSharedCurrent = steadyStateCurrent * numberOfMotors + driveCurrent;
  const sharedPathLoss = totalSharedCurrent * totalSharedCurrent * sharedResistance;

  // Iron losses: hysteresis (∝ RPM) + eddy currents (∝ RPM²)
  // Model: P_iron = a*RPM + b*RPM² where coefficients are calibrated to match
  // IRON_LOSS_WATTS_AT_REF_RPM at IRON_LOSS_REFERENCE_RPM
  const rpmFraction = idleRpm / IRON_LOSS_REFERENCE_RPM;
  const hysteresisLoss = IRON_LOSS_WATTS_AT_REF_RPM * IRON_LOSS_HYSTERESIS_FRACTION * rpmFraction;
  const eddyCurrentLoss =
    IRON_LOSS_WATTS_AT_REF_RPM * (1 - IRON_LOSS_HYSTERESIS_FRACTION) * rpmFraction * rpmFraction;
  const idleIronLoss = (hysteresisLoss + eddyCurrentLoss) * numberOfMotors;

  // Mechanical power output: work done to overcome drag and friction
  // This is P = τ × ω where τ = τ_drag + τ_friction (both at output shaft)
  const dragTorque = dragConstant * idleOmega * idleOmega;
  const mechanicalPower = (dragTorque + frictionTorqueNm) * idleOmega;

  const totalIdleWatts = idleCopperLoss + sharedPathLoss + idleIronLoss + mechanicalPower;
  return { totalIdleWatts, idleOmega, idleDutyCycle };
}

/**
 * Calculate ball launch velocity and spin from current flywheel state
 * @param {Object} params - Shooter configuration and flywheel state
 * @returns {Object} { vLaunch, spinRadS }
 */
function computeLaunchKinematics(params) {
  const {
    currentOmega,
    wheelRadius,
    topRatio,
    shooterType,
    etaV,
    ballRadius,
  } = params;

  // Surface velocities of the wheels
  const mainWheelSurfaceVelocity = currentOmega * wheelRadius;
  const topWheelSurfaceVelocity = mainWheelSurfaceVelocity * topRatio;

  if (shooterType === "hood") {
    // Hood shooter: ball rolls against single wheel
    const launchVelocity = mainWheelSurfaceVelocity * etaV;
    const ballSpin = launchVelocity / ballRadius;
    return { vLaunch: launchVelocity, spinRadS: ballSpin };
  }

  // Dual-wheel shooter: ball is pinched between two wheels
  const averageSurfaceVelocity = (mainWheelSurfaceVelocity + topWheelSurfaceVelocity) / 2;
  const velocityDifference = mainWheelSurfaceVelocity - topWheelSurfaceVelocity;

  const launchVelocity = averageSurfaceVelocity * etaV;
  const ballSpin = (velocityDifference / (2 * ballRadius)) * etaV;

  return { vLaunch: launchVelocity, spinRadS: ballSpin };
}

/**
 * Calculate energy extracted from flywheel per ball launch
 * @param {Object} params - Ball and system parameters
 * @returns {Object} { energyExtracted, ballKE_Trans, ballKE_Rot }
 */
function computeEnergyExtraction(params) {
  const {
    ballMass,
    ballRadius,
    ballInertiaCoeff,
    vLaunch,
    spinRadS,
    vFeed,
    etaE,
  } = params;

  // Exit kinetic energy (translational)
  const exitTranslationalKE = 0.5 * ballMass * vLaunch * vLaunch;

  // Exit kinetic energy (rotational)
  const ballMomentOfInertia = ballInertiaCoeff * ballMass * ballRadius * ballRadius;
  const exitRotationalKE = 0.5 * ballMomentOfInertia * spinRadS * spinRadS;

  // Entry kinetic energy (from feeder)
  const entryTranslationalKE = 0.5 * ballMass * vFeed * vFeed;

  // Net energy the flywheel must supply
  const totalExitEnergy = exitTranslationalKE + exitRotationalKE;
  const netEnergyDemand = Math.max(0, totalExitEnergy - entryTranslationalKE);

  // Account for transfer efficiency losses
  const energyExtracted = netEnergyDemand / etaE;

  return {
    energyExtracted,
    ballKE_Trans: exitTranslationalKE,
    ballKE_Rot: exitRotationalKE,
  };
}

/**
 * Simulate motor recovery between shots
 * @param {Object} params - Motor, system, and state parameters
 * @returns {Object} Updated state and accumulated metrics
 */
function simulateRecovery(params) {
  const {
    currentOmega: initialOmega,
    targetOmega,
    delay,
    gear,
    kv,
    motor,
    moi,
    gearboxEff,
    internalResistance,
    branchResistance,
    sharedResistance,
    numberOfMotors,
    driveCurrent,
    busVoltageInput,
    iLimitPerMotor,
    dragConstant,
    frictionTorqueNm,
    recordHistory,
    burstCount,
  } = params;

  const dt = delay / RECOVERY_SUB_STEPS;
  let currentOmega = initialOmega;
  let peakCurrent = 0;
  let totalEnergyJoules = 0; // Battery energy (V_bus * I_battery * dt), same frame as spin-up
  let totalHeat = 0;
  const rpmHistory = [];
  const currentHistory = [];

  // Pre-compute torque multiplier for efficiency
  const torqueMultiplier = motor.kt * numberOfMotors * gear * gearboxEff;

  // Friction torque at output shaft (already in N·m, no conversion needed)
  const frictionTorque = frictionTorqueNm;

  for (let s = 0; s < RECOVERY_SUB_STEPS; s++) {
    const motorOmega = currentOmega * gear;
    const vBemf = motorOmega / kv;
    const iPhys = calculateSingleMotorCurrent({
      supplyVoltage: busVoltageInput,
      baseLoadCurrent: driveCurrent,
      backEmf: vBemf,
      motorResistance: internalResistance,
      motorCount: numberOfMotors,
      sharedResistance,
      branchResistance,
    });

    const actualI = Math.min(iPhys, iLimitPerMotor);
    const systemAmps = actualI * numberOfMotors;

    // Track peak and accumulate battery energy (at 100% duty during recovery)
    // Use terminal voltage for accurate electrical energy at battery terminals
    const totalCurrentRecovery = systemAmps + driveCurrent;
    const terminalVoltageRecovery = busVoltageInput - totalCurrentRecovery * sharedResistance;
    if (systemAmps > peakCurrent) peakCurrent = systemAmps;
    totalEnergyJoules += terminalVoltageRecovery * systemAmps * dt;

    // Heat dissipation: I²R losses per motor branch (motor copper + branch wiring)
    const heatPerMotor = actualI * actualI * (internalResistance + branchResistance);
    totalHeat += heatPerMotor * numberOfMotors * dt;

    // Angular acceleration from net torque (motor - drag - friction)
    const motorTorque = actualI * torqueMultiplier;
    const aeroDragTorque = dragConstant * currentOmega * currentOmega;
    let netTorque = motorTorque - aeroDragTorque - frictionTorque;

    // Prevent negative torque from driving omega below zero
    if (netTorque < 0 && currentOmega <= 0) netTorque = 0;

    const alpha = netTorque / moi;
    currentOmega = Math.min(targetOmega, currentOmega + alpha * dt);

    if (recordHistory) {
      const shouldRecord =
        burstCount <= HISTORY_BURST_THRESHOLD || s % HISTORY_SAMPLE_INTERVAL === 0;
      if (shouldRecord) {
        const currentRpm = (currentOmega * 60) / (2 * Math.PI);
        rpmHistory.push(currentRpm);
        currentHistory.push(systemAmps);
      }
    }
  }

  return {
    currentOmega,
    peakCurrent,
    totalEnergyJoules, // Battery energy in Joules (same frame as spin-up)
    totalHeat,
    rpmHistory,
    currentHistory,
  };
}

/**
 * Simulate a burst of shots
 * @param {Object} params - All burst simulation parameters
 * @param {Object} options - Drawing and recording options
 * @returns {Object} Burst results including hits, velocities, energy metrics
 */
function simulateBurst(params, options) {
  const {
    burstCount,
    targetOmega,
    wheelRadius,
    topRatio,
    shooterType,
    etaV,
    ballRadius,
    ballMass,
    ballInertiaCoeff,
    vFeed,
    etaE,
    moi,
    delay,
    angleRad,
    startX,
    startY,
    tx,
    ty,
    hd,
    ballDiaM,
    ballCrossArea,
    magnusCoeff,
    magnusCap,
    dragCoeff,
    // Recovery params
    gear,
    kv,
    motor,
    gearboxEff,
    internalResistance,
    branchResistance,
    sharedResistance,
    numberOfMotors,
    driveCurrent,
    busVoltageInput,
    iLimitPerMotor,
    // Opposing torque params
    dragConstant,
    frictionTorqueNm,
  } = params;

  const recordHistory = options.draw || options.recordHistory;

  let currentOmega = targetOmega;
  let minOmegaSeen = targetOmega;
  let hits = 0;
  const velocities = [];
  let peakCurrentTotal = 0;
  let totalFiringEnergyJoules = 0; // Battery energy during firing/recovery (same frame as spin-up)
  let totalHeatJoule = 0;
  let totalLaunchEnergy = 0;
  let totalSpinEnergy = 0;
  let finalBallSpin = 0;
  let rpmHistory = [];
  let currentHistory = [];

  for (let i = 0; i < burstCount; i++) {
    // Launch kinematics
    const { vLaunch, spinRadS } = computeLaunchKinematics({
      currentOmega,
      wheelRadius,
      topRatio,
      shooterType,
      etaV,
      ballRadius,
    });
    velocities.push(vLaunch);
    finalBallSpin = spinRadS;

    // Trajectory simulation
    const hue = (TRAJECTORY_BASE_HUE + i * TRAJECTORY_HUE_INCREMENT) % 360;
    const opacity =
      burstCount > HISTORY_BURST_THRESHOLD ? TRAJECTORY_OPACITY_MANY : TRAJECTORY_OPACITY_FEW;
    const trajLightness = isDarkMode() ? TRAJECTORY_LIGHTNESS_DARK : TRAJECTORY_LIGHTNESS_LIGHT;
    const didHit = simulateTrajectory({
      initialVelocity: vLaunch,
      launchAngle: angleRad,
      startX,
      startY,
      targetX: tx,
      targetY: ty,
      hoopDiameter: hd,
      spinRate: spinRadS,
      ballDiameter: ballDiaM,
      ballArea: ballCrossArea,
      ballMass,
      strokeColor: `hsla(${hue}, ${TRAJECTORY_SATURATION_PCT}%, ${trajLightness}%, ${opacity})`,
      ctx: options.context,
      magnusCoeff,
      magnusCap,
      dragCoeff,
    });
    if (didHit) hits++;

    // Energy accounting
    const { energyExtracted, ballKE_Trans, ballKE_Rot } = computeEnergyExtraction({
      ballMass,
      ballRadius,
      ballInertiaCoeff,
      vLaunch,
      spinRadS,
      vFeed,
      etaE,
    });
    totalLaunchEnergy += ballKE_Trans;
    totalSpinEnergy += ballKE_Rot;

    // Update flywheel state after energy extraction
    const sysKE = 0.5 * moi * currentOmega * currentOmega;
    const energyAfter = sysKE - energyExtracted;
    currentOmega = energyAfter > 0 ? Math.sqrt((2 * energyAfter) / moi) : 0;
    if (currentOmega < minOmegaSeen) minOmegaSeen = currentOmega;

    // Recovery simulation
    const recovery = simulateRecovery({
      currentOmega,
      targetOmega,
      delay,
      gear,
      kv,
      motor,
      moi,
      gearboxEff,
      internalResistance,
      branchResistance,
      sharedResistance,
      numberOfMotors,
      driveCurrent,
      busVoltageInput,
      iLimitPerMotor,
      dragConstant,
      frictionTorqueNm,
      recordHistory,
      burstCount,
    });

    currentOmega = recovery.currentOmega;
    if (recovery.peakCurrent > peakCurrentTotal) {
      peakCurrentTotal = recovery.peakCurrent;
    }
    totalFiringEnergyJoules += recovery.totalEnergyJoules;
    totalHeatJoule += recovery.totalHeat;
    rpmHistory = rpmHistory.concat(recovery.rpmHistory);
    currentHistory = currentHistory.concat(recovery.currentHistory);
  }

  return {
    hits,
    velocities,
    minOmegaSeen,
    peakCurrentTotal,
    totalFiringEnergyJoules, // Battery energy during firing/recovery (Joules)
    totalHeatJoule,
    totalLaunchEnergy,
    totalSpinEnergy,
    finalBallSpin,
    rpmHistory,
    currentHistory,
  };
}

/**
 * Calculate match-level energy consumption
 * All energy inputs are in battery-side Joules for consistent reference frame.
 *
 * @param {Object} params - Match and energy parameters
 * @param {number} params.busVoltageInput - Bus voltage (V)
 * @param {number} params.totalFiringEnergyJoules - Battery energy during firing/recovery (Joules)
 * @param {number} params.totalIdleWatts - Idle power consumption (Watts, battery-side)
 * @param {number} params.initialSpinUpJoules - Energy to spin from 0 to idle (Joules)
 * @param {number} params.transitionJoules - Energy to spin from idle to target (Joules)
 * @param {number} params.transitionTime - Time to spin from idle to target (seconds)
 * @returns {number} Total amp-hours for the match
 */
function computeMatchMetrics(params) {
  const {
    busVoltageInput,
    totalFiringEnergyJoules,
    totalIdleWatts,
    burstCount,
    delay,
    burstsPerMatch,
    initialSpinUpJoules,
    transitionJoules,
    transitionTime,
  } = params;

  const SECONDS_PER_HOUR = 3600;
  const FRC_MATCH_DURATION_S = 150;

  // All conversions: E (Joules) / V (Volts) = Q (Coulombs), then / 3600 = Ah
  // This ensures all Ah values are in the same battery-side reference frame.

  // Initial spin-up to idle: battery energy consumed
  const initialAh = initialSpinUpJoules / busVoltageInput / SECONDS_PER_HOUR;

  // Transition from idle to target RPM per burst: battery energy consumed
  const transitionAh = transitionJoules / busVoltageInput / SECONDS_PER_HOUR;

  // Firing/recovery energy per burst: battery energy consumed
  const firingAh = totalFiringEnergyJoules / busVoltageInput / SECONDS_PER_HOUR;
  const ahPerBurst = transitionAh + firingAh;

  // Time accounting
  const burstDuration = burstCount * delay;
  const timePerBurst = Math.max(0, transitionTime) + burstDuration;
  const totalBurstTime = burstsPerMatch * timePerBurst;

  // Idle time: match duration minus time spent shooting
  // P (Watts) * t (hours) / V (Volts) = Ah
  const idleTime = Math.max(0, FRC_MATCH_DURATION_S - totalBurstTime);
  const idleHours = idleTime / SECONDS_PER_HOUR;
  const idleAh = (totalIdleWatts * idleHours) / busVoltageInput;

  return initialAh + burstsPerMatch * ahPerBurst + idleAh;
}

/**
 * Main physics simulation for flywheel shooter
 * Calculates spin-up, burst firing, and energy metrics
 *
 * @param {Object} inputs - All shooter parameters
 * @param {Object} options - Simulation options
 * @param {boolean} options.draw - Whether to render trajectory
 * @param {CanvasRenderingContext2D|null} options.context - Canvas context for drawing
 * @param {boolean} options.recordHistory - Whether to record RPM/current history
 * @returns {Object} Simulation results including duty cycle, spin up time, hits, etc.
 */
function calculatePhysics(inputs, options = { draw: false, context: null }) {
  // Unpack inputs
  const {
    motorPreset,
    ballMass,
    nMotors: numberOfMotors,
    gear,
    gearboxEff,
    moi,
    targetRpm,
    idleRpm,
    angleDeg,
    bps: ballsPerSecond,
    tx,
    ty,
    hd,
    iLimitPerMotor,
    spinUpLimit,
    burstCount,
    burstsPerMatch,
    ballDiaM,
    ballInertiaCoeff,
    busVoltageInput,
    simDriveLoad,
    vFeed,
    etaV,
    shooterType,
    ratio,
    rampTime,
    frictionTorqueNm,
    magnusCoeff,
    magnusCap,
    dragCoeff,
    wheelRadius,
    etaE,
    rShared: sharedResistance = DEFAULT_R_SHARED,
    rBranch: branchResistance = DEFAULT_R_BRANCH,
  } = inputs;

  // Derived constants
  const motor = MOTOR_DATA[motorPreset];
  const internalResistance = NOMINAL_BATTERY_VOLTAGE / motor.stallCurrent;
  const driveCurrent = simDriveLoad;
  const ballRadius = ballDiaM / 2;
  const ballCrossArea = Math.PI * ballRadius * ballRadius;
  const topRatio = shooterType === "hood" ? 0 : ratio;
  const targetOmega = (targetRpm * 2 * Math.PI) / 60;
  const angleRad = (angleDeg * Math.PI) / 180;
  const delay = 1 / ballsPerSecond;
  const wFreeRated = (motor.free * 2 * Math.PI) / 60;
  const kv = wFreeRated / NOMINAL_BATTERY_VOLTAGE;

  // Canvas setup
  const canvas = window._frcCanvas;
  const startX = CANVAS_SHOOTER_MARGIN_PX;
  const startY = canvas.height - CANVAS_SHOOTER_MARGIN_PX;

  if (options.draw && options.context) {
    drawWorld(tx, ty, hd);
  }

  // Common motor params object
  const motorParams = {
    motor,
    gear,
    kv,
    moi,
    gearboxEff,
    internalResistance,
    branchResistance,
    sharedResistance,
    numberOfMotors,
    driveCurrent,
    busVoltageInput,
  };

  // 1. Compute drag constant first (needed by duty cycle and idle power)
  const dragConstant = computeDragConstant({ motor, gear, numberOfMotors, gearboxEff });

  // 2. Duty Cycle (using unified steady-state model with drag and friction)
  const dutyCycle = computeDutyCycle({
    ...motorParams,
    targetOmega,
    dragConstant,
    frictionTorqueNm,
  });

  // 3. Spin-Up Simulation (0 → target RPM)
  const spinUpParams = {
    ...motorParams,
    targetOmega,
    targetRpm,
    spinUpLimit,
    rampTime,
    frictionTorqueNm,
  };
  const spinUpResult = simulateSpinUp(spinUpParams, 0);
  const { spinUpTime, spinUnreachable, spinUpEnergyJoules } = spinUpResult;

  // 4. Idle Power (using unified model with voltage sag)
  const idlePower = computeIdlePower({
    ...motorParams,
    idleRpm,
    dragConstant,
    frictionTorqueNm,
  });
  const { totalIdleWatts, idleOmega } = idlePower;

  // 5. Spin-Up Energy Breakdown (for match metrics)
  // Energy to spin from 0 → idle
  const idleSpinUpResult = simulateSpinUp(
    { ...spinUpParams, targetOmega: idleOmega, targetRpm: idleRpm },
    0
  );
  const initialSpinUpJoules = idleSpinUpResult.spinUpEnergyJoules;

  // Energy to spin from idle → target
  const transitionResult = simulateSpinUp(spinUpParams, idleOmega);
  const transitionJoules = transitionResult.spinUpEnergyJoules;
  const transitionTime = transitionResult.spinUpTime;

  // Total spin-up cost (0 → target) for breakeven calculation
  const spinUpCostJoules = spinUpEnergyJoules;

  // 6. Burst Simulation
  const burstResult = simulateBurst(
    {
      burstCount,
      targetOmega,
      wheelRadius,
      topRatio,
      shooterType,
      etaV,
      ballRadius,
      ballMass,
      ballInertiaCoeff,
      vFeed,
      etaE,
      moi,
      delay,
      angleRad,
      startX,
      startY,
      tx,
      ty,
      hd,
      ballDiaM,
      ballCrossArea,
      magnusCoeff,
      magnusCap,
      dragCoeff,
      ...motorParams,
      iLimitPerMotor,
      dragConstant,
      frictionTorqueNm,
    },
    options
  );

  // 7. Match Metrics (all energy values in battery-side Joules)
  const totalMatchAh = computeMatchMetrics({
    busVoltageInput,
    totalFiringEnergyJoules: burstResult.totalFiringEnergyJoules,
    totalIdleWatts,
    burstCount,
    delay,
    burstsPerMatch,
    initialSpinUpJoules,
    transitionJoules,
    transitionTime,
  });

  return {
    dutyCycle,
    spinUpTime,
    spinUnreachable,
    totalIdleWatts,
    breakevenTime:
      totalIdleWatts < MIN_IDLE_WATTS_FOR_BREAKEVEN
        ? MAX_BREAKEVEN_TIME_S
        : spinUpCostJoules / totalIdleWatts,
    hits: burstResult.hits,
    burstCount,
    peakCurrentTotal: burstResult.peakCurrentTotal,
    minRPM: (burstResult.minOmegaSeen * 60) / (2 * Math.PI),
    exitVelocity:
      burstResult.velocities.length > 0
        ? burstResult.velocities[burstResult.velocities.length - 1]
        : 0,
    totalHeatJoule: burstResult.totalHeatJoule,
    totalMatchAh,
    targetRpm,
    rpmHistory: burstResult.rpmHistory,
    currentHistory: burstResult.currentHistory,
    finalBallSpin: burstResult.finalBallSpin,
  };
}

/**
 * Simulate ballistic trajectory with drag and Magnus effect
 * @param {Object} params - Trajectory parameters
 * @param {number} params.initialVelocity - Launch speed (m/s)
 * @param {number} params.launchAngle - Launch angle (radians)
 * @param {number} params.startX - Starting X position (pixels)
 * @param {number} params.startY - Starting Y position (pixels)
 * @param {number} params.targetX - Target X distance (meters)
 * @param {number} params.targetY - Target Y height (meters)
 * @param {number} params.hoopDiameter - Hoop opening diameter (meters)
 * @param {number} params.spinRate - Ball spin rate (rad/s)
 * @param {number} params.ballDiameter - Ball diameter (meters)
 * @param {number} params.ballArea - Ball cross-sectional area (m²)
 * @param {number} params.ballMass - Ball mass (kg)
 * @param {string} params.strokeColor - Trajectory line color
 * @param {CanvasRenderingContext2D|null} params.ctx - Canvas context (null to skip drawing)
 * @param {number} params.magnusCoeff - Magnus lift coefficient multiplier
 * @param {number} params.magnusCap - Maximum lift coefficient cap
 * @param {number} params.dragCoeff - Drag coefficient
 * @returns {boolean} True if trajectory hits the target
 */
function simulateTrajectory(params) {
  const {
    initialVelocity,
    launchAngle,
    startX,
    startY,
    targetX,
    targetY,
    hoopDiameter,
    spinRate,
    ballDiameter,
    ballArea,
    ballMass,
    strokeColor,
    ctx,
    magnusCoeff = DEFAULT_MAGNUS_COEFF,
    magnusCap = DEFAULT_MAGNUS_CAP,
    dragCoeff = DEFAULTS.dragCoeff,
  } = params;

  // Initial velocity components
  let vx = initialVelocity * Math.cos(launchAngle);
  let vy = initialVelocity * Math.sin(launchAngle);
  let x = startX;
  let y = startY;
  let hit = false;

  // Pre-compute constants
  const ballRadius = ballDiameter / 2;
  const dynamicPressureBase = 0.5 * AIR_DENSITY * ballArea;

  if (ctx) {
    ctx.beginPath();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = TRAJECTORY_LINE_WIDTH;
    ctx.moveTo(startX, startY);
  }

  for (let t = 0; t < MAX_FLIGHT_TIME_S; t += TRAJECTORY_TIME_STEP_S) {
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed < MIN_VELOCITY_THRESHOLD) break;

    // Unit velocity vector (for force directions)
    const ux = vx / speed;
    const uy = vy / speed;

    // Dynamic pressure term (shared by drag and lift)
    const dynamicPressure = dynamicPressureBase * speed * speed;

    // Drag: opposes motion
    const dragForce = dynamicPressure * dragCoeff;
    const dragAccel = dragForce / ballMass;

    // Magnus lift: perpendicular to velocity, proportional to spin
    // Use absolute value for magnitude, preserve sign for direction
    const surfaceSpeed = Math.abs(spinRate) * ballRadius;
    const spinRatio = surfaceSpeed / speed;
    const liftCoeff = Math.min(magnusCoeff * spinRatio, magnusCap);
    const liftForce = dynamicPressure * liftCoeff;
    const liftAccel = liftForce / ballMass;
    const liftSign = Math.sign(spinRate); // +1 backspin (lift), -1 topspin (dive)

    // Acceleration components
    // Drag opposes velocity, lift is perpendicular (rotated 90°, sign determines direction)
    const ax = -ux * dragAccel - uy * liftAccel * liftSign;
    const ay = -uy * dragAccel + ux * liftAccel * liftSign - GRAVITY;

    // Integration (Euler method)
    vx += ax * TRAJECTORY_TIME_STEP_S;
    vy += ay * TRAJECTORY_TIME_STEP_S;
    const prevY = y;
    x += vx * TRAJECTORY_TIME_STEP_S * PIXELS_PER_METER;
    y -= vy * TRAJECTORY_TIME_STEP_S * PIXELS_PER_METER;

    // Bounds check
    if (y > startY + BOUNDS_Y_TOLERANCE_PX || x > window._frcCanvas.width) break;

    // Hit detection: check if trajectory crosses target height
    const realY = (startY - y) / PIXELS_PER_METER;
    const realX = (x - startX) / PIXELS_PER_METER;
    const prevRealY = (startY - prevY) / PIXELS_PER_METER;

    const crossedTargetHeight =
      (prevRealY <= targetY && realY >= targetY) ||
      (prevRealY >= targetY && realY <= targetY);

    if (crossedTargetHeight) {
      const hoopMargin = (hoopDiameter - ballDiameter) / 2;
      const withinHoop = Math.abs(realX - targetX) <= hoopMargin && hoopMargin > 0;
      if (withinHoop) hit = true;
    }

    if (ctx) ctx.lineTo(x, y);
  }

  if (ctx) ctx.stroke();
  return hit;
}
