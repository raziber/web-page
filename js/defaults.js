/**
 * FRC Shooter Calculator - Default Values
 * User-configurable parameters with their initial/default values
 * These can be changed in the app UI
 */

const DEFAULTS = {
  // Shooter Configuration
  shooterType: "dual",
  effVelocity: 0.5,
  etaE: 0.85,
  ratio: 1.0,
  feederSpeed: 3,
  gearboxEff: 0.9,

  // Motor Configuration
  motorPreset: "kraken_foc",
  motorCount: 4,
  currentLimit: 14,
  spinUpCurrentLimit: 10,

  // Electrical
  sysVoltage: 11.0,
  simDriveLoad: 100,
  rShared: 20, // milliohms (UI display)
  rBranch: 8, // milliohms (UI display)

  // Mechanical
  gearRatio: 0.47,
  rampRateNum: 0.05,
  frictionPreset: "0.02",

  // Flywheel Design
  moi: 0.0012,
  designOD: 0.15,
  designWidth: 25,
  designMat: "steel",

  // Target RPM
  targetRpm: 3510,
  idleRpm: 2000,

  // Shot Configuration
  angle: 56,
  burstCount: 80,
  bps: 15,
  burstsPerMatch: 10,

  // Ball Properties
  ballMass: 0.215,
  ballDia: 0.15,
  ballInertiaType: "0.4",

  // Aerodynamics
  magnusCoeff: 0.3,
  magnusCap: 0.35,
  dragCoeff: 0.4,

  // Target
  targetX: 6.0,
  targetY: 1.4,
  hoopDia: 0.6,

  // Wheel
  wheelDia: 4, // inches (default)
  wheelDiaUnit: "in",
};

/**
 * Optimizer Range Defaults
 * These define which parameters start in "Range" mode and their min/max/step values
 * Parameters not listed here will default to "Fixed" mode
 */
const OPTIMIZER_RANGE_DEFAULTS = {
  motorCount: { min: 3, max: 4, step: 1, prefer: "low" },      // Fewer motors = simpler
  gearRatio: { min: 0.15, max: 1.0, step: 0.01, prefer: "low" }, // Lower ratio = more torque
  moi: { min: 0.0002, max: 0.0018, step: 0.00001, prefer: "low" }, // Lower MOI = faster response
  targetRpm: { min: 3000.0, max: 4000.0, step: 10, prefer: "low" }, // Lower RPM = less stress
  angle: { min: 52, max: 60, step: 1, prefer: "low" },         // Lower angle often more forgiving
  currentLimit: { min: 8, max: 15, step: 0.5, prefer: "low" }, // Lower current = cooler motors
  spinUpCurrentLimit: { min: 8, max: 12, step: 1.0, prefer: "low" }, // Lower = less battery stress
};
